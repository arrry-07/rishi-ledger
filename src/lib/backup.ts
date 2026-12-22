import type { AppMetaRecord } from '../domain/types'

/** 超过这么多天没备份就提醒。 */
export const STALE_DAYS = 7

/** 上次备份到现在几天；从没备份过是 null。 */
export function daysSinceBackup(meta: AppMetaRecord[], now = Date.now()): number | null {
  const last = meta.find((item) => item.key === 'lastBackupAt')?.value
  return typeof last === 'number' ? Math.max(0, Math.floor((now - last) / 86_400_000)) : null
}

export function backupLabel(days: number | null): string { return days === null ? '还没备份过' : days === 0 ? '今天备份过' : `${days} 天前备份` }
export function backupStale(days: number | null): boolean { return days === null || days > STALE_DAYS }
