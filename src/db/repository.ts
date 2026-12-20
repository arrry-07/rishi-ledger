import type { Table } from 'dexie'
import { db, openDatabase } from './database'
import { createDemoLedger } from './demoSeed'
import { mergeLedgers } from '../domain/sync/mergeEngine'
import type { AppMetaRecord, JournalEntry, LedgerSnapshot, MediaAsset, RecurringRule, SavingsGoal, Transaction, Account, Category } from '../domain/types'

export interface DayNote { mood: number; line: string }
export const DAY_PREFIX = 'day:'

export interface UndoAction {
  label: string
  undo: () => Promise<void>
}

export class UndoStack {
  private actions: UndoAction[] = []

  push(action: UndoAction): void {
    this.actions = [...this.actions.slice(-9), action]
  }

  async pop(): Promise<UndoAction | undefined> {
    const action = this.actions.at(-1)
    if (action) this.actions = this.actions.slice(0, -1)
    if (action) await action.undo()
    return action
  }

  /** 撤销指定的那一步，即使后面又有别的改动。 */
  async undo(action: UndoAction): Promise<boolean> {
    if (!this.actions.includes(action)) return false
    this.actions = this.actions.filter((item) => item !== action)
    await action.undo()
    return true
  }

  peek(): UndoAction | undefined { return this.actions.at(-1) }
}

export const undoStack = new UndoStack()

export class LedgerRepository {
  async ready(): Promise<void> { await openDatabase() }

  private async replaceSnapshot(snapshot: LedgerSnapshot): Promise<void> {
    await db.transaction('rw', db.tables, async () => {
      await Promise.all(db.tables.map((table) => table.clear()))
      await Promise.all([
        db.accounts.bulkPut(snapshot.accounts), db.categories.bulkPut(snapshot.categories), db.transactions.bulkPut(snapshot.transactions), db.journalEntries.bulkPut(snapshot.journalEntries), db.assets.bulkPut(snapshot.assets), db.recurringRules.bulkPut(snapshot.recurringRules), db.savingsGoals.bulkPut(snapshot.savingsGoals), db.meta.bulkPut(snapshot.meta)
      ])
    })
  }

  async snapshot(): Promise<LedgerSnapshot> {
    await this.ready()
    const [accounts, categories, transactions, journalEntries, assets, recurringRules, savingsGoals, meta] = await Promise.all([
      db.accounts.toArray(), db.categories.toArray(), db.transactions.toArray(), db.journalEntries.toArray(), db.assets.toArray(), db.recurringRules.toArray(), db.savingsGoals.toArray(), db.meta.toArray()
    ])
    return { accounts, categories, transactions, journalEntries, assets, recurringRules, savingsGoals, meta }
  }

  async seedDemo(force = false): Promise<void> {
    await this.ready()
    if (!force && (await db.meta.get('demoMode'))?.value === 'cleared') return
    if (!force && (await db.transactions.count()) > 0) return
    const previous = await this.snapshot()
    const demo = createDemoLedger()
    await db.transaction('rw', db.tables, async () => {
      await Promise.all([
        db.accounts.bulkPut(demo.accounts), db.categories.bulkPut(demo.categories), db.transactions.bulkPut(demo.transactions), db.journalEntries.bulkPut(demo.journalEntries), db.recurringRules.bulkPut(demo.recurringRules), db.savingsGoals.bulkPut(demo.savingsGoals), db.meta.put({ key: 'demoMode', value: 'loaded', updatedAt: Date.now() })
      ])
    })
    undoStack.push({ label: '演示账本已载入', undo: async () => { await this.replaceSnapshot(previous) } })
  }

  /** 账户和分类是记账的前提：缺了就补默认项，已有的一律不动。 */
  async ensureBasics(): Promise<void> {
    await this.ready()
    const base = createDemoLedger()
    const [accounts, categories] = await Promise.all([db.accounts.toArray(), db.categories.toArray()])
    if (!accounts.length) await db.accounts.bulkPut(base.accounts.map((item) => ({ ...item, initialBalanceCents: 0 })))
    const names = new Set(categories.map((item) => item.name))
    const extra: Category[] = ['娱乐', '其他'].map((name, index) => ({ id: name === '娱乐' ? 'cat-fun' : 'cat-other', name, flow: 'expense', icon: '', colorToken: 'stone', monthlyBudgetCents: null, sortOrder: 11 + index, updatedAt: 0, deletedAt: null }))
    const wanted = categories.length ? extra : [...base.categories.map((item) => ({ ...item, monthlyBudgetCents: null })), ...extra]
    const missing = wanted.filter((item) => !names.has(item.name))
    if (missing.length) await db.categories.bulkPut(missing)
  }

