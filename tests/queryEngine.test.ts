import { describe, expect, it } from 'vitest'
import { queryTransactions } from '../src/domain/nlp/queryEngine'
import type { Account, Category, Transaction } from '../src/domain/types'
import { parseQueryDSL } from '../src/domain/nlp/localParser'

const categories: Category[] = [{ id: 'food', name: '餐饮', flow: 'expense', icon: 'utensils', colorToken: 'coral', monthlyBudgetCents: null, sortOrder: 1, updatedAt: 1, deletedAt: null }]
const accounts: Account[] = [{ id: 'wechat', name: '微信', kind: 'wechat', initialBalanceCents: 0, includeInNetWorth: true, sortOrder: 1, updatedAt: 1, deletedAt: null }]
const transaction = (id: string, date: string, amountCents: number, worthy = false): Transaction => ({ id, date, time: '12:00', type: 'expense', amountCents, categoryId: 'food', accountId: 'wechat', note: id, tags: [], worthy, source: 'manual', updatedAt: 1, deletedAt: null })

describe('local QueryDSL engine', () => {
  it('按旧分类名查历史，忽略首尾空格和分类名里的渠道词', () => {
    const old = { ...categories[0], name: ' 微信读书 ', deletedAt: 100 }
    const dsl = parseQueryDSL('本月微信读书花了多少', new Date('2026-12-20T12:00:00'), { categoryRows: [old] })
    expect(dsl.categoryNames).toEqual(['微信读书'])
    expect(dsl.accountNames).toBeUndefined()
    const result = queryTransactions([transaction('a', '2026-12-03', 1200), { ...transaction('b', '2026-12-03', 3000), categoryId: 'other' }], dsl, [old], accounts)
    expect(result.totalCents).toBe(1200)
    const row = { ...old, name: '支付宝会员' }
    const other = parseQueryDSL('本月支付宝会员花了多少', new Date(), { categoryRows: [row] })
    expect(other.categoryNames).toEqual(['支付宝会员'])
    expect(other.accountNames).toBeUndefined()
  })

  it('filters by date and category and sums exact integer cents', () => {
    const result = queryTransactions([transaction('a', '2026-12-03', 1200), transaction('b', '2026-12-10', 3500), { ...transaction('deleted', '2026-12-10', 9999), deletedAt: 10 }], { dateRange: { from: '2026-12-01', to: '2026-12-31' }, categoryNames: ['餐饮'], aggregation: 'sum' }, categories, accounts)
    expect(result.totalCents).toBe(4700)
    expect(result.count).toBe(2)
  })

  it('returns local count for worthy queries', () => {
    const dsl = parseQueryDSL('近7天有几笔值得的花费', new Date('2026-12-20T12:00:00'))
    const result = queryTransactions([transaction('a', '2026-12-20', 1200, true), transaction('b', '2026-12-12', 3500, true)], dsl, categories, accounts)
    expect(result.count).toBe(1)
  })
})
