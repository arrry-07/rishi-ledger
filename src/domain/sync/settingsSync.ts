import { clearLocalSettingsMirror, mirrorLocalSetting, readStored, replaceLocalSettingsMirror, writeStored } from '../../lib/localSettingsStore'
import { repository } from '../../db/repository'
import { applySyncedLook, getLookPrefs, type Look } from '../../lib/look'
import { getFeedbackPrefs, type FeedbackPrefs } from '../../lib/feedback'
import { getShibaoPrefs, type ShibaoPrefs } from '../../lib/shibaoState'
import { normalizeAIConfig, setActiveAIProfile, stripAIProfileSecrets, type AIConfig } from '../nlp/aiAdapter'
import type { AppMetaRecord, LedgerSnapshot } from '../types'
import { decryptApiKeysVault, encryptApiKeysVault, type ApiKeysVaultPayload } from './cloudCrypto'
import {
  AI_PROFILES_KEY, API_KEYS_VAULT_KEY, BROWSER_PREFS, SYNC_OPTIONS_KEY, normalizeSettingsMeta,
  type ApiKeysVault, type BrowserPrefKey, type SyncedAIProfiles, type SyncOptions
} from './ledgerInput'

export type { SyncOptions } from './ledgerInput'
export const PREFS_SYNCED_EVENT = 'rishi-prefs-synced'

const readBrowserPref = {
  'pref:look': getLookPrefs,
  'pref:feedback': getFeedbackPrefs,
  'pref:shibao': getShibaoPrefs
}
const browserPrefKeys = Object.keys(BROWSER_PREFS) as BrowserPrefKey[]
const pendingBrowserPrefs = new Map<BrowserPrefKey, Look | FeedbackPrefs | ShibaoPrefs>()

function meta<T>(snapshot: Pick<LedgerSnapshot, 'meta'>, key: string) {
  return snapshot.meta.find(row => row.key === key) as (AppMetaRecord & { value: T }) | undefined
}

function writeMeta(snapshot: LedgerSnapshot, row: AppMetaRecord): void {
  snapshot.meta = [...snapshot.meta.filter(item => item.key !== row.key), row]
}

export function getSyncApiKeysOption(snapshot: Pick<LedgerSnapshot, 'meta'>): boolean {
  return meta<SyncOptions>(snapshot, SYNC_OPTIONS_KEY)?.value.syncApiKeys === true
}

export async function setSyncApiKeysOption(enabled: boolean, options: { clearRemote?: boolean } = {}): Promise<void> {
  await repository.setSyncApiKeysOption(enabled, options)
}

export function persistBrowserPreference(key: BrowserPrefKey, value: Look | FeedbackPrefs | ShibaoPrefs): void {
  // 云端回写不能盖掉已显示、尚未提交的本机点击。
  void mirrorLocalSetting(key, value, Date.now(), undefined, { pending: true })
  if (typeof indexedDB === 'undefined') return
  pendingBrowserPrefs.set(key, value)
  void repository.localEpoch().then(async epoch => {
    if (pendingBrowserPrefs.get(key) === value) {
      await repository.setMeta(key, value, { expectedEpoch: epoch, recordUndo: false })
    }
  }).catch(() => console.error('[rishi] 保存同步偏好失败', key)).finally(() => {
    if (pendingBrowserPrefs.get(key) === value) pendingBrowserPrefs.delete(key)
  })
}

export function applySyncedPrefsToLocal(
  snapshot: Pick<LedgerSnapshot, 'meta'>, options: { resetMissing?: boolean; epoch?: string; hydrating?: boolean } = {}
): Promise<void> {
  if (options.resetMissing) pendingBrowserPrefs.clear()
  let lookChanged = false
  let changed = false
  const rows = [...snapshot.meta]
  for (const key of browserPrefKeys) {
    const pending = pendingBrowserPrefs.get(key)
    if (pending) {
      rows.unshift({ key, value: pending, updatedAt: Date.now() })
      continue
    }
    const row = meta(snapshot, key)
    const storageKey = BROWSER_PREFS[key]
    if (!row && !options.resetMissing) continue
    if (row && readStored(storageKey) === JSON.stringify(row.value)) continue
    writeStored(storageKey, row?.value)
    changed = true
    if (key === 'pref:look') lookChanged = true
  }
  if (options.resetMissing) writeStored('folio-theme', undefined)
  const saved = options.epoch ? replaceLocalSettingsMirror(rows, options.epoch)
    : options.resetMissing ? clearLocalSettingsMirror() : Promise.resolve()
  if (lookChanged) applySyncedLook()
  if (!options.hydrating || changed) globalThis.window?.dispatchEvent?.(new CustomEvent(PREFS_SYNCED_EVENT))
  return saved
}

