import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LedgerRepository, UndoStack } from '../src/db/repository'
import { FolioDB } from '../src/db/schema'
import { normalizeAIConfig, ZHIPU } from '../src/domain/nlp/aiAdapter'
import { deriveSyncCredentials, generateSyncCode, prepareCloudSnapshot } from '../src/domain/sync/cloudCrypto'
import { setFeedbackPrefs } from '../src/lib/feedback'
import { setShibaoPrefs } from '../src/lib/shibaoState'
import { persistBrowserPreference, PREFS_SYNCED_EVENT, prepareLocalSettingsForCloud } from '../src/domain/sync/settingsSync'
import {
  hydrateLocalSettings, LOCAL_SETTINGS_NATIVE_PATH, LOCAL_SETTINGS_STORAGE_KEY, mirrorLocalSetting, readLocalSettingsMirror
} from '../src/lib/localSettingsStore'

const native = vi.hoisted(() => ({
  enabled: false, data: '',
  readFile: vi.fn(async () => ({ data: native.data })),
  writeFile: vi.fn(async ({ data }: { data: string }) => { native.data = data }),
  deleteFile: vi.fn(async () => { native.data = '' })
}))
vi.mock('../src/lib/nativeAndroid', () => ({ isNativeAndroid: () => native.enabled }))
vi.mock('@capacitor/filesystem', () => ({ Directory: { Data: 'DATA' }, Encoding: { UTF8: 'utf8' }, Filesystem: native }))

const ai = normalizeAIConfig({
  mode: 'custom', enabled: true, baseUrl: 'https://example.test', model: 'text',
  apiKey: 'custom-fixture', zhipu: { ...ZHIPU, apiKey: 'glm-fixture' }
})
const look = { skin: 'night', accent: 2, rs: 0.9, fs: 1.1, gap: 0.8, slim: true }
const feedback = { soundEnabled: false, hapticsEnabled: true }
const shibao = { visible: false, quiet: true }
const autoBook = { enabled: true, mode: 'review', useAiEnrich: false, packages: ['test.pay'], ignoreKeywords: ['refund'], updatedAt: 4 }
const settings = { aiConfig: ai, 'pref:look': look, 'pref:feedback': feedback, 'pref:shibao': shibao, 'pref:autoBook': autoBook }

const storage = new Map<string, string>()
let db: FolioDB
let repo: LedgerRepository
let stack: UndoStack
beforeEach(() => {
  db = new FolioDB(crypto.randomUUID())
  stack = new UndoStack()
  repo = new LedgerRepository(db, stack)
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: storage.set.bind(storage), removeItem: storage.delete.bind(storage)
  })
})
afterEach(async () => {
  await db.delete()
  storage.clear()
  native.data = ''
  native.enabled = false
  vi.unstubAllGlobals()
})

async function saveAll() {
  for (const [key, value] of Object.entries(settings)) await repo.setMeta(key, value, { recordUndo: false })
}
async function checkAll() {
  for (const [key, value] of Object.entries(settings)) expect(await repo.getMeta(key)).toEqual(value)
  expect(JSON.stringify(await repo.getMeta('pref:aiProfiles'))).not.toContain('fixture')
  expect(JSON.parse(storage.get('rishi-look')!)).toEqual(look)
  expect(JSON.parse(storage.get('rishi-feedback')!)).toEqual(feedback)
  expect(JSON.parse(storage.get('rishi-shibao')!)).toEqual(shibao)
  expect((await readLocalSettingsMirror()).aiConfig?.value).toEqual(ai)
}

it('启动时从浏览器镜像补齐空库，多配置和两种 Key 完整保留，不触发同步或撤销', async () => {
  const persist = vi.fn().mockRejectedValue(new Error('denied'))
  vi.stubGlobal('navigator', { storage: { persist } })
  await saveAll()
  const rows = await db.meta.bulkGet(Object.keys(settings))
  await db.meta.clear()
  const epoch = await repo.localEpoch()
  const changed = vi.fn()
  repo.onChange(changed)
  await Promise.all([hydrateLocalSettings(repo), hydrateLocalSettings(repo)])
  expect(persist).toHaveBeenCalledTimes(1)
  await repo.ensureBasics()
  await checkAll()
  expect(await db.meta.bulkGet(Object.keys(settings))).toEqual(rows)
  expect(await repo.localEpoch()).toBe(epoch)
  expect(stack.peek()).toBeUndefined()
  expect(changed).not.toHaveBeenCalled()
  expect(native.readFile).not.toHaveBeenCalled()
  expect(native.writeFile).not.toHaveBeenCalled()
})

it('升级时从已有数据库重建全部镜像，补回外观后通知界面', async () => {
  await saveAll()
  storage.clear()
  native.enabled = true
  const window = new EventTarget()
  const listener = vi.fn()
  window.addEventListener(PREFS_SYNCED_EVENT, listener)
  vi.stubGlobal('window', window)
  await repo.ensureBasics()
  expect(listener).toHaveBeenCalledOnce()
  await checkAll()
  expect(JSON.parse(native.data)).toEqual(JSON.parse(storage.get(LOCAL_SETTINGS_STORAGE_KEY)!))
  expect(native.writeFile).toHaveBeenCalledWith(expect.objectContaining({
    directory: 'DATA', encoding: 'utf8', path: LOCAL_SETTINGS_NATIVE_PATH
  }))
})

