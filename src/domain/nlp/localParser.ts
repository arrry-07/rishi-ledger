import { qty } from '../../lib/format'
import { defaultAccount } from './accounts'
import { normalizeText } from './amount'
import { CHECK_INCOME, customCategory, matchCategory } from './categories'
import { readDate } from './dates'
import { inferFlow, readTransfer } from './flow'
import { isHighlight, readMood, withoutNegated } from './mood'
import { isQuery, readQuery } from './queryParser'
import { splitParts, type MoneyPart } from './segment'
import type { NLPContext, ParseResult, JournalDraft, TransactionDraft } from './types'

export { parseChineseNumber } from './amount'
export { parseQueryDSL } from './queryParser'

export function localDate(): string {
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

function extractTags(text: string): string[] {
  const clause = withoutNegated(text)
  const tags: string[] = []
  if (/朋友(?!圈)|同学|家人/.test(clause)) tags.push('人与人')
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
  const inferred = inferFlow(part.text)
  const custom = customCategory(part.text, inferred, context)
  const type = inferred ?? custom?.flow ?? 'expense'
  const name = custom?.name ?? matchCategory(part.text, type, context)
  return {
    id: uid('tx'),
    date: context.date ?? localDate(),
    time: context.time ?? localTime(),
    type,
    amountCents: part.cents,
    category: name ?? (type === 'income' ? '其他收入' : '其他'),
    account: part.account ?? defaultAccount(context.accounts),
    note: part.note || (type === 'income' ? '收入' : '日常消费'),
    tags: extractTags(part.text),
    worthy: part.worthy,
    source: 'local',
    check: !inferred && type === 'income' ? CHECK_INCOME : part.check,
    ...(part.amountOptions?.length ? { amountOptions: part.amountOptions } : {})
  }
}

function narrativeDraft(text: string, context: NLPContext, linkedTransactionIndexes: number[]): JournalDraft {
  const clean = text.replace(/^(?:今天|刚刚|刚才)(?!的)[\s，,]*/, '') || text
  return {
    id: uid('journal'),
    date: context.date ?? localDate(),
    title: clean.length > 18 ? `${clean.slice(0, 18)}…` : clean,
    body: clean,
    mood: readMood(clean),
    tags: extractTags(clean),
    highlight: isHighlight(clean),
    linkedTransactionIndexes,
    source: 'local'
  }
}

function hintFor(transactions: TransactionDraft[], journals: JournalDraft[]): string {
  if (transactions.some((item) => item.check)) return '有金额拿不准，入账前请核对'
  if (transactions.length && journals.length) return `已拆成 ${qty(transactions.length, '笔账')}和 ${qty(journals.length, '条记事')}`
  return transactions.length ? '金额已识别，确认后才会写入账本' : '这段话会作为一条记事保存'
}

export function parseNaturalLanguage(input: string, options: NLPContext = {}): ParseResult {
  const rawText = input.trim()
  if (!rawText) return { kind: 'entry', source: 'local', rawText, transactions: [], journals: [], hint: '写下金额或一句今天发生的事' }
  const whole = normalizeText(rawText)
  if (isQuery(whole)) {
    const { query, missed, check } = readQuery(whole, new Date(), options)
    return { kind: 'query', source: 'local', rawText, transactions: [], journals: [], query, notices: missed ? [`「${missed}」没认出来，下面没有按它筛选`] : check ? [check] : undefined }
  }

  const { date, text, notice } = readDate(whole, options.date ?? localDate(), localDate())
  const context = { ...options, date }
  const transactions: TransactionDraft[] = []
  const journals: JournalDraft[] = []
  const notices: string[] = notice ? [notice] : []
  const indexes = new Map<MoneyPart, number>()
  for (const part of splitParts(text, context.accounts)) {
    if (part.kind === 'money') {
      indexes.set(part, transactions.length)
      transactions.push(asTransfer(draftOf(part, context), part, context))
      continue
    }
    if (part.pendingNotice) notices.push(part.pendingNotice)
    const linked = part.after && indexes.get(part.after)
    if (linked !== undefined && transactions[linked].linkedJournalIndex === undefined) transactions[linked].linkedJournalIndex = journals.length
    journals.push(narrativeDraft(part.text, context, linked === undefined ? [] : [linked]))
  }
  if (!transactions.length && !journals.length) journals.push(narrativeDraft(text, context, []))
  return { kind: 'entry', source: 'local', rawText, transactions, journals, hint: hintFor(transactions, journals), notices: notices.length ? notices : undefined }
}
