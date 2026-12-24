import { describe, expect, it } from 'vitest'
import { createDemoLedger } from '../src/db/demoSeed'
import { classifyMerchantLocally, createReviewSession, editReviewRow, type ImportCandidate } from '../src/domain/import'

const candidate = (note: string, type: ImportCandidate['type'] = 'expense', category = ''): ImportCandidate => ({
  date: '2026-12-20', time: '12:00', amountCents: 510, type, category, account: '微信', note, counterparty: '', source: 'file_local'
})

describe('离线商户分类', () => {
  it.each([
    ['京东外卖', '餐饮'], ['霸王茶姬', '餐饮'], ['铁路12306', '交通出行'], ['中石化', '交通出行'], ['罗森', '日用百货'],
    ['优衣库', '服饰'], ['猫眼', '娱乐'], ['Steam 订阅', '娱乐'], ['图书教材', '学习成长'], ['国家电网', '居住'],
    ['连锁药房', '医疗'], ['中国电信话费', '通讯'], ['电子键盘', '数码'], ['随礼红包', '人情往来']
  ])('%s 匹配账本已有的支出分类 %s', (note, category) => {
    expect(classifyMerchantLocally(candidate(note), { categories: [category] }).category).toBe(category)
  })

  it.each([['代发薪资', '工资'], ['助学金', '奖学金'], ['退款成功', '退款'], ['压岁钱', '红包'], ['银行结息', '利息'], ['转入款', '转账收入']])('识别收入 %s', (note, category) => {
    expect(classifyMerchantLocally(candidate(note, 'income'), { categories: [category] }).category).toBe(category)
  })

  it('自定义同义分类可优先使用，删除与不同收支方向分类不可用', () => {
    const source = candidate('奶茶小铺')
    expect(classifyMerchantLocally(source, { categoryRows: [
      { id: 'custom-1', name: '奶茶', flow: 'expense', deletedAt: 2 },
      { id: 'custom-2', name: '美食', flow: 'income', deletedAt: null },
      { id: 'custom-3', name: '餐饮', flow: 'expense', deletedAt: null }
    ] }).category).toBe('餐饮')
    expect(classifyMerchantLocally(source, { categories: ['奶茶', '餐饮'] }).category).toBe('奶茶')
    expect(classifyMerchantLocally(source, { categories: ['生活费'] })).toBe(source)
    expect(classifyMerchantLocally(source)).toBe(source)
  })

  it('审核初始分类来自本地规则，手动编辑后继续保留', () => {
    const ledger = { ...createDemoLedger(), transactions: [] }
    const session = createReviewSession([candidate('罗森'), candidate('罗森', 'expense', '餐饮')], ledger)
    expect(session.rows.map(row => row.categoryId)).toEqual(['cat-digital', 'cat-food'])
    const edited = editReviewRow(session, 'row-0', { categoryId: 'cat-other' })
    expect(edited.rows[0].categoryId).toBe('cat-other')
    expect(edited.rows[0].candidate).not.toBe(session.rows[0].candidate)
  })
})
