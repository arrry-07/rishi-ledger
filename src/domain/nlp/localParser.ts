import { toCents } from '../money'
import type { NLPContext, ParseResult, QueryDSL, JournalDraft, TransactionDraft } from './types'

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

export function parseChineseNumber(input: string): number | null {
  if (/^\d+(?:\.\d+)?$/.test(input)) return Number(input)
  const digits: Record<string, number> = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }
  const units: Record<string, number> = { 十: 10, 百: 100, 千: 1000, 万: 10000 }
  let total = 0
  let section = 0
  let number = 0
  let seen = false
  for (const char of input) {
    if (char in digits) {
      number = digits[char]
      seen = true
      continue
    }
    const unit = units[char]
    if (!unit) return null
    seen = true
    if (unit === 10000) {
      section = (section + number) * unit
      total += section
      section = 0
      number = 0
    } else {
      section += (number || 1) * unit
      number = 0
    }
  }
  return seen ? total + section + number : null
}

function uid(prefix: string): string {
  return `${prefix}-${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`
}

function splitClauses(input: string): string[] {
  return input
    .replace(/[。；;]/g, '\n')
    .split(/[\n]/)
    .flatMap((segment) => {
      const pieces = segment.split(/[，,]/)
      const clauses: string[] = []
      let current = ''
      for (const piece of pieces) {
        const trimmed = piece.trim()
        if (!trimmed) continue
        if (current && extractAmount(current) && extractAmount(trimmed)) {
          clauses.push(current.trim())
          current = trimmed
        } else {
          current = current ? `${current}，${trimmed}` : trimmed
        }
      }
      if (current.trim()) clauses.push(current.trim())
      return clauses
    })
    .filter(Boolean)
}

function extractAmount(clause: string): { amountCents: number; raw: string } | null {
  const match = clause.match(/(?:¥|￥)?\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?|[零一二两三四五六七八九十百千万]+)\s*(?:元|块|块钱|RMB)?/i)
  if (!match) return null
  const raw = match[1].replace(/,/g, '')
  const numeric = parseChineseNumber(raw)
  if (numeric === null || numeric <= 0) return null
  return { amountCents: toCents(numeric), raw: match[0] }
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

function inferAccount(clause: string, context: NLPContext): string {
  const accounts = context.accounts ?? ['微信', '支付宝', '银行卡', '现金']
  return accounts.find((account) => clause.includes(account)) ?? ['微信', '支付宝', '银行卡', '现金'].find((account) => accounts.includes(account)) ?? accounts[0] ?? '现金'
}

function extractTags(clause: string): string[] {
  const tags: string[] = []
  if (/朋友|同学|家人/.test(clause)) tags.push('人与人')
  if (/学习|课程|考试|读书/.test(clause)) tags.push('成长')
  if (/旅行|出发|看海|日落/.test(clause)) tags.push('远方')
  if (/值得|开心|感动|高光|难忘/.test(clause)) tags.push('值得')
  return [...new Set(tags)]
}

function cleanNote(clause: string, amountRaw?: string): string {
  return clause
    .replace(amountRaw ?? '', '')
    .replace(/用(?:微信|支付宝|银行卡|现金)(?:付|支付|付款)?/g, '')
    .replace(/^(今天|昨天|刚刚|早上|中午|晚上|我|花了|支出|消费|买了|支付|付了|收到|收入|记一笔|记账)\s*/g, '')
    .replace(/(花了|消费|支付|付了|收入|收到)\s*$/g, '')
    .replace(/[，,]{2,}/g, '，')
    .replace(/[，,]\s*$/g, '')
    .trim()
}

