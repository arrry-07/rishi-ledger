import type { Account, AccountBalance, Transaction } from './types'

const CURRENCY_FORMATTER = new Intl.NumberFormat('zh-CN', {
  style: 'currency',
  currency: 'CNY',
  currencyDisplay: 'narrowSymbol',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
})

export function toCents(value: string | number): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 0
    return Math.round(value * 100)
  }
  const cleaned = value.replace(/[¥￥,\s元块钱]/g, '').trim()
  if (!cleaned) return 0
  const parsed = Number(cleaned)
  return Number.isFinite(parsed) ? Math.round(parsed * 100) : 0
}

export function fromCents(cents: number): number {
  return cents / 100
}

export function formatCents(cents: number, showPlus = false): string {
  const safe = Number.isFinite(cents) ? Math.round(cents) : 0
  const formatted = CURRENCY_FORMATTER.format(Math.abs(safe) / 100)
  if (safe < 0) return `-${formatted}`
  if (showPlus && safe > 0) return `+${formatted}`
  return formatted
}

export function formatSignedCents(cents: number): string {
  return formatCents(cents, true)
}

export function sumCents(values: Iterable<number>): number {
  let total = 0
  for (const value of values) total += Math.round(value)
  return total
}

export function transactionNetCents(transaction: Pick<Transaction, 'type' | 'amountCents'>): number {
  if (transaction.type === 'income') return Math.abs(transaction.amountCents)
  if (transaction.type === 'expense') return -Math.abs(transaction.amountCents)
  return 0
}

export function calculateAccountBalances(accounts: Account[], transactions: Transaction[]): AccountBalance[] {
  const byAccount = new Map<string, AccountBalance>()
  for (const account of accounts.filter((item) => !item.deletedAt)) {
    byAccount.set(account.id, {
      accountId: account.id,
      balanceCents: account.initialBalanceCents,
      inflowCents: 0,
      outflowCents: 0
    })
  }
  for (const transaction of transactions.filter((item) => !item.deletedAt)) {
    const from = byAccount.get(transaction.accountId)
    if (!from) continue
    if (transaction.type === 'income') {
      from.balanceCents += transaction.amountCents
      from.inflowCents += transaction.amountCents
    } else if (transaction.type === 'expense') {
      from.balanceCents -= transaction.amountCents
      from.outflowCents += transaction.amountCents
    } else {
      from.balanceCents -= transaction.amountCents
      from.outflowCents += transaction.amountCents
      const target = transaction.targetAccountId ? byAccount.get(transaction.targetAccountId) : undefined
      if (target) {
        target.balanceCents += transaction.amountCents
        target.inflowCents += transaction.amountCents
      }
    }
  }
  return [...byAccount.values()]
}

export function netWorthCents(accounts: Account[], transactions: Transaction[]): number {
  const balances = calculateAccountBalances(accounts, transactions)
  const included = new Set(accounts.filter((account) => account.includeInNetWorth && !account.deletedAt).map((account) => account.id))
  return sumCents(balances.filter((balance) => included.has(balance.accountId)).map((balance) => balance.balanceCents))
}

export function monthKey(date: string): string {
  return date.slice(0, 7)
}

export function dateLabel(date: string): string {
  const parsed = new Date(`${date}T12:00:00`)
  return new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' }).format(parsed)
}
