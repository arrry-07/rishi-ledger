import { pendingDates } from '../src/domain/recurring/scheduler'
import { deflateSync, strToU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { createDecipheriv, hkdfSync } from 'node:crypto'
import {
  decodeSyncCode,
  decryptApiKeysVault,
  decryptLedgerSnapshot,
  deriveSyncCredentials,
  encryptLedgerSnapshot,
  encryptApiKeysVault,
  generateSyncCode,
  MAX_CLOUD_PAYLOAD_BYTES,
  normalizeSyncCode,
  prepareCloudSnapshot,
  SyncCryptoError
} from '../src/domain/sync/cloudCrypto'
import { withoutSecrets } from '../src/domain/sync/archiveZip'
import type { LedgerSnapshot } from '../src/domain/types'

it('RSV1 与独立 HKDF/AES-GCM 实现互通，并拒绝错误 Key、篡改和错误头', async () => {
  const code = generateSyncCode()
  const { encryptionKey, secretsVaultKey } = await deriveSyncCredentials(code)
  const { secretsVaultKey: secondKey } = await deriveSyncCredentials(code)
  const payload = { keys: { custom: 'test-api-key' }, zhipuApiKey: 'test-zhipu-key' }
  const cipher = await encryptApiKeysVault(payload, secretsVaultKey)
  const envelope = Buffer.from(cipher, 'base64url')
  const aad = Buffer.from('RSV1')
  expect(envelope.subarray(0, 4)).toEqual(aad)
  expect(secretsVaultKey.extractable).toBe(false)
  expect(await encryptApiKeysVault(payload, secretsVaultKey)).not.toBe(cipher)
  expect(await decryptApiKeysVault(cipher, secondKey)).toEqual(payload)
  const key = Buffer.from(hkdfSync('sha256', decodeSyncCode(code), 'rishi-ledger-sync-v1', 'rishi-ledger-secrets-vault-v1', 32))
  const decipher = createDecipheriv('aes-256-gcm', key, envelope.subarray(4, 16))
  decipher.setAAD(aad)
  decipher.setAuthTag(envelope.subarray(-16))
  const plain = Buffer.concat([decipher.update(envelope.subarray(16, -16)), decipher.final()])
  expect(JSON.parse(plain.toString())).toEqual(payload)
  await expect(decryptApiKeysVault(cipher, encryptionKey)).rejects.toMatchObject({ code: 'vault_decrypt_failed' })
  envelope[20] ^= 1
  await expect(decryptApiKeysVault(envelope.toString('base64url'), secretsVaultKey)).rejects.toMatchObject({ code: 'vault_decrypt_failed' })
  envelope[0] ^= 1
  await expect(decryptApiKeysVault(envelope.toString('base64url'), secretsVaultKey)).rejects.toMatchObject({ code: 'vault_invalid' })
})

function sampleSnapshot(): LedgerSnapshot {
  const blob = new Blob(['photo-bytes'], { type: 'image/webp' })
  return {
    accounts: [{ id: 'acc-1', name: '微信', kind: 'wechat', initialBalanceCents: 1000, includeInNetWorth: true, sortOrder: 1, updatedAt: 10, deletedAt: null }],
    categories: [{ id: 'cat-1', name: '餐饮', flow: 'expense', icon: '', colorToken: 'coral', monthlyBudgetCents: 90000, sortOrder: 1, updatedAt: 10, deletedAt: null }],
    transactions: [{ id: 'tx-1', date: '2026-12-20', time: '12:00', type: 'expense', amountCents: 2600, categoryId: 'cat-1', accountId: 'acc-1', note: '秘密牛肉面-998877', tags: ['美食'], worthy: true, assetIds: ['asset-1'], source: 'manual', updatedAt: 20, deletedAt: null }],
    journalEntries: [{ id: 'j-1', date: '2026-12-20', title: '江边散步', body: '和朋友聊天很开心', tags: [], assetIds: ['asset-1'], linkedTxIds: ['tx-1'], highlight: true, updatedAt: 21, deletedAt: null }],
    assets: [{ id: 'asset-1', sha256: 'abc', mimeType: 'image/webp', blob, thumbBlob: blob, width: 10, height: 10, sizeBytes: blob.size, createdAt: 20, updatedAt: 20, deletedAt: null }],
    recurringRules: [{ id: 'r-1', title: '话费', type: 'expense', amountCents: 3000, categoryId: 'cat-1', accountId: 'acc-1', cadence: 'monthly', dayOfPeriod: 1, autoPost: false, enabled: true, lastTriggeredDate: null, updatedAt: 22, deletedAt: null }],
    savingsGoals: [{ id: 'g-1', name: '耳机', targetCents: 100000, currentCents: 5000, deadline: '2027-03-01', deposits: [{ id: 'd-1', date: '2026-12-20', amountCents: 5000, updatedAt: 23, deletedAt: null }, { id: 'd-2', date: '2026-12-20', amountCents: 1000, updatedAt: 24, deletedAt: 24 }], updatedAt: 24, deletedAt: null }],
    meta: [
      { key: 'day:2026-12-20', value: { mood: 5, line: '今天很开心' }, updatedAt: 30 },
      { key: 'monthlyBudgetCents', value: 200000, updatedAt: 31 },
      { key: 'aiConfig', value: { apiKey: 'super-secret-api-key' }, updatedAt: 32 },
      { key: 'pinAuth', value: { hash: 'secret-pin-hash' }, updatedAt: 33 },
      { key: 'cloudSync', value: { syncCode: 'secret-sync-code-value' }, updatedAt: 34 },
      { key: 'demoMode', value: 'cleared', updatedAt: 35 },
      { key: 'schemaVersion', value: 2, updatedAt: 36 },
      { key: 'lastBackupAt', value: 999, updatedAt: 37 },
      { key: 'batch:1', value: { transactionIds: ['tx-1'] }, updatedAt: 38 }
    ]
  }
}

function containsBytes(haystack: Uint8Array, needle: Uint8Array): boolean {
  outer: for (let i = 0; i <= haystack.length - needle.length; i += 1) {
    for (let j = 0; j < needle.length; j += 1) {
      if (haystack[i + j] !== needle[j]) continue outer
    }
    return true
  }
  return false
}

describe('cloudCrypto', () => {
  it('生成并校验 32 字节 base64url 同步码', () => {
    const first = generateSyncCode()
    const second = generateSyncCode()
    expect(first).not.toBe(second)
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(decodeSyncCode(`  ${first.slice(0, 20)}\n${first.slice(20)}  `).byteLength).toBe(32)
    expect(normalizeSyncCode(` ${first.slice(0, 10)} ${first.slice(10)} `)).toBe(first)

    for (const bad of ['', 'not-base64!@#', 'AQID', first + 'A']) {
      try {
        decodeSyncCode(bad)
        throw new Error(`应当拒绝无效同步码: ${bad}`)
      } catch (error) {
        expect(error).toBeInstanceOf(SyncCryptoError)
        expect((error as SyncCryptoError).code).toBe('invalid_sync_code')
      }
    }
  })

  it('使用 HKDF-SHA-256 派生彼此独立且不可导出的访问令牌与加密密钥', async () => {
    const codeA = generateSyncCode()
    const codeB = generateSyncCode()
    const credA1 = await deriveSyncCredentials(codeA)
    const credA2 = await deriveSyncCredentials(codeA)
    const credB = await deriveSyncCredentials(codeB)

    expect(credA1.accessToken).toBe(credA2.accessToken)
    expect(credA1.accessToken).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(credA1.accessToken).not.toBe(codeA)
    expect(credA1.accessToken).not.toBe(credB.accessToken)
    expect(credA1.encryptionKey.extractable).toBe(false)
  })

  it('withoutSecrets 与 prepareCloudSnapshot 剥离密钥、cloudSync 与本机元数据，保留 assetIds', () => {
    const snap = sampleSnapshot()
    expect(withoutSecrets(snap).meta.map((item) => item.key)).not.toContain('cloudSync')
    expect(withoutSecrets(snap).meta.map((item) => item.key)).not.toContain('aiConfig')
    expect(withoutSecrets(snap).meta.map((item) => item.key)).not.toContain('pinAuth')

    const prepared = prepareCloudSnapshot(snap)
    expect(prepared.assets).toEqual([])
    expect(prepared.transactions[0].assetIds).toEqual(['asset-1'])
    expect(prepared.journalEntries[0].assetIds).toEqual(['asset-1'])
    expect(prepared.meta.map((item) => item.key).sort()).toEqual(['day:2026-12-20', 'monthlyBudgetCents'])
  })

  it('加密往返无损、每次随机 IV、密文中搜不到明文，且错误密钥或篡改会失败', async () => {
    const snap = sampleSnapshot()
    const creds = await deriveSyncCredentials(generateSyncCode())
    const other = await deriveSyncCredentials(generateSyncCode())

    const enc1 = await encryptLedgerSnapshot(snap, creds.encryptionKey)
    const enc2 = await encryptLedgerSnapshot(snap, creds.encryptionKey)
    expect(enc1).not.toEqual(enc2)

    const encText = new TextDecoder('utf-8', { fatal: false }).decode(enc1)
    expect(encText).not.toContain('秘密牛肉面-998877')
    expect(encText).not.toContain('super-secret-api-key')
    expect(encText).not.toContain('secret-sync-code-value')
    expect(containsBytes(enc1, new TextEncoder().encode('秘密牛肉面-998877'))).toBe(false)

    const decrypted = await decryptLedgerSnapshot(enc1, creds.encryptionKey)
    expect(decrypted.transactions?.[0]).toMatchObject({ id: 'tx-1', note: '秘密牛肉面-998877', assetIds: ['asset-1'] })
    expect(decrypted.journalEntries?.[0]).toMatchObject({ id: 'j-1', assetIds: ['asset-1'] })
    expect(decrypted.savingsGoals?.[0].deposits).toHaveLength(2)
    expect(decrypted.assets).toEqual([])
    expect(decrypted.meta?.map((item) => item.key).sort()).toEqual(['day:2026-12-20', 'monthlyBudgetCents'])

    // 错误密钥
    await expect(decryptLedgerSnapshot(enc1, other.encryptionKey)).rejects.toMatchObject({ code: 'decrypt_failed' })
    // 篡改密文
    const tampered = new Uint8Array(enc1)
    tampered[tampered.length - 1] ^= 0xff
    await expect(decryptLedgerSnapshot(tampered, creds.encryptionKey)).rejects.toMatchObject({ code: 'decrypt_failed' })
    // 篡改魔数头
    const badMagic = new Uint8Array(enc1)
    badMagic[0] ^= 0xff
    await expect(decryptLedgerSnapshot(badMagic, creds.encryptionKey)).rejects.toMatchObject({ code: 'decrypt_failed' })
  })

  it('压缩加密后超过 1.8 MB 会抛 payload_too_large', async () => {
    const creds = await deriveSyncCredentials(generateSyncCode())
    const snap = sampleSnapshot()
    // 生成不可压缩的高熵内容，保证 deflate 之后仍大于 1.8 MB
    const chunks: string[] = []
    let bytes = 0
    while (bytes < MAX_CLOUD_PAYLOAD_BYTES + 150_000) {
      const buf = crypto.getRandomValues(new Uint8Array(32_768))
      let bin = ''
      for (let i = 0; i < buf.length; i += 1) bin += String.fromCharCode(buf[i])
      chunks.push(btoa(bin))
      bytes += 32_768
    }
    snap.transactions[0].note = chunks.join('')

    await expect(encryptLedgerSnapshot(snap, creds.encryptionKey)).rejects.toMatchObject({ code: 'payload_too_large' })
  })

  it('旧账中的无效日历日期、零元、空截止日和缺省列表可往返云端', async () => {
    const book = sampleSnapshot()
    const { encryptionKey } = await deriveSyncCredentials(generateSyncCode())
    const legacy = JSON.parse(JSON.stringify(book))
    Object.assign(legacy.transactions[0], { date: '2025-02-29', amountCents: 0, time: '', tags: undefined, assetIds: undefined })
    Object.assign(legacy.journalEntries[0], { date: '2025-02-29', tags: undefined, assetIds: undefined, linkedTxIds: undefined })
    Object.assign(legacy.savingsGoals[0], { deadline: '', deposits: undefined })
    Object.assign(legacy.recurringRules[0], { dayOfPeriod: 1.5, amountCents: 0 })
    legacy.meta.push({ key: 'day:2025-02-29', value: { mood: -1, line: '' }, updatedAt: 1 })
    const bytes = await encryptLedgerSnapshot(legacy, encryptionKey)
    const restored = await decryptLedgerSnapshot(bytes, encryptionKey)
    expect(restored.transactions?.[0]).toMatchObject({ date: '2025-02-29', amountCents: 0, tags: [], assetIds: [] })
    expect(restored.journalEntries?.[0]).toMatchObject({ tags: [], assetIds: [], linkedTxIds: [] })
    expect(restored.savingsGoals?.[0]).toMatchObject({ deadline: '', deposits: [], currentCents: 5000 })
    expect(restored.recurringRules?.[0]).toMatchObject({ amountCents: 0, dayOfPeriod: 1.5 })
    expect(restored.meta?.some((row) => row.key === 'day:2025-02-29')).toBe(true)
  })

  it('上传前拒绝非整数分、明细重复和坏时间戳，已认证的坏内容不报同步码错误', async () => {
    const { encryptionKey } = await deriveSyncCredentials(generateSyncCode())
    const book = sampleSnapshot()
    book.transactions[0].amountCents = 1.5
    await expect.soft(encryptLedgerSnapshot(book, encryptionKey)).rejects.toThrow('账本内容')
    const magic = strToU8('RSH1')
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const compressed = deflateSync(strToU8(JSON.stringify(prepareCloudSnapshot(book))))
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: magic }, encryptionKey, compressed)
    const envelope = new Uint8Array([...magic, ...iv, ...new Uint8Array(cipher)])
    await expect.soft(decryptLedgerSnapshot(envelope, encryptionKey)).rejects.toMatchObject({
      code: 'invalid_ledger', message: expect.stringContaining('账本内容')
    })
    const repeated = sampleSnapshot()
    repeated.savingsGoals[0].deposits.push(repeated.savingsGoals[0].deposits[0])
    await expect.soft(encryptLedgerSnapshot(repeated, encryptionKey)).rejects.toThrow('账本内容')
    const invalidStamp = sampleSnapshot()
    invalidStamp.journalEntries[0].updatedAt = NaN
    await expect(encryptLedgerSnapshot(invalidStamp, encryptionKey)).rejects.toThrow('账本内容')
  })

  it('周期日为 null 的旧规则可以同步，三种周期都不误触发', async () => {
    const { encryptionKey } = await deriveSyncCredentials(generateSyncCode())
    const book = sampleSnapshot()
    const rule = book.recurringRules[0]
    book.recurringRules = (['daily', 'weekly', 'monthly'] as const).map((cadence) => ({
      ...rule, id: cadence, cadence, dayOfPeriod: null, autoPost: true
    }))
    expect.soft(book.recurringRules.flatMap((row) => pendingDates(row, '2026-12-01'))).toEqual([])
    const restored = await decryptLedgerSnapshot(await encryptLedgerSnapshot(book, encryptionKey), encryptionKey)
    expect(restored.recurringRules?.map((row) => row.dayOfPeriod)).toEqual([null, null, null])
    expect(restored.recurringRules!.flatMap((row) => pendingDates(row, '2026-12-31'))).toEqual([])
  })
})
