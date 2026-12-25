import { deflateSync, strToU8 } from 'fflate'
import { day } from '../nlp/aiAdapter'
import { MAX_CLOUD_PAYLOAD_BYTES } from '../sync/cloudCrypto'
import type { AccountKind, Category, FlowType, Transaction } from '../types'
import { bankPayment } from './bankTemplateParser'
import { markDuplicates } from './dedup'
import { classifyImportFlow } from './flowClassifier'
import { classifyMerchantLocally } from './merchantRules'
import type { AIDuplicateResult, CommitPayload, ImportCandidate, ReviewBucket, ReviewLedger, ReviewRow, ReviewSession } from './types'

function matchesFlow(category: Category, type: FlowType) {
  const transfer = category.id === 'cat-transfer' || category.name === '内部转账'
  return type === 'transfer' ? transfer : !transfer && category.flow === type
}

const accountAliases: [RegExp, AccountKind, string][] = [
  [bankPayment, 'bank', '银行卡'],
  [/微信|零钱|财付通|wechat|weixin/i, 'wechat', '微信'],
  [/支付宝|花呗|余额宝|余利宝|小荷包|亲情卡|先用后付|信用购|蚂蚁|^余额$|alipay/i, 'alipay', '支付宝'],
  [/现金|cash/i, 'cash', '现金']
]

function categoryForFlow(categories: Category[], type: FlowType, category?: string) {
  const available = categories.filter(c => !c.deletedAt && matchesFlow(c, type))
  const fallback = type === 'income' ? '其他收入' : '其他'
  return available.find(c => c.name === category) ?? available.find(c => c.name === fallback) ?? available[0]
}

export function createReviewSession(candidates: ImportCandidate[], ledger: ReviewLedger, defaultAccountId?: string): ReviewSession {
  const accounts = ledger.accounts.filter(account => !account.deletedAt)
  const categories = ledger.categories.filter(category => !category.deletedAt)
  const account = (name = '') => {
    const value = name.trim()
    if (!value) return
    const exact = accounts.find(item => item.name.trim() === value)
    if (exact) return exact.id
    const alias = accountAliases.find(([pattern]) => pattern.test(value))
    if (!alias) return
    const [, kind, label] = alias
    return accounts.find(item => item.kind === kind || item.name.includes(label))?.id
  }
  const rows = candidates.map((input, index): ReviewRow => {
    const sourceAccountId = account(input.account)
    const targetAccountId = account(input.targetAccount)
    const platformAccountId = input.source === 'csv_alipay' || input.tableOrigin === 'alipay-cashbook'
      ? account('支付宝')
      : input.source === 'csv_wechat'
        ? account('微信')
        : undefined
    const resolvedSourceAccountId = sourceAccountId ?? platformAccountId
    const flow = classifyImportFlow(input, resolvedSourceAccountId, targetAccountId)
    const adjusted = flow && (flow.type !== input.type || flow.needsCheck) ? {
      ...input, type: flow.type, check: [input.check, flow.needsCheck && flow.reason].filter(Boolean).join('；') || undefined
    } : input
    const candidate = adjusted.source === 'file_ai' ? adjusted : classifyMerchantLocally(adjusted, { categoryRows: categories })
    const { date, time, amountCents, type, note } = candidate
    const category = categoryForFlow(categories, type, candidate.category)
    const resolvedTarget = 'platform' in input && flow?.kind !== 'internal_transfer' && (!flow?.selected || flow.needsCheck)
      ? undefined : targetAccountId
    const row: ReviewRow = {
      id: 'row-' + index, candidate, date, time, amountCents, type, note,
      accountId: (flow?.reverseAccounts ? targetAccountId : resolvedSourceAccountId) ?? defaultAccountId ?? accounts[0]?.id ?? '',
      targetAccountId: flow?.reverseAccounts ? resolvedSourceAccountId : resolvedTarget,
      categoryId: category?.id ?? '', selected: flow?.selected ?? true,
      confirmed: flow?.kind === 'internal_transfer' ? true : !candidate.check,
      flowReviewKind: flow?.kind, flowReviewReason: flow?.reason
    }
    if (reviewErrors(row, ledger).length) row.confirmed = false
    return row
  })
  return { rows: markDuplicates(rows, ledger.transactions, accounts), ledger }
}

