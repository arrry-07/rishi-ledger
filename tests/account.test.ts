import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { createDecipheriv, createHash, hkdfSync, pbkdf2Sync } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FolioDB } from '../src/db/schema'
import { LedgerRepository, UndoStack } from '../src/db/repository'
import { AccountClient, AccountError } from '../src/domain/sync/account'
import { CloudSyncClient } from '../src/domain/sync/cloudSync'
import { decryptApiKeysVault, decryptLedgerSnapshot, deriveSyncCredentials, generateSyncCode, prepareCloudSnapshot } from '../src/domain/sync/cloudCrypto'
import { exportLedgerZip, importLedgerZip, serializeLedger } from '../src/domain/sync/archiveZip'
import { encodeQrChunks, decodeQrChunks, encodeQrChunksWithPassword, decodeQrChunksWithPassword } from '../src/domain/sync/qrTransfer'
import { handleRequest } from '../worker/index'
import { createSqliteD1 } from './sqliteD1'
import { getActiveAIProfile, normalizeAIConfig, routeFor, upsertAIProfile, ZHIPU, type AIConfig } from '../src/domain/nlp/aiAdapter'
import { getSyncApiKeysOption } from '../src/domain/sync/settingsSync'

const setup = 'local-only-test'
const user = 'test_账'
const password = ' local password 12 '
const url = 'https://local.test'
let server: ReturnType<typeof createSqliteD1>
const cleanup: Array<() => Promise<void>> = []
const messages: string[] = []
const send: typeof fetch = async (input, init) => {
  const req = new Request(new URL(String(input), url), init)
  const content = await req.clone().text()
  const res = await handleRequest(req, { DB: server.db, SETUP_CODE: setup })
  messages.push(JSON.stringify([...req.headers]), content, await res.clone().text())
  return res
}

function device(fetchFn = send) {
  const db = new FolioDB(crypto.randomUUID())
  const stack = new UndoStack()
  const repo = new LedgerRepository(db, stack)
  const sync = new CloudSyncClient({ repository: repo, fetch: fetchFn, debounceMs: 60000 })
  const client = new AccountClient(sync, fetchFn)
  cleanup.push(async () => { sync.dispose(); await db.delete() })
  const put = (id: string) => repo.putTransaction({
    id, date: '2026-12-21', type: 'expense', accountId: 'cash', categoryId: 'food', amountCents: 123,
    time: '12:00', note: id, tags: [], worthy: false, source: 'manual', updatedAt: Date.now(), deletedAt: null
  })
  const ids = async () => (await repo.snapshot()).transactions.map(tx => tx.id).sort()
  return { client, db, repo, sync, stack, put, ids }
}

beforeEach(() => {
  server = createSqliteD1()
  messages.length = 0
})
afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  while (cleanup.length) await cleanup.pop()!()
})

async function cloudMeta(recoveryCode: string) {
  const credentials = await deriveSyncCredentials(recoveryCode)
  const response = await send('/api/ledger', { headers: { Authorization: `Bearer ${credentials.accessToken}` } })
  expect(response.status).toBe(200)
  const remote = await decryptLedgerSnapshot(new Uint8Array(await response.arrayBuffer()), credentials.encryptionKey)
  return remote.meta ?? []
}

const fixtureAI: AIConfig = { baseUrl: 'https://first.example.test', model: 'text', apiKey: 'fixture-key', enabled: true }

it.each<{ channel: string; initial: AIConfig; selection: Partial<AIConfig>; first: Partial<AIConfig>; second: Partial<AIConfig>; expectedId: string; expected: object; model: string }>([
  {
    channel: 'Magpie 切 Ollama', initial: { ...fixtureAI, mode: 'local', preset: 'magpie' },
    selection: { preset: 'model' },
    first: { offline: { baseUrl: 'http://localhost:11434/v1', model: 'first-ollama', apiKey: '', effort: 'medium' } },
    second: { offline: { baseUrl: 'http://localhost:11435/v1', model: 'second-ollama', apiKey: 'ollama-fixture', effort: 'high' } },
    expectedId: 'local_model', expected: { baseUrl: 'http://localhost:11435/v1', apiKey: 'ollama-fixture', effort: 'high' }, model: 'second-ollama'
  },
  {
    channel: '自定义切智谱', initial: fixtureAI,
    selection: { mode: 'zhipu', enabled: true },
    first: { zhipu: { ...ZHIPU, apiKey: 'zhipu-first-fixture' } },
    second: { zhipu: { model: 'second-glm', imageModel: 'second-vision', apiKey: 'zhipu-second-fixture' } },
    expectedId: 'zhipu', expected: { apiKey: 'zhipu-second-fixture', imageModel: 'second-vision' }, model: 'second-glm'
  },
  {
    channel: '本地规则切自定义', initial: { ...fixtureAI, mode: 'rules', enabled: false, baseUrl: '', model: '', apiKey: '' },
    selection: { mode: 'custom', enabled: true },
    first: { baseUrl: 'https://new.example.test', model: 'first-custom', apiKey: 'first-custom-fixture' },
    second: { baseUrl: 'https://edited.example.test', model: 'second-custom', apiKey: 'second-custom-fixture', effort: 'high' },
    expectedId: 'openai_compatible', expected: { baseUrl: 'https://edited.example.test', apiKey: 'second-custom-fixture', effort: 'high' }, model: 'second-custom'
  }
])('旧设置页切换通道后两次保存都会保留填写的参数（$channel）', async ({ initial, selection, first, second, expectedId, expected, model }) => {
  const { repo } = device()
  await repo.setMeta('aiConfig', normalizeAIConfig(initial))
  const original = (await repo.getMeta<AIConfig>('aiConfig'))!
  const switched = { ...original, ...selection }
  await repo.setMeta('aiConfig', switched)
  // 模拟旧页面组件的状态，切换和保存之后仍持有切换前的 activeProfileId。
  const firstDraft = { ...switched, ...first }
  await repo.setMeta('aiConfig', firstDraft)
  expect.soft(getActiveAIProfile(await repo.getMeta<AIConfig>('aiConfig'))).toMatchObject({
    id: expectedId, ...(first.offline ?? first.zhipu ?? first)
  })
  await repo.setMeta('aiConfig', { ...firstDraft, ...second })
  const saved = (await repo.getMeta<AIConfig>('aiConfig'))!
  expect.soft(getActiveAIProfile(saved)).toMatchObject({ id: expectedId, model, ...expected })
  expect.soft(routeFor(saved)).toMatchObject({ model })
  expect(saved.profiles?.filter(profile => profile.id !== expectedId)).toEqual(original.profiles?.filter(profile => profile.id !== expectedId))
})

