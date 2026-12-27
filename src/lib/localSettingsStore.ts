import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import type { LedgerRepository } from '../db/repository'
import type { AIConfig } from '../domain/nlp/aiAdapter'
import type { AppMetaRecord } from '../domain/types'
import { AI_PROFILES_KEY, BROWSER_PREFS, normalizeSettingsMeta, type BrowserPrefKey } from '../domain/sync/ledgerInput'
import { aiProfilesPref, applySyncedPrefsToLocal, readLegacyPreference } from '../domain/sync/settingsSync'
import { isNativeAndroid } from './nativeAndroid'

export const LOCAL_SETTINGS_STORAGE_KEY = 'rishi-local-settings-v1'
export const LOCAL_SETTINGS_NATIVE_PATH = 'rishi-local-settings.json'

const fields = {
  aiConfig: 'aiConfig', 'pref:look': 'look', 'pref:feedback': 'feedback',
  'pref:shibao': 'shibao', 'pref:autoBook': 'autoBook'
} as const
type Key = keyof typeof fields
export const localSettingKeys = Object.keys(fields) as Key[]
type Entry = Pick<AppMetaRecord, 'value' | 'updatedAt'> & { pending?: boolean }
export type LocalSettingsMirror = { v: 1; epoch?: string } & Partial<Record<typeof fields[Key], Entry>>

export function readStored(key: string): string | null {
  try { return globalThis.localStorage?.getItem(key) ?? null } catch { return null }
}

export function writeStored(key: string, value: unknown): void {
  try {
    if (value === undefined) globalThis.localStorage?.removeItem(key)
    else globalThis.localStorage?.setItem(key, JSON.stringify(value))
  } catch { /* 禁用存储或超出配额时仍可写入数据库和原生文件。 */ }
}

function parseMirror(raw: string | null): LocalSettingsMirror {
  const result: LocalSettingsMirror = { v: 1 }
  if (!raw) return result
  let data: LocalSettingsMirror
  try { data = JSON.parse(raw) } catch { return result }
  if (data?.v !== 1) return result
  if (typeof data.epoch === 'string') result.epoch = data.epoch
  for (const key of localSettingKeys) {
    const field = fields[key]
    const entry = data[field]
    if (!entry) continue
    const { updatedAt, value } = entry
    try {
      if (key === 'aiConfig') {
        if (!value || typeof value !== 'object' || Array.isArray(value)) continue
        const ai = value as AIConfig
        if (ai.profiles !== undefined) {
          if (!Array.isArray(ai.profiles) || !ai.profiles.every(profile => typeof profile.apiKey === 'string')) continue
        } else if (typeof ai.apiKey !== 'string' && typeof ai.enabled !== 'boolean' && !ai.zhipu) continue
        normalizeSettingsMeta({ key: AI_PROFILES_KEY, value: aiProfilesPref(ai), updatedAt })
        const pending = (entry as Entry).pending === true
        result[field] = { value, updatedAt, ...(pending ? { pending: true } : {}) }
      } else {
        const pending = Object.hasOwn(BROWSER_PREFS, key) && (entry as Entry).pending === true
        result[field] = {
          value: normalizeSettingsMeta({ key, value, updatedAt }).value,
          updatedAt,
          ...(pending ? { pending: true } : {})
        }
      }
    } catch { /* 单项损坏不影响其他项。 */ }
  }
  return result
}

let nativeQueue = Promise.resolve()
function enqueueNative(operation: () => Promise<void>): Promise<void> {
  if (!isNativeAndroid()) return Promise.resolve()
  const next = nativeQueue.then(operation)
  nativeQueue = next.catch(() => {})
  return next
}

const file = () => ({ directory: Directory.Data, path: LOCAL_SETTINGS_NATIVE_PATH })
async function readNative(): Promise<LocalSettingsMirror> {
  try {
    const { data } = await Filesystem.readFile({ ...file(), encoding: Encoding.UTF8 })
    if (typeof data === 'string') return parseMirror(data)
  } catch { /* 首次启动或文件不可读。 */ }
  return { v: 1 }
}

async function writeNative(mirror: LocalSettingsMirror): Promise<void> {
  await Filesystem.writeFile({ ...file(), encoding: Encoding.UTF8, data: JSON.stringify(mirror) })
}

function combine(browser: LocalSettingsMirror, native: LocalSettingsMirror): LocalSettingsMirror {
  if (browser.epoch && native.epoch && browser.epoch !== native.epoch) return browser
  const result = { ...browser, epoch: browser.epoch ?? native.epoch }
  for (const field of Object.values(fields)) {
    const other = native[field]
    if (other && other.updatedAt > (result[field]?.updatedAt ?? -1)) result[field] = other
  }
  return result
}

export async function readLocalSettingsMirror(): Promise<LocalSettingsMirror> {
  let native: LocalSettingsMirror = { v: 1 }
  await enqueueNative(async () => { native = await readNative() })
  return combine(parseMirror(readStored(LOCAL_SETTINGS_STORAGE_KEY)), native)
}

