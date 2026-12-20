import { describe, expect, it } from 'vitest'
import { mergeLedgers } from '../src/domain/sync/mergeEngine'
import type { LedgerSnapshot, Transaction } from '../src/domain/types'

const empty = (): LedgerSnapshot => ({ accounts: [], categories: [], transactions: [], journalEntries: [], assets: [], recurringRules: [], savingsGoals: [], meta: [] })
const tx = (updatedAt: number, deletedAt: number | null, note: string): Transaction => ({ id: 'same', date: '2026-12-20', time: '10:00', type: 'expense', amountCents: 100, categoryId: 'c', accountId: 'a', note, tags: [], worthy: false, source: 'manual', updatedAt, deletedAt })

describe('LWW sync merge', () => {
  it('takes the newest record and preserves a newer tombstone', () => {
    const local = empty(); local.transactions = [tx(10, null, 'local')]
    const remote = empty(); remote.transactions = [tx(11, 11, 'deleted on phone')]
    const result = mergeLedgers(local, remote)
    expect(result.snapshot.transactions[0].deletedAt).toBe(11)
    expect(result.stats.transactions.deleted).toBe(1)
  })

  it('does not let a stale live record resurrect a deleted record', () => {
    const local = empty(); local.transactions = [tx(12, 12, 'deleted')]
    const remote = empty(); remote.transactions = [tx(8, null, 'stale live')]
    const result = mergeLedgers(local, remote)
    expect(result.snapshot.transactions[0].deletedAt).toBe(12)
    expect(result.snapshot.transactions[0].note).toBe('deleted')
  })

  it('prefers tombstone on equal updatedAt in either direction', () => {
    const live = empty(); live.transactions = [tx(20, null, 'live')]
    const dead = empty(); dead.transactions = [tx(20, 20, 'dead')]
    expect(mergeLedgers(live, dead).snapshot.transactions[0].deletedAt).toBe(20)
    expect(mergeLedgers(dead, live).snapshot.transactions[0].deletedAt).toBe(20)
  })
})
