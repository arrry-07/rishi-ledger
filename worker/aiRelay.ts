import { baseHeaders, type HeadersArg, readBoundedBody } from './http'

/** 未指定 X-AI-Base 时目标写死为智谱；指定时只允许安全的 HTTPS 地址，Key 只透传不保存也不记录。 */
const UPSTREAM_URL = 'https://open.bigmodel.cn/api/paas/v4/chat/completions'
export const AI_BASE_HEADER = 'X-AI-Base'
export const MAX_RELAY_BYTES = 8 * 1024 * 1024

type RelayKind = 'zhipu' | 'custom' | 'local'

function parseIPv4(hostname: string): [number, number, number, number] | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname)
  if (!match) return null
  const octets = match.slice(1).map(Number)
  if (octets.some((n) => n < 0 || n > 255)) return null
  return octets as [number, number, number, number]
}

function isBlockedIPv4([a, b, c]: [number, number, number, number]): boolean {
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true
  if (a === 192 && b === 168) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a === 198 && b === 51 && c === 100) return true
  if (a === 203 && b === 0 && c === 113) return true
  return false
}

function parseIPv6(addr: string): number[] | null {
  const parts = addr.split('::')
  if (parts.length > 2) return null
  const parseSide = (side: string): number[] | null => {
    if (!side) return []
    const tokens = side.split(':')
    const out: number[] = []
    for (let i = 0; i < tokens.length; i += 1) {
      const tok = tokens[i]
      if (tok.includes('.')) {
        if (i !== tokens.length - 1) return null
        const v4 = parseIPv4(tok)
        if (!v4) return null
        out.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3])
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(tok)) return null
        out.push(Number.parseInt(tok, 16))
      }
    }
    return out
  }
  const head = parseSide(parts[0])
  if (!head) return null
  if (parts.length === 1) return head.length === 8 ? head : null
  const tail = parseSide(parts[1])
  if (!tail || head.length + tail.length >= 8) return null
  return [...head, ...new Array<number>(8 - head.length - tail.length).fill(0), ...tail]
}

const ipv4FromWords = (hi: number, lo: number): [number, number, number, number] => [
  (hi >>> 8) & 0xff, hi & 0xff, (lo >>> 8) & 0xff, lo & 0xff
]

function isBlockedIPv6(addr: string): boolean {
  const h = parseIPv6(addr)
  if (!h) return true
  const first5Zero = h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0
  if (first5Zero && h[5] === 0 && h[6] === 0 && (h[7] === 0 || h[7] === 1)) return true
  if (first5Zero && (h[5] === 0xffff || h[5] === 0)) return isBlockedIPv4(ipv4FromWords(h[6], h[7]))
  if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0xffff && h[5] === 0) {
    return isBlockedIPv4(ipv4FromWords(h[6], h[7]))
  }
  if (h[0] === 0x0064 && h[1] === 0xff9b && ((h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) || h[2] === 1)) {
    return isBlockedIPv4(ipv4FromWords(h[6], h[7]))
  }
  if (h[0] === 0x2002) return isBlockedIPv4(ipv4FromWords(h[1], h[2]))
  if (h[0] === 0x2001 && h[1] === 0x0000) return true
  if ((h[0] & 0xfe00) === 0xfc00) return true
  if ((h[0] & 0xffc0) === 0xfe80 || (h[0] & 0xffc0) === 0xfec0) return true
  if ((h[0] & 0xff00) === 0xff00) return true
  return false
}

