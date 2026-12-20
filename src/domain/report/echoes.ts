import type { JournalEntry } from '../types'

function monthDay(date: string): string { return date.slice(5) }

export function findHistoricalEcho(entries: JournalEntry[], targetDate: string): JournalEntry | undefined {
  const active = entries.filter((entry) => !entry.deletedAt && entry.date < targetDate)
  const exactYear = active.filter((entry) => monthDay(entry.date) === monthDay(targetDate)).sort((a, b) => b.date.localeCompare(a.date))
  if (exactYear[0]) return exactYear[0]
  const target = new Date(`${targetDate}T12:00:00`)
  const previousMonth = new Date(target)
  previousMonth.setMonth(previousMonth.getMonth() - 1)
  const previousMonthDay = `${String(previousMonth.getMonth() + 1).padStart(2, '0')}-${String(Math.min(target.getDate(), new Date(previousMonth.getFullYear(), previousMonth.getMonth() + 1, 0).getDate())).padStart(2, '0')}`
  const lastMonth = active.filter((entry) => monthDay(entry.date) === previousMonthDay).sort((a, b) => b.date.localeCompare(a.date))
  if (lastMonth[0]) return lastMonth[0]
  return [...active].sort((a, b) => b.date.localeCompare(a.date))[0]
}
