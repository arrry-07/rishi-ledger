import type { LedgerSnapshot } from '../types'
import { LedgerSizeError, MAX_LEDGER_BYTES, normalizeLedger } from './ledgerInput'
import { withoutSecrets } from './archiveZip'
import { mergeLedgers } from './mergeEngine'

export function supportsDirectorySync(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window
}

export async function bindDirectoryAndSync(snapshot: LedgerSnapshot): Promise<{ snapshot: LedgerSnapshot; message: string }> {
  if (!supportsDirectorySync()) throw new Error('当前浏览器不支持目录直绑，可使用 JSON 或 ZIP 备份')
  const picker = (window as unknown as Window & { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker
  const directory = await picker.call(window)
  const handle = await directory.getFileHandle('ledger.json', { create: true })
  const file = await handle.getFile()
  let merged: LedgerSnapshot = { ...withoutSecrets(snapshot), assets: [] }
  if (file.size) {
    if (file.size > MAX_LEDGER_BYTES) throw new LedgerSizeError()
    const remote = JSON.parse(await file.text())
    if (!Array.isArray(remote?.transactions)) throw new Error('文件夹里的账本格式不正确，没有写入')
    merged = mergeLedgers(merged, normalizeLedger(remote)).snapshot
  }
  const data = JSON.stringify(merged)
  if (new Blob([data]).size > MAX_LEDGER_BYTES) throw new LedgerSizeError()
  const writable = await handle.createWritable()
  await writable.write(data)
  await writable.close()
  return { snapshot: merged, message: '目录已绑定，账本已完成一次双向合并' }
}