it('同步带 profiles 的配置后，旧设置页仍能保存端点并切到本地规则', async () => {
  const a = device()
  const b = device()
  await a.repo.setMeta('aiConfig', fixtureAI)
  await a.repo.setSyncApiKeysOption(true)
  await a.client.register(user, password, setup)
  await b.client.login(user, password)
  const synced = (await b.repo.getMeta<AIConfig>('aiConfig'))!
  expect(synced.activeProfileId).toBe('openai_compatible')
  expect(routeFor(synced)?.model).toBe('text')
  const edited: AIConfig = {
    ...synced, baseUrl: 'https://edited.example.test', model: 'new-model', apiKey: 'edited-fixture', effort: 'high'
  }
  expect.soft(routeFor(edited)).toMatchObject({ url: '/api/ai/chat', model: 'new-model', effort: 'high', headers: { 'X-AI-Base': 'https://edited.example.test/v1' } })
  await b.repo.setMeta('aiConfig', edited)
  const saved = (await b.repo.getMeta<AIConfig>('aiConfig'))!
  expect.soft(getActiveAIProfile(saved)).toMatchObject({ baseUrl: edited.baseUrl, model: edited.model, apiKey: edited.apiKey })
  const rules: AIConfig = { ...saved, mode: 'rules', enabled: false }
  expect.soft(routeFor(rules)).toBeUndefined()
  await b.repo.setMeta('aiConfig', rules)
  expect.soft(routeFor(await b.repo.getMeta<AIConfig>('aiConfig'))).toBeUndefined()
  expect(await b.repo.getMeta('pref:aiProfiles')).toMatchObject({ activeProfileId: 'rules' })
})

it('离线设备更新配置后重连，仍保留其他设备已上传的 Key 清除墓碑', async () => {
  const a = device()
  const b = device()
  await a.repo.setMeta('aiConfig', fixtureAI)
  await a.repo.setSyncApiKeysOption(true)
  const { recoveryCode } = await a.client.register(user, password, setup)
  const initialVault = (await cloudMeta(recoveryCode)).find(row => row.key === 'secret:aiKeys')!
  const sameMillisecond = vi.spyOn(Date, 'now').mockReturnValue(initialVault.updatedAt)
  await a.repo.setMeta('aiConfig', { ...fixtureAI, apiKey: 'same-tick-fixture' })
  sameMillisecond.mockRestore()
  expect((await a.sync.syncNow()).phase).toBe('idle')
  await b.client.login(user, password)
  const initial = (await b.repo.getMeta<AIConfig>('aiConfig'))!
  const first = getActiveAIProfile(initial)!
  expect(first.apiKey).toBe('same-tick-fixture')
  await b.repo.setMeta('aiConfig', upsertAIProfile(initial, { ...first, apiKey: 'rotated-fixture' }))
  expect((await b.sync.syncNow()).phase).toBe('idle')
  await a.sync.syncNow()
  expect(getActiveAIProfile(await a.repo.getMeta<AIConfig>('aiConfig'))?.apiKey).toBe('rotated-fixture')
  await a.repo.setSyncApiKeysOption(false, { clearRemote: true })
  await a.sync.syncNow()
  const tombstone = (await cloudMeta(recoveryCode)).find(row => row.key === 'secret:aiKeys')!
  expect(tombstone.value).toEqual({ v: 1, cleared: true })

  const saved = (await b.repo.getMeta<AIConfig>('aiConfig'))!
  const active = getActiveAIProfile(saved)!
  const clock = vi.spyOn(Date, 'now').mockReturnValue(tombstone.updatedAt + 10)
  await b.repo.setMeta('aiConfig', upsertAIProfile(saved, { ...active, model: 'offline-edit', apiKey: 'offline-fixture', updatedAt: tombstone.updatedAt + 10 }))
  clock.mockRestore()
  expect((await b.sync.syncNow()).phase).toBe('idle')
  expect(await b.repo.getMeta('secret:aiKeys')).toEqual(tombstone.value)
  const remote = await cloudMeta(recoveryCode)
  expect(remote.find(row => row.key === 'secret:aiKeys')).toEqual(tombstone)
  expect(remote.find(row => row.key === 'pref:aiProfiles')?.value).toMatchObject({
    profiles: expect.arrayContaining([expect.objectContaining({ id: active.id, model: 'offline-edit' })])
  })
})

it('非激活智谱配置的新 Key 优先于旧兼容字段，并可跨设备恢复', async () => {
  const a = device()
  const b = device()
  const initial = normalizeAIConfig({ ...fixtureAI, zhipu: ZHIPU })
  const zhipu = initial.profiles.find(profile => profile.id === 'zhipu')!
  const { recoveryCode } = await a.client.register(user, password, setup)
  await a.repo.setMeta('aiConfig', upsertAIProfile(initial, { ...zhipu, apiKey: 'new-zhipu-fixture' }))
  await a.repo.setSyncApiKeysOption(true)
  expect((await a.sync.syncNow()).phase).toBe('idle')
  const vault = (await cloudMeta(recoveryCode)).find(row => row.key === 'secret:aiKeys')?.value as { cipher: string }
  const { secretsVaultKey } = await deriveSyncCredentials(recoveryCode)
  const payload = await decryptApiKeysVault(vault.cipher, secretsVaultKey)
  expect.soft(payload.zhipuApiKey).toBe('new-zhipu-fixture')
  expect(payload.keys.zhipu).toBe('new-zhipu-fixture')
  await b.client.login(user, password)
  const restored = await b.repo.getMeta<AIConfig>('aiConfig')
  expect(restored).toMatchObject({ activeProfileId: 'openai_compatible', zhipu: { apiKey: 'new-zhipu-fixture' } })
})

