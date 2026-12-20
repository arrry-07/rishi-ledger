import { sha256Bytes } from '../csv/deduplicator'

export interface CompressedImage {
  blob: Blob
  thumbBlob: Blob
  sha256: string
  width: number
  height: number
  thumbWidth: number
  thumbHeight: number
}

function scaledSize(width: number, height: number, max: number): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

function encode(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('图片压缩失败')), type, quality))
}

async function canvasBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  const blob = await encode(canvas, 'image/webp', quality)
  // Safari 不会编码 WebP，会悄悄给出很大的 PNG，这时改用 JPEG
  return blob.type === 'image/webp' ? blob : encode(canvas, 'image/jpeg', quality)
}

export async function compressImage(file: Blob): Promise<CompressedImage> {
  const bitmap = await createImageBitmap(file)
  const size = scaledSize(bitmap.width, bitmap.height, 1600)
  const thumb = scaledSize(bitmap.width, bitmap.height, 420)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, size.width, size.height)
  const blob = await canvasBlob(canvas, 0.8)
  const thumbCanvas = document.createElement('canvas')
  thumbCanvas.width = thumb.width
  thumbCanvas.height = thumb.height
  thumbCanvas.getContext('2d')?.drawImage(bitmap, 0, 0, thumb.width, thumb.height)
  const thumbBlob = await canvasBlob(thumbCanvas, 0.78)
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const sha256 = await sha256Bytes(bytes)
  bitmap.close()
  return { blob, thumbBlob, sha256, width: size.width, height: size.height, thumbWidth: thumb.width, thumbHeight: thumb.height }
}
