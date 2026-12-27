import { decodeBase64Url, toBase64Url } from './accountProtocol'
import { API_KEYS_VAULT_KEY, SYNC_OPTIONS_KEY, inflateLedger, isLedgerMetaKey, isSettingsMetaKey, LedgerSizeError, MAX_LEDGER_BYTES, normalizeLedger, normalizeSettingsMeta, SettingsMetaError, type ApiKeysVault, type SyncOptions } from './ledgerInput'
import { deflateSync, strToU8 } from 'fflate'
import type { LedgerSnapshot } from '../types'
import { withoutSecrets } from './archiveZip'

export const MAX_CLOUD_PAYLOAD_BYTES = 1_800_000

const SYNC_CODE_BYTES = 32
const IV_BYTES = 12
const AUTH_TAG_BYTES = 16
const MAGIC = new Uint8Array([0x52, 0x53, 0x48, 0x31]) // "RSH1"

const encoder = new TextEncoder()
const HKDF_SALT = encoder.encode('rishi-ledger-sync-v1')
const TOKEN_INFO = encoder.encode('rishi-ledger-access-token-v1')
const KEY_INFO = encoder.encode('rishi-ledger-encryption-key-v1')
const VAULT_INFO = encoder.encode('rishi-ledger-secrets-vault-v1')
const VAULT_MAGIC = encoder.encode('RSV1')

export type SyncCryptoErrorCode = 'invalid_sync_code' | 'payload_too_large' | 'decrypt_failed' | 'invalid_ledger' | 'vault_invalid' | 'vault_encrypt_failed' | 'vault_decrypt_failed' | 'crypto_unavailable'

export function requireSubtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) {
    throw new SyncCryptoError('crypto_unavailable', '当前页面不是 HTTPS 安全环境，浏览器禁用了加密接口。请使用 HTTPS 线上地址、localhost 或正式安装包。')
  }
  return subtle
}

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
  secretsVaultKey: CryptoKey
}

export interface ApiKeysVaultPayload {
  keys: Record<string, string>
  zhipuApiKey?: string
}

export function generateSyncCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(SYNC_CODE_BYTES))
  return toBase64Url(bytes)
}

export function normalizeSyncCode(input: string): string {
  return input.replace(/\s+/g, '')
}

export function decodeSyncCode(input: string): Uint8Array {
  const bytes = decodeBase64Url(normalizeSyncCode(input), SYNC_CODE_BYTES)
  if (!bytes) throw new SyncCryptoError('invalid_sync_code', '同步码格式不对，请检查是否完整复制')
  return bytes
}

export async function deriveSyncCredentials(syncCode: string): Promise<SyncCredentials> {
  const subtle = requireSubtleCrypto()
  const codeBytes = decodeSyncCode(syncCode)
  const material = await subtle.importKey('raw', codeBytes as BufferSource, 'HKDF', false, ['deriveBits', 'deriveKey'])
  const deriveEncryptionKey = (info: Uint8Array<ArrayBuffer>) => subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: HKDF_SALT, info },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
  const [tokenBits, encryptionKey, secretsVaultKey] = await Promise.all([
    subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: HKDF_SALT, info: TOKEN_INFO }, material, 256),
    deriveEncryptionKey(KEY_INFO),
    deriveEncryptionKey(VAULT_INFO)
  ])
  return {
    accessToken: toBase64Url(new Uint8Array(tokenBits)),
    encryptionKey,
    secretsVaultKey
  }
}

function vaultPayload(value: unknown): ApiKeysVaultPayload {
  const payload = value as Partial<ApiKeysVaultPayload> | null
  const keys = payload?.keys
  if (!keys || typeof keys !== 'object' || Array.isArray(keys) || Object.values(keys).some(key => typeof key !== 'string')
      || (payload?.zhipuApiKey !== undefined && typeof payload.zhipuApiKey !== 'string')) {
    throw new SyncCryptoError('vault_invalid', 'API Key 保险箱内容格式不正确')
  }
  return { keys, zhipuApiKey: payload?.zhipuApiKey }
}

