import { inputCents, toCents } from '../domain/money'
import type { Account, JournalEntry, LedgerSnapshot, Transaction } from '../domain/types'
import type { ParseResult } from '../domain/nlp/types'
import { accountFor, categoryFor } from './ledger'
import { uid } from './format'

/** 确认卡里的可编辑草稿。金额保留成文本，输入到一半时不会被改写。 */
export interface DraftTx { id: string; type: Transaction['type']; amount: string; category: string; account: string; targetAccount?: string; note: string; tags: string[]; worthy: boolean; time: string; journalId?: string; check?: string; read?: ReadTx }
export interface DraftJournal { id: string; title: string; body: string; mood?: string; tags: string[]; highlight: boolean; read?: ReadJournal; /** 只有照片没有文字时自动列的「某天的照片」。 */ photo?: true }
export interface Draft { date: string; source: 'local' | 'ai'; tx: DraftTx[]; journals: DraftJournal[]; notices?: string[]; fromImage?: boolean; /** 列出这张清单时输入框里的原文，后来改过就提示重新识别。 */ from?: string; live?: Live }

/** 本地规则最初读出的内容。边写边列时用它认出哪些是用户自己改的。 */
type ReadTx = Pick<DraftTx, 'type' | 'amount' | 'category' | 'account' | 'targetAccount' | 'note' | 'worthy' | 'check'>
type ReadJournal = Pick<DraftJournal, 'title' | 'body' | 'highlight'>
/** 边写边列的草稿：said 是原话里的日期，dropped 是用户去掉的行（按 mark 记）。 */
interface Live { said: string; dropped: string[] }

const text = (value: unknown, fallback = '') => typeof value === 'string' ? value : fallback
const list = (value: unknown): string[] => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []

/** 逐项填转账的两头：转出按名字找，转入不能和它相同，没选过或选的已经不能用就取另一个。只有一个账户时没有 target。 */
export function transferPair(accounts: Account[], from: string, to?: string) {
  const source = accountFor(accounts, from)
  const others = accounts.filter((item) => !item.deletedAt && item.id !== source?.id)
  return { source, others, target: others.find((item) => item.name === to) ?? others[0] }
}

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

const readTx = ({ type, amount, category, account, targetAccount, note, worthy, check }: DraftTx): ReadTx => ({ type, amount, category, account, targetAccount, note, worthy, check })
const readJournal = ({ title, body, highlight }: DraftJournal): ReadJournal => ({ title, body, highlight })
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
/** 认出去掉的是哪一行。星标、账户、分类和核对提示会被同一句里后面的话带着变，不能拿来认。 */
const mark = (read: ReadTx | ReadJournal) => JSON.stringify('amount' in read ? [read.type, read.amount, read.note] : [read.title, read.body])

/** 新旧两批行配对：先找读出来一模一样的，剩下的按先后顺序找说的是同一件事的。 */
function pair<T extends { read?: object; photo?: true }>(rows: T[], before: T[], alike: (row: T, old: T) => boolean): Array<T | undefined> {
  const left = [...before]
  const take = (test: (item: T) => boolean) => { const at = left.findIndex(test); return at < 0 ? undefined : left.splice(at, 1)[0] }
  const exact = rows.map((row) => take((item) => item.photo === row.photo && same(item.read, row.read)))
  return exact.map((found, index) => found ?? take((item) => alike(rows[index], item)))
}
/** 名目或金额还有一样没变，才算还是那一笔；两样都换了就是另一笔，不能带着原来的星标和账户。 */
const sameBill = (row: DraftTx, old: DraftTx) => row.read?.note === old.read?.note || row.read?.amount === old.read?.amount
/** 照片记事和文字里读出来的记事不是一回事，改过的标题和星标不能串。 */
const sameNote = (row: DraftJournal, old: DraftJournal) => row.photo === old.photo
/** 不跟着文字走的记事：手动加的，还有用户改写过的照片记事。 */
const ownNote = (item: DraftJournal) => !item.read || item.photo === true && (item.title !== item.read.title || item.body !== item.read.body)
/** 只有照片时要不要列「某天的照片」：已经手动写了记事，图片就挂在那条上，不再多列。 */
export const wantsPhotoNote = (draft: Draft | null) => !draft || draft.journals.some((item) => item.photo) || draft.journals.every((item) => item.read)

/** 用户改过、而原话这一项没有变的，保留用户改的；其余用新读出来的。照片记事没有原话，改过就一直留着。 */
function keepEdits<T extends { id: string; read?: R }, R extends object>(row: T, old: T | undefined, always = false): T {
  if (!old?.read || !row.read) return row
  const merged: T = { ...row, id: old.id }
  for (const key of Object.keys(row.read) as Array<keyof R & keyof T>) {
    if (!same(old[key], (old.read as R)[key as keyof R]) && (always || same((old.read as R)[key as keyof R], row.read[key as keyof R]))) merged[key] = old[key]
  }
  return merged
}

