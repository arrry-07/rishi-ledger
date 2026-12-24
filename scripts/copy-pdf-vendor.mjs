import { copyFile, mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

const require = createRequire(import.meta.url)
// Use the minified browser build with PDF.js's compatibility polyfills for WebViews.
const source = pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs'))
const target = new URL('../public/vendor/pdf-engine/', import.meta.url)

await mkdir(target, { recursive: true })
for (const file of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
  await copyFile(new URL(file, source), new URL(file, target))
}