it('安卓原生文件可独立恢复，清空后重开空库也不恢复旧账号', async () => {
  native.enabled = true
  await saveAll()
  await db.meta.clear()
  storage.clear()
  await repo.ensureBasics()
  await checkAll()
  const epoch = await repo.localEpoch()
  await repo.clearLedger({ mode: 'local' })
  expect(native.deleteFile).toHaveBeenCalledWith({ directory: 'DATA', path: LOCAL_SETTINGS_NATIVE_PATH })
  expect(native.data).toBe('')
  expect(storage.size).toBe(0)
  expect(await repo.setMeta('aiConfig', ai, epoch)).toBe(false)
  await db.meta.clear()
  await new LedgerRepository(db, new UndoStack()).ensureBasics()
  for (const key of Object.keys(settings)) expect(await repo.getMeta(key)).toBeUndefined()
  expect(storage.size).toBe(0)
})

it('原生和网页按字段取新值，已有数据库值优先，损坏的 JSON 安全忽略', async () => {
  native.enabled = true
  storage.set(LOCAL_SETTINGS_STORAGE_KEY, JSON.stringify({ v: 1,
    look: { value: look, updatedAt: 9 }, feedback: { value: feedback, updatedAt: 1 } }))
  native.data = JSON.stringify({ v: 1, look: { value: { ...look, skin: 'paper' }, updatedAt: 1 },
    feedback: { value: { ...feedback, soundEnabled: true }, updatedAt: 5 }, aiConfig: { updatedAt: 7, value: { profiles: [null] } } })
  const mirror = await readLocalSettingsMirror()
  expect(mirror.look?.value).toEqual(look)
  expect(mirror.feedback?.updatedAt).toBe(5)
  expect(mirror.aiConfig).toBeUndefined()
  await db.meta.put({ key: 'pref:feedback', value: feedback, updatedAt: 2 })
  await hydrateLocalSettings(repo)
  expect(await repo.getMeta('pref:feedback')).toEqual(feedback)
  storage.set(LOCAL_SETTINGS_STORAGE_KEY, '{')
  native.data = '{'
  storage.set('rishi-shibao', 'broken')
  await hydrateLocalSettings(repo)
  expect(await repo.getMeta('pref:shibao')).toBeUndefined()
  expect((await readLocalSettingsMirror()).look?.value).toEqual(look)
})

it('旧版独立键可迁移，首次设置撤销后重开不复活', async () => {
  storage.set('rishi-look', JSON.stringify(look))
  storage.set('rishi-feedback', JSON.stringify(feedback))
  storage.set('rishi-shibao', JSON.stringify(shibao))
  await repo.ensureBasics()
  expect(await repo.getMeta('pref:look')).toEqual(look)
  expect(await repo.getMeta('pref:feedback')).toEqual(feedback)
  expect(await repo.getMeta('pref:shibao')).toEqual(shibao)
  await repo.setMeta('aiConfig', ai)
  await repo.setMeta('aiConfig', { ...ai, profiles: [], activeProfileId: null, mode: 'rules', enabled: false })
  await stack.pop()
  expect((await readLocalSettingsMirror()).aiConfig?.value).toEqual(ai)
  await stack.pop()
  expect((await readLocalSettingsMirror()).aiConfig).toBeUndefined()
  await repo.ensureBasics()
  expect(await repo.getMeta('aiConfig')).toBeUndefined()
})

it('隐私模式下原生写入串行保留不同字段，清除排在最后一次写入之后', async () => {
  native.enabled = true
  vi.stubGlobal('localStorage', { getItem() { throw Error() }, setItem() { throw Error() } })
  await Promise.all([mirrorLocalSetting('aiConfig', ai, 4), mirrorLocalSetting('pref:look', look, 5)])
  const saved = await readLocalSettingsMirror()
  expect(saved.aiConfig?.value).toEqual(ai)
  expect(saved.look?.value).toEqual(look)
  await repo.ensureBasics()
  const stale = native.data
  void mirrorLocalSetting('pref:feedback', feedback, 6)
  await repo.resetLocalForForgottenPin()
  expect(native.data).toBe('')
  native.data = stale
  await repo.ensureBasics()
  expect(await repo.getMeta('aiConfig')).toBeUndefined()
})

it('加密云合并回写本机镜像，替换到空账号后删除原账号设置', async () => {
  native.enabled = true
  await saveAll()
  await repo.setSyncApiKeysOption(true)
  const { secretsVaultKey } = await deriveSyncCredentials(generateSyncCode())
  const remote = prepareCloudSnapshot(await prepareLocalSettingsForCloud(await repo.snapshot(), secretsVaultKey))
  expect(JSON.stringify(remote)).not.toContain('fixture')
  await repo.clearLocalForLogout(await repo.localEpoch(), null)
  expect(storage.size).toBe(0)
  expect(native.data).toBe('')
  await repo.mergeSnapshot(remote, { secretsVaultKey })
  await checkAll()
  await repo.commitCloudConnection({ key: 'cloudSync', value: {}, updatedAt: 20 }, { meta: [] },
    { ledgerId: 'other', login: 'replace', secretsVaultKey })
  await repo.ensureBasics()
  expect(await repo.getMeta('aiConfig')).toBeUndefined()
  expect(storage.size).toBe(0)
  expect(native.data).toBe('')
})

