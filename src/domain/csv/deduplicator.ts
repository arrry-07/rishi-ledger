import type { FlowType } from '../types'

export interface ImportedTransaction {
  id: string
  platform: 'wechat' | 'alipay'
  date: string
  time: string
  type: FlowType
  amountCents: number
  category: string
  account: string
  targetAccount?: string
  note: string
  counterparty: string
  status: string
  fingerprint: string
  legacyFingerprint?: string
  legacyType?: FlowType
  source: 'csv_wechat' | 'csv_alipay'
}

export interface DeduplicationResult {
  added: ImportedTransaction[]
  duplicates: ImportedTransaction[]
}

function fallbackHash(input: string): string {
  let first = 2166136261
  let second = 2246822519
  for (let index = 0; index < input.length; index += 1) {
    const code = input.charCodeAt(index)
    first ^= code
    first = Math.imul(first, 16777619)
    second ^= code + index
    second = Math.imul(second, 3266489917)
  }
  return `${(first >>> 0).toString(16).padStart(8, '0')}${(second >>> 0).toString(16).padStart(8, '0')}`
}

export async function sha256Hex(input: string): Promise<string> {
  return sha256Bytes(new TextEncoder().encode(input))
}

export async function sha256Bytes(input: Uint8Array): Promise<string> {
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', input as BufferSource)
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  }
  let binary = ''
  for (const byte of input) binary += String.fromCharCode(byte)
  return fallbackHash(binary)
}

export async function transactionFingerprint(input: {
  platform: string
  orderNo?: string
  date: string
  time: string
  amountCents: number
  counterparty: string
  note: string
}): Promise<string> {
  const raw = input.orderNo
    ? `${input.platform}|order|${input.orderNo}`
    : `${input.platform}|${input.date}|${input.time}|${input.amountCents}|${input.counterparty}|${input.note}`
  return sha256Hex(raw)
}

export function deduplicateTransactions(items: ImportedTransaction[], existingFingerprints: Iterable<string | { fingerprint?: string; type: FlowType; deletedAt?: number | null }>): DeduplicationResult {
  const existing = new Map<string, FlowType | undefined>()
  for (const row of existingFingerprints) {
    if (typeof row === 'string') existing.set(row, undefined)
    else if (row.fingerprint && !row.deletedAt) existing.set(row.fingerprint, row.type)
  }
  const seen = new Set<string>()
  const added: ImportedTransaction[] = []
  const duplicates: ImportedTransaction[] = []
  for (const item of items) {
    const old = item.legacyFingerprint
    const previous = old && item.legacyType && existing.get(old) === item.legacyType
    if (previous || existing.has(item.fingerprint) || seen.has(item.fingerprint)) duplicates.push(item)
    else {
      added.push(item)
      seen.add(item.fingerprint)
    }
  }
  return { added, duplicates }
}