/**
 * 只用本地规则时，每改一个字就重新列一遍。行的 id 尽量不变，正在改的输入框才不会丢焦点；
 * 用户改过的分类、账户等，只要原话那一项没变就留着；去掉的行不会自己回来，手动加的行一直在。
 */
export function liveDraft(previous: Draft | null, result: ParseResult, snapshot: LedgerSnapshot, date: string, extraTags: string[]): Draft | null {
  const fresh = toDraft(result, snapshot, date, extraTags)
  const before = previous?.live ? previous : undefined
  const photo = result.rawText.trim() ? undefined : true as const
  // 文字全删掉就是重新写，去掉过什么不用再记
  const listed = new Set(fresh.journals.map((item) => mark(readJournal(item))))
  const gone = (before?.live?.dropped ?? []).filter((item) => result.rawText.trim() || listed.has(item))
  const dropped = [...gone]
  const present = (read: ReadTx | ReadJournal) => { const at = dropped.indexOf(mark(read)); if (at < 0) return true; dropped.splice(at, 1); return false }
  const freshJournals = fresh.journals.map((item) => ({ ...item, photo, read: readJournal(item) })).filter((item) => present(item.read))
  const oldJournals = pair(freshJournals, before?.journals.filter((item) => item.read) ?? [], sameNote)
  const listedNotes = freshJournals.map((item, index) => keepEdits(item, oldJournals[index], item.photo))
  // 写了字以后，改写过的照片记事仍排第一，图片才挂得到它上面
  const own = before?.journals.filter((item) => ownNote(item) && !oldJournals.includes(item as typeof freshJournals[number])) ?? []
  const journals: DraftJournal[] = [...own.filter((item) => item.photo).map((item) => ({ ...item, tags: extraTags })), ...listedNotes, ...own.filter((item) => !item.photo)]
  const renamed = new Map(freshJournals.map((item, index) => [item.id, listedNotes[index].id]))
  const freshTx = fresh.tx.map((item) => ({ ...item, read: readTx(item) })).filter((item) => present(item.read))
  const oldTx = pair(freshTx, before?.tx.filter((item) => item.read) ?? [], sameBill)
  const tx = freshTx.map((item, index) => {
    const old = oldTx[index]
    const merged = keepEdits(item, old)
    // 收支是用户翻过的，分类就一起沿用，不能配上新读出来的另一边的分类
    if (old && merged.type !== item.type) merged.category = old.category
    // 金额变了就得重新核对，不能沿用上一个数字的「没问题」
    if (old?.read?.amount !== item.read.amount) merged.check = item.check
    return { ...merged, time: old?.time ?? item.time, journalId: item.journalId && renamed.get(item.journalId) }
  })
  tx.push(...(before?.tx.filter((item) => !item.read) ?? []) as typeof tx)
  if (!tx.length && !journals.length && !gone.length) return null
  const picked = before && before.date !== before.live?.said
  return { ...fresh, tx, journals, date: picked ? before.date : fresh.date, live: { said: fresh.date, dropped: gone } }
}

/** 问了一句账：跟着文字列的行撤下，手动加的和改过的照片记事留着，一条都不剩就整张撤下。大模型列的清单不跟着文字走，原样留着。 */
export function handAdded(draft: Draft | null): Draft | null {
  if (!draft?.live) return draft
  const tx = draft.tx.filter((item) => !item.read)
  const journals = draft.journals.filter(ownNote)
  return tx.length || journals.length ? { ...draft, tx, journals, notices: undefined, live: { ...draft.live, dropped: [] } } : null
}

/** 去掉一行。边写边列时记住去掉的是什么，接着打字不会又冒出来。 */
export function withoutRow(draft: Draft, id: string): Draft {
  const gone = [...draft.tx, ...draft.journals].find((item) => item.id === id)
  const live = draft.live && gone?.read ? { ...draft.live, dropped: [...draft.live.dropped, mark(gone.read)] } : draft.live
  return { ...draft, live, tx: draft.tx.filter((item) => item.id !== id), journals: draft.journals.filter((item) => item.id !== id) }
}

const hasAmount = (item: DraftTx) => toCents(item.amount) > 0
const hasWords = (item: DraftJournal) => Boolean(item.title.trim() || item.body.trim())
/** 会真正入账的条数；没填金额的账和空记事不算。 */
export function countRecords(draft: Draft): number { return draft.tx.filter(hasAmount).length + draft.journals.filter(hasWords).length }
/** 还有「请核对」没处理时不能记下。 */
export function needsCheck(draft: Draft): boolean { return draft.tx.some((item) => item.check) }

/** 草稿 → 入库记录。金额为空或不大于 0 的账目、没有内容的记事会跳过。 */
export function toRecords(draft: Draft, snapshot: LedgerSnapshot, assetIds: string[], keepTime: boolean): { transactions: Transaction[]; journals: JournalEntry[] } {
  const now = Date.now()
  const kept = draft.journals.filter(hasWords)
  const keptIds = new Set(kept.map((item) => item.id))
  const transactions = draft.tx.filter(hasAmount).map((item, index): Transaction => ({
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
