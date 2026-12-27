import { AccountError, ChoiceRequired, type LoginChoice } from '../domain/sync/accountTypes'
import Dexie, { type Table } from 'dexie'
import { db, openDatabase } from './database'
import { availableName, LedgerRuleError, nextOrder, unusedByRules } from '../domain/ledgerRules'
import { initialBalanceFor } from '../domain/money'
import { hydrateLocalSettings, localSettingKeys, mirrorLocalSetting } from '../lib/localSettingsStore'
import { todayISO } from '../lib/date'
import { createDemoLedger, withoutUnchangedDemo } from './demoSeed'
import { SCHEMA_VERSION, type FolioDB } from './schema'
import { beforeDate, editedRule, recurringFields, type RuleEdit } from '../domain/recurring/scheduler'
import { AI_PROFILES_KEY, API_KEYS_VAULT_KEY, BROWSER_PREFS, isLedgerMetaKey, isSettingsMetaKey, normalizeLedger, normalizeSettingsMeta, SYNC_OPTIONS_KEY, withLegacyLists, type ApiKeysVault, type SyncOptions } from '../domain/sync/ledgerInput'
import { mergeGoalDeposits, mergeLedgers } from '../domain/sync/mergeEngine'
import { aiProfilesPref, applySyncedPrefsToLocal, getSyncApiKeysOption, prepareLocalSettingsForCloud, restoreSyncedAI, sealLocalApiKeys, seedLocalSettings } from '../domain/sync/settingsSync'
import { normalizeAIConfig, type AIConfig } from '../domain/nlp/aiAdapter'
import type { Account, AppMetaRecord, Category, JournalEntry, LedgerSnapshot, MediaAsset, RecurringRule, SavingsDeposit, SavingsGoal, SyncFields, Transaction } from '../domain/types'

export function recentlyDeleted(item: SyncFields, now = Date.now()): boolean {
  return Boolean(item.deletedAt && item.deletedAt >= now - 30 * 86400000)
}

export { LedgerRuleError }
interface AccountInput { name: string; kind: Account['kind']; actualBalanceCents?: number }
export interface DraftRead<T = unknown> { value: T | undefined; epoch: string }
export interface DraftCommit { key: string; expectedEpoch: string; remaining?: unknown }
export interface DeleteRecordOptions { expectedEpoch: string; draftKey?: string }
export type RecordEdit<T> =
  | { id: string; changes: Partial<T>; draftKey?: undefined; expectedEpoch?: string }
  | { id: string; changes: Partial<T>; draftKey: string; expectedEpoch: string }

export interface DayNote { mood: number; line: string }
export const DAY_PREFIX = 'day:'

export interface MergeSnapshotOptions {
  /** 云端拉取返回时，另一个标签页可能已经切换或断开了连接。 */
  expectedSyncCode?: string
  /** 跨标签本机归属代次校验；忘 PIN/清库/替换后拒绝迟到合并。 */
  expectedEpoch?: string
  /** 是否记入撤销栈；手动导入/恢复默认 true，自动后台同步传 false。 */
  recordUndo?: boolean
  secretsVaultKey?: CryptoKey
}

export interface ResetForForgottenPinOptions {
  expectedEpoch?: string
  /** 忘 PIN 清空后同步断开云同步内存态/定时器的钩子。 */
  disconnectSync?: () => void | Promise<void>
}

export interface SetMetaOptions {
  expectedEpoch?: string
  /** 是否记入撤销栈并触发变更通知；同步状态等本机元信息传 false。 */
  recordUndo?: boolean
}

export type ClearLedgerMode = 'local' | 'tombstone'

export interface ClearLedgerOptions {
  expectedEpoch?: string
  /** null 表示确认时仅本机使用，首次开启同步未必会换代。 */
  expectedSyncCode?: string | null
  /** 离线全清时，联网后补清远端早于此刻、尚未拉取的记录。 */
  pendingCloudClearAt?: number
  /** 'local'（默认）：清表并可断开同步，兼容离线恢复旧备份；'tombstone'：保留墓碑与新时间戳，防止旧远端复活。 */
  mode?: ClearLedgerMode
  /** 「只清这台」时用于断开同步状态/定时器的钩子。 */
  disconnectSync?: () => void | Promise<void>
}

export interface UndoAction {
  epoch?: string
  applied?: LedgerSnapshot
  scope?: 'ledger' | 'settings'
  label: string
  undo: () => Promise<void | boolean>
}

export class UndoStack {
  private actions: UndoAction[] = []

  push(action: UndoAction): void {
    // 整本替换后，原账本的操作不再适用。整本撤销只供当次提示条使用。
    if (action.scope === 'ledger') this.clear()
    this.actions = [...this.actions.slice(-9), action]
  }

  async pop(): Promise<UndoAction | undefined> {
    const action = this.actions.at(-1)
    return action && await this.undo(action) ? action : undefined
  }

  /** 撤销指定的那一步，即使后面又有别的改动。 */
  async undo(action: UndoAction): Promise<boolean> {
    if (!this.actions.includes(action)) return false
    if (action.scope === 'ledger') this.clear()
    else this.actions = this.actions.filter((item) => item !== action)
    return (await action.undo()) !== false
  }

  clear(): void { this.actions = [] }

  clearEpoch(staleEpoch: string): void {
    this.actions = this.actions.filter(item => item.epoch !== staleEpoch)
  }

  appliedLedger(): LedgerSnapshot | undefined {
    return this.actions[0]?.applied
  }

  peekRecord(): UndoAction | undefined {
    const action = this.peek()
    return action?.scope ? undefined : action
  }

  peek(): UndoAction | undefined { return this.actions.at(-1) }
}

export const undoStack = new UndoStack()

function nextStamp(...timestamps: Array<number | null | undefined>): number {
  const floor = timestamps.reduce<number>((max, value) => (typeof value === 'number' && value > max ? value : max), 0)
  return Math.max(Date.now(), floor + 1)
}

const PENDING_CLEAR = 'pendingCloudClearAt'
const CLEAR_UNDO = 'cloudClearUndo'
const LAST_LEDGER = 'lastLedgerId'
const LAST_CLEAR_EPOCH = 'lastClearEpoch'
const LOCAL_EPOCH = 'localEpoch'
const LOCAL_WIPE_EPOCH = 'localWipeEpoch'
const INITIAL_EPOCH = 'epoch:0'
const PRIVATE_META_KEYS = new Set(['aiConfig', 'pinAuth', 'cloudSync', LAST_LEDGER, LAST_CLEAR_EPOCH, LOCAL_EPOCH, LOCAL_WIPE_EPOCH, 'autoBookPending'])

function epochValue(value: unknown): string {
  return typeof value === 'string' && value ? value : INITIAL_EPOCH
}

export function snapshotEpoch(snapshot: LedgerSnapshot): string {
  return epochValue(snapshot.meta.find(row => row.key === LOCAL_EPOCH)?.value)
}

export function snapshotSyncCode(snapshot: LedgerSnapshot): string | null {
  const config = snapshot.meta.find(row => row.key === 'cloudSync')?.value as { syncCode: string } | undefined
  return config?.syncCode ?? null
}

const isSyncedMetaKey = isLedgerMetaKey

function syncsMetaChanges(key: string): boolean {
  return isSyncedMetaKey(key) || isSettingsMetaKey(key) || key === 'aiConfig'
}

function clearedMetaValue(key: string): unknown {
  return key === 'monthlyBudgetCents' ? null : { mood: 0, line: '' }
}

function depositUpdatedAt(deposit: SavingsDeposit): number {
  return deposit.updatedAt ?? deposit.deletedAt ?? 0
}

function liveDepositSum(deposits: SavingsDeposit[]): number {
  return deposits.reduce((sum, item) => (item.deletedAt ? sum : sum + item.amountCents), 0)
}

