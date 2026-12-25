import { createServer, request as httpRequest, IncomingMessage, ServerResponse, type Server } from 'node:http'
import { Socket } from 'node:net'
import type { AddressInfo } from 'node:net'
import type { D1Database } from '@cloudflare/workers-types'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { relay } from '../vite.local-api'
import { MAX_RELAY_BYTES, relayAI } from '../worker/aiRelay'
import { handleRequest, type Env } from '../worker/index'

const UPSTREAM = 'https://open.bigmodel.cn/api/paas/v4/chat/completions'
const KEY = 'zhipu-secret-key.abc123'
const ORIGIN = 'https://app.example'
const URL_ = `${ORIGIN}/api/ai/chat`
const BODY = '{"model":"glm-4v","messages":[]}'

const okSend = () => vi.fn<typeof fetch>(async () => new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/json' } }))
const make = (headers: Record<string, string> = {}, body: BodyInit | null = BODY, method = 'POST', url = URL_) =>
  new Request(url, { method, body: method === 'GET' ? null : body, headers: { Origin: ORIGIN, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', ...headers } })
const errorMessage = async (response: Response) => ((await response.json()) as { error: { message: string } }).error.message

describe('智谱转发规则', () => {
  it.each(['1', 'null', 'k'])('短 Key %s 不替换成功响应中的普通字段或数值', async key => {
    const json = '{"ok":true,"index":1,"logprobs":null}'
    const res = await relayAI(make({ Authorization: 'Bearer ' + key }), async () =>
      new Response(json, { headers: { 'Content-Type': 'application/json' } }))
    expect(await res.text()).toBe(json)
  })

  it.each([
    ['Application/JSON ; charset="utf-8"; format=test', 'application/json'],
    ['application/problem+json; profile=test', 'application/problem+json'],
    ['TEXT/EVENT-STREAM; other=test', 'text/event-stream'],
    ['text/html; type=application/json', 'text/plain']
  ])('按媒体类型规范化 %s 并剔除上游参数', async (input, output) => {
    const res = await relayAI(make(), async () => new Response('{}', { headers: { 'Content-Type': input } }))
    expect(res.headers.get('Content-Type')).toBe(output + '; charset=utf-8')
  })

  it('智谱接受旧版可见字符组成的 Key', async () => {
    const send = okSend()
    const Authorization = 'Bearer demo:id=value'
    expect((await relayAI(make({ Authorization }), send)).status).toBe(200)
    expect(new Headers(send.mock.calls[0][1]?.headers).get('Authorization')).toBe(Authorization)
  })

  it('上游跳转时即使正文取消失败，也返回有安全头的 502', async () => {
    const body = new ReadableStream({ cancel() { throw new Error('broken redirect body') } })
    const res = await handleRequest(make(), {} as Env, async () => new Response(body, { status: 307 }))
    expect(res.status).toBe(502)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(await errorMessage(res)).toContain('跳转')
  })

  it('智谱分块错误响应中的 Key 跨块也要打码，首段及时返回', async () => {
    const encoder = new TextEncoder()
    let source!: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({ start(controller) { source = controller } })
    const res = await relayAI(make(), async () => new Response(body, { status: 429, headers: { 'Content-Type': 'text/event-stream' } }))
    const reader = res.body!.getReader()
    source.enqueue(encoder.encode('data: 开始\n\n'))
    const decoder = new TextDecoder()
    expect(decoder.decode((await reader.read()).value)).toBe('data: 开始\n\n')
    source.enqueue(encoder.encode('data: ' + KEY.slice(0, 6)))
    source.enqueue(encoder.encode(KEY.slice(6) + '\n\n'))
    source.close()
    let output = ''
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      output += decoder.decode(chunk.value)
    }
    expect(output).toBe('data: ***\n\n')
  })

  it('上游报错正文和类型不回显 Key，拒绝作为本站 HTML 执行', async () => {
    const res = await relayAI(make(), async () => new Response('bad ' + KEY, {
      status: 502, headers: { 'Content-Type': 'text/html; x=' + KEY }
    }))
    expect(res.status).toBe(502)
    expect.soft(await res.text()).not.toContain(KEY)
    expect.soft(res.headers.get('Content-Type')).toBe('text/plain; charset=utf-8')
    expect(res.headers.get('Content-Security-Policy')).toContain("default-src 'none'")
  })

  it('中途取消不会发出请求或误报上游掉线', async () => {
    const aborter = new AbortController()
    const send = okSend()
    const request = new Request(make(), { signal: aborter.signal })
    aborter.abort()
    expect((await relayAI(request, send)).status).toBe(499)
    expect(send).not.toHaveBeenCalled()
  })

  it('转发限时 90 秒，超时中断上游并给出 504', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort(new DOMException('', 'TimeoutError')))
    const send = vi.fn<typeof fetch>(async (_, init) => {
      init?.signal?.throwIfAborted()
      return new Response('unexpected')
    })
    vi.stubGlobal('fetch', send)
    try {
      const res = await handleRequest(make(), {} as Env)
      expect(res.status).toBe(504)
      expect(timeout).toHaveBeenCalledWith(90_000)
      expect(send.mock.calls[0][1]?.signal?.aborted).toBe(true)
    } finally {
      vi.unstubAllGlobals()
      timeout.mockRestore()
    }
  })

  it('只收 POST，其余 405 并声明 Allow', async () => {
    const send = okSend()
    for (const method of ['GET', 'PUT', 'DELETE']) {
      const response = await relayAI(make({}, null, method), send)
      expect(response.status).toBe(405)
      expect(response.headers.get('Allow')).toBe('POST')
    }
    expect(send).not.toHaveBeenCalled()
  })

  it.each([
    ['没有 Origin', { Origin: '' }],
    ['Origin 是别的网站', { Origin: 'https://evil.example' }],
    ['Origin 端口不同', { Origin: 'https://app.example:8443' }],
    ['Origin 协议不同', { Origin: 'http://app.example' }]
  ])('%s返回 403', async (_, headers) => {
    const send = okSend()
    const request = make(headers)
    if (!headers.Origin) request.headers.delete('Origin')
    expect((await relayAI(request, send)).status).toBe(403)
    expect(send).not.toHaveBeenCalled()
  })

  it.each([['缺少 Authorization', ''], ['不是 Bearer', 'Basic abc'], ['Bearer 后面是空的', 'Bearer ']])('%s返回 401', async (_, auth) => {
    const send = okSend()
    const request = make()
    if (auth) request.headers.set('Authorization', auth)
    else request.headers.delete('Authorization')
    expect((await relayAI(request, send)).status).toBe(401)
    expect(send).not.toHaveBeenCalled()
  })

  it.each(['text/plain', 'application/x-www-form-urlencoded', 'application/jsonx'])('Content-Type 为 %s 返回 415', async (type) => {
    const send = okSend()
    expect((await relayAI(make({ 'Content-Type': type }), send)).status).toBe(415)
    expect(send).not.toHaveBeenCalled()
  })

  it('application/json 允许带 charset', async () => {
    const send = okSend()
    expect((await relayAI(make({ 'Content-Type': 'application/json; charset=utf-8' }), send)).status).toBe(200)
  })

  it('Content-Length 超限直接 413，不读正文', async () => {
    const send = okSend()
    const request = make({ 'Content-Length': String(MAX_RELAY_BYTES + 1) })
    expect((await relayAI(request, send)).status).toBe(413)
    expect(send).not.toHaveBeenCalled()
  })

  it('没有 Content-Length 但实际读超限也是 413', async () => {
    const send = okSend()
    const chunk = new Uint8Array(1024 * 1024)
    let sent = 0
    const stream = new ReadableStream<Uint8Array>({ pull(controller) { if (sent++ > 9) return controller.close(); controller.enqueue(chunk) } })
    const request = new Request(URL_, { method: 'POST', body: stream, duplex: 'half', headers: { Origin: ORIGIN, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' } } as RequestInit)
    expect(request.headers.get('Content-Length')).toBeNull()
    const response = await relayAI(request, send)
    expect(response.status).toBe(413)
    expect(await errorMessage(response)).toBeTruthy()
    expect(send).not.toHaveBeenCalled()
  })

  it('空正文返回 400', async () => {
    const send = okSend()
    expect((await relayAI(make({}, ''), send)).status).toBe(400)
    expect(send).not.toHaveBeenCalled()
  })

  it('目标写死，上游只收到 Authorization 和 Content-Type，且不跟随跳转', async () => {
    const send = okSend()
    const request = make({ Cookie: 'sid=1', 'X-Forwarded-For': '1.2.3.4', 'X-Target': 'https://evil.example' }, BODY, 'POST', `${URL_}?url=https://evil.example&x=1`)
    await relayAI(request, send)
    expect(send).toHaveBeenCalledTimes(1)
    const [url, init] = send.mock.calls[0]
    expect(url).toBe(UPSTREAM)
    expect(init?.method).toBe('POST')
    expect(init?.redirect).toBe('manual')
    expect(init?.signal).toBe(request.signal)
    expect(Object.fromEntries(new Headers(init?.headers).entries())).toEqual({ authorization: `Bearer ${KEY}`, 'content-type': 'application/json' })
    expect(new TextDecoder().decode(init?.body as Uint8Array)).toBe(BODY)
  })

  it('上游 3xx 按 502 处理，不带出跳转地址', async () => {
    const send = vi.fn<typeof fetch>(async () => new Response(null, { status: 302, headers: { Location: 'https://evil.example/steal' } }))
    const response = await relayAI(make(), send)
    expect(response.status).toBe(502)
    expect(response.headers.get('Location')).toBeNull()
    expect(JSON.stringify(await response.json())).not.toContain('evil')
  })

  it('透传状态码、正文和 Content-Type，丢弃 Set-Cookie 等其他头', async () => {
    const send = vi.fn<typeof fetch>(async () => new Response('{"error":{"code":"1302","message":"rate"}}', {
      status: 429,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Set-Cookie': 'a=b', 'X-Upstream': '1', 'Content-Encoding': 'gzip' }
    }))
    const response = await relayAI(make(), send)
    expect(response.status).toBe(429)
    expect(await response.text()).toBe('{"error":{"code":"1302","message":"rate"}}')
    expect(response.headers.get('Content-Type')).toBe('application/json; charset=utf-8')
    expect(response.headers.get('Set-Cookie')).toBeNull()
    expect(response.headers.get('X-Upstream')).toBeNull()
    expect(response.headers.get('Content-Encoding')).toBeNull()
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
  })

  it('401 同样原样透传', async () => {
    const send = vi.fn<typeof fetch>(async () => new Response('{"error":{"message":"bad key"}}', { status: 401, headers: { 'Content-Type': 'application/json' } }))
    const response = await relayAI(make(), send)
    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ error: { message: 'bad key' } })
  })

  it('连不上上游返回 502，不泄漏 Key 和异常文字', async () => {
    const send = vi.fn<typeof fetch>(async () => { throw new TypeError(`connect ECONNREFUSED with ${KEY}`) })
    const response = await relayAI(make(), send)
    expect(response.status).toBe(502)
    const text = await response.text()
    expect(text).not.toContain(KEY)
    expect(text).not.toContain('ECONNREFUSED')
    expect(JSON.parse(text)).toEqual({ error: { message: expect.any(String) } })
  })

  it('自定义接口通过 X-AI-Base 转发到目标 /chat/completions，不透传 X-AI-Base/Cookie/Origin 且报错打码 Key', async () => {
    const send = vi.fn<typeof fetch>(async () => new Response('bad ' + KEY, {
      status: 401, headers: { 'Content-Type': 'text/plain' }
    }))
    const request = make(
      { 'X-AI-Base': 'https://api.megaseek.dev/v1/', Cookie: 'sid=1', 'X-Forwarded-For': '1.2.3.4' },
      BODY
    )
    const response = await relayAI(request, send)
    expect(response.status).toBe(401)
    expect(await response.text()).not.toContain(KEY)
    expect(send).toHaveBeenCalledTimes(1)
    const [url, init] = send.mock.calls[0]
    expect(url).toBe('https://api.megaseek.dev/v1/chat/completions')
    expect(init?.redirect).toBe('manual')
    expect(Object.fromEntries(new Headers(init?.headers).entries())).toEqual({
      authorization: `Bearer ${KEY}`,
      'content-type': 'application/json'
    })
  })

  it('自定义接口无 Key 返回 401，且文案不误报智谱', async () => {
    const send = okSend()
    const request = make({ 'X-AI-Base': 'https://api.megaseek.dev/v1' })
    request.headers.delete('Authorization')
    const response = await relayAI(request, send)
    expect(response.status).toBe(401)
    expect(await errorMessage(response)).toBe('缺少 API Key')
    expect(send).not.toHaveBeenCalled()
  })

  it.each([
    ['空白头不回退到智谱', '', 400],
    ['HTTP 非 HTTPS', 'http://api.megaseek.dev/v1', 400],
    ['非法 URL', 'not-a-url', 400],
    ['带凭据', 'https://user:pass@api.megaseek.dev/v1', 400],
    ['带查询参数', 'https://api.megaseek.dev/v1?x=1', 400],
    ['带片段', 'https://api.megaseek.dev/v1#frag', 400],
    ['localhost', 'https://localhost/v1', 403],
    ['localhost 尾点', 'https://localhost./v1', 403],
    ['子域 localhost', 'https://sub.localhost/v1', 403],
    ['127.0.0.1', 'https://127.0.0.1/v1', 403],
    ['127.1 简写', 'https://127.1/v1', 403],
    ['十进制 127.0.0.1', 'https://2130706433/v1', 403],
    ['十六进制 127.0.0.1', 'https://0x7f000001/v1', 403],
    ['0.0.0.0', 'https://0.0.0.0/v1', 403],
    ['10.0.0.1', 'https://10.0.0.1/v1', 403],
    ['100.64.0.1 CGNAT', 'https://100.64.0.1/v1', 403],
    ['169.254.169.254 元数据', 'https://169.254.169.254/v1', 403],
    ['172.16.0.1', 'https://172.16.0.1/v1', 403],
    ['192.168.1.1', 'https://192.168.1.1/v1', 403],
    ['IPv6 ::1', 'https://[::1]/v1', 403],
    ['IPv4-mapped IPv6 loopback', 'https://[::ffff:127.0.0.1]/v1', 403],
    ['IPv4-mapped IPv6 metadata', 'https://[::ffff:169.254.169.254]/v1', 403],
    ['NAT64 loopback', 'https://[64:ff9b::127.0.0.1]/v1', 403],
    ['6to4 private', 'https://[2002:c0a8:0101::]/v1', 403],
    ['IPv6 ULA', 'https://[fc00::1]/v1', 403],
    ['IPv6 link-local', 'https://[fe80::1]/v1', 403],
    ['.internal 域名', 'https://metadata.google.internal/v1', 403],
    ['.local 域名', 'https://printer.local/v1', 403],
    ['单标签主机名', 'https://redis/v1', 403]
  ])('拒绝不安全的 X-AI-Base（%s）', async (_, base, status) => {
    const send = okSend()
    const response = await relayAI(make({ 'X-AI-Base': base }), send)
    expect(response.status).toBe(status)
    expect(send).not.toHaveBeenCalled()
  })

  it('自定义接口连不上时返回 502 且不误报智谱', async () => {
    const send = vi.fn<typeof fetch>(async () => { throw new TypeError(`connect refused ${KEY}`) })
    const response = await relayAI(make({ 'X-AI-Base': 'https://api.megaseek.dev/v1' }), send)
    expect(response.status).toBe(502)
    const msg = await errorMessage(response)
    expect(msg).not.toContain('智谱')
    expect(msg).not.toContain(KEY)
  })

  it('自定义接口成功响应和状态码原样返回', async () => {
    const payload = '{"id":"1","choices":[{"message":{"content":"ok"}}]}'
    const send = vi.fn<typeof fetch>(async () => new Response(payload, {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Set-Cookie': 'a=b' }
    }))
    const response = await relayAI(make({ 'X-AI-Base': 'https://api.megaseek.dev/v1' }), send)
    expect(response.status).toBe(200)
    expect(await response.text()).toBe(payload)
    expect(response.headers.get('Set-Cookie')).toBeNull()
  })

  it('自己产生的错误都不含 Key 和请求正文', async () => {
    const response = await relayAI(make({ 'Content-Type': 'text/plain' }), okSend())
    const text = await response.text()
    expect(text).not.toContain(KEY)
    expect(text).not.toContain('glm-4v')
  })
})

describe('经 Worker 入口路由', () => {
  const env = { DB: new Proxy({}, { get() { throw new Error('不应访问 DB') } }) as unknown as D1Database } as Env

  it('/api/ai/chat 不要账本令牌，不碰 DB，并使用注入的 send', async () => {
    const send = okSend()
    const response = await handleRequest(make(), env, send)
    expect(response.status).toBe(200)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('账本接口仍要令牌', async () => {
    const response = await handleRequest(new Request(`${ORIGIN}/api/ledger`, { method: 'GET' }), env)
    expect(response.status).toBe(401)
  })
})

describe('Vite 中间件适配', () => {
  it.each(['aborted', 'close', 'response-close'])('上传中途断开且没有 end 或 error 时，请求体读取会结束（%s）', async event => {
    const incoming = new IncomingMessage(new Socket())
    incoming.method = 'POST'
    incoming.headers = { host: 'localhost', origin: 'http://localhost', authorization: 'Bearer demo', 'content-type': 'application/json' }
    const response = new ServerResponse(incoming)
    const send = okSend()
    const finished = vi.fn()
    const pending = relay(incoming, response, send).then(finished)
    incoming.emit('data', Buffer.from('{'))
    if (event === 'response-close') response.emit('close')
    else incoming.emit(event)
    await new Promise(resolve => setImmediate(resolve))
    expect(finished).toHaveBeenCalledOnce()
    await pending
    expect(response.statusCode).toBe(499)
    expect(send).not.toHaveBeenCalled()
  })

  let server: Server
  let port = 0
  let send = okSend()
  beforeAll(async () => {
    server = createServer((incoming, response) => { void relay(incoming, response, (...args) => send(...args)) })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    port = (server.address() as AddressInfo).port
  })
  afterAll(() => { server.close() })

  const post = (body: Buffer | string, headers: Record<string, string> = {}) => new Promise<{ status?: number; headers: Record<string, string | string[] | undefined>; body: string }>((resolve, reject) => {
    const outgoing = httpRequest({ host: '127.0.0.1', port, method: 'POST', path: '/api/ai/chat', headers: { Origin: `http://127.0.0.1:${port}`, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', ...headers } }, (response) => {
      let text = ''
      response.on('data', (chunk) => { text += chunk })
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: text }))
    })
    outgoing.on('error', reject)
    outgoing.end(body)
  })

  it('大正文完整到达，响应原样写回', async () => {
    let received = 0
    let first = ''
    send = vi.fn<typeof fetch>(async (_url, init) => {
      const bytes = init?.body as Uint8Array
      received = bytes.byteLength
      first = new TextDecoder().decode(bytes.subarray(0, 11))
      return new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/json', 'Set-Cookie': 'a=b' } })
    })
    const big = Buffer.from(`{"image":"${'A'.repeat(2.5 * 1024 * 1024)}"}`)
    const result = await post(big)
    expect(result.status).toBe(200)
    expect(result.body).toBe('{"ok":true}')
    expect(result.headers['set-cookie']).toBeUndefined()
    expect(result.headers['cache-control']).toBe('no-store')
    expect(received).toBe(big.byteLength)
    expect(first).toBe('{"image":"A')
    expect(vi.mocked(send).mock.calls[0][0]).toBe(UPSTREAM)
  })

  it('上游 429 的状态和正文原样到达，正文仍是同源判定', async () => {
    send = vi.fn<typeof fetch>(async () => new Response('{"error":{"message":"slow"}}', { status: 429, headers: { 'Content-Type': 'application/json' } }))
    const result = await post(BODY)
    expect(result.status).toBe(429)
    expect(result.body).toBe('{"error":{"message":"slow"}}')
  })

  it('别的网站的 Origin 被拒，上游不会被调用', async () => {
    send = okSend()
    expect((await post(BODY, { Origin: 'https://evil.example' })).status).toBe(403)
    expect(send).not.toHaveBeenCalled()
  })

  it('超过 8 MB 返回 413', async () => {
    send = okSend()
    expect((await post(Buffer.alloc(MAX_RELAY_BYTES + 1, 97))).status).toBe(413)
    expect(send).not.toHaveBeenCalled()
  })

  it('上游连不上返回 502，服务不崩溃', async () => {
    send = vi.fn<typeof fetch>(async () => { throw new TypeError('boom') })
    expect((await post(BODY)).status).toBe(502)
    send = okSend()
    expect((await post(BODY)).status).toBe(200)
  })
})
