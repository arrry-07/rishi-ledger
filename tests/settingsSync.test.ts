import { expect, it, vi } from 'vitest'
import { exportLedgerZip, importLedgerZip, serializeLedger } from '../src/domain/sync/archiveZip'
import { decryptApiKeysVault, deriveSyncCredentials, encryptApiKeysVault, generateSyncCode, prepareCloudSnapshot } from '../src/domain/sync/cloudCrypto'
import { normalizeLedger } from '../src/domain/sync/ledgerInput'
import { mergeLedgers } from '../src/domain/sync/mergeEngine'
import { decodeQrChunks, decodeQrChunksWithPassword, encodeQrChunks, encodeQrChunksWithPassword } from '../src/domain/sync/qrTransfer'
import type { AppMetaRecord } from '../src/domain/types'
import { restoreSyncedAI } from '../src/domain/sync/settingsSync'
import { bindDirectoryAndSync } from '../src/domain/sync/fileSystemSync'
import { routeFor, type AIConfig } from '../src/domain/nlp/aiAdapter'

const encrypted: AppMetaRecord = { key: 'secret:aiKeys', value: { v: 1, cipher: 'vaultCipherFixture' }, updatedAt: 7 }
const cleared: AppMetaRecord = { key: 'secret:aiKeys', value: { v: 1, cleared: true }, updatedAt: 7 }
const enabled: AppMetaRecord = { key: 'pref:syncOptions', value: { syncApiKeys: true }, updatedAt: 7 }
const disabled: AppMetaRecord = { ...enabled, value: { syncApiKeys: false } }
const profiles: AppMetaRecord = { key: 'pref:aiProfiles', value: { activeProfileId: 'first', profiles: [
  { id: 'first', providerKind: 'openai_compatible', name: '云端接口', baseUrl: 'https://example.test', model: 'text', apiKey: 'plaintext-fixture', updatedAt: 5 }
] }, updatedAt: 5 }
const book = (...meta: AppMetaRecord[]) => ({ ...normalizeLedger({}), meta })

it('设置按更新时间合并，同时间保存墓碑、优先关闭开关，忽略其他设备元数据', () => {
  const x = { key: 'pref:shibao', value: { visible: false, quiet: false }, updatedAt: 2 }
  const y = { ...x, updatedAt: 3, value: { visible: true, quiet: true } }
  const deviceMeta = ['pinAuth', 'lastLedgerId', 'cloudSync', 'localEpoch', 'localWipeEpoch', 'autoBookPending']
    .map(key => ({ key, value: 'device-only', updatedAt: 8 }))
  const left = book(encrypted, enabled, x)
  const right = book(cleared, disabled, y, ...deviceMeta)
  const leftResult = mergeLedgers(left, right).snapshot.meta
  const rightResult = mergeLedgers(right, left).snapshot.meta.filter(row => !deviceMeta.some(device => device.key === row.key))
  expect(leftResult).toEqual([cleared, disabled, y])
  expect(rightResult).toEqual(leftResult)
  expect(normalizeLedger(right).meta).toEqual([cleared, disabled, y])
  expect(() => normalizeLedger(book({ ...encrypted, value: { v: 2, cipher: 'invalid' } }))).toThrow('secret:aiKeys')
})

it('快照默认去掉密文，仅保留启用的密文或清除墓碑，配置描述剥离 apiKey', () => {
  expect(prepareCloudSnapshot(book(encrypted)).meta).toEqual([])
  expect(prepareCloudSnapshot(book(encrypted, disabled)).meta).toEqual([disabled])
  expect(prepareCloudSnapshot(book(encrypted, enabled)).meta).toEqual([enabled, encrypted])
  expect(prepareCloudSnapshot(book(cleared, disabled)).meta).toEqual([disabled, cleared])
  expect(JSON.stringify(prepareCloudSnapshot(book(profiles)))).not.toMatch(/apiKey|plaintext-fixture/)
})

