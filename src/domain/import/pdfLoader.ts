import type { PdfEngine, PdfOptions } from './types'

async function loadPdfEngine(): Promise<PdfEngine> {
  const url = new URL('vendor/pdf-engine/pdf-reader.mjs', document.baseURI).href
  return import(/* @vite-ignore */ url).catch(() => {
    throw new Error('PDF 读取组件加载失败，请检查本地资源是否完整。')
  })
}

export async function extractPdf(bytes: Uint8Array, options?: PdfOptions, engine?: PdfEngine) {
  return (engine ?? await loadPdfEngine()).extractPdf(bytes, options)
}
