import { baseHeaders, type HeadersArg, readBoundedBody } from './http'

/** 目标写死，请求方改不了；Key 由调用者自己带，这里不保存也不记录。 */
const UPSTREAM_URL = 'https://open.bigmodel.cn/api/paas/v4/chat/completions'
export const MAX_RELAY_BYTES = 8 * 1024 * 1024

const fail = (status: number, message: string, extra?: HeadersArg): Response => {
  const headers = baseHeaders(extra)
  headers.set('Content-Type', 'application/json; charset=utf-8')
  return new Response(JSON.stringify({ error: { message } }), { status, headers })
}

const BODY_MESSAGES = {
  invalid_content_length: '请求长度不对',
  payload_too_large: '图片或内容太大，请压缩后再试',
  empty_body: '请求内容为空',
  invalid_body: '请求内容读取失败'
} as const

/** 只暂存可能是 Key 开头的尾巴，其他内容立即交给下游，包括 SSE。 */
function redact(body: ReadableStream<Uint8Array>, key: string) {
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  let pending = ''
  return body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      const text = (pending + decoder.decode(chunk, { stream: true })).replaceAll(key, '***')
      let keep = Math.min(key.length - 1, text.length)
      while (keep && !text.endsWith(key.slice(0, keep))) keep--
      const end = text.length - keep
      pending = text.slice(end)
      if (end) controller.enqueue(encoder.encode(text.slice(0, end)))
    },
    flush(controller) {
      const tail = pending + decoder.decode()
      if (tail) controller.enqueue(encoder.encode(tail))
    }
  }))
}

/** 浏览器直连智谱会被 CORS 拦，由同源接口转发一次；线上 Worker 与本地 Vite 共用。 */
export async function relayAI(request: Request, send?: typeof fetch): Promise<Response> {
  if (request.method !== 'POST') return fail(405, '只支持 POST', { Allow: 'POST' })
  // 只认本站页面发来的请求，别的网站借不到这个转发
  const origin = request.headers.get('Origin')
  if (!origin || origin !== new URL(request.url).origin) return fail(403, '只接受本站页面的请求')
  // 智谱沿用原有可见字符范围，不套用账本令牌格式。
  const token = /^Bearer\s+([\x21-\x7e]{1,512})$/i.exec(request.headers.get('Authorization') ?? '')?.[1]
  if (!token) return fail(401, '缺少智谱 Key')
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get('Content-Type') ?? '')) return fail(415, '请求必须是 JSON')

  return postChat(request, UPSTREAM_URL, token, send)
}

/** 本机地址由 Vite 先检查，线上入口始终传入固定的智谱地址。 */
export async function postChat(request: Request, target: string, token: string | null, send?: typeof fetch): Promise<Response> {
  const local = target !== UPSTREAM_URL
  const body = await readBoundedBody(request, MAX_RELAY_BYTES)
  if (request.signal.aborted) return fail(499, '请求已取消')
  if (!body.ok) return fail(body.status, BODY_MESSAGES[body.code])

  const transmit: typeof fetch = send ?? ((url, init) => fetch(url, {
    ...init, signal: AbortSignal.any([request.signal, AbortSignal.timeout(local ? 180_000 : 90_000)])
  }))
  let upstream: Response
  try {
    upstream = await transmit(target, {
      method: 'POST',
      // 只带这两个头，Cookie、Origin 等一律不转发
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
      body: body.bytes,
      // 带着 Key 不跟随跳转
      redirect: 'manual',
      signal: request.signal
    })
  } catch (error) {
    if (request.signal.aborted) return fail(499, '请求已取消')
    if (error instanceof DOMException && error.name === 'TimeoutError') return fail(504, '模型服务响应超时')
    return fail(502, local ? '本机接口没有响应，请确认 Magpie 或本地模型服务已经打开' : '连不上智谱服务，请稍后再试')
  }
  if (upstream.status >= 300 && upstream.status < 400) {
    // 已经拒绝跳转，清理断流失败也按同一个上游错误响应。
    await upstream.body?.cancel().catch(() => undefined)
    return fail(502, '模型服务返回了异常跳转')
  }

  // 不让上游决定同源响应能执行什么，也不带回 Cookie 等头。
  const headers = baseHeaders()
  const type = upstream.headers.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase() ?? ''
  const allowed = type === 'text/event-stream' || /^application\/(?:[\w!#$%&'*+.^_\x60|~-]+\+)?json$/.test(type)
  headers.set('Content-Type', (allowed ? type : 'text/plain') + '; charset=utf-8')
  // 短 Key 也可能是 JSON 中的普通值。只在智谱报错时遮蔽回显。
  const stream = !local && !upstream.ok && upstream.body && token ? redact(upstream.body, token) : upstream.body
  return new Response(stream, { status: upstream.status, headers })
}
