import type { D1Database } from '@cloudflare/workers-types'
import { decodeBase64Url, decodeEnvelope, normalizedUsername, sha256Hex } from '../src/domain/sync/accountProtocol'
import { jsonResponse, nativeOrigin, parseBearerToken, readBoundedBody } from './http'

interface Account {
  username: string
  auth_hash: string
  wrapped_code: string
}

function equalHash(a: string, b: string): boolean {
  let diff = 0
  for (let i = 0; i < 64; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

const fail = (status: number, error: string) => jsonResponse(status, { error })

async function register(db: D1Database, ledgerId: string, account: Account) {
  const { username, auth_hash, wrapped_code } = account
  const now = Date.now()
  // 插入与冲突归因共用同一快照，删除账本不能插到两者之间。
  const [, read] = await db.batch<Account>([
    db.prepare(`INSERT OR IGNORE INTO accounts (username, ledger_id, auth_hash, wrapped_code, created_at, updated_at)
      SELECT ?, id, ?, ?, ?, ? FROM ledgers WHERE id = ?`).bind(username, auth_hash, wrapped_code, now, now, ledgerId),
    db.prepare(`SELECT a.username, a.auth_hash, a.wrapped_code FROM ledgers l
      LEFT JOIN accounts a ON a.ledger_id = l.id WHERE l.id = ?`).bind(ledgerId)
  ])
  const row = read.results[0]
  if (!row) return fail(403, 'forbidden')
  if (!row.username) return fail(409, 'username_taken')
  if (row.username !== username || !equalHash(auth_hash, row.auth_hash) || row.wrapped_code !== wrapped_code) {
    return fail(409, 'ledger_has_account')
  }
  return jsonResponse(201, { username })
}

async function login(db: D1Database, username: string, hash: string) {
  const row = await db.prepare('SELECT auth_hash, wrapped_code FROM accounts WHERE username = ?')
    .bind(username).first<Account>()
  const valid = equalHash(hash, row?.auth_hash ?? '0'.repeat(64))
  const now = Date.now()
  // 同时核对本次读取的凭据，重设密码之后到达的旧请求不能改动新凭据的计数。
  const [update, read] = await db.batch<{ locked_until: number }>([
    db.prepare(`UPDATE accounts SET
      failed_count = CASE WHEN ? THEN 0 WHEN locked_until > 0 THEN 1 ELSE failed_count + 1 END,
      locked_until = CASE WHEN ? OR locked_until > 0 OR failed_count < 9 THEN 0 ELSE ? END
      WHERE username = ? AND auth_hash = ? AND wrapped_code = ? AND locked_until <= ?`)
      .bind(+valid, +valid, now + 900_000, username, row?.auth_hash ?? null, row?.wrapped_code ?? null, now),
    db.prepare('SELECT locked_until FROM accounts WHERE username = ?').bind(username)
  ])
  const until = read.results[0]?.locked_until
  if (until && until > now) {
    const retryAfter = Math.ceil((until - now) / 1000)
    return jsonResponse(429, { error: 'locked', retryAfter }, { 'Retry-After': String(retryAfter) })
  }
  if (!row || !valid || !update.meta?.changes) return fail(401, 'invalid_credentials')
  return jsonResponse(200, { wrappedCode: row.wrapped_code })
}

export async function handleAccount(request: Request, path: string, db: D1Database) {
  if (!['/api/account', '/api/account/login', '/api/account/register', '/api/account/password'].includes(path)) {
    return fail(404, 'not_found')
  }
  const method = path === '/api/account' ? 'GET' : 'POST'
  if (request.method !== method) return jsonResponse(405, { error: 'method_not_allowed' }, { Allow: method })
  if (method === 'POST') {
    const origin = request.headers.get('Origin')
    if (origin !== null && origin !== new URL(request.url).origin && origin !== nativeOrigin(request)) {
      return fail(403, 'forbidden')
    }
    const contentType = request.headers.get('Content-Type')?.trim().toLowerCase()
    if (!contentType?.startsWith('application/json')) return fail(415, 'unsupported_media_type')
  }
  const token = parseBearerToken(request.headers.get('Authorization'))
  if (path !== '/api/account/login' && !token) return fail(401, 'unauthorized')
  if (method === 'GET') {
    const row = await db.prepare('SELECT username FROM accounts WHERE ledger_id = ?')
      .bind(await sha256Hex(token!)).first<{ username: string }>()
    return row ? jsonResponse(200, row) : fail(404, 'not_found')
  }

  const body = await readBoundedBody(request, 4096)
  if (!body.ok) return fail(body.status, body.code)
  let data
  try {
    data = JSON.parse(new TextDecoder().decode(body.bytes))
  } catch {
    return fail(400, 'invalid_body')
  }
  const username = normalizedUsername(data?.username)
  const key = decodeBase64Url(data?.authKey, 32)
  if (!username || !key) return fail(400, 'invalid_body')
  const hash = await sha256Hex(key)
  if (path === '/api/account/login') return login(db, username, hash)
  const wrappedCode = data.wrappedCode
  if (!decodeEnvelope(wrappedCode)) return fail(400, 'invalid_body')
  const ledgerId = await sha256Hex(token!)
  if (path === '/api/account/register') {
    return register(db, ledgerId, { username, auth_hash: hash, wrapped_code: wrappedCode })
  }
  const result = await db.prepare(`UPDATE accounts SET auth_hash = ?, wrapped_code = ?, failed_count = 0,
    locked_until = 0, updated_at = ? WHERE username = ? AND ledger_id = ?`)
    .bind(hash, wrappedCode, Date.now(), username, ledgerId).run()
  return result.meta?.changes ? jsonResponse(200, { username }) : fail(403, 'forbidden')
}