export function reviewErrors(row: ReviewRow, ledger: ReviewLedger): string[] {
  const errors: string[] = []
  if (!day(row.date)) errors.push('请填写有效日期')
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(row.time)) errors.push('请填写有效时间')
  if (!Number.isSafeInteger(row.amountCents) || row.amountCents <= 0) errors.push('金额必须大于零且为整数分')
  const active = (id?: string) => ledger.accounts.some(item => item.id === id && !item.deletedAt)
  if (!active(row.accountId)) errors.push('请选择有效账户')
  if (row.type === 'transfer' && (!active(row.targetAccountId) || row.accountId === row.targetAccountId)) errors.push('请选择不同的转入账户')
  const category = ledger.categories.find(c => !c.deletedAt && c.id === row.categoryId)
  if (!category || !matchesFlow(category, row.type)) errors.push('请选择对应收支方向的分类')
  return errors
}

export function reviewBucket(row: ReviewRow, ledger: ReviewLedger): ReviewBucket {
  if (row.duplicateKind === 'hard' || (!row.selected && row.duplicateKind === 'soft')) return 'duplicate'
  if (!row.selected) return 'ignored'
  if (!row.confirmed || reviewErrors(row, ledger).length) return 'needs_check'
  return 'ready'
}

export function groupReviewRows(session: ReviewSession) {
  const groups: Record<ReviewBucket, ReviewRow[]> = { needs_check: [], duplicate: [], ready: [], ignored: [] }
  for (const row of session.rows) groups[reviewBucket(row, session.ledger)].push(row)
  return groups
}

export function canCommitSession(session: ReviewSession): boolean {
  const selected = session.rows.filter(row => row.selected)
  return selected.length > 0 && selected.every(row => reviewBucket(row, session.ledger) === 'ready')
}

type Edit = Partial<Pick<ReviewRow, 'date' | 'time' | 'type' | 'amountCents' | 'categoryId' | 'accountId' | 'targetAccountId' | 'note' | 'selected'>>

export function editReviewRow(session: ReviewSession, id: string, changes: Edit): ReviewSession {
  const rows = session.rows.map(row => {
    if (row.id !== id || row.duplicateKind === 'hard') return row
    const edited = { ...row, ...changes }
    // 异步商户分类以候选对象定位，手改分类或方向后旧结果应失效。
    if (edited.categoryId !== row.categoryId || edited.type !== row.type) edited.candidate = { ...row.candidate }
    if (edited.note !== row.note || edited.amountCents !== row.amountCents || edited.date !== row.date
      || edited.time !== row.time || edited.type !== row.type || edited.accountId !== row.accountId) {
      edited.aiDupVerdict = edited.aiDupReason = undefined
    }
    if (edited.type !== 'transfer' && edited.type !== row.type) edited.targetAccountId = undefined
    return edited
  })
  return { ...session, rows: markDuplicates(rows, session.ledger.transactions, session.ledger.accounts) }
}

export function confirmReviewRow(session: ReviewSession, id: string): ReviewSession {
  return { ...session, rows: session.rows.map(row =>
    row.id === id && row.selected && !reviewErrors(row, session.ledger).length ? { ...row, confirmed: true } : row) }
}

export function recategorizeSameName(session: ReviewSession, id: string, categoryId: string): ReviewSession {
  const source = session.rows.find(row => row.id === id)
  if (!source || source.type === 'transfer') return session
  const merchant = (row: ReviewRow) => (row.candidate.counterparty || row.note).trim()
  const name = merchant(source)
  return { ...session, rows: session.rows.map(row =>
    name && row.duplicateKind !== 'hard' && row.type === source.type && merchant(row) === name && row.categoryId !== categoryId
      ? { ...row, categoryId, candidate: { ...row.candidate } } : row) }
}

export function setBatchAccount(session: ReviewSession, accountId: string): ReviewSession {
  const rows = session.rows.map(row => row.duplicateKind === 'hard' ? row : { ...row, accountId })
  return { ...session, rows: markDuplicates(rows, session.ledger.transactions, session.ledger.accounts) }
}