export function subscribeSyncedPrefs(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener(PREFS_SYNCED_EVENT, listener)
  return () => window.removeEventListener(PREFS_SYNCED_EVENT, listener)
}

export function aiProfilesPref(config: AIConfig): SyncedAIProfiles {
  const normalized = normalizeAIConfig(config)
  return {
    activeProfileId: normalized.activeProfileId,
    profiles: normalized.profiles.map(stripAIProfileSecrets)
  }
}

function keysFromConfig(config: AIConfig, descriptions?: SyncedAIProfiles): ApiKeysVaultPayload {
  const normalized = normalizeAIConfig(config)
  const local = new Map(normalized.profiles.map(profile => [profile.id, profile]))
  const profiles = descriptions?.profiles ?? normalized.profiles
  const keys = Object.fromEntries(profiles.map(profile => {
    const saved = local.get(profile.id)
    return [profile.id, saved?.providerKind === profile.providerKind && saved.baseUrl === profile.baseUrl ? saved.apiKey : '']
  }))
  const zhipu = local.get('zhipu')
  const zhipuMatches = zhipu?.providerKind === 'zhipu'
    && profiles.some(profile => profile.id === 'zhipu' && profile.providerKind === 'zhipu' && profile.baseUrl === zhipu.baseUrl)
  return {
    keys,
    zhipuApiKey: zhipuMatches ? keys.zhipu : undefined
  }
}

export function readLegacyPreference(key: BrowserPrefKey): AppMetaRecord | undefined {
  const raw = readStored(BROWSER_PREFS[key])
  if (!raw && !(key === 'pref:look' && readStored('folio-theme') !== null)) return
  try {
    if (raw) {
      const parsed = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return
    }
    return normalizeSettingsMeta({ key, value: readBrowserPref[key](), updatedAt: 0 })
  } catch { return undefined }
}

/** 采集旧版只存在浏览器里的设置。旧值以零时间戳加入，已有云端偏好优先。 */
export function seedLocalSettings(snapshot: LedgerSnapshot): void {
  for (const key of browserPrefKeys) {
    if (meta(snapshot, key)) continue
    const legacy = readLegacyPreference(key)
    if (legacy) writeMeta(snapshot, legacy)
  }
  const ai = meta<AIConfig>(snapshot, 'aiConfig')
  if (ai && !meta(snapshot, AI_PROFILES_KEY)) {
    writeMeta(snapshot, { key: AI_PROFILES_KEY, value: aiProfilesPref(ai.value), updatedAt: ai.updatedAt })
  }
}

/** 加密后保留原密文和版本。只有本机配置或开关的新写入能推进保险箱。 */
export async function sealLocalApiKeys(snapshot: LedgerSnapshot, key: CryptoKey): Promise<void> {
  const option = meta<SyncOptions>(snapshot, SYNC_OPTIONS_KEY)
  const ai = meta<AIConfig>(snapshot, 'aiConfig')
  if (!option?.value.syncApiKeys || !ai) return
  const pref = meta<SyncedAIProfiles>(snapshot, AI_PROFILES_KEY)
  const previous = meta<ApiKeysVault>(snapshot, API_KEYS_VAULT_KEY)
  const updatedAt = Math.max(ai.updatedAt, option.updatedAt, pref?.updatedAt ?? 0)
  if (previous && (previous.updatedAt >= updatedAt || previous.value.cleared && previous.updatedAt >= option.updatedAt)) return
  const cipher = await encryptApiKeysVault(keysFromConfig(ai.value, pref?.value), key)
  writeMeta(snapshot, { key: API_KEYS_VAULT_KEY, value: { v: 1, cipher } satisfies ApiKeysVault, updatedAt })
}

