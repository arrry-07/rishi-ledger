/** 农历和节气，都不联网：农历用浏览器自带的中国历，节气查下面这张小表。 */
import { addDays, fromISO } from './date'

const NAMES = ['小寒', '大寒', '立春', '雨水', '惊蛰', '春分', '清明', '谷雨', '立夏', '小满', '芒种', '夏至', '小暑', '大暑', '立秋', '处暑', '白露', '秋分', '寒露', '霜降', '立冬', '小雪', '大雪', '冬至']
/** 每个节气最早可能落在当月几号；一月是小寒、大寒，往后每月两个。 */
const EARLIEST = [5, 19, 3, 18, 5, 20, 4, 19, 5, 20, 5, 20, 6, 22, 7, 22, 7, 22, 7, 23, 7, 21, 6, 21]
export const TERM_YEARS = { from: 2010, to: 2050 }
/** 一年一行，每位是比 EARLIEST 晚几天。按 VSOP87 主项算出太阳黄经，换成北京时间取日期；和公布的交节时刻相差不到半分钟。 */
const LATER = `
011111110111110111100111 111111111112111111111211 121100010001100100100110 011000010101100101100111 011111110111110111100111
111111111112111111111111 111100000001100100100110 010000010101100101100111 011101110111110111100111 011111111111111111111111
111100000001000000100110 010000010101100101100110 011100110111110101100111 011111111111111111111111 111100000001000000100100
010000010101100101100110 011000110101110101100111 011111111111111111100111 111100000001000000100100 010000010101100101100110
011000110101110101100111 011111111111111111100111 111100000001000000100100 010000010101100101100110 011000110101110101100111
011111110111110111100111 111100000001000000100100 010000010101100101100110 011000110101110101100111 011111110111110111100111
111100000001000000100100 010000010001100100100110 011000010101110101100111 011111110111110111100111 111100000001000000000100
010000000001100100100110 011000010101100101100111 011111110111110111100111 111100000000000000000000 000000000001000000100110
010000010101100101100111`.trim().split(/\s+/)

/** 这一天是哪个节气；不是节气，或超出表的年份，返回 undefined。 */
export function solarTerm(date: string): string | undefined {
  const [year, month, day] = date.split('-').map(Number)
  const row = LATER[year - TERM_YEARS.from]
  if (!row) return undefined
  return [month * 2 - 2, month * 2 - 1].filter((index) => EARLIEST[index] + Number(row[index]) === day).map((index) => NAMES[index])[0]
}

const DIGITS = [...'一二三四五六七八九十']
const MONTHS = ['正', ...DIGITS.slice(1), '十一', '十二']
function lunarDay(day: number): string {
  if (day <= 10) return `初${DIGITS[day - 1]}`
  if (day < 20) return `十${DIGITS[day - 11]}`
  if (day === 20) return '二十'
  return day === 30 ? '三十' : `廿${DIGITS[day - 21]}`
}

let format: Intl.DateTimeFormat | undefined
interface Lunar { month: string; day: number }
function readLunar(date: string): Lunar | undefined {
  format ??= new Intl.DateTimeFormat('zh-CN-u-ca-chinese', { month: 'numeric', day: 'numeric' })
  if (format.resolvedOptions().calendar !== 'chinese') return undefined
  const parts = format.formatToParts(fromISO(date))
  const day = Number(parts.find((item) => item.type === 'day')?.value)
  return day >= 1 && day <= 30 ? { month: parts.find((item) => item.type === 'month')?.value ?? '', day } : undefined
}

/**
 * 朔的时刻紧挨着零点时，浏览器的中国历会把初一算错一天，整个月跟着错。
 * 2010 到 2050 年只有这四个月（对照天文算出的朔）；early 是初一该早一天，否则该晚一天。
 */
const OFF = [
  { from: '2012-08-17', to: '2012-09-15', early: true },
  { from: '2018-11-07', to: '2018-12-06', early: false },
  { from: '2027-02-06', to: '2027-03-07', early: true },
  { from: '2030-02-02', to: '2030-03-03', early: false }
]
function lunar(date: string): Lunar | undefined {
  const found = readLunar(date)
  const off = OFF.find((item) => date >= item.from && date <= item.to)
  // 浏览器自己改对了就不用再修
  if (!found || !off || (readLunar(off.from)?.day === 1) === off.early) return found
  if (date !== off.from) return { month: found.month, day: found.day + (off.early ? 1 : -1) }
  if (off.early) return readLunar(addDays(date, 1))
  const before = readLunar(addDays(date, -1))
  return before && { month: before.month, day: before.day + 1 }
}

/** 「农历十一月十四」。浏览器没有中国历时返回空串，界面就不显示这一段。 */
export function lunarLabel(date: string): string {
  const found = lunar(date)
  // 闰月在不同浏览器里写成「闰6」或「6bis」
  const name = found && MONTHS[Number(found.month.match(/\d+/)?.[0]) - 1]
  return name ? `农历${/闰|bis/.test(found.month) ? '闰' : ''}${name}月${lunarDay(found.day)}` : ''
}
