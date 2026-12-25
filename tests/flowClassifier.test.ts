import { describe, expect, it } from 'vitest'
import { createDemoLedger } from '../src/db/demoSeed'
import { createReviewSession, editReviewRow, extractFile, groupReviewRows, resolveFlowReview, sessionToCommitPayload, type ImportCandidate } from '../src/domain/import'

const ledger = { ...createDemoLedger(), transactions: [] }
const sample = (changes: Partial<ImportCandidate> = {}): ImportCandidate => ({
  source: 'file_local', date: '2030-04-17', time: '14:12', amountCents: 2345, type: 'expense',
  category: '转账', account: '支付宝', counterparty: '', note: '支付宝小荷包转入', ...changes
})

describe('导入资金流审核', () => {
  it('本人小荷包自动攒与转出默认忽略，区分共同钱包和归属不明的转入', () => {
    const session = createReviewSession([
      sample({ note: '支付宝小荷包自动攒' }),
      sample({ note: '支付宝小荷包转出', type: 'income' }),
      sample({ note: '支付宝小荷包 · 共同钱包转入' }),
      sample()
    ], ledger)
    expect(groupReviewRows(session)).toMatchObject({
      ignored: [
        { flowReviewKind: 'internal_transfer', flowReviewReason: expect.stringContaining('默认跳过'), selected: false, confirmed: true },
        { flowReviewKind: 'internal_transfer', selected: false, confirmed: true }
      ],
      needs_check: [
        { flowReviewKind: 'shared_wallet', type: 'expense', selected: true, confirmed: false, candidate: { check: expect.stringContaining('外部共同小荷包') } },
        { flowReviewKind: 'uncertain_transfer', selected: true, confirmed: false, candidate: { check: expect.stringContaining('无法确定') } }
      ]
    })
  })

  it('区分明确的两个账本账户与同平台钱包、普通充值消费和退费', () => {
    const session = createReviewSession([
      sample({ note: '支付宝小荷包转出', type: 'income', account: '小荷包', targetAccount: '支付宝' }),
      sample({ note: '本人账户转入', account: '银行卡', targetAccount: '支付宝' }),
      sample({ note: '余额宝赎回', type: 'income' }),
      sample({ note: '信用卡还款' }),
      sample({ note: '手机充值' }),
      sample({ note: '信用卡还款手续费', amountCents: 125 }),
      sample({ note: '余额宝收益', type: 'income' })
    ], ledger)
    expect(session.rows.map(row => [row.type, row.selected, row.flowReviewKind])).toEqual([
      ['income', false, 'internal_transfer'], ['transfer', false, 'internal_transfer'],
      ['income', false, 'internal_transfer'], ['expense', false, 'internal_transfer'],
      ['expense', true, undefined], ['expense', true, undefined], ['income', true, undefined]
    ])
    expect(session.rows[1]).toMatchObject({ type: 'transfer', selected: false, accountId: 'account-bank', targetAccountId: 'account-alipay' })
  })

  it('同名同类型批量确认或跳过，保留其他待核对项目', () => {
    const baseline = createReviewSession([
      sample(), sample({ time: '15:00' }), sample({ note: '支付宝小荷包 · 共享转入', time: '16:30' })
    ], ledger)
    const confirmed = resolveFlowReview(baseline, 'row-0', 'confirm_income', true)
    expect(groupReviewRows(confirmed).ready).toMatchObject([{ type: 'income', selected: true }, { type: 'income', selected: true }])
    expect(groupReviewRows(confirmed).needs_check).toHaveLength(1)
    expect(groupReviewRows(resolveFlowReview(baseline, 'row-0', 'skip_internal', true)).ignored).toHaveLength(2)
    expect(groupReviewRows(baseline).needs_check).toHaveLength(3)
  })

  it('恢复内部划转为实际支出，转账确认需要不同账户', () => {
    const baseline = createReviewSession([
      sample({ note: '支付宝小荷包自动攒' }),
      sample({ targetAccount: '银行卡' })
    ], ledger)
    const withExpense = resolveFlowReview(baseline, 'row-0', 'confirm_expense')
    const withTransfer = resolveFlowReview(withExpense, 'row-1', 'confirm_transfer')
    expect(sessionToCommitPayload(withTransfer).transactions.map(row => [row.type, row.targetAccountId])).toEqual([
      ['expense', undefined], ['transfer', 'account-bank']
    ])
    expect(groupReviewRows(resolveFlowReview(createReviewSession([sample()], ledger), 'row-0', 'confirm_transfer')).needs_check).toHaveLength(1)
  })

  it('VIVO 常用列名直接离线解析并进入同一审核规则', async () => {
    const csv = '账本,消费时间,收支,金额,资金账户,支付渠道,交易对象,备注\n日常,2030-04-17 14:12,支出,23.45,支付宝,移动支付,支付宝小荷包,自动攒'
    const extraction = await extractFile({ name: 'sample.csv', bytes: new TextEncoder().encode(csv) })
    expect(extraction.candidates).toMatchObject([{ account: '支付宝', counterparty: '支付宝小荷包' }])
    expect(groupReviewRows(createReviewSession(extraction.candidates, ledger)).ignored).toHaveLength(1)
  })

  it('标准支付宝分类为转账时，平台默认目标不能把不明小荷包变成内部转账', async () => {
    const csv = '支付宝交易账单\n交易时间,交易分类,交易对方,商品说明,收/支,金额,交易单号\n2030-04-17 14:12:00,转账,小荷包,转入,支出,23.45,SYNTHETIC'
    const extraction = await extractFile({ name: 'sample.csv', bytes: new TextEncoder().encode(csv) })
    const session = createReviewSession(extraction.candidates, ledger)
    expect(groupReviewRows(session).needs_check).toMatchObject([{ flowReviewKind: 'uncertain_transfer', selected: true, targetAccountId: undefined }])
  })

  it('标准微信零钱充值和提现在账本保留正确转账方向', async () => {
    const csv = '微信支付账单\n交易时间,交易类型,交易对方,商品,收/支,金额(元),交易单号\n'
      + '2030-04-17 14:12:00,充值,,零钱充值,支出,23.45,SYNTHETIC-A\n2030-04-18 14:12:00,提现,,零钱提现,收入,23.45,SYNTHETIC-B'
    const extraction = await extractFile({ name: 'sample.csv', bytes: new TextEncoder().encode(csv) })
    const session = createReviewSession(extraction.candidates, ledger)
    expect(session.rows.map(row => [row.type, row.selected, row.flowReviewKind, row.accountId, row.targetAccountId])).toEqual([
      ['transfer', false, 'internal_transfer', 'account-bank', 'account-wechat'],
      ['transfer', false, 'internal_transfer', 'account-wechat', 'account-bank']
    ])
    const selected = session.rows.reduce((current, row) => editReviewRow(current, row.id, { selected: true }), session)
    expect(sessionToCommitPayload(selected).transactions).toMatchObject([
      { type: 'transfer', accountId: 'account-bank', targetAccountId: 'account-wechat' },
      { type: 'transfer', accountId: 'account-wechat', targetAccountId: 'account-bank' }
    ])
  })

  it('覆盖本人账户内部流通、外部转账和真实收益费用', () => {
    const internalNotes = [
      '零钱提现', '微信提现', '零钱充值', '零钱通转入', '从零钱通转出',
      '余额提现', '支付宝提现', '提现-招商银行', '余额宝申购', '余额宝赎回',
      '小荷包自动攒', '小荷包转出', '花呗还款', '信用卡还款', '银行卡充值', '内部转账'
    ]
    const internal = createReviewSession(internalNotes.map((note, index) => sample({ note, amountCents: 2345 + index })), ledger)
    expect(internal.rows.every(row => row.selected === false && row.confirmed === true && row.flowReviewKind === 'internal_transfer')).toBe(true)
    expect(internal.rows.every(row => row.flowReviewReason?.includes('本人账户内部流通'))).toBe(true)

    const external = createReviewSession([
      sample({ note: '转给朋友', amountCents: 2345 }), sample({ note: '转账到银行卡', type: 'transfer', amountCents: 2346 }), sample({ note: '跨行转账', type: 'transfer', amountCents: 2347 })
    ], ledger)
    expect(external.rows.map(row => [row.selected, row.confirmed, row.flowReviewKind])).toEqual([
      [true, false, 'shared_wallet'], [true, false, 'uncertain_transfer'], [true, false, 'uncertain_transfer']
    ])
    expect(external.rows[1].flowReviewReason).toContain('真实支出')

    const realFlows = createReviewSession([
      sample({ note: '提现手续费', amountCents: 2345 }), sample({ note: '还款手续费', amountCents: 2346 }), sample({ note: '服务费', amountCents: 2347 }),
      sample({ note: '零钱通收益', type: 'income', amountCents: 2348 }), sample({ note: '余额宝收益', type: 'income', amountCents: 2349 }), sample({ note: '理财收益', type: 'income', amountCents: 2350 }),
      sample({ note: '手机充值', amountCents: 2351 }), sample({ note: '话费充值', amountCents: 2352 }), sample({ note: '校园卡充值', amountCents: 2353 }), sample({ note: '燃气充值', amountCents: 2354 }),
      sample({ note: '消费退款', type: 'income', amountCents: 2355 }),
      sample({ note: '美团共享单车', category: '交通出行', amountCents: 200 }), sample({ note: '和朋友吃火锅', category: '餐饮', amountCents: 8800 })
    ], ledger)
    expect(realFlows.rows.every(row => row.selected && row.confirmed && row.flowReviewKind === undefined)).toBe(true)
  })
})
