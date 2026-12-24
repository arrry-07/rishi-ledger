import { toISO } from '../../lib/date'
import { normalizeText } from '../nlp/amount'
import { customCategory, matchCategory } from '../nlp/categories'
import type { NLPContext } from '../nlp/types'
import { PAYMENT_PLATFORMS, type ParsedPaymentNotification, type PaymentNotification } from './types'

const WECHAT_TITLE = /^(?:微信支付|微信收款助手|微信收款商业版|微信转账|微信红包|微信支付收款助手)(?:\s*[：:·-]?\s*(?:支付成功|支付通知|交易提醒|收款通知|收款到账|退款通知|退款到账|到账通知|扣费成功|零钱明细|红包到账))?$/
const ALIPAY_TITLE = /^(?:支付宝|支付宝收款|花呗|余额宝|支付宝收款助手)(?:\s*[：:·-]?\s*(?:交易提醒|支付成功|支付通知|收款通知|收款到账|到账通知|退款通知|退款到账|付款成功|扣款通知|扣款成功))?$|^(?:收钱到账通知|支付宝自动扣款)$/
const IRRELEVANT = /验证码|校验码|动态口令|优惠券|满\d+减|限时抢|领红包|物流|正在派送|已签收|余额不足|(?:支付|付款|收款|交易|扣款|退款|转账|消费|入账|授权)(?:已)?(?:失败|取消|未成功)|未(?:支付|付款|到账)|待(?:支付|付款|领取|确认|到账)|请(?:支付|付款|领取|确认收款)|退款(?:申请|处理中|待入账)|(?:账单|还款)(?:提醒|已出)|美元|港币|欧元|日元|HKD|USD|EUR|JPY/i
const REFUND = /退款(?:到账|成功|金额|入账|(?=\s*[:：¥\d]))|已退款|退回|退还|冲正/g
const INCOME = /(?:收款|收钱)(?:成功|到账|金额|(?=\s*[:：¥\d]))|已收款|到账金额|收入(?:金额)?|转入|入账|贷记|红包到账|收到(?:(?:一笔|一份)?(?:转账|红包|款项)|[^\n，。；]{1,20}的(?:转账|红包|付款)|(?=\s*[¥\d]))/g
const EXPENSE = /(?:自动|免密|代)?扣(?:款|费)(?:成功|金额)?|(?:支出|消费|付款|支付)(?:成功|金额)?(?!方式|提醒|账户|账号|方|人(?!民币)|码)|转出|借记|实付|已向.{1,40}付款/g
const WALLET_NAME = /^(?:微信支付收款助手|微信收款商业版|微信收款助手|微信支付|微信转账|微信红包|支付宝收款助手|支付宝)/
const MONEY = /(?<![\d.])(?:(?:[¥]|RMB|CNY|人民币)\s*([+-]?\d+(?:\.\d{1,2})?)(?![\d.]|[,，]\d)|([+-]?\d+(?:\.\d{1,2})?)\s*元)/gi
const BALANCE = /(?:可用(?:余额|额度)|(?:账户|账号|卡内|当前|剩余)?余额|原(?:订单|交易|支付|付款|消费)金额|订单原价|优惠金额)\s*[:：为]?\s*$/
const AMOUNT_LABEL = /(?:(?:退款|收款|实收|收钱|实付|支付|付款|消费|扣款|到账|入账|收入|支出|转入|转出|交易)金额|实收|实付)\s*[:：为]?\s*$/

type Categories = NonNullable<NLPContext['categoryRows']>

export function fallbackCategoryName(type: ParsedPaymentNotification['type']): string {
  return type === 'income' ? '其他收入' : '其他'
}

function merchantFrom(text: string): string {
  const label = text.match(/(?:交易对方|收款方|付款方|商户(?:名称)?|商家|店铺|商品(?:名称|说明)?|收款人|付款人)\s*[:：]\s*([^\n，,。；;]{1,70})/)
  const phrase = text.match(/(?:向|在)\s*([^\n，,。；;]{1,40}?)\s*(?:付款|支付|消费)|收到\s*([^\n，,。；;]{1,40}?)(?:的)?(?:转账|红包|付款)/)
  return (label?.[1] ?? phrase?.[1] ?? phrase?.[2] ?? '')
    .replace(/(?:[\p{L}\d._%+-]+@[\p{L}\d.-]+\.[A-Za-z]{2,}|\d[\d -]{4,}\d|\*{2,}\d*)/gu, '')
    .replace(/\s*(?:订单号|交易单号|流水号|卡号|尾号|交易时间|付款方式|金额|实付|共计|[¥])[^\n]*$/, '')
    .trim().slice(0, 48)
}

