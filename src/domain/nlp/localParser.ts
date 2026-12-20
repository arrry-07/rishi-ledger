import { defaultAccount, findAccounts } from './accounts'
import { findAmounts, normalizeText } from './amount'
import { splitParts, type MoneyPart } from './segment'
import type { NLPContext, ParseResult, QueryDSL, JournalDraft, TransactionDraft } from './types'

export { parseChineseNumber } from './amount'

const expenseCategories = ['餐饮', '社交聚餐', '日用数码', '学习成长', '交通出行', '居住', '娱乐', '其他']
const incomeCategories = ['生活费', '工资', '奖学金', '报销', '红包', '退款', '其他收入']

function localDate(): string {
  const now = new Date()
  const offset = now.getTimezoneOffset() * 60_000
  return new Date(now.getTime() - offset).toISOString().slice(0, 10)
}

function localTime(): string {
  return new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date())
}

function uid(prefix: string): string {
  return `${prefix}-${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`
}

function inferType(clause: string): 'income' | 'expense' {
  return /收入|收到|工资|奖学金|报销|红包|退款|赚了|进账|生活费到账/.test(clause) ? 'income' : 'expense'
}

function inferCategory(clause: string, type: 'income' | 'expense', context: NLPContext): string {
  const provided = context.categories ?? []
  const candidates = [...provided, ...(type === 'income' ? incomeCategories : expenseCategories)]
  const found = candidates.find((category) => clause.includes(category))
  if (found) return found
  if (type === 'income') {
    if (/工资|兼职/.test(clause)) return '工资'
    if (/报销/.test(clause)) return '报销'
    if (/奖学金/.test(clause)) return '奖学金'
    return provided.includes('其他收入') ? '其他收入' : '其他'
  }
  if (/早|午餐|晚餐|咖啡|奶茶|火锅|吃|饭|外卖/.test(clause)) return /朋友|聚餐|社团|同学/.test(clause) ? '社交聚餐' : '餐饮'
  if (/地铁|公交|打车|滴滴|火车|出行/.test(clause)) return '交通出行'
  if (/书|课程|学习|打印|考试/.test(clause)) return '学习成长'
  if (/手机|耳机|电脑|数码/.test(clause)) return '日用数码'
  if (/房租|水电|宿舍/.test(clause)) return '居住'
  return provided.includes('其他') ? '其他' : expenseCategories.at(-1) ?? '其他'
}

function extractTags(clause: string): string[] {
  const tags: string[] = []
  if (/朋友|同学|家人/.test(clause)) tags.push('人与人')
  if (/学习|课程|考试|读书/.test(clause)) tags.push('成长')
  if (/旅行|出发|看海|日落/.test(clause)) tags.push('远方')
  if (/值得|开心|感动|高光|难忘/.test(clause)) tags.push('值得')
  return [...new Set(tags)]
}

function parseTransfer(part: MoneyPart, context: NLPContext): TransactionDraft | null {
  if (!/转账|转给|转到|提现|充值|还款|余额宝/.test(part.text)) return null
  const mentioned = findAccounts(part.text, context.accounts).map((item) => item.name)
  const from = mentioned[0] ?? defaultAccount(context.accounts)
  const target = mentioned[1] ?? (from === '微信' ? '银行卡' : '微信')
  return { ...draftOf(part, context), type: 'transfer', category: '内部转账', account: from, targetAccount: target, note: part.note || '账户间转账', tags: ['账户整理'], worthy: false }
}

function draftOf(part: MoneyPart, context: NLPContext): TransactionDraft {
  const type = inferType(part.text)
  return {
    id: uid('tx'),
    date: context.date ?? localDate(),
    time: context.time ?? localTime(),
    type,
    amountCents: part.cents,
    category: inferCategory(part.text, type, context),
    account: part.account ?? defaultAccount(context.accounts),
    note: part.note || (type === 'income' ? '收入' : '日常消费'),
    tags: extractTags(part.text),
    worthy: part.worthy,
    source: 'local',
    check: part.check
  }
}

function isQuery(input: string): boolean {
  return /多少|几笔|合计|总共|一共|平均|比较|对比|本月花了|上月花了|支出结构|消费/.test(input) && !findAmounts(input).length
}

function dateOnly(date: Date): string {
  const offset = date.getTimezoneOffset() * 60_000
  return new Date(date.getTime() - offset).toISOString().slice(0, 10)
}

