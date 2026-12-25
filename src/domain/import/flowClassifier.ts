import type { FlowType } from '../types'
import { feeDescription, refundDescription } from './localFields'
import type { FlowReviewKind, ImportCandidate } from './types'

type FlowReview = {
  kind: FlowReviewKind
  reason: string
  type: FlowType
  selected: boolean
  needsCheck: boolean
  reverseAccounts?: boolean
}

const sharedWallet = /共同|情侣|多人|群|共享|合用|好友|朋友|亲情/
const personalWalletMove = /自动攒|转出/
const personalMove = /内部转账|本人.{0,8}(?:互转|划转|转入|转出|充值|提现|还款)|(?:余额宝|余利宝).{0,8}(?:转入|转出|自动转|申购|赎回)|(?:转入|转出|申购|赎回).{0,8}(?:余额宝|余利宝)|(?:花呗|信用卡).{0,8}还款|还款.{0,8}(?:花呗|信用卡)|(?:零钱(?:通)?|钱包|支付宝余额|账户余额|银行卡).{0,6}(?:提现|充值)|(?:提现|充值)(?:到|至|入)?(?:零钱(?:通)?|钱包|支付宝余额|账户余额|银行卡)/

export function classifyImportFlow(candidate: ImportCandidate, accountId?: string, targetAccountId?: string): FlowReview | undefined {
  const description = [candidate.note, candidate.counterparty, candidate.category, candidate.flowDetails].filter(Boolean).join(' ').normalize('NFKC')
  if (feeDescription.test(description) || refundDescription.test(description)) return
  const betweenAccounts = Boolean(accountId && targetAccountId && accountId !== targetAccountId)
  const explicitTarget = betweenAccounts && !('platform' in candidate)
  const internal = (label: string, useTarget = explicitTarget): FlowReview => ({
    kind: 'internal_transfer',
    type: useTarget ? 'transfer' : candidate.type,
    reason: label + (useTarget ? '，按账户间转账入账' : '，默认不计入真实收支'),
    selected: useTarget,
    needsCheck: false
  })
  if (/小荷包/.test(description)) {
    const shared = sharedWallet.test(description)
    if (shared && (candidate.type === 'expense' || /转入/.test(description))) return {
      kind: 'shared_wallet', type: 'expense', selected: true, needsCheck: true,
      reason: '检测到外部共同小荷包关键词，暂按真实支出处理；如属个人内部划转可改为不计收支'
    }
    if (!shared && personalWalletMove.test(description)) return internal('支付宝小荷包自动攒或转出，属本人内部资金划转')
    return {
      kind: 'uncertain_transfer', type: candidate.type, selected: true, needsCheck: true,
      reason: '无法确定是本人小荷包内部划转还是外部共同小荷包资金流出，请确认归类'
    }
  }
  if (personalMove.test(description) && !sharedWallet.test(description)) {
    // 标准账单会为转账自动补平台账户，只有零钱充值提现明确涉及银行卡。
    const bankMove = candidate.source === 'csv_wechat' && /零钱(?:通)?(提现|充值)/.exec(description)
    const result = internal('检测到本人账户资金划转', explicitTarget || Boolean(bankMove && betweenAccounts))
    return bankMove && result.type === 'transfer' ? { ...result, reverseAccounts: bankMove[1] === '充值' } : result
  }
  if (explicitTarget) return internal('两个账本账户之间的转账')
  if (candidate.type !== 'transfer') return
  return {
    kind: 'uncertain_transfer', type: candidate.type, selected: true, needsCheck: true,
    reason: '暂无法确认转账归属或缺少明确的转入账户，请核对收支方向与账户'
  }
}
