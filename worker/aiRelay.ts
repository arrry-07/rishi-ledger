import { baseHeaders, type HeadersArg, parseBearerToken, readBoundedBody } from './http'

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

/** 浏览器直连智谱会被 CORS 拦，由同源接口转发一次；线上 Worker 与本地 Vite 共用。 */
export async function relayAI(request: Request, send: typeof fetch = fetch): Promise<Response> {
  if (request.method !== 'POST') return fail(405, '只支持 POST', { Allow: 'POST' })
  // 只认本站页面发来的请求，别的网站借不到这个转发
  const origin = request.headers.get('Origin')
  if (!origin || origin !== new URL(request.url).origin) return fail(403, '只接受本站页面的请求')
  const token = parseBearerToken(request.headers.get('Authorization'))
  if (!token) return fail(401, '缺少智谱 Key')
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get('Content-Type') ?? '')) return fail(415, '请求必须是 JSON')

  const body = await readBoundedBody(request, MAX_RELAY_BYTES)
  if (!body.ok) return fail(body.status, BODY_MESSAGES[body.code])

  let upstream: Response
  try {
    upstream = await send(UPSTREAM_URL, {
      method: 'POST',
      // 只带这两个头，Cookie、Origin 等一律不转发
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body.bytes,
      // 带着 Key 不跟随跳转
      redirect: 'manual',
      signal: request.signal
    })
  } catch {
    return fail(502, '连不上智谱服务，请稍后再试')
  }
  if (upstream.status >= 300 && upstream.status < 400) {
    await upstream.body?.cancel().catch(() => undefined)
    return fail(502, '智谱服务返回了异常跳转')
  }

  // 只回传状态、正文和 Content-Type，Set-Cookie 等其他头都不带
  const headers = baseHeaders()
  const type = upstream.headers.get('Content-Type')
  if (type) headers.set('Content-Type', type)
  return new Response(upstream.body, { status: upstream.status, headers })
}
