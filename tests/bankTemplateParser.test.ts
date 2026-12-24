import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { createDemoLedger } from '../src/db/demoSeed'
import { parseAlipayCsv } from '../src/domain/csv/alipayParser'
import { parseWechatCsv } from '../src/domain/csv/wechatParser'
import { createReviewSession, extractFile, parseBankTemplate, reviewBucket } from '../src/domain/import'

describe('离线机构表头（合成样本）', () => {
  it.each([
    ['招商银行', ['交易日', '交易摘要', '人民币金额'], ['20261220', '合成饮品店', '-16.25'], 'expense', 1625],
    ['工商银行', ['交易日期', '交易时间', '借方发生额', '贷方发生额', '对方户名'], ['2026/12/20', '9:15:00', '', '35.00', '合成商户'], 'income', 3500],
    ['建设银行', ['记账日期', '发生额(元)', '借贷标志', '交易摘要'], ['2026-12-20', '29.90', '借', '合成超市'], 'expense', 2990],
    ['农业银行', ['交易日期', '支出金额', '收入金额', '摘要'], ['2026.12.20', '￥7.20', '-', '合成公交'], 'expense', 720],
    ['中国银行', ['交易时间', '交易金额(人民币元)', '借贷标识'], ['2026年12月20日 15:00', '1,222.33', '贷方'], 'income', 122233],
    ['交通银行', ['入账日期', '交易发生额', '资金方向'], ['2026-12-20', '-40.00', '转出'], 'expense', 4000],
    ['平安银行', ['交易日期', '交易金额', '业务类型'], ['2026-12-20', '15.90', '消费'], 'expense', 1590],
    ['中信银行', ['交易日', '入账金额', '摘要', '交易状态'], ['2026-12-20', '23.45', '退款成功', '交易成功'], 'income', 2345],
    ['云闪付', ['交易时间', '交易金额', '收／支', '商户名称', '交易单号'], ['2026-12-20 11:00', '16.00', '支出', '合成书店', 'SYNTHETIC-UNIONPAY'], 'expense', 1600],
    ['京东金融', ['完成时间', '支付金额', '交易类型', '订单状态', '商品说明'], ['2026-12-20', '21.10', '付款', '已完成', '合成订单'], 'expense', 2110],
    ['美团', ['支付时间', '实付金额', '商家名称', '收支类型', '订单号'], ['2026-12-20', '5.05', '合成外卖店', '支出', 'SYNTHETIC-MEITUAN'], 'expense', 505]
  ])('%s 在 CSV 预检直接生成本地候选', async (institution, headers, cells, type, amountCents) => {
    const text = `${institution}流水说明\n合计,0.00\n${headers.map(cell => JSON.stringify(cell)).join(',')}\n${cells.map(cell => JSON.stringify(cell)).join(',')}\n本页合计,0.00`
    const parsed = await extractFile({ name: '合成账单.csv', bytes: strToU8(text) })
    expect(parsed.tables).toEqual([])
    expect(parsed.candidates).toHaveLength(1)
    expect(parsed.candidates[0]).toMatchObject({ date: '2026-12-20', type, account: institution, amountCents, source: 'file_local' })
    expect(parsed.candidates[0].check).toBeUndefined()
    if (institution === '工商银行') expect(parsed.candidates[0].time).toBe('09:15')
  })

  it('TSV 和 XLSX 使用同一字段映射及指纹，卡号和单号只用于本地处理', async () => {
    const rows = [
      ['交易日期', '交易金额', '收支方向', '交易对方', '交易卡号', '流水号'],
      ['2026-12-20', '12.34', '支出', '合成商铺', 'SYNTHETIC-CARD', 'SYNTHETIC-ORDER']
    ]
    const tsv = await extractFile({ name: '招行-合成.tsv', bytes: strToU8(rows.map(row => row.join('\t')).join('\n')) })
    const xml = '<worksheet>' + rows.map(row => '<row>' + row.map(cell => `<c t="inlineStr"><is><t>${cell}</t></is></c>`).join('') + '</row>').join('') + '</worksheet>'
    const xlsx = await extractFile({ name: '招商银行-合成.xlsx', bytes: zipSync({ 'xl/worksheets/sheet1.xml': strToU8(xml) }) })
    expect(tsv.candidates).toEqual(xlsx.candidates)
    expect(tsv.candidates[0].fingerprint).toHaveLength(64)
    expect(JSON.stringify(tsv.candidates)).not.toMatch(/SYNTHETIC-CARD|SYNTHETIC-ORDER/)
  })

  it('跳过非有效交易，退款与原单区分，独立手续费须核对', async () => {
    const parsed = await parseBankTemplate([
      ['云闪付交易账单'], ['交易时间', '收支', '状态', '金额', '手续费(元)', '退款金额', '交易单号'],
      ...['交易关闭', '未支付', '待付款', '交易失败', '不计收支', '撤销', '退款失败', '退款中'].map(status => ['2026-12-20', '支出', status, '5', '', '', 'IGNORED']),
      ['2026-12-20', '支出', '交易成功', '50.00', '0.15', '', 'SYNTHETIC-SHARED'],
      ['2026-12-21', '退款', '退款成功', '+50.00', '', '', 'SYNTHETIC-SHARED'],
      ['2026-12-20', '支出', '已全额退款', '40.00', '', '', 'SYNTHETIC-CLOSED'],
      ['2026-12-21', '支出', '部分退款', '60.00', '', '22.00', 'SYNTHETIC-PARTIAL'],
      ['2026-12-21', '支出', '交易成功', '3e5', '', '', 'SYNTHETIC-BAD'],
      ['合计', '', '', '110.00']
    ])
    expect(parsed?.map(row => [row.type, row.amountCents])).toEqual([
      ['expense', 5000], ['expense', 15], ['income', 5000], ['expense', 6000], ['income', 2200], ['expense', 0]
    ])
    expect(parsed?.map(row => row.check)).toEqual([undefined, '请核对手续费是否另行扣收', undefined, undefined, '请核对退款日期与原单', '请核对金额'])
    expect(new Set(parsed?.map(row => row.fingerprint)).size).toBe(6)
  })

  it('保留无机构名表格的 AI 路径，无 API 时支持同一份表且不把余额或外币当成人民币', async () => {
    const rows = [['日期', '金额', '交易后余额', '币种'], ['2026-12-20', '12.00', '200.00', 'CNY'], ['2026-12-21', '+8.00', '208.00', 'USD']]
    expect(await parseBankTemplate(rows)).toBeUndefined()
    expect(await parseBankTemplate(rows.map(row => [row[0], row[2]]), { allowUnbranded: true })).toBeUndefined()
    const local = await parseBankTemplate(rows, { allowUnbranded: true })
    expect(local?.map(row => [row.type, row.amountCents, row.check])).toEqual([
      ['expense', 1200, '请核对收支方向'], ['income', 0, '请核对币种与人民币实付金额']
    ])
  })

  it('退款手续费保持支出，退款描述与显式支出冲突时进入待核对', async () => {
    const rows = [
      ['交易日期', '收支', '交易类型', '交易金额', '借方金额', '摘要'],
      ['2026-12-20', '', '退款手续费', '0.20', '', '合成订单'],
      ['2026-12-20', '支出', '', '4.00', '', '退款 合成甲'],
      ['2026-12-20', '', '', '', '5.00', '合成订单退款'],
      ['2026-12-20', '', '', '-6.00', '', '退款 合成丙'],
      ['2026-12-20', '收入', '', '+7.00', '', '退款 合成丁']
    ]
    const parsed = await parseBankTemplate(rows, { allowUnbranded: true })
    expect(parsed?.map(row => [row.type, row.amountCents, row.check])).toEqual([
      ['expense', 20, undefined], ['expense', 400, '请核对收支方向'], ['expense', 500, '请核对收支方向'],
      ['expense', 600, '请核对收支方向'], ['income', 700, undefined]
    ])
    const session = createReviewSession(parsed!, createDemoLedger())
    const buckets = session.rows.map(row => reviewBucket(row, session.ledger))
    expect(buckets.slice(1, 4)).toEqual(['needs_check', 'needs_check', 'needs_check'])
  })

  it.each([
    ['美团-微信账单.csv', parseWechatCsv, '交易时间,交易类型,交易对方,商品,收/支,金额(元),当前状态,交易单号\n2026-12-20 10:20:30,商户消费,合成商户,合成商品,支出,3.00,支付成功,SYNTHETIC-W01'],
    ['京东金融-支付宝账单.csv', parseAlipayCsv, '交易时间,交易分类,交易对方,商品说明,收/支,金额,交易订单号\n2026-12-20 10:20:30,购物,合成商户,合成商品,支出,3.00,SYNTHETIC-A01']
  ] as const)('%s 保留标准解析来源和指纹', async (filename, parse, csv) => {
    const extracted = await extractFile({ name: filename, bytes: strToU8(csv) })
    expect(extracted.candidates).toEqual((await parse(csv)).rows)
  })

  it('有日期的摘要前缀照常导入，汇总行和占位单号不会参与硬去重', async () => {
    const placeholders = ['无', '空', '--', '—', 'N/A', 'NA', 'NULL', 'none', '/', '-', '…！？', '  ']
    const rows = [
      ['交易日期', '支出金额', '摘要', '流水号'],
      ...placeholders.map((order, index) => ['2026-12-20', String(200 + index), `${['注：', '合计', '汇总'][index % 3]}合成明细`, order]),
      ['合计', '5000', '合计汇总', ''],
      ['2026-12-20', '18', '合成商户', 'SYNTHETIC-ORDER']
    ]
    const parsed = await parseBankTemplate(rows, { allowUnbranded: true })
    expect(parsed).toHaveLength(placeholders.length + 1)
    expect(parsed?.slice(0, -1).map(row => row.fingerprint)).toEqual(placeholders.map(() => undefined))
    expect(parsed?.at(-1)?.fingerprint).toHaveLength(64)
  })
})
