import { sumCents, transactionNetCents } from '../domain/money'
import { DAY_PREFIX, type DayNote } from '../db/repository'
import type { Account, Category, JournalEntry, LedgerSnapshot, MediaAsset, Transaction } from '../domain/types'
import { categoryLook, type Badge } from './categoryLook'

/** 每日心情和一句话存在 meta 表，键是 day:YYYY-MM-DD；mood 0 表示没选过，-1 表示特意取消。 */
export const BUDGET_KEY = 'monthlyBudgetCents'
export const MOODS = ['', '很糟', '低落', '平常', '不错', '很好']

/** 旧记事里的心情是自由文字，映射到 1–5 档，只用于显示，不回写。 */
export function moodFromWord(word?: string): number {
  if (!word) return 0
  const exact = MOODS.indexOf(word)
  if (exact > 0) return exact
  if (/开心|高兴|快乐|幸福|充实|感动|激动/.test(word)) return 5
  if (/松弛|轻松|清醒|满足|期待|温暖/.test(word)) return 4
  if (/平静|安静|普通/.test(word)) return 3
  if (/累|烦|焦虑|难过|低落/.test(word)) return 2
  if (/崩溃|糟/.test(word)) return 1
  return 0
}

export interface LedgerIndex {
  tx: Transaction[]
  journals: JournalEntry[]
  txOn: (date: string) => Transaction[]
  journalsOn: (date: string) => JournalEntry[]
  journalFor: (transactionId: string) => JournalEntry | undefined
  txIn: (month: string) => Transaction[]
  accounts: Account[]
  categories: Category[]
  category: (id: string) => Category | undefined
  account: (id: string) => Account | undefined
  /** 一笔账或一个分类的图标和颜色，见 categoryLook.ts */
  badge: (categoryId: string, type?: Transaction['type']) => Badge
  asset: (id: string) => MediaAsset | undefined
  assets: MediaAsset[]
  day: (date: string) => DayNote
  /** 当天选的心情；没选时用当天记事里的心情词兜底。 */
  moodOf: (date: string) => number
  budgetCents: number
}

function group<T extends { date: string }>(items: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>()
  for (const item of items) { const list = map.get(item.date); if (list) list.push(item); else map.set(item.date, [item]) }
  return map
}

export function linkedTransactions(transactions: Transaction[], journalId: string): Transaction[] {
  return transactions.filter(row => !row.deletedAt && row.linkedJournalId === journalId)
}

export function buildIndex(snapshot: LedgerSnapshot): LedgerIndex {
  const tx = snapshot.transactions.filter((item) => !item.deletedAt).sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.updatedAt - b.updatedAt)
  const journals = snapshot.journalEntries.filter((item) => !item.deletedAt).sort((a, b) => a.date.localeCompare(b.date) || a.updatedAt - b.updatedAt)
  const txMap = group(tx)
  const journalMap = group(journals)
  const journalById = new Map(journals.map(row => [row.id, row]))
  const linked = new Map(tx.filter(row => row.linkedJournalId).map(row => [row.id, journalById.get(row.linkedJournalId!)]))
  const monthMap = new Map<string, Transaction[]>()
  for (const item of tx) { const key = item.date.slice(0, 7); const list = monthMap.get(key); if (list) list.push(item); else monthMap.set(key, [item]) }
  const accounts = snapshot.accounts.filter((item) => !item.deletedAt).sort((a, b) => a.sortOrder - b.sortOrder)
  const categories = snapshot.categories.filter((item) => !item.deletedAt).sort((a, b) => a.sortOrder - b.sortOrder)
  const categoryMap = new Map(snapshot.categories.map((item) => [item.id, item]))
  const accountMap = new Map(snapshot.accounts.map((item) => [item.id, item]))
  // JSON 备份不带图片内容，恢复后可能只剩一条没有 blob 的记录，这里直接忽略
  const assets = snapshot.assets.filter((item) => !item.deletedAt && item.thumbBlob instanceof Blob && item.blob instanceof Blob)
  const assetMap = new Map(assets.map((item) => [item.id, item]))
  const days = new Map(snapshot.meta.filter((item) => item.key.startsWith(DAY_PREFIX)).map((item) => [item.key.slice(DAY_PREFIX.length), item.value as DayNote]))
  const total = snapshot.meta.find((item) => item.key === BUDGET_KEY)?.value
  const journalsOn = (date: string) => journalMap.get(date) ?? []
  const day = (date: string) => days.get(date) ?? { mood: 0, line: '' }
  return {
    tx, journals, accounts, categories, assets, day, journalsOn,
    journalFor: id => linked.get(id),
    txOn: (date) => txMap.get(date) ?? [],
    txIn: (month) => monthMap.get(month) ?? [],
    category: (id) => categoryMap.get(id),
    account: (id) => accountMap.get(id),
    badge: (id, type) => categoryLook(id, type ?? categoryMap.get(id)?.flow, categoryMap.get(id)),
    asset: (id) => assetMap.get(id),
    moodOf: (date) => Math.max(0, day(date).mood) || (day(date).mood < 0 ? 0 : Math.max(0, ...journalsOn(date).map((item) => moodFromWord(item.mood)))),
    budgetCents: typeof total === 'number' ? total : sumCents(categories.filter((item) => item.flow === 'expense').map((item) => item.monthlyBudgetCents ?? 0))
  }
}

export function flow(items: Transaction[], type: 'income' | 'expense'): number { return sumCents(items.filter((item) => item.type === type).map((item) => item.amountCents)) }
export function net(items: Transaction[]): number { return sumCents(items.map(transactionNetCents)) }

export function categoryFor(categories: Category[], name: string, type: 'expense' | 'income' = 'expense'): Category {
  const live = categories.filter((item) => !item.deletedAt)
  return live.find(item => item.name.trim() === name.trim()) ?? live.find(item => item.name.trim() === (type === 'income' ? '其他收入' : '其他')) ?? live.find(item => item.flow === type) ?? categories[0]
}

const ACCOUNT_KIND_ALIASES: Array<[RegExp, Account['kind'], string]> = [
  [/支付宝|花呗|余额宝|余利宝|小荷包|亲情卡|先用后付|信用购|蚂蚁|alipay/i, 'alipay', '支付宝'],
  [/微信|零钱|财付通|wechat|weixin/i, 'wechat', '微信'],
  [/银行|储蓄卡|信用卡|借记卡|银联|云闪付/i, 'bank', '银行卡'],
  [/现金|cash/i, 'cash', '现金']
]

export function accountFor(accounts: Account[], name: string): Account {
  const live = accounts.filter((item) => !item.deletedAt)
  const trimmed = name.trim()
  if (trimmed) {
    const exact = live.find(item => item.name.trim() === trimmed)
    if (exact) return exact
    const alias = ACCOUNT_KIND_ALIASES.find(([pattern]) => pattern.test(trimmed))
    if (alias) {
      const [, kind, label] = alias
      const matched = live.find(item => item.kind === kind) ?? live.find(item => item.name.includes(label))
      if (matched) return matched
    }
    const partial = live.find(item => item.name.includes(trimmed) || trimmed.includes(item.name.trim()))
    if (partial) return partial
  }
  return ['微信', '支付宝', '银行卡', '现金'].map(preferred => live.find(item => item.name.trim() === preferred)).find(Boolean) ?? live[0] ?? accounts[0]
}

/** 选择分类时用；内部转账不是日常支出，不放进列表。 */
export function pickable(categories: Category[], type: 'income' | 'expense'): Category[] { return categories.filter((item) => !item.deletedAt && item.flow === type && item.name.trim() !== '内部转账') }
