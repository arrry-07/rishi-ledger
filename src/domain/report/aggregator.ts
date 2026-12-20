import { formatCents, sumCents } from '../money'
import type { Category, JournalEntry, Transaction } from '../types'

export interface ReportSummary {
  from: string
  to: string
  periodLabel: string
  incomeCents: number
  expenseCents: number
  netCents: number
  transactionCount: number
  topCategories: Array<{ name: string; cents: number; share: number; colorToken: string }>
  worthyTransactions: Transaction[]
  highlights: JournalEntry[]
  closing: string
}

function inRange(date: string, from: string, to: string): boolean {
  return date >= from && date <= to
}

export function aggregateReport(transactions: Transaction[], journals: JournalEntry[], categories: Category[], from: string, to: string, periodLabel = '周报'): ReportSummary {
  const scoped = transactions.filter((item) => !item.deletedAt && item.type !== 'transfer' && inRange(item.date, from, to))
  const incomeCents = sumCents(scoped.filter((item) => item.type === 'income').map((item) => item.amountCents))
  const expenseCents = sumCents(scoped.filter((item) => item.type === 'expense').map((item) => item.amountCents))
  const categoryById = new Map(categories.map((item) => [item.id, item]))
  const categoryTotals = new Map<string, number>()
  for (const item of scoped.filter((item) => item.type === 'expense')) categoryTotals.set(item.categoryId, (categoryTotals.get(item.categoryId) ?? 0) + item.amountCents)
  const topCategories = [...categoryTotals.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([id, cents]) => ({ name: categoryById.get(id)?.name ?? '其他', cents, share: expenseCents ? cents / expenseCents : 0, colorToken: categoryById.get(id)?.colorToken ?? 'coral' }))
  const highlights = journals.filter((item) => !item.deletedAt && item.highlight && inRange(item.date, from, to)).slice(0, 5)
  const worthyTransactions = scoped.filter((item) => item.worthy).sort((a, b) => b.amountCents - a.amountCents).slice(0, 5)
  const closing = expenseCents === 0 ? '这一段日子还很轻，留一点空间给下一笔记录。' : incomeCents >= expenseCents ? `收入覆盖了支出，留下 ${formatCents(incomeCents - expenseCents)} 的余地。` : `这段时间花出了 ${formatCents(expenseCents - incomeCents)}，下周给自己留一点缓冲。`
  return { from, to, periodLabel, incomeCents, expenseCents, netCents: incomeCents - expenseCents, transactionCount: scoped.length, topCategories, worthyTransactions, highlights, closing }
}

export function markdownReport(summary: ReportSummary): string {
  const categories = summary.topCategories.map((item) => `- ${item.name}：${formatCents(item.cents)}（${Math.round(item.share * 100)}%）`).join('\n')
  const worthy = summary.worthyTransactions.map((item) => `- ${item.date} · ${item.note} · ${formatCents(item.amountCents)}`).join('\n') || '- 这一段没有标记值得的花费'
  const highlights = summary.highlights.map((item) => `- ${item.date} · ${item.title}`).join('\n') || '- 还没有高光事件'
  return `# 拾日${summary.periodLabel}\n\n${summary.from} 至 ${summary.to}\n\n## 收支\n\n- 收入：${formatCents(summary.incomeCents)}\n- 支出：${formatCents(summary.expenseCents)}\n- 净结余：${formatCents(summary.netCents, true)}\n\n## 支出结构\n\n${categories || '- 还没有支出'}\n\n## 值得的花费\n\n${worthy}\n\n## 有意义的事\n\n${highlights}\n\n> ${summary.closing}`
}
