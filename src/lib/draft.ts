import { inputCents, toCents } from '../domain/money'
import type { JournalEntry, LedgerSnapshot, Transaction } from '../domain/types'
import type { ParseResult } from '../domain/nlp/types'
import { accountFor, categoryFor } from './ledger'
import { uid } from './format'

/** 确认卡里的可编辑草稿。金额保留成文本，输入到一半时不会被改写。 */
export interface DraftTx { id: string; type: Transaction['type']; amount: string; category: string; account: string; targetAccount?: string; note: string; tags: string[]; worthy: boolean; time: string; journalId?: string; check?: string }
export interface DraftJournal { id: string; title: string; body: string; mood?: string; tags: string[]; highlight: boolean }
export interface Draft { date: string; source: 'local' | 'ai'; tx: DraftTx[]; journals: DraftJournal[]; notices?: string[]; fromImage?: boolean }

const text = (value: unknown, fallback = '') => typeof value === 'string' ? value : fallback
const list = (value: unknown): string[] => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []

/** 解析结果 → 草稿。大模型返回的字段可能不全，金额也可能是「元」，在这里统一。 */
export function toDraft(result: ParseResult, snapshot: LedgerSnapshot, date: string, extraTags: string[]): Draft {
  const journals: DraftJournal[] = result.journals.map((item) => {
    const body = text(item.body).trim() === text(item.title).trim() ? '' : text(item.body)
    return { id: uid('journal'), title: text(item.title) || body.slice(0, 18) || '记下这一刻', body, mood: text(item.mood) || undefined, tags: [...new Set([...list(item.tags), ...extraTags])], highlight: Boolean(item.highlight) }
  })
  const tx: DraftTx[] = result.transactions.map((item) => {
    const type = item.type === 'income' || item.type === 'transfer' ? item.type : 'expense'
    const loose = item as unknown as { amount?: number | string }
    const cents = Number.isFinite(item.amountCents) ? item.amountCents : toCents(loose.amount ?? 0)
    return {
      id: uid('tx'), type, amount: cents ? inputCents(cents) : '',
      category: categoryFor(snapshot.categories, text(item.category), type === 'income' ? 'income' : 'expense')?.name ?? '',
      account: accountFor(snapshot.accounts, text(item.account))?.name ?? '',
      targetAccount: type === 'transfer' ? accountFor(snapshot.accounts, text(item.targetAccount)).name : undefined,
      note: text(item.note), tags: [...new Set([...list(item.tags), ...extraTags])], worthy: Boolean(item.worthy), time: text(item.time),
      journalId: item.linkedJournalIndex === undefined ? undefined : journals[item.linkedJournalIndex]?.id,
      check: text(item.check) || undefined
    }
  })
  // 整张确认卡只有一个日期。原话或大模型说了是哪天就用它，说了好几天就用第一个并提示
  const said = [...new Set([...result.transactions, ...result.journals].map((item) => text(item.date)).filter((value) => /^\d{4}-\d{2}-\d{2}$/.test(value)))]
  const notices = [...list(result.notices), ...(said.length > 1 ? ['这段话里有不止一个日期，一次只能记一天，另一天的请分开写。'] : [])]
  return { date: said[0] ?? date, source: result.source, tx, journals, notices: notices.length ? notices : undefined }
}

/** 草稿 → 入库记录。金额为空或不大于 0 的账目、没有内容的记事会跳过。 */
export function toRecords(draft: Draft, snapshot: LedgerSnapshot, assetIds: string[], keepTime: boolean): { transactions: Transaction[]; journals: JournalEntry[] } {
  const now = Date.now()
  const kept = draft.journals.filter((item) => item.title.trim() || item.body.trim())
  const keptIds = new Set(kept.map((item) => item.id))
  const transactions = draft.tx.filter((item) => toCents(item.amount) > 0).map((item, index): Transaction => ({
    id: item.id, date: draft.date, time: keepTime ? item.time : '', type: item.type, amountCents: toCents(item.amount),
    categoryId: categoryFor(snapshot.categories, item.category, item.type === 'income' ? 'income' : 'expense')?.id ?? '',
    accountId: accountFor(snapshot.accounts, item.account)?.id ?? '',
    targetAccountId: item.type === 'transfer' && item.targetAccount ? accountFor(snapshot.accounts, item.targetAccount).id : undefined,
    note: item.note.trim() || item.category, tags: item.tags, worthy: item.worthy,
    linkedJournalId: item.journalId && keptIds.has(item.journalId) ? item.journalId : undefined,
    source: draft.source === 'ai' ? 'nlp_ai' : 'nlp_local', updatedAt: now + index, deletedAt: null
  }))
  const journals = kept.map((item, index): JournalEntry => ({
    id: item.id, date: draft.date, title: item.title.trim() || item.body.trim().slice(0, 18), body: item.body.trim(), mood: item.mood, tags: item.tags,
    assetIds: index === 0 ? assetIds : [], linkedTxIds: transactions.filter((entry) => entry.linkedJournalId === item.id).map((entry) => entry.id),
    highlight: item.highlight, updatedAt: now + 100 + index, deletedAt: null
  }))
  if (assetIds.length && !journals.length && transactions[0]) transactions[0].assetIds = assetIds
  return { transactions, journals }
}
