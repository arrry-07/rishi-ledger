import { useEffect, useState } from 'react'
import { compressImage } from '../domain/media/imageCompressor'
import type { MediaAsset } from '../domain/types'
import { uid } from './format'

/** 压缩成可入库的照片。内容相同的照片复用已有记录，不重复占空间。 */
export async function filesToAssets(files: File[], existing: MediaAsset[]): Promise<MediaAsset[]> {
  const bySha = new Map(existing.map((item) => [item.sha256, item]))
  const result: MediaAsset[] = []
  for (const file of files) {
    if (!file.type.startsWith('image/')) throw new Error(`${file.name} 不是图片`)
    let image
    try { image = await compressImage(file) } catch { throw new Error(`${file.name} 读不出来，换成 JPG 或 PNG 再试`) }
    const now = Date.now()
    const asset: MediaAsset = bySha.get(image.sha256) ?? {
      id: uid('asset'), sha256: image.sha256, mimeType: image.blob.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp', blob: image.blob, thumbBlob: image.thumbBlob,
      width: image.width, height: image.height, sizeBytes: image.blob.size, createdAt: now, updatedAt: now, deletedAt: null
    }
    bySha.set(asset.sha256, asset)
    if (!result.some((item) => item.id === asset.id)) result.push(asset)
  }
  return result
}

export function useBlobUrl(blob: Blob | undefined): string | undefined {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!blob) { setUrl(undefined); return }
    const next = URL.createObjectURL(blob)
    setUrl(next)
    // 图片可能还在加载，马上收回地址 Safari 会报加载失败
    return () => { window.setTimeout(() => URL.revokeObjectURL(next), 1000) }
  }, [blob])
  return url
}
