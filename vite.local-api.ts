import type { IncomingMessage, ServerResponse } from 'node:http'
import { request } from 'node:http'
import type { Connect, Plugin } from 'vite'

/** 页面请求的固定路径；真正的接口地址放在请求头里，这样设置页改了地址不用重启服务。 */
const PATH = '/local-api/chat/completions'
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]'])

function fail(response: ServerResponse, status: number, message: string): void {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify({ error: { message } }))
}

const hostOf = (value: string | undefined) => { try { return new URL(`http://${value}`).hostname } catch { return '' } }

/**
 * 本机大模型接口大多不带 CORS 头，浏览器直连会被拦，由开发 / 预览服务转发一次。
 * 只转给本机地址，只认本页面发来的请求：别的网站带不上自定义头，也过不了同源检查。
 */
export function forward(incoming: IncomingMessage, response: ServerResponse): void {
  const { origin, host } = incoming.headers
  const base = incoming.headers['x-local-api-base']
  if (incoming.method !== 'POST' || typeof base !== 'string') return fail(response, 400, '请求不完整')
  if (!LOOPBACK.has(hostOf(host)) || origin !== `http://${host}`) return fail(response, 403, '只接受本机页面的请求')
  let target: URL
  try { target = new URL(`${base.replace(/\/+$/, '')}/chat/completions`) } catch { return fail(response, 400, '接口地址不对') }
  if (target.protocol !== 'http:' || !LOOPBACK.has(target.hostname)) return fail(response, 403, '只能转发到本机地址')
  const { authorization } = incoming.headers
  const upstream = request(target, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(authorization ? { Authorization: authorization } : {}) } }, (result) => {
    response.writeHead(result.statusCode ?? 502, { 'Content-Type': result.headers['content-type'] ?? 'application/json' })
    result.pipe(response)
  })
  upstream.on('error', () => { if (response.headersSent) response.destroy(); else fail(response, 502, '本机接口没有响应，请确认 Magpie 或本地模型服务已经打开') })
  response.on('close', () => upstream.destroy())
  incoming.pipe(upstream)
}

export function localApiProxy(): Plugin {
  const use = (middlewares: Connect.Server) => { middlewares.use(PATH, forward) }
  return {
    name: 'rishi-local-api',
    configureServer: (server) => use(server.middlewares),
    configurePreviewServer: (server) => use(server.middlewares)
  }
}
