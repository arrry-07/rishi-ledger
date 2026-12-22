import { Inflate } from 'fflate'
import { ledgerCollections, type LedgerSnapshot } from '../types'

export const MAX_LEDGER_BYTES = 32 * 1024 * 1024
export const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024

export class LedgerSizeError extends Error {
  constructor() { super('账本超过解压上限（文字 32 MiB，含图片共 256 MiB）') }
}

/** 按块喂入压缩数据，达到上限时立即停止，避免整包展开后才检查。 */
export function inflateLedger(bytes: Uint8Array): string {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const text: string[] = []
  let size = 0
  const inflater = new Inflate((chunk, final) => {
    size += chunk.length
    if (size > MAX_LEDGER_BYTES) throw new LedgerSizeError()
    text.push(decoder.decode(chunk, { stream: !final }))
  })
  const step = 4096
  for (let start = 0; start < bytes.length; start += step) {
    inflater.push(bytes.subarray(start, start + step), start + step >= bytes.length)
  }
  return text.join('')
}

function check(valid: unknown): asserts valid {
  if (!valid) throw new Error('账本数据损坏或格式不正确，没有恢复')
}

function validDate(date: string): boolean {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false
  const parsed = new Date(date)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(date)
}

const stamp = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= 8640000000000000
const strings = (list: unknown) => Array.isArray(list) && list.every((v) => typeof v === 'string')
const cents = Number.isSafeInteger

/** 只补齐旧版没有的表。必须在写文件和进入本地合并事务之前校验整份输入。 */
export function normalizeLedger(input: Partial<LedgerSnapshot>): LedgerSnapshot {
  check(input && typeof input === 'object' && !Array.isArray(input))
  const book: LedgerSnapshot = {
    accounts: [], categories: [], transactions: [], journalEntries: [],
    recurringRules: [], savingsGoals: [], assets: [], meta: []
  }
  for (const key of ledgerCollections) {
    const rows = input[key]
    if (rows === undefined) continue
    check(Array.isArray(rows))
    const ids = new Set<string>()
    for (const row of rows) {
      check(row && typeof row.id === 'string' && row.id && !ids.has(row.id))
      check(stamp(row.updatedAt) && (row.deletedAt == null || stamp(row.deletedAt)))
      ids.add(row.id)
    }
    book[key] = rows as never
  }
  for (const row of book.transactions) {
    check(validDate(row.date) && typeof row.time === 'string' && typeof row.note === 'string')
    check(['expense', 'income', 'transfer'].includes(row.type) && cents(row.amountCents) && row.amountCents > 0)
    check(typeof row.accountId === 'string' && typeof row.categoryId === 'string' && strings(row.tags))
    check(row.assetIds === undefined || strings(row.assetIds))
  }
  for (const row of book.journalEntries) {
    check(validDate(row.date) && typeof row.title === 'string' && typeof row.body === 'string')
    check(strings(row.tags) && strings(row.assetIds) && (row.mood == null || typeof row.mood === 'string'))
  }
  for (const row of book.accounts) check(typeof row.name === 'string' && cents(row.initialBalanceCents))
  for (const row of book.categories) check(typeof row.name === 'string' && (row.monthlyBudgetCents == null || cents(row.monthlyBudgetCents)))
  for (const row of book.recurringRules) {
    check(typeof row.title === 'string' && ['expense', 'income'].includes(row.type) && cents(row.amountCents) && row.amountCents > 0)
    check(['daily', 'weekly', 'monthly'].includes(row.cadence) && Number.isInteger(row.dayOfPeriod))
  }
  for (const goal of book.savingsGoals) {
    check(typeof goal.name === 'string' && validDate(goal.deadline) && cents(goal.currentCents) && cents(goal.targetCents))
    check(Array.isArray(goal.deposits))
    const ids = new Set<string>()
    for (const item of goal.deposits) {
      check(item && typeof item.id === 'string' && item.id && !ids.has(item.id) && validDate(item.date) && cents(item.amountCents))
      check((item.updatedAt == null || stamp(item.updatedAt)) && (item.deletedAt == null || stamp(item.deletedAt)))
      ids.add(item.id)
    }
  }
  book.assets = book.assets.filter((item) => item.blob instanceof Blob && item.thumbBlob instanceof Blob)
  check(input.meta === undefined || Array.isArray(input.meta))
  for (const row of input.meta ?? []) {
    check(row && typeof row.key === 'string')
    if (row.key === 'monthlyBudgetCents') check(row.value === null || cents(row.value))
    else if (row.key.startsWith('day:')) {
      const day = row.value as { line: string; mood: number }
      check(validDate(row.key.slice(4)) && day && typeof day.line === 'string' && Number.isInteger(day.mood))
    } else continue
    check(stamp(row.updatedAt))
    book.meta.push(row)
  }
  return book
}
