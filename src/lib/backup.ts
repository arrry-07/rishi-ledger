import { LedgerSizeError, MAX_ARCHIVE_BYTES, MAX_LEDGER_BYTES } from '../domain/sync/ledgerInput'
import type { AppMetaRecord, LedgerSnapshot } from '../domain/types'
import { daysBetween, toISO } from './date'
import { qty } from './format'
import { isNativeAndroid } from './nativeAndroid'

/** 恢复前先看文件大小，超了抛 LedgerSizeError：JSON 全是文字，上限比带照片的 ZIP 小。 */
export function checkBackupSize(bytes: number, zipped: boolean): void {
  if (bytes > (zipped ? MAX_ARCHIVE_BYTES : MAX_LEDGER_BYTES)) throw new LedgerSizeError()
}

/** 超过这么多天没备份就提醒。 */
export const STALE_DAYS = 7

/** 上次备份到现在几天；从没备份过是 null。 */
export function daysSinceBackup(meta: AppMetaRecord[], now = Date.now()): number | null {
  const last = meta.find((item) => item.key === 'lastBackupAt')?.value
  return typeof last === 'number' ? Math.max(0, Math.floor((now - last) / 86_400_000)) : null
}

export function backupLabel(days: number | null): string { return days === null ? '还没备份过' : days === 0 ? '今天备份过' : `${qty(days, '天')}前备份` }
export function backupStale(days: number | null): boolean { return days === null || days > STALE_DAYS }

export interface BackupAlert { days: number | null; stale: boolean; label: string; message: string | null }

/** 侧栏、设置目录和今日页共用一套备份提醒判断：纯演示不提醒；首次从第一条自己记的记录满 7 天才提醒；之后距上次备份超过 7 天提醒。 */
export function backupAlert(snapshot: LedgerSnapshot, now = Date.now(), synced = false): BackupAlert {
  const days = daysSinceBackup(snapshot.meta, now)
  const label = backupLabel(days)
  const photos = synced ? '云同步不带照片，照片只在这台设备上。' : ''
  if (days !== null) {
    const stale = days > STALE_DAYS
    return { days, stale, label, message: stale ? `上次备份是 ${qty(days, '天')}前。${photos}` : null }
  }
  const ownDates = [...snapshot.transactions, ...snapshot.journalEntries]
    .filter((item) => !item.deletedAt && !item.id.startsWith('demo-'))
    .map((item) => item.date)
    .sort()
  if (!ownDates.length) return { days, stale: false, label, message: null }
  const today = toISO(new Date(now))
  const stale = daysBetween(ownDates[0], today) >= STALE_DAYS
  return { days, stale, label, message: stale ? `还没有备份过${synced ? `。${photos}` : isNativeAndroid() ? '，数据只在这台设备上。' : '，数据只在这个浏览器里。'}` : null }
}
