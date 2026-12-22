import type { AppMetaRecord, LedgerCollection, LedgerSnapshot, MediaAsset, SavingsDeposit, SavingsGoal, SyncFields } from '../types'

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

// 时间相同时先选墓碑，再按相同的内容顺序裁决。目标明细独立合并，不能参与起始金额的裁决。
function winsTie(local: object, remote: object): boolean {
  const key = (row: object) => {
    if ('deposits' in row) {
      const goal = row as SavingsGoal
      return JSON.stringify({ ...goal, currentCents: goal.currentCents - liveDepositSum(goal.deposits), deposits: undefined })
    }
    return JSON.stringify(row)
  }
  const deleted = (row: object) => 'deletedAt' in row && Boolean(row.deletedAt)
  if (deleted(local) !== deleted(remote)) return deleted(remote)
  return key(remote) > key(local)
}

function chooseRecord<T extends SyncFields>(local: T | undefined, remote: T): { record: T; changed: boolean; deleted: boolean } {
  if (!local) return { record: remote, changed: true, deleted: Boolean(remote.deletedAt) }
  if (remote.updatedAt > local.updatedAt || (remote.updatedAt === local.updatedAt && winsTie(local, remote))) {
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
    if (!current || incoming.updatedAt > current.updatedAt || (incoming.updatedAt === current.updatedAt && winsTie(current, incoming))) byKey.set(incoming.key, incoming)
  }
  return [...byKey.values()]
}

function depositUpdatedAt(deposit: SavingsDeposit): number {
  return deposit.updatedAt ?? deposit.deletedAt ?? 0
}

function chooseDeposit(current: SavingsDeposit | undefined, incoming: SavingsDeposit): { deposit: SavingsDeposit; changed: boolean } {
  if (!current) return { deposit: incoming, changed: true }
  const incomingAt = depositUpdatedAt(incoming)
  const currentAt = depositUpdatedAt(current)
  if (incomingAt > currentAt || (incomingAt === currentAt && winsTie(current, incoming))) {
    return { deposit: incoming, changed: true }
  }
  return { deposit: current, changed: false }
}

function liveDepositSum(deposits: SavingsDeposit[]): number {
  return deposits.reduce((sum, item) => (item.deletedAt ? sum : sum + item.amountCents), 0)
}

/** 两边各存过一笔时都要留下，撤销的明细用墓碑保留：明细按 id 做 LWW，金额跟着重算，其余字段已由较新的一份决定。 */
export function mergeGoalDeposits(goal: SavingsGoal, ...sources: Array<SavingsGoal | undefined>): SavingsGoal {
  const byId = new Map(goal.deposits.map((item) => [item.id, item]))
  let changed = false
  for (const source of sources) {
    if (!source) continue
    for (const incoming of source.deposits) {
      const chosen = chooseDeposit(byId.get(incoming.id), incoming)
      if (chosen.changed) {
        byId.set(incoming.id, chosen.deposit)
        changed = true
      }
    }
  }
  if (!changed) return goal
  const deposits = [...byId.values()].sort((a, b) =>
    depositUpdatedAt(a) - depositUpdatedAt(b) || (a.id < b.id ? -1 : 1))
  const baseCents = goal.currentCents - liveDepositSum(goal.deposits)
  return { ...goal, deposits, currentCents: baseCents + liveDepositSum(deposits) }
}

export function mergeLedgers(local: LedgerSnapshot, remote: LedgerSnapshot): MergeResult {
  const output = { ...local } as LedgerSnapshot
  const stats = {} as Record<LedgerCollection, MergeStats>
  for (const collection of ['accounts', 'categories', 'transactions', 'journalEntries', 'recurringRules', 'savingsGoals'] as const) {
    const merged = mergeCollection(local[collection] as SyncFields[], remote[collection] as SyncFields[])
    output[collection] = merged.records as never
    stats[collection] = merged.stats
  }
  const localGoals = new Map(local.savingsGoals.map((goal) => [goal.id, goal]))
  const remoteGoals = new Map(remote.savingsGoals.map((goal) => [goal.id, goal]))
  output.savingsGoals = output.savingsGoals.map((goal) => mergeGoalDeposits(goal, localGoals.get(goal.id), remoteGoals.get(goal.id)))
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
