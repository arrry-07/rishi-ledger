import { describe, expect, it, vi } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { createDemoLedger } from '../src/db/demoSeed'
import { parseWechatCsv } from '../src/domain/csv/wechatParser'
import { parseAlipayCsv } from '../src/domain/csv/alipayParser'
import { normalizeLedger } from '../src/domain/sync/ledgerInput'
import {
  canCommitSession, classifyFile, confirmReviewRow, createReviewSession, editReviewRow, extractFile,
  groupReviewRows, recategorizeSameName, redactTableSample, sessionToCommitPayload, setBatchAccount,
  type ImportCandidate, type PdfEngine
} from '../src/domain/import'

const ledger = { ...createDemoLedger(), transactions: [] }
const wechat = '微信支付账单\n交易时间,交易类型,交易对方,商品,收/支,金额(元),当前状态,交易单号\n2024-02-10 10:11:12,消费,食堂,包子,支出,2.50,支付成功,W01'
const alipay = '交易时间,交易分类,交易对方,商品说明,收/支,金额,交易订单号\n2024-02-10 18:11:12,购物,书店,教材,支出,36.80,A01'
function candidate(changes: Partial<Extract<ImportCandidate, { source: 'file_local' | 'file_ai' }>> = {}): ImportCandidate {
  return { source: 'file_local', date: '2024-02-10', time: '09:05', amountCents: 510, type: 'expense', category: '其他', account: '微信', note: '面包店 · 早餐', counterparty: '面包店', ...changes }
}

describe('文件预检', () => {
  it('未知表头从首个多列行前一行采样并保留正常列', () => {
    const rows = [...Array(15).fill(['单列提示', '', ' ']), ['何时', '手机号', '实付'], ['昨天', 'hidden', '3']]
    expect(redactTableSample(rows)).toEqual([['单列提示', ' '], ['何时', '实付'], ['昨天', '3']])
  })

  it('仅按表头排除敏感列，正文即使等于敏感列名也保留并掩码', () => {
    const keep = ['日期', '金额', '账户', '支付方式', '付款账户', '商品', '备注', '名称', 'account', 'payType', 'name', 'description', 'remark']
    const body = ['2026-12-25', '20', '银行卡', '校园卡', '账号', '手机', '外卖订单', '手机话费', 'card', 'phone', '订单号', '12345678901', 'a'.repeat(70)]
    const drop = ['交易单号', '流水号', '银行卡号', '证件号', '身份证号', '对方账号', 'order_id', 'card_no', 'phone', 'account_number']
    const rows = [['账本交易流水'], [...keep, ...drop], [...body, ...drop.map(() => 'private')]]
    expect(redactTableSample(rows).slice(1)).toEqual([keep, [...body.slice(0, -2), '***', 'a'.repeat(60)]])
    const noDate = [['账户', '备注'], ['card', '手机'], ['校园卡', '外卖订单']]
    expect(redactTableSample(noDate)).toEqual(noDate)
  })

  it('分类并拒绝未知类型', async () => {
    for (const name of ['xlsx', 'xls', 'csv', 'tsv', 'zip', 'pdf', 'docx', 'txt', 'md', 'json']) expect(classifyFile('A.' + name.toUpperCase())).toBe(name)
    expect(classifyFile('a.jpg')).toBe('image')
    expect(classifyFile('a.exe')).toBeUndefined()
    await expect(extractFile({ name: 'a.exe', bytes: strToU8('x') })).rejects.toThrow('不支持')
    expect((await extractFile({ name: 'a.tsv', bytes: strToU8('日期\t金额\n今天\t2') })).tables[0][1]).toEqual(['今天', '2'])
    const readXls = vi.fn(async () => [[['日期', '金额'], ['今天', '2']]])
    expect((await extractFile({ name: 'a.xls', bytes: strToU8('example') }, { xls: { readXls } })).tables).toHaveLength(1)
  })

  it.each([wechat, alipay])('标准 CSV 和 XLSX 命中旧解析器并保留相同指纹 %#', async text => {
    const expected = await (text === wechat ? parseWechatCsv : parseAlipayCsv)(text)
    const csv = await extractFile({ name: '账单.csv', bytes: strToU8(text) })
    const xml = text.split('\n').map(row => '<row>' + row.split(',').map(cell => '<c t="inlineStr"><is><t>' + cell + '</t></is></c>').join('') + '</row>').join('')
    const xlsx = await extractFile({ name: '账单.xlsx', bytes: zipSync({ 'xl/worksheets/sheet1.xml': strToU8('<worksheet>' + xml + '</worksheet>') }) })
    expect(csv.candidates).toEqual(expected.rows)
    expect(xlsx.candidates).toEqual(expected.rows)
    expect(xlsx.tables).toEqual([])
  })

  it('PDF 引擎可注入，混排时保留扫描页并提示截断', async () => {
    const blob = new Blob(['scan'])
    const pdf: PdfEngine = { async extractPdf() {
      return { textPages: [{ page: 1, text: '午餐' }], scannedPageImages: [{ page: 2, blob }], totalPages: 60, truncated: true }
    } }
    const result = await extractFile({ name: 'receipt.pdf', bytes: strToU8('%PDF') }, { pdf })
    expect(result.texts).toEqual(['午餐'])
    expect(result.images).toEqual([blob])
    expect(result.warnings[0]).toContain('60')
  })

  it('仅发前十二行，订单、卡号、身份证和电话列不会被发送', () => {
    const rows = [['交易订单号', '银行卡号', '身份证号码', '手机号', '备注'], ...Array(13).fill(['abc', 'abc', 'abc', 'abc', '电话 12345678901'])]
    expect(redactTableSample(rows)).toEqual([['备注'], ...Array(11).fill(['电话 ***'])])
  })
})

