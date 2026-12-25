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

// 旧版取从左到右第一个包含列名的表头，支付宝的商户订单号也可能命中。
function legacyColumn(header: string[], names: string[]): number {
  return header.findIndex((cell) => names.some((name) => cell.replace(/\s/g, '').includes(name)))
}

function indexOfColumn(header: string[], names: string[]): number {
  const cells = header.map((cell) => cell.replace(/\s/g, ''))
  for (const name of names) {
    const exact = cells.indexOf(name)
    if (exact >= 0) return exact
  }
  return legacyColumn(header, names)
}

function parseDateTime(value: string): { date: string; time: string; seconds: string } | null {
  const normalized = value.replace(/[.]/g, '-').replace(/年|月/g, '-').replace(/日/g, ' ').trim()
  const match = normalized.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/)
  if (!match || Number(match[4]) > 23 || Number(match[5]) > 59 || Number(match[6]) > 59) return null
  const date = `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`
  const parsed = new Date(date)
  if (!Number.isFinite(parsed.getTime()) || !parsed.toISOString().startsWith(date)) return null
  return {
    date,
    seconds: match[6] ?? '00',
    time: `${(match[4] ?? '12').padStart(2, '0')}:${(match[5] ?? '00').padStart(2, '0')}`
  }
}

function inferType(typeValue: string, note: string): ImportedTransaction['type'] {
  if (/手续费|服务费/.test(note)) return 'expense'
  if (/退款/.test(typeValue)) return 'income'
  if (/收益/.test(note)) return 'income'
  if (/零钱(?:通)?(?:提现|充值|转入|转出|申购|赎回)|微信提现|余额提现|支付宝提现|提现(?:到|至|[-—\s]*)[^，,；;]*银行|(?:余额宝|余利宝).{0,8}(?:转入|转出|自动转|申购|赎回)|(?:转入|转出|申购|赎回).{0,8}(?:余额宝|余利宝)|(?:信用卡|花呗).{0,8}还款|内部转账|本人.{0,8}(?:互转|划转)|小荷包.{0,8}(?:自动攒|转出)|(?:银行卡|余额)充值/.test(note)
    || /转账|提现|充值/.test(typeValue)) return 'transfer'
  return /收入|收款|退款|转入/.test(typeValue) ? 'income' : 'expense'
}

function inferTargetAccount(note: string, type: ImportedTransaction['type']) {
  if (type !== 'transfer') return undefined
  return /(?:零钱(?:通)?提现|微信提现|余额提现|支付宝提现|提现(?:到|至|[-—\s]*)[^，,；;]*银行|银行卡充值|(?:零钱|支付宝余额|账户余额|钱包|余额)充值)/.test(note)
    ? '银行卡' : undefined
}

// 只用来识别历史导入记录。旧版不读交易分类，交易时间只取到分钟，退款也可能被判为转账。
function legacyReader(header: string[], { columns, platform }: CsvParseOptions) {
  const date = legacyColumn(header, columns.date)
  const amount = legacyColumn(header, columns.amount)
  const type = legacyColumn(header, columns.type)
  const status = legacyColumn(header, columns.status)
  const noteColumn = legacyColumn(header, columns.note)
  const party = legacyColumn(header, columns.counterparty)
  const order = legacyColumn(header, platform === 'alipay' ? ['交易号', '订单号'] : columns.orderNo)
  return async (row: string[]) => {
    const typeValue = row[type] ?? ''
    const numeric = Number(row[amount]?.replace(/[¥￥,\s元]/g, ''))
    if (!Number.isFinite(numeric) || numeric <= 0 || /交易关闭|已全额退款|不计收支|失败|撤销/.test((row[status] ?? '') + typeValue)) return
    const normalized = row[date]?.replace(/[.]/g, '-').replace(/年|月/g, '-').replace(/日/g, ' ').trim()
    const match = normalized?.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})\s*(\d{1,2})?:?(\d{2})?/)
    if (!match) return
    const counterparty = row[party] ?? ''
    const note = [row[noteColumn], counterparty].filter(Boolean).join(' · ')
    const legacyType: ImportedTransaction['type'] = /转账|提现|充值|还款|余额宝|信用卡|花呗/.test(typeValue + note)
      ? 'transfer' : /收入|收款|退款|转入/.test(typeValue) ? 'income' : 'expense'
    const legacyFingerprint = await transactionFingerprint({
      platform, orderNo: row[order], counterparty, note, amountCents: Math.round(numeric * 100),
      date: `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`,
      time: `${(match[4] ?? '12').padStart(2, '0')}:${match[5] ?? '00'}`
    })
    return { legacyFingerprint, legacyType }
  }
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
  return parseStandardBillRows(parseCsvRows(decoded.text), decoded.encoding, options)
}

export function detectStandardBillPlatform(rows: string[][], filename = ''): 'wechat' | 'alipay' | undefined {
  const headerIndex = rows.slice(0, 100).findIndex((row) =>
    row.some((cell) => /^(?:交易时间|交易创建时间|付款时间)$/.test(cell.replace(/\s/g, '')))
  )
  const preamble = (headerIndex >= 0 ? rows.slice(0, headerIndex) : rows.slice(0, 20)).flat().join(' ')
  const header = headerIndex >= 0 ? rows[headerIndex].map((cell) => cell.replace(/\s/g, '')) : []
  const alipayTitle = /支付宝/.test(preamble)
  const wechatTitle = /微信支付|微信账单/.test(preamble)
  if (alipayTitle && !wechatTitle) return 'alipay'
  if (wechatTitle && !alipayTitle) return 'wechat'
  const alipayMarkers = ['交易订单号', '交易号', '对方账号', '交易分类', '商品说明', '商品名称', '收/付款方式', '交易创建时间']
  const wechatMarkers = ['交易单号', '当前状态', '支付方式']
  const alipayScore = alipayMarkers.filter((cell) => header.includes(cell)).length
  const wechatScore = wechatMarkers.filter((cell) => header.includes(cell)).length
    + (header.includes('商品') && !header.includes('商品说明') && !header.includes('商品名称') ? 1 : 0)
  if (alipayScore > wechatScore && alipayScore >= 1) return 'alipay'
  if (wechatScore > alipayScore && wechatScore >= 1) return 'wechat'
  if (/alipay|支付宝|cashbook/i.test(filename) && !/wechat|weixin|微信/i.test(filename)) return 'alipay'
  if (/wechat|weixin|微信/i.test(filename) && !/alipay|支付宝/i.test(filename)) return 'wechat'
  return undefined
}

