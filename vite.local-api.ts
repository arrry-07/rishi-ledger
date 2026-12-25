import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import type { Connect, Plugin } from 'vite'
import { postChat, relayAI } from './worker/aiRelay'
import { baseHeaders } from './worker/http'

/** 页面请求的固定路径；真正的接口地址放在请求头里，这样设置页改了地址不用重启服务。 */
const PATH = '/local-api/chat/completions'
const AI_PATH = '/api/ai/chat'
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]'])

function fail(response: ServerResponse, status: number, message: string): void {
  response.writeHead(status, Object.fromEntries(baseHeaders({ 'Content-Type': 'application/json; charset=utf-8' })))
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
  if (target.username || target.password || target.search || target.hash) return fail(response, 400, '接口地址不能包含凭据、查询或片段')
  const auth = incoming.headers.authorization?.trim()
  const bearer = /^Bearer(?:[ \t]+(.*))?$/i.exec(auth ?? '')
  const token = bearer?.[1]?.trim() || null
  if ((auth && !bearer) || (token && /[\x00-\x1f\x7f]/.test(token))) return fail(response, 401, 'Key 格式不对')
  void respond(incoming, response, req => postChat(req, target.href, token))
}

/** 把 Node 请求交给线上 Worker 用的同一份转发实现，再把结果流式写回。 */
export function relay(incoming: IncomingMessage, response: ServerResponse, send?: typeof fetch): Promise<void> {
  return respond(incoming, response, req => relayAI(req, send))
}

async function respond(incoming: IncomingMessage, response: ServerResponse, handle: (request: Request) => Promise<Response>): Promise<void> {
  const { host } = incoming.headers
  if (!host) return fail(response, 400, '请求不完整')
  const aborter = new AbortController()
  // 自己包一层带背压的流：被取消或提前结束后，剩余数据直接丢弃而不是卡住连接
  let skipping = false
  const skipRest = () => { skipping = true; incoming.resume() }
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      // 断连时可能没有 end/error，主动结束等待读取的 Web 流。
      aborter.signal.addEventListener('abort', () => {
        skipping = true
        controller.error(aborter.signal.reason)
      }, { once: true })
      incoming.once('aborted', () => aborter.abort())
      incoming.once('close', () => { if (!incoming.complete) aborter.abort() })
      incoming.on('data', (chunk: Buffer) => {
        if (skipping) return
        controller.enqueue(new Uint8Array(chunk))
        if ((controller.desiredSize ?? 1) <= 0) incoming.pause()
      })
      incoming.on('end', () => { if (!skipping) controller.close() })
      incoming.on('error', (error) => { if (!skipping) controller.error(error) })
    },
    pull: () => { incoming.resume() },
    cancel: skipRest
  })
  response.on('close', () => { if (!response.writableEnded) aborter.abort() })
  try {
    const headers = new Headers()
    for (const [name, value] of Object.entries(incoming.headers)) {
      // 逐跳头不能带进标准请求；长度头保留，让上限检查能提前生效
      if (value === undefined || name === 'transfer-encoding' || name === 'connection') continue
      headers.set(name, Array.isArray(value) ? value.join(', ') : value)
    }
    const hasBody = incoming.method !== 'GET' && incoming.method !== 'HEAD'
    const result = await handle(new Request(`http://${host}${AI_PATH}`, {
      method: incoming.method,
      headers,
      signal: aborter.signal,
      ...(hasBody ? { body, duplex: 'half' } : {})
    } as RequestInit))
    const out: Record<string, string> = {}
    result.headers.forEach((value, name) => {
      // fetch 已经解压过正文，长度和编码头不再有效
      if (!['content-encoding', 'content-length', 'transfer-encoding', 'connection'].includes(name)) out[name] = value
    })
    // 提前拒绝（如 413）时请求体还没读完，剩下的丢掉，客户端才收得到响应、连接也不会卡住
    skipRest()
    response.writeHead(result.status, out)
    if (!result.body) return void response.end()
    const stream = Readable.fromWeb(result.body as Parameters<typeof Readable.fromWeb>[0])
    stream.on('error', () => response.destroy())
    stream.pipe(response)
  } catch {
    if (response.headersSent) response.destroy()
    else fail(response, 500, '转发出错了')
  }
}

export function localApiProxy(options: { passthroughApiProxy?: boolean } = {}): Plugin {
  const use = (middlewares: Connect.Server, allowApiProxy: boolean) => {
    middlewares.use((incoming, response, next) => {
      const path = incoming.url?.split('?', 1)[0] ?? ''
      if (path === PATH) return forward(incoming, response)
      if (path === AI_PATH) return void relay(incoming, response)
      if (allowApiProxy && /^\/api\/(?:account|ledger)(?:\/|$)/.test(path)) return next()
      if (/^\/(?:api|local-api)(?:\/|$)/.test(path)) return fail(response, 404, '接口不存在')
      next()
    })
  }
  return {
    name: 'rishi-local-api',
    configureServer: (server) => use(server.middlewares, Boolean(options.passthroughApiProxy)),
    configurePreviewServer: (server) => use(server.middlewares, false)
  }
}