  /** 把撤销点设在整份账本上，用于连续几步的整体替换。 */
  rememberUndo(label: string, snapshot: LedgerSnapshot): void { undoStack.push({ label, undo: async () => { await this.replaceSnapshot(snapshot) } }) }

  async clearLedger(): Promise<void> {
    await this.ready()
    const previous = await this.snapshot()
    await db.transaction('rw', db.tables, async () => {
      await Promise.all(db.tables.map((table) => table.clear()))
    })
    await db.meta.put({ key: 'demoMode', value: 'cleared', updatedAt: Date.now() })
    await this.ensureBasics()
    undoStack.push({ label: '本地账本已清空', undo: async () => { await this.replaceSnapshot(previous) } })
  }

  async mergeSnapshot(remote: Partial<LedgerSnapshot>): Promise<void> {
    const local = await this.snapshot()
    const merged = mergeLedgers(local, {
      accounts: remote.accounts ?? [],
      categories: remote.categories ?? [],
      transactions: remote.transactions ?? [],
      journalEntries: remote.journalEntries ?? [],
      // JSON 和二维码不带图片内容，没有内容的照片不入库
      assets: (remote.assets ?? []).filter((item) => item.blob instanceof Blob && item.thumbBlob instanceof Blob),
      recurringRules: remote.recurringRules ?? [],
      savingsGoals: remote.savingsGoals ?? [],
      meta: remote.meta ?? []
    }).snapshot
    await this.replaceSnapshot(merged)
    undoStack.push({ label: '同步合并已完成', undo: async () => { await this.replaceSnapshot(local) } })
  }

  async putTransaction(transaction: Transaction, undoLabel = '记录已保存'): Promise<void> {
    await this.ready()
    const previous = await db.transactions.get(transaction.id)
    await db.transactions.put(transaction)
    undoStack.push({ label: undoLabel, undo: async () => { if (previous) await db.transactions.put(previous); else await db.transactions.delete(transaction.id) } })
  }

  async putAccount(account: Account): Promise<void> {
    await this.ready()
    const previous = await db.accounts.get(account.id)
    await db.accounts.put(account)
    undoStack.push({ label: '账户已保存', undo: async () => { if (previous) await db.accounts.put(previous); else await db.accounts.delete(account.id) } })
  }

  async putCategory(category: Category): Promise<void> {
    await this.ready()
    const previous = await db.categories.get(category.id)
    await db.categories.put(category)
    undoStack.push({ label: '分类预算已保存', undo: async () => { if (previous) await db.categories.put(previous); else await db.categories.delete(category.id) } })
  }

  async putSavingsGoal(goal: SavingsGoal): Promise<void> {
    await this.ready()
    const previous = await db.savingsGoals.get(goal.id)
    await db.savingsGoals.put(goal)
    undoStack.push({ label: '存钱目标已保存', undo: async () => { if (previous) await db.savingsGoals.put(previous); else await db.savingsGoals.delete(goal.id) } })
  }

  /** 买到了：记一笔支出，同时把目标收起来，撤销时一起还原。 */
  async buyGoal(goal: SavingsGoal, transaction: Transaction): Promise<void> {
    await this.ready()
    const tables = [db.transactions, db.savingsGoals]
    await db.transaction('rw', tables, async () => { await db.transactions.put(transaction); await db.savingsGoals.put({ ...goal, boughtAt: transaction.date, updatedAt: Date.now() }) })
    undoStack.push({ label: `${goal.name}已买到`, undo: async () => { await db.transaction('rw', tables, async () => { await db.transactions.delete(transaction.id); await db.savingsGoals.put(goal) }) } })
  }

  async putRecurringRule(rule: RecurringRule): Promise<void> {
    await this.ready()
    const previous = await db.recurringRules.get(rule.id)
    await db.recurringRules.put(rule)
    undoStack.push({ label: '固定收支规则已保存', undo: async () => { if (previous) await db.recurringRules.put(previous); else await db.recurringRules.delete(rule.id) } })
  }

  async softDeleteRecurringRule(id: string): Promise<void> {
    await this.ready()
    const previous = await db.recurringRules.get(id)
    if (!previous) return
    await db.recurringRules.put({ ...previous, deletedAt: Date.now(), updatedAt: Date.now() })
    undoStack.push({ label: '固定收支规则已删除', undo: async () => { await db.recurringRules.put(previous) } })
  }