it('同步全部偏好，新设备继承 Key 开关，默认关闭和显式清除均不上传密文', async () => {
  const a = device()
  const b = device()
  const localPreferences = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => localPreferences.get(key) ?? null,
    setItem: (key: string, value: string) => localPreferences.set(key, value),
    removeItem: (key: string) => localPreferences.delete(key)
  })
  const aiConfig: AIConfig = {
    baseUrl: 'https://example.test', model: 'text', apiKey: 'api-fixture-A', enabled: true,
    zhipu: { apiKey: 'zhipu-fixture-A', model: 'glm-text', imageModel: 'glm-image' }
  }
  const look = { skin: 'night', accent: 2, rs: 1, fs: 1.1, gap: 1, slim: true }
  const feedback = { soundEnabled: false, hapticsEnabled: true }
  const shibao = { visible: false, quiet: true }
  const autoBook = { enabled: true, mode: 'review', useAiEnrich: false, packages: ['test.pay'], ignoreKeywords: ['refund'], updatedAt: 4 }
  await a.repo.setMeta('aiConfig', aiConfig)
  await a.repo.setMeta('pref:look', look)
  await a.repo.setMeta('pref:feedback', feedback)
  await a.repo.setMeta('pref:shibao', shibao)
  await a.repo.setMeta('pref:autoBook', autoBook)
  const { recoveryCode } = await a.client.register(user, password, setup)
  const first = await cloudMeta(recoveryCode)
  expect(first.map(row => row.key)).not.toContain('secret:aiKeys')
  expect(JSON.stringify(first)).not.toContain('api-fixture-A')

  await a.repo.setSyncApiKeysOption(true)
  await a.sync.syncNow()
  await a.repo.setSyncApiKeysOption(false)
  await a.sync.syncNow()
  expect((await cloudMeta(recoveryCode)).find(row => row.key === 'secret:aiKeys')).toBeUndefined()

  await a.repo.setSyncApiKeysOption(true)
  expect((await a.sync.syncNow()).phase).toBe('idle')
  const enabled = await cloudMeta(recoveryCode)
  expect(enabled.find(row => row.key === 'pref:syncOptions')?.value).toEqual({ syncApiKeys: true })
  const vault = enabled.find(row => row.key === 'secret:aiKeys')
  expect(vault?.value).toMatchObject({ v: 1, cipher: expect.any(String) })
  expect(JSON.stringify(enabled)).not.toMatch(/apiKey|fixture-A/)
  const revision = a.sync.getState().revision
  expect((await a.sync.syncNow()).revision).toBe(revision)
  expect(await b.client.login(user, password)).toMatchObject({ status: 'connected' })
  const saved = await b.repo.getMeta<AIConfig>('aiConfig')
  expect(getActiveAIProfile(saved)?.apiKey).toBe(aiConfig.apiKey)
  expect(saved?.zhipu?.apiKey).toBe(aiConfig.zhipu?.apiKey)
  expect(getSyncApiKeysOption(await b.repo.snapshot())).toBe(true)
  expect(await b.repo.getMeta('pref:autoBook')).toEqual(autoBook)
  expect(JSON.parse(localPreferences.get('rishi-look')!)).toEqual(look)
  expect(JSON.parse(localPreferences.get('rishi-feedback')!)).toEqual(feedback)
  expect(JSON.parse(localPreferences.get('rishi-shibao')!)).toEqual(shibao)

  await a.repo.setSyncApiKeysOption(false, { clearRemote: true })
  await a.sync.syncNow()
  // 另一台仍持有旧密文，拉取后只能接受新墓碑。
  await b.sync.syncNow()
  const cleared = await cloudMeta(recoveryCode)
  expect(cleared.find(row => row.key === 'secret:aiKeys')?.value).toEqual({ v: 1, cleared: true })
  expect(getSyncApiKeysOption(await b.repo.snapshot())).toBe(false)
  expect(getActiveAIProfile(await b.repo.getMeta<AIConfig>('aiConfig'))?.apiKey).toBe(aiConfig.apiKey)
})

it('退出并清本机删除整本、草稿、保险箱、通知队列、PIN、归属和浏览器偏好，云端仍保留', async () => {
  const a = device()
  const localPreferences = new Map(['rishi-look', 'rishi-feedback', 'rishi-shibao'].map(key => [key, '{}']))
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => localPreferences.get(key) ?? null,
    setItem: (key: string, value: string) => localPreferences.set(key, value),
    removeItem: (key: string) => localPreferences.delete(key)
  })
  await a.put('keep-in-cloud')
  const { recoveryCode } = await a.client.register(user, password, setup)
  const epoch = await a.repo.localEpoch()
  await a.repo.saveDraft('fixture-draft', { value: 'draft' }, epoch)
  await a.repo.setMeta('pinAuth', { salt: 'pin-fixture' })
  await a.repo.setMeta('autoBookPending', [{ id: 'queue-fixture' }])
  await a.repo.setMeta('aiConfig', { baseUrl: 'https://example.test', model: 'text', apiKey: 'logout-fixture', enabled: true })
  await a.repo.setSyncApiKeysOption(true)
  await a.sync.syncNow()
  expect(await a.repo.getMeta('secret:aiKeys')).toBeDefined()
  const state = await a.client.logout({ clearLocal: true })
  expect(state.phase).toBe('disabled')
  expect(await a.ids()).toEqual([])
  expect(await a.db.drafts.count()).toBe(0)
  expect(await a.repo.localEpoch()).not.toBe(epoch)
  expect(a.stack.peek()).toBeUndefined()
  expect(localPreferences.size).toBe(0)
  for (const key of ['aiConfig', 'lastLedgerId', 'cloudSync', 'secret:aiKeys', 'pref:syncOptions', 'autoBookPending']) {
    expect(await a.repo.getMeta(key)).toBeUndefined()
  }
  expect(await a.repo.getMeta('pinAuth')).toBeUndefined()
  expect((await cloudMeta(recoveryCode)).some(row => row.key === 'secret:aiKeys')).toBe(true)
  const b = device()
  await b.client.login(user, password)
  expect(await b.ids()).toContain('keep-in-cloud')
})

it('新账本注册，另一台只用用户名密码接入，两端各记一笔后收敛', async () => {
  const a = device()
  const b = device()
  const result = await a.client.register(' ＴＥＳＴ_账 ', password, setup)
  expect(result.username).toBe(user)
  expect(await a.client.currentUsername()).toBe(user)
  expect(await b.client.login(user, password.replace('12', '１２'))).toMatchObject({ status: 'connected', username: user })
  expect(b.sync.getState().syncCode).toBe(result.recoveryCode)
  await a.put('a')
  await b.put('b')
  await a.sync.syncNow()
  await b.sync.syncNow()
  await a.sync.syncNow()
  expect(await a.ids()).toEqual(['a', 'b'])
  expect(await b.ids()).toEqual(['a', 'b'])
  await b.client.logout()
  expect(await b.client.currentUsername()).toBeNull()
  expect(await b.ids()).toEqual(['a', 'b'])
  await b.put('offline')
  expect((await b.client.login(user, password)).status).toBe('connected')
  await a.sync.syncNow()
  expect(await a.ids()).toContain('offline')
})

