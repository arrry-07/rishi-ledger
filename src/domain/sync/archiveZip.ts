import { sha256Bytes } from '../csv/deduplicator'
import { LedgerSizeError, MAX_ARCHIVE_BYTES, MAX_LEDGER_BYTES } from './ledgerInput'
import { strToU8, unzipSync, zipSync } from 'fflate'
import type { LedgerSnapshot } from '../types'

const PRIVATE_META = new Set(['aiConfig', 'pinAuth', 'cloudSync', 'pendingCloudClearAt'])

/** 离开本机的数据不带 API Key 和 PIN 记录。 */
export function withoutSecrets(snapshot: LedgerSnapshot): LedgerSnapshot {
  return { ...snapshot, meta: snapshot.meta.filter((item) => !PRIVATE_META.has(item.key)) }
}

export function serializeLedger(snapshot: LedgerSnapshot): string {
  return JSON.stringify({ ...withoutSecrets(snapshot), assets: snapshot.assets.map((asset) => ({ ...asset, blob: undefined, thumbBlob: undefined })) })
}

export function exportLedgerJson(snapshot: LedgerSnapshot): Blob {
  return new Blob([serializeLedger(snapshot)], { type: 'application/json' })
}

export async function exportLedgerZip(snapshot: LedgerSnapshot): Promise<Blob> {
  const files: Record<string, Uint8Array> = { 'ledger.json': strToU8(serializeLedger(snapshot)) }
  let size = files['ledger.json'].length
  if (size > MAX_LEDGER_BYTES) throw new LedgerSizeError()
  for (const asset of snapshot.assets.filter((item) => !item.deletedAt)) {
    if (files[`assets/${asset.sha256}.webp`]) continue
    size += asset.blob.size
    if (size > MAX_ARCHIVE_BYTES) throw new LedgerSizeError()
    files[`assets/${asset.sha256}.webp`] = new Uint8Array(await asset.blob.arrayBuffer())
  }
  return new Blob([zipSync(files, { level: 6 })], { type: 'application/zip' })
}

export async function importLedgerZip(input: ArrayBuffer | Uint8Array): Promise<Partial<LedgerSnapshot>> {
  let total = 0
  const names = new Set<string>()
  const files = unzipSync(input instanceof Uint8Array ? input : new Uint8Array(input), {
    filter: ({ name, originalSize, size, compression }) => {
      if (name !== 'ledger.json' && !name.startsWith('assets/')) return false
      if (names.has(name) || (!compression && size !== originalSize)) throw new Error('备份文件损坏')
      names.add(name)
      total += originalSize
      if (total > MAX_ARCHIVE_BYTES || (name === 'ledger.json' && originalSize > MAX_LEDGER_BYTES)) throw new LedgerSizeError()
      return true
    }
  })
  const ledger = files['ledger.json']
  if (!ledger) throw new Error('归档中没有 ledger.json')
  const snapshot = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(ledger)) as Partial<LedgerSnapshot>
  const assets = snapshot.assets ?? []
  for (const asset of assets) {
    const image = files[`assets/${asset.sha256}.webp`]
    if (asset.deletedAt) continue
    if (!image || image.length !== asset.sizeBytes || (asset.sha256.length === 64 && await sha256Bytes(image) !== asset.sha256)) {
      throw new Error('备份中的图片缺失或损坏，没有恢复')
    }
    asset.blob = new Blob([image], { type: asset.mimeType === 'image/jpeg' ? 'image/jpeg' : 'image/webp' })
    asset.thumbBlob = asset.blob
  }
  return snapshot
}
