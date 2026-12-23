import type { Account, AccountBalance, Transaction } from './types'

const WHOLE = new Intl.NumberFormat('zh-CN')
const FRACTIONAL = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function toCents(value: string | number): number {
  const cleaned = String(value).replace(/[¥￥,\s元块钱]/g, '')
  const match = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(cleaned)
  if (!match) return 0
  // 直接取十进制数字，避免 1.005 * 100 的二进制舍入误差。
  const fraction = (match[3] ?? '').padEnd(3, '0')
  const cents = Number(match[2] + fraction.slice(0, 2)) + Number(fraction[2] >= '5')
  if (!Number.isSafeInteger(cents) || !cents) return 0
  return match[1] === '-' ? -cents : cents
}

export function fromCents(cents: number): number {
  return cents / 100
}

// 编辑框不带货币符号和分组符，输入过程中保留用户原文。
export function inputCents(cents: number): string {
  return fromCents(cents).toFixed(cents % 100 ? 2 : 0)
}

export function formatCents(cents: number, showPlus = false, symbol = '¥'): string {
  const safe = Number.isFinite(cents) ? Math.round(cents) : 0
  const sign = safe < 0 ? '−' : showPlus && safe > 0 ? '+' : ''
  const formatter = safe % 100 ? FRACTIONAL : WHOLE
  return sign + symbol + formatter.format(Math.abs(safe) / 100)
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
    if (transaction.type === 'transfer' && transaction.targetAccountId) {
      const target = byAccount.get(transaction.targetAccountId)
      if (target) {
        target.balanceCents += transaction.amountCents
        target.inflowCents += transaction.amountCents
      }
    }
    if (!from) continue
    if (transaction.type === 'income') {
      from.balanceCents += transaction.amountCents
      from.inflowCents += transaction.amountCents
    } else {
      from.balanceCents -= transaction.amountCents
      from.outflowCents += transaction.amountCents
    }
  }
  return [...byAccount.values()]
}

export function initialBalanceFor(account: Account, transactions: Transaction[], actualBalanceCents: number): number {
  const [balance] = calculateAccountBalances([{ ...account, initialBalanceCents: 0, deletedAt: null }], transactions)
  return actualBalanceCents - balance.balanceCents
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
