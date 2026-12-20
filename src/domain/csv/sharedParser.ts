import { toCents } from '../money'
import { decodeLedgerFile, findHeaderIndex, parseCsvRows } from './encoding'
import { transactionFingerprint, type ImportedTransaction } from './deduplicator'

export interface CsvColumnMap {
  date: string[]
  time: string[]
  type: string[]
  amount: string[]
  note: string[]
  counterparty: string[]
  orderNo: string[]
  status: string[]
}

export interface CsvParseOptions {
  platform: 'wechat' | 'alipay'
  account: string
  columns: CsvColumnMap
  source: ImportedTransaction['source']
}

function indexOfColumn(header: string[], names: string[]): number {
  return header.findIndex((cell) => names.some((name) => cell.replace(/\s/g, '').includes(name)))
}

function parseDateTime(value: string): { date: string; time: string } {
  const normalized = value.replace(/[.]/g, '-').replace(/年|月/g, '-').replace(/日/g, ' ').trim()
  const match = normalized.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})\s*(\d{1,2})?:?(\d{2})?/) 
  if (!match) return { date: new Date().toISOString().slice(0, 10), time: '12:00' }
  return {
    date: `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`,
    time: `${(match[4] ?? '12').padStart(2, '0')}:${(match[5] ?? '00').padStart(2, '0')}`
  }
}

function inferType(typeValue: string, note: string): ImportedTransaction['type'] {
  if (/转账|提现|充值|还款|余额宝|信用卡|花呗/.test(`${typeValue}${note}`)) return 'transfer'
  return /收入|收款|退款|转入/.test(typeValue) ? 'income' : 'expense'
}

function inferCategory(note: string, type: ImportedTransaction['type']): string {
  if (type === 'transfer') return '内部转账'
  if (type === 'income') return /工资|生活费/.test(note) ? '生活费' : '其他收入'
  if (/餐|饭|咖啡|奶茶|外卖|火锅/.test(note)) return '餐饮'
  if (/地铁|公交|打车|出行/.test(note)) return '交通出行'
  if (/课程|书|学习|打印/.test(note)) return '学习成长'
  if (/手机|耳机|电脑/.test(note)) return '日用数码'
  return '其他'
}

export async function parseCsvWithOptions(input: string | ArrayBuffer | Uint8Array, options: CsvParseOptions): Promise<{ rows: ImportedTransaction[]; encoding: 'utf-8' | 'gb18030' }> {
  const decoded = decodeLedgerFile(input)
  const rows = parseCsvRows(decoded.text)
  const headerIndex = findHeaderIndex(rows, [...options.columns.date, ...options.columns.amount, ...options.columns.type])
  if (headerIndex < 0) return { rows: [], encoding: decoded.encoding }
  const header = rows[headerIndex]
  const indexes = {
    date: indexOfColumn(header, options.columns.date),
    time: indexOfColumn(header, options.columns.time),
    type: indexOfColumn(header, options.columns.type),
    amount: indexOfColumn(header, options.columns.amount),
    note: indexOfColumn(header, options.columns.note),
    counterparty: indexOfColumn(header, options.columns.counterparty),
    orderNo: indexOfColumn(header, options.columns.orderNo),
    status: indexOfColumn(header, options.columns.status)
  }
  const output: ImportedTransaction[] = []
  for (const row of rows.slice(headerIndex + 1)) {
    const dateValue = row[indexes.date] ?? ''
    const amountValue = row[indexes.amount] ?? ''
    const status = row[indexes.status] ?? ''
    const typeValue = row[indexes.type] ?? ''
    if (!dateValue || !amountValue || /交易关闭|已全额退款|不计收支|失败|撤销/.test(`${status}${typeValue}`)) continue
    const dateTime = parseDateTime(indexes.time >= 0 ? `${dateValue} ${row[indexes.time] ?? ''}` : dateValue)
    const numericAmount = amountValue.replace(/[¥￥,\s元]/g, '')
    if (!Number.isFinite(Number(numericAmount)) || Number(numericAmount) <= 0) continue
    const note = [row[indexes.note] ?? '', row[indexes.counterparty] ?? ''].filter(Boolean).join(' · ')
    const type = inferType(typeValue, note)
    const counterparty = row[indexes.counterparty] ?? ''
    const orderNo = indexes.orderNo >= 0 ? row[indexes.orderNo] : undefined
    const fingerprint = await transactionFingerprint({ platform: options.platform, orderNo, date: dateTime.date, time: dateTime.time, amountCents: toCents(numericAmount), counterparty, note })
    output.push({
      id: `import-${fingerprint.slice(0, 16)}`,
      platform: options.platform,
      date: dateTime.date,
      time: dateTime.time,
      type,
      amountCents: toCents(numericAmount),
      category: inferCategory(note, type),
      account: options.account,
      targetAccount: type === 'transfer' ? (options.account === '微信' ? '银行卡' : '微信') : undefined,
      note: note || '账单导入',
      counterparty,
      status,
      fingerprint,
      source: options.source
    })
  }
  return { rows: output, encoding: decoded.encoding }
}
