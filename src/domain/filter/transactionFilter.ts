import type { Account, Category, FlowType, RecordSource, Transaction } from '../types'

export interface TransactionFilter {
  from?: string
  to?: string
  types?: FlowType[]
  categoryIds?: string[]
  accountIds?: string[]
  minCents?: number | null
  maxCents?: number | null
  tags?: string[]
  keyword?: string
  worthyOnly?: boolean
  hasPhotosOnly?: boolean
  sources?: RecordSource[]
  sortBy?: 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc'
}

export interface TransactionFilterContext {
  accounts?: readonly Pick<Account, 'id' | 'name'>[]
  categories?: readonly Pick<Category, 'id' | 'name'>[]
}

export interface FilteredTransactionSummary {
  count: number
  incomeCents: number
  expenseCents: number
  transferCents: number
  netCents: number
}

function oldestFirst(a: Transaction, b: Transaction): number {
  return a.date.localeCompare(b.date) || a.time.localeCompare(b.time)
}

function newestFirst(a: Transaction, b: Transaction): number {
  return oldestFirst(b, a)
}

const SORT: Record<NonNullable<TransactionFilter['sortBy']>, (a: Transaction, b: Transaction) => number> = {
  date_desc: newestFirst,
  date_asc: oldestFirst,
  amount_desc: (a, b) => b.amountCents - a.amountCents || newestFirst(a, b),
  amount_asc: (a, b) => a.amountCents - b.amountCents || newestFirst(a, b)
}

/** 条件之间取交集。同一多选条件内任意一项命中即可，账户同时检查转出和转入。 */
export function filterTransactions(transactions: readonly Transaction[], filter: TransactionFilter, context?: TransactionFilterContext): Transaction[] {
  const keyword = filter.keyword?.trim().toLowerCase()
  const categoryNames = new Map(keyword ? context?.categories?.map(({ id, name }) => [id, name]) : undefined)
  const accountNames = new Map(keyword ? context?.accounts?.map(({ id, name }) => [id, name]) : undefined)

  return transactions.filter((item) => {
    if (item.deletedAt != null) return false
    if (filter.from && item.date < filter.from) return false
    if (filter.to && item.date > filter.to) return false
    if (filter.types?.length && !filter.types.includes(item.type)) return false
    if (filter.categoryIds?.length && !filter.categoryIds.includes(item.categoryId)) return false
    const target = item.type === 'transfer' ? item.targetAccountId : undefined
    if (filter.accountIds?.length && !filter.accountIds.includes(item.accountId) && (!target || !filter.accountIds.includes(target))) return false
    if (filter.minCents != null && item.amountCents < filter.minCents) return false
    if (filter.maxCents != null && item.amountCents > filter.maxCents) return false
    if (filter.tags?.length && !filter.tags.some((tag) => item.tags.includes(tag))) return false
    if (filter.worthyOnly && !item.worthy) return false
    if (filter.hasPhotosOnly && !item.assetIds?.length) return false
    if (filter.sources?.length && !filter.sources.includes(item.source)) return false
    if (!keyword) return true

    return [item.note, categoryNames.get(item.categoryId), accountNames.get(item.accountId),
      target ? accountNames.get(target) : undefined, ...item.tags]
      .some((value) => value?.toLowerCase().includes(keyword))
  }).sort(SORT[filter.sortBy ?? 'date_desc'])
}

export function summarizeFilteredTransactions(transactions: readonly Transaction[]): FilteredTransactionSummary {
  const totals: Record<FlowType, number> = { income: 0, expense: 0, transfer: 0 }
  let count = 0
  for (const item of transactions) {
    if (item.deletedAt != null) continue
    totals[item.type] += item.amountCents
    count += 1
  }
  return {
    count, incomeCents: totals.income, expenseCents: totals.expense, transferCents: totals.transfer,
    netCents: totals.income - totals.expense
  }
}