  async putJournal(journal: JournalEntry, undoLabel = '事件已保存'): Promise<void> {
    await this.ready()
    const previous = await db.journalEntries.get(journal.id)
    await db.journalEntries.put(journal)
    undoStack.push({ label: undoLabel, undo: async () => { if (previous) await db.journalEntries.put(previous); else await db.journalEntries.delete(journal.id) } })
  }

  async putAsset(asset: MediaAsset): Promise<void> {
    await this.ready()
    const previous = await db.assets.get(asset.id)
    await db.assets.put(asset)
    undoStack.push({ label: '照片已保存', undo: async () => { if (previous) await db.assets.put(previous); else await db.assets.delete(asset.id) } })
  }

  async postRecurringRule(rule: RecurringRule, transaction: Transaction, today: string): Promise<void> {
    await this.ready()
    const previousRule = { ...rule }
    const nextRule = { ...rule, lastTriggeredDate: today, updatedAt: Date.now() }
    await db.transaction('rw', [db.transactions, db.recurringRules], async () => {
      await db.transactions.put(transaction)
      await db.recurringRules.put(nextRule)
    })
    undoStack.push({ label: `${rule.title} 已入账`, undo: async () => { await db.transaction('rw', [db.transactions, db.recurringRules], async () => { await db.transactions.update(transaction.id, { deletedAt: Date.now(), updatedAt: Date.now() }); await db.recurringRules.put(previousRule) }) } })
  }

  async skipRecurringRule(rule: RecurringRule, today: string): Promise<void> {
    await this.ready()
    const previous = { ...rule }
    await db.recurringRules.put({ ...rule, lastTriggeredDate: today, updatedAt: Date.now() })
    undoStack.push({ label: `${rule.title} 已跳过`, undo: async () => { await db.recurringRules.put(previous) } })
  }

  /** 保存一条记录以及它新增、移除的照片，撤销时一起还原。 */
  private async saveWithPhotos<T extends Transaction | JournalEntry>(table: Table<T, string>, record: T, added: MediaAsset[], removedIds: string[], label: string): Promise<void> {
    await this.ready()
    const previous = await table.get(record.id as never)
    const touched = [...added.map((item) => item.id), ...removedIds]
    const before = (await db.assets.bulkGet(touched)).filter((item): item is MediaAsset => Boolean(item))
    const known = new Set(before.map((item) => item.id))
    const stamp = Date.now()
    await db.transaction('rw', [table, db.assets], async () => {
      await table.put(record)
      await db.assets.bulkPut([...added, ...before.filter((item) => removedIds.includes(item.id)).map((item) => ({ ...item, deletedAt: stamp, updatedAt: stamp }))])
    })
    undoStack.push({ label, undo: async () => {
      await db.transaction('rw', [table, db.assets], async () => {
        if (previous) await table.put(previous); else await table.delete(record.id as never)
        await db.assets.bulkDelete(touched.filter((id) => !known.has(id)))
        await db.assets.bulkPut(before)
      })
    } })
  }

  async saveTransaction(record: Transaction, added: MediaAsset[] = [], removedIds: string[] = []): Promise<void> { await this.saveWithPhotos(db.transactions, record, added, removedIds, '账目已保存') }
  async saveJournal(record: JournalEntry, added: MediaAsset[] = [], removedIds: string[] = []): Promise<void> { await this.saveWithPhotos(db.journalEntries, record, added, removedIds, '记事已保存') }

  async softDeleteAsset(id: string): Promise<void> {
    await this.ready()
    const previous = await db.assets.get(id)
    if (!previous) return
    await db.assets.put({ ...previous, deletedAt: Date.now(), updatedAt: Date.now() })
    undoStack.push({ label: '照片已移除', undo: async () => { await db.assets.put(previous) } })
  }

  async softDeleteJournal(id: string): Promise<void> {
    await this.ready()
    const previous = await db.journalEntries.get(id)
    if (!previous) return
    await db.journalEntries.put({ ...previous, deletedAt: Date.now(), updatedAt: Date.now() })
    undoStack.push({ label: '记事已删除', undo: async () => { await db.journalEntries.put(previous) } })
  }