export async function parseStandardBillRows(rows: string[][], encoding: 'utf-8' | 'gb18030', options: CsvParseOptions) {
  const headerIndex = findHeaderIndex(rows, [...options.columns.date, ...options.columns.amount, ...options.columns.type])
  if (!rows.length) throw new Error('文件为空，请选择账单 CSV 文件。')
  if (headerIndex < 0) throw new Error('找不到账单表头，请选择微信或支付宝导出的 CSV 文件，需包含交易时间、收支和金额。')
  const title = rows.slice(0, headerIndex).flat().join(' ')
  const detected = detectStandardBillPlatform(rows)
  if (options.platform === 'wechat' && (/支付宝.*(交易|账单)/.test(title) || detected === 'alipay')) throw new Error('这是支付宝账单，请切换到支付宝后再选择文件。')
  if (options.platform === 'alipay' && (/微信支付.*(交易|账单)/.test(title) || detected === 'wechat')) throw new Error('这是微信账单，请切换到微信后再选择文件。')
  const header = rows[headerIndex]
  const indexes = {
    date: indexOfColumn(header, options.columns.date),
    time: indexOfColumn(header, options.columns.time),
    type: indexOfColumn(header, options.columns.type),
    amount: indexOfColumn(header, options.columns.amount),
    note: indexOfColumn(header, options.columns.note),
    kind: indexOfColumn(header, ['交易类型', '交易分类']),
    counterparty: indexOfColumn(header, options.columns.counterparty),
    orderNo: indexOfColumn(header, options.columns.orderNo),
    status: indexOfColumn(header, options.columns.status)
  }
  const missing = [indexes.date < 0 && '交易时间', indexes.type < 0 && '收支', indexes.amount < 0 && '金额'].filter(Boolean)
  if (missing.length) throw new Error(`账单表头缺少${missing.join('、')}列。`)
  const readLegacy = legacyReader(header, options)
  // 指纹一起算，不逐行等：每行要算两次，几百笔就是几百次往返
  const pending: Array<Promise<ImportedTransaction>> = []
  for (const row of rows.slice(headerIndex + 1)) {
    const dateValue = row[indexes.date] ?? ''
    const amountValue = row[indexes.amount] ?? ''
    const status = row[indexes.status] ?? ''
    const typeValue = row[indexes.type] ?? ''
    if (!dateValue || !amountValue || /交易关闭|已全额退款|不计收支|失败|撤销/.test(`${status}${typeValue}`)) continue
    const kind = row[indexes.kind] ?? ''
    if (!typeValue || typeValue === '/' || typeValue === '-') continue
    const dateTime = parseDateTime(indexes.time >= 0 && indexes.time !== indexes.date ? `${dateValue} ${row[indexes.time] ?? ''}` : dateValue)
    const numericAmount = amountValue.replace(/[¥￥,\s元]/g, '')
    if (!/^\+?\d+(?:\.\d{1,2})?$/.test(numericAmount)) throw new Error('交易金额无效，请检查账单的金额列。')
    const amountCents = toCents(numericAmount)
    if (!amountCents) {
      if (Number(numericAmount) > 0) throw new Error('交易金额过大。')
      continue
    }
    if (!dateTime) throw new Error('交易日期无效，请检查账单的交易时间列。')
    const note = [row[indexes.note] ?? '', row[indexes.counterparty] ?? ''].filter(Boolean).join(' · ')
    const refund = /退款/.test(typeValue) || (typeValue === '收入' && /退款/.test(kind + status))
    const type = refund ? 'income' : inferType(typeValue, kind + note)
    const counterparty = row[indexes.counterparty] ?? ''
    const orderNo = indexes.orderNo >= 0 ? row[indexes.orderNo] : undefined
    const original = { platform: options.platform, orderNo, date: dateTime.date, time: dateTime.time, amountCents, counterparty, note }
    const hashes = Promise.all([transactionFingerprint({
      ...original, time: `${dateTime.time}:${dateTime.seconds}`, platform: refund ? `${options.platform}:refund` : options.platform
    }), readLegacy(row)])
    pending.push(hashes.then(([fingerprint, legacy]) => ({
      id: `import-${fingerprint.slice(0, 16)}`,
      platform: options.platform,
      date: dateTime.date,
      time: dateTime.time,
      type,
      amountCents,
      category: inferCategory(note, type),
      account: options.account,
      targetAccount: inferTargetAccount(note, type),
      note: note || '账单导入',
      counterparty,
      status,
      fingerprint,
      ...legacy,
      legacyMatchesTime: refund && Boolean(orderNo),
      source: options.source
    })))
  }
  const output = await Promise.all(pending)
  if (!output.length) throw new Error('没有可导入的交易，请检查金额和交易状态，已关闭或撤销的交易会跳过。')
  return { rows: output, encoding }
}
