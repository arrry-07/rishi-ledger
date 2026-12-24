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
  topCategories: Array<{ id: string; name: string; cents: number; share: number; colorToken: string }>
  worthyTransactions: Transaction[]
  highlights: JournalEntry[]
  closing: string
}

export interface AnnualMonth {
  month: number
  incomeCents: number
  expenseCents: number
  netCents: number
}

export interface AnnualReport extends ReportSummary {
  year: number
  /** 净结余 / 收入。没有收入时用 null 表示不可计算。 */
  savingsRate: number | null
  monthlyTrend: AnnualMonth[]
  highestExpenseMonth: AnnualMonth | null
  largestExpenses: Transaction[]
  worthyCount: number
  /** 值得的支出笔数 / 总支出笔数。 */
  worthyShare: number
  noSpendDays: number
  /** 当年首笔到末笔有效交易的自然日范围，包含两端。 */
  noSpendCoverage: { from: string; to: string; dayCount: number } | null
}

function inRange(date: string, from: string, to: string): boolean {
  return date >= from && date <= to
}

function rankExpenseCategories(expenses: readonly Transaction[], categories: readonly Category[], expenseCents: number): ReportSummary['topCategories'] {
  const categoryById = new Map(categories.map((item) => [item.id, item]))
  const categoryTotals = new Map<string, number>()
  for (const item of expenses) categoryTotals.set(item.categoryId, (categoryTotals.get(item.categoryId) ?? 0) + item.amountCents)
  return [...categoryTotals.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([id, cents]) => ({ id, name: categoryById.get(id)?.name ?? '其他', cents, share: expenseCents ? cents / expenseCents : 0, colorToken: categoryById.get(id)?.colorToken ?? 'coral' }))
}

export function aggregateReport(transactions: Transaction[], journals: JournalEntry[], categories: Category[], from: string, to: string, periodLabel = '周报'): ReportSummary {
  const scoped = transactions.filter((item) => !item.deletedAt && item.type !== 'transfer' && inRange(item.date, from, to))
  const incomeCents = sumCents(scoped.filter((item) => item.type === 'income').map((item) => item.amountCents))
  const expenses = scoped.filter((item) => item.type === 'expense')
  const expenseCents = sumCents(expenses.map((item) => item.amountCents))
  const topCategories = rankExpenseCategories(expenses, categories, expenseCents)
  const highlights = journals.filter((item) => !item.deletedAt && item.highlight && inRange(item.date, from, to))
  const worthyTransactions = scoped.filter((item) => item.worthy).sort((a, b) => b.amountCents - a.amountCents).slice(0, 5)
  const closing = expenseCents === 0 ? '这一段日子还很轻，留一点空间给下一笔记录。' : incomeCents >= expenseCents ? `收入覆盖了支出，留下 ${formatCents(incomeCents - expenseCents)} 的余地。` : `这段时间支出比收入多 ${formatCents(expenseCents - incomeCents)}。`
  return { from, to, periodLabel, incomeCents, expenseCents, netCents: incomeCents - expenseCents, transactionCount: scoped.length, topCategories, worthyTransactions, highlights, closing }
}

export function markdownReport(summary: ReportSummary): string {
  const categories = summary.topCategories.map((item) => `- ${item.name}：${formatCents(item.cents)}（${Math.round(item.share * 100)}%）`).join('\n')
  const worthy = summary.worthyTransactions.map((item) => `- ${item.date} · ${item.note} · ${formatCents(item.amountCents)}`).join('\n') || '- 这一段没有标记值得的花费'
  const highlights = summary.highlights.map((item) => `- ${item.date} · ${item.title}`).join('\n') || '- 还没有高光事件'
  return `# 日拾${summary.periodLabel}\n\n${summary.from} 至 ${summary.to}\n\n## 收支\n\n- 收入：${formatCents(summary.incomeCents)}\n- 支出：${formatCents(summary.expenseCents)}\n- 净结余：${formatCents(summary.netCents, true)}\n\n## 支出结构\n\n${categories || '- 还没有支出'}\n\n## 值得的花费\n\n${worthy}\n\n## 有意义的事\n\n${highlights}\n\n> ${summary.closing}`
}

