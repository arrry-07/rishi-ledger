import { parseChineseNumber } from './amount'

const CN = '[一二三四五六七八九十]{1,3}'
// 「昨天的作业」「比昨天冷」说的不是记账日期
const PATTERN = new RegExp(`大前天|前天|前晚|昨天|昨日|昨晚|昨夜|今天|今日|今早|今晚|(?:\\d{1,2}|[一二两三四五六七八九])天前|(?:上上|上|这|本)个?(?:周|星期|礼拜)[一二三四五六日天1-7]|(?:(\\d{4})年)?(\\d{1,2}|${CN})月(\\d{1,2}|${CN})(?:[日号]|(?=[^\\d.日号元块毛到至~-]))(?!\\s*[到至~-]\\s*\\d)`, 'g')

const pad = (value: number) => String(value).padStart(2, '0')
const iso = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
const noon = (value: string) => new Date(`${value}T12:00:00`)
function shift(value: string, days: number): string { const date = noon(value); date.setDate(date.getDate() + days); return iso(date) }

function resolve(match: RegExpMatchArray, base: string, latest: string): string | undefined {
  const word = match[0]
  if (match[2]) {
    const month = parseChineseNumber(match[2]) ?? 0
    const day = parseChineseNumber(match[3]) ?? 0
    const at = (year: number) => { const date = new Date(year, month - 1, day, 12); return date.getMonth() === month - 1 && date.getDate() === day ? iso(date) : undefined }
    const year = Number(latest.slice(0, 4))
    if (match[1]) return at(Number(match[1]))
    const own = at(year)
    // 一月里说「12月30日」是去年；离现在不远的将来则是计划，不当成记录日期
    return own && own > latest && (noon(own).getTime() - noon(latest).getTime()) / 86_400_000 > 180 ? at(year - 1) : own
  }
  const week = word.match(/^(上上|上|这|本).*([一二三四五六日天1-7])$/)
  if (week) {
    const target = '日天7'.includes(week[2]) ? 6 : (Number(week[2]) || parseChineseNumber(week[2]) || 1) - 1
    const monday = (noon(base).getDay() + 6) % 7
    return shift(base, target - monday - ({ 上上: 14, 上: 7 }[week[1]] ?? 0))
  }
  const ago = word.match(/^(.+)天前$/)
  if (ago) return shift(base, -(parseChineseNumber(ago[1]) ?? 0))
  return shift(base, word.startsWith('大前') ? -3 : word.startsWith('前') ? -2 : word.startsWith('昨') ? -1 : 0)
}

export interface DateReading { date: string; text: string; notice?: string }

/**
 * 找出这段话说的是哪一天，并把用到的日期词从原话里去掉。
 * 一段话只支持一个日期：遇到两个时按第一个记，另外给出提示。「昨天」以正在查看的那天为准。
 */
export function readDate(text: string, base: string, today: string): DateReading {
  const latest = today > base ? today : base
  const found = [...text.matchAll(PATTERN)]
    .filter((match) => text[match.index + match[0].length] !== '的' && text[match.index - 1] !== '比')
    .map((match) => ({ word: match[0], index: match.index, date: resolve(match, base, latest) }))
    .filter((item): item is { word: string; index: number; date: string } => Boolean(item.date && item.date <= latest))
  if (!found.length) return { date: base, text }
  const { date } = found[0]
  const other = found.find((item) => item.date !== date)
  let rest = ''
  let cursor = 0
  for (const item of found.filter((entry) => entry.date === date)) {
    const end = item.index + item.word.length
    if (text[end] === '是') continue
    rest += text.slice(cursor, item.index)
    cursor = end
  }
  return {
    date,
    text: (rest + text.slice(cursor)).trim() || text,
    notice: other && `这段话里有「${found[0].word}」和「${other.word}」两个日期，一次只能记一天，先都记到${Number(date.slice(5, 7))}月${Number(date.slice(8))}日。另一天的请分开写。`
  }
}
