import type { D1Database, ExecutionContext, ExportedHandler, Fetcher } from '@cloudflare/workers-types'

export const MAX_LEDGER_BYTES = 1_800_000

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

const BEARER_PATTERN = /^Bearer\s+([\x21-\x7e]{1,512})$/i
const REVISION_TAG_PATTERN = /^"([1-9]\d*)"$/

function baseHeaders(extra?: HeadersInit): Headers {
  const headers = new Headers(extra)
  headers.set('Cache-Control', 'no-store')
  headers.set('X-Content-Type-Options', 'nosniff')
  headers.set('X-Frame-Options', 'DENY')
  headers.set('Referrer-Policy', 'no-referrer')
  headers.set('X-Robots-Tag', 'noindex')
  headers.set('X-Server-Time', String(Date.now()))
  return headers
}

function jsonResponse(status: number, body: Record<string, unknown>, extraHeaders?: HeadersInit): Response {
  const headers = baseHeaders(extraHeaders)
  headers.set('Content-Type', 'application/json; charset=utf-8')
  return new Response(JSON.stringify(body), { status, headers })
}

function emptyResponse(status: number, extraHeaders?: HeadersInit): Response {
  return new Response(null, { status, headers: baseHeaders(extraHeaders) })
}

function parseBearerToken(header: string | null): string | null {
  if (!header) return null
  const match = BEARER_PATTERN.exec(header.trim())
  return match ? match[1] : null
}

async function sha256Bytes(value: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return new Uint8Array(digest)
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = await sha256Bytes(value)
  let hex = ''
  for (const byte of bytes) hex += byte.toString(16).padStart(2, '0')
  return hex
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

async function readBoundedBody(request: Request): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; response: Response }> {
  const contentLength = request.headers.get('Content-Length')
  if (contentLength !== null) {
    const parsed = Number(contentLength)
    if (!Number.isFinite(parsed) || parsed < 0) {
      return { ok: false, response: jsonResponse(400, { error: 'invalid_content_length' }) }
    }
    if (parsed > MAX_LEDGER_BYTES) {
      return { ok: false, response: jsonResponse(413, { error: 'payload_too_large' }) }
    }
  }

  if (!request.body) {
    return { ok: false, response: jsonResponse(400, { error: 'empty_body' }) }
  }

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.byteLength === 0) continue
      total += value.byteLength
      if (total > MAX_LEDGER_BYTES) {
        await reader.cancel().catch(() => undefined)
        return { ok: false, response: jsonResponse(413, { error: 'payload_too_large' }) }
      }
      chunks.push(value)
    }
  } catch {
    return { ok: false, response: jsonResponse(400, { error: 'invalid_body' }) }
  }

  if (total === 0) {
    return { ok: false, response: jsonResponse(400, { error: 'empty_body' }) }
  }

  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { ok: true, bytes: merged }
}

async function handleGet(request: Request, env: Env, ledgerId: string): Promise<Response> {
  const row = await env.DB
    .prepare('SELECT revision, body, updated_at FROM ledgers WHERE id = ?')
    .bind(ledgerId)
    .first<LedgerRow>()
  if (!row) return jsonResponse(404, { error: 'not_found' })

  const etag = `"${row.revision}"`
  const ifNoneMatch = request.headers.get('If-None-Match')
  if (ifNoneMatch !== null && ifNoneMatch.trim() === etag) {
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
    const expectedCode = env.SETUP_CODE ?? ''
    if (!expectedCode) {
      return jsonResponse(503, { error: 'setup_code_unconfigured' })
    }
    const providedCode = request.headers.get('X-Setup-Code')
    if (!providedCode || !(await constantTimeEqual(providedCode, expectedCode))) {
      return jsonResponse(403, { error: 'forbidden' })
    }
    const body = await readBoundedBody(request)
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

  const match = REVISION_TAG_PATTERN.exec(ifMatch!.trim())
  if (!match) {
    return jsonResponse(400, { error: 'invalid_if_match' })
  }
  const expectedRevision = Number(match[1])
  if (!Number.isSafeInteger(expectedRevision)) {
    return jsonResponse(400, { error: 'invalid_if_match' })
  }

  const body = await readBoundedBody(request)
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

async function handleDelete(env: Env, ledgerId: string): Promise<Response> {
  await env.DB.prepare('DELETE FROM ledgers WHERE id = ?').bind(ledgerId).run()
  return emptyResponse(204)
}

export async function handleRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url)
  if (!url.pathname.startsWith('/api/')) {
    if (!env.ASSETS) return jsonResponse(404, { error: 'not_found' })
    return env.ASSETS.fetch(request as unknown as Parameters<Fetcher['fetch']>[0]) as unknown as Promise<Response>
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

  try {
    const ledgerId = await sha256Hex(token)
    if (method === 'GET') return await handleGet(request, env, ledgerId)
    if (method === 'PUT') return await handlePut(request, env, ledgerId)
    return await handleDelete(env, ledgerId)
  } catch {
    return jsonResponse(500, { error: 'internal_error' })
  }
}

export default {
  fetch: (request: Request, env: Env, _ctx: ExecutionContext) => handleRequest(request, env)
} as ExportedHandler<Env>
