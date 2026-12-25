import { describe, expect, it } from 'vitest'
import { createDemoLedger } from '../src/db/demoSeed'
import { createReviewSession, editReviewRow, extractFile, sessionToCommitPayload, type ImportCandidate } from '../src/domain/import'

const ledger = { ...createDemoLedger(), transactions: [] }
const file = (changes: Partial<ImportCandidate> = {}): ImportCandidate => ({
  source: 'file_local', date: '2030-01-31', time: '23:55', type: 'expense', amountCents: 1800,
  category: '其他', account: '中国农业银行', note: '印刷 · 桐城书屋', counterparty: '桐城书屋', ...changes
})

describe('跨来源去重证据', () => {
  it('微信、支付宝、VIVO 同时间与商户可跨账户硬去重', async () => {
    const sources = [
      '微信支付账单\n交易时间,交易类型,交易对方,商品,收/支,金额(元),交易单号\n2030-01-31 23:55:00,消费,桐城书屋,印刷,支出,18,W-SYNTH',
      '支付宝交易账单\n交易时间,交易分类,交易对方,商品说明,收/支,金额,交易单号\n2030-01-31 23:56:00,购物,桐城书屋东门店,商品,支出,18,A-SYNTH',
      'VIVO 记账\n消费时间,收支,金额,资金账户,交易对象,备注\n2030-01-31 23:57:00,支出,18,中国农业银行,桐城书屋,校园印刷'
    ]
    const candidates = (await Promise.all(sources.map(csv => extractFile({ name: 'example.csv', bytes: new TextEncoder().encode(csv) })))).flatMap(result => result.candidates)
    const session = createReviewSession(candidates, ledger)
    expect(session.rows.map(row => row.accountId)).toEqual(['account-wechat', 'account-alipay', 'account-bank'])
    expect(session.rows.slice(1)).toMatchObject(Array.from({ length: 2 }, () => ({
      duplicateKind: 'hard', selected: false, duplicateReason: expect.stringContaining('高度一致'),
      duplicateOf: { source: 'batch', id: 'row-0', time: '23:55', amountCents: 1800, accountName: '微信' }
    })))
  })

  it('时间差、跨月午夜和仅时间近的跨来源候选保留软重复证据', () => {
    const [existing] = sessionToCommitPayload(createReviewSession([file()], ledger)).transactions
    const standard = { ...existing, source: 'csv_wechat' as const, accountId: 'account-wechat' }
    const session = createReviewSession([
      file({ time: '23:49' }),
      file({ date: '2030-02-01', time: '00:04' }),
      file({ time: '23:41', note: '麦田摄影', counterparty: '麦田摄影' }),
      file({ date: '2030-02-01', time: '00:09' }),
      file({ date: '2030-02-01', time: '00:11' }),
      file({ date: '2030-02-01', time: '00:04', type: 'income' })
    ], { ...ledger, transactions: [standard] })
    expect(session.rows.map(row => row.duplicateKind)).toEqual(['soft', 'soft', 'soft', 'soft', undefined, undefined])
    for (const row of session.rows.slice(0, 3)) expect(row).toMatchObject({
      selected: false, duplicateReason: expect.stringContaining('疑似重复'),
      duplicateOf: { source: 'existing', id: standard.id, date: '2030-01-31', time: '23:55', amountCents: 1800,
        note: '印刷 · 桐城书屋', accountName: '微信' }
    })
    expect(session.rows[1].duplicateReason).toContain('9 分钟')
    expect(session.rows[3].duplicateReason).toContain('14 分钟')
    expect(editReviewRow(session, 'row-1', { selected: true }).rows[1]).toMatchObject({ duplicateKind: 'soft', selected: true })
  })

  it('商户冲突时，近时间和相同商品只触发软提示；单号仍优先', () => {
    const [existing] = sessionToCommitPayload(createReviewSession([file({ fingerprint: 'synthetic-order' })], ledger)).transactions
    const session = createReviewSession([
      file({ note: '印刷 · 老街文具', counterparty: '老街文具' }),
      file({ fingerprint: 'synthetic-order', date: '2030-02-02' })
    ], { ...ledger, transactions: [{ ...existing, source: 'csv_alipay' }] })
    expect(session.rows).toMatchObject([
      { duplicateKind: 'soft', selected: false },
      { duplicateKind: 'hard', selected: false, duplicateReason: '单号指纹完全一致', duplicateOf: { id: existing.id } }
    ])
  })

  it('表格只有日期时，默认的十二点不能作为跨来源硬去重证据', async () => {
    const csv = 'VIVO 记账\n消费时间,收支,金额,资金账户,交易对象,备注\n2030-01-31,支出,18,银行卡,桐城书屋,印刷'
    const { candidates } = await extractFile({ name: 'example.csv', bytes: new TextEncoder().encode(csv) })
    const [existing] = sessionToCommitPayload(createReviewSession([file({ time: '12:00' })], ledger)).transactions
    const session = createReviewSession(candidates, { ...ledger, transactions: [{ ...existing, source: 'csv_alipay' }] })
    expect(session.rows[0]).toMatchObject({ duplicateKind: 'soft', candidate: { timeEstimated: true } })
    expect(session.rows[0].duplicateReason).not.toContain('0 分钟')
  })

  it('文本写法完全不同时，时间、分类、支付渠道和消费语义提供软提示', () => {
    const purchased = file({ time: '23:55', note: '平台代收 · 饿了么', counterparty: '饿了么', category: '餐饮', account: '支付宝' })
    const [existing] = sessionToCommitPayload(createReviewSession([purchased], ledger)).transactions
    const session = createReviewSession([
      file({ date: '2030-02-01', time: '00:07', note: '加班晚饭', counterparty: '', category: '餐饮', account: '银行卡' })
    ], { ...ledger, transactions: [{ ...existing, source: 'csv_alipay' }] })
    expect(session.rows[0]).toMatchObject({ duplicateKind: 'soft', selected: false, duplicateOf: { id: existing.id } })
    expect(session.rows[0].duplicateReason).toMatch(/跨午夜.*12 分钟.*消费语义相近.*账本分类相同.*支付渠道兼容/)
  })

  it('已知品牌别名只作为软证据，不靠品牌或语义合并独立消费', () => {
    const [existing] = sessionToCommitPayload(createReviewSession([
      file({ time: '09:36', note: '星巴克城东店', counterparty: '星巴克城东店', category: '餐饮' })
    ], ledger)).transactions
    const session = createReviewSession([file({
      time: '09:37', account: '微信', note: 'Starbucks Downtown', counterparty: 'Starbucks Downtown', category: '餐饮'
    })], { ...ledger, transactions: [{ ...existing, source: 'csv_wechat' }] })
    expect(session.rows[0]).toMatchObject({ duplicateKind: 'soft', duplicateReason: expect.stringContaining('品牌线索一致（星巴克）') })
  })
})