it('原账本免口令，照片和数据原样保留，按协议独立解密；传输、D1 和错误无明文', async () => {
  const a = device()
  await a.put('old')
  const blob = new Blob(['local photo'])
  await a.repo.putAsset({ id: 'pic', sha256: 'hash', mimeType: 'image/webp', blob, thumbBlob: blob, width: 1, height: 1,
    sizeBytes: blob.size, createdAt: 1, updatedAt: 1, deletedAt: null })
  const code = (await a.sync.enableNew(setup)).syncCode!
  const before = await a.repo.snapshot()
  expect(await a.client.currentUsername()).toBeNull()
  expect((await a.client.register(user, password)).recoveryCode).toBe(code)
  expect(await a.repo.snapshot()).toEqual(before)
  const row = server.raw.prepare('SELECT * FROM accounts').get()!
  const salt = createHash('sha256').update('rishi-ledger-account-v1:' + user).digest()
  const master = pbkdf2Sync(password, salt, 600000, 32, 'sha256')
  const derive = (name: string) => Buffer.from(hkdfSync('sha256', master, '', 'rishi-ledger-account-' + name + '-v1', 32))
  expect(row.auth_hash).toBe(createHash('sha256').update(derive('auth')).digest('hex'))
  const packet = Buffer.from(String(row.wrapped_code), 'base64url')
  const decrypt = createDecipheriv('aes-256-gcm', derive('wrap'), packet.subarray(4, 16))
  decrypt.setAAD(Buffer.from('RSA1' + user))
  decrypt.setAuthTag(packet.subarray(-16))
  expect(Buffer.concat([decrypt.update(packet.subarray(16, -16)), decrypt.final()]).toString('base64url')).toBe(code)
  const error = await a.client.login(user, password.trim()).catch(e => e)
  expect(error).toBeInstanceOf(AccountError)
  expect(error.code).toBe('invalid_credentials')
  const exposed = messages.join(' ') + JSON.stringify(row) + JSON.stringify(server.raw.prepare('SELECT * FROM ledgers').all()) + String(error)
  for (const secret of [password, code, derive('wrap').toString('base64url')]) expect(exposed.includes(secret)).toBe(false)
})

it('格式和开启口令错误有类型，重名后保留已开同步状态，重试不新建账本', async () => {
  const a = device()
  const b = device()
  await expect(a.client.register('😀x', password, setup)).rejects.toMatchObject({ code: 'invalid_username' })
  await expect(a.client.register(user, '𠮷'.repeat(9), setup)).rejects.toMatchObject({ code: 'weak_password' })
  await expect(a.client.register(user, password)).rejects.toMatchObject({ code: 'missing_setup_code' })
  await expect(a.client.register(user, password, 'wrong')).rejects.toMatchObject({ code: 'invalid_setup_code' })
  expect(a.sync.getState().enabled).toBe(false)
  await a.client.register(user, password, setup)
  await expect(b.client.register(user, password, setup)).rejects.toMatchObject({ code: 'username_taken' })
  const code = b.sync.getState().syncCode
  expect(code).toBeTruthy()
  expect((await b.client.register('另一个', password)).recoveryCode).toBe(code)
})

it('带空格的恢复码可以重设并接入，错误恢复码被拒，旧密码失效，密封包被改不能接入', async () => {
  const a = device()
  const b = device()
  const { recoveryCode } = await a.client.register(user, password, setup)
  const next = 'another-pass-123'
  for (const bad of ['bad', generateSyncCode()]) {
    await expect(b.client.resetPassword(user, bad, next)).rejects.toMatchObject({ code: 'invalid_recovery_code' })
  }
  const spaced = ' ' + recoveryCode.slice(0, 6) + '\n ' + recoveryCode.slice(6)
  const reset = await b.client.resetPassword(user, spaced, next)
  expect(reset.status).toBe('connected')
  expect(b.sync.getState().syncCode).toBe(recoveryCode)
  await expect(a.client.login(user, password)).rejects.toMatchObject({ code: 'invalid_credentials' })
  const broken = device(async (input, init) => {
    const res = await send(input, init)
    if (!String(input).endsWith('/login')) return res
    const { wrappedCode } = await res.json()
    const bytes = Buffer.from(wrappedCode, 'base64url')
    bytes[17] ^= 1
    return Response.json({ wrappedCode: bytes.toString('base64url') })
  })
  await expect(broken.client.login(user, next)).rejects.toMatchObject({ code: 'corrupt_envelope' })
  expect(broken.sync.getState().enabled).toBe(false)
})

async function registered() {
  const a = device()
  await a.put('remote')
  await a.client.register(user, password, setup)
  return a
}

it('未改的演示直接接入，改过的需要选择，可取消或明确合并', async () => {
  const a = await registered()
  const demo = device()
  await demo.repo.seedDemo()
  await demo.repo.ensureBasics()
  expect((await demo.client.login(user, password)).status).toBe('connected')
  expect(await demo.ids()).toEqual(['remote'])
  const b = device()
  await b.repo.seedDemo()
  await b.put('local')
  const before = await b.repo.snapshot()
  const choice = await b.client.login(user, password)
  assert(choice.status === 'choice_required')
  expect(choice).toMatchObject({ status: 'choice_required', canMerge: true })
  expect(await b.repo.snapshot()).toEqual(before)
  expect(b.sync.getState().enabled).toBe(false)
  expect((await choice.proceed('merge')).status).toBe('connected')
  expect(await b.ids()).toEqual(['local', 'remote'])
  await a.sync.syncNow()
  expect(await a.ids()).toEqual(['local', 'remote'])
})

it('已有另一账本时先退出，退出后只能替换，旧账不受影响', async () => {
  const a = await registered()
  const b = device()
  await b.put('mine')
  await b.client.register('another', password, setup)
  const old = b.sync.getState().syncCode!
  await expect(b.client.login(user, password)).rejects.toMatchObject({ code: 'another_ledger' })
  expect(b.sync.getState().syncCode).toBe(old)
  await b.client.logout()
  const choice = await b.client.login(user, password)
  assert(choice.status === 'choice_required')
  expect(choice).toMatchObject({ status: 'choice_required', canMerge: false })
  await expect(choice.proceed('merge')).rejects.toMatchObject({ code: 'merge_forbidden' })
  expect(await b.ids()).toEqual(['mine'])
  expect((await choice.proceed('replace')).status).toBe('connected')
  expect(await b.ids()).toEqual(['remote'])
  await a.sync.syncNow()
  expect(await a.ids()).toEqual(['remote'])
  const c = device()
  await c.client.login('another', password)
  expect(await c.ids()).toEqual(['mine'])
})

