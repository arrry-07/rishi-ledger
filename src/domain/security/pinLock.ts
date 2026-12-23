export interface PinRecord {
  salt: string
  hash: string
  iterations: number
}

function toBase64(bytes: Uint8Array<ArrayBufferLike>): string {
  let binary = ''
  bytes.forEach((byte) => { binary += String.fromCharCode(byte) })
  return btoa(binary)
}

function fromBase64(value: string): Uint8Array<ArrayBufferLike> {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0))
}

export async function hashPin(pin: string, salt: Uint8Array<ArrayBufferLike> = crypto.getRandomValues(new Uint8Array(16)), iterations = 120_000): Promise<PinRecord> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' }, key, 256)
  return { salt: toBase64(salt), hash: toBase64(new Uint8Array(bits)), iterations }
}

export async function verifyPin(pin: string, record: PinRecord): Promise<boolean> {
  const next = await hashPin(pin, fromBase64(record.salt), record.iterations)
  return next.hash === record.hash
}

// 只广播 'lock'（上锁）和 'off'（关掉了隐私锁）这两个信号，PIN 记录始终从本机数据库读取。
export const lockChannel = typeof window !== 'undefined' ? new BroadcastChannel('folio-lock') : null
