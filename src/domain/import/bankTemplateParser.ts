import { transactionFingerprint } from '../csv/deduplicator'
import { feeDescription, maskIdentifiers, readLocalDateTime, readLocalMoney, refundDescription, skippedStatus } from './localFields'
import type { ImportCandidate } from './types'

const institutions = [
  ['招商银行', /招商银行|招行|CMB(?![A-Z])/i],
  ['工商银行', /工商银行|工行|ICBC(?![A-Z])/i],
  ['建设银行', /建设银行|建行|CCB(?![A-Z])/i],
  ['农业银行', /农业银行|农行|ABC(?![A-Z])/i],
  ['中国银行', /中国银行|中行|BOC(?![A-Z])/i],
  ['交通银行', /交通银行|交行|BOCOM(?![A-Z])/i],
  ['平安银行', /平安银行|平安信用卡/],
  ['中信银行', /中信银行|中信信用卡/],
  ['云闪付', /云闪付|银联(?:交易|账单)/],
  ['京东金融', /京东金融|京东支付|京东白条|京东账单/],
  ['美团', /美团/]
] as const

const aliases = {
  date: ['交易日期时间', '交易日期/时间', '交易日期', '交易日', '交易时间', '交易发生时间', '交易发生日期', '交易时刻', '入账日期', '记账日期', '记账日', '账务日期', '账单日期', '支付时间', '完成时间', '创建时间', '下单时间', '退款时间', '日期时间', '日期', '时间'],
  time: ['交易时分秒', '交易时分', '交易时刻', '交易时间', '发生时间', '时间'],
  amount: ['实付金额', '实收金额', '交易金额', '发生额', '交易发生额', '收支金额', '入账金额', '记账金额', '账单金额', '支付金额', '订单金额', '人民币金额', '金额'],
  debit: ['支出金额', '支出发生额', '支出', '借方发生额', '借方金额', '借方', '扣款金额', '付款金额', '取款金额', '借方支出金额'],
  credit: ['收入金额', '收入发生额', '收入', '贷方发生额', '贷方金额', '贷方', '收款金额', '存款金额', '贷方收入金额'],
  direction: ['收/支', '支/收', '收支', '收支类型', '收支方向', '借贷标志', '借贷标记', '借贷方向', '借贷类型', '借/贷', '借贷', '借贷标识', '资金方向', '交易方向', '收付标志', '收付方向', '进出方向'],
  kind: ['交易类型', '交易类别', '交易分类', '业务类型', '业务名称', '交易名称', '账单类型'],
  counterparty: ['交易对方', '交易对方名称', '对方户名', '对方账户名', '对方账户名称', '对方名称', '对手户名', '收款人户名', '付款人户名', '商户', '商户名', '商户名称', '商家名称', '交易商户'],
  note: ['摘要', '交易摘要', '摘要说明', '交易说明', '交易描述', '商品说明', '商品名称', '商品', '订单描述', '订单说明', '用途', '附言', '备注', '交易备注', '详情'],
  payment: ['支付方式', '付款方式', '交易卡号', '卡号', '银行卡号', '本方账号', '交易账号', '支付账户', '付款账户', '账户', '卡号/账号'],
  status: ['交易状态', '支付状态', '当前状态', '订单状态', '业务状态', '结果', '交易结果', '状态'],
  order: ['交易单号', '交易流水号', '业务流水号', '银行流水号', '流水号', '交易流水', '交易序号', '交易编号', '交易参考号', '参考号', '交易订单号', '支付单号', '交易号', '订单号', '凭证号'],
  refund: ['退款金额', '退货金额', '已退款金额', '累计退款金额'],
  fee: ['手续费', '手续费金额', '交易手续费', '服务费', '服务费金额'],
  currency: ['币种', '交易币种', '货币', '货币种类']
}