/** 将当前胜出的设置投影到本机 AI 配置。未同步的 Key 只保留给相同连接。 */
export async function restoreSyncedAI(
  snapshot: LedgerSnapshot, key: CryptoKey, remote: Pick<LedgerSnapshot, 'meta'>, before?: Pick<LedgerSnapshot, 'meta'>
): Promise<void> {
  let vault = meta<ApiKeysVault>(snapshot, API_KEYS_VAULT_KEY)
  const option = meta<SyncOptions>(snapshot, SYNC_OPTIONS_KEY)
  const enabled = option?.value.syncApiKeys === true
  // 只有比清除更新的显式开启，才允许旧设备的密文取代墓碑。
  for (const side of before ? [before, remote] : [remote]) {
    const clear = meta<ApiKeysVault>(side, API_KEYS_VAULT_KEY)
    if (clear?.value.cleared && (!enabled || clear.updatedAt >= option.updatedAt)
        && (!vault?.value.cleared || clear.updatedAt > vault.updatedAt)) {
      writeMeta(snapshot, clear)
      vault = clear
    }
  }
  if (!enabled && vault?.value.cipher) snapshot.meta = snapshot.meta.filter(row => row.key !== API_KEYS_VAULT_KEY)
  const cipher = enabled ? vault?.value.cipher : undefined
  const payload = cipher ? await decryptApiKeysVault(cipher, key) : undefined
  const pref = meta<SyncedAIProfiles>(snapshot, AI_PROFILES_KEY)
  if (!pref) return
  const old = meta<AIConfig>(snapshot, 'aiConfig')
  const previous = normalizeAIConfig(old?.value)
  if (old && !payload && JSON.stringify(aiProfilesPref(old.value)) === JSON.stringify(pref.value)) return
  const newerLocalKeys = old && vault && old.updatedAt > vault.updatedAt && before && getSyncApiKeysOption(before)
  const local = new Map(previous.profiles.map(profile => [profile.id, profile]))
  // 设置与保险箱分别做 LWW。Key 只能迁移到产生该密文时的连接。
  const remoteCipher = meta<ApiKeysVault>(remote, API_KEYS_VAULT_KEY)?.value.cipher
  const origin = cipher && remoteCipher === cipher
    ? meta<SyncedAIProfiles>(remote, AI_PROFILES_KEY)?.value.profiles ?? []
    : previous.profiles
  const originById = new Map(origin.map(profile => [profile.id, profile]))
  const profiles = pref.value.profiles.map(profile => {
    const saved = local.get(profile.id)
    const source = originById.get(profile.id)
    const sameConnection = saved?.providerKind === profile.providerKind && saved.baseUrl === profile.baseUrl
    const syncConnection = source?.providerKind === profile.providerKind && source.baseUrl === profile.baseUrl
    const synced = !payload || !syncConnection ? undefined
      : Object.hasOwn(payload.keys, profile.id) ? payload.keys[profile.id]
      : profile.id === 'zhipu' && profile.providerKind === 'zhipu' ? payload.zhipuApiKey : undefined
    const localKey = sameConnection ? saved.apiKey : ''
    return { ...profile, apiKey: sameConnection && newerLocalKeys ? localKey : synced ?? localKey }
  })
  const legacy = (kind: string) => profiles.find(profile => profile.id === kind && profile.providerKind === kind)
  const custom = legacy('openai_compatible')
  const zhipu = legacy('zhipu')
  const config = setActiveAIProfile({
    baseUrl: custom?.baseUrl ?? '', model: custom?.model ?? '', apiKey: custom?.apiKey ?? '', effort: custom?.effort,
    mode: 'rules', enabled: false,
    local: legacy('local_magpie'),
    offline: legacy('local_model'),
    zhipu: zhipu ? { model: zhipu.model, imageModel: zhipu.imageModel ?? '', apiKey: zhipu.apiKey } : undefined,
    profiles,
    activeProfileId: null
  }, pref.value.activeProfileId)
  let updatedAt = Math.max(pref.updatedAt, old?.updatedAt ?? 0, payload && vault ? vault.updatedAt : 0)
  if (payload && vault) {
    const resultingKeys = keysFromConfig(config)
    const ids = Object.keys(resultingKeys.keys)
    if (ids.length !== Object.keys(payload.keys).length || ids.some(id => resultingKeys.keys[id] !== payload.keys[id])
        || resultingKeys.zhipuApiKey !== payload.zhipuApiKey) {
      const reconciled = await encryptApiKeysVault(resultingKeys, key)
      updatedAt += 1
      writeMeta(snapshot, { key: API_KEYS_VAULT_KEY, value: { v: 1, cipher: reconciled } satisfies ApiKeysVault, updatedAt })
    }
  }
  if (old && JSON.stringify(old.value) === JSON.stringify(config)) return
  writeMeta(snapshot, { key: 'aiConfig', value: config, updatedAt })
}

export async function prepareLocalSettingsForCloud(snapshot: LedgerSnapshot, key: CryptoKey): Promise<LedgerSnapshot> {
  const local = { ...snapshot }
  seedLocalSettings(local)
  await sealLocalApiKeys(local, key)
  return local
}
