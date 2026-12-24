// 只信任构建时配置，避免运行时存储将凭据重定向到其他站点。
const origin = (import.meta.env?.VITE_API_ORIGIN ?? '').trim().replace(/\/+$/, '')

export function apiUrl(path: string): string {
  return origin + path
}

export function isNativeApiMode(): boolean {
  return origin.length > 0
}

export function isHtmlResponse(response: Response, text = ''): boolean {
  return /^text\/html\b/i.test(response.headers.get('Content-Type') ?? '') || /^\s*<(?:!doctype html|html)\b/i.test(text)
}
