import { describe, expect, it } from 'vitest'
import { filterTransactions, summarizeFilteredTransactions } from '../src/domain/filter/transactionFilter'
import type { Transaction } from '../src/domain/types'

const coffee: Transaction = {
  id: 'coffee', date: '2026-12-01', time: '08:30', type: 'expense', categoryId: 'food', accountId: 'cash',
  amountCents: 1200, note: 'Coffee, hot', tags: ['日常', '拿铁'], worthy: true, assetIds: ['photo'],
  source: 'manual', updatedAt: 1, deletedAt: null
}
const trip: Transaction = {
  ...coffee, id: 'trip', date: '2026-12-31', time: '13:00', categoryId: 'travel', accountId: 'card',
  amountCents: 1600, note: '车票', tags: ['出门'], source: 'file_local', assetIds: undefined
}
const salary: Transaction = { ...coffee, id: 'salary', type: 'income', time: '09:00', amountCents: 5000, tags: [], note: '', worthy: false, assetIds: [] }
const transfer: Transaction = { ...coffee, id: 'transfer', type: 'transfer', targetAccountId: 'card', amountCents: 5000, time: '10:00', note: '', tags: [], assetIds: [] }
const deleted: Transaction = { ...coffee, id: 'deleted', deletedAt: 0 }
const items = [coffee, trip, salary, transfer, deleted]
const context = { categories: [{ id: 'food', name: '餐饮' }], accounts: [{ id: 'cash', name: '现金' }, { id: 'card', name: 'Visa 卡' }] }

describe('高级筛选', () => {
  it('取日期、金额、类型、分类、账户、标签、来源、关键词和标记条件的交集，包含端点', () => {
    expect(filterTransactions(items, {
      from: '2026-12-01', to: '2026-12-31', minCents: 1200, maxCents: 1600, types: ['expense'],
      categoryIds: ['travel', 'food'], accountIds: ['cash', 'card'], tags: ['拿铁', '出门'], sources: ['manual', 'file_local'],
      worthyOnly: true
    })).toEqual([trip, coffee])
    expect(filterTransactions(items, {
      from: coffee.date, to: coffee.date, minCents: 1200, maxCents: 1200, types: ['expense'],
      categoryIds: ['food'], accountIds: ['cash'], tags: ['日常'], sources: ['manual'],
      worthyOnly: true, hasPhotosOnly: true, keyword: '  COFFEE '
    }, context)).toEqual([coffee])
    expect(filterTransactions(items, { worthyOnly: true, hasPhotosOnly: true })).toEqual([coffee])
    expect(filterTransactions(items, { minCents: 1600, maxCents: 1200 })).toEqual([])
    expect(filterTransactions(items, { maxCents: 0 })).toEqual([])
  })

  it('搜索分类、账户和标签，转账可按任一账户匹配', () => {
    expect(filterTransactions(items, { keyword: '餐饮', types: ['expense'] }, context)).toEqual([coffee])
    expect(filterTransactions(items, { keyword: '现金', types: ['expense'] }, context)).toEqual([coffee])
    expect(filterTransactions(items, { keyword: '拿铁' })).toEqual([coffee])
    expect(filterTransactions(items, { keyword: 'VISA' }, context)).toEqual([trip, transfer])
    expect(filterTransactions(items, { accountIds: ['card'] })).toEqual([trip, transfer])
    expect(filterTransactions(items, { accountIds: ['cash'], types: ['transfer'] })).toEqual([transfer])
  })

  it('默认按日期和时间倒序，支持四种排序且保留输入顺序', () => {
    expect(filterTransactions(items, { minCents: null, types: [], tags: [], keyword: ' ' })).toEqual([trip, transfer, salary, coffee])
    expect(filterTransactions(items, { sortBy: 'date_asc' })).toEqual([coffee, salary, transfer, trip])
    expect(filterTransactions(items, { sortBy: 'amount_desc' })).toEqual([transfer, salary, trip, coffee])
    expect(filterTransactions(items, { sortBy: 'amount_asc' })).toEqual([coffee, trip, transfer, salary])
    expect(items).toEqual([coffee, trip, salary, transfer, deleted])
  })

  it('独立统计整数分，转账计入总笔数但不计入净结余', () => {
    expect(summarizeFilteredTransactions(items)).toEqual({ count: 4, incomeCents: 5000, expenseCents: 2800, transferCents: 5000, netCents: 2200 })
    expect(summarizeFilteredTransactions(filterTransactions(items, { keyword: '车票' }))).toEqual({
      count: 1, incomeCents: 0, expenseCents: 1600, transferCents: 0, netCents: -1600
    })
    expect(summarizeFilteredTransactions([])).toEqual({ count: 0, incomeCents: 0, expenseCents: 0, transferCents: 0, netCents: 0 })
  })
})
