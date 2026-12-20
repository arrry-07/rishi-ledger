import type { LedgerCollection, LedgerSnapshot, MediaAsset, SyncFields } from '../types'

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

export function mergeLedgers(local: LedgerSnapshot, remote: LedgerSnapshot): MergeResult {
  const output = { ...local } as LedgerSnapshot
  const stats = {} as Record<LedgerCollection, MergeStats>
  for (const collection of ['accounts', 'categories', 'transactions', 'journalEntries', 'recurringRules', 'savingsGoals'] as const) {
    const merged = mergeCollection(local[collection] as SyncFields[], remote[collection] as SyncFields[])
    output[collection] = merged.records as never
    stats[collection] = merged.stats
  }
  const assets = mergeAssets(local.assets, remote.assets)
  output.assets = assets.records
  stats.assets = assets.stats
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
