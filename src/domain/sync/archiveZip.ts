import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import type { LedgerSnapshot } from '../types'

const PRIVATE_META = new Set(['aiConfig', 'pinAuth', 'cloudSync'])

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
  for (const asset of snapshot.assets.filter((item) => !item.deletedAt)) {
    files[`assets/${asset.sha256}.webp`] = new Uint8Array(await asset.blob.arrayBuffer())
  }
  return new Blob([zipSync(files, { level: 6 })], { type: 'application/zip' })
}

export async function importLedgerZip(input: ArrayBuffer | Uint8Array): Promise<Partial<LedgerSnapshot>> {
  const files = unzipSync(input instanceof Uint8Array ? input : new Uint8Array(input))
  const ledger = files['ledger.json']
  if (!ledger) throw new Error('归档中没有 ledger.json')
  const snapshot = JSON.parse(strFromU8(ledger)) as Partial<LedgerSnapshot>
  const assets = snapshot.assets ?? []
  for (const asset of assets) {
    const image = files[`assets/${asset.sha256}.webp`]
    if (image) {
      asset.blob = new Blob([image], { type: 'image/webp' })
      asset.thumbBlob = asset.blob
    }
  }
  return snapshot
}
