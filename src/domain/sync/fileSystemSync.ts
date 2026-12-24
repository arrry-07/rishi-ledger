import type { LedgerSnapshot } from '../types'
import { LedgerRuleError } from '../ledgerRules'
import { LedgerSizeError, MAX_LEDGER_BYTES, normalizeLedger, SYNC_OPTIONS_KEY } from './ledgerInput'
import { withoutSecrets } from './archiveZip'
import { mergeLedgers } from './mergeEngine'

export function supportsDirectorySync(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window
}

function directorySnapshot<T extends Partial<LedgerSnapshot>>(snapshot: T): T {
  const clean = withoutSecrets(snapshot)
  return { ...clean, meta: clean.meta?.filter(row => row.key !== SYNC_OPTIONS_KEY) }
}

export async function bindDirectoryAndSync(
  snapshot: LedgerSnapshot,
  options?: { assertCurrent?: () => Promise<boolean> }
): Promise<{ snapshot: LedgerSnapshot; message: string }> {
  if (!supportsDirectorySync()) throw new Error('当前浏览器不支持目录直绑，可使用 JSON 或 ZIP 备份')
  const checkEpoch = async (writable?: FileSystemWritableFileStream) => {
    if (options?.assertCurrent && !await options.assertCurrent()) {
      // 中止失败也保留原始的换代错误，绝不 close 提交临时文件。
      if (writable) await writable.abort().catch(() => {})
      throw new LedgerRuleError('stale_epoch')
    }
  }
  const picker = (window as unknown as Window & { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker
  const directory = await picker.call(window)
  // create: true 可能直接创建空文件，读取已有文件后还要在写入前再检查一次。
  await checkEpoch()
  const handle = await directory.getFileHandle('ledger.json', { create: true })
  const file = await handle.getFile()
  let merged: LedgerSnapshot = { ...directorySnapshot(snapshot), assets: [] }
  if (file.size) {
    if (file.size > MAX_LEDGER_BYTES) throw new LedgerSizeError()
    const remote = JSON.parse(await file.text())
    if (!Array.isArray(remote?.transactions) || (remote.meta !== undefined && !Array.isArray(remote.meta))) {
      throw new Error('文件夹里的账本格式不正确，没有写入')
    }
    merged = mergeLedgers(merged, normalizeLedger(directorySnapshot(remote))).snapshot
  }
  const data = JSON.stringify(merged)
  if (new Blob([data]).size > MAX_LEDGER_BYTES) throw new LedgerSizeError()
  await checkEpoch()
  const writable = await handle.createWritable()
  await checkEpoch(writable)
  await writable.write(data)
  await checkEpoch(writable)
  await writable.close()
  return { snapshot: merged, message: '目录已绑定，账本已完成一次双向合并' }
}
