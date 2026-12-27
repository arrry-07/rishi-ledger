import { createHash } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { handleRequest } from '../worker/index'
import { createSqliteD1 } from './sqliteD1'

const key = (n: number) => Buffer.alloc(32, n).toString('base64url')
const wrappedCode = Buffer.concat([Buffer.from('RSA1'), Buffer.alloc(60, 3)]).toString('base64url')
const account = { username: '  ＡliＣＥ_账１ ', authKey: key(1), wrappedCode }
const credentials = { username: 'alice_账1', authKey: key(1) }
const wrong = { ...credentials, authKey: key(2) }
let server: ReturnType<typeof createSqliteD1>

function call(path: string, token?: string, input?: unknown, method = input ? 'POST' : 'GET', headers: Record<string, string> = {}) {
  return handleRequest(new Request('https://local.test/api/' + path, {
    method, headers: { 'Content-Type': 'application/json', ...headers, ...(token && { Authorization: 'Bearer ' + token }) },
    body: JSON.stringify(input)
  }), { DB: server.db, SETUP_CODE: 'fake-setup' })
}
const create = (token: string) => call('ledger', token, 'test', 'PUT', { 'If-None-Match': '*', 'X-Setup-Code': 'fake-setup' })
const register = (token: string, body = account) => call('account/register', token, body)
const login = (body = credentials) => call('account/login', undefined, body)

beforeEach(async () => {
  server = createSqliteD1()
  expect((await create('one')).status).toBe(201)
})
afterEach(() => vi.restoreAllMocks())

it('原生账号 POST 在成功和失败时均可读取响应头', async () => {
  const headers = { Origin: 'capacitor://localhost' }
  const registered = await call('account/register', 'one', account, 'POST', headers)
  const denied = await call('account/login', undefined, wrong, 'POST', headers)
  expect(registered.status).toBe(201)
  expect(denied.status).toBe(401)
  for (const res of [registered, denied]) {
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(headers.Origin)
    expect(res.headers.get('Access-Control-Expose-Headers')).toBe('ETag, X-Server-Time, Retry-After')
    expect(res.headers.get('Vary')).toBe('Origin')
  }
})

it('账号 POST 要求 JSON 内容类型，并拒绝跨站 Origin，兼容同源、原生与无 Origin', async () => {
  const request = (path: string, headers: Record<string, string>, body: BodyInit = JSON.stringify(credentials)) => {
    const method = 'POST'
    return handleRequest(new Request(`https://local.test/api/${path}`, { method, headers, body }), {
      DB: server.db,
      SETUP_CODE: 'fake-setup'
    })
  }
  for (const path of ['account/login', 'account/register', 'account/password']) {
    expect((await request(path, { 'Content-Type': 'application/json', Origin: 'https://evil.example' })).status).toBe(403)
    expect((await request(path, { 'Content-Type': 'text/plain' })).status).toBe(415)
    expect((await request(path, {}, new TextEncoder().encode(JSON.stringify(credentials)))).status).toBe(415)
  }
  expect(await (await request('account/login', {
    'Content-Type': 'application/json; charset=utf-8',
    Origin: 'https://local.test'
  })).json()).toEqual({ error: 'invalid_credentials' })
  expect((await request('account/register', {}, new TextEncoder().encode(JSON.stringify(credentials)))).status).toBe(415)
})

it('只允许已有账本绑定，规范化用户名，原样重发成功，不能覆盖同账本的凭据', async () => {
  expect((await call('account', 'one')).status).toBe(404)
  expect((await call('account/register', undefined, account)).status).toBe(401)
  expect((await register('missing')).status).toBe(403)
  expect((await register('one')).status).toBe(201)
  expect((await register('one')).status).toBe(201)
  expect(await (await call('account', 'one')).json()).toEqual({ username: credentials.username })
  for (const patch of [{ username: 'another' }, { authKey: key(4) }]) {
    const res = await register('one', { ...account, ...patch })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'ledger_has_account' })
  }
  const row = server.raw.prepare('SELECT * FROM accounts').get()!
  expect(row.auth_hash).toBe(createHash('sha256').update(Buffer.alloc(32, 1)).digest('hex'))
  expect(JSON.stringify(row)).not.toContain(account.authKey)
})

it('拒绝超长、格式错误、非规范编码和非 RSA1 包', async () => {
  expect((await register('one', { ...account, username: '账'.repeat(1400) })).status).toBe(413)
  for (const patch of [{ username: '！a' }, { username: 'Ａ' }, { username: '字'.repeat(33) },
    { authKey: 'bad' }, { authKey: key(0).slice(0, -1) + 'B' }, { wrappedCode: key(0) },
    { wrappedCode: Buffer.alloc(64).toString('base64url') }]) {
    expect((await register('one', { ...account, ...patch })).status).toBe(400)
  }
  expect((await register('one', { ...account, username: '𠮷'.repeat(32) })).status).toBe(201)
})

