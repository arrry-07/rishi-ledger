import { describe, expect, it } from 'vitest'
import { decodeLedgerFile } from '../src/domain/csv/encoding'
import { deduplicateTransactions, sha256Hex } from '../src/domain/csv/deduplicator'
import { parseWechatCsv } from '../src/domain/csv/wechatParser'
import { parseAlipayCsv } from '../src/domain/csv/alipayParser'
import { detectStandardBillPlatform } from '../src/domain/csv/sharedParser'
import { extractFile } from '../src/domain/import/extractor'
import { accountFor } from '../src/lib/ledger'
import { createDemoLedger } from '../src/db/demoSeed'

describe('bill CSV import', () => {
  it('区分缺列、错误日期、选错平台和没有有效交易', async () => {
    await expect(parseWechatCsv('交易时间,金额(元)\n2026-12-01,3')).rejects.toThrow('收支')
    await expect(parseWechatCsv('交易时间,金额,收支\n2026-02-30,3,支出')).rejects.toThrow('日期')
    await expect(parseWechatCsv('支付宝交易明细\n交易时间,金额,收支\n2026-12-01,3,支出')).rejects.toThrow('支付宝')
    await expect(parseWechatCsv('交易时间,金额,收支\n2026-12-01,3,交易关闭')).rejects.toThrow('没有可导入')
  })

  it('parses a UTF-8 BOM WeChat export and filters closed rows', async () => {
    const csv = '\uFEFF微信支付账单\n交易时间,交易类型,交易对方,商品,收/支,金额(元),当前状态,交易单号\n2026-12-20 08:20:00,商户消费,早餐店,豆浆,支出,6.50,支付成功,wx-1\n2026-12-20 09:20:00,商户消费,已关闭,测试,支出,9.00,交易关闭,wx-2'
    const parsed = await parseWechatCsv(csv)
    expect(parsed.encoding).toBe('utf-8')
    expect(parsed.rows).toHaveLength(1)
    expect(parsed.rows[0].amountCents).toBe(650)
    expect(parsed.rows[0].fingerprint).toHaveLength(64)
  })

  it('decodes GB18030 bytes and identifies an Alipay transfer', async () => {
    const gbk = new Uint8Array([0xC1, 0xFA, 0xBD, 0xBB, 0xD2, 0xD7, 0xC8, 0xEB, 0xBF, 0xDA, 0x2C, 0xC0, 0xE0, 0xD0, 0xCD, 0x2C, 0xBD, 0xF0, 0xB6, 0xEE, 0x2C, 0xD7, 0xB4, 0xCC, 0xAC, 0x2C, 0xCA, 0xD5, 0x2F, 0xD6, 0xA7, 0x2C, 0xC3, 0xB0, 0xD2, 0xBB, 0xC2, 0xC3, 0x2C, 0xC7, 0xD6, 0xBD, 0xF0, 0x2C, 0xBD, 0xF0, 0xB6, 0xEE, 0x2C, 0xD2, 0xD1, 0xB3, 0xC9, 0xB9, 0xA6, 0x2C, 0xB2, 0xBB, 0xBC, 0xC6, 0xCA, 0xD5, 0xD6, 0xA7, 0x2C, 0xD2, 0xD1, 0xB3, 0xC9, 0xB9, 0xA6, 0x2C, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xD4, 0xDA, 0xD6, 0xA7, 0x2C, 0xC2, 0xF7, 0xB5, 0xBD, 0xD7, 0xC9, 0xD4, 0xF2, 0x2C, 0xB9, 0xE3, 0xB4, 0xFA, 0xD2, 0xD2, 0xD7, 0xA2, 0x2C, 0xC0, 0xE0, 0xCA, 0xB1, 0xBC, 0xE4, 0x2C, 0xB1, 0xA6, 0xC0, 0xF6, 0xC3, 0xC5, 0x2C, 0xCA, 0xD5, 0xD6, 0xA7, 0x2C, 0xC3, 0xC0, 0xD5, 0xD0, 0x2C, 0xC0, 0xA9, 0xC0, 0xD2, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xAC, 0xA3, 0xA3, 0xA3, 0x0A])
    const decoded = decodeLedgerFile(gbk)
    expect(decoded.encoding).toBe('gb18030')
    const asciiAlipay = '交易时间,交易分类,交易对方,对方账号,商品说明,收/支,金额,交易状态\n2026-12-20 10:00:00,余额宝转出,余额宝,,,支出,100.00,交易成功'
    const parsed = await parseAlipayCsv(asciiAlipay)
    expect(parsed.rows[0].type).toBe('transfer')
  })

  it('deduplicates by fingerprint before writing a batch', () => {
    const item = { id: 'a', platform: 'wechat' as const, date: '2026-12-20', time: '10:00', type: 'expense' as const, amountCents: 100, category: '餐饮', account: '微信', note: '测试', counterparty: '店', status: '成功', fingerprint: 'same', source: 'csv_wechat' as const }
    const result = deduplicateTransactions([item, { ...item, id: 'b' }], ['same'])
    expect(result.added).toHaveLength(0)
    expect(result.duplicates).toHaveLength(2)
  })

  it('微信中性行不算支出，有原单和退款时各计一次，话费充值按支出', async () => {
    const csv = [
      '交易时间,交易类型,商品,收/支,金额(元),当前状态,交易单号',
      '2026-12-01,商户消费,话费充值,支出,100,已部分退款,order1',
      '2026-12-02,退款,话费充值,收入,30,退款成功,order1',
      '2026-12-02,商户消费,午饭,支出,55,已全额退款,order5',
      '2026-12-02,其他,其他,/,12,已完成,order2',
      '2026-12-02,其他,其他,不计收支,12,已完成,order3',
      '2026-12-02,商户消费,话费充值,支出,30,支付成功,order4'
    ].join('\n')
    const rows = (await parseWechatCsv(csv)).rows
    expect(deduplicateTransactions(rows, []).added.map((item) => [item.type, item.amountCents])).toEqual([
      ['expense', 10000], ['income', 3000], ['expense', 3000]
    ])
  })

  it('标准账单保留本人提现充值的方向，收益和手续费仍按真实收支', async () => {
    const csv = [
      '交易时间,交易类型,交易对方,商品,收/支,金额(元),当前状态,交易单号',
      '2026-12-01 10:00:00,提现,,零钱提现,收入,10,成功,internal-1',
      '2026-12-01 10:01:00,充值,,零钱充值,支出,11,成功,internal-2',
      '2026-12-01 10:02:00,理财,,余额宝收益,收入,12,成功,income-1',
      '2026-12-01 10:03:00,提现,,提现手续费,支出,1,成功,fee-1',
      '2026-12-01 10:04:00,消费,,话费充值,支出,2,成功,expense-1'
    ].join('\n')
    const rows = (await parseWechatCsv(csv)).rows
    expect(rows.map(row => [row.type, row.targetAccount, row.note])).toEqual([
      ['transfer', '银行卡', '零钱提现'], ['transfer', '银行卡', '零钱充值'],
      ['income', undefined, '余额宝收益'], ['expense', undefined, '提现手续费'], ['expense', undefined, '话费充值']
    ])
  })

  it('支付宝按交易订单号去重，不能把相同的商户订单号当交易号', async () => {
    const csv = '交易时间,收/支,金额,商户订单号,交易订单号\n2026-12-02,支出,100,same,A\n2026-12-02,支出,100,same,B'
    expect(deduplicateTransactions((await parseAlipayCsv(csv)).rows, []).added).toHaveLength(2)
  })

  it('无订单号区分同分钟不同秒，拒绝错误时间、无效金额和未闭合引号', async () => {
    const header = '交易时间,收/支,金额,商品\n'
    const rows = (await parseWechatCsv(header + '2026-12-01 10:10:10,支出,5,早餐\n2026-12-01 10:10:11,支出,5,早餐')).rows
    expect.soft(deduplicateTransactions(rows, []).added).toHaveLength(2)
    await expect.soft(parseWechatCsv(header + '2026-12-01 27:99,支出,5,早餐')).rejects.toThrow('日期')
    await expect.soft(parseWechatCsv(header + '2026-12-01,支出,1e5,早餐')).rejects.toThrow('金额')
    await expect(parseWechatCsv(header + '2026-12-01,支出,1,"早餐')).rejects.toThrow('引号')
  })

  it('已删除的导入指纹允许重导，活动记录和同文件重复仍跳过', async () => {
    const rows = (await parseWechatCsv('交易时间,收/支,金额,交易单号\n2026-12-01,支出,5,A\n2026-12-02,支出,5,B')).rows
    const existing = rows.map((row, index) => ({ ...row, deletedAt: index === 0 ? 100 : null }))
    const result = deduplicateTransactions([...rows, rows[0]], existing)
    expect(result.added).toEqual([rows[0]])
    expect(result.duplicates).toHaveLength(2)
  })

  it('支付宝兼容旧商户单号和备注优先列，使用旧方向判断重复', async () => {
    const csv = [
      '交易时间,收/支,金额,商户订单号,交易订单号,备注,商品说明,交易对方,交易分类',
      '2026-12-02 10:15:12,支出,30,M1,T1,话费充值,服务费,店,消费',
      '2026-12-02 10:16:12,支出,20,M2,T2,还款,服务费,店,消费',
      '2026-12-02 10:17:12,收入,10,M3,T3,花呗退款,服务费,店,退款',
      '2026-12-02 10:18:12,支出,5,,,话费充值,服务费,店,消费'
    ].join('\n')
    const { rows } = await parseAlipayCsv(csv)
    const old = await Promise.all(['alipay|order|M1', 'alipay|order|M2', 'alipay|order|M3', 'alipay|2026-12-02|10:18|500|店|话费充值 · 店']
      .map(async (raw, index) => ({ fingerprint: await sha256Hex(raw), type: 'transfer' as const, date: rows[index].date, time: rows[index].time })))
    expect(deduplicateTransactions(rows, old).added).toEqual([])
    expect(deduplicateTransactions(rows, [{ ...old[0], type: 'expense' }]).added).toHaveLength(4)
  })

  it('微信兼容带秒无单号旧转账和旧退款，原支出不挡漏掉的同单退款', async () => {
    const { rows } = await parseWechatCsv([
      '交易时间,交易类型,商品,收/支,金额,交易单号',
      '2026-12-03 12:34:56,消费,话费充值,支出,10,',
      '2026-12-03 12:35:01,退款,信用卡退款,收入,10,A',
      '2026-12-03 12:36:01,退款,午餐,收入,5,B'
    ].join('\n'))
    const existing = [
      { fingerprint: await sha256Hex('wechat|2026-12-03|12:34|1000||话费充值'), type: 'transfer' as const },
      { fingerprint: await sha256Hex('wechat|order|A'), type: 'transfer' as const, date: '2026-12-03', time: '12:35' },
      { fingerprint: await sha256Hex('wechat|order|B'), type: 'expense' as const }
    ]
    expect(deduplicateTransactions(rows, existing).added).toEqual([rows[2]])
    expect(deduplicateTransactions(rows, [...existing, rows[2]]).added).toEqual([])
  })

  it('充值类原单不挡同单号的退款，同分钟整分和非整分两笔都保留', async () => {
    const header = '交易时间,交易类型,商品,收/支,金额,交易单号\n'
    const bill = async (row: string) => (await parseWechatCsv(header + row)).rows
    const paid = await bill('2026-12-03 12:34:56,消费,话费充值,支出,10,A')
    const refund = await bill('2026-12-05 09:00:01,退款,话费充值,收入,10,A')
    expect.soft(deduplicateTransactions(refund, paid).added).toHaveLength(1)
    // 旧版把原单记成内部转账，并漏掉退款
    expect.soft(deduplicateTransactions(refund, paid.map((row) => ({ ...row, type: 'transfer' as const }))).added).toHaveLength(1)
    const whole = await bill('2026-12-03 12:34:00,消费,咖啡,支出,10,')
    const later = await bill('2026-12-03 12:34:25,消费,咖啡,支出,10,')
    expect.soft(deduplicateTransactions(later, whole).added).toHaveLength(1)
    const old = [{ fingerprint: await sha256Hex('wechat|2026-12-03|12:34|1000||咖啡'), type: 'expense' as const }]
    expect(deduplicateTransactions([...whole, ...later], old).added).toEqual([])
  })

  it('微信和支付宝接受前导加号金额', async () => {
    for (const parse of [parseWechatCsv, parseAlipayCsv]) {
      const { rows } = await parse('交易时间,收/支,金额\n2026-12-02,收入,+30.00')
      expect(rows[0].amountCents).toBe(3000)
    }
  })

  it('无固定句式的支付宝回单、经典支付宝表头与超 30 行前置说明均准确识别为支付宝，且不落回微信', async () => {
    const receiptCsv = [
      '支付宝支付科技有限公司 电子客户回单',
      '交易时间,交易分类,交易对方,对方账号,商品说明,收/支,金额,收/付款方式,交易状态,交易订单号',
      '2026-12-20 12:00:00,餐饮美食,楼下粉面,a@b.com,牛肉粉,支出,18.00,花呗,交易成功,ALI-001'
    ].join('\n')
    expect(detectStandardBillPlatform(receiptCsv.split('\n').map((l) => l.split(',')))).toBe('alipay')
    await expect(parseWechatCsv(receiptCsv)).rejects.toThrow('支付宝')
    const parsedReceipt = await parseAlipayCsv(receiptCsv)
    expect(parsedReceipt.rows[0].account).toBe('支付宝')

    const classicAlipay = [
      ...Array.from({ length: 34 }, (_, i) => `说明第${i + 1}行`),
      '交易号,商家订单号,交易创建时间,付款时间,交易对方,商品名称,金额（元）,收/支,交易状态',
      '20261220001,M01,2026-12-20 13:15:00,2026-12-20 13:15:05,校园书店,高数习题集,39.50,支出,交易成功'
    ].join('\n')
    const extracted = await extractFile({
      name: 'alipay_record_20261220.csv',
      bytes: new TextEncoder().encode(classicAlipay)
    })
    expect(extracted.candidates).toHaveLength(1)
    expect(extracted.candidates[0].account).toBe('支付宝')
    expect(extracted.candidates[0].source).toBe('csv_alipay')

    const { accounts } = createDemoLedger()
    expect(accountFor(accounts, '花呗').id).toBe('account-alipay')
    expect(accountFor(accounts, '余额宝').id).toBe('account-alipay')
    expect(accountFor(accounts, '支付宝余额').id).toBe('account-alipay')
    expect(accountFor(accounts, '微信零钱').id).toBe('account-wechat')
    expect(accountFor(accounts, '招商银行储蓄卡').id).toBe('account-bank')
  })
})