export async function encryptApiKeysVault(payload: ApiKeysVaultPayload, key: CryptoKey): Promise<string> {
  const subtle = requireSubtleCrypto()
  const plain = encoder.encode(JSON.stringify(vaultPayload(payload)))
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  let cipher: ArrayBuffer
  try {
    cipher = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: VAULT_MAGIC }, key, plain)
  } catch {
    throw new SyncCryptoError('vault_encrypt_failed', 'API Key 保险箱加密失败')
  }
  const envelope = new Uint8Array(VAULT_MAGIC.length + iv.length + cipher.byteLength)
  envelope.set(VAULT_MAGIC)
  envelope.set(iv, VAULT_MAGIC.length)
  envelope.set(new Uint8Array(cipher), VAULT_MAGIC.length + iv.length)
  return toBase64Url(envelope)
}

export async function decryptApiKeysVault(cipher: string, key: CryptoKey): Promise<ApiKeysVaultPayload> {
  const subtle = requireSubtleCrypto()
  const headerSize = VAULT_MAGIC.length + IV_BYTES
  const envelope = decodeBase64Url(cipher, Math.floor(cipher.length * 3 / 4))
  if (!envelope || envelope.length < headerSize + AUTH_TAG_BYTES || !VAULT_MAGIC.every((byte, i) => envelope[i] === byte)) {
    throw new SyncCryptoError('vault_invalid', 'API Key 保险箱密文格式不正确')
  }
  const iv = envelope.slice(VAULT_MAGIC.length, headerSize)
  let plain: ArrayBuffer
  try {
    plain = await subtle.decrypt({ name: 'AES-GCM', iv, additionalData: VAULT_MAGIC }, key, envelope.slice(headerSize))
  } catch {
    throw new SyncCryptoError('vault_decrypt_failed', 'API Key 保险箱密钥不匹配或密文已损坏')
  }
  let value: unknown
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plain))
  } catch {
    throw new SyncCryptoError('vault_invalid', 'API Key 保险箱内容格式不正确')
  }
  return vaultPayload(value)
}

/** 仅上传会跨设备同步的字段：去除 API Key、PIN、同步码和本机元数据，不同步照片二进制（保留 assetIds）。 */
export function prepareCloudSnapshot(snapshot: LedgerSnapshot): LedgerSnapshot {
  const clean = withoutSecrets(snapshot)
  const syncOptions = clean.meta.find(row => row.key === SYNC_OPTIONS_KEY)?.value as SyncOptions | undefined
  const vault = snapshot.meta.find(row => row.key === API_KEYS_VAULT_KEY)
  const vaultValue = vault?.value as ApiKeysVault | undefined
  const meta = clean.meta.filter(row => isLedgerMetaKey(row.key) || isSettingsMetaKey(row.key))
  if (vault && (vaultValue?.cleared === true || syncOptions?.syncApiKeys === true)) meta.push(normalizeSettingsMeta(vault))
  return {
    ...clean,
    assets: [],
    meta
  }
}

export async function encryptLedgerSnapshot(snapshot: LedgerSnapshot, key: CryptoKey): Promise<Uint8Array> {
  const subtle = requireSubtleCrypto()
  const plain = strToU8(JSON.stringify(normalizeLedger(prepareCloudSnapshot(snapshot))))
  if (plain.length > MAX_LEDGER_BYTES) throw new SyncCryptoError('payload_too_large', new LedgerSizeError().message)
  const compressed = deflateSync(plain)
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const cipher = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: MAGIC }, key, compressed as BufferSource))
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
  const subtle = requireSubtleCrypto()
  const iv = envelope.slice(MAGIC.byteLength, MAGIC.byteLength + IV_BYTES)
  const cipher = envelope.slice(MAGIC.byteLength + IV_BYTES)
  let compressed: Uint8Array
  try {
    compressed = new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv, additionalData: MAGIC }, key, cipher as BufferSource))
  } catch {
    throw new SyncCryptoError('decrypt_failed', '同步码不正确或云端数据已损坏')
  }
  try {
    const parsed = JSON.parse(inflateLedger(compressed))
    if (!Array.isArray(parsed?.transactions)) throw new Error('invalid payload')
    return normalizeLedger(parsed)
  } catch (error) {
    if (error instanceof LedgerSizeError) throw new SyncCryptoError('payload_too_large', error.message)
    if (error instanceof SettingsMetaError) throw new SyncCryptoError('invalid_ledger', error.message)
    throw new SyncCryptoError('invalid_ledger', '云端账本内容损坏或格式不正确，未合并')
  }
}