it('替换前断网、密文损坏和事务中途失败均保留全部本地数据，成功后清草稿、旧照片和撤销', async () => {
  await registered()
  let fault = ''
  const b = device(async (input, init) => {
    if (String(input).endsWith('/ledger')) {
      if (fault === 'network') throw new TypeError('offline')
      if (fault === 'cipher') return new Response(new Uint8Array(80), { headers: { ETag: '"1"' } })
    }
    return send(input, init)
  })
  await b.put('local')
  await b.repo.setMeta('pinAuth', { enabled: true })
  await b.repo.setMeta('monthlyBudgetCents', 5678)
  await b.db.drafts.put({ key: 'local', value: 'draft' })
  const blob = new Blob(['photo'])
  await b.repo.putAsset({ id: 'pic', sha256: 'hash', mimeType: 'image/webp', blob, thumbBlob: blob, width: 1, height: 1,
    sizeBytes: blob.size, createdAt: 1, updatedAt: 1, deletedAt: null })
  const before = await b.repo.snapshot()
  const undo = b.stack.peek()
  const choice = await b.client.login(user, password)
  assert(choice.status === 'choice_required')
  for (const [failure, code] of [['network', 'offline'], ['cipher', 'decrypt_failed'], ['storage', 'storage_error']]) {
    fault = failure
    if (failure === 'storage') {
      vi.spyOn(b.db.transactions, 'bulkPut').mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'))
    }
    await expect(choice.proceed('replace')).rejects.toMatchObject({ code })
    expect(await b.repo.snapshot()).toEqual(before)
    expect(await b.db.drafts.count()).toBe(1)
    expect(b.stack.peek()).toBe(undo)
    expect(b.sync.getState().enabled).toBe(false)
  }
  fault = ''
  expect((await choice.proceed('replace')).status).toBe('connected')
  expect(await b.ids()).toEqual(['remote'])
  expect(await b.db.assets.count()).toBe(0)
  expect(await b.db.drafts.count()).toBe(0)
  expect(b.stack.peek()).toBeUndefined()
  expect(await b.repo.getMeta('pinAuth')).toEqual({ enabled: true })
  expect(await b.repo.getMeta('monthlyBudgetCents')).toBeUndefined()
})

it('选择后另一标签页开启同步，迟到的替换不能覆盖它', async () => {
  await registered()
  const b = device()
  await b.put('mine')
  const choice = await b.client.login(user, password)
  assert(choice.status === 'choice_required')
  const tab = new CloudSyncClient({ repository: b.repo, fetch: send })
  try {
    const own = await tab.enableNew(setup)
    await expect(choice.proceed('replace')).rejects.toMatchObject({ code: 'another_ledger' })
    expect(await b.ids()).toEqual(['mine'])
    expect(await b.repo.getMeta('cloudSync')).toMatchObject({ syncCode: own.syncCode })
  } finally {
    tab.dispose()
  }
})

it('仅有预算也是个人数据，旧设备启动补记归属，退出保留，清本机删除', async () => {
  const a = await registered()
  const b = device()
  await b.repo.setMeta('monthlyBudgetCents', 100)
  expect((await b.client.login(user, password)).status).toBe('choice_required')
  const { accessToken } = await deriveSyncCredentials(a.sync.getState().syncCode!)
  const id = createHash('sha256').update(accessToken).digest('hex')
  expect(await a.repo.getMeta('lastLedgerId')).toBe(id)
  await a.repo.deleteMeta('lastLedgerId')
  await a.sync.init()
  expect(await a.repo.getMeta('lastLedgerId')).toBe(id)
  await a.client.logout()
  expect(await a.repo.getMeta('lastLedgerId')).toBe(id)
  await a.sync.clearLocalAndDisconnect()
  expect(await a.repo.getMeta('lastLedgerId')).toBeUndefined()
  expect((await a.client.login(user, password)).status).toBe('connected')
})

it('本机归属永远不进 JSON、ZIP、同步或两种二维码', async () => {
  const a = await registered()
  const snapshot = await a.repo.snapshot()
  const id = await a.repo.getMeta<string>('lastLedgerId')
  expect(id).toMatch(/^[0-9a-f]{64}$/)
  const zip = await exportLedgerZip(snapshot)
  for (const out of [
    JSON.parse(serializeLedger(snapshot)), await importLedgerZip(await zip.arrayBuffer()), prepareCloudSnapshot(snapshot),
    decodeQrChunks(encodeQrChunks(snapshot)), await decodeQrChunksWithPassword(await encodeQrChunksWithPassword(snapshot, 'qr'), 'qr')
  ]) {
    expect(JSON.stringify(out)).not.toContain('lastLedgerId')
    expect(JSON.stringify(out)).not.toContain(id)
    expect(JSON.stringify(out)).not.toContain('cloudSync')
    expect(out.transactions[0].id).toBe('remote')
  }
})

it('清本机后接入另一账号，旧清空操作不能撤销进新账本', async () => {
  await registered()
  const b = device()
  await b.put('old-book')
  await b.sync.enableNew(setup)
  await b.sync.clearLocalAndDisconnect()
  expect(b.stack.peek()).toBeDefined()
  expect((await b.client.login(user, password)).status).toBe('connected')
  expect(await b.stack.pop()).toBeUndefined()
  expect(await b.ids()).toEqual(['remote'])
})

it('正在同步别的账本时，重设应先拒绝，原密码仍能登录', async () => {
  const a = await registered()
  const b = device()
  await b.sync.enableNew(setup)
  await expect(b.client.resetPassword(user, a.sync.getState().syncCode!, 'new-login-secret')).rejects.toMatchObject({ code: 'another_ledger' })
  expect((await device().client.login(user, password)).status).toBe('connected')
})

it('另一标签页断开后，旧页不能使用残留的同步码绑定账号', async () => {
  const a = device()
  const code = (await a.sync.enableNew(setup)).syncCode!
  await a.repo.updateCloudConnection(code)
  await expect(a.client.register(user, password)).rejects.toMatchObject({ code: 'connection_changed' })
  expect(server.raw.prepare('SELECT * FROM accounts').all()).toHaveLength(0)
})

const now = Date.UTC(2026, 11, 25)
it.each([
  ['45', 80, 45], [new Date(now + 12_000).toUTCString(), 80, 12],
  [new Date(now - 1000).toUTCString(), 80, 80], [undefined, 80, 80], ['bad', 34, 34],
  [undefined, undefined, 900], [undefined, -1, 900], [undefined, 0.5, 900],
  ...['0', '-1', '1.5', '1e2', 'abc', '9007199254740992'].map(value => [value, undefined, 900] as const)
] as const)('锁定等待时间按响应头 %s、正文 %s、默认值依次取用', async (header, retryAfter, expected) => {
  vi.spyOn(Date, 'now').mockReturnValue(now)
  const a = device(async () => Response.json({ error: 'locked', retryAfter }, {
    status: 429, headers: header ? { 'Retry-After': header } : {}
  }))
  await expect(a.client.login(user, password)).rejects.toMatchObject({ code: 'locked', retryAfter: expected })
})

