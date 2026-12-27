import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createSqliteD1, type SqliteDatabase } from './sqliteD1'
import { resolve } from 'node:path'
import type { D1Database, Fetcher } from '@cloudflare/workers-types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readBoundedBody } from '../worker/http'
import { clearSetupCodeRateLimit, handleRequest, MAX_LEDGER_BYTES, type Env } from '../worker/index'

const TOKEN_A = 'tok-device-alpha-very-secret-001'
const TOKEN_B = 'tok-device-beta-very-secret-002'
const SETUP_CODE = 'setup-code-for-test-only-987'

const sha256Hex = (value: string) => createHash('sha256').update(value).digest('hex')

function apiRequest(method: string, path = '/api/ledger', options: {
  token?: string
  authHeader?: string
  ifMatch?: string
  ifNoneMatch?: string
  setupCode?: string
  body?: BodyInit | null
  headers?: Record<string, string>
} = {}): Request {
  const headers = new Headers(options.headers)
  if (options.authHeader !== undefined) headers.set('Authorization', options.authHeader)
  else if (options.token) headers.set('Authorization', `Bearer ${options.token}`)
  if (options.ifMatch !== undefined) headers.set('If-Match', options.ifMatch)
  if (options.ifNoneMatch !== undefined) headers.set('If-None-Match', options.ifNoneMatch)
  if (options.setupCode !== undefined) headers.set('X-Setup-Code', options.setupCode)
  const init: RequestInit & { duplex?: 'half' } = { method, headers }
  if (options.body !== undefined) {
    init.body = options.body
    if (options.body instanceof ReadableStream) init.duplex = 'half'
  }
  return new Request(`https://rishi-ledger.example${path}`, init)
}

function parseJsonc(text: string): unknown {
  const stripped = text.replace(/^\s*\/\/.*$/gm, '')
  return JSON.parse(stripped)
}

