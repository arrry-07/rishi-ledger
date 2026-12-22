import { createServer, request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { forward } from '../vite.local-api'
import { postChat } from '../worker/aiRelay'

const listen = (server: Server) => new Promise<number>((resolve) => { server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)) })
let upstream: Server
let proxy: Server
let apiPort = 0
let proxyPort = 0
let seen: { url?: string; authorization?: string; body: string } | undefined

beforeAll(async () => {
  upstream = createServer((incoming, response) => {
    let body = ''
    incoming.on('data', (chunk) => { body += chunk })
    incoming.on('end', () => { seen = { url: incoming.url, authorization: incoming.headers.authorization, body }; response.writeHead(200, { 'Content-Type': 'application/json' }); response.end('{"ok":true}') })
  })
  proxy = createServer(forward)
  apiPort = await listen(upstream)
  proxyPort = await listen(proxy)
})
afterAll(() => { upstream.close(); proxy.close() })

function send(headers: Record<string, string>): Promise<{ status?: number; body: string }> {
  seen = undefined
  return new Promise((resolve, reject) => {
    const outgoing = request({ host: '127.0.0.1', port: proxyPort, method: 'POST', headers }, (response) => { let body = ''; response.on('data', (chunk) => { body += chunk }); response.on('end', () => resolve({ status: response.statusCode, body })) })
    outgoing.on('error', reject)
    outgoing.end('{"model":"m"}')
  })
}
const own = () => ({ Origin: `http://127.0.0.1:${proxyPort}`, 'X-Local-Api-Base': `http://127.0.0.1:${apiPort}/v1` })

describe('本机接口转发', () => {
  it('本机接口短 Key 不改变成功和失败的正文', async () => {
    const result = await send({ ...own(), Authorization: 'Bearer k' })
    expect.soft(result.body).toBe('{"ok":true}')
    const res = await postChat(new Request('http://localhost/', { method: 'POST', body: '{}' }),
      'http://localhost/v1/chat/completions', 'null', async () => new Response('{"detail":null}', { status: 400 }))
    expect(await res.text()).toBe('{"detail":null}')
  })

  it.each(['demo:id=value', 'demo with spaces', 'a'.repeat(513), '\tdemo:id\t'])('本机 Key 只排除控制字符 #%#', async key => {
    const result = await send({ ...own(), Authorization: 'Bearer  ' + key + '  ' })
    expect(result.status).toBe(200)
    expect(seen?.authorization).toBe('Bearer ' + key.trim())
  })

  it('空白本机 Key 不转发，内部控制字符拒绝', async () => {
    expect((await send({ ...own(), Authorization: 'Bearer  ' })).status).toBe(200)
    expect(seen?.authorization).toBeUndefined()
    expect((await send({ ...own(), Authorization: 'Bearer a\tb' })).status).toBe(401)
    expect(seen).toBeUndefined()
  })

  it('拒绝含内嵌凭据或查询参数的接口地址', async () => {
    const base = own()['X-Local-Api-Base']
    for (const target of [base.replace('://', '://test@'), base + '?q=1', base + '#x']) {
      expect((await send({ ...own(), 'X-Local-Api-Base': target })).status).toBe(400)
      expect(seen).toBeUndefined()
    }
  })

  it('本机转发也拒绝超过 8 MiB 的请求', async () => {
    const result = await fetch(`http://127.0.0.1:${proxyPort}`, {
      method: 'POST', headers: own(), body: new Uint8Array(8 * 1024 * 1024 + 1)
    })
    expect(result.status).toBe(413)
    expect(result.headers.get('Cache-Control')).toBe('no-store')
    expect(seen).toBeUndefined()
  })
  it('原样转给本机接口，Key 只在填了的时候带上', async () => {
    expect(await send(own())).toEqual({ status: 200, body: '{"ok":true}' })
    expect(seen).toEqual({ url: '/v1/chat/completions', authorization: undefined, body: '{"model":"m"}' })
    await send({ ...own(), Authorization: 'Bearer k' })
    expect(seen?.authorization).toBe('Bearer k')
  })

  it.each([
    ['别的网站发来的', () => ({ ...own(), Origin: 'https://evil.example' })],
    ['没有 Origin 的', () => ({ 'X-Local-Api-Base': own()['X-Local-Api-Base'] })],
    ['域名重绑定的', () => ({ ...own(), Host: 'evil.example', Origin: 'http://evil.example' })],
    ['要转去外网的', () => ({ ...own(), 'X-Local-Api-Base': 'http://example.com/v1' })],
    ['用账号写法伪装成本机的', () => ({ ...own(), 'X-Local-Api-Base': 'http://127.0.0.1@example.com/v1' })]
  ])('拒绝%s请求', async (_, headers) => {
    expect((await send(headers())).status).toBe(403)
    expect(seen).toBeUndefined()
  })

  it('接口没开时说明原因', async () => {
    const result = await send({ ...own(), 'X-Local-Api-Base': 'http://127.0.0.1:9/v1' })
    expect(result.status).toBe(502)
    expect(result.body).toContain('Magpie')
  })
})