function observe(sync: CloudSyncClient) {
  const states: string[] = []
  sync.subscribe(({ phase, enabled }) => {
    const change = phase + (enabled ? ':connected' : ':disconnected')
    if (states.at(-1) !== change) states.push(change)
  })
  return states
}

it('并发接入均失败后保持 disabled，再次失败后仍能通知 syncing → idle', async () => {
  const a = await registered()
  const code = a.sync.getState().syncCode!
  const pending: Array<() => void> = []
  const fetchFn = vi.fn(send)
  const failLater = () => new Promise<Response>((_, reject) => {
    pending.push(() => reject(new TypeError('offline')))
  })
  fetchFn.mockImplementationOnce(failLater).mockImplementationOnce(failLater).mockRejectedValueOnce(new TypeError('offline'))
  const { sync } = device(fetchFn)
  const attempt = () => expect(sync.connectAccount(code)).rejects.toMatchObject({ code: 'offline' })
  const first = attempt()
  await vi.waitFor(() => expect(pending).toHaveLength(1))
  const second = attempt()
  await vi.waitFor(() => expect(pending).toHaveLength(2))
  pending[0]()
  await first
  pending[1]()
  await second
  expect(sync.getState().phase).toBe('disabled')
  await attempt()
  expect(sync.getState().phase).toBe('disabled')
  const states = observe(sync)
  await sync.connectAccount(code)
  expect(states).toEqual(['syncing:disconnected', 'idle:connected'])
})

it('账号接入无差异也通知 syncing → idle', async () => {
  await registered()
  const b = device()
  const states = observe(b.sync)
  expect((await b.client.login(user, password)).status).toBe('connected')
  expect(states).toEqual(['syncing:disconnected', 'idle:connected'])
})

it('账号接入待选择时恢复原状态，确认后重新通知同步完成', async () => {
  await registered()
  const b = device()
  await b.put('personal')
  const before = b.sync.getState()
  const states = observe(b.sync)
  const result = await b.client.login(user, password)
  assert(result.status === 'choice_required')
  expect(states).toEqual(['syncing:disconnected', 'disabled:disconnected'])
  expect(b.sync.getState()).toEqual(before)
  await result.proceed('replace')
  expect(states.slice(2)).toEqual(['syncing:disconnected', 'idle:connected'])
})

it('账号接入断网、解密或写入失败都通知恢复原状态', async () => {
  const a = await registered()
  const code = a.sync.getState().syncCode!
  for (const fault of ['offline', 'decrypt_failed', 'storage_error']) {
    const b = device(async (input, init) => {
      if (fault === 'offline') throw new TypeError('offline')
      if (fault === 'decrypt_failed') return new Response('broken')
      return send(input, init)
    })
    if (fault === 'storage_error') vi.spyOn(b.db.transactions, 'bulkPut').mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'))
    const before = b.sync.getState()
    const states = observe(b.sync)
    await expect(b.sync.connectAccount(code)).rejects.toMatchObject({ code: fault })
    expect(states).toEqual(['syncing:disconnected', 'disabled:disconnected'])
    expect(b.sync.getState()).toEqual(before)
  }
})

it.each([
  [200, 'null'], [200, '{}'], [200, '{"wrappedCode":0}'],
  [401, '{"error":"unauthorized"}'], [403, '{"error":"forbidden"}'], [409, 'not JSON'],
  [429, '{"error":"rate_limited"}', '30']
] as const)('登录异常响应 %i %s %s 统一返回 server_error', async (status, body, retry?: string) => {
  const a = device(async () => new Response(body, { status, headers: retry ? { 'Retry-After': retry } : {} }))
  await expect(a.client.login(user, password)).rejects.toMatchObject({ code: 'server_error', detail: expect.stringContaining('HTTP ' + status) })
})

it.each([
  [200, '<html>error</html>'], [404, ''], [404, '{"error":{"message":"接口不存在"}}'], [404, '{"error":"not_found"}']
] as const)('登录遇到静态网页或缺少接口 %i %s', async (status, body) => {
  const a = device(async () => new Response(body, { status }))
  await expect(a.client.login(user, password)).rejects.toMatchObject({ code: 'api_unavailable' })
})

const htmlStatuses = [200, 201, 404, 405, 403, 429, 500, 502, 503, 504]
const htmlPage = (status: number) => new Response('<html>private</html>', { status, headers: { 'Content-Type': 'text/html' } })
const htmlFailure = (status: number) => [200, 201, 404, 405].includes(status)
  ? { code: 'api_unavailable' } : { code: 'server_error', detail: 'HTTP ' + status }

it.each(htmlStatuses)('登录 HTML %i 仅静态回退和缺路由提示接口不可用', async status => {
  const reply = vi.fn(async () => htmlPage(status))
  await expect(device(reply).client.login(user, password)).rejects.toMatchObject(htmlFailure(status))
  expect(reply).toHaveBeenCalledTimes(1)
})

it.each(htmlStatuses)('注册建账本 HTML %i 保留异常状态且不开启同步', async status => {
  const a = device(async () => htmlPage(status))
  await expect(a.client.register(user, password, setup)).rejects.toMatchObject(htmlFailure(status))
  expect(a.sync.getState().enabled).toBe(false)
})

it.each([200, 404])('首次注册建账本遇到网页或开发服务 %i 不得启用同步', async status => {
  const a = device(async () => status === 404 ? Response.json({ error: { message: '接口不存在' } }, { status })
    : new Response('homepage', { headers: { 'Content-Type': 'text/html' } }))
  await expect(a.client.register(user, password, setup)).rejects.toMatchObject({ code: 'api_unavailable' })
  expect(a.sync.getState().enabled).toBe(false)
})

it('注册建账本 500 保留状态码，不向界面暴露响应正文', async () => {
  const a = device(async () => new Response('private', { status: 500 }))
  await expect(a.client.register(user, password, setup)).rejects.toMatchObject({ code: 'server_error', detail: 'HTTP 500' })
  expect(a.sync.getState().enabled).toBe(false)
})

it.each(htmlStatuses)('登录后拉账本 HTML %i 保留异常状态且不误报解密失败', async status => {
  await registered()
  const b = device(async (input, init) => String(input).endsWith('/ledger')
    ? htmlPage(status) : send(input, init))
  await expect(b.client.login(user, password)).rejects.toMatchObject(htmlFailure(status))
  expect(b.sync.getState().enabled).toBe(false)
})

