async function renderPage(page, maxImageSide) {
  const canvas = globalThis.document?.createElement('canvas')
  const context = canvas?.getContext('2d')
  if (!context) return

  const original = page.getViewport({ scale: 1 })
  const scale = Math.min(1, maxImageSide / Math.max(original.width, original.height))
  const viewport = page.getViewport({ scale })
  canvas.width = Math.max(1, Math.round(viewport.width))
  canvas.height = Math.max(1, Math.round(viewport.height))

  try {
    await page.render({ canvasContext: context, viewport }).promise
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85))
    if (!blob) throw new Error('无法生成扫描页图片')
    return blob
  } finally {
    canvas.width = canvas.height = 0
  }
}

function cleanText(items) {
  return items
    .map(item => item.str + (item.hasEOL ? '\n' : ' '))
    .join('')
    .split('\n')
    .map(line => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
}

export async function extractPdf(bytes, {
  maxPages = 8,
  maxImageSide = 1600,
  minTextCharsPerPage = 24
} = {}) {
  const pdfjs = await import('./pdf.min.mjs')
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('./pdf.worker.min.mjs', import.meta.url).href

  // PDF.js transfers the input buffer to the worker. Keep the caller's bytes usable.
  const task = pdfjs.getDocument({ data: Uint8Array.from(bytes), useWasm: false, stopAtErrors: true })
  try {
    const pdf = await task.promise
    const totalPages = pdf.numPages
    const pageCount = Math.min(totalPages, Math.max(0, Math.floor(maxPages)))
    const textPages = []
    const scannedPageImages = []

    for (let page = 1; page <= pageCount; page++) {
      const pdfPage = await pdf.getPage(page)
      const { items } = await pdfPage.getTextContent()
      const text = cleanText(items)
      if (text && Array.from(text.replace(/\s/g, '')).length >= minTextCharsPerPage) {
        textPages.push({ page, text })
      } else {
        const blob = await renderPage(pdfPage, maxImageSide)
        if (blob) scannedPageImages.push({ page, blob })
      }
      pdfPage.cleanup()
    }

    return { textPages, scannedPageImages, totalPages, truncated: pageCount < totalPages }
  } catch (error) {
    if (error instanceof pdfjs.PasswordException) {
      throw new Error('此 PDF 已加密，请先解除密码保护', { cause: error })
    }
    if (error instanceof pdfjs.InvalidPDFException) {
      throw new Error('PDF 文件损坏或格式无效', { cause: error })
    }
    throw new Error('无法解析 PDF 文件', { cause: error })
  } finally {
    await task.destroy()
  }
}