function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, i) => sameJson(item, b[i]))
  }
  const ka = Object.keys(a as Record<string, unknown>).filter((k) => (a as Record<string, unknown>)[k] !== undefined)
  const kb = Object.keys(b as Record<string, unknown>).filter((k) => (b as Record<string, unknown>)[k] !== undefined)
  return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && sameJson((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}

function undoRule(today: string) {
  return (previous: RecurringRule, written: RecurringRule, current: RecurringRule): RecurringRule | undefined => {
    const restored = beforeDate(previous, today)
    // 入账和跳过都会推进处理日期，旧规则首次处理还会补起始日。
    const advanced = current.lastTriggeredDate && current.lastTriggeredDate > (written.lastTriggeredDate ?? '')
    const expected = { ...written, updatedAt: current.updatedAt }
    if (advanced) {
      expected.lastTriggeredDate = current.lastTriggeredDate
      expected.startDate ??= current.startDate
    }
    if (!sameJson(expected, current)) return
    if (!advanced) return restored
    return { ...restored, startDate: previous.startDate === written.startDate ? current.startDate : previous.startDate, lastTriggeredDate: current.lastTriggeredDate }
  }
}

function buildDefaultBasics(updatedAt = 0): { accounts: Account[]; categories: Category[] } {
  const base = createDemoLedger()
  const accounts = base.accounts.map((item) => ({ ...item, initialBalanceCents: 0, updatedAt, deletedAt: null }))
  const extra: Category[] = ['娱乐', '其他'].map((name, index) => ({
    id: name === '娱乐' ? 'cat-fun' : 'cat-other',
    name,
    flow: 'expense',
    icon: '',
    colorToken: 'stone',
    monthlyBudgetCents: null,
    sortOrder: 11 + index,
    updatedAt,
    deletedAt: null
  }))
  const categories = [...base.categories.map((item) => ({ ...item, monthlyBudgetCents: null, updatedAt, deletedAt: null })), ...extra]
  return { accounts, categories }
}

function hasPersonalData(book: LedgerSnapshot): boolean {
  if (book.transactions.length || book.journalEntries.length || book.assets.length ||
      book.recurringRules.length || book.savingsGoals.length || book.meta.some(row => isSyncedMetaKey(row.key))) return true
  const defaults = buildDefaultBasics()
  return book.accounts.some(row => !defaults.accounts.some(item => sameJson(item, row))) ||
    book.categories.some(row => !defaults.categories.some(item => sameJson(item, row)))
}

interface ConnectionOptions {
  ledgerId?: string
  login?: 'check' | LoginChoice
  expectedEpoch?: string
  secretsVaultKey?: CryptoKey
  uploadedVault?: AppMetaRecord
}

// 任一标签页都可能先联网。把补清范围和被置空的元数据与墓碑一起提交，供原页撤销。
// 普通记录的内容仍在墓碑中，只记 ID。仅保留最近一次补清，不导出、不同步。
interface ClearUndo {
  cutoff: number
  ids: Partial<Record<Exclude<keyof LedgerSnapshot, 'meta'>, string[]>>
  meta: AppMetaRecord[]
}

function clearUnseenRows(local: LedgerSnapshot, remote: LedgerSnapshot, pending: AppMetaRecord): void {
  const cutoff = pending.value as number
  const undo: ClearUndo = { cutoff, ids: {}, meta: [] }
  for (const key of ['accounts', 'categories', 'transactions', 'journalEntries', 'recurringRules', 'savingsGoals'] as const) {
    const known = new Set(local[key].map((row) => row.id))
    for (const row of remote[key]) {
      if (!known.has(row.id) && !row.deletedAt && row.updatedAt <= cutoff) {
        local[key].push({ ...row, deletedAt: cutoff, updatedAt: cutoff + 1 } as never)
        const ids = undo.ids[key] ??= []
        ids.push(row.id)
      }
    }
  }
  const known = new Set(local.meta.map((row) => row.key))
  for (const row of remote.meta) {
    if (isLedgerMetaKey(row.key) && !known.has(row.key) && row.updatedAt <= cutoff) {
      local.meta.push({ ...row, value: clearedMetaValue(row.key), updatedAt: cutoff + 1 })
      undo.meta.push(row)
    }
  }
  local.meta = local.meta.filter((row) => row.key !== PENDING_CLEAR)
  if (undo.meta.length || Object.keys(undo.ids).length) {
    local.meta.push({ key: CLEAR_UNDO, value: undo, updatedAt: pending.updatedAt })
  }
}

function recurringId(ruleId: string, date: string): string {
  return `recurring-${ruleId}-${date}`
}

// 整本撤销只回退当次替换的内容。之后同步来的新增、修改不能变成墓碑或退回旧版。
function undoTarget(before: LedgerSnapshot, applied: LedgerSnapshot, current: LedgerSnapshot): LedgerSnapshot {
  const target = { ...before }
  const pending = applied.meta.find((row) => row.key === PENDING_CLEAR)
  const isClear = pending && !before.meta.some((row) => row.key === PENDING_CLEAR && sameJson(row, pending))
  const receipt = current.meta.find((row) => row.key === CLEAR_UNDO)
  const cleared = receipt?.value as ClearUndo | undefined
  const undoClear = isClear && pending.updatedAt === receipt?.updatedAt && pending.value === cleared?.cutoff ? cleared : undefined
  for (const key of ['accounts', 'categories', 'transactions', 'journalEntries', 'assets', 'recurringRules', 'savingsGoals'] as const) {
    const written = new Map<string, SyncFields>(applied[key].map((row) => [row.id, row]))
    const wanted = new Map<string, SyncFields>(before[key].map((row) => [row.id, row]))
    const clearedIds = new Set(undoClear?.ids[key])
    for (const row of current[key]) {
      if (undoClear && clearedIds.has(row.id) && row.deletedAt === undoClear.cutoff && row.updatedAt === undoClear.cutoff + 1) {
        wanted.set(row.id, { ...row, deletedAt: null })
      } else if (!sameJson(written.get(row.id), row)) wanted.set(row.id, row)
    }
    target[key] = [...wanted.values()] as never
  }
  const written = new Map(applied.meta.map((row) => [row.key, row]))
  const wanted = new Map(before.meta.map((row) => [row.key, row]))
  // 补清状态属于当前连接，不能从其他整本操作的旧快照中复活。
  wanted.delete(PENDING_CLEAR)
  wanted.delete(CLEAR_UNDO)
  for (const row of current.meta) {
    if (row.key === PENDING_CLEAR && isClear && sameJson(row, pending)) continue
    if (row.key === PENDING_CLEAR || row.key === CLEAR_UNDO || !sameJson(written.get(row.key), row)) wanted.set(row.key, row)
  }
  if (undoClear) {
    const latest = new Map(current.meta.map((row) => [row.key, row]))
    for (const original of undoClear.meta) {
      const row = latest.get(original.key)
      if (row?.updatedAt === undoClear.cutoff + 1 && sameJson(row.value, clearedMetaValue(row.key))) wanted.set(row.key, original)
    }
    wanted.delete(CLEAR_UNDO)
  }
  target.meta = [...wanted.values()]
  return target
}

function restoreCollectionAsNewChanges<T extends SyncFields>(current: T[], target: T[], baseStamp: number): T[] {
  const currentById = new Map(current.map((item) => [item.id, item]))
  const targetById = new Map(target.map((item) => [item.id, item]))
  const result: T[] = []
  for (const item of target) {
    const existing = currentById.get(item.id)
    if (!existing || !sameJson(existing, item)) {
      result.push({ ...item, updatedAt: nextStamp(baseStamp, existing?.updatedAt, item.updatedAt) })
    } else {
      result.push(item)
    }
  }
  for (const item of current) {
    if (!targetById.has(item.id)) {
      const stamp = nextStamp(baseStamp, item.updatedAt)
      result.push({ ...item, deletedAt: item.deletedAt ?? stamp, updatedAt: stamp })
    }
  }
  return result
}

function restoreGoalsAsNewChanges(current: SavingsGoal[], target: SavingsGoal[], baseStamp: number): SavingsGoal[] {
  const currentById = new Map(current.map((item) => [item.id, item]))
  const targetById = new Map(target.map((item) => [item.id, item]))
  const result: SavingsGoal[] = []
  for (const goal of target) {
    const existing = currentById.get(goal.id)
    if (!existing) {
      const stamp = nextStamp(baseStamp, goal.updatedAt)
      const deposits = goal.deposits.map((item) => ({ ...item, updatedAt: nextStamp(stamp, item.updatedAt) }))
      result.push({ ...goal, deposits, updatedAt: stamp })
      continue
    }
    if (sameJson(existing, goal)) {
      result.push(goal)
      continue
    }
    const existingDeposits = new Map(existing.deposits.map((item) => [item.id, item]))
    const targetDeposits = new Map(goal.deposits.map((item) => [item.id, item]))
    const deposits: SavingsDeposit[] = []
    for (const item of goal.deposits) {
      const prev = existingDeposits.get(item.id)
      if (!prev || !sameJson(prev, item)) {
        deposits.push({ ...item, updatedAt: nextStamp(baseStamp, prev?.updatedAt, item.updatedAt) })
      } else {
        deposits.push(item)
      }
    }
    for (const item of existing.deposits) {
      if (!targetDeposits.has(item.id)) {
        const stamp = nextStamp(baseStamp, item.updatedAt)
        deposits.push({ ...item, deletedAt: item.deletedAt ?? stamp, updatedAt: stamp })
      }
    }
    const stamp = nextStamp(baseStamp, existing.updatedAt, goal.updatedAt, ...deposits.map((item) => item.updatedAt))
    result.push({ ...goal, deposits, updatedAt: stamp })
  }
  for (const goal of current) {
    if (!targetById.has(goal.id)) {
      const stamp = nextStamp(baseStamp, goal.updatedAt, ...goal.deposits.map((item) => item.updatedAt))
      const deposits = goal.deposits.map((item) => ({ ...item, deletedAt: item.deletedAt ?? stamp, updatedAt: stamp }))
      result.push({ ...goal, deposits, deletedAt: goal.deletedAt ?? stamp, updatedAt: stamp })
    }
  }
  return result
}

function restoreMetaAsNewChanges(current: AppMetaRecord[], target: AppMetaRecord[], baseStamp: number): AppMetaRecord[] {
  const currentByKey = new Map(current.map((item) => [item.key, item]))
  const targetByKey = new Map(target.map((item) => [item.key, item]))
  const result: AppMetaRecord[] = []
  for (const item of target) {
    const existing = currentByKey.get(item.key)
    if (isSyncedMetaKey(item.key) && (!existing || existing.updatedAt !== item.updatedAt || !sameJson(existing.value, item.value))) {
      result.push({ ...item, updatedAt: nextStamp(baseStamp, existing?.updatedAt, item.updatedAt) })
    } else {
      result.push(item)
    }
  }
  for (const item of current) {
    if (!targetByKey.has(item.key) && isSyncedMetaKey(item.key)) {
      result.push({ key: item.key, value: clearedMetaValue(item.key), updatedAt: nextStamp(baseStamp, item.updatedAt) })
    }
  }
  return result
}

function restoreAssetsAsNewChanges(current: MediaAsset[], target: MediaAsset[], baseStamp: number): MediaAsset[] {
  const currentById = new Map(current.map((item) => [item.id, item]))
  const targetById = new Map(target.map((item) => [item.id, item]))
  const result: MediaAsset[] = []
  for (const item of target) {
    const existing = currentById.get(item.id)
    if (!existing || existing.updatedAt !== item.updatedAt || existing.deletedAt !== item.deletedAt || existing.sha256 !== item.sha256) {
      result.push({ ...item, updatedAt: nextStamp(baseStamp, existing?.updatedAt, item.updatedAt) })
    } else {
      result.push(item)
    }
  }
  for (const item of current) {
    if (!targetById.has(item.id)) {
      const stamp = nextStamp(baseStamp, item.updatedAt)
      result.push({ ...item, deletedAt: item.deletedAt ?? stamp, updatedAt: stamp })
    }
  }
  return result
}

export class LedgerRepository {
  private listeners = new Set<() => void>()
  private resetListeners = new Set<() => void>()

  constructor(private readonly database: FolioDB = db, private readonly stack: UndoStack = undoStack) {}

  /** 订阅会同步的本地账本变更；自动合并和本机私有元信息写入不会触发。 */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** 订阅本机重置（如忘 PIN 清空），供同步客户端立即清理内存态与定时器。 */
  onReset(listener: () => void): () => void {
    this.resetListeners.add(listener)
    return () => { this.resetListeners.delete(listener) }
  }

  private notifyChanged(): void {
    for (const listener of this.listeners) listener()
  }

  private notifyReset(): void {
    for (const listener of this.resetListeners) listener()
  }

  private async readEpochInTx(): Promise<string> {
    return epochValue((await this.database.meta.get(LOCAL_EPOCH))?.value)
  }

  private async assertEpochInTx(expectedEpoch: string): Promise<void> {
    if (await this.readEpochInTx() !== expectedEpoch) throw new LedgerRuleError('stale_epoch')
  }

  private async readWipeEpochInTx(): Promise<number> {
    const value = (await this.database.meta.get(LOCAL_WIPE_EPOCH))?.value
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0
  }

  private async advanceEpochInTx(stamp = nextStamp()): Promise<string> {
    const epoch = crypto.randomUUID()
    await this.database.meta.put({ key: LOCAL_EPOCH, value: epoch, updatedAt: stamp })
    return epoch
  }

  async localEpoch(): Promise<string> {
    await this.ready()
    return this.readEpochInTx()
  }

  async getLocalWipeEpoch(): Promise<number> {
    await this.ready()
    return this.readWipeEpochInTx()
  }

  /** 在单一只读事务内同时读取草稿与当前本机归属代次令牌，避免读值与令牌跨代次错位。 */
  async readDraft<T>(key: string): Promise<DraftRead<T>> {
    await this.ready()
    return this.database.transaction('r', [this.database.drafts, this.database.meta], async () => {
      const [row, epoch] = await Promise.all([this.database.drafts.get(key), this.readEpochInTx()])
      return { value: row?.value as T | undefined, epoch }
    })
  }

  /** 携带读取时的归属代次写回草稿；无令牌或代次不匹配在事务内直接拒绝。 */
  async saveDraft<T>(key: string, value: T, expectedEpoch: string): Promise<boolean> {
    if (!expectedEpoch) return false
    await this.ready()
    return this.database.transaction('rw', [this.database.drafts, this.database.meta], async () => {
      if (await this.readEpochInTx() !== expectedEpoch) return false
      await this.database.drafts.put({ key, value })
      return true
    })
  }

  /** 携带读取时的归属代次删除草稿；事务内校验代次，不领取新令牌，冲突返回 false。 */
  async clearDraft(key: string, expectedEpoch: string): Promise<boolean> {
    if (!expectedEpoch) return false
    await this.ready()
    return this.database.transaction('rw', [this.database.drafts, this.database.meta], async () => {
      if (await this.readEpochInTx() !== expectedEpoch) return false
      await this.database.drafts.delete(key)
      return true
    })
  }

  /** 撤销清空草稿：同事务保证草稿位为空且本机归属代次未变，冲突返回 false。 */
  async restoreDraftIfEmpty<T>(key: string, value: T, expectedEpoch: string): Promise<boolean> {
    if (!expectedEpoch) return false
    await this.ready()
    return this.database.transaction('rw', [this.database.drafts, this.database.meta], async () => {
      if (await this.readEpochInTx() !== expectedEpoch) return false
      if (await this.database.drafts.get(key) !== undefined) return false
      await this.database.drafts.put({ key, value })
      return true
    })
  }

  async ready(): Promise<void> { await openDatabase(this.database) }

  private async readAllTables(): Promise<LedgerSnapshot> {
    const [accounts, categories, transactions, journalEntries, assets, recurringRules, savingsGoals, meta] = await Promise.all([
      this.database.accounts.toArray(),
      this.database.categories.toArray(),
      this.database.transactions.toArray(),
      this.database.journalEntries.toArray(),
      this.database.assets.toArray(),
      this.database.recurringRules.toArray(),
      this.database.savingsGoals.toArray(),
      this.database.meta.toArray()
    ])
    return withLegacyLists({ accounts, categories, transactions, journalEntries, assets, recurringRules, savingsGoals, meta })
  }

  private async writeAllTables(snapshot: LedgerSnapshot): Promise<void> {
    // 合并与撤销只替换账本，保留本机未完成的输入。
    await Promise.all(this.database.tables.filter((table) => table.name !== 'drafts').map((table) => table.clear()))
    await Promise.all([
      this.database.accounts.bulkPut(snapshot.accounts),
      this.database.categories.bulkPut(snapshot.categories),
      this.database.transactions.bulkPut(snapshot.transactions),
      this.database.journalEntries.bulkPut(snapshot.journalEntries),
      this.database.assets.bulkPut(snapshot.assets),
      this.database.recurringRules.bulkPut(snapshot.recurringRules),
      this.database.savingsGoals.bulkPut(snapshot.savingsGoals),
      this.database.meta.bulkPut(snapshot.meta)
    ])
  }

  private async restoreSnapshotAsNewChanges(before: LedgerSnapshot, applied: LedgerSnapshot, expectedEpoch: string): Promise<boolean> {
    await this.ready()
    const changed = await this.database.transaction('rw', this.database.tables, async () => {
      if (await this.readEpochInTx() !== expectedEpoch) return false
      const current = await this.readAllTables()
      const target = undoTarget(before, applied, current)
      const baseStamp = nextStamp(
        ...current.accounts.map((i) => i.updatedAt),
        ...current.categories.map((i) => i.updatedAt),
        ...current.transactions.map((i) => i.updatedAt),
        ...current.journalEntries.map((i) => i.updatedAt),
        ...current.assets.map((i) => i.updatedAt),
        ...current.recurringRules.map((i) => i.updatedAt),
        ...current.savingsGoals.map((i) => i.updatedAt),
        ...current.savingsGoals.flatMap((g) => g.deposits.map((d) => d.updatedAt)),
        ...current.meta.map((i) => i.updatedAt)
      )
      const restored = {
        accounts: restoreCollectionAsNewChanges(current.accounts, target.accounts, baseStamp),
        categories: restoreCollectionAsNewChanges(current.categories, target.categories, baseStamp),
        transactions: restoreCollectionAsNewChanges(current.transactions, target.transactions, baseStamp),
        journalEntries: restoreCollectionAsNewChanges(current.journalEntries, target.journalEntries, baseStamp),
        assets: restoreAssetsAsNewChanges(current.assets, target.assets, baseStamp),
        recurringRules: restoreCollectionAsNewChanges(current.recurringRules, target.recurringRules, baseStamp),
        savingsGoals: restoreGoalsAsNewChanges(current.savingsGoals, target.savingsGoals, baseStamp),
        meta: [
          ...restoreMetaAsNewChanges(current.meta, target.meta, baseStamp).filter((item) => item.key !== 'cloudSync' && item.key !== LOCAL_EPOCH && item.key !== LOCAL_WIPE_EPOCH),
          ...current.meta.filter((item) => item.key === 'cloudSync' || item.key === LOCAL_EPOCH || item.key === LOCAL_WIPE_EPOCH)
        ]
      }
      await this.writeAllTables(restored)
      return restored
    })
    if (!changed) return false
    await applySyncedPrefsToLocal(changed, { epoch: expectedEpoch, resetMissing: true })
    this.notifyChanged()
    return true
  }

  private async ensureBasicsInTx(): Promise<void> {
    const defaults = buildDefaultBasics(0)
    const [accounts, categories] = await Promise.all([this.database.accounts.toArray(), this.database.categories.toArray()])
    if (!accounts.length) await this.database.accounts.bulkPut(defaults.accounts)
    const ids = new Set(categories.map((item) => item.id))
    const names = new Set(categories.map((item) => item.name.trim()))
    const wanted = categories.length ? defaults.categories.filter((item) => item.id === 'cat-fun' || item.id === 'cat-other') : defaults.categories
    const missing = wanted.filter((item) => !ids.has(item.id) && !names.has(item.name))
    if (missing.length) await this.database.categories.bulkPut(missing)
  }

  private async putSyncRecord<T extends SyncFields>(table: Table<T, string>, record: T, label: string): Promise<void> {
    await this.writeRecord(table, label, async () => record)
  }

  private async writeRecord<T extends SyncFields>(
    table: Table<T, string>, label: string, prepare: () => Promise<T>, related: Table[] = [],
    undoBase?: (previous: T, written: T, current: T) => T | undefined
  ): Promise<T> {
    await this.ready()
    const writeTables = [...new Set([table, ...related, this.database.meta])]
    const undoTables = [...new Set([table, this.database.meta])]
    const { previous, record, epoch } = await this.database.transaction('rw', writeTables, async () => {
      const epoch = await this.readEpochInTx()
      const record = { ...await prepare() }
      const previous = await table.get(record.id)
      if (previous) record.updatedAt = Math.max(record.updatedAt, previous.updatedAt + 1)
      await table.put(record)
      return { previous, record, epoch }
    })
    this.stack.push({
      epoch,
      label,
      undo: async () => {
        const changed = await this.database.transaction('rw', undoTables, async () => {
          if (await this.readEpochInTx() !== epoch) return false
          const current = await table.get(record.id)
          // 同步改过内容时不覆盖。连续撤销会重写时间戳，不能只比时间。
          let restored = previous
          if (undoBase && previous) {
            if (!current) return false
            restored = undoBase(previous, record, current)
            if (!restored) return false
          } else if (table.name === 'accounts' || table.name === 'categories' || table.name === 'recurringRules') {
            if (!current || !sameJson({ ...current, updatedAt: record.updatedAt }, record)) return false
          }
          const stamp = nextStamp(current?.updatedAt, record.updatedAt, previous?.updatedAt)
          if (restored) await table.put({ ...restored, updatedAt: stamp })
          else await table.put({ ...(current ?? record), deletedAt: stamp, updatedAt: stamp })
          return true
        })
        if (changed) this.notifyChanged()
        return changed
      }
    })
    this.notifyChanged()
    return record
  }

  private async softDeleteRecord<T extends SyncFields>(
    table: Table<T, string>,
    id: string,
    label: string,
    restore?: (previous: T) => T,
    options?: DeleteRecordOptions
  ): Promise<void> {
    if (options && !options.expectedEpoch) throw new LedgerRuleError('stale_epoch')
    await this.ready()
    const tables = [...new Set([table, this.database.meta, ...(options?.draftKey ? [this.database.drafts] : [])])]
    const result = await this.database.transaction('rw', tables, async () => {
      const epoch = await this.readEpochInTx()
      if (options && epoch !== options.expectedEpoch) throw new LedgerRuleError('stale_epoch')
      if (options?.draftKey) await this.database.drafts.delete(options.draftKey)
      const previous = await table.get(id)
      if (!previous) return undefined
      const deleteStamp = nextStamp(previous.updatedAt)
      await table.put({ ...previous, deletedAt: deleteStamp, updatedAt: deleteStamp })
      return { previous, deleteStamp, epoch }
    })
    if (!result) return
    const undoTables = [...new Set([table, this.database.meta])]
    this.stack.push({
      epoch: result.epoch,
      label,
      undo: async () => {
        const changed = await this.database.transaction('rw', undoTables, async () => {
          if (await this.readEpochInTx() !== result.epoch) return false
          const current = await table.get(id)
          const undoStamp = nextStamp(current?.updatedAt, result.deleteStamp, result.previous.updatedAt)
          await table.put({ ...(restore ? restore(result.previous) : result.previous), updatedAt: undoStamp })
          return true
        })
        if (changed) this.notifyChanged()
        return changed
      }
    })
    this.notifyChanged()
  }

  async snapshot(): Promise<LedgerSnapshot> {
    await this.ready()
    const book = await this.database.transaction('r', this.database.tables, async () => this.readAllTables())
    // 清空标记仅用于本机接入判断，不能随备份、二维码或目录导出本机代次。
    book.meta = book.meta.filter(row => row.key !== LAST_CLEAR_EPOCH)
    return book
  }

  private async readForClearInTx(options: ClearLedgerOptions): Promise<LedgerSnapshot> {
    if (options.expectedEpoch !== undefined) await this.assertEpochInTx(options.expectedEpoch)
    const before = await this.readAllTables()
    if (options.expectedSyncCode !== undefined && snapshotSyncCode(before) !== options.expectedSyncCode) {
      throw new LedgerRuleError('stale_epoch')
    }
    return before
  }

  async seedDemo(force = false, options: Pick<ClearLedgerOptions, 'expectedEpoch' | 'expectedSyncCode' | 'disconnectSync'> = {}): Promise<void> {
    await this.ready()
    const previous = await this.database.transaction('rw', this.database.tables, async () => {
      const before = force ? await this.readForClearInTx(options) : undefined
      if (!before) {
        // 旧版本可能只有记事、账户或存款，从未创建流水和演示标记。
        if (await this.database.meta.get('demoMode')) return
        for (const table of this.database.tables) {
          if (table.name !== 'meta' && await table.count()) return
        }
      }
      const demo = createDemoLedger()
      if (before) {
        const stamp = nextStamp()
        const epoch = crypto.randomUUID()
        const applied = { ...demo, assets: [], meta: [
          ...before.meta.filter((row) => row.key === 'pinAuth' || row.key === LOCAL_WIPE_EPOCH),
          { key: 'demoMode', value: 'loaded', updatedAt: demo.accounts[0].updatedAt },
          { key: 'schemaVersion', value: SCHEMA_VERSION, updatedAt: stamp },
          { key: LOCAL_EPOCH, value: epoch, updatedAt: stamp },
          { key: LAST_CLEAR_EPOCH, value: epoch, updatedAt: stamp }
        ] }
        await this.writeAllTables(applied)
        await this.ensureBasicsInTx()
        applied.categories = await this.database.categories.toArray()
        return { before, applied, epoch }
      }
      await Promise.all([
        this.database.accounts.bulkPut(demo.accounts),
        this.database.categories.bulkPut(demo.categories),
        this.database.transactions.bulkPut(demo.transactions),
        this.database.journalEntries.bulkPut(demo.journalEntries),
        this.database.recurringRules.bulkPut(demo.recurringRules),
        this.database.savingsGoals.bulkPut(demo.savingsGoals),
        this.database.meta.put({ key: 'demoMode', value: 'loaded', updatedAt: demo.accounts[0].updatedAt })
      ])
    })
    if (previous) {
      await applySyncedPrefsToLocal({ meta: [] }, { resetMissing: true })
      await options.disconnectSync?.()
      this.rememberUndo('演示账本已载入', previous.before, previous.applied, previous.epoch)
    }
  }

  /** 账户和分类是记账的前提：缺了就补默认项，已有的一律不动。 */
  async ensureBasics(): Promise<void> {
    await this.ready()
    await this.database.transaction('rw', [this.database.accounts, this.database.categories], async () => {
      await this.ensureBasicsInTx()
    })
    await hydrateLocalSettings(this)
  }

  /** 恢复时原子地检查代次和缺项，保留原时间戳，不创建撤销或触发上传。 */
  async restoreMissingSettings(candidates: AppMetaRecord[], epoch: string, sourceEpoch?: string, pendingKeys?: ReadonlySet<string>) {
    return this.database.transaction('rw', this.database.meta, async () => {
      if (await this.readEpochInTx() !== epoch) return
      const table = this.database.meta
      const rows = (await table.bulkGet(localSettingKeys)).filter((row): row is AppMetaRecord => !!row)
      // 空库没有代次，允许从原生文件恢复。换账本后只接受本代次的镜像。
      if (sourceEpoch && epoch !== INITIAL_EPOCH && sourceEpoch !== epoch) return rows
      for (const row of candidates) {
        if (!localSettingKeys.some(key => key === row.key)) continue
        const existingIdx = rows.findIndex(saved => saved.key === row.key)
        if (existingIdx !== -1) {
          if (pendingKeys?.has(row.key) && (Object.hasOwn(BROWSER_PREFS, row.key) || row.key === 'aiConfig')
            && (sourceEpoch === epoch || (!sourceEpoch && epoch === INITIAL_EPOCH))) {
            const existing = rows[existingIdx]
            const flushed: AppMetaRecord = { ...row, updatedAt: nextStamp(existing.updatedAt, row.updatedAt) }
            await table.put(flushed)
            if (row.key === 'aiConfig') {
              await table.put({ key: AI_PROFILES_KEY, value: aiProfilesPref(row.value as AIConfig), updatedAt: flushed.updatedAt })
            }
            rows[existingIdx] = flushed
          }
          continue
        }
        if (row.key === 'aiConfig') {
          const profiles = aiProfilesPref(row.value as AIConfig)
          if (!sourceEpoch && epoch !== INITIAL_EPOCH) continue
          const existing = await table.get(AI_PROFILES_KEY)
          if (existing && !sameJson(existing.value, profiles)) continue
          if (!existing) await table.put({ key: AI_PROFILES_KEY, value: profiles, updatedAt: row.updatedAt })
        }
        await table.put(row)
        rows.push(row)
      }
      return rows
    })
  }

  /** 把撤销点设在整份账本上，用于连续几步的整体替换。 */
  private rememberUndo(label: string, snapshot: LedgerSnapshot, applied: LedgerSnapshot, expectedEpoch: string): void {
    this.stack.push({ scope: 'ledger', epoch: expectedEpoch, applied, label, undo: () => this.restoreSnapshotAsNewChanges(snapshot, applied, expectedEpoch) })
  }

  /** 锁屏「忘了 PIN」：同事务清空本机全部数据/草稿/PIN/同步状态并推进归属代次，作废旧撤销与在途接入。 */
  async resetLocalForForgottenPin(options: ResetForForgottenPinOptions = {}): Promise<void> {
    await this.resetLocalData(options)
  }

  async clearLocalForLogout(expectedEpoch: string, expectedSyncCode: string | null): Promise<void> {
    await this.resetLocalData({ expectedEpoch }, expectedSyncCode)
  }

  private async resetLocalData({ expectedEpoch, disconnectSync }: ResetForForgottenPinOptions, expectedSyncCode?: string | null): Promise<void> {
    await this.ready()
    await this.database.transaction('rw', this.database.tables, async () => {
      if (expectedEpoch !== undefined) await this.assertEpochInTx(expectedEpoch)
      if (expectedSyncCode !== undefined) {
        const current = await this.database.meta.get('cloudSync')
        const code = (current?.value as { syncCode: string } | undefined)?.syncCode ?? null
        if (code !== expectedSyncCode) throw new AccountError('connection_changed')
      }
      const nextWipeEpoch = (await this.readWipeEpochInTx()) + 1
      await Promise.all(this.database.tables.map((table) => table.clear()))
      const stamp = nextStamp()
      if (expectedSyncCode === undefined) await this.database.meta.put({ key: 'pinAuth', value: null, updatedAt: stamp })
      await this.database.meta.put({ key: 'demoMode', value: 'cleared', updatedAt: stamp })
      await this.database.meta.put({ key: 'schemaVersion', value: SCHEMA_VERSION, updatedAt: stamp })
      await this.database.meta.put({ key: LOCAL_WIPE_EPOCH, value: nextWipeEpoch, updatedAt: stamp })
      await this.advanceEpochInTx(stamp)
      await this.ensureBasicsInTx()
    })
    this.stack.clear()
    try {
      await applySyncedPrefsToLocal({ meta: [] }, { resetMissing: true })
    } finally {
      await disconnectSync?.()
      this.notifyReset()
    }
  }

  async clearLedger(options: ClearLedgerOptions = {}): Promise<void> {
    await this.ready()
    const mode = options.mode ?? 'local'
    let previous!: LedgerSnapshot
    const { applied, epoch } = await this.database.transaction('rw', this.database.tables, async () => {
      previous = await this.readForClearInTx(options)
      if (mode === 'local') {
        await Promise.all(this.database.tables.map((table) => table.clear()))
        const stamp = nextStamp()
        const pin = previous.meta.find((row) => row.key === 'pinAuth')
        if (pin) await this.database.meta.put(pin)
        const wipe = previous.meta.find((row) => row.key === LOCAL_WIPE_EPOCH)
        if (wipe) await this.database.meta.put(wipe)
        await this.database.meta.put({ key: 'demoMode', value: 'cleared', updatedAt: stamp })
        await this.database.meta.put({ key: 'schemaVersion', value: SCHEMA_VERSION, updatedAt: stamp })
        const epoch = await this.advanceEpochInTx(stamp)
        await this.database.meta.put({ key: LAST_CLEAR_EPOCH, value: epoch, updatedAt: stamp })
        await this.ensureBasicsInTx()
        return { applied: await this.readAllTables(), epoch }
      }
      await this.database.drafts.clear()
      const stamp = nextStamp(
        ...previous.accounts.map((i) => i.updatedAt),
        ...previous.categories.map((i) => i.updatedAt),
        ...previous.transactions.map((i) => i.updatedAt),
        ...previous.journalEntries.map((i) => i.updatedAt),
        ...previous.assets.map((i) => i.updatedAt),
        ...previous.recurringRules.map((i) => i.updatedAt),
        ...previous.savingsGoals.map((i) => i.updatedAt),
        ...previous.savingsGoals.flatMap((g) => g.deposits.map((d) => depositUpdatedAt(d))),
        ...previous.meta.map((i) => i.updatedAt)
      )
      const defaults = buildDefaultBasics(stamp)
      const defaultAccountIds = new Set(defaults.accounts.map((item) => item.id))
      const defaultCategoryIds = new Set(defaults.categories.map((item) => item.id))
      const tombstone = <T extends SyncFields>(item: T): T => ({ ...item, deletedAt: item.deletedAt ?? stamp, updatedAt: nextStamp(item.updatedAt, stamp) })
      const accounts: Account[] = [
        ...defaults.accounts,
        ...previous.accounts.filter((item) => !defaultAccountIds.has(item.id)).map(tombstone)
      ]
      const categories: Category[] = [
        ...defaults.categories,
        ...previous.categories.filter((item) => !defaultCategoryIds.has(item.id)).map(tombstone)
      ]
      const savingsGoals: SavingsGoal[] = previous.savingsGoals.map((goal) => {
        const goalStamp = nextStamp(goal.updatedAt, stamp)
        const deposits = goal.deposits.map((item) => ({ ...item, deletedAt: item.deletedAt ?? goalStamp, updatedAt: nextStamp(depositUpdatedAt(item), goalStamp) }))
        return { ...goal, deposits, deletedAt: goal.deletedAt ?? goalStamp, updatedAt: goalStamp }
      })
      const epoch = crypto.randomUUID()
      const meta: AppMetaRecord[] = previous.meta.filter((item) =>
        isSettingsMetaKey(item.key) || PRIVATE_META_KEYS.has(item.key) && item.key !== LOCAL_EPOCH && item.key !== LAST_CLEAR_EPOCH)
      if (options.pendingCloudClearAt) meta.push({ key: PENDING_CLEAR, value: options.pendingCloudClearAt, updatedAt: stamp })
      meta.push({ key: 'schemaVersion', value: SCHEMA_VERSION, updatedAt: stamp })
      meta.push({ key: 'demoMode', value: 'cleared', updatedAt: stamp })
      meta.push({ key: LOCAL_EPOCH, value: epoch, updatedAt: stamp })
      meta.push({ key: LAST_CLEAR_EPOCH, value: epoch, updatedAt: stamp })
      for (const item of previous.meta) {
        if (isSyncedMetaKey(item.key)) {
          meta.push({ key: item.key, value: clearedMetaValue(item.key), updatedAt: nextStamp(item.updatedAt, stamp) })
        }
      }
      const cleared = {
        accounts,
        categories,
        transactions: previous.transactions.map(tombstone),
        journalEntries: previous.journalEntries.map(tombstone),
        assets: previous.assets.map(tombstone),
        recurringRules: previous.recurringRules.map(tombstone),
        savingsGoals,
        meta
      }
      await this.writeAllTables(cleared)
      return { applied: cleared, epoch }
    })
    if (mode === 'local') {
      try {
        await applySyncedPrefsToLocal({ meta: [] }, { resetMissing: true })
      } finally {
        await options.disconnectSync?.()
      }
    } else await applySyncedPrefsToLocal(applied, { epoch })
    this.rememberUndo('本地账本已清空', previous, applied, epoch)
    this.notifyChanged()
  }

  async rememberLedger(expectedCode: string, ledgerId: string, expectedEpoch?: string): Promise<void> {
    await this.database.transaction('rw', this.database.meta, async () => {
      if (expectedEpoch !== undefined && await this.readEpochInTx() !== expectedEpoch) return
      const current = (await this.database.meta.get('cloudSync'))?.value as { syncCode: string } | undefined
      if (current?.syncCode === expectedCode && (await this.database.meta.get(LAST_LEDGER))?.value !== ledgerId) {
        await this.database.meta.put({ key: LAST_LEDGER, value: ledgerId, updatedAt: nextStamp() })
      }
    })
  }

  /** 下载期间其他标签页仍可写入，归属判断和接入必须使用同一事务里的最新快照。 */
  async commitCloudConnection(config: AppMetaRecord, remote?: Partial<LedgerSnapshot>, options?: ConnectionOptions): Promise<LedgerSnapshot> {
    await this.ready()
    const result = await this.database.transaction('rw', this.database.tables, async () => {
      const currentEpoch = await this.readEpochInTx()
      if (options?.expectedEpoch !== undefined && currentEpoch !== options.expectedEpoch) {
        throw new AccountError('connection_changed')
      }
      const latest = await this.readAllTables()
      const local = withoutUnchangedDemo(latest)
      const last = local.meta.find(row => row.key === LAST_LEDGER)?.value
      if (options?.login) {
        if (local.meta.some(row => row.key === 'cloudSync')) throw new AccountError('another_ledger')
        if (last && last !== options.ledgerId && options.login === 'merge') throw new AccountError('merge_forbidden')
        if (options.login === 'check' && last !== options.ledgerId) {
          if (hasPersonalData(local) || (last && await this.database.drafts.count())) throw new ChoiceRequired(!last)
        }
      }
      const replace = options?.login === 'replace'
      local.meta = local.meta.filter(row => row.key !== PENDING_CLEAR && row.key !== CLEAR_UNDO)
      const incoming = remote && normalizeLedger(remote)
      const replaceSettings = Boolean(incoming && (replace || last && options?.ledgerId !== last))
      const key = options?.secretsVaultKey
      if (replaceSettings) {
        local.meta = local.meta.filter(row => row.key !== 'aiConfig' && !isSettingsMetaKey(row.key))
      } else if (key && incoming) {
        seedLocalSettings(local)
      } else if (key) {
        // 首次创建使用同一次上传的密文，其后只加密期间发生的新增改动。
        const tombstone = local.meta.find(row => row.key === API_KEYS_VAULT_KEY && (row.value as ApiKeysVault).cleared
          && row.updatedAt >= (options?.uploadedVault?.updatedAt ?? 0))
        local.meta = local.meta.filter(row => row.key !== API_KEYS_VAULT_KEY)
        const vault = tombstone ?? options?.uploadedVault
        if (vault) local.meta.push(vault)
        local.meta = (await Dexie.waitFor(prepareLocalSettingsForCloud(local, key))).meta
      }
      let merged = local
      if (incoming && replace) {
        await this.database.drafts.clear()
        merged = { ...incoming, meta: [
          ...incoming.meta,
          ...local.meta.filter(row => ['pinAuth', 'aiConfig', 'schemaVersion', LOCAL_WIPE_EPOCH].includes(row.key)),
          { key: 'demoMode', value: 'cleared', updatedAt: nextStamp() }
        ] }
      } else if (incoming) merged = mergeLedgers(local, incoming).snapshot
      if (incoming && key) {
        await Dexie.waitFor(restoreSyncedAI(merged, key, incoming, local))
        if (getSyncApiKeysOption(merged)) await Dexie.waitFor(sealLocalApiKeys(merged, key))
      }
      if (merged !== latest) await this.writeAllTables(merged)
      else {
        await this.database.meta.bulkDelete([PENDING_CLEAR, CLEAR_UNDO])
        if (key) {
          await this.database.meta.delete(API_KEYS_VAULT_KEY)
          await this.database.meta.bulkPut(local.meta)
        }
      }
      if (replace) await this.ensureBasicsInTx()
      await this.database.meta.put(config)
      if (options?.ledgerId) await this.database.meta.put({ key: LAST_LEDGER, value: options.ledgerId, updatedAt: config.updatedAt })
      // 新建同步码没有远端快照。换码或清空后接入都要作废旧撤销，纯本机首开保留单笔撤销。
      const lastClearEpoch = local.meta.find(row => row.key === LAST_CLEAR_EPOCH)?.value
      const switched = Boolean(incoming && (!options?.ledgerId || last !== options.ledgerId))
        || Boolean(options?.ledgerId && last && last !== options.ledgerId)
        || Boolean(options?.ledgerId && lastClearEpoch === currentEpoch)
      const resetUndo = switched || replace || local !== latest
      const epoch = resetUndo ? await this.advanceEpochInTx(config.updatedAt) : currentEpoch
      return { merged, resetUndo, replaceSettings, epoch }
    })
    if (result.resetUndo) this.stack.clear()
    await applySyncedPrefsToLocal(result.merged, { resetMissing: result.replaceSettings, epoch: result.epoch })
    return result.merged
  }

  async updateCloudConnection(
    expectedCode: string,
    value?: { syncCode: string; revision: number | null; lastSyncedAt?: number | null },
    expectedEpoch?: string
  ): Promise<boolean> {
    await this.ready()
    return this.database.transaction('rw', this.database.meta, async () => {
      if (expectedEpoch !== undefined && await this.readEpochInTx() !== expectedEpoch) return false
      const current = await this.database.meta.get('cloudSync')
      const saved = current?.value as typeof value
      if (saved?.syncCode !== expectedCode) return false
      if (!value) await this.database.meta.bulkDelete(['cloudSync', PENDING_CLEAR, CLEAR_UNDO])
      else {
        const revision = Math.max(saved.revision ?? 0, value.revision ?? 0) || null
        const lastSyncedAt = Math.max(saved.lastSyncedAt ?? 0, value.lastSyncedAt ?? 0) || null
        await this.database.meta.put({
          key: 'cloudSync',
          value: { ...value, revision, lastSyncedAt },
          updatedAt: nextStamp(current?.updatedAt)
        })
      }
      return true
    })
  }

  async mergeSnapshot(remote: Partial<LedgerSnapshot>, options: MergeSnapshotOptions = {}) {
    await this.ready()
    const incoming = normalizeLedger(options.secretsVaultKey || !remote.meta ? remote : {
      ...remote, meta: remote.meta.filter(row => row.key !== API_KEYS_VAULT_KEY && row.key !== SYNC_OPTIONS_KEY)
    })
    let local!: LedgerSnapshot
    const outcome = await this.database.transaction('rw', this.database.tables, async () => {
      const epoch = await this.readEpochInTx()
      if (options.expectedEpoch !== undefined && epoch !== options.expectedEpoch) return
      local = await this.readAllTables()
      if (options.expectedSyncCode) {
        if (snapshotSyncCode(local) !== options.expectedSyncCode) return
        const pending = local.meta.find((row) => row.key === PENDING_CLEAR)
        if (pending) clearUnseenRows(local, incoming, pending)
      }
      if (options.secretsVaultKey) seedLocalSettings(local)
      const merged = mergeLedgers(local, incoming).snapshot
      if (options.secretsVaultKey) {
        await Dexie.waitFor(restoreSyncedAI(merged, options.secretsVaultKey, incoming, local))
        if (getSyncApiKeysOption(merged)) await Dexie.waitFor(sealLocalApiKeys(merged, options.secretsVaultKey))
      }
      await this.writeAllTables(merged)
      return { merged, epoch }
    })
    if (outcome && options.recordUndo !== false) {
      this.rememberUndo('同步合并已完成', local, outcome.merged, outcome.epoch)
      this.notifyChanged()
    }
    if (outcome) await applySyncedPrefsToLocal(outcome.merged, { epoch: outcome.epoch })
    return outcome?.merged
  }

  async putTransaction(transaction: Transaction, undoLabel = '记录已保存'): Promise<void> {
    await this.putSyncRecord(this.database.transactions, transaction, undoLabel)
  }

  private async calibrate(account: Account, actual?: number): Promise<Account> {
    if (actual === undefined) return account
    const initialBalanceCents = initialBalanceFor(account, await this.database.transactions.toArray(), actual)
    if (!Number.isSafeInteger(initialBalanceCents)) throw new LedgerRuleError('invalid_amount')
    return { ...account, initialBalanceCents }
  }

  addAccount(input: AccountInput): Promise<Account> {
    const { accounts, transactions } = this.database
    return this.writeRecord(accounts, '账户已添加', async () => {
      const rows = await accounts.toArray()
      const name = availableName(rows, input.name)
      const old = rows.find(row => row.deletedAt && row.name.trim() === name)
      const account = old ?? { id: crypto.randomUUID(), kind: input.kind, initialBalanceCents: 0, includeInNetWorth: true, sortOrder: nextOrder(rows) }
      return this.calibrate({ ...account, name, deletedAt: null, updatedAt: nextStamp() }, input.actualBalanceCents)
    }, [transactions])
  }

  editAccount(id: string, changes: Partial<AccountInput>): Promise<Account> {
    const { accounts, transactions } = this.database
    return this.writeRecord(accounts, '账户已更新', async () => {
      const rows = await accounts.toArray()
      const row = rows.find(item => item.id === id)
      if (!row || row.deletedAt) throw new LedgerRuleError('inactive_account')
      const name = availableName(rows, changes.name ?? row.name, id)
      return this.calibrate({ ...row, name, kind: changes.kind ?? row.kind, updatedAt: nextStamp() }, changes.actualBalanceCents)
    }, [transactions])
  }

  disableAccount(id: string): Promise<Account> {
    const { accounts, recurringRules } = this.database
    return this.writeRecord(accounts, '账户已停用', async () => {
      const rows = await accounts.toArray()
      const row = rows.find(item => item.id === id)
      if (!row || row.deletedAt) throw new LedgerRuleError('inactive_account')
      if (!rows.some(item => item.id !== id && !item.deletedAt)) throw new LedgerRuleError('last_account')
      unusedByRules(await recurringRules.toArray(), 'accountId', id)
      const stamp = nextStamp(row.updatedAt)
      return { ...row, deletedAt: stamp, updatedAt: stamp }
    }, [recurringRules])
  }

  restoreAccount(id: string): Promise<Account> {
    return this.restoreNamed(this.database.accounts, id, '账户已恢复')
  }

  private restoreNamed<T extends Account | Category>(table: Table<T, string>, id: string, label: string): Promise<T> {
    return this.writeRecord(table, label, async () => {
      const rows = await table.toArray()
      const row = rows.find(item => item.id === id)
      if (!row?.deletedAt) throw new LedgerRuleError('not_found')
      const name = availableName(rows, row.name)
      return { ...row, name, deletedAt: null, updatedAt: nextStamp() }
    })
  }

  async putAccount(account: Account): Promise<void> {
    await this.putSyncRecord(this.database.accounts, account, '账户已保存')
  }

  addCategory(input: Pick<Category, 'name' | 'flow' | 'icon' | 'colorToken'>): Promise<Category> {
    const { categories } = this.database
    return this.writeRecord(categories, '分类已添加', async () => {
      const rows = await categories.toArray()
      const name = availableName(rows, input.name)
      const old = rows.find(row => row.deletedAt && row.name.trim() === name && row.flow === input.flow)
      const category = old ?? { ...input, id: crypto.randomUUID(), monthlyBudgetCents: null, sortOrder: nextOrder(rows) }
      return { ...category, name, updatedAt: nextStamp(), deletedAt: null }
    })
  }

  removeCategory(id: string): Promise<Category> {
    const { categories, recurringRules } = this.database
    return this.writeRecord(categories, '分类已删除', async () => {
      const row = await categories.get(id)
      if (!row || row.deletedAt) throw new LedgerRuleError('inactive_category')
      if (['cat-other', 'cat-other-income', 'cat-transfer'].includes(id) || ['其他', '其他收入', '内部转账'].includes(row.name.trim())) {
        throw new LedgerRuleError('protected_category')
      }
      unusedByRules(await recurringRules.toArray(), 'categoryId', id)
      const stamp = nextStamp(row.updatedAt)
      return { ...row, deletedAt: stamp, updatedAt: stamp }
    }, [recurringRules])
  }

  restoreCategory(id: string): Promise<Category> {
    return this.restoreNamed(this.database.categories, id, '分类已恢复')
  }

  async putCategory(category: Category): Promise<void> {
    const { categories } = this.database
    await this.writeRecord(categories, '分类预算已保存', async () => {
      const current = await categories.get(category.id)
      if (current?.deletedAt && !category.deletedAt) throw new LedgerRuleError('inactive_category')
      return category
    })
  }

  async putSavingsGoal(goal: SavingsGoal): Promise<void> {
    await this.ready()
    const tables = [this.database.savingsGoals, this.database.meta]
    const { previous, written, epoch } = await this.database.transaction('rw', tables, async () => {
      const epoch = await this.readEpochInTx()
      const existing = await this.database.savingsGoals.get(goal.id)
      const prevIds = new Set(existing?.deposits.map((item) => item.id) ?? [])
      const deposits = goal.deposits.map((item) => (
        !prevIds.has(item.id) && item.updatedAt === undefined
          ? { ...item, updatedAt: goal.updatedAt, deletedAt: item.deletedAt ?? null }
          : item
      ))
      const updatedAt = existing ? Math.max(existing.updatedAt + 1, goal.updatedAt) : goal.updatedAt
      const nextGoal = mergeGoalDeposits({ ...goal, updatedAt, deposits }, existing)
      await this.database.savingsGoals.put(nextGoal)
      return { previous: existing, written: nextGoal, epoch }
    })
    this.stack.push({
      epoch,
      label: '存钱目标已保存',
      undo: async () => {
        const changed = await this.database.transaction('rw', tables, async () => {
          if (await this.readEpochInTx() !== epoch) return false
          const current = await this.database.savingsGoals.get(goal.id)
          const stamp = nextStamp(
            current?.updatedAt,
            written.updatedAt,
            previous?.updatedAt,
            ...(current?.deposits ?? []).map((d) => depositUpdatedAt(d)),
            ...written.deposits.map((d) => depositUpdatedAt(d)),
            ...(previous?.deposits ?? []).map((d) => depositUpdatedAt(d))
          )
          if (!previous) {
            const target = current ?? written
            const deposits = target.deposits.map((item) => (
              item.deletedAt ? item : { ...item, deletedAt: stamp, updatedAt: nextStamp(stamp, depositUpdatedAt(item)) }
            ))
            await this.database.savingsGoals.put({ ...target, deposits, deletedAt: stamp, updatedAt: stamp })
            return true
          }
          const prevById = new Map(previous.deposits.map((item) => [item.id, item]))
          const writtenById = new Map(written.deposits.map((item) => [item.id, item]))
          const restored: SavingsDeposit[] = previous.deposits.map((prevDep) => {
            const writtenDep = writtenById.get(prevDep.id)
            if (!writtenDep || !sameJson(prevDep, writtenDep)) {
              return { ...prevDep, updatedAt: nextStamp(stamp, depositUpdatedAt(prevDep), writtenDep ? depositUpdatedAt(writtenDep) : 0) }
            }
            return prevDep
          })
          for (const addedDep of written.deposits) {
            if (!prevById.has(addedDep.id)) {
              const latestAdded = current?.deposits.find((item) => item.id === addedDep.id) ?? addedDep
              restored.push({ ...latestAdded, deletedAt: stamp, updatedAt: nextStamp(stamp, depositUpdatedAt(latestAdded)) })
            }
          }
          const concurrent = (current?.deposits ?? []).filter((item) => !prevById.has(item.id) && !writtenById.has(item.id))
          restored.push(...concurrent)
          await this.database.savingsGoals.put(mergeGoalDeposits({
            ...previous,
            currentCents: previous.currentCents - liveDepositSum(previous.deposits) + liveDepositSum(restored),
            deposits: restored,
            updatedAt: stamp
          }, current))
          return true
        })
        if (changed) this.notifyChanged()
        return changed
      }
    })
    this.notifyChanged()
  }

  /** 买到了：记一笔支出，同时把目标收起来，撤销时一起还原。 */
  async buyGoal(goal: SavingsGoal, transaction: Transaction): Promise<void> {
    await this.ready()
    const tables = [this.database.transactions, this.database.savingsGoals, this.database.meta]
    const { previousTx, previousGoal, writtenGoal, epoch } = await this.database.transaction('rw', tables, async () => {
      const epoch = await this.readEpochInTx()
      const existingTx = await this.database.transactions.get(transaction.id)
      const existingGoal = (await this.database.savingsGoals.get(goal.id)) ?? goal
      const goalStamp = nextStamp(existingGoal.updatedAt, goal.updatedAt)
      const nextGoal: SavingsGoal = { ...existingGoal, boughtAt: transaction.date, updatedAt: goalStamp }
      await this.database.transactions.put(transaction)
      await this.database.savingsGoals.put(nextGoal)
      return { previousTx: existingTx, previousGoal: existingGoal, writtenGoal: nextGoal, epoch }
    })
    this.stack.push({
      epoch,
      label: `${goal.name}已买到`,
      undo: async () => {
        const changed = await this.database.transaction('rw', tables, async () => {
          if (await this.readEpochInTx() !== epoch) return false
          const [currentTx, currentGoal] = await Promise.all([
            this.database.transactions.get(transaction.id),
            this.database.savingsGoals.get(goal.id)
          ])
          const stamp = nextStamp(currentTx?.updatedAt, transaction.updatedAt, currentGoal?.updatedAt, writtenGoal.updatedAt, previousGoal.updatedAt)
          if (previousTx) await this.database.transactions.put({ ...previousTx, updatedAt: stamp })
          else await this.database.transactions.put({ ...(currentTx ?? transaction), deletedAt: stamp, updatedAt: stamp })
          await this.database.savingsGoals.put({
            ...previousGoal,
            deposits: currentGoal?.deposits ?? previousGoal.deposits,
            currentCents: currentGoal?.currentCents ?? previousGoal.currentCents,
            updatedAt: stamp
          })
          return true
        })
        if (changed) this.notifyChanged()
        return changed
      }
    })
    this.notifyChanged()
  }

  async putRecurringRule(rule: RecurringRule): Promise<void> {
    const { recurringRules, accounts, categories } = this.database
    const today = todayISO()
    await this.writeRecord(recurringRules, '固定收支规则已保存', async () => {
      if (rule.enabled) {
        if ((await accounts.get(rule.accountId))?.deletedAt) throw new LedgerRuleError('inactive_account')
        if ((await categories.get(rule.categoryId))?.deletedAt) throw new LedgerRuleError('inactive_category')
      }
      const existing = await recurringRules.get(rule.id)
      // 写入时就补好旧规则的起点，避免改写 updatedAt 后连续撤销丢漏期。
      if (existing && !existing.deletedAt && !existing.startDate && !rule.startDate && !rule.lastTriggeredDate) {
        return { ...rule, lastTriggeredDate: beforeDate(existing, today).lastTriggeredDate }
      }
      return rule
    }, [accounts, categories], undoRule(today))
  }

  editRecurringRule(id: string, changes: RuleEdit, today: string): Promise<RecurringRule> {
    const { recurringRules, accounts, categories } = this.database
    return this.writeRecord(recurringRules, '固定收支已更新', async () => {
      const existing = await recurringRules.get(id)
      if (!existing || existing.deletedAt) throw new LedgerRuleError('not_found')
      const next = editedRule(existing, changes, today)
      const [account, category] = await Promise.all([accounts.get(next.accountId), categories.get(next.categoryId)])
      if (!account || account.deletedAt) throw new LedgerRuleError('inactive_account')
      if (!category || category.deletedAt || category.flow !== next.type || category.id === 'cat-transfer') throw new LedgerRuleError('inactive_category')
      return { ...next, updatedAt: nextStamp() }
    }, [accounts, categories], undoRule(today))
  }

  async softDeleteRecurringRule(id: string): Promise<void> {
    const today = todayISO()
    await this.softDeleteRecord(this.database.recurringRules, id, '固定收支规则已删除', (previous) => beforeDate(previous, today))
  }

  async putJournal(journal: JournalEntry, undoLabel = '事件已保存'): Promise<void> {
    await this.putSyncRecord(this.database.journalEntries, journal, undoLabel)
  }

  async putAsset(asset: MediaAsset): Promise<void> {
    await this.putSyncRecord(this.database.assets, asset, '照片已保存')
  }

  /** 记下 date 那一期。已处理过，或别的设备已记过这一期，返回 false。 */
  async postRecurringRule(rule: RecurringRule, transaction: Transaction, date: string): Promise<boolean> {
    await this.ready()
    const tables = [this.database.transactions, this.database.recurringRules, this.database.meta]
    if (transaction.source === 'recurring') transaction = { ...transaction, id: recurringId(rule.id, date) }
    const result = await this.database.transaction('rw', tables, async () => {
      const epoch = await this.readEpochInTx()
      const existingRule = await this.database.recurringRules.get(rule.id)
      if (!existingRule?.enabled || existingRule.deletedAt || (existingRule.lastTriggeredDate && existingRule.lastTriggeredDate >= date)) return
      // 传进来的规则可能是同步前读的，起始日以库里的为准
      if (existingRule.startDate && date < existingRule.startDate) return
      if (existingRule.cadence !== rule.cadence || existingRule.dayOfPeriod !== rule.dayOfPeriod) return
      if (transaction.source === 'recurring') transaction = { ...transaction, ...recurringFields(existingRule) }
      const existingTx = await this.database.transactions.get(transaction.id)
      const nextStampValue = nextStamp(existingRule.updatedAt, existingTx?.updatedAt)
      const nextRule: RecurringRule = { ...existingRule, startDate: existingRule.startDate ?? date, lastTriggeredDate: date, updatedAt: nextStampValue }
      await this.database.recurringRules.put(nextRule)
      // 这一期已经有流水：改过的不盖掉，自动入账也不让删掉的回来
      const keep = existingTx && (!existingTx.deletedAt || existingRule.autoPost)
      if (keep) return { previousRule: existingRule, previousTx: existingTx, nextRule, saved: false, epoch }
      transaction = { ...transaction, updatedAt: Math.max(transaction.updatedAt, nextStampValue) }
      await this.database.transactions.put(transaction)
      return { previousRule: existingRule, previousTx: existingTx, nextRule, saved: true, epoch }
    })
    if (!result) return false
    const { previousRule, previousTx, nextRule, saved, epoch } = result
    // 只把本机从这次恢复的规则实际生成的版本纳入整本撤销。同步来的流水和后续修改照常保留。
    const applied = this.stack.appliedLedger()
    if (applied && previousRule.autoPost) {
      const index = applied.recurringRules.findIndex((row) => row.id === rule.id && sameJson(row, previousRule))
      if (index >= 0) {
        applied.recurringRules[index] = nextRule
        if (saved) applied.transactions.push({ ...transaction, assetIds: transaction.assetIds ?? [] })
      }
    }
    if (!saved) {
      this.notifyChanged()
      return false
    }
    this.stack.push({
      epoch,
      label: `${rule.title} 已入账`,
      undo: async () => {
        const changed = await this.database.transaction('rw', tables, async () => {
          if (await this.readEpochInTx() !== epoch) return false
          const [currentTx, currentRule] = await Promise.all([
            this.database.transactions.get(transaction.id),
            this.database.recurringRules.get(rule.id)
          ])
          const stamp = nextStamp(currentTx?.updatedAt, transaction.updatedAt, currentRule?.updatedAt, nextRule.updatedAt)
          if (previousTx) await this.database.transactions.put({ ...previousTx, updatedAt: stamp })
          else await this.database.transactions.put({ ...(currentTx ?? transaction), deletedAt: stamp, updatedAt: stamp })
          // 自动入账撤销后当作跳过，否则下次打开又补回来
          const restored = previousRule.autoPost ? { ...previousRule, lastTriggeredDate: currentRule?.lastTriggeredDate ?? date } : beforeDate(previousRule, date)
          await this.database.recurringRules.put({ ...restored, updatedAt: stamp })
          return true
        })
        if (changed) this.notifyChanged()
        return changed
      }
    })
    this.notifyChanged()
    return true
  }

  /** 跳过到 date 为止还没处理的几期。 */
  async skipRecurringRule(rule: RecurringRule, date: string): Promise<void> {
    await this.ready()
    const tables = [this.database.recurringRules, this.database.meta]
    const skipped = await this.database.transaction('rw', tables, async () => {
      const epoch = await this.readEpochInTx()
      const existing = await this.database.recurringRules.get(rule.id)
      if (!existing?.enabled || existing.deletedAt || (existing.startDate && date < existing.startDate)) return
      if (existing.cadence !== rule.cadence || existing.dayOfPeriod !== rule.dayOfPeriod) return
      if (existing.lastTriggeredDate && existing.lastTriggeredDate >= date) return
      const stamp = nextStamp(existing.updatedAt)
      await this.database.recurringRules.put({ ...existing, startDate: existing.startDate ?? date, lastTriggeredDate: date, updatedAt: stamp })
      return { previous: existing, skipStamp: stamp, epoch }
    })
    if (!skipped) return
    const { previous, skipStamp, epoch } = skipped
    this.stack.push({
      epoch,
      label: `${rule.title} 已跳过`,
      undo: async () => {
        const changed = await this.database.transaction('rw', tables, async () => {
          if (await this.readEpochInTx() !== epoch) return false
          const current = await this.database.recurringRules.get(rule.id)
          const undoStamp = nextStamp(current?.updatedAt, skipStamp, previous.updatedAt)
          await this.database.recurringRules.put({ ...beforeDate(previous, date), updatedAt: undoStamp })
          return true
        })
        if (changed) this.notifyChanged()
        return changed
      }
    })
    this.notifyChanged()
  }

  private async changeLinks(journal: JournalEntry, ids: readonly string[]) {
    const { transactions } = this.database
    const selected = new Set(ids)
    const changes = []
    for (const row of await transactions.toArray()) {
      if (row.deletedAt) continue
      const wanted = selected.delete(row.id)
      if (wanted === (row.linkedJournalId === journal.id)) continue
      if (wanted && row.date !== journal.date) throw new LedgerRuleError('invalid_link')
      const linkedJournalId = wanted ? journal.id : undefined
      changes.push({ id: row.id, previous: row.linkedJournalId, linkedJournalId, updatedAt: nextStamp(row.updatedAt) })
    }
    if (selected.size) throw new LedgerRuleError('invalid_link')
    await transactions.bulkUpdate(changes.map(({ id, linkedJournalId, updatedAt }) => ({ key: id, changes: { linkedJournalId, updatedAt } })))
    return changes
  }

  private async saveWithPhotos<T extends Transaction | JournalEntry>(
    table: Table<T, string>, input: T | RecordEdit<T>, added: MediaAsset[], removedIds: string[], label: string, linkedTransactionIds?: readonly string[]
  ): Promise<void> {
    const expectedEpoch = 'changes' in input ? input.expectedEpoch : undefined
    const hasDraft = 'changes' in input && input.draftKey !== undefined
    if (hasDraft && !expectedEpoch) throw new LedgerRuleError('stale_epoch')
    await this.ready()
    const { transactions, journalEntries, assets, drafts, meta } = this.database
    const { record, previous, before, known, removedStamp, touched, links, epoch } = await this.database.transaction('rw', [transactions, journalEntries, assets, drafts, meta], async () => {
      const epoch = await this.readEpochInTx()
      if (expectedEpoch !== undefined && epoch !== expectedEpoch) throw new LedgerRuleError('stale_epoch')
      const existing = await table.get(input.id as never)
      let record: T
      if ('changes' in input) {
        if (!existing || existing.deletedAt) throw new Error('这条记录已删除')
        const ids = (existing.assetIds ?? []).filter((id) => !removedIds.includes(id))
        record = { ...existing, ...input.changes, assetIds: [...new Set([...ids, ...added.map((item) => item.id)])], updatedAt: nextStamp(existing.updatedAt) }
        if (input.draftKey) await drafts.delete(input.draftKey)
      } else record = input
      // 已经关联的两条记录改日期后仍要保留；只校验新选中的记事。
      if ('accountId' in record && record.linkedJournalId && !(existing && 'accountId' in existing && record.linkedJournalId === existing.linkedJournalId)) {
        const journal = await journalEntries.get(record.linkedJournalId)
        if (!journal || journal.deletedAt || journal.date !== record.date) throw new LedgerRuleError('invalid_link')
      }
      const links = linkedTransactionIds && 'body' in record ? await this.changeLinks(record, linkedTransactionIds) : []
      await table.put(record)
      // 只删除用户明确移除、且此刻没有其他记录引用的图片。
      const removed = new Set(removedIds.filter((id) => existing?.assetIds?.includes(id)))
      if (removed.size) {
        const keep = (entry: Transaction | JournalEntry) => { if (!entry.deletedAt) entry.assetIds?.forEach((id) => removed.delete(id)) }
        await transactions.each(keep)
        await journalEntries.each(keep)
      }
      const candidates = [...added.map((item) => item.id), ...removed]
      const current = (await assets.bulkGet(candidates)).filter((item): item is MediaAsset => Boolean(item))
      const known = new Set(current.map((item) => item.id))
      const newPhotos = added.filter((item) => !known.has(item.id))
      const before = current.filter((item) => removed.has(item.id) || item.deletedAt)
      const stamp = nextStamp(...before.map((item) => item.updatedAt))
      const changes = before.map((item) => ({ ...item, deletedAt: removed.has(item.id) ? stamp : null, updatedAt: stamp }))
      await assets.bulkPut([...newPhotos, ...changes])
      const touched = [...newPhotos, ...changes].map((item) => item.id)
      return { record, previous: existing, before, known, removedStamp: stamp, touched, links, epoch }
    })
    const freshAdded = added.filter((item) => !known.has(item.id))
    this.stack.push({
      epoch,
      label,
      undo: async () => {
        const changed = await this.database.transaction('rw', [transactions, journalEntries, assets, meta], async () => {
          if (await this.readEpochInTx() !== epoch) return false
          const currentRecord = await table.get(record.id as never)
          // 同步或别处改过内容时不覆盖；连续撤销会重写时间戳，不能只比时间。
          if (!currentRecord || !sameJson({ ...currentRecord, updatedAt: record.updatedAt }, record)) return false
          // 关联以外的字段可能已在另一台设备改过。
          for (const link of links) {
            const row = await transactions.get(link.id)
            if (row && row.linkedJournalId === link.linkedJournalId) {
              await transactions.update(row.id, { linkedJournalId: link.previous, updatedAt: nextStamp(row.updatedAt, link.updatedAt) })
            }
          }
          const currentAssets = (await this.database.assets.bulkGet(touched)).filter((item): item is MediaAsset => Boolean(item))
          const currentById = new Map(currentAssets.map((item) => [item.id, item]))
          const stamp = nextStamp(
            currentRecord.updatedAt,
            record.updatedAt,
            previous?.updatedAt,
            removedStamp,
            ...currentAssets.map((item) => item.updatedAt),
            ...added.map((item) => item.updatedAt)
          )
          if (previous) await table.put({ ...previous, updatedAt: stamp })
          else await table.put({ ...currentRecord, deletedAt: stamp, updatedAt: stamp })
          await this.database.assets.bulkPut([
            ...before.map((item) => ({ ...item, updatedAt: stamp })),
            ...freshAdded.map((item) => ({ ...(currentById.get(item.id) ?? item), deletedAt: stamp, updatedAt: stamp }))
          ])
          return true
        })
        if (changed) this.notifyChanged()
        return changed
      }
    })
    this.notifyChanged()
  }

  async saveTransaction(record: Transaction | RecordEdit<Transaction>, added: MediaAsset[] = [], removedIds: string[] = []): Promise<void> {
    await this.saveWithPhotos(this.database.transactions, record, added, removedIds, '账目已保存')
  }

  async saveJournal(record: JournalEntry | RecordEdit<JournalEntry>, added: MediaAsset[] = [], removedIds: string[] = [], linkedTransactionIds?: readonly string[]): Promise<void> {
    await this.saveWithPhotos(this.database.journalEntries, record, added, removedIds, '记事已保存', linkedTransactionIds)
  }

  /** 恢复时重新读取墓碑，避免设置页打开后收到的同步被旧快照覆盖。 */
  async restoreDeleted(ids: { transactions: string[]; journals: string[] }): Promise<void> {
    await this.ready()
    const { transactions, journalEntries, assets, meta } = this.database
    const tables = [transactions, journalEntries, assets, meta]
    const before = await this.database.transaction('rw', tables, async () => {
      const epoch = await this.readEpochInTx()
      const now = Date.now()
      const fresh = <T extends SyncFields>(item: T | undefined): item is T => Boolean(item && recentlyDeleted(item, now))
      const tx = (await transactions.bulkGet(ids.transactions)).filter(fresh)
      const journals = (await journalEntries.bulkGet(ids.journals)).filter(fresh)
      const photos = [...new Set([...tx, ...journals].flatMap((item) => item.assetIds ?? []))]
      const media = (await assets.bulkGet(photos)).filter((item): item is MediaAsset => Boolean(item?.deletedAt))
      const restore = <T extends SyncFields>(item: T) => ({ ...item, deletedAt: null, updatedAt: nextStamp(item.updatedAt, item.deletedAt) })
      await transactions.bulkPut(tx.map(restore))
      await journalEntries.bulkPut(journals.map(restore))
      await assets.bulkPut(media.map(restore))
      return { tx, journals, media, epoch }
    })
    if (!before.tx.length && !before.journals.length) return
    this.stack.push({
      epoch: before.epoch,
      label: '已找回最近删除',
      undo: async () => {
        const changed = await this.database.transaction('rw', tables, async () => {
          if (await this.readEpochInTx() !== before.epoch) return false
          async function revert<T extends SyncFields>(table: Table<T, string>, records: T[]) {
            const latest = await table.bulkGet(records.map((item) => item.id))
            await table.bulkPut(records.map((item, index) => ({ ...item, updatedAt: nextStamp(latest[index]?.updatedAt) })))
          }
          await revert(transactions, before.tx)
          await revert(journalEntries, before.journals)
          await revert(assets, before.media)
          return true
        })
        if (changed) this.notifyChanged()
        return changed
      }
    })
    this.notifyChanged()
  }

  async softDeleteAsset(id: string): Promise<void> {
    await this.softDeleteRecord(this.database.assets, id, '照片已移除')
  }

  async softDeleteJournal(id: string, options?: DeleteRecordOptions): Promise<void> {
    await this.softDeleteRecord(this.database.journalEntries, id, '记事已删除', undefined, options)
  }

  async putBatch(
    transactions: Transaction[], journals: JournalEntry[], batchId: string,
    assets: MediaAsset[] = [], draft?: DraftCommit, options?: { expectedEpoch?: string }
  ): Promise<number> {
    if (draft && !draft.expectedEpoch) throw new LedgerRuleError('stale_epoch')
    await this.ready()
    const result = await this.database.transaction('rw', [this.database.transactions, this.database.journalEntries, this.database.assets, this.database.meta, this.database.drafts], async () => {
      const epoch = await this.readEpochInTx()
      const expectedEpoch = draft?.expectedEpoch ?? options?.expectedEpoch
      if (expectedEpoch !== undefined && epoch !== expectedEpoch) throw new LedgerRuleError('stale_epoch')
      if (draft?.key) {
        if (draft.remaining === undefined) await this.database.drafts.delete(draft.key)
        else await this.database.drafts.put({ key: draft.key, value: draft.remaining })
      }
      const txTable = this.database.transactions
      const journalTable = this.database.journalEntries
      const batchKey = `batch:${batchId}`
      const previousBatch = (await this.database.meta.get(batchKey))?.value as { transactionIds?: string[]; journalIds?: string[]; createdAt?: number } | undefined
      const fingerprints = [...new Set(transactions.flatMap(item => item.fingerprint ? [item.fingerprint] : []))]
      const [existingTx, existingJournals, fingerprintRows, existingAssets] = await Promise.all([
        txTable.bulkGet(transactions.map(item => item.id)),
        journalTable.bulkGet(journals.map(item => item.id)),
        fingerprints.length ? txTable.where('fingerprint').anyOf(fingerprints).toArray() : [],
        this.database.assets.bulkGet(assets.map(item => item.id))
      ])
      const seenFingerprints = new Set(fingerprintRows.flatMap(item => item.fingerprint && !item.deletedAt ? [item.fingerprint] : []))
      const allocated = (items: SyncFields[]) => new Set(items.map(item => item.id))
      const txIds = allocated(transactions), journalIds = allocated(journals)
      const remapTx = new Map<string, string>(), remapJournal = new Map<string, string>()
      const savedTx = new Set(previousBatch?.transactionIds), savedJournals = new Set(previousBatch?.journalIds)
      const replacementId = async (id: string, index: number, reserved: Set<string>, saved: Set<string>, get: (id: string) => PromiseLike<SyncFields | undefined>) => {
        let replacement = `${id}-${batchId}-${index}`
        while (true) {
          const occupied = await get(replacement)
          if (occupied && !occupied.deletedAt && saved.has(replacement)) return
          if (!occupied && !reserved.has(replacement)) {
            reserved.add(replacement)
            return replacement
          }
          replacement = crypto.randomUUID()
        }
      }
      // 检查、分配和写入在同一个事务中，避免其他标签页抢先入账时覆盖原记录。
      const prevTx: Array<Transaction | undefined> = []
      const nextTx: Transaction[] = []
      const usedTx = new Set<string>()
      for (const [index, item] of transactions.entries()) {
        const previous = existingTx[index]
        if (item.fingerprint && seenFingerprints.has(item.fingerprint)) continue
        if (previous && !previous.deletedAt && savedTx.has(item.id)) continue
        const restoring = item.fingerprint && previous?.fingerprint === item.fingerprint && previous.deletedAt
        const collision = (previous && !restoring) || usedTx.has(item.id)
        const id = collision ? await replacementId(item.id, index, txIds, savedTx, id => txTable.get(id)) : item.id
        if (!id) continue
        if (!usedTx.has(item.id) && id !== item.id) remapTx.set(item.id, id)
        usedTx.add(item.id)
        if (item.fingerprint) seenFingerprints.add(item.fingerprint)
        prevTx.push(restoring ? previous : undefined)
        nextTx.push(restoring ? { ...item, id, deletedAt: null, updatedAt: nextStamp(previous.updatedAt, previous.deletedAt, item.updatedAt) } : { ...item, id })
      }
      const nextJournals: JournalEntry[] = []
      const usedJournals = new Set<string>()
      for (const [index, item] of journals.entries()) {
        const previous = existingJournals[index]
        if (previous && !previous.deletedAt && savedJournals.has(item.id)) continue
        const id = previous || usedJournals.has(item.id)
          ? await replacementId(item.id, index, journalIds, savedJournals, id => journalTable.get(id)) : item.id
        if (!id) continue
        if (!usedJournals.has(item.id) && id !== item.id) remapJournal.set(item.id, id)
        usedJournals.add(item.id)
        nextJournals.push({ ...item, id })
      }
      transactions = nextTx.map(item => {
        const linkedJournalId = item.linkedJournalId && remapJournal.get(item.linkedJournalId)
        return linkedJournalId ? { ...item, linkedJournalId } : item
      })
      journals = nextJournals.map(item => remapTx.size
        ? { ...item, linkedTxIds: item.linkedTxIds.map(id => remapTx.get(id) ?? id) } : item)
      if (!transactions.length && !journals.length) return
      const freshAssets = assets.flatMap((item, index) => {
        const prior = existingAssets[index]
        if (!prior) return [item]
        return prior.deletedAt ? [{ ...item, deletedAt: null, updatedAt: nextStamp(prior.updatedAt) }] : []
      })
      await this.database.transactions.bulkPut(transactions)
      await this.database.journalEntries.bulkPut(journals)
      await this.database.assets.bulkPut(freshAssets)
      await this.database.meta.put({
        key: batchKey,
        value: {
          transactionIds: [...new Set([...savedTx, ...transactions.map(item => item.id)])],
          journalIds: [...new Set([...savedJournals, ...journals.map(item => item.id)])],
          createdAt: previousBatch?.createdAt ?? Date.now()
        },
        updatedAt: nextStamp()
      })
      return { prevTx, fresh: freshAssets, epoch }
    })
    if (!result) return 0
    const { prevTx, fresh, epoch } = result
    this.stack.push({
      epoch,
      label: `${transactions.length + journals.length} 条记录已保存`,
      undo: async () => {
        const changed = await this.database.transaction('rw', [this.database.transactions, this.database.journalEntries, this.database.assets, this.database.meta], async () => {
          if (await this.readEpochInTx() !== epoch) return false
          const [curTx, curJournals, curAssets] = await Promise.all([
            this.database.transactions.bulkGet(transactions.map((item) => item.id)),
            this.database.journalEntries.bulkGet(journals.map((item) => item.id)),
            this.database.assets.bulkGet(fresh.map((item) => item.id))
          ])
          const stamp = nextStamp(
            ...curTx.map((item) => item?.updatedAt),
            ...transactions.map((item) => item.updatedAt),
            ...curJournals.map((item) => item?.updatedAt),
            ...journals.map((item) => item.updatedAt),
            ...curAssets.map((item) => item?.updatedAt),
            ...fresh.map((item) => item.updatedAt)
          )
          await this.database.transactions.bulkPut(transactions.map((item, idx) => {
            const prev = prevTx[idx]
            return prev ? { ...prev, updatedAt: stamp } : { ...(curTx[idx] ?? item), deletedAt: stamp, updatedAt: stamp }
          }))
          await this.database.journalEntries.bulkPut(journals.map((item, idx) => ({ ...(curJournals[idx] ?? item), deletedAt: stamp, updatedAt: stamp })))
          await this.database.assets.bulkPut(fresh.map((item, idx) => ({ ...(curAssets[idx] ?? item), deletedAt: stamp, updatedAt: stamp })))
          return true
        })
        if (changed) this.notifyChanged()
        return changed
      }
    })
    this.notifyChanged()
    return transactions.length + journals.length
  }

  async revertImportBatch(batchId: string, options?: { expectedEpoch?: string }): Promise<boolean> {
    await this.ready()
    const reverted = await this.database.transaction('rw', [this.database.transactions, this.database.journalEntries, this.database.meta], async () => {
      const epoch = await this.readEpochInTx()
      if (options?.expectedEpoch !== undefined && epoch !== options.expectedEpoch) return undefined
      const meta = await this.database.meta.get(`batch:${batchId}`)
      const value = meta?.value as { transactionIds?: string[]; journalIds?: string[] } | undefined
      if (!value) return undefined
      const txIds = value.transactionIds ?? []
      const journalIds = value.journalIds ?? []
      const previousTransactions = (await this.database.transactions.bulkGet(txIds)).filter((item): item is Transaction =>
        Boolean(item && !item.deletedAt && (!item.importBatchId || item.importBatchId === batchId)))
      const previousJournals = (await this.database.journalEntries.bulkGet(journalIds)).filter((item): item is JournalEntry => Boolean(item && !item.deletedAt))
      if (!previousTransactions.length && !previousJournals.length) return undefined
      const stamp = nextStamp(...previousTransactions.map((item) => item.updatedAt), ...previousJournals.map((item) => item.updatedAt))
      await this.database.transactions.bulkPut(previousTransactions.map((item) => ({ ...item, deletedAt: stamp, updatedAt: stamp })))
      await this.database.journalEntries.bulkPut(previousJournals.map((item) => ({ ...item, deletedAt: stamp, updatedAt: stamp })))
      return { previousTransactions, previousJournals, stamp, epoch }
    })
    if (!reverted) return false
    this.stack.push({
      epoch: reverted.epoch,
      label: '导入批次已撤销',
      undo: async () => {
        const changed = await this.database.transaction('rw', [this.database.transactions, this.database.journalEntries, this.database.meta], async () => {
          if (await this.readEpochInTx() !== reverted.epoch) return false
          const [curTx, curJournals] = await Promise.all([
            this.database.transactions.bulkGet(reverted.previousTransactions.map((item) => item.id)),
            this.database.journalEntries.bulkGet(reverted.previousJournals.map((item) => item.id))
          ])
          const undoStamp = nextStamp(
            reverted.stamp,
            ...curTx.map((item) => item?.updatedAt),
            ...curJournals.map((item) => item?.updatedAt)
          )
          await this.database.transactions.bulkPut(reverted.previousTransactions.map((item) => ({ ...item, updatedAt: undoStamp })))
          await this.database.journalEntries.bulkPut(reverted.previousJournals.map((item) => ({ ...item, updatedAt: undoStamp })))
          return true
        })
        if (changed) this.notifyChanged()
        return changed
      }
    })
    this.notifyChanged()
    return true
  }

  async softDeleteTransaction(id: string, options?: DeleteRecordOptions): Promise<void> {
    await this.softDeleteRecord(this.database.transactions, id, '流水已删除', undefined, options)
  }

  /** 只改传进来的那一项，心情和一句话连着改也不会互相盖掉。 */
  async patchDay(date: string, patch: Partial<DayNote>): Promise<void> {
    await this.ready()
    const key = `${DAY_PREFIX}${date}`
    const { previous, writeStamp, epoch } = await this.database.transaction('rw', this.database.meta, async () => {
      const epoch = await this.readEpochInTx()
      const current = await this.database.meta.get(key)
      const stamp = nextStamp(current?.updatedAt)
      await this.database.meta.put({ key, value: { mood: 0, line: '', ...(current?.value as Partial<DayNote> | undefined), ...patch }, updatedAt: stamp })
      return { previous: current, writeStamp: stamp, epoch }
    })
    this.stack.push({
      epoch,
      label: '这一天已更新',
      undo: async () => {
        const changed = await this.database.transaction('rw', this.database.meta, async () => {
          if (await this.readEpochInTx() !== epoch) return false
          const latest = await this.database.meta.get(key)
          const undoStamp = nextStamp(latest?.updatedAt, writeStamp, previous?.updatedAt)
          if (previous) await this.database.meta.put({ ...previous, updatedAt: undoStamp })
          else await this.database.meta.put({ key, value: { mood: 0, line: '' }, updatedAt: undoStamp })
          return true
        })
        if (changed) this.notifyChanged()
        return changed
      }
    })
    this.notifyChanged()
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    await this.ready()
    return (await this.database.meta.get(key))?.value as T | undefined
  }

  async deleteMeta(key: string): Promise<void> {
    await this.ready()
    const epoch = await this.database.transaction('rw', this.database.meta, async () => {
      await this.database.meta.delete(key)
      return this.readEpochInTx()
    })
    await mirrorLocalSetting(key, undefined, nextStamp(), epoch)
  }

  async setSyncApiKeysOption(enabled: boolean, { clearRemote = false }: { clearRemote?: boolean } = {}): Promise<void> {
    await this.ready()
    const changed = await this.database.transaction('rw', this.database.meta, async () => {
      const option = await this.database.meta.get(SYNC_OPTIONS_KEY)
      const vault = await this.database.meta.get(API_KEYS_VAULT_KEY)
      const clear = !enabled && clearRemote
      if ((option?.value as SyncOptions | undefined)?.syncApiKeys === enabled && !clear) return false
      const updatedAt = nextStamp(option?.updatedAt, vault?.updatedAt)
      await this.database.meta.put({ key: SYNC_OPTIONS_KEY, value: { syncApiKeys: enabled }, updatedAt })
      if (clear) await this.database.meta.put({ key: API_KEYS_VAULT_KEY, value: { v: 1, cleared: true }, updatedAt })
      return true
    })
    if (changed) this.notifyChanged()
  }

  async setMeta(key: string, value: unknown, options: SetMetaOptions | string = {}): Promise<boolean> {
    await this.ready()
    const { expectedEpoch, recordUndo } = typeof options === 'string' ? { expectedEpoch: options } : options
    const result = await this.database.transaction('rw', this.database.meta, async () => {
      const epoch = await this.readEpochInTx()
      if (expectedEpoch !== undefined && epoch !== expectedEpoch) return
      const existing = await this.database.meta.get(key)
      const rawAI = key === 'aiConfig' ? value as AIConfig | undefined : undefined
      const previousProfiles = key === 'aiConfig' ? await this.database.meta.get(AI_PROFILES_KEY) : undefined
      const vault = key === 'aiConfig' ? await this.database.meta.get(API_KEYS_VAULT_KEY) : undefined
      const stamp = nextStamp(existing?.updatedAt, previousProfiles?.updatedAt, vault?.updatedAt)
      const aiConfig = key === 'aiConfig' ? normalizeAIConfig(rawAI) : undefined
      const row = { key, value: rawAI?.profiles ? aiConfig : value, updatedAt: stamp }
      const written = isSettingsMetaKey(key) ? normalizeSettingsMeta(row) : row
      await this.database.meta.put(written)
      if (aiConfig) {
        const profiles = aiProfilesPref(aiConfig)
        if (!sameJson(previousProfiles?.value, profiles)) {
          await this.database.meta.put({ key: AI_PROFILES_KEY, value: profiles, updatedAt: stamp })
        }
      }
      return { previous: existing, previousProfiles, writeStamp: stamp, epoch, written }
    })
    if (!result) return false
    const saved = mirrorLocalSetting(key, result.written.value, result.writeStamp, result.epoch)
    if (recordUndo === false) {
      await saved
      if (syncsMetaChanges(key)) this.notifyChanged()
      return true
    }
    const { previous, previousProfiles, writeStamp, epoch } = result
    this.stack.push({
      epoch,
      scope: 'settings', label: '设置已更新',
      undo: async () => {
        const restoredAt = await this.database.transaction('rw', this.database.meta, async () => {
          if (await this.readEpochInTx() !== epoch) return
          const latest = await this.database.meta.get(key)
          const vault = key === 'aiConfig' ? await this.database.meta.get(API_KEYS_VAULT_KEY) : undefined
          const undoStamp = nextStamp(latest?.updatedAt, writeStamp, previous?.updatedAt, vault?.updatedAt)
          if (previous) await this.database.meta.put({ ...previous, updatedAt: undoStamp })
          else if (isSyncedMetaKey(key)) await this.database.meta.put({ key, value: clearedMetaValue(key), updatedAt: undoStamp })
          else await this.database.meta.delete(key)
          if (key === 'aiConfig') {
            const profiles = await this.database.meta.get(AI_PROFILES_KEY)
            if (!profiles || profiles.updatedAt <= writeStamp) {
              const value = previousProfiles?.value ?? (previous ? aiProfilesPref(previous.value as AIConfig) : { activeProfileId: null, profiles: [] })
              await this.database.meta.put({ key: AI_PROFILES_KEY, value, updatedAt: nextStamp(undoStamp, profiles?.updatedAt) })
            }
          }
          return undoStamp
        })
        if (!restoredAt) return false
        await mirrorLocalSetting(key, previous?.value, restoredAt, epoch)
        if (syncsMetaChanges(key)) this.notifyChanged()
        return true
      }
    })
    await saved
    if (syncsMetaChanges(key)) this.notifyChanged()
    return true
  }
}

export const repository = new LedgerRepository()