it('取消网关错误响应流失败不影响幂等账号查询重试', async () => {
  const a = await registered()
  const first = htmlPage(502)
  const cancel = vi.spyOn(first.body!, 'cancel').mockRejectedValue(new TypeError('closed'))
  const reply = vi.fn<typeof fetch>().mockResolvedValueOnce(first).mockResolvedValueOnce(
    Response.json({ username: user })
  )
  expect(await new AccountClient(a.sync, reply).currentUsername()).toBe(user)
  expect(cancel).toHaveBeenCalledOnce()
  expect(reply).toHaveBeenCalledTimes(2)
})

it('仅幂等账号查询在网关暂时不可用时退避 800ms 重试一次', async () => {
  const a = device()
  const code = (await a.sync.enableNew(setup)).syncCode!
  const gateway = (status: number) => new Response('private', { status })
  const send = vi.fn<typeof fetch>().mockResolvedValueOnce(gateway(502)).mockResolvedValueOnce(Response.json({ username: user }))
  const client = new AccountClient(a.sync, send)
  const timer = vi.spyOn(globalThis, 'setTimeout')
  expect(await client.currentUsername()).toBe(user)
  expect(timer).toHaveBeenCalledWith(expect.any(Function), 800)
  expect(send).toHaveBeenCalledTimes(2)
  send.mockClear().mockResolvedValueOnce(gateway(503)).mockResolvedValueOnce(gateway(504))
  await expect(client.login(user, password)).rejects.toMatchObject({ code: 'server_error', detail: 'HTTP 503 non_json_response' })
  expect(send).toHaveBeenCalledTimes(1)
  send.mockClear().mockImplementation(async () => gateway(504))
  await expect(client.register(user, password)).rejects.toMatchObject({ code: 'server_error' })
  await expect(client.resetPassword(user, code, password)).rejects.toMatchObject({ code: 'server_error' })
  expect(send).toHaveBeenCalledTimes(2)
})

it.each([
  ['internal_error', 'HTTP 500 internal_error'], ['private_value', 'HTTP 500'], [password, 'HTTP 500']
])('诊断仅允许固定错误码（%#）', async (error, detail) => {
  const send = vi.fn(async () => Response.json({ error, message: password }, { status: 500 }))
  await expect(device(send).client.login(user, password)).rejects.toMatchObject({ code: 'server_error', detail })
  expect(send).toHaveBeenCalledTimes(1)
})

it('账号查询、注册和重设缺少用户名或返回非预期错误码时拒绝', async () => {
  const a = device()
  const code = (await a.sync.enableNew(setup)).syncCode!
  for (const reply of [() => Response.json({}), () => Response.json({ error: 'upstream' }, { status: 404 })]) {
    const client = new AccountClient(a.sync, async () => reply())
    await expect(client.currentUsername()).rejects.toMatchObject({ code: 'server_error' })
    await expect(client.register(user, password)).rejects.toMatchObject({ code: 'server_error' })
    await expect(client.resetPassword(user, code, password)).rejects.toMatchObject({ code: 'server_error' })
  }
  const bad = new AccountClient(a.sync, async () => Response.json({ error: 'denied' }, { status: 403 }))
  await expect(bad.resetPassword(user, code, password)).rejects.toMatchObject({ code: 'server_error' })
})

it('仅有草稿时，跨账本只能替换，首次接入则保留草稿', async () => {
  await registered()
  const draft = { key: 'local', value: 'unfinished' }
  const b = device()
  await b.sync.enableNew(setup)
  await b.client.logout()
  await b.db.drafts.put(draft)
  const choice = await b.client.login(user, password)
  assert(choice.status === 'choice_required')
  expect(choice.canMerge).toBe(false)
  expect(await b.db.drafts.get(draft.key)).toEqual(draft)
  await expect(choice.proceed('merge')).rejects.toMatchObject({ code: 'merge_forbidden' })
  await choice.proceed('replace')
  expect(await b.db.drafts.count()).toBe(0)

  const c = device()
  await c.db.drafts.put(draft)
  expect((await c.client.login(user, password)).status).toBe('connected')
  expect(await c.db.drafts.get(draft.key)).toEqual(draft)
})

it('替换空账户和分类时同事务补默认项，补写失败回滚整本', async () => {
  const a = await registered()
  expect(await a.db.accounts.count()).toBe(0)
  expect(await a.db.categories.count()).toBe(0)
  const b = device()
  await b.put('mine')
  const choice = await b.client.login(user, password)
  assert(choice.status === 'choice_required')
  const before = await b.repo.snapshot()
  const failInsert = () => { throw new DOMException('full', 'QuotaExceededError') }
  b.db.accounts.hook('creating', failInsert)
  await expect(choice.proceed('replace')).rejects.toMatchObject({ code: 'storage_error' })
  b.db.accounts.hook('creating').unsubscribe(failInsert)
  expect(await b.repo.snapshot()).toEqual(before)
  await choice.proceed('replace')
  expect(await b.ids()).toEqual(['remote'])
  expect(await b.db.accounts.get('account-cash')).toBeDefined()
  expect(await b.db.categories.get('cat-food')).toBeDefined()
})

