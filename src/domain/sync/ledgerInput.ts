import { Inflate } from 'fflate'
import { ledgerCollections, type AppMetaRecord, type LedgerSnapshot } from '../types'
import type { AIProfile } from '../nlp/aiAdapter'

export const AI_PROFILES_KEY = 'pref:aiProfiles'
export const SYNC_OPTIONS_KEY = 'pref:syncOptions'
export const API_KEYS_VAULT_KEY = 'secret:aiKeys'
export const BROWSER_PREFS = {
  'pref:look': 'rishi-look', 'pref:feedback': 'rishi-feedback', 'pref:shibao': 'rishi-shibao'
} as const
export type BrowserPrefKey = keyof typeof BROWSER_PREFS
export interface SyncedAIProfiles { activeProfileId: string | null; profiles: Array<Omit<AIProfile, 'apiKey'>> }
export interface SyncOptions { syncApiKeys: boolean }
export type ApiKeysVault = { v: 1; cipher: string; cleared?: never } | { v: 1; cleared: true; cipher?: never }

const settingsMetaKeys = new Set<string>([...Object.keys(BROWSER_PREFS), AI_PROFILES_KEY, SYNC_OPTIONS_KEY, API_KEYS_VAULT_KEY, 'pref:autoBook'])
export function isSettingsMetaKey(key: string): boolean { return settingsMetaKeys.has(key) }
export function isLedgerMetaKey(key: string): boolean { return key === 'monthlyBudgetCents' || key.startsWith('day:') }

export class SettingsMetaError extends Error {
  constructor(key: string) { super(`同步设置格式有误（${key}）`) }
}

/** 重建已知字段，避免外部快照夹带本机字段或明文凭据。 */
export function normalizeSettingsMeta(row: AppMetaRecord): AppMetaRecord {
  const { key, updatedAt } = row
  const value = row.value as Record<string, unknown> | null
  function valid(condition: unknown): asserts condition {
    if (!condition) throw new SettingsMetaError(key)
  }
  valid(stamp(updatedAt) && value && typeof value === 'object' && !Array.isArray(value))
  switch (key) {
    case 'pref:look': {
      const { skin, accent, rs, fs, gap, slim } = value
      valid(typeof skin === 'string' && ['paper', 'swiss', 'night', 'auto'].includes(skin)
        && typeof accent === 'number' && Number.isInteger(accent) && Number.isFinite(rs) && Number.isFinite(fs)
        && Number.isFinite(gap) && typeof slim === 'boolean')
      return { key, updatedAt, value: { skin, accent, rs, fs, gap, slim } }
    }
    case 'pref:feedback': {
      const { soundEnabled, hapticsEnabled } = value
      valid(typeof soundEnabled === 'boolean' && typeof hapticsEnabled === 'boolean')
      return { key, updatedAt, value: { soundEnabled, hapticsEnabled } }
    }
    case 'pref:shibao': {
      const { visible, quiet } = value
      valid(typeof visible === 'boolean' && typeof quiet === 'boolean')
      return { key, updatedAt, value: { visible, quiet } }
    }
    case 'pref:autoBook': {
      const { enabled, mode, useAiEnrich, packages, ignoreKeywords, updatedAt: changedAt } = value
      valid(typeof enabled === 'boolean' && (mode === 'auto' || mode === 'review') && typeof useAiEnrich === 'boolean'
        && strings(packages) && strings(ignoreKeywords) && typeof changedAt === 'number' && stamp(changedAt))
      return { key, updatedAt, value: { enabled, mode, useAiEnrich, packages, ignoreKeywords, updatedAt: changedAt } }
    }
    case SYNC_OPTIONS_KEY:
      valid(typeof value.syncApiKeys === 'boolean')
      return { key, updatedAt, value: { syncApiKeys: value.syncApiKeys } }
    case API_KEYS_VAULT_KEY:
      valid(value.v === 1)
      if (value.cleared === true) return { key, updatedAt, value: { v: 1, cleared: true } satisfies ApiKeysVault }
      valid(value.cleared === undefined && typeof value.cipher === 'string' && /^[A-Za-z0-9_-]+$/.test(value.cipher))
      return { key, updatedAt, value: { v: 1, cipher: value.cipher } satisfies ApiKeysVault }
    case AI_PROFILES_KEY: {
      const { activeProfileId, profiles } = value
      valid((activeProfileId === null || typeof activeProfileId === 'string') && Array.isArray(profiles))
      const ids = new Set<string>()
      const clean = profiles.map(profile => {
        valid(profile && typeof profile === 'object')
        const { id, name, providerKind, baseUrl, model, imageModel, effort, updatedAt: changedAt } = profile
        valid(typeof id === 'string' && id && !ids.has(id) && typeof name === 'string'
          && ['zhipu', 'openai_compatible', 'local_magpie', 'local_model', 'rules'].includes(providerKind)
          && typeof baseUrl === 'string' && typeof model === 'string' && stamp(changedAt)
          && (imageModel === undefined || typeof imageModel === 'string') && (effort === undefined || typeof effort === 'string'))
        ids.add(id)
        return { id, name, providerKind, baseUrl, model, imageModel, effort, updatedAt: changedAt }
      })
      valid(activeProfileId === null || ids.has(activeProfileId))
      return { key, updatedAt, value: { activeProfileId, profiles: clean } satisfies SyncedAIProfiles }
    }
    default:
      throw new Error('未知同步设置')
  }
}

export const MAX_LEDGER_BYTES = 32 * 1024 * 1024
export const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024

