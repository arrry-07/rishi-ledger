import { day } from '../nlp/aiAdapter'
import { readDate } from '../nlp/dates'
import type { NLPContext } from '../nlp/types'
import { feeDescription, maskIdentifiers, readLocalDateTime, readLocalMoney, refundDescription, skippedStatus } from './localFields'
import { classifyMerchantLocally } from './merchantRules'
import type { ImportCandidate } from './types'

const fullDate = /^(\d{4}(?:[-/.年]\d{1,2}[-/.月]\d{1,2}日?|\d{4}))(?!\d)/
const shortDate = /^(\d{1,2})月(\d{1,2})[日号]/
const relativeDate = /^(?:大前天|前天|昨天|昨日|昨晚|今天|今日|今早|今晚)/
const clock = /^\d{1,2}:\d{2}(?::\d{2})?(?!\d)/
const amountToken = /(?<![\d.a-z])(?:[+\-−]\s*)?(?:¥\s*)?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:\s*(?:元|块钱?))?(?![\da-z]|[.,]\d)/gi
const nonAmountToken = /(?<!\d)\d+(?:[.,]\d+)?\s*(?:件|份|杯|笔|张|个|克|千克|公斤|毫升|ml|kg|折|号|%|[x×*](?=\s*\d))|(?:第\s*\d+\s*[行笔项]|[A-Za-z]+[-_]?[0-9]+)|(?:订单号|流水号|卡号|手机号|电话)\s*[:：]?\s*[\w*\-]+/gi
const range = /\d+(?:\.\d+)?\s*(?:[-~～—]|到|至)\s*\d+(?:\.\d+)?/g
const boilerplate = /^(?:(?:商品|品名|项目)\s*(?:名称|数量|单价)|(?:本[页期日月])?(?:合计|总计|合共|共计|小计|累计|汇总|余额|找零|实收合计|应付合计|实付合计)(?:$|[\s:：¥+\-\d])|(?:订单号|流水号|卡号|手机号|电话)\s*[:：]|收银员|欢迎光临|谢谢惠顾|收银小票$|购物小票$|消费账单$|交易明细$|第[一二三四五六七八九十\d]+张(?:发票|小票)$)/
const separator = /^[\s:，,、;；|·]+|[\s:，,、;；|·]+$/g
const trimPart = (value: string) => value.replace(separator, '')
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function todayLocal() {
  const now = new Date()
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')
}

function lineDate(line: string, previous: string, reference: string) {
  const text = line.replace(/^(?:日期|交易日期|交易时间)\s*[:：]\s*/, '')
  const full = text.match(fullDate)
  if (full) return { date: readLocalDateTime(full[0]).date, text: trimPart(text.slice(full[0].length)) }
  const short = text.match(shortDate)
  if (short) {
    const date = readDate(short[0], previous || reference, reference).date
    const valid = date.endsWith(`-${short[1].padStart(2, '0')}-${short[2].padStart(2, '0')}`)
    return { date: valid ? date : '', text: trimPart(text.slice(short[0].length)) }
  }
  const relative = text.match(relativeDate)
  if (relative) return { date: readDate(relative[0], reference, reference).date, text: trimPart(text.slice(relative[0].length)) }
  return { date: previous, text }
}

/** 已由 AI 读取的前缀只提供日期上下文。从 startAt 起生成候选。 */
export function extractOfflineText(text: string, context?: NLPContext, startAt = 0): ImportCandidate[] {
  const reference = day(context?.date) ?? todayLocal()
  let previous = ''
  const candidates: ImportCandidate[] = []
  const accounts = [...new Set([...(context?.accounts ?? []), '微信支付', '支付宝', '银行卡', '微信', '现金', '云闪付'])]
    .filter(name => name.trim()).sort((a, b) => b.length - a.length)
  const accountNames = accounts.map(escape).join('|')
  const accountStart = new RegExp(`^(${accountNames})(?=$|[\\s,，;；|]|\\d)`)
  const accountEnd = new RegExp(`(?:^|\\s)(${accountNames})$`)

  for (const { 0: raw, index } of text.matchAll(/[^\r\n]+/g)) {
    const line = trimPart(raw.normalize('NFKC').replace(/^\s*(?:#+\s*|[-*•]\s+|\d+[、)]\s*|\d+\.\s+)/, ''))
    if (!line || boilerplate.test(line)) continue
    const dated = lineDate(line, previous, reference)
    previous = dated.date
    if (index + raw.length <= startAt) continue
    const remaining = index < startAt ? raw.slice(startAt - index).normalize('NFKC') : dated.text
    const timestamp = remaining.match(clock)
    const time = readLocalDateTime('', timestamp?.[0] ?? '').time
    const body = trimPart(remaining.slice(timestamp?.[0].length ?? 0))
    if (!body || boilerplate.test(body)) continue

    for (const item of body.split(/[;；|。]|,(?!\d)/)) {
      const part = trimPart(item)
      if (!part || boilerplate.test(part)) continue
      // 保留位置，使每笔候选仍能引用对应原文。
      const moneyText = part.replace(nonAmountToken, token => ' '.repeat(token.length)).replace(range, token => ' '.repeat(token.length))
        .replace(/(?:\d[ -]?){10,}\d[xX]?/g, token => ' '.repeat(token.length))
      let cursor = 0
      const append = (label: string, value: string, evidence: string, account = '') => {
        if (skippedStatus.test(label) || boilerplate.test(label)) return
        const payment = label.match(accountEnd) ?? label.match(accountStart)
        const note = trimPart(maskIdentifiers(payment ? label.replace(payment[0], '') : label))
        const { cents, sign } = readLocalMoney(value)
        const inflow = refundDescription.test(note) || /收入|收款|收到|工资|薪资|奖学金|报销到账|转入|进账|结息/.test(note)
        const outflow = /支出|消费|付款|买了?|转出/.test(note) || feeDescription.test(note)
        const type = /内部转账|本人账户互转/.test(note) ? 'transfer' : inflow || (!outflow && sign === '+') ? 'income' : 'expense'
        const check = [!dated.date && '请核对日期', !time && '请核对时间', !cents && '请核对金额', !note && '请核对交易说明',
          (/大约|约\s*[¥\d]|左右|上下|[\d元块]\s*[起余]|待定|[?？]|×|\$/.test(evidence) || (sign === '-' && inflow && !refundDescription.test(note)) || sign === '+' && outflow && !inflow) && '请核对原文与收支方向'
        ].filter(Boolean).join('；')
        const picked = account || payment?.[1] || ''
        candidates.push(classifyMerchantLocally({
          source: 'file_local', sourceSnippet: maskIdentifiers(evidence).slice(0, 300), date: dated.date, time, amountCents: Math.abs(cents), type,
          account: picked === '微信支付' ? '微信' : picked, counterparty: '', note, category: '', check: check || undefined
        }, context))
      }

      for (const match of moneyText.matchAll(amountToken)) {
        const start = match.index
        const end = start + match[0].length
        const before = trimPart(part.slice(cursor, start))
        const after = part.slice(end)
        const qualifier = after.match(/^\s*(?:左右|上下|起|余)/)?.[0] ?? ''
        const remainder = after.slice(qualifier.length)
        const payment = remainder.trimStart().match(accountStart)
        const next = end + qualifier.length + (payment ? remainder.length - remainder.trimStart().length + payment[0].length : 0)
        append(before, part.slice(start, end), part.slice(cursor, next).trim(), payment?.[1])
        cursor = next
      }
      const tail = trimPart(part.slice(cursor))
      if (tail && /\p{L}|\d/u.test(tail)) append(tail, '', tail)
    }
  }
  return candidates
}
