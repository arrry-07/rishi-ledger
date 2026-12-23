import { accountPattern, findAccounts } from './accounts'
import { findAmounts, parseChineseNumber } from './amount'
import { CHECK_INCOME, customCategory, matchCategory } from './categories'
import { inferFlow } from './flow'
import type { NLPContext, QueryDSL } from './types'

const PERIOD = '(?:今天|今日|昨天|昨日|前天|本周|这周|这个?星期|这个?礼拜|上周|上个?星期|上个?礼拜|本月|这个?月|当月|上个?月|今年|去年|全年|\\d{1,2}月(?:\\d{1,2}[日号])?|[一二三四五六七八九十]{1,2}月|(?:最近|近|过去)\\s*(?:\\d+|[一二两三四五六七八九十]+)?\\s*个?(?:天|日|周|星期|礼拜|月))'
const FLOW = '(?:支出|收入|花费|开销|开支|消费|结余|花销|进账|账单)'
const QUESTION = [
  /(?:花|用|赚|付|收|存|进账|支出|收入|消费|花费|开销|结余|余额|转|充)(?:了|掉|出去|入)?(?:多少|几块|几笔)/,
  /多少(?:钱|笔)|几笔|每[天日笔月](?:大概|大约)?(?:花|用)?多少/,
  new RegExp(`${FLOW}(?:一共|总共|合计|大概)?(?:是|有)?多少`),
  // 没有问字的短句：本月支出合计、对比上月支出、今天花费
  new RegExp(`^(?:对比|比较|看看|查一?下|查查)?(?:${PERIOD}(?:和|跟|与|比)?){1,2}的?.{0,6}${FLOW}(?:合计|总计|总额|总共|对比|比较|结构|情况|明细)?[?？]?$`),
  new RegExp(`${PERIOD}.{0,8}(?:多少|花销几块)[?？]?$`)
]
/** 叙述里的「多少」：没花多少钱、不记得花了多少。 */
const NARRATIVE = /(?:没|没有|不用|花不了|用不了|要不了)(?:花|用|吃|喝|赚)?(?:了)?多少|不知道花|不记得花|忘了花|忘记花/

export function isQuery(text: string): boolean {
  return !NARRATIVE.test(text) && QUESTION.some((pattern) => pattern.test(text)) && !findAmounts(text).some((hit) => hit.kind === 'unit')
}

const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
type Range = { from: string; to: string }

/** 认出时段，同时给出「上一段」用来对比。word 是原话里对应的字。 */
function readPeriod(text: string, now: Date): { range: Range; previous?: Range; word: string } | undefined {
  const year = now.getFullYear()
  const month = now.getMonth()
  const day = now.getDate()
  const at = (y: number, m: number, d: number) => iso(new Date(y, m, d, 12))
  const today = iso(now)
  const span = (back: number, end = 0): Range => ({ from: at(year, month, day - back), to: at(year, month, day - end) })
  const monday = (now.getDay() + 6) % 7
  const thisMonth = { from: at(year, month, 1), to: today }
  const lastMonth = { from: at(year, month - 1, 1), to: at(year, month, 0) }
  const thisWeek = span(monday)
  const lastWeek = span(monday + 7, monday + 1)
  const thisYear = { from: at(year, 0, 1), to: today }
  const lastYear = { from: at(year - 1, 0, 1), to: at(year - 1, 11, 31) }
  const fixed: Array<[RegExp, Range, Range?]> = [
    [/今天|今日/, span(0), span(1, 1)], [/昨天|昨日/, span(1, 1), span(2, 2)], [/前天/, span(2, 2), span(3, 3)],
    [/本周|这周|这个?(?:星期|礼拜)/, thisWeek, lastWeek], [/上周|上个?(?:星期|礼拜)/, lastWeek],
    [/本月|这个?月|当月/, thisMonth, lastMonth], [/上个?月/, lastMonth], [/今年|全年/, thisYear, lastYear], [/去年/, lastYear]
  ]
  const found = fixed.map(([pattern, range, previous]) => ({ match: text.match(pattern), range, previous })).filter((item) => item.match)
  if (/对比|比较|相比|比/.test(text) && found.length) {
    // 对比上月支出、本月比上月：问的是当前这一段，上一段只用来比
    const current = found.find((item) => item.previous) ?? fixed.map(([, range, previous]) => ({ match: found[0].match, range, previous })).find((item) => item.previous === found[0].range)
    if (current) return { range: current.range, previous: current.previous, word: found.map((item) => item.match?.[0]).join('') }
  }
  if (found[0]?.match) return { range: found[0].range, previous: found[0].previous, word: found[0].match[0] }

  const recent = text.match(/(?:最近|近|过去)\s*(\d+|[一二两三四五六七八九十]+)?\s*个?(天|日|周|星期|礼拜|月)/)
  if (recent) {
    const count = recent[1] ? parseChineseNumber(recent[1]) ?? 1 : 1
    if (recent[2] === '月') return { range: { from: at(year, month - count, day + 1), to: today }, word: recent[0] }
    return { range: span(Math.max(1, count * (/天|日/.test(recent[2]) ? 1 : 7)) - 1), word: recent[0] }
  }
  const named = text.match(/(\d{1,2}|[一二三四五六七八九十]{1,2})月(?:(\d{1,2})[日号])?/)
  const index = named ? parseChineseNumber(named[1]) ?? 0 : 0
  if (named && index >= 1 && index <= 12) {
    const own = index - 1 > month ? year - 1 : year
    if (named[2]) { const date = at(own, index - 1, Number(named[2])); return { range: { from: date, to: date }, word: named[0] } }
    const end = at(own, index, 0)
    return { range: { from: at(own, index - 1, 1), to: end > today ? today : end }, previous: { from: at(own, index - 2, 1), to: at(own, index - 1, 0) }, word: named[0] }
  }
  return undefined
}

