import { useEffect, useRef, type ReactNode } from 'react'
import { Button } from '../../components/kit'
import { Drawer } from '../../components/ui'
import { LedgerRuleError, repository, snapshotEpoch } from '../../db/repository'
import { startQrCamera } from '../../domain/sync/qrCamera'
import type { LedgerSnapshot } from '../../domain/types'
import { todayISO } from '../../lib/date'
import { downloadBlob } from '../../lib/format'

export const reason = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback

/** 下载带照片的完整备份，并记下备份时间。未传快照时现读数据库最新内容并校验归属代次。 */
export async function saveZip(options?: { snapshot?: LedgerSnapshot; expectedEpoch?: string }): Promise<boolean> {
  const { exportLedgerZip } = await import('../../domain/sync/archiveZip')
  const latest = options?.snapshot ?? await repository.snapshot()
  const actualEpoch = snapshotEpoch(latest)
  if (options?.expectedEpoch !== undefined && actualEpoch !== options.expectedEpoch) {
    throw new LedgerRuleError('stale_epoch')
  }
  await downloadBlob(await exportLedgerZip(latest), `日拾备份-${todayISO()}.zip`)
  return repository.setMeta('lastBackupAt', Date.now(), { expectedEpoch: actualEpoch, recordUndo: false })
}

export function FileButton({ accept, onFile, kind, children }: { accept: string; onFile: (file: File) => void; kind?: 'pri'; children: ReactNode }) {
  const ref = useRef<HTMLInputElement>(null)
  return <><Button kind={kind} onClick={() => ref.current?.click()}>{children}</Button><input ref={ref} type="file" accept={accept} hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) onFile(file) }} /></>
}

export function Camera({ onFound, onClose, onFail }: { onFound: (value: string) => void; onClose: () => void; onFail: (message: string) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const handlers = useRef({ onFound, onFail })
  handlers.current = { onFound, onFail }
  useEffect(() => video.current ? startQrCamera(video.current, (value) => handlers.current.onFound(value), (message) => handlers.current.onFail(message)) : undefined, [])
  return <Drawer title="扫描二维码" onClose={onClose}><div className="cam"><video ref={video} muted playsInline /><p className="mu" style={{ margin: '12px 0' }}>把二维码放进画面，认出后会自动填进输入框。一片一片地扫。</p><Button onClick={onClose}>结束扫描</Button></div></Drawer>
}