it('并发同名只能成功一次', async () => {
  await create('two')
  const results = await Promise.all([register('one'), register('two', { ...account, ...credentials })])
  expect(results.map(r => r.status).sort()).toEqual([201, 409])
  expect(await results.find(r => r.status === 409)!.json()).toEqual({ error: 'username_taken' })
})

it('版本不符都保留，匹配时一起删，用户名可立即复用', async () => {
  await register('one')
  const remove = (rev: number) => call('ledger', 'one', undefined, 'DELETE', { 'If-Match': '"' + rev + '"' })
  expect((await remove(2)).status).toBe(412)
  expect((await call('account', 'one')).status).toBe(200)
  expect((await call('ledger', 'one')).status).toBe(200)
  expect((await remove(1)).status).toBe(204)
  expect((await call('account', 'one')).status).toBe(404)
  expect((await call('ledger', 'one')).status).toBe(404)
  await create('other')
  expect((await register('other')).status).toBe(201)
})

it('并发删账本和注册不留下孤立账号', async () => {
  const [reg, del] = await Promise.all([register('one'), call('ledger', 'one', undefined, 'DELETE')])
  expect([201, 403]).toContain(reg.status)
  expect(del.status).toBe(204)
  expect(server.raw.prepare('SELECT * FROM accounts').all()).toHaveLength(0)
})

it('错误密码和未知用户名一致，并发失败计满十次锁定，不续期，刚到期重新计数', async () => {
  let now = 1_800_000_000_000
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  await register('one')
  for (const body of [wrong, { ...wrong, username: 'unknown' }]) {
    const res = await login(body)
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'invalid_credentials' })
  }
  expect(await (await login()).json()).toEqual({ wrappedCode })
  const attempts = await Promise.all(Array.from({ length: 12 }, () => login(wrong)))
  expect(attempts.filter(r => r.status === 401)).toHaveLength(9)
  expect(attempts.filter(r => r.status === 429)).toHaveLength(3)
  const locked = await login()
  expect(locked.headers.get('Retry-After')).toBe('900')
  expect(await locked.json()).toEqual({ error: 'locked', retryAfter: 900 })
  now += 899999
  const last = await login()
  expect(last.headers.get('Retry-After')).toBe('1')
  expect(await last.json()).toEqual({ error: 'locked', retryAfter: 1 })
  now++
  expect((await login(wrong)).status).toBe(401)
  expect((await login()).status).toBe(200)
})

it('登录更新缺失 meta 时不放行，也不抛 500', async () => {
  await register('one')
  const batch = server.db.batch.bind(server.db)
  vi.spyOn(server.db, 'batch').mockImplementationOnce(async statements => {
    const results = await batch(statements)
    Reflect.deleteProperty(results[0], 'meta')
    return results
  })
  expect((await login()).status).toBe(401)
})

it('重编码只看流字节数，未编码仍严格核对长度', async () => {
  const request = (encoding: string, length: string, data = credentials) =>
    call('account/login', undefined, data, 'POST', { 'Content-Encoding': encoding, 'Content-Length': length })
  await register('one')
  expect((await request('identity', '1')).status).toBe(400)
  expect((await request('IDENTITY', '4097')).status).toBe(413)
  expect((await request('br', '1')).status).toBe(200)
  expect((await request('gzip', '4097')).status).toBe(200)
  const pad = 4096 - Buffer.byteLength(JSON.stringify(credentials))
  const padded = (n: number) => ({ ...credentials, username: credentials.username + ' '.repeat(n) })
  expect((await request('gzip', '1', padded(pad))).status).toBe(200)
  expect((await request('gzip', '1', padded(pad + 1))).status).toBe(413)
})

it('账号异常日志不带查询串、错误正文或请求内容', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(server.db, 'prepare').mockImplementationOnce(() => { throw new TypeError('private') })
  const res = await call('account/login?query=private', undefined, credentials)
  expect(res.status).toBe(500)
  expect(await res.json()).toEqual({ error: 'internal_error' })
  expect(log.mock.calls).toEqual([['[rishi-api]', '/api/account/login', 'TypeError']])
})

it('只有对应账本令牌能重设，锁定时可恢复，新密码立即可用', async () => {
  await create('two')
  await register('one')
  const change = (token?: string) => call('account/password', token, { ...account, ...wrong })
  expect((await change()).status).toBe(401)
  expect((await change('two')).status).toBe(403)
  await Promise.all(Array.from({ length: 10 }, () => login(wrong)))
  expect((await login()).status).toBe(429)
  expect((await change('one')).status).toBe(200)
  expect((await login()).status).toBe(401)
  expect((await login(wrong)).status).toBe(200)
})
