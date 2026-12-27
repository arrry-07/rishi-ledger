import { sha256Hex } from '../src/domain/sync/accountProtocol'
import { handleAccount } from './account'
import type { D1Database, ExecutionContext, ExportedHandler, Fetcher } from '@cloudflare/workers-types'
import { relayAI } from './aiRelay'
import { baseHeaders, type HeadersArg, jsonResponse, nativeOrigin, parseBearerToken, readBoundedBody, withNativeCors } from './http'

export const MAX_LEDGER_BYTES = 1_800_000
const SETUP_FAILURE_LIMIT = 10
const SETUP_FAILURE_WINDOW_MS = 10 * 60_000
const setupCodeFailures = new Map<string, number[]>()

export function clearSetupCodeRateLimit(): void {
  setupCodeFailures.clear()
}

function activeSetupFailures(ip: string, now: number): number[] {
  return (setupCodeFailures.get(ip) ?? []).filter(timestamp => timestamp > now - SETUP_FAILURE_WINDOW_MS)
}

function setupRetryAfter(ip: string, failures: number[], now: number): number | null {
  if (failures.length < SETUP_FAILURE_LIMIT) return null
  const retryAfter = Math.max(1, Math.ceil((failures[0] + SETUP_FAILURE_WINDOW_MS - now) / 1000))
  setupCodeFailures.set(ip, failures)
  return retryAfter
}

function recordSetupFailure(ip: string): number | null {
  const now = Date.now()
  const failures = activeSetupFailures(ip, now)
  const limited = setupRetryAfter(ip, failures, now)
  if (limited !== null) return limited
  failures.push(now)
  setupCodeFailures.set(ip, failures)
  return null
}

function existingSetupLimit(ip: string): number | null {
  const now = Date.now()
  const failures = activeSetupFailures(ip, now)
  const limited = setupRetryAfter(ip, failures, now)
  if (limited === null) {
    if (failures.length) setupCodeFailures.set(ip, failures)
    else setupCodeFailures.delete(ip)
  }
  return limited
}

export interface Env {
  DB: D1Database
  ASSETS?: Fetcher
  SETUP_CODE?: string
}

interface LedgerRow {
  revision: number
  body: ArrayBuffer | Uint8Array | number[]
  updated_at: number
}

const REVISION_TAG_PATTERN = /^"([1-9]\d*)"$/

function writeRevision(header: string): number | undefined {
  const match = REVISION_TAG_PATTERN.exec(header.trim())
  const revision = Number(match?.[1])
  return Number.isSafeInteger(revision) ? revision : undefined
}

function emptyResponse(status: number, extraHeaders?: HeadersArg): Response {
  return new Response(null, { status, headers: baseHeaders(extraHeaders) })
}

async function sha256Bytes(value: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return new Uint8Array(digest)
}

async function constantTimeEqual(provided: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([sha256Bytes(provided), sha256Bytes(expected)])
  let diff = 0
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i]
  return diff === 0
}

function toBytes(value: ArrayBuffer | Uint8Array | number[]): Uint8Array<ArrayBuffer> {
  if (value instanceof Uint8Array) return new Uint8Array(value)
  if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0))
  return Uint8Array.from(value)
}

async function readLedgerBody(request: Request): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; response: Response }> {
  const body = await readBoundedBody(request, MAX_LEDGER_BYTES)
  return body.ok ? body : { ok: false, response: jsonResponse(body.status, { error: body.code }) }
}

