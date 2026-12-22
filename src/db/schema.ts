import Dexie, { type Table } from 'dexie'
import type { Account, AppMetaRecord, Category, JournalEntry, MediaAsset, RecurringRule, SavingsGoal, Transaction } from '../domain/types'

export const SCHEMA_VERSION = 3

export class FolioDB extends Dexie {
  accounts!: Table<Account, string>
  categories!: Table<Category, string>
  transactions!: Table<Transaction, string>
  journalEntries!: Table<JournalEntry, string>
  assets!: Table<MediaAsset, string>
  recurringRules!: Table<RecurringRule, string>
  savingsGoals!: Table<SavingsGoal, string>
  drafts!: Table<{ key: string; value: unknown }, string>
  meta!: Table<AppMetaRecord, string>

  constructor(name = 'folio-db') {
    super(name)
    this.version(1).stores({
      accounts: 'id, kind, updatedAt, deletedAt',
      categories: 'id, flow, updatedAt, deletedAt',
      transactions: 'id, date, type, accountId, categoryId, updatedAt, deletedAt, fingerprint, importBatchId',
      journalEntries: 'id, date, updatedAt, deletedAt',
      assets: 'id, sha256, createdAt, deletedAt',
      recurringRules: 'id, cadence, updatedAt, deletedAt',
      savingsGoals: 'id, deadline, updatedAt, deletedAt',
      meta: 'key, updatedAt'
    })
    this.version(2).stores({
      accounts: 'id, kind, updatedAt, deletedAt',
      categories: 'id, flow, updatedAt, deletedAt',
      transactions: 'id, date, type, accountId, categoryId, updatedAt, deletedAt, fingerprint, importBatchId',
      journalEntries: 'id, date, updatedAt, deletedAt',
      assets: 'id, sha256, createdAt, deletedAt',
      recurringRules: 'id, cadence, updatedAt, deletedAt',
      savingsGoals: 'id, deadline, updatedAt, deletedAt',
      meta: 'key, updatedAt'
    }).upgrade(async (tx) => {
      const meta = tx.table<AppMetaRecord, string>('meta')
      await meta.put({ key: 'schemaVersion', value: SCHEMA_VERSION, updatedAt: Date.now() })
    })
    // 只在本机保存，永远不属于 LedgerSnapshot。
    this.version(SCHEMA_VERSION).stores({ drafts: 'key' })
  }
}