export class LedgerSizeError extends Error {
  constructor() { super('账本超过解压上限（文字 32 MiB，含图片共 256 MiB）') }
}

/** 按块喂入压缩数据，达到上限时立即停止，避免整包展开后才检查。 */
export function inflateLedger(bytes: Uint8Array): string {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const text: string[] = []
  let size = 0
  const inflater = new Inflate((chunk, final) => {
    size += chunk.length
    if (size > MAX_LEDGER_BYTES) throw new LedgerSizeError()
    text.push(decoder.decode(chunk, { stream: !final }))
  })
  const step = 4096
  for (let start = 0; start < bytes.length; start += step) {
    inflater.push(bytes.subarray(start, start + step), start + step >= bytes.length)
  }
  return text.join('')
}

function check(valid: unknown): asserts valid {
  if (!valid) throw new Error('账本内容有误，请检查数据结构、时间戳和金额')
}

// 早期记录可能没有这些列表。保留原始日期和金额，缺失的存款明细不抵消起始余额。
export function withLegacyLists(book: LedgerSnapshot): LedgerSnapshot {
  return {
    ...book,
    transactions: book.transactions.map((row) => row.tags && row.assetIds ? row : {
      ...row, tags: row.tags ?? [], assetIds: row.assetIds ?? []
    }),
    journalEntries: book.journalEntries.map((row) => row.tags && row.assetIds && row.linkedTxIds ? row : {
      ...row, tags: row.tags ?? [], assetIds: row.assetIds ?? [], linkedTxIds: row.linkedTxIds ?? []
    }),
    savingsGoals: book.savingsGoals.map((row) => row.deposits && row.deadline != null ? row : {
      ...row, deposits: row.deposits ?? [], deadline: row.deadline ?? ''
    })
  }
}

const stamp = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= 8640000000000000
const strings = (list: unknown) => Array.isArray(list) && list.every((v) => typeof v === 'string')
const cents = Number.isSafeInteger

/** 只补齐旧版没有的表。必须在写文件和进入本地合并事务之前校验整份输入。 */
export function normalizeLedger(input: Partial<LedgerSnapshot>): LedgerSnapshot {
  check(input && typeof input === 'object' && !Array.isArray(input))
  const tables: LedgerSnapshot = {
    accounts: [], categories: [], transactions: [], journalEntries: [],
    recurringRules: [], savingsGoals: [], assets: [], meta: []
  }
  for (const key of ledgerCollections) {
    const rows = input[key]
    if (rows === undefined) continue
    check(Array.isArray(rows))
    const ids = new Set<string>()
    for (const row of rows) {
      check(row && typeof row.id === 'string' && row.id && !ids.has(row.id))
      check(stamp(row.updatedAt) && (row.deletedAt == null || stamp(row.deletedAt)))
      ids.add(row.id)
    }
    tables[key] = rows as never
  }
  const book = withLegacyLists(tables)
  for (const row of book.transactions) {
    check(typeof row.date === 'string' && typeof row.time === 'string' && typeof row.note === 'string')
    check(['expense', 'income', 'transfer'].includes(row.type) && cents(row.amountCents))
    check(typeof row.accountId === 'string' && typeof row.categoryId === 'string' && strings(row.tags))
    check(strings(row.assetIds))
  }
  for (const row of book.journalEntries) {
    check(typeof row.date === 'string' && typeof row.title === 'string' && typeof row.body === 'string')
    check(strings(row.tags) && strings(row.assetIds) && strings(row.linkedTxIds) && (row.mood == null || typeof row.mood === 'string'))
  }
  for (const row of book.accounts) check(typeof row.name === 'string' && cents(row.initialBalanceCents))
  for (const row of book.categories) check(typeof row.name === 'string' && (row.monthlyBudgetCents == null || cents(row.monthlyBudgetCents)))
  for (const row of book.recurringRules) {
    check(typeof row.title === 'string' && ['expense', 'income'].includes(row.type) && cents(row.amountCents))
    check(['daily', 'weekly', 'monthly'].includes(row.cadence) && (row.dayOfPeriod === null || Number.isFinite(row.dayOfPeriod)))
  }
  for (const goal of book.savingsGoals) {
    check(typeof goal.name === 'string' && typeof goal.deadline === 'string' && cents(goal.currentCents) && cents(goal.targetCents))
    check(Array.isArray(goal.deposits))
    const ids = new Set<string>()
    for (const item of goal.deposits) {
      check(item && typeof item.id === 'string' && item.id && !ids.has(item.id) && typeof item.date === 'string' && cents(item.amountCents))
      check((item.updatedAt == null || stamp(item.updatedAt)) && (item.deletedAt == null || stamp(item.deletedAt)))
      ids.add(item.id)
    }
  }
  book.assets = book.assets.filter((item) => item.blob instanceof Blob && item.thumbBlob instanceof Blob)
  check(input.meta === undefined || Array.isArray(input.meta))
  const settingsKeys = new Set<string>()
  for (const row of input.meta ?? []) {
    check(row && typeof row.key === 'string')
    if (row.key === 'monthlyBudgetCents') check(row.value === null || cents(row.value))
    else if (row.key.startsWith('day:')) {
      const day = row.value as { line: string; mood: number }
      check(day && typeof day.line === 'string' && Number.isInteger(day.mood))
    } else if (isSettingsMetaKey(row.key)) {
      if (settingsKeys.has(row.key)) throw new SettingsMetaError(row.key)
      settingsKeys.add(row.key)
      book.meta.push(normalizeSettingsMeta(row))
      continue
    } else continue
    check(stamp(row.updatedAt))
    book.meta.push(row)
  }
  return book
}
