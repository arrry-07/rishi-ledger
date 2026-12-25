import { toCents } from '../money'
import { day } from '../nlp/aiAdapter'

export const maskIdentifiers = (text: string) => text.replace(/(?:\d[ -]?){10,}\d[xX]?/g, '***')

export const skippedStatus = /关闭|失败|未支付|未付款|未完成|待支付|待付款|待入账|处理中|退款中|撤销|取消|不计入?收支|不纳入收支|不计入账单|未入账|failed|unpaid|cancelled|canceled|pending/i
export const refundDescription = /(?<!不|未)退款|退回款项|退货入账|返还|refund/i
export const feeDescription = /手续费|服务费|handling fee/i

export function readLocalMoney(raw: string) {
  const value = raw.normalize('NFKC').trim().replace(/−/g, '-').replace(/^([+-])?\s*(?:¥|CNY|RMB|人民币)\s*/i, '$1')
    .replace(/\s*(?:元|块钱?|CNY|RMB)$/i, '')
  const normalized = value.replace(/^\((.+)\)$/, '-$1')
  if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(normalized)) return { cents: 0, sign: '' }
  return { cents: toCents(normalized), sign: normalized.match(/^[+-]/)?.[0] ?? '' }
}

export function readLocalDateTime(raw: string, clock = '') {
  // Unix 时间戳表示瞬间，取设备本地时间。带时区的账单文本保留原交易日和钟点。
  let value = raw.normalize('NFKC').trim()
  if (/^(?:\d{10}|\d{13})$/.test(value)) {
    const stamp = new Date(Number(value) * (value.length === 10 ? 1000 : 1))
    value = new Date(stamp.getTime() - stamp.getTimezoneOffset() * 60000).toISOString().slice(0, 19)
  }
  const parsed = value.match(/^(\d{4})(?:[-/.年](\d{1,2})[-/.月](\d{1,2})日?|(\d{2})(\d{2}))(?:[ T]+(\d{1,2}:\d{2}(?::\d{2})?)(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)?)?$/i)
  const date = parsed ? day([parsed[1], (parsed[2] ?? parsed[4]).padStart(2, '0'), (parsed[3] ?? parsed[5]).padStart(2, '0')].join('-')) ?? '' : ''
  const explicit = clock.normalize('NFKC').trim().replace(/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}[ T]+/, '').replace(/(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$/i, '')
  const time = (explicit || parsed?.[6] || '12:00').match(/^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/)
  return { date, time: time ? time[1].padStart(2, '0') + ':' + time[2] : '' }
}
