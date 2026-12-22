export const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

const pad = (value: number) => String(value).padStart(2, '0')

/** 日期一律是本地的 YYYY-MM-DD 字符串，不经过 UTC。 */
export function toISO(date: Date): string { return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` }
export function todayISO(): string { return toISO(new Date()) }
export function fromISO(value: string): Date { return new Date(`${value}T12:00:00`) }

export function addDays(value: string, amount: number): string {
  const date = fromISO(value)
  date.setDate(date.getDate() + amount)
  return toISO(date)
}

export function daysBetween(from: string, to: string): number { return Math.round((fromISO(to).getTime() - fromISO(from).getTime()) / 86_400_000) }
export function weekday(value: string): number { return fromISO(value).getDay() }
export function nowHM(): string { const now = new Date(); return `${pad(now.getHours())}:${pad(now.getMinutes())}` }

export function shiftMonth(month: string, amount: number): string {
  const [year, mon] = month.split('-').map(Number)
  return toISO(new Date(year, mon - 1 + amount, 1)).slice(0, 7)
}
export function daysInMonth(month: string): number { const [year, mon] = month.split('-').map(Number); return new Date(year, mon, 0).getDate() }

export function dayLabel(value: string): string { return `${Number(value.slice(5, 7))}月${Number(value.slice(8, 10))}日` }
export function monthLabel(month: string): string { return `${Number(month.slice(0, 4))}年${Number(month.slice(5, 7))}月` }
export function longWeekday(value: string): string { return `星期${'日一二三四五六'[weekday(value)]}` }
/** 一段日期的说法：整月，或从 1 号到今天，直接说「12月」。 */
export function rangeLabel(from: string, to: string, today: string): string {
  if (from === to) return dayLabel(from)
  const month = from.slice(0, 7)
  if (from.endsWith('-01') && to.startsWith(month) && (to === today || Number(to.slice(8)) === daysInMonth(month))) return `${month.slice(0, 4) === today.slice(0, 4) ? '' : `${month.slice(0, 4)}年`}${Number(month.slice(5))}月`
  return `${dayLabel(from)}到${dayLabel(to)}`
}
