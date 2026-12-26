import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'

const source = new URL('../public/vendor/pdf-engine/', import.meta.url)
const files = ['pdf-reader.mjs', 'pdf.min.mjs', 'pdf.worker.min.mjs']
const text = 'This is a searchable PDF receipt.'

function makePdf(pageCount: number, encrypted = false) {
  const content = 'BT /F1 12 Tf 12 100 Td (  This   is a searchable PDF receipt.  ) Tj ET'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pageCount} /Kids [${Array.from(
      { length: pageCount },
      (_, index) => `${5 + index} 0 R`
    ).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    ...Array.from({ length: pageCount }, () =>
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 260 200] /Resources << /Font << /F1 3 0 R >> >> /Contents 4 0 R >>'
    )
  ]
  const encryption = encrypted
    ? ` /Encrypt ${objects.push(`<< /Filter /Standard /V 1 /R 2 /P -4 /O <${'12'.repeat(32)}> /U <${'34'.repeat(32)}> >>`)} 0 R /ID [<00112233> <00112233>]`
    : ''
  let pdf = '%PDF-1.4\n'
  const offsets = objects.map((object, index) => {
    const offset = pdf.length
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
    return String(offset).padStart(10, '0') + ' 00000 n \n'
  })
  const startXref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.join('')}`
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R${encryption} >>\nstartxref\n${startXref}\n%%EOF\n`
  return new TextEncoder().encode(pdf)
}

describe('static PDF vendor', () => {
  beforeAll(() => {
    execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/copy-pdf-vendor.mjs', import.meta.url))])
  })

  it('copies both PDF.js modules alongside the reader', () => {
    for (const file of files) {
      expect(readFileSync(new URL(file, source)).length).toBeGreaterThan(0)
    }
  })

  it('extracts cleaned text and keeps the input reusable', async () => {
    const { extractPdf } = await import('../public/vendor/pdf-engine/pdf-reader.mjs')
    const bytes = makePdf(1)
    const original = bytes.slice()
    await expect(extractPdf(bytes)).resolves.toEqual({
      textPages: [{ page: 1, text }],
      scannedPageImages: [],
      totalPages: 1,
      truncated: false
    })
    expect(bytes).toEqual(original)
  })

  it('reports the full page count while processing at most the requested pages', async () => {
    const { extractPdf } = await import('../public/vendor/pdf-engine/pdf-reader.mjs')
    const bytes = makePdf(9)
    const byDefault = await extractPdf(bytes)
    expect(byDefault.textPages.map(({ page }) => page)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    await expect(extractPdf(bytes, { maxPages: 2 })).resolves.toEqual({
      textPages: [{ page: 1, text }, { page: 2, text }],
      scannedPageImages: [],
      totalPages: 9,
      truncated: true
    })
  })

  it('reports a damaged PDF in Chinese', async () => {
    const { extractPdf } = await import('../public/vendor/pdf-engine/pdf-reader.mjs')
    await expect(extractPdf(new TextEncoder().encode('not a PDF'))).rejects.toThrow('PDF 文件损坏或格式无效')
  })

  it('reports a password-protected PDF in Chinese', async () => {
    const { extractPdf } = await import('../public/vendor/pdf-engine/pdf-reader.mjs')
    await expect(extractPdf(makePdf(1, true))).rejects.toThrow('此 PDF 已加密，请先解除密码保护')
  })
})

// CI runs the normal suite before building. Enable this assertion against a fresh dist.
it.runIf(process.env.PDF_VENDOR_CHECK_BUILD === '1')('ships PDF.js outside the main bundle and precache', () => {
  const dist = new URL('../dist/', import.meta.url)
  for (const file of files) {
    expect(readFileSync(new URL(`vendor/pdf-engine/${file}`, dist))).toEqual(readFileSync(new URL(file, source)))
  }

  const assets = new URL('assets/', dist)
  const entries = readdirSync(assets).filter(file => /^index-.*\.js$/.test(file))
  expect(entries).toHaveLength(1)
  const main = readFileSync(new URL(entries[0], assets))
  // PR #33–#42 合入 M2/M3/M4 与应用内更新后基线约 1.08 MB；PDF.js（~1.5 MB）仍由下方断言严格隔离在主包外
  expect(main.length).toBeLessThan(1_200_000)
  expect(main.toString()).not.toMatch(/pdfjs-dist|pdf\.worker\.min\.mjs|PDFWorker/)

  const sw = readFileSync(new URL('sw.js', dist), 'utf8')
  expect(sw).not.toMatch(/url:\s*["']vendor\/pdf-engine\//)
  expect(sw).toContain('pdf-engine')
  expect(sw).toContain('CacheFirst')
})