it('独立 LWW 选中旧保险箱和新端点时，不把旧端点 Key 绑定给新地址', async () => {
  const { secretsVaultKey } = await deriveSyncCredentials(generateSyncCode())
  const cipher = await encryptApiKeysVault({ keys: { first: 'old-endpoint-fixture' } }, secretsVaultKey)
  const remote = normalizeLedger(book(profiles, { ...encrypted, value: { v: 1, cipher } }, enabled))
  const descriptor = (profiles.value as { profiles: Array<Record<string, unknown>> }).profiles[0]
  const revised = normalizeLedger(book({
    ...profiles, updatedAt: 9,
    value: { activeProfileId: 'first', profiles: [{ ...descriptor, baseUrl: 'https://new.example.test', updatedAt: 9 }] }
  }))
  const merged = mergeLedgers(revised, remote).snapshot
  await restoreSyncedAI(merged, secretsVaultKey, remote)
  expect(merged.meta.find(row => row.key === 'aiConfig')?.value).toMatchObject({
    baseUrl: 'https://new.example.test', apiKey: ''
  })
  const nextVault = merged.meta.find(row => row.key === 'secret:aiKeys')?.value as { cipher: string }
  expect(await decryptApiKeysVault(nextVault.cipher, secretsVaultKey)).toMatchObject({ keys: { first: '' } })
})

it('智谱描述的端点发生变化时，旧保险箱的兼容 Key 也不会注入', async () => {
  const { secretsVaultKey } = await deriveSyncCredentials(generateSyncCode())
  const descriptor = { id: 'zhipu', name: '智谱', providerKind: 'zhipu', baseUrl: '/old', model: 'glm', updatedAt: 5 }
  const remotePref = { ...profiles, value: { activeProfileId: 'zhipu', profiles: [descriptor] } }
  const cipher = await encryptApiKeysVault({ keys: {}, zhipuApiKey: 'old-zhipu-fixture' }, secretsVaultKey)
  const remote = normalizeLedger(book(remotePref, { ...encrypted, value: { v: 1, cipher } }, enabled))
  const local = normalizeLedger(book({
    ...remotePref, updatedAt: 9, value: { activeProfileId: 'zhipu', profiles: [{ ...descriptor, baseUrl: '/new', updatedAt: 9 }] }
  }))
  const merged = mergeLedgers(local, remote).snapshot
  await restoreSyncedAI(merged, secretsVaultKey, remote)
  const restored = merged.meta.find(row => row.key === 'aiConfig')?.value as AIConfig
  expect(restored.zhipu?.apiKey).toBe('')
  expect(routeFor(restored, 'zhipu')).toBeUndefined()
})

it('保险箱缺少配置描述时仍验证密文完整性', async () => {
  const { secretsVaultKey } = await deriveSyncCredentials(generateSyncCode())
  const valid = await encryptApiKeysVault({ keys: {} }, secretsVaultKey)
  const bytes = Buffer.from(valid, 'base64url')
  bytes[bytes.length - 1] ^= 1
  const snapshot = book(enabled, { ...encrypted, value: { v: 1, cipher: bytes.toString('base64url') } })
  await expect(restoreSyncedAI(snapshot, secretsVaultKey, snapshot)).rejects.toMatchObject({ code: 'vault_decrypt_failed' })
})

it('目录直绑清除传入文件的保险箱和 Key 同步开关，并保留普通设置', async () => {
  const shibao = { key: 'pref:shibao', value: { visible: true, quiet: false }, updatedAt: 2 }
  const content = new Blob([JSON.stringify(book(encrypted, enabled, shibao))])
  const write = vi.fn(async (_data: string) => {})
  vi.stubGlobal('window', { showDirectoryPicker: async () => ({
    getFileHandle: async () => ({ getFile: async () => content, createWritable: async () => ({ write, close: async () => {} }) })
  }) })
  try {
    const result = await bindDirectoryAndSync(book(enabled))
    expect.soft(result.snapshot.meta).toEqual([shibao])
    expect(JSON.parse(write.mock.calls[0][0]).meta).toEqual([shibao])
  } finally {
    vi.unstubAllGlobals()
  }
})

it('JSON、ZIP、普通及口令二维码均排除保险箱、明文 Key 和本机通知队列', async () => {
  const snapshot = book(profiles, encrypted,
    { key: 'autoBookPending', value: ['private-notification-fixture'], updatedAt: 8 },
    { key: 'aiConfig', value: { apiKey: 'plaintext-fixture' }, updatedAt: 5 })
  const zip = await exportLedgerZip(snapshot)
  const serialized = [
    serializeLedger(snapshot),
    JSON.stringify(await importLedgerZip(await zip.arrayBuffer())),
    JSON.stringify(decodeQrChunks(encodeQrChunks(snapshot))),
    JSON.stringify(await decodeQrChunksWithPassword(await encodeQrChunksWithPassword(snapshot, 'test-password'), 'test-password'))
  ]
  for (const value of serialized) {
    expect(value).toContain('pref:aiProfiles')
    expect(value).not.toMatch(/secret:aiKeys|vaultCipherFixture|apiKey|plaintext-fixture|autoBookPending|private-notification-fixture/)
  }
})
