import { parseCsvWithOptions } from './sharedParser'

export function parseAlipayCsv(input: string | ArrayBuffer | Uint8Array, account = '支付宝') {
  return parseCsvWithOptions(input, {
    platform: 'alipay',
    account,
    source: 'csv_alipay',
    columns: {
      date: ['交易时间', '交易创建时间', '付款时间'],
      time: ['交易时间', '交易创建时间', '付款时间'],
      type: ['收/支', '收支'],
      amount: ['金额', '金额(元)', '金额（元）'],
      note: ['商品说明', '商品名称', '备注'],
      counterparty: ['交易对方'],
      orderNo: ['交易号', '交易订单号', '订单号'],
      status: ['交易状态', '状态']
    }
  })
}
