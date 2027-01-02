import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createDemoLedger } from '../src/db/demoSeed'
import { parseNaturalLanguage } from '../src/domain/nlp/localParser'
import { queryTransactions } from '../src/domain/nlp/queryEngine'
import { readQuery } from '../src/domain/nlp/queryParser'
import type { LedgerSnapshot } from '../src/domain/types'
import { toDraft } from '../src/lib/draft'
import { CASES, DOC_CASES, TODAY, type ParserCase } from './parserCorpus'

const base = createDemoLedger(new Date(`${TODAY}T12:00:00`))
const extra = ['娱乐', '其他'].map((name, index) => ({ ...base.categories[0], id: `x${index}`, name, sortOrder: 11 + index, monthlyBudgetCents: null }))
const book: LedgerSnapshot = { ...base, categories: [...base.categories, ...extra], assets: [], meta: [] }
const context = { date: TODAY, accounts: book.accounts.map((item) => item.name), categories: book.categories.map((item) => item.name) }

/** 走和界面一样的路径：摘标签 → 解析 → 确认卡草稿。 */
function problems(item: ParserCase): string[] {
  const result = parseNaturalLanguage(item.s.replace(/#\S+/g, '').trim(), context)
  const bad: string[] = []
  const differ = (name: string, got: unknown, want: unknown) => { if (got !== want) bad.push(`${name} ${String(got)}≠${String(want)}`) }
  differ('类型', result.kind, item.q ? 'query' : 'entry')
  if (item.q) {
    if (item.w === '本周') differ('时段', result.query?.dateRange?.from, '2026-12-14')
    else if (item.w && ![...result.query?.categoryNames ?? [], ...result.query?.accountNames ?? []].includes(item.w)) bad.push(`忽略了「${item.w}」`)
    return bad
  }
  const draft = toDraft(result, book, TODAY, [])
  differ('账目数', draft.tx.length, item.t?.length ?? 0)
  differ('记事数', draft.journals.length, item.j ?? 0)
  item.t?.forEach(([type, yuan, category, account], index) => {
    const tx = draft.tx[index]
    if (!tx) return
    differ('金额', Number(tx.amount), yuan)
    if (item.note) differ('备注', tx.note, item.note)
    differ('方向', tx.type, type)
    if (item.check !== undefined) differ('核对', Boolean(result.transactions[index]?.check), item.check)
    if (category) differ('分类', tx.category, category)
    if (account) differ('渠道', tx.account, account)
  })
  if (item.d) [...result.transactions, ...result.journals].forEach((entry) => differ('日期', entry.date, item.d))
  return bad
}

describe('解析器语料', () => {
  // 语料里的日期都按 TODAY 写；查账用的是当前时间，不固定的话一跨周就会失败
  beforeAll(() => { vi.useFakeTimers({ now: new Date(`${TODAY}T12:00:00`) }) })
  afterAll(() => { vi.useRealTimers() })

  it.each([...CASES, ...DOC_CASES].filter((item) => !item.p12).map((item) => [item.s, item] as const))('%s', (_, item) => {
    expect(problems(item)).toEqual([])
  })

  it('拿不准的数字进确认卡并提示核对，不当成记事', () => {
    const first = (text: string) => parseNaturalLanguage(text, context).transactions[0]
    expect(first('水果 8 去散步')).toMatchObject({ amountCents: 800, check: expect.any(String) })
    expect(first('还剩200元').check).toBeTruthy()
    expect(first('满100减20买了洗发水')).toMatchObject({ amountCents: 0, check: expect.any(String) })
    expect(parseNaturalLanguage('奶茶15包子8元', context).transactions.map((item) => [item.amountCents, Boolean(item.check)])).toEqual([[1500, true], [800, false]])
    expect(first('午饭15').check).toBeUndefined()
    const checks = (text: string) => parseNaturalLanguage(text, context).transactions.map((item) => [item.amountCents, Boolean(item.check)])
    for (const item of [...CASES, ...DOC_CASES].filter((entry) => entry.p12)) expect(first(item.s).check, item.s).toBeTruthy()
    expect(checks('午餐 26 元，打车 18.5，AA 了 120 我出一半')).toEqual([[2600, false], [1850, false], [12000, true]])
    expect(checks('晚饭 120，我出一半')).toEqual([[12000, true]])
    expect(checks('午餐 120，打车 30，三个人平摊')).toEqual([[12000, true], [3000, true]])
    expect(checks('两个人平摊，火锅120元')).toEqual([[12000, true]])
    expect(checks('我只出一半，晚饭120元')).toEqual([[12000, true]])
    expect(checks('没买，耳机399元')).toEqual([[39900, true]])
    expect(checks('晚饭120元，每人60元')).toEqual([[12000, true], [6000, true]])
    expect(checks('早饭8元，晚饭120元，每人60元')).toEqual([[800, false], [12000, true], [6000, true]])
    expect(checks('我只出一半，晚饭120元，打车18元')).toEqual([[12000, true], [1800, false]])
    expect(checks('没买，耳机399元，晚饭30元')).toEqual([[39900, true], [3000, false]])
    expect(checks('午餐26元，跟室友拼车去机场，每人35')).toEqual([[2600, false], [3500, true]])
    expect(checks('早饭8元，买了两件衣服各30元')).toEqual([[800, false], [3000, true]])
    expect(parseNaturalLanguage('早饭8元，买了两件衣服各30元', context).transactions[1].amountOptions?.map((o) => o.amountCents)).toEqual([6000, 3000])
    expect(first('买了3杯瑞幸每杯19.5')).toMatchObject({ amountCents: 5850, check: expect.stringContaining('3杯'), amountOptions: [{ amountCents: 5850 }, { amountCents: 1950 }] })
    expect(first('2斤草莓单价28')).toMatchObject({ amountCents: 5600, category: '餐饮', amountOptions: [{ amountCents: 5600 }, { amountCents: 2800 }] })
    expect(first('打车来回各18块')).toMatchObject({ amountCents: 3600, amountOptions: [{ amountCents: 3600 }, { amountCents: 1800 }] })
    expect(first('聚餐每人65共4人')).toMatchObject({ amountCents: 6500, check: expect.stringContaining('AA'), amountOptions: [{ amountCents: 6500 }, { amountCents: 26000 }] })
    expect(first('咖啡买二送一共38')).toMatchObject({ amountCents: 3800, check: undefined })
    expect(first('外卖少送了菜退我12.5')).toMatchObject({ type: 'income', amountCents: 1250 })
    expect(first('退掉一张65的电影票')).toMatchObject({ type: 'income', amountCents: 6500 })
    expect(first('淘宝外套退货到账189')).toMatchObject({ type: 'income', amountCents: 18900 })
    expect(parseNaturalLanguage('外卖少送了菜退我12.5', { date: TODAY }).transactions[0]).toMatchObject({ type: 'income', amountCents: 1250, category: '退款' })
    expect(parseNaturalLanguage('退掉一张65的电影票', { date: TODAY }).transactions[0]).toMatchObject({ type: 'income', amountCents: 6500, category: '退款' })
    expect(parseNaturalLanguage('淘宝外套退货到账189', { date: TODAY }).transactions[0]).toMatchObject({ type: 'income', amountCents: 18900, category: '退款' })
    expect(first('退货快递费12元')).toMatchObject({ type: 'expense', amountCents: 1200 })
    expect(parseNaturalLanguage('申请退款88元，已经到账', { date: TODAY }).transactions[0]).toMatchObject({ type: 'income', amountCents: 8800, category: '退款' })
    expect(parseNaturalLanguage('申请退款88元，已经到账', { date: TODAY }).journals).toEqual([])
    expect(parseNaturalLanguage('申请退款88元，已经到账', { date: TODAY }).notices).toBeUndefined()
    expect(first('还信用卡2000')).toMatchObject({ type: 'transfer', amountCents: 200000, check: expect.stringContaining('账户') })
    for (const phrase of ['申请退款88元还没到账', '申请退款88元，预计明天到账', '退款88元，还没到账']) {
      const pendingRefund = parseNaturalLanguage(phrase, context)
      expect(pendingRefund.transactions, phrase).toEqual([])
      expect(pendingRefund.journals, phrase).toHaveLength(1)
      expect(pendingRefund.notices?.[0], phrase).toContain('尚未到账')
    }
  })

  it.runIf(process.env.PARSER_REPORT).each([['130 句', CASES], ['文档补充', DOC_CASES]] as const)('通过率：%s', (title, cases) => {
    const counted = cases.filter((item) => !item.p12)
    const failed = counted.filter((item) => problems(item).length)
    const groups = [...new Set(counted.map((item) => item.g))].map((name) => { const all = counted.filter((item) => item.g === name); return `${name} ${all.length - all.filter((item) => failed.includes(item)).length}/${all.length}` })
    console.log(`${title}：通过 ${counted.length - failed.length}/${counted.length}\n${groups.join('，')}\n${failed.map((item) => `✗ ${item.s}：${problems(item).join('；')}`).join('\n')}`)
  })
})

describe('查账条件', () => {
  // 2026-12-20 是星期日，一周从星期一算起
  const now = new Date(`${TODAY}T12:00:00`)
  const range = (text: string) => { const { dateRange } = readQuery(text, now, context).query; return `${dateRange?.from}~${dateRange?.to}` }

  it.each([
    ['本周花了多少', '2026-12-14~2026-12-20'], ['上周花了多少', '2026-12-07~2026-12-13'], ['今年花了多少', '2026-01-01~2026-12-20'], ['前天花了多少', '2026-12-18~2026-12-18'],
    ['近7天花了多少', '2026-12-14~2026-12-20'], ['最近一周花了多少', '2026-12-14~2026-12-20'], ['近两周花了多少', '2026-12-07~2026-12-20'], ['12月花了多少', '2026-12-01~2026-12-20'], ['11月花了多少', '2026-11-01~2026-11-30'], ['上个月收入多少', '2026-11-01~2026-11-30']
  ])('%s', (text, want) => expect(range(text)).toBe(want))

  it('一月里问十二月，指的是去年', () => {
    expect(readQuery('12月花了多少', new Date('2027-01-05T12:00:00'), context).query.dateRange).toEqual({ from: '2026-12-01', to: '2026-12-31' })
  })

  it('对比时问的是当前这一段', () => {
    for (const text of ['对比上月支出', '本月比上月多花了多少']) expect(readQuery(text, now, context).query).toMatchObject({ aggregation: 'compare', dateRange: { from: '2026-12-01' }, compareRange: { from: '2026-11-01', to: '2026-11-30' } })
  })

  it('平均每天按天数算，不按笔数算', () => {
    const { query } = readQuery('平均每天花多少', now, context)
    const bill = { ...base.transactions[0], type: 'expense' as const, amountCents: 20000, date: '2026-12-05' }
    expect(queryTransactions([bill], query).averageCents).toBe(1000)
  })

  it('没认出来的条件要说出来', () => {
    expect(readQuery('这个月在小明身上花了多少', now, context).missed).toBe('小明')
    for (const item of CASES.filter((entry) => entry.q)) expect(readQuery(item.s, now, context).missed, item.s).toBeUndefined()
  })
})

describe('内部转账的方向', () => {
  const move = (text: string) => { const item = parseNaturalLanguage(text, context).transactions[0]; return item.type === 'transfer' ? `${item.account}→${item.targetAccount}` : item.type }
  it.each([
    ['银行卡转到支付宝300元', '银行卡→支付宝'], ['从银行卡转500到微信', '银行卡→微信'], ['把现金存进银行卡300元', '现金→银行卡'], ['微信提现200', '微信→银行卡'], ['取现200元', '银行卡→现金'],
    ['用微信还信用卡500元', '微信→银行卡'], ['妈妈用支付宝转到我银行卡1000元', 'income'], ['实习工资3000到银行卡', 'income'], ['给妈妈转了500', 'expense'], ['用支付宝给话费充值50', 'expense']
  ])('%s', (text, want) => expect(move(text)).toBe(want))
})

describe('日期', () => {
  const at = (text: string, date: string) => parseNaturalLanguage(text, { ...context, date })
  beforeAll(() => { vi.useFakeTimers({ now: new Date(`${TODAY}T12:00:00`) }) })
  afterAll(() => { vi.useRealTimers() })

  it.each([['12月25日要考试', TODAY], ['下周二要交作业', TODAY], ['大前天打车28元', '2026-12-17'], ['3天前买书20元', '2026-12-17'], ['上周五聚餐88元', '2026-12-11'], ['十二月十八日买书39.9元', '2026-12-18'], ['今天是正月十五', TODAY], ['昨天的作业写完了', TODAY]])('%s', (text, want) => {
    const result = at(text, TODAY)
    expect([...result.transactions, ...result.journals].map((item) => item.date)).toEqual([want])
    expect(result.notices).toBeUndefined()
  })

  it('两个日期只记一个，并提示分开写', () => {
    const result = at('昨天打车28元，前天晚饭32元', TODAY)
    expect(result.transactions.map((item) => item.date)).toEqual(['2026-12-19', '2026-12-19'])
    expect(result.transactions[1].note).toBe('前天晚饭')
    expect(result.notices?.[0]).toContain('分开写')
    expect(toDraft(result, book, TODAY, [])).toMatchObject({ date: '2026-12-19', notices: [expect.stringContaining('分开写')] })
  })

  it('补记别的日子时，昨天以那一天为准；跨年的月日回到去年', () => {
    expect(at('昨天打车28元', '2026-12-10').transactions[0].date).toBe('2026-12-09')
    vi.setSystemTime(new Date('2027-01-03T12:00:00'))
    expect(at('12月30日买书20元', '2027-01-03').transactions[0].date).toBe('2026-12-30')
    vi.setSystemTime(new Date(`${TODAY}T12:00:00`))
  })
})

describe('心情', () => {
  const note = (text: string) => parseNaturalLanguage(text, context).journals[0]
  it.each([['今天不开心', '低落', false], ['不太高兴，什么都不想做', '低落', false], ['今天很累', '累', false], ['考完试很开心', '开心', true], ['积累了不少单词', undefined, false]])('%s', (text, mood, highlight) => {
    expect(note(text)).toMatchObject({ highlight })
    expect(note(text).mood).toBe(mood)
  })
  it('「不值得」不算高光，也不算值得的花费', () => {
    const result = parseNaturalLanguage('这顿饭不值得，花了88元', context)
    expect(result.transactions[0].worthy).toBe(false)
    expect(result.journals.every((item) => !item.highlight)).toBe(true)
  })
})
