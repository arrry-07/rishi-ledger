import type { Account, Category, FlowType, Transaction } from '../types'

export interface CsvExportContext {
  categories: readonly Pick<Category, 'id' | 'name'>[]
  accounts: readonly Pick<Account, 'id' | 'name'>[]
}

export interface CsvExportOptions {
  includeDeleted?: boolean
}

const HEADERS = ['日期', '时间', '类型', '金额（元）', '分类', '账户', '转入账户', '备注', '标签', '值得的花费', '来源', '单号指纹']
const FLOW_LABELS: Record<FlowType, string> = { expense: '支出', income: '收入', transfer: '转账' }

function csvField(value: string): string {
  // 先加文本前缀，再处理 CSV 引号。仅用引号包字段仍会被表格软件当成公式。
  const safe = /^[\t\r\n]|^\s*[=+\-@＝＋－＠]/.test(value) ? `'${value}` : value
  return /[",\r\n\t]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

function decimalCents(cents: number): string {
  const digits = String(Math.abs(cents)).padStart(3, '0')
  return `${cents < 0 ? '-' : ''}${digits.slice(0, -2)}.${digits.slice(-2)}`
}

/** 不含 BOM 的 CSV 文本。导出到文件时使用 exportTransactionsCsv。 */
export function transactionsToCsvString(transactions: readonly Transaction[], context: CsvExportContext, options: CsvExportOptions = {}): string {
  const categoryNames = new Map(context.categories.map(({ id, name }) => [id, name]))
  const accountNames = new Map(context.accounts.map(({ id, name }) => [id, name]))
  const rows = [HEADERS.join(',')]
  for (const item of transactions) {
    if (!options.includeDeleted && item.deletedAt != null) continue
    const target = item.type === 'transfer' ? item.targetAccountId ?? '' : ''
    rows.push([
      item.date, item.time, FLOW_LABELS[item.type], decimalCents(item.amountCents),
      categoryNames.get(item.categoryId) ?? item.categoryId,
      accountNames.get(item.accountId) ?? item.accountId,
      accountNames.get(target) ?? target,
      item.note, item.tags.join('、'), item.worthy ? '是' : '否', item.source, item.fingerprint ?? ''
    ].map(csvField).join(','))
  }
  return rows.join('\r\n') + '\r\n'
}

export function exportTransactionsCsv(transactions: readonly Transaction[], context: CsvExportContext, options?: CsvExportOptions): Blob {
  return new Blob(['\uFEFF', transactionsToCsvString(transactions, context, options)], { type: 'text/csv;charset=utf-8' })
}