function isBlockedHostname(rawHostname: string): boolean {
  const host = rawHostname.toLowerCase().replace(/\.+$/, '')
  if (!host) return true
  if (host.startsWith('[') && host.endsWith(']')) return isBlockedIPv6(host.slice(1, -1))
  if (host.includes(':')) return isBlockedIPv6(host)
  if (host === 'localhost' || host.endsWith('.localhost')) return true
  if (host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.arpa')) return true
  if (host === 'metadata.goog') return true
  const v4 = parseIPv4(host)
  if (v4) return isBlockedIPv4(v4)
  if (!host.includes('.')) return true
  return false
}

function resolveCustomTarget(rawBase: string): { ok: true; url: string } | { ok: false; status: number; message: string } {
  const trimmed = rawBase.trim()
  if (!trimmed || trimmed.length > 512 || /[\x00-\x20\x7f]/.test(trimmed)) {
    return { ok: false, status: 400, message: '接口地址格式不对' }
  }
  let base: URL
  try { base = new URL(trimmed) } catch { return { ok: false, status: 400, message: '接口地址格式不对' } }
  if (base.protocol !== 'https:') return { ok: false, status: 400, message: '只支持转发 HTTPS 接口地址' }
  if (base.username || base.password || base.search || base.hash) {
    return { ok: false, status: 400, message: '接口地址不能包含凭据、查询或片段' }
  }
  if (isBlockedHostname(base.hostname)) return { ok: false, status: 403, message: '不允许转发到内网或本机地址' }
  const target = new URL(base.href)
  target.pathname = `${base.pathname.replace(/\/+$/, '')}/chat/completions`
  if (target.protocol !== 'https:' || target.username || target.password || target.search || target.hash || isBlockedHostname(target.hostname)) {
    return { ok: false, status: 400, message: '接口地址格式不对' }
  }
  return { ok: true, url: target.href }
}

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

/** 浏览器直连智谱或部分第三方接口会被 CORS 拦，由同源接口转发一次；线上 Worker 与本地 Vite 共用。 */
export async function relayAI(request: Request, send?: typeof fetch): Promise<Response> {
  if (request.method !== 'POST') return fail(405, '只支持 POST', { Allow: 'POST' })
  // 只认本站页面发来的请求，别的网站借不到这个转发
  const origin = request.headers.get('Origin')
  if (!origin || origin !== new URL(request.url).origin) return fail(403, '只接受本站页面的请求')
  const hasCustomTarget = request.headers.has(AI_BASE_HEADER)
  // 沿用原有可见字符范围，不套用账本令牌格式。
  const token = /^Bearer\s+([\x21-\x7e]{1,512})$/i.exec(request.headers.get('Authorization') ?? '')?.[1]
  if (!token) return fail(401, hasCustomTarget ? '缺少 API Key' : '缺少智谱 Key')
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get('Content-Type') ?? '')) return fail(415, '请求必须是 JSON')

  let target = UPSTREAM_URL
  let kind: RelayKind = 'zhipu'
  if (hasCustomTarget) {
    const resolved = resolveCustomTarget(request.headers.get(AI_BASE_HEADER) ?? '')
    if (!resolved.ok) return fail(resolved.status, resolved.message)
    target = resolved.url
    kind = 'custom'
  }
  return postChat(request, target, token, send, kind)
}

/** 本机地址由 Vite 先检查，线上入口默认智谱，带 X-AI-Base 时转发到经校验的 HTTPS 目标。 */
export async function postChat(
  request: Request,
  target: string,
  token: string | null,
  send?: typeof fetch,
  kind: RelayKind = target === UPSTREAM_URL ? 'zhipu' : 'local'
): Promise<Response> {
  const local = kind === 'local'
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
      // 只带这两个头，Cookie、Origin、X-AI-Base 等一律不转发
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
      body: body.bytes,
      // 带着 Key 不跟随跳转
      redirect: 'manual',
      signal: request.signal
    })
  } catch (error) {
    if (request.signal.aborted) return fail(499, '请求已取消')
    if (error instanceof DOMException && error.name === 'TimeoutError') return fail(504, '模型服务响应超时')
    return fail(502, local ? '本机接口没有响应，请确认 Magpie 或本地模型服务已经打开' : kind === 'custom' ? '连不上目标接口，请稍后再试' : '连不上智谱服务，请稍后再试')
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
