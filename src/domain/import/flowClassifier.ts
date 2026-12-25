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
const directExternalTransfer = /转给|给他人|给别人|跨行转账|银行卡转账|转账(?:到|至)银行卡/
const transferContext = /转账|转入|转出|汇款|划转|提现|充值|钱包|小荷包|银行卡/
const personalMove = /内部转账|本人.{0,8}(?:互转|划转|转入|转出|充值|提现|还款)|(?:余额宝|余利宝|零钱通).{0,8}(?:转入|转出|自动转|申购|赎回)|(?:转入|转出|申购|赎回).{0,8}(?:余额宝|余利宝|零钱通)|(?:花呗|信用卡).{0,8}还款|还款.{0,8}(?:花呗|信用卡)|(?:零钱(?:通)?|钱包|支付宝余额|账户余额|银行卡|支付宝|微信|余额).{0,6}(?:提现|充值)|(?:提现|充值)(?:到|至|入)?(?:零钱(?:通)?|钱包|支付宝余额|账户余额|银行卡)|提现(?:到|至|[-—\s]*)[^，,；;]*银行|(?:余额|支付宝|微信|零钱)提现/
const bankMove = /(?:零钱(?:通)?提现|微信提现|余额提现|支付宝提现|提现(?:到|至|[-—\s]*)[^，,；;]*银行|银行卡充值|(?:零钱|支付宝余额|账户余额|钱包)充值)/

export function classifyImportFlow(candidate: ImportCandidate, accountId?: string, targetAccountId?: string): FlowReview | undefined {
  const description = [candidate.note, candidate.counterparty, candidate.category, candidate.flowDetails].filter(Boolean).join(' ').normalize('NFKC')
  if (feeDescription.test(description) || refundDescription.test(description)) return
  const betweenAccounts = Boolean(accountId && targetAccountId && accountId !== targetAccountId)
  const explicitTarget = betweenAccounts && !('platform' in candidate)
  const internal = (label: string, useTarget = false): FlowReview => ({
    kind: 'internal_transfer',
    type: useTarget ? 'transfer' : candidate.type,
    reason: label + '，属本人账户内部流通，默认跳过不计收支（如需记各卡余额可手动勾选按内部转账入账）',
    selected: false,
    needsCheck: false
  })
  if (/小荷包/.test(description)) {
    const shared = sharedWallet.test(description)
    if (shared && (candidate.type === 'expense' || /转入/.test(description))) return {
      kind: 'shared_wallet', type: 'expense', selected: true, needsCheck: true,
      reason: '检测到外部共同小荷包关键词，暂按真实支出处理；如属个人内部划转可改为不计收支'
    }
    if (!shared && personalWalletMove.test(description)) return internal('支付宝小荷包自动攒或转出')
    return {
      kind: 'uncertain_transfer', type: candidate.type, selected: true, needsCheck: true,
      reason: '无法确定是本人小荷包内部划转还是外部共同小荷包资金流出，请确认归类'
    }
  }
  const hasExternalTransfer = directExternalTransfer.test(description)
    || (sharedWallet.test(description) && (candidate.type === 'transfer' || transferContext.test(description)))
  if (hasExternalTransfer) {
    const bankTransfer = /跨行转账|银行卡转账|转账(?:到|至)银行卡/.test(description)
    return {
      kind: sharedWallet.test(description) ? 'shared_wallet' : 'uncertain_transfer',
      type: candidate.type,
      selected: true,
      needsCheck: true,
      reason: bankTransfer
        ? '检测到向银行卡转账，无法确定是转给他人（真实支出）还是本人跨行互转（不计收支），请确认归类'
        : '检测到可能转给他人或共同账户，无法确定是否为真实收支，请确认归类'
    }
  }
  if (personalMove.test(description) && !sharedWallet.test(description)) {
    // 标准账单会为转账自动补平台账户，只有明确的提现或充值才保留银行卡方向。
    const matchedBankMove = bankMove.test(description)
    const useTarget = explicitTarget || Boolean(matchedBankMove && betweenAccounts)
    const result = internal('检测到本人账户资金划转', useTarget)
    return matchedBankMove && result.type === 'transfer' ? { ...result, reverseAccounts: /充值/.test(description) } : result
  }
  // 纯人工或结构化 transfer 已经带有明确目标，不需要重复进入流转审核。
  if (explicitTarget) return candidate.type === 'transfer' ? undefined : internal('检测到两个账本账户之间的转账', true)
  if (candidate.type !== 'transfer') return
  return {
    kind: 'uncertain_transfer', type: candidate.type, selected: true, needsCheck: true,
    reason: '暂无法确认转账归属或缺少明确的转入账户，请核对收支方向与账户'
  }
}
