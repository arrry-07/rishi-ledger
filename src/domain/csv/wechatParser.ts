import { parseCsvWithOptions } from './sharedParser'

export function parseWechatCsv(input: string | ArrayBuffer | Uint8Array, account = '微信') {
  return parseCsvWithOptions(input, {
    platform: 'wechat',
    account,
    source: 'csv_wechat',
    columns: {
      date: ['交易时间'],
      time: ['交易时间'],
      type: ['收/支', '收支'],
      amount: ['金额(元)', '金额'],
      note: ['商品', '商品说明'],
      counterparty: ['交易对方'],
      orderNo: ['交易单号'],
      status: ['当前状态', '状态']
    }
  })
}
