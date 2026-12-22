import { inflateLedger, LedgerSizeError, MAX_LEDGER_BYTES, normalizeLedger } from './ledgerInput'
import { deflateSync, strToU8 } from 'fflate'
import type { LedgerSnapshot } from '../types'
import { withoutSecrets } from './archiveZip'

export const MAX_CLOUD_PAYLOAD_BYTES = 1_800_000

const SYNC_CODE_BYTES = 32
const IV_BYTES = 12
const AUTH_TAG_BYTES = 16
const MAGIC = new Uint8Array([0x52, 0x53, 0x48, 0x31]) // "RSH1"
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/

const encoder = new TextEncoder()
const HKDF_SALT = encoder.encode('rishi-ledger-sync-v1')
const TOKEN_INFO = encoder.encode('rishi-ledger-access-token-v1')
const KEY_INFO = encoder.encode('rishi-ledger-encryption-key-v1')

export type SyncCryptoErrorCode = 'invalid_sync_code' | 'payload_too_large' | 'decrypt_failed' | 'invalid_ledger'

export class SyncCryptoError extends Error {
  readonly code: SyncCryptoErrorCode

  constructor(code: SyncCryptoErrorCode, message: string) {
    super(message)
    this.name = 'SyncCryptoError'
    this.code = code
  }
}

export interface SyncCredentials {
  accessToken: string
  encryptionKey: CryptoKey
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i])
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(value: string): Uint8Array {
  if (!value || !BASE64URL_PATTERN.test(value)) {
    throw new SyncCryptoError('invalid_sync_code', '同步码格式不对，请检查是否漏抄或多抄了字符')
  }
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4)
  let binary: string
  try {
    binary = atob(normalized)
  } catch {
    throw new SyncCryptoError('invalid_sync_code', '同步码格式不对，请检查是否漏抄或多抄了字符')
  }
  const out = Uint8Array.from(binary, (char) => char.charCodeAt(0))
  // 拒绝非规范末尾填充位
  if (toBase64Url(out) !== value) {
    throw new SyncCryptoError('invalid_sync_code', '同步码格式不对，请检查是否漏抄或多抄了字符')
  }
  return out
}

export function generateSyncCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(SYNC_CODE_BYTES))
  return toBase64Url(bytes)
}

export function normalizeSyncCode(input: string): string {
  return input.replace(/\s+/g, '')
}

export function decodeSyncCode(input: string): Uint8Array {
  const normalized = normalizeSyncCode(input)
  const bytes = fromBase64Url(normalized)
  if (bytes.byteLength !== SYNC_CODE_BYTES) {
    throw new SyncCryptoError('invalid_sync_code', '同步码长度不对，请检查是否完整复制')
  }
  return bytes
}

export async function deriveSyncCredentials(syncCode: string): Promise<SyncCredentials> {
  const codeBytes = decodeSyncCode(syncCode)
  const material = await crypto.subtle.importKey('raw', codeBytes as BufferSource, 'HKDF', false, ['deriveBits', 'deriveKey'])
  const [tokenBits, encryptionKey] = await Promise.all([
    crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: HKDF_SALT, info: TOKEN_INFO }, material, 256),
    crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: HKDF_SALT, info: KEY_INFO },
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    )
  ])
  return {
    accessToken: toBase64Url(new Uint8Array(tokenBits)),
    encryptionKey
  }
}

/** 仅上传会跨设备同步的字段：去除 API Key、PIN、同步码和本机元数据，不同步照片二进制（保留 assetIds）。 */
export function prepareCloudSnapshot(snapshot: LedgerSnapshot): LedgerSnapshot {
  const clean = withoutSecrets(snapshot)
  return {
    ...clean,
    assets: [],
    meta: clean.meta.filter((item) => item.key.startsWith('day:') || item.key === 'monthlyBudgetCents')
  }
}

export async function encryptLedgerSnapshot(snapshot: LedgerSnapshot, key: CryptoKey): Promise<Uint8Array> {
  const plain = strToU8(JSON.stringify(normalizeLedger(prepareCloudSnapshot(snapshot))))
  if (plain.length > MAX_LEDGER_BYTES) throw new SyncCryptoError('payload_too_large', new LedgerSizeError().message)
  const compressed = deflateSync(plain)
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: MAGIC }, key, compressed as BufferSource))
  const envelope = new Uint8Array(MAGIC.byteLength + IV_BYTES + cipher.byteLength)
  envelope.set(MAGIC, 0)
  envelope.set(iv, MAGIC.byteLength)
  envelope.set(cipher, MAGIC.byteLength + IV_BYTES)
  if (envelope.byteLength > MAX_CLOUD_PAYLOAD_BYTES) {
    throw new SyncCryptoError('payload_too_large', '账本加密后超过 1.8 MB 上限，无法上传同步，请先导出备份')
  }
  return envelope
}

export async function decryptLedgerSnapshot(envelope: Uint8Array, key: CryptoKey): Promise<Partial<LedgerSnapshot>> {
  if (envelope.byteLength > MAX_CLOUD_PAYLOAD_BYTES) throw new SyncCryptoError('payload_too_large', '云端密文超过 1.8 MB 上限')
  if (envelope.byteLength < MAGIC.byteLength + IV_BYTES + AUTH_TAG_BYTES) {
    throw new SyncCryptoError('decrypt_failed', '同步码不正确或云端数据已损坏')
  }
  for (let i = 0; i < MAGIC.byteLength; i += 1) {
    if (envelope[i] !== MAGIC[i]) {
      throw new SyncCryptoError('decrypt_failed', '同步码不正确或云端数据已损坏')
    }
  }
  const iv = envelope.slice(MAGIC.byteLength, MAGIC.byteLength + IV_BYTES)
  const cipher = envelope.slice(MAGIC.byteLength + IV_BYTES)
  let compressed: Uint8Array
  try {
    compressed = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: MAGIC }, key, cipher as BufferSource))
  } catch {
    throw new SyncCryptoError('decrypt_failed', '同步码不正确或云端数据已损坏')
  }
  try {
    const parsed = JSON.parse(inflateLedger(compressed))
    if (!Array.isArray(parsed?.transactions)) throw new Error('invalid payload')
    return normalizeLedger(parsed)
  } catch (error) {
    if (error instanceof LedgerSizeError) throw new SyncCryptoError('payload_too_large', error.message)
    throw new SyncCryptoError('invalid_ledger', '云端账本内容损坏或格式不正确，未合并')
  }
}
