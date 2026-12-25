import { deflateSync, strToU8 } from 'fflate'
import { day } from '../nlp/aiAdapter'
import { MAX_CLOUD_PAYLOAD_BYTES } from '../sync/cloudCrypto'
import type { AccountKind, Category, FlowType, Transaction } from '../types'
import { bankPayment } from './bankTemplateParser'
import { markDuplicates } from './dedup'
import { classifyMerchantLocally } from './merchantRules'
import type { CommitPayload, ImportCandidate, ReviewBucket, ReviewLedger, ReviewRow, ReviewSession } from './types'

function matchesFlow(category: Category, type: FlowType) {
  const transfer = category.id === 'cat-transfer' || category.name === '内部转账'
  return type === 'transfer' ? transfer : !transfer && category.flow === type
}

const accountAliases: [RegExp, AccountKind, string][] = [
  [bankPayment, 'bank', '银行卡'],
  [/微信|零钱/, 'wechat', '微信'],
  [/支付宝|花呗|余额宝|^余额$/, 'alipay', '支付宝'],
  [/现金/, 'cash', '现金']
]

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
    const candidate = input.source === 'file_ai' ? input : classifyMerchantLocally(input, { categoryRows: categories })
    const { date, time, amountCents, type, note } = candidate
    const available = categories.filter(c => matchesFlow(c, type))
    const fallback = type === 'income' ? '其他收入' : '其他'
    const category = available.find(c => c.name === candidate.category) ?? available.find(c => c.name === fallback) ?? available[0]
    const row: ReviewRow = {
      id: 'row-' + index, candidate, date, time, amountCents, type, note,
      accountId: account(candidate.account) ?? defaultAccountId ?? accounts[0]?.id ?? '',
      targetAccountId: type === 'transfer' ? account(candidate.targetAccount) : undefined,
      categoryId: category?.id ?? '', selected: true, confirmed: !candidate.check
    }
    if (reviewErrors(row, ledger).length) row.confirmed = false
    return row
  })
  return { rows: markDuplicates(rows, ledger.transactions), ledger }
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

type Edit = Partial<Omit<ReviewRow, 'id' | 'candidate' | 'duplicateKind' | 'confirmed'>>

export function editReviewRow(session: ReviewSession, id: string, changes: Edit): ReviewSession {
  const rows = session.rows.map(row => {
    if (row.id !== id || row.duplicateKind === 'hard') return row
    const edited = { ...row, ...changes }
    // 异步商户分类以候选对象定位，手改分类或方向后旧结果应失效。
    if (edited.categoryId !== row.categoryId || edited.type !== row.type) edited.candidate = { ...row.candidate }
    if (edited.type !== 'transfer') edited.targetAccountId = undefined
    return edited
  })
  return { ...session, rows: markDuplicates(rows, session.ledger.transactions) }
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
  return { ...session, rows: markDuplicates(rows, session.ledger.transactions) }
}

export function sessionToCommitPayload(session: ReviewSession, currentCloudBytes = 0, importBatchId = 'import-' + crypto.randomUUID()): CommitPayload {
  if (!canCommitSession(session)) throw new Error('请先核对所有选中的账目，并至少选择一笔。')
  const now = Date.now()
  const transactions = session.rows.filter(row => row.selected).map((row, index): Transaction => {
    const { candidate, date, time, type, amountCents, accountId, categoryId, targetAccountId, note } = row
    const { fingerprint, source } = candidate
    return {
      id: fingerprint ? 'import-' + fingerprint.slice(0, 16) : importBatchId + '-' + row.id,
      date, time, type, amountCents, categoryId, accountId, targetAccountId, note,
      tags: ['账单导入'], worthy: false, source, fingerprint, importBatchId, updatedAt: now + index, deletedAt: null
    }
  })
  // 实际同步会将整本账一起压缩，这里只估算本批新增的压缩字节数。
  const estimatedCloudDeltaBytes = deflateSync(strToU8(JSON.stringify(transactions))).length
  return { transactions, importBatchId, estimatedCloudDeltaBytes, cloudWarning: currentCloudBytes + estimatedCloudDeltaBytes >= MAX_CLOUD_PAYLOAD_BYTES }
}