function parseTransfer(clause: string, context: NLPContext): TransactionDraft | null {
  const amount = extractAmount(clause)
  if (!amount || !/转账|转给|转到|提现|充值|还款|余额宝/.test(clause)) return null
  const accounts = context.accounts ?? ['微信', '支付宝', '银行卡', '现金']
  const mentioned = accounts.filter((account) => clause.includes(account))
  const from = mentioned[0] ?? accounts[0] ?? '现金'
  const target = mentioned[1] ?? (from === '微信' ? '银行卡' : '微信')
  return {
    id: uid('tx'),
    date: context.date ?? localDate(),
    time: context.time ?? localTime(),
    type: 'transfer',
    amountCents: amount.amountCents,
    category: '内部转账',
    account: from,
    targetAccount: target,
    note: cleanNote(clause, amount.raw) || '账户间转账',
    tags: ['账户整理'],
    worthy: false,
    source: 'local'
  }
}

function isQuery(input: string): boolean {
  return /多少|几笔|合计|总共|一共|平均|比较|对比|本月花了|上月花了|支出结构|消费/.test(input) && !extractAmount(input)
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

function narrativeDraft(clause: string, context: NLPContext, linkedTransactionIndexes: number[]): JournalDraft {
  const tags = extractTags(clause)
  const amount = extractAmount(clause)
  const clean = cleanNote(clause, amount?.raw)
  const title = clean.length > 18 ? `${clean.slice(0, 18)}…` : clean
  return {
    id: uid('journal'),
    date: context.date ?? localDate(),
    title: title || '记下这一刻',
    body: clean,
    mood: /开心|高兴|快乐/.test(clean) ? '开心' : /平静|安静/.test(clean) ? '平静' : undefined,
    tags,
    highlight: /值得|高光|难忘|感动|开心/.test(clean),
    linkedTransactionIndexes,
    source: 'local'
  }
}

export function parseNaturalLanguage(input: string, context: NLPContext = {}): ParseResult {
  const rawText = input.trim()
  if (!rawText) return { kind: 'entry', source: 'local', rawText, transactions: [], journals: [], hint: '写下金额或一句今天发生的事' }
  if (isQuery(rawText)) return { kind: 'query', source: 'local', rawText, transactions: [], journals: [], query: parseQueryDSL(rawText) }

  const transactions: TransactionDraft[] = []
  const journals: JournalDraft[] = []
  const clauses = splitClauses(rawText)
  let lastTransactionIndex: number | undefined
  for (const clause of clauses) {
    const transfer = parseTransfer(clause, context)
    if (transfer) {
      transactions.push(transfer)
      lastTransactionIndex = transactions.length - 1
      continue
    }
    const amount = extractAmount(clause)
    if (amount) {
      const type = inferType(clause)
      const worthy = /值得|高光|难忘|开心|朋友|家人/.test(clause)
      const transaction: TransactionDraft = {
        id: uid('tx'),
        date: context.date ?? localDate(),
        time: context.time ?? localTime(),
        type,
        amountCents: amount.amountCents,
        category: inferCategory(clause, type, context),
        account: inferAccount(clause, context),
        note: cleanNote(clause, amount.raw) || (type === 'income' ? '收入' : '日常消费'),
        tags: extractTags(clause),
        worthy,
        source: 'local'
      }
      transactions.push(transaction)
      lastTransactionIndex = transactions.length - 1
      if (worthy && /朋友|家人|值得|难忘|高光|开心/.test(clause)) {
        const journal = narrativeDraft(clause, context, [lastTransactionIndex])
        journals.push(journal)
        transaction.linkedJournalIndex = journals.length - 1
      }
      continue
    }
    if (clause.length >= 2) journals.push(narrativeDraft(clause, context, lastTransactionIndex === undefined ? [] : [lastTransactionIndex]))
  }
  if (!transactions.length && !journals.length) journals.push(narrativeDraft(rawText, context, []))
  return {
    kind: 'entry',
    source: 'local',
    rawText,
    transactions,
    journals,
    hint: transactions.length && journals.length ? '已拆成一笔流水和一段值得记下的事' : transactions.length ? '金额已识别，确认后才会写入账本' : '这段话会作为一条有意义的事保存'
  }
}
