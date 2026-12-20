import type { Table } from 'dexie'
import { db, openDatabase } from './database'
import { createDemoLedger } from './demoSeed'
import { mergeLedgers } from '../domain/sync/mergeEngine'
import type { AppMetaRecord, JournalEntry, LedgerSnapshot, MediaAsset, RecurringRule, SavingsGoal, Transaction, Account, Category } from '../domain/types'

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

  async clearLedger(): Promise<void> {
    await this.ready()
    const previous = await this.snapshot()
    await db.transaction('rw', db.tables, async () => {
      await Promise.all(db.tables.map((table) => table.clear()))
    })
    await db.meta.put({ key: 'demoMode', value: 'cleared', updatedAt: Date.now() })
    undoStack.push({ label: '本地账本已清空', undo: async () => { await this.replaceSnapshot(previous) } })
  }

  async mergeSnapshot(remote: Partial<LedgerSnapshot>): Promise<void> {
    const local = await this.snapshot()
    const merged = mergeLedgers(local, {
      accounts: remote.accounts ?? [],
      categories: remote.categories ?? [],
      transactions: remote.transactions ?? [],
      journalEntries: remote.journalEntries ?? [],
      assets: remote.assets ?? [],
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

  async putBatch(transactions: Transaction[], journals: JournalEntry[], batchId: string): Promise<void> {
    await this.ready()
    await db.transaction('rw', [db.transactions, db.journalEntries], async () => { await db.transactions.bulkPut(transactions); await db.journalEntries.bulkPut(journals) })
    undoStack.push({ label: `${transactions.length + journals.length} 条记录已保存`, undo: async () => { await db.transaction('rw', [db.transactions, db.journalEntries], async () => { await Promise.all(transactions.map((item) => db.transactions.update(item.id, { deletedAt: Date.now(), updatedAt: Date.now() }))); await Promise.all(journals.map((item) => db.journalEntries.update(item.id, { deletedAt: Date.now(), updatedAt: Date.now() }))) }) } })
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