export function mirrorLocalSetting(
  key: string, value: unknown, updatedAt: number, epoch?: string, options?: { pending?: boolean }
): Promise<void> {
  if (!Object.hasOwn(fields, key)) return Promise.resolve()
  const field = fields[key as Key]
  const pending = options?.pending === true && (Object.hasOwn(BROWSER_PREFS, key) || key === 'aiConfig')
  const saved = parseMirror(readStored(LOCAL_SETTINGS_STORAGE_KEY))
  const mirror: LocalSettingsMirror = epoch && saved.epoch !== epoch ? { v: 1, epoch } : saved
  const stamp = pending ? Math.max(updatedAt, (saved[field]?.updatedAt ?? 0) + 1) : updatedAt
  const skipLocalOverwrite = (target: LocalSettingsMirror) =>
    !pending && target[field]?.pending === true && target[field]!.updatedAt > stamp
  const update = (target: LocalSettingsMirror) => {
    if (skipLocalOverwrite(target)) return
    if (value === undefined) delete target[field]
    else target[field] = { value, updatedAt: stamp, ...(pending ? { pending: true } : {}) }
  }
  const skipped = skipLocalOverwrite(mirror)
  update(mirror)
  if (Object.hasOwn(BROWSER_PREFS, key) && !skipped) writeStored(BROWSER_PREFS[key as BrowserPrefKey], value)
  writeStored(LOCAL_SETTINGS_STORAGE_KEY, mirror)
  return enqueueNative(async () => {
    // localStorage 可能被禁用。串行读改写，不能用单项快照冲掉文件中其他设置。
    const merged = combine(mirror, await readNative())
    update(merged)
    await writeNative(merged)
  }).catch(() => {})
}

/** 仅当本地镜像与当前代次一致时同步暂存待落盘的 aiConfig，防 WebKit 0ms 刷新丢失切项且绝不覆写别处新代次。 */
export function stagePendingAIConfig(value: AIConfig, expectedEpoch: string): void {
  const saved = parseMirror(readStored(LOCAL_SETTINGS_STORAGE_KEY))
  if (saved.epoch && saved.epoch !== expectedEpoch) return
  void mirrorLocalSetting('aiConfig', value, Date.now(), expectedEpoch, { pending: true })
}

/** 整本接入、启动补齐后按已提交的完整集合重建，不能沿用上个账号缺省的字段。 */
export function replaceLocalSettingsMirror(rows: AppMetaRecord[], epoch: string): Promise<void> {
  const mirror: LocalSettingsMirror = { v: 1, epoch }
  for (const key of localSettingKeys) {
    const row = rows.find(item => item.key === key)
    if (row) mirror[fields[key]] = { value: row.value, updatedAt: row.updatedAt }
  }
  if (!localSettingKeys.some(key => mirror[fields[key]])) return clearLocalSettingsMirror()
  writeStored(LOCAL_SETTINGS_STORAGE_KEY, mirror)
  return enqueueNative(() => writeNative(mirror)).catch(() => {})
}

export function clearLocalSettingsMirror(): Promise<void> {
  writeStored(LOCAL_SETTINGS_STORAGE_KEY, undefined)
  return enqueueNative(async () => {
    try { await Filesystem.deleteFile(file()) } catch (error) {
      if ((error as { code?: string })?.code === 'OS-PLUG-FILE-0008') return
      // 删除失败时至少覆盖掉旧凭据。覆盖也失败则向调用方报告。
      await writeNative({ v: 1 })
    }
  })
}

export async function requestPersistentStorage(): Promise<void> {
  try { await globalThis.navigator?.storage?.persist?.() } catch { /* 浏览器可拒绝持久化请求。 */ }
}

async function hydrate(repo: LedgerRepository): Promise<void> {
  void requestPersistentStorage()
  const epoch = await repo.localEpoch()
  const mirror = await readLocalSettingsMirror()
  const candidates: AppMetaRecord[] = []
  const pendingKeys = new Set<string>()
  for (const key of localSettingKeys) {
    const entry = mirror[fields[key]]
    if (entry) {
      candidates.push({ key, value: entry.value, updatedAt: entry.updatedAt })
      if ((Object.hasOwn(BROWSER_PREFS, key) || key === 'aiConfig') && entry.pending === true) pendingKeys.add(key)
    } else if (Object.hasOwn(BROWSER_PREFS, key)) {
      const legacy = readLegacyPreference(key as BrowserPrefKey)
      if (legacy) candidates.push(legacy)
    }
  }
  const meta = await repo.restoreMissingSettings(candidates, epoch, mirror.epoch, pendingKeys)
  if (meta && pendingKeys.has('aiConfig')) {
    const aiRow = meta.find((item) => item.key === 'aiConfig')
    if (aiRow) void mirrorLocalSetting('aiConfig', aiRow.value, aiRow.updatedAt, epoch)
  }
  if (meta && (meta.length || candidates.length)) await applySyncedPrefsToLocal({ meta }, { epoch, hydrating: true })
}

const loading = new WeakMap<LedgerRepository, Promise<void>>()
export function hydrateLocalSettings(repo: LedgerRepository): Promise<void> {
  const existing = loading.get(repo)
  if (existing) return existing
  const task = hydrate(repo).finally(() => loading.delete(repo))
  loading.set(repo, task)
  return task
}
