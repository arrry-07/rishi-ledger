import { describe, expect, it } from 'vitest'
import { createDemoLedger } from '../src/db/demoSeed'
import { canCommitSession, createReviewSession, extractOfflineText, reviewBucket } from '../src/domain/import'

describe('离线多日文本（合成样本）', () => {
  it('切分多笔金额、继承行间日期，按基准日解析相对日期', () => {
    const parsed = extractOfflineText([
      '2026-12-20 午餐 24.5 微信', '08:25 便利店 3.80', '12月21日 地铁3元 咖啡18', '昨日 退款 +35.00'
    ].join('\n'), { date: '2026-12-25', categories: ['餐饮', '交通出行', '退款', '日用数码'] })
    expect(parsed.map(row => [row.date, row.time, row.note, row.type, row.amountCents, row.category, row.account])).toEqual([
      ['2026-12-20', '12:00', '午餐', 'expense', 2450, '餐饮', '微信'],
      ['2026-12-20', '08:25', '便利店', 'expense', 380, '日用数码', ''],
      ['2026-12-21', '12:00', '地铁', 'expense', 300, '交通出行', ''],
      ['2026-12-21', '12:00', '咖啡', 'expense', 1800, '餐饮', ''],
      ['2026-12-24', '12:00', '退款', 'income', 3500, '退款', '']
    ])
  })

  it('小票 OCR 略过汇总、单号、件数，含糊金额与缺日期的账进待核对', () => {
    const parsed = extractOfflineText([
      '购物小票', '开场饮料 ¥6.00', '日期：2026-12-20', '咖啡 2 杯 ¥28.25',
      '面包 18左右', '模糊小票', '停车 10~30元', '合计 52.25', '收银员 合成编号', '订单号: SYNTHETIC-A001'
    ].join('\n'))
    expect(parsed.map(row => row.amountCents)).toEqual([600, 2825, 1800, 0, 0])
    expect(parsed.map(row => Boolean(row.check))).toEqual([true, false, true, true, true])
    const ledger = { ...createDemoLedger(), transactions: [] }
    const session = createReviewSession(parsed, ledger)
    expect(session.rows.map(row => reviewBucket(row, ledger))).toEqual(['needs_check', 'ready', 'needs_check', 'needs_check', 'needs_check'])
    expect(canCommitSession(session)).toBe(false)
  })

  it('无效日期切断日期继承，带全角数字、金额符号和时刻的下一组仍可用', () => {
    const rows = extractOfflineText('**笔记**\n2026-02-30\n咖啡10\n２０２６年３月１日 ９：３０\n公交　￥２．１０')
    expect(rows.slice(-2)).toMatchObject([
      { date: '', note: '咖啡', amountCents: 1000, check: '请核对日期' },
      { date: '2026-03-01', note: '公交', amountCents: 210 }
    ])
  })

  it('从失败分段恢复时继承此前的日期，只生成待处理行', () => {
    const prefix = '2026-12-20\n咖啡10\n'
    const rows = extractOfflineText(prefix + '地铁3元\n12月21日 午餐20', { date: '2026-12-25' }, prefix.length)
    expect(rows.map(row => [row.date, row.note, row.amountCents])).toEqual([
      ['2026-12-20', '地铁', 300], ['2026-12-21', '午餐', 2000]
    ])
  })
})
