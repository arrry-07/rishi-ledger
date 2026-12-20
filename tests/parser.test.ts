import { describe, expect, it } from 'vitest'
import { createDemoLedger } from '../src/db/demoSeed'
import { parseNaturalLanguage } from '../src/domain/nlp/localParser'
import type { LedgerSnapshot } from '../src/domain/types'
import { toDraft } from '../src/lib/draft'
import { CASES, DOC_CASES, TODAY, type ParserCase } from './parserCorpus'

/** 已修到第几批：1 金额和分段，2 方向、转账和查账，3 日期、分类和渠道。 */
const DONE = 1

const base = createDemoLedger(new Date(`${TODAY}T12:00:00`))
const extra = ['娱乐', '其他'].map((name, index) => ({ ...base.categories[0], id: `x${index}`, name, sortOrder: 11 + index, monthlyBudgetCents: null }))
const book: LedgerSnapshot = { ...base, categories: [...base.categories, ...extra], assets: [], meta: [] }
const context = { date: TODAY, accounts: book.accounts.map((item) => item.name), categories: book.categories.map((item) => item.name) }

/** 走和界面一样的路径：摘标签 → 解析 → 确认卡草稿。 */
function problems(item: ParserCase, batch: number): string[] {
  const result = parseNaturalLanguage(item.s.replace(/#\S+/g, '').trim(), context)
  const bad: string[] = []
  const differ = (name: string, got: unknown, want: unknown) => { if (got !== want) bad.push(`${name} ${String(got)}≠${String(want)}`) }
  if (/查账|P8/.test(item.g) && batch < 2 || item.g === '文档 P9' && batch < 3) return bad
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
    if (batch >= 2) differ('方向', tx.type, type)
    if (batch >= 3 && category) differ('分类', tx.category, category)
    if (batch >= 3 && account) differ('渠道', tx.account, account)
  })
  if (batch >= 3 && item.d) [...result.transactions, ...result.journals].forEach((entry) => differ('日期', entry.date, item.d))
  return bad
}

describe('解析器语料', () => {
  it.each([...CASES, ...DOC_CASES].filter((item) => !item.p12).map((item) => [item.s, item] as const))('%s', (_, item) => {
    expect(problems(item, DONE)).toEqual([])
  })

  it('拿不准的数字进确认卡并提示核对，不当成记事', () => {
    const first = (text: string) => parseNaturalLanguage(text, context).transactions[0]
    expect(first('水果 8 去散步')).toMatchObject({ amountCents: 800, check: expect.any(String) })
    expect(first('还剩200元').check).toBeTruthy()
    expect(first('满100减20买了洗发水')).toMatchObject({ amountCents: 0, check: expect.any(String) })
    expect(parseNaturalLanguage('奶茶15包子8元', context).transactions.map((item) => [item.amountCents, Boolean(item.check)])).toEqual([[1500, true], [800, false]])
    expect(first('午饭15').check).toBeUndefined()
    for (const item of CASES.filter((entry) => entry.p12)) expect(first(item.s).check, item.s).toBeTruthy()
  })

  it.runIf(process.env.PARSER_REPORT).each([['130 句', CASES], ['文档补充', DOC_CASES]] as const)('通过率：%s', (title, cases) => {
    const counted = cases.filter((item) => !item.p12)
    const failed = counted.filter((item) => problems(item, 3).length)
    const groups = [...new Set(counted.map((item) => item.g))].map((name) => { const all = counted.filter((item) => item.g === name); return `${name} ${all.length - all.filter((item) => failed.includes(item)).length}/${all.length}` })
    console.log(`${title}：通过 ${counted.length - failed.length}/${counted.length}\n${groups.join('，')}\n${failed.map((item) => `✗ ${item.s}：${problems(item, 3).join('；')}`).join('\n')}`)
  })
})