describe('多日审核和提交', () => {
  it('账户优先精确匹配，再按类型或名称匹配，转入账户同理', () => {
    const accounts = [...ledger.accounts.map(a => a.kind === 'bank' ? { ...a, name: '日常卡' } : a),
      { ...ledger.accounts[2], id: 'specific', name: '招商银行' }]
    const rows = ['招商银行', '农业银行', '信用卡', '云闪付', '零钱', '花呗', '余额', '备用现金', '未知']
      .map(account => candidate({ account }))
    rows.push(candidate({ type: 'transfer', account: '支付宝余额', targetAccount: '工商银行' }))
    const session = createReviewSession(rows, { ...ledger, accounts }, 'account-cash')
    expect(session.rows.map(row => row.accountId)).toEqual(['specific', 'account-bank', 'account-bank', 'account-bank',
      'account-wechat', 'account-alipay', 'account-alipay', 'account-cash', 'account-cash', 'account-alipay'])
    expect(session.rows.at(-1)?.targetAccountId).toBe('account-bank')
    const other = { ...ledger.accounts[2], kind: 'other' as const, name: '主银行卡' }
    expect(createReviewSession([rows[1]], { ...ledger, accounts: [accounts[0], other] }).rows[0].accountId).toBe(other.id)
  })

  it('同批标准账单只留首行，硬重复不能重新选中，删除后允许重导', async () => {
    const [tx] = (await parseWechatCsv(wechat)).rows
    const session = createReviewSession([tx, tx], ledger)
    expect(groupReviewRows(session).duplicate).toHaveLength(1)
    expect(editReviewRow(session, 'row-1', { selected: true }).rows[1].selected).toBe(false)
    const { transactions } = sessionToCommitPayload(session)
    expect(transactions[0].id).toBe(tx.id)
    expect(canCommitSession(createReviewSession([tx], { ...ledger, transactions }))).toBe(false)
    expect(canCommitSession(createReviewSession([tx], { ...ledger, transactions: [{ ...transactions[0], deletedAt: 1 }] }))).toBe(true)
  })

  it('旧退款指纹按方向和时间核对，不能吞掉后一天退款', async () => {
    const [refund] = (await parseWechatCsv(wechat + '\n2024-02-11 11:10:00,退款,食堂,包子,收入,2.50,退款成功,W01')).rows.slice(1)
    const [tx] = sessionToCommitPayload(createReviewSession([refund], ledger)).transactions
    const old = { ...tx, fingerprint: refund.legacyFingerprint }
    expect(createReviewSession([refund], { ...ledger, transactions: [old] }).rows[0].duplicateKind).toBe('hard')
    expect(createReviewSession([refund], { ...ledger, transactions: [{ ...old, date: '2024-02-10' }] }).rows[0].duplicateKind).toBeUndefined()
  })

  it('同日同额同方向，账户或核心词相同才软提示，手动恢复后可提交', () => {
    const { transactions } = sessionToCommitPayload(createReviewSession([candidate()], ledger))
    const session = createReviewSession([
      candidate({ note: '地铁' }), candidate({ note: '面包店晚餐', account: '支付宝' }),
      candidate({ type: 'income' }), candidate({ date: '2024-02-11' }), candidate({ amountCents: 511 })
    ], { ...ledger, transactions })
    expect(session.rows.map(row => row.duplicateKind)).toEqual(['soft', 'soft', undefined, undefined, undefined])
    expect(groupReviewRows(session).duplicate).toHaveLength(2)
    const restored = editReviewRow(session, 'row-0', { selected: true })
    expect(sessionToCommitPayload(restored).transactions).toHaveLength(4)
  })

  it('非法日期、零元、小数分、同账户或缺少目标的转账都不能确认绕过', () => {
    for (const item of [candidate({ date: '2024-02-31' }), candidate({ amountCents: 0 }), candidate({ amountCents: 1.5 }),
      candidate({ type: 'transfer' }), candidate({ type: 'transfer', targetAccount: '微信' })]) {
      const session = confirmReviewRow(createReviewSession([item], ledger), 'row-0')
      expect(canCommitSession(session)).toBe(false)
      expect(() => sessionToCommitPayload(session)).toThrow('核对')
    }
    expect(canCommitSession(createReviewSession([candidate({ type: 'transfer', targetAccount: '银行卡' })], ledger))).toBe(true)
  })

  it('原始金额有误时单行修正仍需核对，确认后才放行', () => {
    const invalid = createReviewSession([candidate({ amountCents: 0 })], ledger)
    const edited = editReviewRow(invalid, 'row-0', { amountCents: 256 })
    expect(canCommitSession(edited)).toBe(false)
    expect(canCommitSession(confirmReviewRow(edited, 'row-0'))).toBe(true)
    expect(invalid.rows[0].amountCents).toBe(0)
  })

  it('四桶互斥，核对、忽略、批量操作与云同步增量', () => {
    const items = [candidate({ check: '请核对', sourceSnippet: '不得入库' }), candidate(), candidate({ amountCents: 100 }), candidate({ amountCents: 200 })]
    let session = editReviewRow(createReviewSession(items, ledger), 'row-3', { selected: false })
    expect(Object.values(groupReviewRows(session)).map(rows => rows.length)).toEqual([1, 1, 1, 1])
    expect(canCommitSession(session)).toBe(false)
    const category = ledger.categories.find(c => c.name === '餐饮')!
    session = recategorizeSameName(session, 'row-0', category.id)
    session = setBatchAccount(session, 'account-bank')
    session = confirmReviewRow(session, 'row-0')
    const payload = sessionToCommitPayload(session, 1_799_990, 'batch-test')
    expect(payload.cloudWarning).toBe(true)
    expect(payload.transactions).toHaveLength(2)
    for (const row of payload.transactions) expect(row).toMatchObject({ categoryId: category.id, accountId: 'account-bank', importBatchId: 'batch-test' })
    expect(JSON.stringify(payload)).not.toContain('不得入库')
    expect(normalizeLedger({ transactions: payload.transactions }).transactions).toHaveLength(2)
    expect(normalizeLedger({}).transactions).toEqual([])
  })
})