it('跨标签清除后拒绝恢复已读到的旧镜像，清除前的设置写入也会失效', async () => {
  await saveAll()
  const epoch = await repo.localEpoch()
  const original = repo.restoreMissingSettings.bind(repo)
  const other = new LedgerRepository(db, new UndoStack())
  vi.spyOn(repo, 'restoreMissingSettings').mockImplementationOnce(async (...args) => {
    await other.clearLedger()
    return original(...args)
  })
  await hydrateLocalSettings(repo)
  expect(await repo.setMeta('aiConfig', ai, epoch)).toBe(false)
  await repo.ensureBasics()
  expect(storage.size).toBe(0)
  expect(await repo.getMeta('aiConfig')).toBeUndefined()
})

it('数据库中连接已经更换时，不把旧镜像里的凭据交给新端点', async () => {
  await repo.setMeta('aiConfig', ai)
  await db.meta.delete('aiConfig')
  await db.meta.put({ key: 'pref:aiProfiles', value: { profiles: [], activeProfileId: null }, updatedAt: Date.now() })
  await hydrateLocalSettings(repo)
  expect(await repo.getMeta('aiConfig')).toBeUndefined()
  expect((await readLocalSettingsMirror()).aiConfig).toBeUndefined()
})

it('无 IndexedDB 时偏好操作仍在返回前更新独立键和镜像', () => {
  vi.stubGlobal('indexedDB', undefined)
  setFeedbackPrefs(feedback)
  setShibaoPrefs(shibao)
  persistBrowserPreference('pref:look', look)
  const mirror = JSON.parse(storage.get(LOCAL_SETTINGS_STORAGE_KEY)!)
  for (const [key, expected] of Object.entries({ look, feedback, shibao })) {
    expect(mirror[key].value).toEqual(expected)
    expect(JSON.parse(storage.get('rishi-' + key)!)).toEqual(expected)
  }
})

it('直接删除设置会同时移除对应镜像，其他字段仍可恢复', async () => {
  native.enabled = true
  await saveAll()
  await repo.deleteMeta('aiConfig')
  await repo.deleteMeta('pref:feedback')
  expect(storage.has('rishi-feedback')).toBe(false)
  await db.meta.clear()
  await repo.ensureBasics()
  expect(await repo.getMeta('aiConfig')).toBeUndefined()
  expect(await repo.getMeta('pref:feedback')).toBeUndefined()
  expect(await repo.getMeta('pref:look')).toEqual(look)
})

it('同代次 pending 偏好镜像在刷新恢复时补写入库并清除标记，跨代次 pending 镜像被拒绝', async () => {
  await repo.setMeta('pref:look', { ...look, skin: 'paper' }, { recordUndo: false })
  await repo.setMeta('pref:feedback', { soundEnabled: true, hapticsEnabled: true }, { recordUndo: false })
  const epoch = await repo.localEpoch()
  await mirrorLocalSetting('pref:look', { ...look, skin: 'swiss' }, 1, undefined, { pending: true })
  await mirrorLocalSetting('pref:feedback', { soundEnabled: false, hapticsEnabled: false }, 1, undefined, { pending: true })
  // 模拟更早发出的异步 setMeta 迟到回写，不应覆盖更新的 pending 本机点击
  await mirrorLocalSetting('pref:feedback', { soundEnabled: true, hapticsEnabled: true }, 1, epoch)
  expect((await readLocalSettingsMirror()).feedback).toMatchObject({
    value: { soundEnabled: false, hapticsEnabled: false },
    pending: true
  })

  await hydrateLocalSettings(repo)
  expect(await repo.getMeta('pref:look')).toEqual({ ...look, skin: 'swiss' })
  expect(await repo.getMeta('pref:feedback')).toEqual({ soundEnabled: false, hapticsEnabled: false })
  const afterHydrate = await readLocalSettingsMirror()
  expect(afterHydrate.look?.pending).toBeUndefined()
  expect(afterHydrate.feedback?.pending).toBeUndefined()

  // 清空/切换账本推进代次后，旧代次 pending 镜像不得覆盖新账本默认值
  const staleMirror = JSON.stringify({
    v: 1,
    epoch,
    look: { value: { ...look, skin: 'night' }, updatedAt: Date.now() + 1000, pending: true }
  })
  await repo.clearLedger({ mode: 'local' })
  await repo.setMeta('pref:look', { ...look, skin: 'paper' }, { recordUndo: false })
  storage.set(LOCAL_SETTINGS_STORAGE_KEY, staleMirror)
  await hydrateLocalSettings(repo)
  expect(await repo.getMeta('pref:look')).toEqual({ ...look, skin: 'paper' })
})