export function parseQueryDSL(input: string, now = new Date()): QueryDSL {
  const today = dateOnly(now)
  const monthStart = `${today.slice(0, 7)}-01`
  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  const lastMonthDate = new Date(now)
  lastMonthDate.setMonth(lastMonthDate.getMonth() - 1)
  const lastMonth = dateOnly(lastMonthDate)
  let dateRange = { from: monthStart, to: today }
  if (/今天/.test(input)) dateRange = { from: today, to: today }
  if (/昨天/.test(input)) dateRange = { from: dateOnly(yesterday), to: dateOnly(yesterday) }
  if (/近\s*7\s*天|最近一周/.test(input)) {
    const from = new Date(now)
    from.setDate(from.getDate() - 6)
    dateRange = { from: dateOnly(from), to: today }
  }
  if (/上月|上个月/.test(input)) {
    const start = `${lastMonth.slice(0, 7)}-01`
    const end = new Date(now.getFullYear(), now.getMonth(), 0)
    dateRange = { from: start, to: dateOnly(end) }
  }
  const flow: QueryDSL['flow'] = /收入|进账/.test(input) ? 'income' : /转账|提现|充值/.test(input) ? 'transfer' : /净结余|结余/.test(input) ? 'net' : 'expense'
  const knownCategories = expenseCategories.concat(incomeCategories).filter((category) => input.includes(category))
  const aggregation: QueryDSL['aggregation'] = /几笔|多少笔|笔数/.test(input) ? 'count' : /平均/.test(input) ? 'avg' : /对比|比较/.test(input) ? 'compare' : 'sum'
  let compareRange: QueryDSL['compareRange']
  if (aggregation === 'compare') {
    const previous = new Date(`${dateRange.from}T12:00:00`)
    const length = Math.max(1, Math.round((new Date(`${dateRange.to}T12:00:00`).getTime() - previous.getTime()) / 86_400_000) + 1)
    previous.setDate(previous.getDate() - length)
    const end = new Date(`${dateRange.from}T12:00:00`)
    end.setDate(end.getDate() - 1)
    compareRange = { from: dateOnly(previous), to: dateOnly(end) }
  }
  return {
    dateRange,
    flow,
    categoryNames: knownCategories.length ? knownCategories : undefined,
    worthyOnly: /值得|高光/.test(input) || undefined,
    aggregation,
    compareRange
  }
}

function narrativeDraft(text: string, context: NLPContext, linkedTransactionIndexes: number[]): JournalDraft {
  const clean = text.replace(/^(?:今天|刚刚|刚才)[\s，,]*/, '') || text
  return {
    id: uid('journal'),
    date: context.date ?? localDate(),
    title: clean.length > 18 ? `${clean.slice(0, 18)}…` : clean,
    body: clean,
    mood: /开心|高兴|快乐/.test(clean) ? '开心' : /平静|安静/.test(clean) ? '平静' : undefined,
    tags: extractTags(clean),
    highlight: /值得|高光|难忘|感动|开心/.test(clean),
    linkedTransactionIndexes,
    source: 'local'
  }
}

function hintFor(transactions: TransactionDraft[], journals: JournalDraft[]): string {
  if (transactions.some((item) => item.check)) return '有金额拿不准，入账前请核对'
  if (transactions.length && journals.length) return `已拆成 ${transactions.length} 笔账和 ${journals.length} 条记事`
  return transactions.length ? '金额已识别，确认后才会写入账本' : '这段话会作为一条有意义的事保存'
}

export function parseNaturalLanguage(input: string, context: NLPContext = {}): ParseResult {
  const rawText = input.trim()
  if (!rawText) return { kind: 'entry', source: 'local', rawText, transactions: [], journals: [], hint: '写下金额或一句今天发生的事' }
  const text = normalizeText(rawText)
  if (isQuery(text)) return { kind: 'query', source: 'local', rawText, transactions: [], journals: [], query: parseQueryDSL(text) }

  const transactions: TransactionDraft[] = []
  const journals: JournalDraft[] = []
  const indexes = new Map<MoneyPart, number>()
  for (const part of splitParts(text, context.accounts)) {
    if (part.kind === 'money') {
      indexes.set(part, transactions.length)
      transactions.push(parseTransfer(part, context) ?? draftOf(part, context))
      continue
    }
    const linked = part.after && indexes.get(part.after)
    if (linked !== undefined && transactions[linked].linkedJournalIndex === undefined) transactions[linked].linkedJournalIndex = journals.length
    journals.push(narrativeDraft(part.text, context, linked === undefined ? [] : [linked]))
  }
  if (!transactions.length && !journals.length) journals.push(narrativeDraft(text, context, []))
  return { kind: 'entry', source: 'local', rawText, transactions, journals, hint: hintFor(transactions, journals) }
}
