import { useRef, useState, type ReactNode } from 'react'
import { useApp } from '../app-context'
import { repository } from '../db/repository'
import type { JournalEntry, MediaAsset, Transaction } from '../domain/types'
import { dayLabel, toISO } from '../lib/date'
import { filesToAssets, useBlobUrl } from '../lib/photos'
import { Icon } from './icons'
import { useExit } from './kit'
import { useLayer } from './ui'

export type PhotoOwner = { kind: 'tx'; record: Transaction } | { kind: 'journal'; record: JournalEntry }

export async function savePhotos(owner: PhotoOwner, assetIds: string[], added: MediaAsset[], removed: string[]): Promise<void> {
  const stamp = Date.now()
  if (owner.kind === 'tx') await repository.saveTransaction({ ...owner.record, assetIds, updatedAt: stamp }, added, removed)
  else await repository.saveJournal({ ...owner.record, assetIds, updatedAt: stamp }, added, removed)
}

export function PhotoInput({ onFiles, children, className = 'mini' }: { onFiles: (files: File[]) => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLInputElement>(null)
  return <>
    <button type="button" className={className} aria-label="加图片" title="加图片" onClick={() => ref.current?.click()}>{children}</button>
    <input ref={ref} type="file" accept="image/*" multiple hidden onChange={(event) => { const files = [...event.target.files ?? []]; event.target.value = ''; if (files.length) onFiles(files) }} />
  </>
}

function Thumb({ asset, onOpen, onRemove }: { asset: MediaAsset; onOpen?: () => void; onRemove?: () => void }) {
  const url = useBlobUrl(asset.thumbBlob)
  return <div><button type="button" className="im" aria-label="看大图" disabled={!onOpen} onClick={onOpen} style={onOpen ? undefined : { opacity: 1 }}>{url && <img src={url} alt="" />}</button>{onRemove && <button type="button" className="rm" aria-label="去掉这张" onClick={onRemove}><Icon name="close" /></button>}</div>
}

/** 已入库照片的缩略图，点开看大图。 */
export function PhotoStrip({ ids, gallery, large, className = '' }: { ids: string[]; gallery?: string[]; large?: boolean; className?: string }) {
  const { ix, open } = useApp()
  const assets = ids.map(ix.asset).filter((item): item is MediaAsset => Boolean(item))
  if (!assets.length) return null
  const all = gallery ?? assets.map((item) => item.id)
  return <div className={`ph ${large && assets.length === 1 ? 'one' : ''} ${className}`}>{assets.map((asset) => <Thumb key={asset.id} asset={asset} onOpen={() => open({ kind: 'photos', ids: all, index: all.indexOf(asset.id) })} />)}</div>
}

/** 原尺寸的待保存图片，核对读图结果时看得清金额。 */
export function Shot({ asset }: { asset: MediaAsset }) {
  const url = useBlobUrl(asset.blob)
  return url ? <img src={url} alt="附上的原图" /> : null
}

/** 还没入库的照片。 */
export function PendingPhotos({ assets, onRemove }: { assets: MediaAsset[]; onRemove: (id: string) => void }) {
  return assets.length ? <div className="ph">{assets.map((asset) => <Thumb key={asset.id} asset={asset} onRemove={() => onRemove(asset.id)} />)}</div> : null
}

/** 给已有记录直接补图片。 */
export function AddPhotos({ owner }: { owner: PhotoOwner }) {
  const { ix, refresh, toast } = useApp()
  const add = async (files: File[]) => {
    try {
      const assets = await filesToAssets(files, ix.assets)
      await savePhotos(owner, [...new Set([...owner.record.assetIds ?? [], ...assets.map((item) => item.id)])], assets.filter((item) => !ix.asset(item.id)), [])
      await refresh()
      toast(`加了 ${assets.length} 张图片`, true)
    } catch (error) { toast(error instanceof Error ? error.message : '图片没有存上') }
  }
  return <PhotoInput onFiles={(files) => void add(files)}><Icon name="photo" small />加图片</PhotoInput>
}

export function Lightbox({ ids, index, onClose }: { ids: string[]; index: number; onClose: () => void }) {
  const { ix, refresh, toast, open } = useApp()
  const [position, setPosition] = useState(Math.max(0, index))
  const live = ids.filter((id) => ix.asset(id))
  const at = Math.min(position, live.length - 1)
  const asset = ix.asset(live[at])
  const url = useBlobUrl(asset?.blob)
  const touch = useRef(0)
  const step = (amount: number) => setPosition(Math.min(live.length - 1, Math.max(0, at + amount)))
  const ref = useLayer(onClose, (event) => { if (event.key === 'ArrowLeft') step(-1); if (event.key === 'ArrowRight') step(1) })
  useExit(ref)
  const journals = ix.journals.filter((item) => asset && item.assetIds.includes(asset.id))
  const transactions = ix.tx.filter((item) => asset && item.assetIds?.includes(asset.id))
  const journal = journals[0]
  const transaction = transactions[0]
  const remove = async () => {
    if (!asset) return
    const without = (list: string[] | undefined) => (list ?? []).filter((id) => id !== asset.id)
    const last = journals.length + transactions.length <= 1 ? [asset.id] : []
    if (journal) await savePhotos({ kind: 'journal', record: journal }, without(journal.assetIds), [], last)
    else if (transaction) await savePhotos({ kind: 'tx', record: transaction }, without(transaction.assetIds), [], last)
    else await repository.softDeleteAsset(asset.id)
    if (live.length === 1) onClose()
    await refresh()
    toast('图片已移除', true)
  }
  const date = journal?.date ?? transaction?.date ?? (asset && toISO(new Date(asset.createdAt)))
  return <div ref={ref} className="lb" role="dialog" aria-modal="true" aria-label="查看大图" tabIndex={-1}>
    <div className="lbtop"><span className="num">{at + 1} / {live.length}</span><span className="sp" /><button type="button" className="ib" aria-label="移除这张图片" title="移除这张图片" onClick={() => void remove()}><Icon name="trash" /></button><button type="button" className="ib" aria-label="关闭大图" onClick={onClose}><Icon name="close" /></button></div>
    <div className="stage" onTouchStart={(event) => { touch.current = event.touches[0].clientX }} onTouchEnd={(event) => { const moved = event.changedTouches[0].clientX - touch.current; if (Math.abs(moved) > 48) step(moved > 0 ? -1 : 1) }}>
      {at > 0 && <button type="button" className="ib prev" aria-label="上一张" onClick={() => step(-1)}><Icon name="left" /></button>}
      <div className="imgbox" onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>{url && <img src={url} alt={journal?.title ?? transaction?.note ?? '回顾照片'} />}</div>
      {at < live.length - 1 && <button type="button" className="ib next" aria-label="下一张" onClick={() => step(1)}><Icon name="right" /></button>}
    </div>
    <p className="cap">{date && <button type="button" onClick={() => { onClose(); open({ kind: 'day', date }) }}>{dayLabel(date)}{(journal?.title ?? transaction?.note) ? `，${journal?.title ?? transaction?.note}` : ''}</button>}</p>
  </div>
}