/** 去掉问句里的套话，剩下的就是没认出来的条件。 */
function leftover(text: string, words: Array<string | undefined>): string {
  let rest = text
  for (const word of words) if (word) rest = rest.replace(word, '')
  return rest.replace(/多少|几笔|笔数|平均|对比|比较|相比|每[天日笔月]|一共|总共|合计|总计|总额|大概|大约|值得|高光|结余|净结余|支出|收入|花费|开销|开支|消费|花销|进账|账单|余额|转账|提现|充值|结构|情况|明细|有没有|身上|[我的了钱块元花用赚付收存转在上里是有和跟与比多少掉呢吗啊呀吧看查下请问到共，,。！!？?\s]/g, '')
}

function previousWindow(range: Range): Range {
  const start = new Date(`${range.from}T12:00:00`)
  const length = Math.round((new Date(`${range.to}T12:00:00`).getTime() - start.getTime()) / 86_400_000) + 1
  const shift = (days: number) => { const date = new Date(start); date.setDate(date.getDate() - days); return iso(date) }
  return { from: shift(length), to: shift(1) }
}

/** 问句 → 查询条件。missed 是没认出来的条件，界面要告诉用户结果没有按它筛。 */
export function readQuery(input: string, now = new Date(), context: NLPContext = {}): { query: QueryDSL; missed?: string; check?: string } {
  const period = readPeriod(input, now)
  const dateRange = period?.range ?? { from: `${iso(now).slice(0, 7)}-01`, to: iso(now) }
  const aggregation: QueryDSL['aggregation'] = /几笔|多少笔|笔数/.test(input) ? 'count' : /平均|每[天日笔]/.test(input) ? 'avg' : /对比|比较|相比|比(?:上|去|昨)/.test(input) ? 'compare' : 'sum'
  const flow: QueryDSL['flow'] = /结余/.test(input) ? 'net' : /收入|进账|赚/.test(input) ? 'income' : /转账|提现/.test(input) ? 'transfer' : 'expense'
  const byCategory = flow === 'income' || flow === 'expense'
  const words = input.replace(period?.word ?? '', '')
  const ask = words.search(/多少|几块|几笔/)
  const hits = [...words.matchAll(/(收入|进账|赚)|(支出|花费|开销|开支|消费|花销|红包.{0,3}发了|发了.{0,4}红包)|(收(?:了|到)?(?=多少|几块|几笔))|([花付用](?:了|掉|出去)?(?=(?:一共|总共|合计|大概)?(?:多少|几块|几笔)))/g)]
  const closest = (ask >= 0 ? hits.filter((hit) => hit.index < ask).at(-1) : hits.at(-1)) ?? hits[0]
  const direction = closest ? (closest[1] || closest[3] ? 'income' : 'expense') : inferFlow(words)
  const custom = byCategory ? customCategory(words, direction, context, true) : undefined
  const rest = custom ? input.replace(custom.name, '') : input
  const accounts = [...new Set(findAccounts(rest, context.accounts).map((item) => item.name))]
  const topic = rest.replace(period?.word ?? '', '').replace(new RegExp(accountPattern(context.accounts), 'g'), '')
  const selected = byCategory ? direction ?? custom?.flow ?? flow : flow
  const category = custom?.name ?? (selected === 'expense' || selected === 'income' ? matchCategory(topic, selected, context, true) : undefined)
  const missed = category ? '' : customCategory(words, undefined, context, true)?.name ?? leftover(topic, [])
  return {
    query: {
      dateRange,
      flow: selected,
      categoryNames: category ? [category] : undefined,
      accountNames: accounts.length ? accounts : undefined,
      worthyOnly: /值得|高光/.test(input) || undefined,
      aggregation,
      perDay: aggregation === 'avg' && /每[天日]/.test(input) || undefined,
      compareRange: aggregation === 'compare' ? period?.previous ?? previousWindow(dateRange) : undefined
    },
    missed: missed || undefined,
    check: !direction && custom?.flow === 'income' ? CHECK_INCOME : undefined
  }
}

export function parseQueryDSL(input: string, now = new Date(), context: NLPContext = {}): QueryDSL { return readQuery(input, now, context).query }