export function applyAIDuplicateResults(session: ReviewSession, results: AIDuplicateResult[]): ReviewSession {
  const byId = new Map(results.map(result => [result.id, result]))
  return { ...session, rows: session.rows.map(row => {
    const result = byId.get(row.id)
    if (!result || row.duplicateKind !== 'soft' || !row.duplicateOf) return row
    const evidence = { aiDupVerdict: result.verdict, aiDupReason: result.reason }
    if (result.verdict === 'distinct') return { ...row, ...evidence, duplicateKind: undefined, selected: true }
    if (result.verdict === 'uncertain') return { ...row, ...evidence, selected: true, confirmed: false }
    return { ...row, ...evidence, selected: false }
  }) }
}

export type FlowReviewAction = 'skip_internal' | 'confirm_expense' | 'confirm_income' | 'confirm_transfer'

export function resolveFlowReview(session: ReviewSession, rowId: string, action: FlowReviewAction, applySameName = false): ReviewSession {
  const source = session.rows.find(row => row.id === rowId)
  if (!source?.flowReviewKind || source.duplicateKind === 'hard') return session
  const name = (row: ReviewRow) => row.note.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
  const sourceName = name(source)
  const resolvedIds = new Set<string>()
  const rows = session.rows.map(row => {
    if (row.duplicateKind === 'hard') return row
    if (row !== source && !(applySameName && sourceName && name(row) === sourceName
      && row.flowReviewKind === source.flowReviewKind && row.type === source.type && !row.confirmed)) return row
    resolvedIds.add(row.id)
    if (action === 'skip_internal') return {
      ...row, selected: false, confirmed: true, flowReviewKind: 'internal_transfer' as const,
      flowReviewReason: '已确认属于内部资金划转，不计入真实收支'
    }
    const type = action === 'confirm_expense' ? 'expense' : action === 'confirm_income' ? 'income' : 'transfer'
    const categoryId = row.type === type ? row.categoryId : categoryForFlow(session.ledger.categories, type)?.id ?? ''
    const check = row.candidate.check?.replace('；' + row.flowReviewReason, '')
    const candidate = { ...row.candidate, check: check === row.flowReviewReason ? undefined : check }
    const edited: ReviewRow = { ...row, candidate, type, categoryId, selected: true, confirmed: false }
    edited.confirmed = !candidate.check && !reviewErrors(edited, session.ledger).length
      && (row.aiDupVerdict !== 'uncertain' || row.confirmed)
    return edited
  })
  const deduped = markDuplicates(rows, session.ledger.transactions, session.ledger.accounts)
  return { ...session, rows: action === 'skip_internal' ? deduped : deduped.map(row =>
    resolvedIds.has(row.id) && row.duplicateKind === 'soft' ? { ...row, selected: true } : row) }
}

export function sessionToCommitPayload(session: ReviewSession, currentCloudBytes = 0, importBatchId = 'import-' + crypto.randomUUID()): CommitPayload {
  if (!canCommitSession(session)) throw new Error('请先核对所有选中的账目，并至少选择一笔。')
  const now = Date.now()
  const transactions = session.rows.filter(row => row.selected).map((row, index): Transaction => {
    const { candidate, date, time, type, amountCents, accountId, categoryId, targetAccountId, note } = row
    const { fingerprint, source } = candidate
    return {
      id: fingerprint ? 'import-' + fingerprint.slice(0, 16) : importBatchId + '-' + row.id,
      date, time, type, amountCents, categoryId, accountId, targetAccountId: type === 'transfer' ? targetAccountId : undefined, note,
      tags: ['账单导入'], worthy: false, source, fingerprint, importBatchId, updatedAt: now + index, deletedAt: null
    }
  })
  // 实际同步会将整本账一起压缩，这里只估算本批新增的压缩字节数。
  const estimatedCloudDeltaBytes = deflateSync(strToU8(JSON.stringify(transactions))).length
  return { transactions, importBatchId, estimatedCloudDeltaBytes, cloudWarning: currentCloudBytes + estimatedCloudDeltaBytes >= MAX_CLOUD_PAYLOAD_BYTES }
}