async function handleGet(request: Request, env: Env, ledgerId: string): Promise<Response> {
  const row = await env.DB
    .prepare('SELECT revision, body, updated_at FROM ledgers WHERE id = ?')
    .bind(ledgerId)
    .first<LedgerRow>()
  if (!row) return jsonResponse(404, { error: 'not_found' })

  const etag = `"${row.revision}"`
  const ifMatch = request.headers.get('If-Match')
  if (ifMatch !== null && ifMatch !== '*' && !ifMatch.split(',').some(tag => tag.trim() === etag)) {
    return jsonResponse(412, { error: 'precondition_failed' })
  }
  const ifNoneMatch = request.headers.get('If-None-Match')
  if (ifNoneMatch === '*' || ifNoneMatch?.split(',').some(tag => tag.trim().replace(/^W\//, '') === etag)) {
    return emptyResponse(304, { ETag: etag })
  }

  const bytes = toBytes(row.body)
  const headers = baseHeaders({
    ETag: etag,
    'Content-Type': 'application/octet-stream',
    'Content-Length': String(bytes.byteLength)
  })
  return new Response(bytes, { status: 200, headers })
}

async function handlePut(request: Request, env: Env, ledgerId: string): Promise<Response> {
  const ifMatch = request.headers.get('If-Match')
  const ifNoneMatch = request.headers.get('If-None-Match')

  if (ifMatch === null && ifNoneMatch === null) {
    return jsonResponse(428, { error: 'precondition_required' })
  }
  if (ifMatch !== null && ifNoneMatch !== null) {
    return jsonResponse(400, { error: 'conflicting_preconditions' })
  }

  if (ifNoneMatch !== null) {
    if (ifNoneMatch.trim() !== '*') {
      return jsonResponse(400, { error: 'invalid_precondition' })
    }
    const expectedCode = (env.SETUP_CODE ?? '').trim()
    if (!expectedCode) {
      return jsonResponse(503, { error: 'setup_code_unconfigured' })
    }
    const clientIp = request.headers.get('CF-Connecting-IP')?.trim() || 'unknown'
    const existingLimit = existingSetupLimit(clientIp)
    if (existingLimit !== null) {
      return jsonResponse(429, { error: 'rate_limited' }, { 'Retry-After': String(existingLimit) })
    }
    const providedCode = request.headers.get('X-Setup-Code')
    const validCode = providedCode ? await constantTimeEqual(providedCode, expectedCode) : false
    if (!validCode) {
      const retryAfter = recordSetupFailure(clientIp)
      if (retryAfter !== null) {
        return jsonResponse(429, { error: 'rate_limited' }, { 'Retry-After': String(retryAfter) })
      }
      return jsonResponse(403, { error: 'forbidden' })
    }
    const body = await readLedgerBody(request)
    if (!body.ok) return body.response

    const updatedAt = Date.now()
    const result = await env.DB
      .prepare('INSERT OR IGNORE INTO ledgers (id, revision, body, updated_at) VALUES (?, 1, ?, ?)')
      .bind(ledgerId, body.bytes, updatedAt)
      .run()
    if ((result.meta.changes ?? 0) === 0) {
      return jsonResponse(412, { error: 'precondition_failed' })
    }
    return jsonResponse(201, { revision: 1, updatedAt }, { ETag: '"1"' })
  }

  const expectedRevision = writeRevision(ifMatch!)
  if (expectedRevision === undefined) {
    return jsonResponse(400, { error: 'invalid_if_match' })
  }

  const body = await readLedgerBody(request)
  if (!body.ok) return body.response

  const updatedAt = Date.now()
  const result = await env.DB
    .prepare('UPDATE ledgers SET body = ?, revision = revision + 1, updated_at = ? WHERE id = ? AND revision = ?')
    .bind(body.bytes, updatedAt, ledgerId, expectedRevision)
    .run()
  if ((result.meta.changes ?? 0) === 0) {
    return jsonResponse(412, { error: 'precondition_failed' })
  }
  const nextRevision = expectedRevision + 1
  return jsonResponse(200, { revision: nextRevision, updatedAt }, { ETag: `"${nextRevision}"` })
}

async function handleDelete(request: Request, env: Env, ledgerId: string): Promise<Response> {
  if (request.headers.has('If-None-Match')) return jsonResponse(400, { error: 'invalid_precondition' })
  const ifMatch = request.headers.get('If-Match')
  const revision = ifMatch === null ? null : writeRevision(ifMatch)
  if (revision === undefined) return jsonResponse(400, { error: 'invalid_if_match' })
  // 旧客户端不带版本号，仍然幂等删除。两个操作共用同一个版本条件。
  const where = 'id = ? AND (? IS NULL OR revision = ?)'
  const [, ledger] = await env.DB.batch([
    env.DB.prepare(`DELETE FROM accounts WHERE ledger_id IN (SELECT id FROM ledgers WHERE ${where})`).bind(ledgerId, revision, revision),
    env.DB.prepare(`DELETE FROM ledgers WHERE ${where}`).bind(ledgerId, revision, revision)
  ])
  if (revision !== null && !ledger.meta.changes) return jsonResponse(412, { error: 'precondition_failed' })
  return emptyResponse(204)
}

export async function handleRequest(request: Request, env: Env, send?: typeof fetch): Promise<Response> {
  const url = new URL(request.url)
  if (url.pathname !== '/api' && !url.pathname.startsWith('/api/')) {
    if (!env.ASSETS) return jsonResponse(404, { error: 'not_found' })
    return env.ASSETS.fetch(request as unknown as Parameters<Fetcher['fetch']>[0]) as unknown as Promise<Response>
  }

  const origin = nativeOrigin(request)
  const preflight = request.method === 'OPTIONS' && request.headers.has('Origin')
  let response: Response
  if (preflight) {
    response = emptyResponse(204)
  } else if (url.pathname === '/api/ai/chat') {
    // 转发器与 Vite 共用，只接受同源请求。仅为已通过白名单的原生请求创建内部同源副本。
    if (origin) {
      const headers = new Headers(request.headers)
      headers.set('Origin', url.origin)
      request = new Request(request, { headers })
    }
    response = await relayAI(request, send)
  } else {
    response = await handleAccountOrLedger(request, url, env)
  }
  return origin ? withNativeCors(response, origin, preflight) : response
}

async function handleAccountOrLedger(request: Request, url: URL, env: Env): Promise<Response> {
  try {
    if (url.pathname === '/api/account' || url.pathname.startsWith('/api/account/')) {
      return await handleAccount(request, url.pathname, env.DB)
    }
    if (url.pathname !== '/api/ledger') {
      return jsonResponse(404, { error: 'not_found' })
    }

    const method = request.method.toUpperCase()
    if (method !== 'GET' && method !== 'PUT' && method !== 'DELETE') {
      return jsonResponse(405, { error: 'method_not_allowed' }, { Allow: 'GET, PUT, DELETE' })
    }

    const token = parseBearerToken(request.headers.get('Authorization'))
    if (!token) {
      return jsonResponse(401, { error: 'unauthorized' })
    }

    const ledgerId = await sha256Hex(token)
    if (method === 'GET') return await handleGet(request, env, ledgerId)
    if (method === 'PUT') return await handlePut(request, env, ledgerId)
    return await handleDelete(request, env, ledgerId)
  } catch (err) {
    console.error('[rishi-api]', url.pathname, err instanceof Error ? err.name : 'unknown')
    return jsonResponse(500, { error: 'internal_error' })
  }
}

export default {
  fetch: (request: Request, env: Env, _ctx: ExecutionContext) => handleRequest(request, env)
} as ExportedHandler<Env>
