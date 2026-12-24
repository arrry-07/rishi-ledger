import { deduplicateTransactions, type ImportedTransaction } from '../csv/deduplicator'
import type { Transaction } from '../types'
import type { ReviewRow } from './types'

type Comparable = Pick<Transaction, 'date' | 'amountCents' | 'type' | 'accountId' | 'note'>

function keys(row: Comparable) {
  if (!row.date || !Number.isSafeInteger(row.amountCents) || row.amountCents <= 0) return []
  const prefix = [row.date, row.amountCents, row.type].join('|')
  const words = row.note.toLowerCase().match(/[\p{L}\d]+/gu) ?? []
  const result = row.accountId ? [prefix + '|a|' + row.accountId] : []
  for (const word of words) {
    if (word.length < 2 || /^\d+$|^(账单导入|支付|消费|转账|收入|支出)$/.test(word)) continue
    result.push(prefix + '|n|' + word)
    // 中文常把店名、分店和商品连写。
    for (const match of word.matchAll(/(?=(\p{Script=Han}{2}))/gu)) result.push(prefix + '|n|' + match[1])
  }
  return result
}

/** 标准账单沿用旧版退款/单号规则。无单号的非标账目只做可恢复的相似提示。 */
export function markDuplicates(rows: ReviewRow[], existing: Transaction[]): ReviewRow[] {
  const live = existing.filter(tx => !tx.deletedAt)
  const standard = new Map<string, ImportedTransaction>()
  for (const { candidate } of rows) {
    if ('platform' in candidate && !standard.has(candidate.fingerprint)) standard.set(candidate.fingerprint, candidate)
  }
  const old = new Set(deduplicateTransactions([...standard.values()], live).duplicates.map(item => item.fingerprint))
  const fingerprints = new Set(live.map(tx => tx.fingerprint).filter(Boolean))
  const similar = new Set<string>()
  for (const tx of live) for (const key of keys(tx)) similar.add(key)
  return rows.map(row => {
    const fp = row.candidate.fingerprint
    const hard = fp && (fingerprints.has(fp) || old.has(fp))
    if (fp) fingerprints.add(fp)
    const match = keys(row)
    const soft = match.some(key => similar.has(key))
    const selected = !hard && row.selected && (!soft || row.duplicateKind === 'soft')
    if (selected) for (const key of match) similar.add(key)
    const duplicateKind = hard ? 'hard' : soft ? 'soft' : undefined
    return { ...row, duplicateKind, selected }
  })
}
