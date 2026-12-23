import { withoutSecrets } from './archiveZip'
import { toBase64Url } from './accountProtocol'
import { inflateLedger, LedgerSizeError, MAX_LEDGER_BYTES } from './ledgerInput'
import { deflateSync, strToU8 } from 'fflate'
import QRCode from 'qrcode'
import type { LedgerSnapshot } from '../types'

export interface QrChunk {
  index: number
  total: number
  payload: string
}

function fromBase64Url(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4)
  const binary = atob(normalized)
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}

export function encodeQrChunks(snapshot: Partial<LedgerSnapshot>, chunkSize = 1200): QrChunk[] {
  const plain = strToU8(JSON.stringify(withoutSecrets(snapshot)))
  if (plain.length > MAX_LEDGER_BYTES) throw new LedgerSizeError()
  const compressed = deflateSync(plain)
  const encoded = toBase64Url(compressed)
  const total = Math.max(1, Math.ceil(encoded.length / chunkSize))
  return Array.from({ length: total }, (_, index) => ({ index, total, payload: `FOLIO1.${index + 1}.${total}.${encoded.slice(index * chunkSize, (index + 1) * chunkSize)}` }))
}

async function deriveTransferKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt as BufferSource, iterations: 80_000, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

export async function encodeQrChunksWithPassword(snapshot: Partial<LedgerSnapshot>, password: string, chunkSize = 1200): Promise<QrChunk[]> {
  const plain = strToU8(JSON.stringify(withoutSecrets(snapshot)))
  if (plain.length > MAX_LEDGER_BYTES) throw new LedgerSizeError()
  const compressed = deflateSync(plain)
  let payloadBytes = compressed
  let mode = 'open'
  if (password) {
    const salt = crypto.getRandomValues(new Uint8Array(16))
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const key = await deriveTransferKey(password, salt)
    const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, compressed as BufferSource))
    payloadBytes = new Uint8Array(salt.length + iv.length + encrypted.length)
    payloadBytes.set(salt, 0)
    payloadBytes.set(iv, salt.length)
    payloadBytes.set(encrypted, salt.length + iv.length)
    mode = 'locked'
  }
  const encoded = toBase64Url(payloadBytes)
  const total = Math.max(1, Math.ceil(encoded.length / chunkSize))
  return Array.from({ length: total }, (_, index) => ({ index, total, payload: `FOLIO2.${index + 1}.${total}.${mode}.${encoded.slice(index * chunkSize, (index + 1) * chunkSize)}` }))
}

export function parseQrPayloads(input: string): QrChunk[] {
  return input.split(/\s+/).map((payload) => payload.trim()).filter(Boolean).map((payload) => {
    const parts = payload.split('.')
    if (parts[0] !== 'FOLIO2' && parts[0] !== 'FOLIO1') throw new Error('这不是日拾的二维码内容，请重新复制')
    const index = Number(parts[1]) - 1
    const total = Number(parts[2])
    if (!Number.isInteger(index) || !Number.isInteger(total) || index < 0 || total < 1) throw new Error('二维码内容格式不对，请重新复制')
    return { index, total, payload }
  })
}

function missingChunkError(sorted: QrChunk[], total: number): string {
  const present = new Set(sorted.map((chunk) => chunk.index + 1))
  const missing: number[] = []
  for (let i = 1; i <= total; i++) if (!present.has(i)) missing.push(i)
  if (total > 1 && sorted.every((chunk) => chunk.payload.split('.')[2] === String(total)) && missing.length > 0) {
    return `少了几张，一共 ${total}\u00A0张，还差第 ${missing.join('、')} 张`
  }
  return '二维码内容不完整，请重新复制'
}

export async function decodeQrChunksWithPassword(chunks: QrChunk[], password = ''): Promise<Partial<LedgerSnapshot>> {
  if (!chunks.length) throw new Error('先粘贴或扫入对方的二维码内容')
  const sorted = [...chunks].sort((a, b) => a.index - b.index)
  const headers = sorted.map((chunk) => chunk.payload.split('.'))
  if (headers[0][0] === 'FOLIO1') return decodeQrChunks(chunks)
  if (headers.some((parts) => parts[0] !== 'FOLIO2')) throw new Error('这不是日拾的二维码内容，请重新复制')
  const total = Number(headers[0][2])
  const mode = headers[0][3]
  if (!['open', 'locked'].includes(mode) || headers.some((parts) => parts[3] !== mode)) throw new Error('这组二维码内容不匹配，请重新复制同一组')
  if (sorted.length !== total || sorted.some((chunk, index) => chunk.index !== index || chunk.payload.split('.')[2] !== String(total))) throw new Error(missingChunkError(sorted, total))
  const encoded = headers.map((parts) => parts.slice(4).join('.')).join('')
  const bytes = fromBase64Url(encoded)
  let compressed: Uint8Array
  if (mode === 'locked') {
    if (!password) throw new Error('这组内容设了口令，请填对方设的口令')
    const salt = bytes.slice(0, 16)
    const iv = bytes.slice(16, 28)
    const encrypted = bytes.slice(28)
    try {
      const key = await deriveTransferKey(password, salt)
      compressed = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, encrypted as BufferSource))
    } catch {
      throw new Error('口令不对，或者内容没复制全')
    }
  } else compressed = bytes
  return JSON.parse(inflateLedger(compressed)) as Partial<LedgerSnapshot>
}

export function decodeQrChunks(chunks: QrChunk[]): Partial<LedgerSnapshot> {
  if (!chunks.length) throw new Error('先粘贴或扫入对方的二维码内容')
  const sorted = [...chunks].sort((a, b) => a.index - b.index)
  const headers = sorted.map((chunk) => chunk.payload.split('.'))
  if (headers.some((parts) => parts[0] !== 'FOLIO1')) throw new Error('这不是日拾的二维码内容，请重新复制')
  const total = Number(headers[0][2])
  if (sorted.length !== total || sorted.some((chunk, index) => chunk.index !== index || chunk.payload.split('.')[2] !== String(total))) throw new Error(missingChunkError(sorted, total))
  const encoded = headers.map((parts) => parts.slice(3).join('.')).join('')
  return JSON.parse(inflateLedger(fromBase64Url(encoded))) as Partial<LedgerSnapshot>
}

export async function qrDataUrl(chunk: QrChunk): Promise<string> {
  return QRCode.toDataURL(chunk.payload, { width: 256, margin: 1, color: { dark: '#181715', light: '#FAF9F5' } })
}