  async putBatch(transactions: Transaction[], journals: JournalEntry[], batchId: string, assets: MediaAsset[] = []): Promise<void> {
    await this.ready()
    const known = new Set((await db.assets.bulkGet(assets.map((item) => item.id))).map((item) => item?.id))
    const fresh = assets.filter((item) => !known.has(item.id))
    await db.transaction('rw', [db.transactions, db.journalEntries, db.assets], async () => { await db.transactions.bulkPut(transactions); await db.journalEntries.bulkPut(journals); await db.assets.bulkPut(fresh) })
    undoStack.push({ label: `${transactions.length + journals.length} 条记录已保存`, undo: async () => { await db.transaction('rw', [db.transactions, db.journalEntries, db.assets], async () => { await db.assets.bulkDelete(fresh.map((item) => item.id)); await Promise.all(transactions.map((item) => db.transactions.update(item.id, { deletedAt: Date.now(), updatedAt: Date.now() }))); await Promise.all(journals.map((item) => db.journalEntries.update(item.id, { deletedAt: Date.now(), updatedAt: Date.now() }))) }) } })
    await db.meta.put({ key: `batch:${batchId}`, value: { transactionIds: transactions.map((item) => item.id), journalIds: journals.map((item) => item.id), createdAt: Date.now() }, updatedAt: Date.now() })
  }

  async revertImportBatch(batchId: string): Promise<void> {
    await this.ready()
    const meta = await db.meta.get(`batch:${batchId}`)
    const value = meta?.value as { transactionIds?: string[]; journalIds?: string[] } | undefined
    if (!value) return
    const previousTransactions = await Promise.all((value.transactionIds ?? []).map((id) => db.transactions.get(id)))
    const previousJournals = await Promise.all((value.journalIds ?? []).map((id) => db.journalEntries.get(id)))
    const stamp = Date.now()
    await db.transaction('rw', [db.transactions, db.journalEntries], async () => {
      await Promise.all((value.transactionIds ?? []).map((id) => db.transactions.update(id, { deletedAt: stamp, updatedAt: stamp })))
      await Promise.all((value.journalIds ?? []).map((id) => db.journalEntries.update(id, { deletedAt: stamp, updatedAt: stamp })))
    })
    undoStack.push({ label: '导入批次已撤销', undo: async () => { await db.transaction('rw', [db.transactions, db.journalEntries], async () => { await Promise.all(previousTransactions.filter((item): item is Transaction => Boolean(item)).map((item) => db.transactions.put(item))); await Promise.all(previousJournals.filter((item): item is JournalEntry => Boolean(item)).map((item) => db.journalEntries.put(item))) }) } })
  }

  async softDeleteTransaction(id: string): Promise<void> {
    await this.ready()
    const previous = await db.transactions.get(id)
    if (!previous) return
    const next = { ...previous, deletedAt: Date.now(), updatedAt: Date.now() }
    await db.transactions.put(next)
    undoStack.push({ label: '流水已删除', undo: async () => { await db.transactions.put(previous) } })
  }

  /** 只改传进来的那一项，心情和一句话连着改也不会互相盖掉。 */
  async patchDay(date: string, patch: Partial<DayNote>): Promise<void> {
    await this.ready()
    const key = `${DAY_PREFIX}${date}`
    const previous = await db.transaction('rw', db.meta, async () => {
      const current = await db.meta.get(key)
      await db.meta.put({ key, value: { mood: 0, line: '', ...(current?.value as Partial<DayNote> | undefined), ...patch }, updatedAt: Date.now() })
      return current
    })
    undoStack.push({ label: '这一天已更新', undo: async () => { if (previous) await db.meta.put(previous); else await db.meta.delete(key) } })
  }

  async getMeta<T>(key: string): Promise<T | undefined> { await this.ready(); return (await db.meta.get(key))?.value as T | undefined }
  async setMeta(key: string, value: unknown): Promise<void> {
    await this.ready()
    const previous = await db.meta.get(key)
    const next = { key, value, updatedAt: Date.now() }
    await db.meta.put(next)
    undoStack.push({ label: '设置已更新', undo: async () => { if (previous) await db.meta.put(previous); else await db.meta.delete(key) } })
  }
}

export const repository = new LedgerRepository()

export function recordUpdated<T extends { updatedAt: number }>(record: T): T { return { ...record, updatedAt: Date.now() } }

export type RepositoryTables = Table<Account> | Table<Category> | Table<Transaction> | Table<JournalEntry> | Table<MediaAsset> | Table<RecurringRule> | Table<SavingsGoal> | Table<AppMetaRecord>
