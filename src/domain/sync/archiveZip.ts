import { sha256Bytes } from '../csv/deduplicator'
import { AI_PROFILES_KEY, API_KEYS_VAULT_KEY, LedgerSizeError, MAX_ARCHIVE_BYTES, MAX_LEDGER_BYTES, normalizeSettingsMeta } from './ledgerInput'
import { strToU8, Unzip, UnzipInflate, unzipSync, zipSync } from 'fflate'
import type { LedgerSnapshot } from '../types'

const PRIVATE_META = new Set(['aiConfig', 'pinAuth', 'cloudSync', 'lastLedgerId', 'lastClearEpoch', 'pendingCloudClearAt', 'cloudClearUndo', 'localEpoch', 'localWipeEpoch', 'autoBookPending', API_KEYS_VAULT_KEY])

/** 离开本机的数据不带 API Key 和 PIN 记录。 */
export function withoutSecrets<T extends Partial<LedgerSnapshot>>(snapshot: T): T {
  if (!snapshot.meta) return snapshot
  return {
    ...snapshot,
    meta: snapshot.meta.filter(item => !PRIVATE_META.has(item.key))
      .map(item => item.key === AI_PROFILES_KEY ? normalizeSettingsMeta(item) : item)
  }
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

// 图片单独解压。某个文件的 deflate 块损坏时，跳过这一张，继续读取后面的文件。
function readImages(input: Uint8Array, sizes: Map<string, number>) {
  const images = new Map<string, Uint8Array<ArrayBuffer>>()
  const stream = new Unzip((file) => {
    const size = sizes.get(file.name)
    if (!size || ![0, 8].includes(file.compression)) return
    sizes.delete(file.name)
    const image = new Uint8Array(size)
    let offset = 0
    file.ondata = (error, chunk, final) => {
      if (error || offset < 0 || offset + chunk.length > size) {
        offset = -1
        return
      }
      image.set(chunk, offset)
      offset += chunk.length
      if (final && offset === size) images.set(file.name, image)
    }
    file.start()
  })
  stream.register(UnzipInflate)
  for (let start = 0; start < input.length; start += 4096) {
    stream.push(input.subarray(start, start + 4096), start + 4096 >= input.length)
  }
  return images
}

export async function importLedgerZip(input: ArrayBuffer | Uint8Array) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input)
  let total = 0
  const sizes = new Map<string, number>()
  // 先检查中央目录和文字账本，图片损坏不能影响文字的恢复。
  const files = unzipSync(bytes, {
    filter: ({ name, originalSize, size, compression }) => {
      if (name !== 'ledger.json' && !name.startsWith('assets/')) return false
      if (sizes.has(name) || (!compression && size !== originalSize)) throw new Error('备份文件损坏')
      sizes.set(name, originalSize)
      total += originalSize
      if (total > MAX_ARCHIVE_BYTES || (name === 'ledger.json' && originalSize > MAX_LEDGER_BYTES)) throw new LedgerSizeError()
      return name === 'ledger.json'
    }
  })
  const ledger = files['ledger.json']
  if (!ledger) throw new Error('这不是日拾导出的备份，账本没有改动')
  const snapshot = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(ledger)) as Partial<LedgerSnapshot>
  if (!Array.isArray(snapshot?.transactions)) throw new Error('这不是日拾导出的备份，账本没有改动')
  sizes.delete('ledger.json')
  const images = sizes.size ? readImages(bytes, sizes) : new Map<string, Uint8Array<ArrayBuffer>>()
  let skippedImages = 0
  const assets: LedgerSnapshot['assets'] = []
  for (const asset of snapshot.assets ?? []) {
    if (asset.deletedAt) continue
    const image = images.get(`assets/${asset.sha256}.webp`)
    if (!image || image.length !== asset.sizeBytes || (asset.sha256.length === 64 && await sha256Bytes(image) !== asset.sha256)) {
      skippedImages++
      continue
    }
    const blob = new Blob([image], { type: asset.mimeType === 'image/jpeg' ? 'image/jpeg' : 'image/webp' })
    assets.push({ ...asset, blob, thumbBlob: blob })
  }
  return { ...snapshot, assets, skippedImages }
}