const normalize = (value: string) => value.normalize('NFKC').replace(/\s/g, '').replace(/(?:\((?:人民币)?元\)|\((?:人民币|CNY|RMB)\)|:元|:)$/i, '')
const isSummary = /^(?:(?:本页|本期|本日|本月|交易|收入|支出|人民币)?(?:小计|合计|总计|汇总|共计)|期[初末]余额|期[初末]结转|(?:制表|打印)时间|注[:：]|第\s*\d+\s*页)/
const income = /^(?:收|贷|入|C|CR)$|收入|入账|收款|转入|贷方|存入|存款|奖金|工资|利息收入|income|credit/i
const expense = /^(?:支|借|付|出|D|DR)$|支出|付款|消费|借方|转出|扣款|取款|expense|debit/i

function findHeader(rows: string[][]) {
  for (const [index, row] of rows.slice(0, 100).entries()) {
    const headers = row.map(normalize)
    const column = (names: string[]) => names.map(name => headers.indexOf(name)).find(i => i >= 0) ?? -1
    const date = column(aliases.date)
    const amount = column(aliases.amount), debit = column(aliases.debit), credit = column(aliases.credit)
    const fee = column(aliases.fee), refund = column(aliases.refund)
    if (date < 0 || [amount, debit, credit, fee, refund].every(i => i < 0)) continue
    const time = column(aliases.time)
    return { index, date, time: time === date ? -1 : time, amount, debit, credit, fee, refund, headers,
      direction: column(aliases.direction), kind: column(aliases.kind), counterparty: column(aliases.counterparty), note: column(aliases.note),
      payment: column(aliases.payment), status: column(aliases.status), order: column(aliases.order), currency: column(aliases.currency) }
  }
}

function readAccount(payment: string, fallback: string) {
  const known = payment.match(/微信(?:零钱|支付)?|支付宝|现金/)
  if (known) return known[0].startsWith('微信') ? '微信' : known[0]
  return institutions.find(([, pattern]) => pattern.test(payment))?.[0]
    ?? (fallback || (/[\d*]/.test(payment) || /^(?:-|\/|无)$/.test(payment) ? '' : payment))
}

