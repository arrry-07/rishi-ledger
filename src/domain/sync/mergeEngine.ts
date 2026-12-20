import type { AppMetaRecord, LedgerCollection, LedgerSnapshot, MediaAsset, SavingsGoal, SyncFields } from '../types'

export interface MergeStats {
  inserted: number
  updated: number
  deleted: number
  keptLocal: number
}

export interface MergeResult {
  snapshot: LedgerSnapshot
  stats: Record<LedgerCollection, MergeStats>
}

function blankStats(): MergeStats {
  return { inserted: 0, updated: 0, deleted: 0, keptLocal: 0 }
}

function chooseRecord<T extends SyncFields>(local: T | undefined, remote: T): { record: T; changed: boolean; deleted: boolean } {
  if (!local) return { record: remote, changed: true, deleted: Boolean(remote.deletedAt) }
  if (remote.updatedAt > local.updatedAt || (remote.updatedAt === local.updatedAt && Boolean(remote.deletedAt) && !local.deletedAt)) {
    return { record: remote, changed: true, deleted: Boolean(remote.deletedAt) }
  }
  return { record: local, changed: false, deleted: Boolean(local.deletedAt) }
}

function mergeCollection<T extends SyncFields>(local: T[], remote: T[]): { records: T[]; stats: MergeStats } {
  const stats = blankStats()
  const byId = new Map(local.map((item) => [item.id, item]))
  for (const incoming of remote) {
    const current = byId.get(incoming.id)
    const chosen = chooseRecord(current, incoming)
    byId.set(incoming.id, chosen.record)
    if (!current) stats.inserted += 1
    else if (chosen.changed) stats.updated += 1
    else stats.keptLocal += 1
    if (chosen.deleted && chosen.changed) stats.deleted += 1
  }
  return { records: [...byId.values()], stats }
}

function mergeAssets(local: MediaAsset[], remote: MediaAsset[]): { records: MediaAsset[]; stats: MergeStats } {
  const byHash = new Map<string, MediaAsset>()
  for (const asset of local) byHash.set(asset.sha256, asset)
  const stats = blankStats()
  for (const incoming of remote) {
    const current = byHash.get(incoming.sha256)
    if (!current) {
      byHash.set(incoming.sha256, incoming)
      stats.inserted += 1
      continue
    }
    const chosen = chooseRecord(current, incoming)
    byHash.set(incoming.sha256, chosen.record)
    if (chosen.changed) stats.updated += 1
    else stats.keptLocal += 1
    if (chosen.deleted && chosen.changed) stats.deleted += 1
  }
  return { records: [...byHash.values()], stats }
}

/** 只合并每日心情和月预算；备份时间、AI 设置、PIN 属于本机，不跟着走。 */
function mergeMeta(local: AppMetaRecord[], remote: AppMetaRecord[]): AppMetaRecord[] {
  const byKey = new Map(local.map((item) => [item.key, item]))
  for (const incoming of remote) {
    if (!incoming.key.startsWith('day:') && incoming.key !== 'monthlyBudgetCents') continue
    const current = byKey.get(incoming.key)
    if (!current || incoming.updatedAt > current.updatedAt) byKey.set(incoming.key, incoming)
  }
  return [...byKey.values()]
}

/** 两边各存过一笔时都要留下：明细按 id 合并，金额跟着重算，其余字段已由较新的一份决定。 */
function mergeDeposits(goals: SavingsGoal[], sources: SavingsGoal[][]): SavingsGoal[] {
  return goals.map((goal) => {
    const known = new Set(goal.deposits.map((item) => item.id))
    const missing = sources.flat().filter((item) => item.id === goal.id).flatMap((item) => item.deposits).filter((item) => !known.has(item.id) && Boolean(known.add(item.id)))
    return missing.length ? { ...goal, deposits: [...goal.deposits, ...missing], currentCents: goal.currentCents + missing.reduce((sum, item) => sum + item.amountCents, 0) } : goal
  })
}

export function mergeLedgers(local: LedgerSnapshot, remote: LedgerSnapshot): MergeResult {
  const output = { ...local } as LedgerSnapshot
  const stats = {} as Record<LedgerCollection, MergeStats>
  for (const collection of ['accounts', 'categories', 'transactions', 'journalEntries', 'recurringRules', 'savingsGoals'] as const) {
    const merged = mergeCollection(local[collection] as SyncFields[], remote[collection] as SyncFields[])
    output[collection] = merged.records as never
    stats[collection] = merged.stats
  }
  output.savingsGoals = mergeDeposits(output.savingsGoals, [local.savingsGoals, remote.savingsGoals])
  const assets = mergeAssets(local.assets, remote.assets)
  output.assets = assets.records
  stats.assets = assets.stats
  output.meta = mergeMeta(local.meta, remote.meta ?? [])
  return { snapshot: output, stats }
}

export function countMergeStats(stats: Record<LedgerCollection, MergeStats>): MergeStats {
  return Object.values(stats).reduce((total, current) => ({
    inserted: total.inserted + current.inserted,
    updated: total.updated + current.updated,
    deleted: total.deleted + current.deleted,
    keptLocal: total.keptLocal + current.keptLocal
  }), blankStats())
}