function amountNearAction(text: string, action: RegExpMatchArray): { cents: number; explicit: boolean } | undefined {
  const actionEnd = action.index! + action[0].length
  const amounts = [...text.matchAll(MONEY)].flatMap(match => {
    const index = match.index
    const prefix = text.slice(Math.max(0, index - 22), index)
    if (BALANCE.test(prefix)) return []
    const distance = index < action.index! ? action.index! - index : Math.max(0, index - actionEnd)
    const explicit = AMOUNT_LABEL.test(prefix)
    if (!explicit && distance > 30) return []
    const [yuan, fraction = ''] = (match[1] ?? match[2]).replace(/[+-]/g, '').split('.')
    const cents = Number(yuan) * 100 + Number(fraction.padEnd(2, '0'))
    return Number.isSafeInteger(cents) && cents > 0 ? [{ cents, explicit, distance }] : []
  })
  amounts.sort((a, b) => Number(b.explicit) - Number(a.explicit) || a.distance - b.distance)
  return amounts[0]
}

function merchantHash(merchant: string): string {
  const normalized = merchant.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  let hash = 2166136261
  for (let index = 0; index < normalized.length; index += 1) {
    hash = Math.imul(hash ^ normalized.charCodeAt(index), 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/** Pure local rules. An empty category name means the ledger has no matching fallback. */
export function parsePaymentNotification(
  item: PaymentNotification,
  categoryRows: Categories,
  ignoreKeywords: readonly string[] = []
): ParsedPaymentNotification | null {
  const platform = PAYMENT_PLATFORMS[item.packageName as keyof typeof PAYMENT_PLATFORMS]
  if (!Object.hasOwn(PAYMENT_PLATFORMS, item.packageName) || !Number.isFinite(item.postedAt) || item.postedAt <= 0) return null
  const posted = new Date(item.postedAt)
  if (!Number.isFinite(posted.getTime())) return null
  const title = normalizeText(item.title.normalize('NFKC'))
  const body = normalizeText(item.text.normalize('NFKC'))
  const text = `${title}\n${body}`
  if (!body || IRRELEVANT.test(text) || ignoreKeywords.some(word => word.trim() && text.includes(normalizeText(word.trim())))) return null
  if (platform.id === 'wechat' && !WECHAT_TITLE.test(title) || platform.id === 'alipay' && !ALIPAY_TITLE.test(title)) return null

  // Wallet app names alone do not assert that a payment occurred.
  const transactionText = `${title.replace(WALLET_NAME, '')}\n${body}`
  // Refunds are income even when the notice also describes the original purchase.
  const refund = [...transactionText.matchAll(REFUND)].find(action => amountNearAction(transactionText, action))
  const income = [...transactionText.matchAll(INCOME)].find(action => amountNearAction(transactionText, action))
  const expense = [...transactionText.matchAll(EXPENSE)].find(action => amountNearAction(transactionText, action))
  const action = refund ?? income ?? expense
  if (!action) return null
  const amount = amountNearAction(transactionText, action)!
  const type = refund || income ? 'income' : 'expense'
  const merchant = merchantFrom(body)
  const accountName = platform.id === 'wechat'
    ? body.match(/零钱通|零钱/)?.[0] ?? platform.name
    : platform.id === 'alipay' ? body.match(/花呗|余额宝/)?.[0] ?? platform.name : platform.name
  const categoryText = [merchant, refund ? '退款' : /红包/.test(text) ? '红包' : '',
    body.match(/工资|奖学金|生活费|报销/)?.[0] ?? ''].join(' ')
  const categories = categoryRows.filter(row => !row.deletedAt && row.flow === type)
  const fallback = fallbackCategoryName(type)
  const categoryName = customCategory(categoryText, type, { categoryRows: categories })?.name
    ?? matchCategory(categoryText, type, { categories: categories.map(row => row.name.trim()) })
    ?? (categories.some(row => row.name.trim() === fallback) ? fallback : '')
  const date = toISO(posted)
  const time = `${String(posted.getHours()).padStart(2, '0')}:${String(posted.getMinutes()).padStart(2, '0')}`
  const amountCents = amount.cents
  const fingerprint = ['auto_notify', platform.id, type, amountCents, date, time, merchantHash(merchant)].join('|')
  return {
    type, amountCents, platform: platform.id, accountName, merchant, categoryName, date, time, fingerprint,
    rawSummary: [platform.name, refund ? '退款' : type === 'income' ? '收款' : '付款', merchant].filter(Boolean).join(' · '),
    confidence: amount.explicit || merchant ? 'high' : 'medium'
  }
}