describe('Cloudflare Worker /api/ledger', () => {
  let sqlite: { db: D1Database; raw: SqliteDatabase }
  let assetsFetch: ReturnType<typeof vi.fn>
  let env: Env

  beforeEach(() => {
    clearSetupCodeRateLimit()
    sqlite = createSqliteD1()
    assetsFetch = vi.fn(async () => new Response('static-ok', { status: 200 }))
    env = { DB: sqlite.db, ASSETS: { fetch: assetsFetch } as unknown as Fetcher, SETUP_CODE }
  })
  afterEach(() => {
    clearSetupCodeRateLimit()
    vi.restoreAllMocks()
  })

  it.each([
    ['https://localhost', '/api/ledger', 'PUT'],
    ['http://localhost', '/api/account/login', 'POST'],
    ['capacitor://localhost', '/api/ai/chat', 'POST']
  ])('原生来源 %s 的 %s 预检无需凭据', async (Origin, path, method) => {
    const res = await handleRequest(apiRequest('OPTIONS', path, {
      headers: { Origin, 'Access-Control-Request-Method': method }
    }), env)
    expect(res.status).toBe(204)
    expect(res.body).toBeNull()
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(Origin)
    expect(res.headers.get('Access-Control-Allow-Methods')).toBe('GET, POST, PUT, DELETE, OPTIONS')
    expect(res.headers.get('Access-Control-Allow-Headers')).toBe('Authorization, Content-Type, If-Match, If-None-Match, X-Setup-Code, X-AI-Base')
    expect(res.headers.get('Access-Control-Max-Age')).toBe('86400')
    expect(res.headers.get('Vary')).toBe('Origin')
  })

  it.each(['https://evil.example', 'https://localhost.evil.example', 'https://localhost:443', 'null'])(
    '不向 %s 开放预检或实际响应，也不转发 AI 请求', async Origin => {
      const send = vi.fn()
      const preflight = await handleRequest(apiRequest('OPTIONS', '/api/ai/chat', {
        headers: { Origin, 'Access-Control-Request-Method': 'POST' }
      }), env, send)
      const post = await handleRequest(apiRequest('POST', '/api/ai/chat', {
        token: TOKEN_A, headers: { Origin, 'Content-Type': 'application/json' }, body: '{}'
      }), env, send)
      expect(preflight.status).toBe(204)
      expect(post.status).toBe(403)
      expect(preflight.headers.has('Access-Control-Allow-Origin')).toBe(false)
      expect(post.headers.has('Access-Control-Allow-Origin')).toBe(false)
      expect(send).not.toHaveBeenCalled()
    }
  )

  it('原生账本请求可读取版本和时间，空响应和错误响应同样开放', async () => {
    const headers = { Origin: 'https://localhost' }
    const call = (method: string, options = {}) =>
      handleRequest(apiRequest(method, '/api/ledger', { headers, token: TOKEN_A, ...options }), env)
    const created = await call('PUT', { ifNoneMatch: '*', setupCode: SETUP_CODE, body: 'cipher' })
    const read = await call('GET')
    const cached = await call('GET', { ifNoneMatch: '"1"' })
    const removed = await call('DELETE')
    const missing = await call('GET')
    expect([created, read, cached, removed, missing].map(r => r.status)).toEqual([201, 200, 304, 204, 404])
    expect(await read.text()).toBe('cipher')
    expect(cached.headers.get('ETag')).toBe('"1"')
    for (const res of [created, read, cached, removed, missing]) {
      expect(res.headers.get('Access-Control-Allow-Origin')).toBe(headers.Origin)
      expect(res.headers.get('Access-Control-Expose-Headers')).toBe('ETag, X-Server-Time, Retry-After')
      expect(res.headers.get('Vary')).toBe('Origin')
      expect(res.headers.has('X-Server-Time')).toBe(true)
    }
  })

  it('原生 AI 请求可通过同源转发器并读取响应', async () => {
    const send = vi.fn(async () => new Response('ok'))
    const req = apiRequest('POST', '/api/ai/chat', {
      token: TOKEN_A, headers: { Origin: 'https://localhost', 'Content-Type': 'application/json' }, body: '{}'
    })
    const res = await handleRequest(req, env, send)
    expect(res.status).toBe(200)
    expect(send).toHaveBeenCalledOnce()
    expect(await res.text()).toBe('ok')
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://localhost')
    expect(res.headers.get('Access-Control-Expose-Headers')).toBe('ETag, X-Server-Time, Retry-After')
    expect(res.headers.get('Vary')).toBe('Origin')
  })

  it('缺少或格式错误的 Authorization 返回 401，且不回显令牌', async () => {
    const cases = [
      undefined,
      'Basic dXNlcjpwYXNz',
      'Bearer ',
      'Bearer token with space'
    ]
    for (const method of ['GET', 'PUT', 'DELETE']) {
      for (const authHeader of cases) {
        const res = await handleRequest(apiRequest(method, '/api/ledger', { authHeader }), env)
        expect(res.status).toBe(401)
        const text = await res.text()
        if (authHeader) expect(text).not.toContain(authHeader)
        expect(res.headers.get('Cache-Control')).toBe('no-store')
        expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
        expect(Number(res.headers.get('X-Server-Time'))).toBeGreaterThan(0)
      }
    }
  })

  it('首次创建需 If-None-Match: * 与正确 X-Setup-Code，库里只存令牌 SHA-256', async () => {
    const cipher = new Uint8Array([9, 8, 7, 6, 5, 4, 3, 2, 1])

    // 未配置 SETUP_CODE 时 fail closed -> 503
    const resUnset = await handleRequest(apiRequest('PUT', '/api/ledger', {
      token: TOKEN_A,
      ifNoneMatch: '*',
      setupCode: SETUP_CODE,
      body: cipher
    }), { ...env, SETUP_CODE: '' })
    expect(resUnset.status).toBe(503)

    // 缺失或错误的 X-Setup-Code -> 403 且不泄露
    for (const badCode of [undefined, 'wrong-setup-code']) {
      const res = await handleRequest(apiRequest('PUT', '/api/ledger', {
        token: TOKEN_A,
        ifNoneMatch: '*',
        setupCode: badCode,
        body: cipher
      }), env)
      expect(res.status).toBe(403)
      const text = await res.text()
      expect(text).not.toContain(SETUP_CODE)
      if (badCode) expect(text).not.toContain(badCode)
    }

    // 空正文 -> 400
    const resEmpty = await handleRequest(apiRequest('PUT', '/api/ledger', {
      token: TOKEN_A,
      ifNoneMatch: '*',
      setupCode: SETUP_CODE,
      body: new Uint8Array(0)
    }), env)
    expect(resEmpty.status).toBe(400)

    // 合法首次创建 -> 201 + ETag: "1"
    const resCreate = await handleRequest(apiRequest('PUT', '/api/ledger', {
      token: TOKEN_A,
      ifNoneMatch: '*',
      setupCode: SETUP_CODE,
      body: cipher
    }), env)
    expect(resCreate.status).toBe(201)
    expect(resCreate.headers.get('ETag')).toBe('"1"')
    expect(Number(resCreate.headers.get('X-Server-Time'))).toBeGreaterThan(0)
    const created = await resCreate.json() as { revision: number; updatedAt: number }
    expect(created.revision).toBe(1)
    expect(created.updatedAt).toBeGreaterThan(0)

    // 直接查 SQLite，确认只存 SHA-256 哈希，没有明文令牌
    const rows = sqlite.raw.prepare('SELECT id, revision FROM ledgers').all() as Array<{ id: string; revision: number }>
    expect(rows).toEqual([{ id: sha256Hex(TOKEN_A), revision: 1 }])
    expect(rows[0].id).toMatch(/^[a-f0-9]{64}$/)
    expect(rows[0].id).not.toBe(TOKEN_A)

    // 重复首次创建 -> 412 且原内容不变
    const resDup = await handleRequest(apiRequest('PUT', '/api/ledger', {
      token: TOKEN_A,
      ifNoneMatch: '*',
      setupCode: SETUP_CODE,
      body: new Uint8Array([99])
    }), env)
    expect(resDup.status).toBe(412)

    // GET 返回完全相同的密文（验证兼容 D1 返回 number[] BLOB）
    const resGet = await handleRequest(apiRequest('GET', '/api/ledger', { token: TOKEN_A }), env)
    expect(resGet.status).toBe(200)
    expect(resGet.headers.get('ETag')).toBe('"1"')
    expect(resGet.headers.get('Content-Type')).toBe('application/octet-stream')
    expect(resGet.headers.get('Cache-Control')).toBe('no-store')
    expect(resGet.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(Number(resGet.headers.get('X-Server-Time'))).toBeGreaterThan(0)
    expect(new Uint8Array(await resGet.arrayBuffer())).toEqual(cipher)

    // GET 带匹配 If-None-Match -> 304，不匹配 -> 200
    const res304 = await handleRequest(apiRequest('GET', '/api/ledger', { token: TOKEN_A, ifNoneMatch: '"1"' }), env)
    expect(res304.status).toBe(304)
    expect(res304.headers.get('ETag')).toBe('"1"')
    expect((await res304.arrayBuffer()).byteLength).toBe(0)

    const res200 = await handleRequest(apiRequest('GET', '/api/ledger', { token: TOKEN_A, ifNoneMatch: '"99"' }), env)
    expect(res200.status).toBe(200)

    // 错误令牌读不到数据 -> 404
    const resWrong = await handleRequest(apiRequest('GET', '/api/ledger', { token: TOKEN_B }), env)
    expect(resWrong.status).toBe(404)
    expect(resWrong.headers.get('Cache-Control')).toBe('no-store')
  })

  it('If-Match 条件更新原子递增，版本不一致或不存在返回 412，缺少或畸形条件头返回 428 / 400', async () => {
    const body1 = new Uint8Array([1, 2, 3])
    const body2 = new Uint8Array([4, 5, 6, 7])

    // 缺少条件头 -> 428
    expect((await handleRequest(apiRequest('PUT', '/api/ledger', { token: TOKEN_A, body: body1 }), env)).status).toBe(428)
    // 同时带 If-Match 与 If-None-Match -> 400
    expect((await handleRequest(apiRequest('PUT', '/api/ledger', { token: TOKEN_A, ifMatch: '"1"', ifNoneMatch: '*', body: body1 }), env)).status).toBe(400)
    // If-None-Match 非 * -> 400
    expect((await handleRequest(apiRequest('PUT', '/api/ledger', { token: TOKEN_A, ifNoneMatch: '"1"', body: body1 }), env)).status).toBe(400)
    // 畸形 If-Match -> 400
    for (const bad of ['1', '"0"', '"abc"', '*']) {
      expect((await handleRequest(apiRequest('PUT', '/api/ledger', { token: TOKEN_A, ifMatch: bad, body: body1 }), env)).status).toBe(400)
    }
    // 不存在的账本带 If-Match -> 412
    expect((await handleRequest(apiRequest('PUT', '/api/ledger', { token: TOKEN_A, ifMatch: '"1"', body: body1 }), env)).status).toBe(412)

    // 创建 v1
    expect((await handleRequest(apiRequest('PUT', '/api/ledger', { token: TOKEN_A, ifNoneMatch: '*', setupCode: SETUP_CODE, body: body1 }), env)).status).toBe(201)

    // 用 If-Match: "1" 更新（不需要 X-Setup-Code）-> 200 + ETag: "2"
    const resUpd = await handleRequest(apiRequest('PUT', '/api/ledger', { token: TOKEN_A, ifMatch: '"1"', body: body2 }), env)
    expect(resUpd.status).toBe(200)
    expect(resUpd.headers.get('ETag')).toBe('"2"')
    expect(((await resUpd.json()) as { revision: number }).revision).toBe(2)

    // 过期版本 If-Match: "1" -> 412，数据仍为 v2
    expect((await handleRequest(apiRequest('PUT', '/api/ledger', { token: TOKEN_A, ifMatch: '"1"', body: new Uint8Array([99]) }), env)).status).toBe(412)
    const resGet = await handleRequest(apiRequest('GET', '/api/ledger', { token: TOKEN_A }), env)
    expect(resGet.headers.get('ETag')).toBe('"2"')
    expect(new Uint8Array(await resGet.arrayBuffer())).toEqual(body2)
  })

  it('严格限制正文不超过 1.8 MB（含无 Content-Length 的流式请求）', async () => {
    const exact = new Uint8Array(MAX_LEDGER_BYTES)
    exact[0] = 42
    exact[exact.length - 1] = 84

    const resOk = await handleRequest(apiRequest('PUT', '/api/ledger', {
      token: TOKEN_A,
      ifNoneMatch: '*',
      setupCode: SETUP_CODE,
      body: exact
    }), env)
    expect(resOk.status).toBe(201)

    // 带 Content-Length 超限 -> 413
    const resTooBig = await handleRequest(apiRequest('PUT', '/api/ledger', {
      token: TOKEN_A,
      ifMatch: '"1"',
      body: new Uint8Array(MAX_LEDGER_BYTES + 1),
      headers: { 'Content-Length': String(MAX_LEDGER_BYTES + 1) }
    }), env)
    expect(resTooBig.status).toBe(413)

    // 流式上传且没有 Content-Length 超限 -> 413
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(MAX_LEDGER_BYTES))
        controller.enqueue(new Uint8Array([1]))
        controller.close()
      }
    })
    const resStreamBig = await handleRequest(apiRequest('PUT', '/api/ledger', {
      token: TOKEN_A,
      ifMatch: '"1"',
      body: stream
    }), env)
    expect(resStreamBig.status).toBe(413)

    // 数据库仍保持 exact 版本 1
    const resGet = await handleRequest(apiRequest('GET', '/api/ledger', { token: TOKEN_A }), env)
    expect(resGet.headers.get('ETag')).toBe('"1"')
    expect((await resGet.arrayBuffer()).byteLength).toBe(MAX_LEDGER_BYTES)
  })

  it('正文读取超时取消 reader 并返回 request_timeout', async () => {
    let cancelled = false
    let later: ReturnType<typeof setTimeout> | undefined
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1]))
        later = setTimeout(() => controller.enqueue(new Uint8Array([2])), 100)
      },
      cancel() {
        cancelled = true
        if (later !== undefined) clearTimeout(later)
      }
    })
    const request = apiRequest('PUT', undefined, { token: TOKEN_A, body: stream })
    const result = await readBoundedBody(request, 1024, 20)
    expect(result).toEqual({ ok: false, status: 408, code: 'request_timeout' })
    expect(cancelled).toBe(true)
  })

  it('首次建账错误口令按 IP 十分钟滑窗限流，正确口令也不能绕过', async () => {
    let now = 1_800_000_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const ip = { 'CF-Connecting-IP': '203.0.113.7' }
    for (let index = 0; index < 10; index += 1) {
      const failed = await handleRequest(apiRequest('PUT', undefined, {
        token: TOKEN_A, ifNoneMatch: '*', setupCode: 'wrong', body: 'cipher', headers: ip
      }), env)
      expect(failed.status).toBe(403)
    }
    const limited = await handleRequest(apiRequest('PUT', undefined, {
      token: TOKEN_A, ifNoneMatch: '*', setupCode: SETUP_CODE, body: 'cipher', headers: ip
    }), env)
    expect(limited.status).toBe(429)
    expect(limited.headers.get('Retry-After')).toBe('600')
    expect(await limited.json()).toEqual({ error: 'rate_limited' })

    const otherIp = await handleRequest(apiRequest('PUT', undefined, {
      token: TOKEN_B, ifNoneMatch: '*', setupCode: SETUP_CODE, body: 'cipher', headers: { 'CF-Connecting-IP': '203.0.113.8' }
    }), env)
    expect(otherIp.status).toBe(201)
    now += 599_000
    const soon = await handleRequest(apiRequest('PUT', undefined, {
      token: TOKEN_A, ifNoneMatch: '*', setupCode: SETUP_CODE, body: 'cipher', headers: ip
    }), env)
    expect(soon.status).toBe(429)
    expect(soon.headers.get('Retry-After')).toBe('1')
    now += 1_000
    const recovered = await handleRequest(apiRequest('PUT', undefined, {
      token: TOKEN_A, ifNoneMatch: '*', setupCode: SETUP_CODE, body: 'cipher', headers: ip
    }), env)
    expect(recovered.status).toBe(201)
  })

  it('DELETE 幂等删除当前令牌对应的账本，不影响其他令牌，之后可重新创建', async () => {
    await handleRequest(apiRequest('PUT', '/api/ledger', {
      token: TOKEN_A,
      ifNoneMatch: '*',
      setupCode: SETUP_CODE,
      body: new Uint8Array([1, 2])
    }), env)

    // 错误令牌删除不影响 TOKEN_A
    expect((await handleRequest(apiRequest('DELETE', '/api/ledger', { token: TOKEN_B }), env)).status).toBe(204)
    expect((await handleRequest(apiRequest('GET', '/api/ledger', { token: TOKEN_A }), env)).status).toBe(200)

    // 删除 TOKEN_A
    expect((await handleRequest(apiRequest('DELETE', '/api/ledger', { token: TOKEN_A }), env)).status).toBe(204)
    expect((await handleRequest(apiRequest('GET', '/api/ledger', { token: TOKEN_A }), env)).status).toBe(404)

    // 可重新创建
    const resRecreate = await handleRequest(apiRequest('PUT', '/api/ledger', {
      token: TOKEN_A,
      ifNoneMatch: '*',
      setupCode: SETUP_CODE,
      body: new Uint8Array([3, 4])
    }), env)
    expect(resRecreate.status).toBe(201)
    expect(resRecreate.headers.get('ETag')).toBe('"1"')
  })

  it('内部异常只记录路由和异常类型，不泄露令牌、密钥、密文与内部报错', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const sensitivePayload = 'SUPER-SECRET-CIPHERTEXT'

    const brokenDb = {
      prepare: () => ({
        bind: () => ({
          first: async () => { throw new Error(`boom ${TOKEN_A} ${SETUP_CODE} ${sensitivePayload}`) },
          run: async () => { throw new Error(`boom ${TOKEN_A} ${SETUP_CODE} ${sensitivePayload}`) }
        })
      })
    } as unknown as D1Database

    const res = await handleRequest(apiRequest('GET', '/api/ledger', {
      token: TOKEN_A, headers: { Origin: 'http://localhost' }
    }), { ...env, DB: brokenDb })
    expect(res.status).toBe(500)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost')
    expect(res.headers.get('Access-Control-Expose-Headers')).toBe('ETag, X-Server-Time, Retry-After')
    const text = await res.text()
    expect(text).toBe(JSON.stringify({ error: 'internal_error' }))
    expect(text).not.toContain(TOKEN_A)
    expect(text).not.toContain(SETUP_CODE)
    expect(text).not.toContain(sensitivePayload)
    expect(logSpy).not.toHaveBeenCalled()
    expect(warnSpy).not.toHaveBeenCalled()
    expect(errSpy.mock.calls).toEqual([['[rishi-api]', '/api/ledger', 'Error']])

    vi.restoreAllMocks()
  })

  it('路由隔离：方法不支持返回 405，未知 /api/* 不回落静态资源，非 /api/* 交给 ASSETS', async () => {
    const res405 = await handleRequest(apiRequest('POST', '/api/ledger', { token: TOKEN_A }), env)
    expect(res405.status).toBe(405)
    expect(res405.headers.get('Allow')).toBe('GET, PUT, DELETE')

    const resApi404 = await handleRequest(new Request('https://rishi-ledger.example/api/unknown'), env)
    expect(resApi404.status).toBe(404)
    expect(assetsFetch).not.toHaveBeenCalled()

    const resStatic = await handleRequest(new Request('https://rishi-ledger.example/'), env)
    expect(resStatic.status).toBe(200)
    expect(await resStatic.text()).toBe('static-ok')
    expect(assetsFetch).toHaveBeenCalledTimes(1)
  })

  it('并发更新只有一个成功，过期或畸形条件不能删除新版本', async () => {
    const call = (method: string, options = {}) => handleRequest(apiRequest(method, undefined, { token: TOKEN_A, ...options }), env)
    await call('PUT', { ifNoneMatch: '*', setupCode: SETUP_CODE, body: 'first' })
    const writes = await Promise.all(['one', 'two'].map(body => call('PUT', { ifMatch: '"1"', body })))
    expect(writes.map(r => r.status).sort()).toEqual([200, 412])
    expect((await call('DELETE', { ifMatch: '"1"' })).status).toBe(412)
    expect((await call('DELETE', { ifMatch: 'W/"2"' })).status).toBe(400)
    expect((await call('DELETE', { ifNoneMatch: '*' })).status).toBe(400)
    expect((await call('GET')).headers.get('ETag')).toBe('"2"')
    expect((await call('DELETE', { ifMatch: '"2"' })).status).toBe(204)
    expect((await call('DELETE', { ifMatch: '"2"' })).status).toBe(412)
  })

  it('条件读取支持弱标签、列表和通配符，If-Match 先做强比较', async () => {
    const token = TOKEN_A
    await handleRequest(apiRequest('PUT', undefined, { token, ifNoneMatch: '*', setupCode: SETUP_CODE, body: 'first' }), env)
    for (const ifNoneMatch of ['W/"1"', '"2", "1"', '*']) {
      const res = await handleRequest(apiRequest('GET', undefined, { token, ifNoneMatch }), env)
      expect(res.status).toBe(304)
      expect(res.body).toBeNull()
      expect(res.headers.get('Cache-Control')).toBe('no-store')
    }
    for (const ifMatch of ['W/"1"', '"2"']) {
      expect((await handleRequest(apiRequest('GET', undefined, { token, ifMatch, ifNoneMatch: '*' }), env)).status).toBe(412)
    }
  })

  it.each(['1.5', '0x1', '2', '1e0'])('不写入长度头异常或截断的正文 %s', async length => {
    const req = apiRequest('PUT', undefined, {
      token: TOKEN_A, ifNoneMatch: '*', setupCode: SETUP_CODE, body: 'a', headers: { 'Content-Length': length }
    })
    expect((await handleRequest(req, env)).status).toBe(400)
    expect((await handleRequest(apiRequest('GET', undefined, { token: TOKEN_A }), env)).status).toBe(404)
  })

  it('拒绝拼接的 Bearer 和空白开启口令配置，并兼容含尾随换行的 SETUP_CODE', async () => {
    expect.soft((await handleRequest(apiRequest('GET', undefined, { authHeader: 'Bearer abc,def' }), env)).status).toBe(401)
    const req = apiRequest('PUT', undefined, { token: TOKEN_A, ifNoneMatch: '*', setupCode: SETUP_CODE, body: 'a' })
    expect((await handleRequest(req, { ...env, SETUP_CODE: '  ' })).status).toBe(503)
    const reqTrim = apiRequest('PUT', undefined, { token: TOKEN_A, ifNoneMatch: '*', setupCode: SETUP_CODE, body: 'a' })
    expect((await handleRequest(reqTrim, { ...env, SETUP_CODE: ` ${SETUP_CODE}\r\n` })).status).toBe(201)
  })

  it('API 根路径也不能落到静态站，无 Origin 的 HEAD 和 OPTIONS 仍返回 405', async () => {
    expect((await handleRequest(apiRequest('GET', '/api?x=1'), env)).status).toBe(404)
    expect(assetsFetch).not.toHaveBeenCalled()
    for (const method of ['HEAD', 'OPTIONS']) {
      const res = await handleRequest(apiRequest(method), env)
      expect(res.status).toBe(405)
      expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
      expect(res.headers.get('Cache-Control')).toBe('no-store')
    }
  })

  it('部署入口只导出 Worker 处理器，避免 workerd 把常量当处理器加载', async () => {
    const { main } = parseJsonc(readFileSync('wrangler.jsonc', 'utf8')) as { main: string }
    // 不能转成 file:// 地址：中文路径会被编码，vitest 找不到文件
    const entry = await import(/* @vite-ignore */ resolve(main))
    expect(Object.keys(entry)).toEqual(['default'])
    expect(entry.default.fetch).toBeTypeOf('function')
  })

  it('wrangler.jsonc 与迁移目录配置正确', () => {
    const config = parseJsonc(readFileSync(resolve(process.cwd(), 'wrangler.jsonc'), 'utf8')) as {
      name: string
      main: string
      assets: { directory: string; binding: string; run_worker_first: string[] }
      d1_databases: Array<{ binding: string; database_name: string; migrations_dir: string }>
    }
    expect(config.name).toBe('rishi-ledger')
    expect(existsSync(resolve(process.cwd(), config.main))).toBe(true)
    expect(config.assets.directory).toBe('./dist')
    expect(config.assets.binding).toBe('ASSETS')
    expect(config.assets.run_worker_first).toContain('/api/*')
    expect(config.d1_databases[0].binding).toBe('DB')
    expect(config.d1_databases[0].database_name).toBe('rishi-ledger')
    expect(existsSync(resolve(process.cwd(), config.d1_databases[0].migrations_dir, '0001_create_ledgers.sql'))).toBe(true)
  })
})