/** 无机构标识的表格仅在调用方选择离线时按通用列处理。 */
export async function parseBankTemplate(rows: string[][], options: { filename?: string; allowUnbranded?: boolean } = {}): Promise<ImportCandidate[] | undefined> {
  const header = findHeader(rows)
  if (!header) return
  const preamble = rows.slice(0, header.index).flat().join(' ')
  if (/微信(?:支付|账单)|支付宝/.test(preamble)) return
  const institution = institutions.find(([, pattern]) => pattern.test(preamble))?.[0]
    ?? institutions.find(([, pattern]) => pattern.test(options.filename ?? ''))?.[0]
  if (!institution && !options.allowUnbranded) return
  const candidates: ImportCandidate[] = []
  for (const row of rows.slice(header.index + 1)) {
    const get = (index: number) => row[index]?.trim() ?? ''
    const rawDate = get(header.date)
    const label = get(header.kind)
    const status = get(header.status)
    const direction = get(header.direction).normalize('NFKC')
    const memo = get(header.note)
    if (skippedStatus.test(`${status} ${direction} ${label}`) || row.every(cell => !cell.trim())) continue
    const when = readLocalDateTime(rawDate, get(header.time))
    if (!when.date && (row.some(cell => isSummary.test(cell.trim()))
      || normalize(rawDate) === header.headers[header.date])) continue
    const order = get(header.order)
    const orderLabel = order.normalize('NFKC').replace(/\s/g, '')
    const hasOrder = /[\p{L}\p{N}]/u.test(orderLabel) && !/^(?:无|空|N\/?A|null|none)$/i.test(orderLabel)
    const currency = get(header.currency)
    const account = readAccount(get(header.payment), institution ?? '')
    const counterparty = maskIdentifiers(get(header.counterparty))
    const description = maskIdentifiers([memo, counterparty].filter(Boolean).join(' · ') || label)
    const amount = readLocalMoney(get(header.amount))
    const debit = readLocalMoney(get(header.debit)).cents
    const credit = readLocalMoney(get(header.credit)).cents
    const refund = readLocalMoney(get(header.refund)).cents
    const fee = readLocalMoney(get(header.fee)).cents
    const isRefund = refundDescription.test(`${label} ${direction}`) || /^(?:退款|退货)(?:$|[:：\s]|成功|入账)/.test(memo)
    const isFee = feeDescription.test(`${label} ${direction}`) || /^(?:退款)?(?:手续费|服务费)/.test(memo)
      || (!amount.cents && !debit && !credit && !!fee && !refund)
    const key = direction || label
    const namedFlow = income.test(key) ? 'income' : expense.test(key) ? 'expense' : undefined
    const splitFlow = debit && !credit ? 'expense' : credit && !debit ? 'income' : undefined
    const signedFlow = amount.sign === '+' ? 'income' : amount.sign === '-' ? 'expense' : undefined
    const hasPrincipal = !!(amount.cents || debit || credit)
    const refundStatus = /退款成功|已退款|已全额退款/.test(status)
    const ordinaryExpense = namedFlow === 'expense' || !!debit || signedFlow === 'expense'
    const refundConflict = !isFee && ordinaryExpense && (isRefund || refundDescription.test(memo))
    // 已全额退款的原消费不是一张独立的退款凭证。
    if (!isRefund && !isFee && /全额退款/.test(status) && !refund) continue
    const refundOnly = !isFee && !ordinaryExpense && (isRefund || refundStatus || (!hasPrincipal && !!refund))
    const type = isFee || refundConflict ? 'expense' : refundOnly ? 'income'
      : /内部转账|本人账户互转/.test(label + direction) ? 'transfer' : splitFlow ?? namedFlow ?? signedFlow ?? 'expense'
    const principal = splitFlow === 'expense' ? debit : splitFlow === 'income' ? credit : amount.cents
    const cents = Math.abs(refundOnly ? refund || principal : isFee ? principal || fee : principal)
    if (!rawDate && !cents && !description && !hasOrder) continue
    const foreign = currency && !/^(?:CNY|RMB|156|人民币(?:元)?|元|¥|￥)$/i.test(currency)
    const mismatch = !refundOnly && (debit && credit || splitFlow && namedFlow && splitFlow !== namedFlow
      || signedFlow && (splitFlow ?? namedFlow) && signedFlow !== (splitFlow ?? namedFlow))
    const uncertain = type !== 'transfer' && !refundOnly && !isFee && !splitFlow && !namedFlow && !signedFlow
    const check = [!when.date && '请核对日期', !when.time && '请核对时间', !cents && '请核对金额',
      (uncertain || mismatch || refundConflict) && '请核对收支方向', foreign && '请核对币种与人民币实付金额',
      refundStatus && ordinaryExpense && !refundOnly && !refund && '请核对实际退款金额'].filter(Boolean).join('；')
    const append = async (kind: 'principal' | 'refund' | 'fee', flow: ImportCandidate['type'], value: number, reason: string) => {
      const note = [kind === 'refund' ? '退款' : kind === 'fee' ? '手续费' : '', description].filter(Boolean).join(' · ')
      const fingerprint = hasOrder ? await transactionFingerprint({
        platform: `bank:${institution ?? 'generic'}:${flow}:${kind}`, orderNo: order, ...when, amountCents: value, counterparty, note
      }) : undefined
      candidates.push({ ...when, source: 'file_local', type: flow, amountCents: value, account, counterparty, note, category: '',
        fingerprint, check: reason || undefined, sourceSnippet: maskIdentifiers([rawDate, note, String(value / 100)].filter(Boolean).join(' ')).slice(0, 300) })
    }
    await append(refundOnly ? 'refund' : isFee ? 'fee' : 'principal', type, foreign ? 0 : cents, check)
    if (!refundOnly && refund && !foreign) await append('refund', 'income', Math.abs(refund), '请核对退款日期与原单')
    if (!isFee && fee && !foreign) await append('fee', 'expense', Math.abs(fee), '请核对手续费是否另行扣收')
  }
  return candidates
}
