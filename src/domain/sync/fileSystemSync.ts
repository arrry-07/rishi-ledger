import type { LedgerSnapshot } from '../types'
import { mergeLedgers } from './mergeEngine'

export function supportsDirectorySync(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window
}

export async function bindDirectoryAndSync(snapshot: LedgerSnapshot): Promise<{ snapshot: LedgerSnapshot; message: string }> {
  if (!supportsDirectorySync()) throw new Error('当前浏览器不支持目录直绑，可使用 JSON 或 ZIP 备份')
  const picker = (window as unknown as Window & { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker
  const directory = await picker()
  const handle = await directory.getFileHandle('ledger.json', { create: true })
  const file = await handle.getFile()
  let merged = snapshot
  if (file.size) {
    const remote = JSON.parse(await file.text()) as LedgerSnapshot
    merged = mergeLedgers(snapshot, remote).snapshot
  }
  const writable = await handle.createWritable()
  await writable.write(JSON.stringify(merged))
  await writable.close()
  return { snapshot: merged, message: '目录已绑定，账本已完成一次双向合并' }
}
