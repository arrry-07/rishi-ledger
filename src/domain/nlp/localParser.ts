import { defaultAccount } from './accounts'
import { normalizeText } from './amount'
import { inferFlow, readTransfer } from './flow'
import { isQuery, readQuery } from './queryParser'
import { splitParts, type MoneyPart } from './segment'
import type { NLPContext, ParseResult, JournalDraft, TransactionDraft } from './types'

export { parseChineseNumber } from './amount'
export { parseQueryDSL } from './queryParser'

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

/** 钱在自己账户之间挪的，改成内部转账；其余保持收支。 */
function asTransfer(draft: TransactionDraft, part: MoneyPart, context: NLPContext): TransactionDraft {
  const move = readTransfer(part.text, context.accounts)
  if (!move) return draft
  return { ...draft, type: 'transfer', category: '内部转账', account: move.from, targetAccount: move.to, note: part.note || '账户间转账', tags: ['账户整理'], worthy: false, check: draft.check ?? (move.sure ? undefined : '没说清从哪个账户转到哪个') }
}

function draftOf(part: MoneyPart, context: NLPContext): TransactionDraft {
  const type = inferFlow(part.text)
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

function narrativeDraft(text: string, context: NLPContext, linkedTransactionIndexes: number[]): JournalDraft {
  const clean = text.replace(/^(?:今天|刚刚|刚才)(?!的)[\s，,]*/, '') || text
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
  if (isQuery(text)) {
    const { query, missed } = readQuery(text, new Date(), context)
    return { kind: 'query', source: 'local', rawText, transactions: [], journals: [], query, notices: missed ? [`「${missed}」没认出来，下面没有按它筛选`] : undefined }
  }

  const transactions: TransactionDraft[] = []
  const journals: JournalDraft[] = []
  const indexes = new Map<MoneyPart, number>()
  for (const part of splitParts(text, context.accounts)) {
    if (part.kind === 'money') {
      indexes.set(part, transactions.length)
      transactions.push(asTransfer(draftOf(part, context), part, context))
      continue
    }
    const linked = part.after && indexes.get(part.after)
    if (linked !== undefined && transactions[linked].linkedJournalIndex === undefined) transactions[linked].linkedJournalIndex = journals.length
    journals.push(narrativeDraft(part.text, context, linked === undefined ? [] : [linked]))
  }
  if (!transactions.length && !journals.length) journals.push(narrativeDraft(text, context, []))
  return { kind: 'entry', source: 'local', rawText, transactions, journals, hint: hintFor(transactions, journals) }
}
