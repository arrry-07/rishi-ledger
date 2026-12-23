import { sumCents } from '../money'
import type { Transaction, Category, Account, DateRange } from '../types'
import type { QueryDSL } from './types'

export interface QueryMatch {
  transaction: Transaction
  category?: Category
  account?: Account
}

export interface QueryResult {
  totalCents: number
  count: number
  averageCents: number
  matches: QueryMatch[]
  compareTotalCents?: number
  deltaCents?: number
}

function inRange(date: string, range?: DateRange): boolean {
  if (!range) return true
  return date >= range.from && date <= range.to
}

function runFilter(transactions: Transaction[], dsl: QueryDSL, categories: Category[], accounts: Account[]): QueryMatch[] {
  const categoryById = new Map(categories.map((item) => [item.id, item]))
  const accountById = new Map(accounts.map((item) => [item.id, item]))
  return transactions
    .filter((transaction) => !transaction.deletedAt)
    .filter((transaction) => inRange(transaction.date, dsl.dateRange))
    .filter((transaction) => dsl.flow === undefined || dsl.flow === 'net' || transaction.type === dsl.flow)
    .filter((transaction) => !dsl.worthyOnly || transaction.worthy)
    .map((transaction) => ({ transaction, category: categoryById.get(transaction.categoryId), account: accountById.get(transaction.accountId) }))
    .filter(({ category }) => !dsl.categoryNames?.length || Boolean(category && dsl.categoryNames.some(name => name.trim() === category.name.trim())))
    .filter(({ account }) => !dsl.accountNames?.length || Boolean(account && dsl.accountNames.some(name => name.trim() === account.name.trim())))
}

function aggregate(matches: QueryMatch[], flow: QueryDSL['flow']): number {
  return sumCents(matches.map(({ transaction }) => {
    if (flow === 'net') return transaction.type === 'income' ? transaction.amountCents : transaction.type === 'expense' ? -transaction.amountCents : 0
    return transaction.amountCents
  }))
}

export function queryTransactions(transactions: Transaction[], dsl: QueryDSL, categories: Category[] = [], accounts: Account[] = []): QueryResult {
  const matches = runFilter(transactions, dsl, categories, accounts)
  const totalCents = aggregate(matches, dsl.flow)
  let compareTotalCents: number | undefined
  if (dsl.compareRange) compareTotalCents = aggregate(runFilter(transactions, { ...dsl, dateRange: dsl.compareRange, aggregation: 'sum' }, categories, accounts), dsl.flow)
  const divisor = dsl.perDay && dsl.dateRange ? Math.round((Date.parse(dsl.dateRange.to) - Date.parse(dsl.dateRange.from)) / 86_400_000) + 1 : matches.length
  return {
    totalCents,
    count: matches.length,
    averageCents: divisor ? Math.round(totalCents / divisor) : 0,
    matches,
    compareTotalCents,
    deltaCents: compareTotalCents === undefined ? undefined : totalCents - compareTotalCents
  }
}