it('忘 PIN 重置后，另一标签迟到的账号登录、选择合并/替换、重设密码与注册均不得重新接入', async () => {
  const origin = await registered()
  const recoveryCode = origin.sync.getState().syncCode!

  // 1. 登录响应迟到（/login 返回期间另一标签忘 PIN 重置）
  let wipeOnLogin = false
  const a = device(async (input, init) => {
    const res = await send(input, init)
    if (wipeOnLogin && String(input).endsWith('/login')) {
      wipeOnLogin = false
      await tabA.resetLocalForForgottenPin()
    }
    return res
  })
  const tabA = new LedgerRepository(a.db, new UndoStack())
  wipeOnLogin = true
  await expect(a.client.login(user, password)).rejects.toMatchObject({ code: 'connection_changed' })
  expect(a.sync.getState().enabled).toBe(false)
  expect(await a.repo.getMeta('cloudSync')).toBeUndefined()
  expect(await a.ids()).toEqual([])

  // 2. 登录进入选择后，另一标签忘 PIN 重置，再点合并或替换均被拒绝
  const b = device()
  const tabB = new LedgerRepository(b.db, new UndoStack())
  await b.put('mine')
  const choice = await b.client.login(user, password)
  assert(choice.status === 'choice_required')
  await tabB.resetLocalForForgottenPin()
  await expect(choice.proceed('merge')).rejects.toMatchObject({ code: 'connection_changed' })
  await expect(choice.proceed('replace')).rejects.toMatchObject({ code: 'connection_changed' })
  expect(b.sync.getState().enabled).toBe(false)
  expect(await b.repo.getMeta('cloudSync')).toBeUndefined()
  expect(await b.ids()).toEqual([])

  // 3. 重设密码响应迟到（/ledger 拉取期间另一标签忘 PIN 重置）
  let wipeOnReset = false
  const c = device(async (input, init) => {
    const res = await send(input, init)
    if (wipeOnReset && String(input).endsWith('/ledger') && init?.method === 'GET') {
      wipeOnReset = false
      await tabC.resetLocalForForgottenPin()
    }
    return res
  })
  const tabC = new LedgerRepository(c.db, new UndoStack())
  wipeOnReset = true
  await expect(c.client.resetPassword(user, recoveryCode, 'new-pass-12345')).rejects.toMatchObject({ code: 'connection_changed' })
  expect(c.sync.getState().enabled).toBe(false)
  expect(await c.repo.getMeta('cloudSync')).toBeUndefined()
  expect(await c.ids()).toEqual([])

  // 4. 注册建账本 PUT 响应迟到，另一标签忘 PIN 重置后不注册账号也不接入
  let wipeOnRegister = false
  const d = device(async (input, init) => {
    const res = await send(input, init)
    if (wipeOnRegister && String(input).endsWith('/ledger') && init?.method === 'PUT') {
      wipeOnRegister = false
      await tabD.resetLocalForForgottenPin()
    }
    return res
  })
  const tabD = new LedgerRepository(d.db, new UndoStack())
  wipeOnRegister = true
  await expect(d.client.register('late_user', 'new-pass-12345', setup)).rejects.toMatchObject({ code: 'connection_changed' })
  expect(d.sync.getState().enabled).toBe(false)
  expect(await d.repo.getMeta('cloudSync')).toBeUndefined()
  expect(server.raw.prepare('SELECT username FROM accounts WHERE username = ?').get('late_user')).toBeUndefined()
})

it('待选择期间导出备份等正常元信息更新不影响确认替换，替换后另一标签旧撤销失效', async () => {
  await registered()
  const b = device()
  const stackOther = new UndoStack()
  const tabOther = new LedgerRepository(b.db, stackOther)
  await tabOther.putTransaction({
    id: 'old-other', date: '2026-12-21', type: 'expense', accountId: 'cash', categoryId: 'food', amountCents: 123,
    time: '12:00', note: 'old-other', tags: [], worthy: false, source: 'manual', updatedAt: Date.now(), deletedAt: null
  })
  await tabOther.softDeleteTransaction('old-other')
  const staleUndo = stackOther.peek()!
  await b.put('mine')
  const choice = await b.client.login(user, password)
  assert(choice.status === 'choice_required')
  // 模拟选择弹窗内先点「导出 ZIP」写入 lastBackupAt
  await b.repo.setMeta('lastBackupAt', Date.now())
  expect((await choice.proceed('replace')).status).toBe('connected')
  expect(await b.ids()).toEqual(['remote'])
  expect(await stackOther.undo(staleUndo)).toBe(false)
  expect(await b.ids()).toEqual(['remote'])
})

it('请求超时中止挂起的登录并返回 timeout，不卡死后续操作', async () => {
  const b = device()
  const hangingFetch: typeof fetch = (_input, init) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
  })
  const fastTimeoutClient = new AccountClient(b.sync, hangingFetch, 40)
  await expect(fastTimeoutClient.login(user, password)).rejects.toMatchObject({ code: 'timeout' })
})

it('响应体忽略 AbortSignal 时仍按独立超时返回 timeout', async () => {
  const body = new ReadableStream<Uint8Array>({
    pull() {
      return new Promise(() => {})
    }
  })
  const b = device()
  const fastTimeoutClient = new AccountClient(b.sync, async () => new Response(body, {
    status: 200,
    headers: { 'Content-Type': 'application/json' }
  }), 40)
  await expect(fastTimeoutClient.login(user, password)).rejects.toMatchObject({ code: 'timeout' })
})

it('非安全上下文缺失 crypto.subtle 时返回 insecure_context 而非误报 offline', async () => {
  const b = device()
  const original = crypto.subtle
  Object.defineProperty(crypto, 'subtle', { value: undefined, configurable: true })
  try {
    await expect(b.client.login(user, password)).rejects.toMatchObject({ code: 'insecure_context' })
  } finally {
    Object.defineProperty(crypto, 'subtle', { value: original, configurable: true })
  }
})

it('合并入库后首次增量上传失败仍视为已登录且标记 pendingUpload，避免退出时复活旧选择卡', async () => {
  await registered()
  let failPut = false
  const b = device(async (input, init) => {
    if (failPut && String(input).endsWith('/ledger') && init?.method === 'PUT') {
      throw new TypeError('network down')
    }
    return send(input, init)
  })
  await b.put('mine')
  const choice = await b.client.login(user, password)
  assert(choice.status === 'choice_required')
  failPut = true
  const done = await choice.proceed('merge')
  expect(done).toEqual({ status: 'connected', username: 'test_账', pendingUpload: true })
  expect(b.sync.getState().enabled).toBe(true)
  expect(await b.ids()).toEqual(['mine', 'remote'])
})

it('重设密码成功后第二步登录失败时标记 passwordChanged，提示用户新密码已生效', async () => {
  const recoveryCode = (await registered()).sync.getState().syncCode!
  let failLogin = false
  const b = device(async (input, init) => {
    if (failLogin && String(input).endsWith('/account/login')) {
      throw new TypeError('network down')
    }
    return send(input, init)
  })
  failLogin = true
  await expect(b.client.resetPassword(user, recoveryCode, 'new-pass-987654')).rejects.toMatchObject({
    code: 'offline',
    passwordChanged: true
  })
})

it('另一标签页登录后 refreshConnectionFromStorage 自动同步连接状态，解除 another_ledger 界面死锁', async () => {
  await registered()
  const a = device()
  const siblingSync = new CloudSyncClient({ repository: new LedgerRepository(a.db, new UndoStack()), fetch: send, debounceMs: 60000 })
  try {
    await a.client.login(user, password)
    expect(siblingSync.getState().enabled).toBe(false)
    const refreshed = await siblingSync.refreshConnectionFromStorage()
    expect(refreshed.enabled).toBe(true)
    expect(refreshed.syncCode).toBe(a.sync.getState().syncCode)
  } finally {
    siblingSync.dispose()
  }
})
