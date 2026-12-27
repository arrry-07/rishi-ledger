const BEARER_PATTERN = /^Bearer +([a-z0-9._~+/-]+=*)$/i
const NATIVE_ORIGINS = new Set(['https://localhost', 'http://localhost', 'capacitor://localhost'])

export function nativeOrigin(request: Request): string | null {
  const origin = request.headers.get('Origin')
  return origin && NATIVE_ORIGINS.has(origin) ? origin : null
}

export function withNativeCors(response: Response, origin: string, preflight: boolean): Response {
  const { headers } = response
  headers.set('Access-Control-Allow-Origin', origin)
  headers.append('Vary', 'Origin')
  if (preflight) {
    headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')
    headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, If-Match, If-None-Match, X-Setup-Code, X-AI-Base')
    headers.set('Access-Control-Max-Age', '86400')
  } else {
    headers.set('Access-Control-Expose-Headers', 'ETag, X-Server-Time, Retry-After')
  }
  return response
}

// vite.local-api 的 node 项目没有全局 HeadersInit，从构造函数取类型两边都通用
export type HeadersArg = ConstructorParameters<typeof Headers>[0]

export function baseHeaders(extra?: HeadersArg): Headers {
  const headers = new Headers(extra)
  headers.set('Cache-Control', 'no-store')
  headers.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'")
  headers.set('X-Content-Type-Options', 'nosniff')
  headers.set('X-Frame-Options', 'DENY')
  headers.set('Referrer-Policy', 'no-referrer')
  headers.set('X-Robots-Tag', 'noindex')
  headers.set('X-Server-Time', String(Date.now()))
  return headers
}

export function jsonResponse(status: number, body: Record<string, unknown>, extraHeaders?: HeadersArg): Response {
  const headers = baseHeaders(extraHeaders)
  headers.set('Content-Type', 'application/json; charset=utf-8')
  return new Response(JSON.stringify(body), { status, headers })
}

export function parseBearerToken(header: string | null): string | null {
  if (!header) return null
  const match = BEARER_PATTERN.exec(header.trim())
  return match && match[1].length <= 512 ? match[1] : null
}

export type BodyFailure = { status: 400 | 413; code: 'invalid_content_length' | 'payload_too_large' | 'empty_body' | 'invalid_body' }
export type BodyTimeoutFailure = { ok: false; status: 408; code: 'request_timeout' }
export type BodyReadResult = { ok: true; bytes: Uint8Array } | ({ ok: false } & BodyFailure) | BodyTimeoutFailure

export function readBoundedBody(request: Request, limit: number): Promise<{ ok: true; bytes: Uint8Array } | ({ ok: false } & BodyFailure)>
export function readBoundedBody(request: Request, limit: number, timeoutMs: number): Promise<{ ok: true; bytes: Uint8Array } | ({ ok: false } & BodyFailure) | BodyTimeoutFailure>

/** 代理重编码后长度头可能与实际流不一致。所有请求都按实际读取的字节数限流。 */
export async function readBoundedBody(
  request: Request,
  limit: number,
  timeoutMs = 30_000
): Promise<BodyReadResult> {
  const encoding = request.headers.get('Content-Encoding')?.trim().toLowerCase()
  const contentLength = encoding && encoding !== 'identity' ? null : request.headers.get('Content-Length')
  if (contentLength !== null) {
    if (!/^\d+$/.test(contentLength)) return { ok: false, status: 400, code: 'invalid_content_length' }
    if (Number(contentLength) > limit) return { ok: false, status: 413, code: 'payload_too_large' }
  }

  if (!request.body) return { ok: false, status: 400, code: 'empty_body' }

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  let timedOut = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      timedOut = true
      reject(new Error('request_timeout'))
      void reader.cancel().catch(() => undefined)
    }, timeoutMs)
  })
  try {
    while (true) {
      const { done, value } = await Promise.race([reader.read(), timeout])
      if (timedOut) return { ok: false, status: 408, code: 'request_timeout' }
      if (done) break
      if (!value || value.byteLength === 0) continue
      total += value.byteLength
      if (total > limit) {
        void reader.cancel().catch(() => undefined)
        return { ok: false, status: 413, code: 'payload_too_large' }
      }
      chunks.push(value)
    }
  } catch {
    void reader.cancel().catch(() => undefined)
    if (timedOut) return { ok: false, status: 408, code: 'request_timeout' }
    return { ok: false, status: 400, code: 'invalid_body' }
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }

  if (total === 0) return { ok: false, status: 400, code: 'empty_body' }
  if (contentLength !== null && total !== Number(contentLength)) return { ok: false, status: 400, code: 'invalid_content_length' }

  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { ok: true, bytes: merged }
}