export function aggregateAnnualReport(transactions: readonly Transaction[], journalEntries: readonly JournalEntry[], categories: readonly Category[], year: number): AnnualReport {
  if (!Number.isInteger(year) || year < 1 || year > 9999) throw new RangeError('请输入有效的报告年份')
  const yearKey = String(year).padStart(4, '0')
  const from = `${yearKey}-01-01`
  const to = `${yearKey}-12-31`
  const monthlyTrend: AnnualMonth[] = Array.from({ length: 12 }, (_, index) => ({ month: index + 1, incomeCents: 0, expenseCents: 0, netCents: 0 }))
  const expenses: Transaction[] = []
  const spendDates = new Set<string>()
  let firstDate: string | undefined
  let lastDate: string | undefined
  let transactionCount = 0
  for (const item of transactions) {
    if (item.deletedAt != null || !inRange(item.date, from, to)) continue
    const month = monthlyTrend[Number(item.date.slice(5, 7)) - 1]
    if (!month) continue
    if (!firstDate || item.date < firstDate) firstDate = item.date
    if (!lastDate || item.date > lastDate) lastDate = item.date
    if (item.type === 'transfer') continue

    transactionCount += 1
    if (item.type === 'income') {
      month.incomeCents += item.amountCents
    } else {
      month.expenseCents += item.amountCents
      expenses.push(item)
      spendDates.add(item.date)
    }
  }
  let highestExpenseMonth: AnnualMonth | null = null
  for (const month of monthlyTrend) {
    month.netCents = month.incomeCents - month.expenseCents
    if (month.expenseCents > (highestExpenseMonth?.expenseCents ?? 0)) highestExpenseMonth = month
  }
  const incomeCents = sumCents(monthlyTrend.map((month) => month.incomeCents))
  const expenseCents = sumCents(monthlyTrend.map((month) => month.expenseCents))
  const netCents = incomeCents - expenseCents
  const topCategories = rankExpenseCategories(expenses, categories, expenseCents)
  expenses.sort((a, b) => b.amountCents - a.amountCents || b.date.localeCompare(a.date) || b.time.localeCompare(a.time))
  const worthy = expenses.filter((item) => item.worthy)
  const highlights = journalEntries.filter((item) => item.deletedAt == null && item.highlight && inRange(item.date, from, to))
    .sort((a, b) => b.date.localeCompare(a.date))
  // ISO 日期按 UTC 午夜计算日差，跨闰日或夏令时地区也按自然日计数。
  const noSpendCoverage = firstDate && lastDate ? {
    from: firstDate, to: lastDate, dayCount: (Date.parse(lastDate) - Date.parse(firstDate)) / 86_400_000 + 1
  } : null
  const closing = transactionCount === 0 ? '这一年还没有收支记录，留一页给下一笔。'
    : netCents < 0 ? `这一年支出比收入多 ${formatCents(-netCents)}。`
    : netCents > 0 ? `这一年留下了 ${formatCents(netCents)} 的结余。`
    : '这一年收入与支出刚好持平。'

  return {
    year, from, to, periodLabel: '年度报告', incomeCents, expenseCents, netCents, transactionCount,
    savingsRate: incomeCents > 0 ? netCents / incomeCents : null, monthlyTrend, highestExpenseMonth,
    topCategories, largestExpenses: expenses.slice(0, 5), worthyTransactions: worthy.slice(0, 5),
    worthyCount: worthy.length, worthyShare: expenses.length ? worthy.length / expenses.length : 0,
    highlights, noSpendDays: (noSpendCoverage?.dayCount ?? 0) - spendDates.size, noSpendCoverage, closing
  }
}

const annualPercent = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 1 })

function inlineText(value: string): string {
  return value.replace(/\s+/g, ' ').trim().replace(/[\\`*_{}\[\]<>#+.!|~-]/g, '\\$&')
}

export function markdownAnnualReport(report: AnnualReport): string {
  const row = (item: Transaction) => `- ${item.date} · ${inlineText(item.note) || '支出'} · ${formatCents(item.amountCents)}`
  const monthly = report.monthlyTrend.map((item) => `| ${item.month} 月 | ${formatCents(item.incomeCents)} | ${formatCents(item.expenseCents)} | ${formatCents(item.netCents, true)} |`).join('\n')
  const categories = report.topCategories.map((item) => `- ${inlineText(item.name)} · ${formatCents(item.cents)}（${annualPercent.format(item.share)}）`).join('\n')
  const highlights = report.highlights.map((item) => `- ${item.date} · ${inlineText(item.title) || '记事'}`).join('\n')
  const peak = report.highestExpenseMonth
  const coverage = report.noSpendCoverage
  return `# 日拾 ${report.year} 年度报告

${report.from} 至 ${report.to}

## 全年收支

- 收入：${formatCents(report.incomeCents)}
- 支出：${formatCents(report.expenseCents)}
- 净结余：${formatCents(report.netCents, true)}
- 储蓄率：${report.savingsRate == null ? '无收入，无法计算' : annualPercent.format(report.savingsRate)}

## 月度趋势

| 月份 | 收入 | 支出 | 净结余 |
| --- | ---: | ---: | ---: |
${monthly}

${peak ? `支出最高月份：${peak.month} 月 · ${formatCents(peak.expenseCents)}` : '全年无支出记录。'}

## 支出分类

${categories || '- 还没有支出'}

## 最大五笔支出

${report.largestExpenses.map(row).join('\n') || '- 还没有支出'}

## 值得的花费

标记 ${report.worthyCount} 笔，占支出笔数的 ${annualPercent.format(report.worthyShare)}。

${report.worthyTransactions.map(row).join('\n') || '- 还没有标记值得的花费'}

## 有意义的事

${highlights || '- 还没有高光记事'}

## 无消费天数

${coverage ? `共 ${report.noSpendDays} 天。按首末交易 ${coverage.from} 至 ${coverage.to}（共 ${coverage.dayCount} 个自然日）之间未记支出的天数统计。` : '没有交易记录，暂无可统计的日期范围。'}

> ${inlineText(report.closing)}`
}
