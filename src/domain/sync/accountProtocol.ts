export function normalizedUsername(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = value.normalize('NFKC').trim().toLowerCase()
  return /^[\p{L}\p{N}_-]{2,32}$/u.test(name) ? name : null
}

export function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function decodeBase64Url(value: unknown, size: number): Uint8Array<ArrayBuffer> | null {
  if (typeof value !== 'string' || value.length !== Math.ceil(size * 4 / 3) || !/^[A-Za-z0-9_-]+$/.test(value)) return null
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'))
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0))
  // 拒绝末尾填充位非零的别名。
  return toBase64Url(bytes) === value ? bytes : null
}

export const MAGIC = new TextEncoder().encode('RSA1')

export function decodeEnvelope(value: unknown) {
  const bytes = decodeBase64Url(value, 64)
  return bytes && MAGIC.every((byte, i) => bytes[i] === byte) ? bytes : null
}

export async function sha256Hex(value: string | Uint8Array<ArrayBuffer>): Promise<string> {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}
