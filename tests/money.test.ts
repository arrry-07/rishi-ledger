import { describe, expect, it } from 'vitest'
import { calculateAccountBalances, formatCents, netWorthCents, toCents } from '../src/domain/money'
import type { Account, Transaction } from '../src/domain/types'

const accounts: Account[] = [
  { id: 'wechat', name: '微信', kind: 'wechat', initialBalanceCents: 10000, includeInNetWorth: true, sortOrder: 1, updatedAt: 1, deletedAt: null },
  { id: 'bank', name: '银行卡', kind: 'bank', initialBalanceCents: 20000, includeInNetWorth: true, sortOrder: 2, updatedAt: 1, deletedAt: null }
]

const tx = (id: string, type: Transaction['type'], amountCents: number, accountId: string, targetAccountId?: string): Transaction => ({ id, date: '2026-12-20', time: '12:00', type, amountCents, categoryId: 'cat', accountId, targetAccountId, note: id, tags: [], worthy: false, source: 'manual', updatedAt: 1, deletedAt: null })

describe('money invariants', () => {
  it('keeps cents integer and formats tabular currency', () => {
    expect(toCents('¥1,234.56')).toBe(123456)
    expect(toCents(0.1 + 0.2)).toBe(30)
    expect(formatCents(1149250)).toBe('¥11,492.50')
  })

  it('does not count an internal transfer as income or expense', () => {
    const transactions = [tx('income', 'income', 5000, 'bank'), tx('meal', 'expense', 800, 'wechat'), tx('move', 'transfer', 3000, 'bank', 'wechat')]
    const balances = calculateAccountBalances(accounts, transactions)
    expect(balances.find((item) => item.accountId === 'wechat')?.balanceCents).toBe(12200)
    expect(balances.find((item) => item.accountId === 'bank')?.balanceCents).toBe(22000)
    expect(netWorthCents(accounts, transactions)).toBe(34200)
  })
})
