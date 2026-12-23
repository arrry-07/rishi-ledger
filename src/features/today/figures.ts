import type { CloudSyncState } from '../../domain/sync/cloudSync'
import type { Category, JournalEntry, LedgerSnapshot } from '../../domain/types'
import { addDays, dayLabel, daysBetween, daysInMonth } from '../../lib/date'
import { backupStale, daysSinceBackup } from '../../lib/backup'
import { flow, type LedgerIndex } from '../../lib/ledger'

/** 今日页的计算都在这里，不碰界面，方便单测。 */

export interface CategoryBudget { item: Category; usedCents: number; budgetCents: number }
export interface BudgetFigures {
  totalCents: number
  spentCents: number
  /** 负数表示超支 */
  leftCents: number
  /** 含今天还剩几天；过去和将来的月份是 0 */
  daysLeft: number
  perDayCents: number
  /** 按日期该花到的比例，0 到 100 */
  pace: number
  categories: CategoryBudget[]
}

export function budgetFigures(ix: LedgerIndex, month: string, today: string): BudgetFigures {
  const items = ix.txIn(month)
  const spentCents = flow(items, 'expense')
  const totalCents = ix.budgetCents
  const length = daysInMonth(month)
  const current = month === today.slice(0, 7)
  const passed = current ? Number(today.slice(8)) : month < today.slice(0, 7) ? length : 0
  const leftCents = totalCents - spentCents
  const daysLeft = current ? length - passed + 1 : 0
  const categories = ix.categories.filter((item) => item.monthlyBudgetCents)
    .map((item) => ({ item, usedCents: flow(items.filter((entry) => entry.categoryId === item.id), 'expense'), budgetCents: item.monthlyBudgetCents ?? 1 }))
    .sort((a, b) => b.usedCents / b.budgetCents - a.usedCents / a.budgetCents)
  return { totalCents, spentCents, leftCents, daysLeft, perDayCents: daysLeft && leftCents > 0 ? leftCents / daysLeft : 0, pace: passed / length * 100, categories }
}

/** 到这一天为止的七天，每天花了多少。 */
export function weekSpending(ix: LedgerIndex, date: string): Array<{ date: string; cents: number }> {
  return Array.from({ length: 7 }, (_, index) => addDays(date, index - 6)).map((day) => ({ date: day, cents: flow(ix.txOn(day), 'expense') }))
}

export interface PastDay { date: string; title: string; note: string; own: boolean; expenseCents: number; incomeCents: number; empty: boolean }

/**
 * 「前几天」：紧挨着的三天就算空着也列出来，好补记；再往前只列有记录的日子。
 * 第一条记录之前的空日子不列。
 */
export function pastDays(ix: LedgerIndex, date: string, limit: number): { days: PastDay[]; more: boolean } {
  const recorded = [...new Set([...ix.tx, ...ix.journals].map((item) => item.date))].filter((day) => day < date).sort().reverse()
  const first = recorded.at(-1)
  if (!first) return { days: [], more: false }
  const near = [1, 2, 3].map((gap) => addDays(date, -gap)).filter((day) => day >= first)
  const all = [...near, ...recorded.filter((day) => !near.includes(day))]
  const days = all.slice(0, limit).map((day) => {
    const items = ix.txOn(day)
    const journal = ix.journalsOn(day)[0]
    const lead = items.find((item) => item.type !== 'transfer') ?? items[0]
    return {
      date: day, own: Boolean(journal), empty: !items.length && !journal,
      title: journal?.title ?? lead?.note ?? '没有记录', note: journal && lead ? lead.note : '',
      expenseCents: flow(items, 'expense'), incomeCents: flow(items, 'income')
    }
  })
  return { days, more: all.length > limit }
}

/** 今日页要不要提醒备份。从没备份过时，只有记过自己的东西才提醒，光看演示数据不用。synced 是开着云同步：账目另有一份，照片没有。 */
export function backupReminder(snapshot: LedgerSnapshot, now = Date.now(), synced = false): string | null {
  const days = daysSinceBackup(snapshot.meta, now)
  if (!backupStale(days)) return null
  const photos = synced ? '云同步不带照片，照片只在这台设备上。' : ''
  if (days !== null) return `上次备份是 ${days} 天前。${photos}`
  const own = [...snapshot.transactions, ...snapshot.journalEntries].some((item) => !item.deletedAt && !item.id.startsWith('demo-'))
  return own ? `还没有备份过${synced ? `。${photos}` : '，数据只在这个浏览器里。'}` : null
}

export function syncReminder(state: Pick<CloudSyncState, 'enabled' | 'phase' | 'error' | 'clockSkewWarning'>): string | null {
  if (!state.enabled) return null
  if (state.phase === 'offline') return '现在离线，新记的账还没同步，联网后会自动上传。'
  return (state.phase === 'error' ? state.error : null) ?? state.clockSkewWarning ?? null
}

/** 往日回响的标题：整年前的同一天，或多少天前。 */
export function echoTitle(echo: JournalEntry, date: string): string {
  const years = Number(date.slice(0, 4)) - Number(echo.date.slice(0, 4))
  return years > 0 && echo.date.slice(5) === date.slice(5) ? (years === 1 ? '去年今天你写过' : `${years} 年前的今天你写过`) : `${daysBetween(echo.date, date)} 天前你写过`
}

export function echoNote(echo: JournalEntry, date: string): string {
  const label = `${echo.date.slice(0, 4) === date.slice(0, 4) ? '' : `${echo.date.slice(0, 4)}年`}${dayLabel(echo.date)}`
  return echo.body && echo.body !== echo.title ? `${label}，${echo.body}` : label
}
