import { describe, expect, it, vi } from 'vitest'
import { deflateSync, strToU8, zipSync } from 'fflate'
import { importLedgerZip } from '../src/domain/sync/archiveZip'
import { decodeQrChunksWithPassword, encodeQrChunks, encodeQrChunksWithPassword, parseQrPayloads } from '../src/domain/sync/qrTransfer'
import { bindDirectoryAndSync } from '../src/domain/sync/fileSystemSync'
import { decryptLedgerSnapshot, deriveSyncCredentials, encryptLedgerSnapshot, generateSyncCode } from '../src/domain/sync/cloudCrypto'
import { createDemoLedger } from '../src/db/demoSeed'

describe('备份文件边界', () => {
  it('ZIP 缺少图片或内容校验不符时跳过坏图，保留文字、好图和 JPEG 类型', async () => {
    const image = strToU8('abc')
    const sha256 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    const asset = { id: 'j', sha256, mimeType: 'image/jpeg', updatedAt: 1, deletedAt: null, sizeBytes: 3 }
    const good = { ...asset, id: 'good', sha256: 'legacy-image' }
    const ledger = strToU8(JSON.stringify({ transactions: createDemoLedger().transactions, assets: [asset, good, { ...asset, id: 'deleted', deletedAt: 1 }] }))
    const file = (bytes?: Uint8Array) => zipSync({ 'ledger.json': ledger, 'assets/legacy-image.webp': image, ...(bytes && { [`assets/${sha256}.webp`]: bytes }) })
    for (const zip of [file(), file(strToU8('xyz'))]) {
      const restored = await importLedgerZip(zip)
      expect(restored.skippedImages).toBe(1)
      expect(restored.transactions).toHaveLength(17)
      expect(restored.assets?.map((row) => row.id)).toEqual(['good'])
      expect(await restored.assets?.[0].blob.text()).toBe('abc')
    }
    await expect(importLedgerZip(zipSync({ 'ledger.json': strToU8('{') }))).rejects.toThrow()
    expect((await importLedgerZip(file(image))).assets?.[0].blob.type).toBe('image/jpeg')
  })

  it('二维码拒绝混用或未知的分片模式', async () => {
    const chunks = await encodeQrChunksWithPassword({ transactions: [] }, '', 10)
    for (const index of [0, 1]) {
      const bad = chunks.map((chunk, i) => i === index ? { ...chunk, payload: chunk.payload.replace('.open.', '.other.') } : chunk)
      await expect.soft(decodeQrChunksWithPassword(bad)).rejects.toThrow()
    }
  })

  it('文件夹支持缺少新表的旧账本，损坏金额不能写回文件', async () => {
    const book = { ...createDemoLedger(), assets: [], meta: [] }
    const write = vi.fn()
    let remote: unknown = { transactions: [] }
    const handle = {
      getFile: async () => new Blob([JSON.stringify(remote)]),
      createWritable: async () => ({ write, close: vi.fn() })
    }
    vi.stubGlobal('window', { showDirectoryPicker: async () => ({ getFileHandle: async () => handle }) })
    try {
      await expect.soft(bindDirectoryAndSync(book)).resolves.toMatchObject({ snapshot: { transactions: book.transactions } })
      write.mockClear()
      remote = { ...book, transactions: [{ ...book.transactions[0], amountCents: 'bad', updatedAt: Date.now() + 100 }] }
      await expect.soft(bindDirectoryAndSync(book)).rejects.toThrow()
      expect(write).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('二维码、云端与 ZIP 拒绝超出解压上限的账本', async () => {
    const book = { ...createDemoLedger(), meta: [], assets: [] }
    book.transactions[0].note = 'x'.repeat(32 * 1024 * 1024)
    const plain = strToU8(JSON.stringify(book))
    const compressed = deflateSync(plain)
    const encoded = Buffer.from(compressed).toString('base64url')
    const chunks = [{ index: 0, total: 1, payload: `FOLIO2.1.1.open.${encoded}` }]
    const { encryptionKey } = await deriveSyncCredentials(generateSyncCode())
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const magic = strToU8('RSH1')
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: magic }, encryptionKey, compressed)
    const envelope = new Uint8Array([...magic, ...iv, ...new Uint8Array(cipher)])
    const blocked = async (action: Promise<unknown>) => action.then(() => false, (error) => error.message.includes('上限'))
    expect.soft(await blocked(decodeQrChunksWithPassword(chunks))).toBe(true)
    expect.soft(await blocked(decryptLedgerSnapshot(envelope, encryptionKey))).toBe(true)
    expect.soft(await blocked(encryptLedgerSnapshot(book, encryptionKey))).toBe(true)
    expect(await blocked(importLedgerZip(zipSync({ 'ledger.json': plain })))).toBe(true)
  }, 15000)

  it('粘贴入口还能合并旧版 FOLIO1 分片', async () => {
    const input = encodeQrChunks({ transactions: [] }, 10).map((chunk) => chunk.payload).join('\n')
    expect(await decodeQrChunksWithPassword(parseQrPayloads(input))).toEqual({ transactions: [] })
  })

  it('ZIP 单张图片压缩流损坏时其他文件仍能读出', async () => {
    const name = 'assets/damaged.webp'
    const image = strToU8('abc'.repeat(50))
    const assets = ['damaged', 'good'].map((id) => ({ id, sha256: id, sizeBytes: image.length, updatedAt: 1 }))
    const zip = zipSync({
      [name]: image, 'assets/good.webp': image, 'ledger.json': strToU8(JSON.stringify({ transactions: [], assets }))
    })
    const header = new DataView(zip.buffer)
    const start = 30 + header.getUint16(26, true) + header.getUint16(28, true)
    zip[start] |= 6 // deflate 保留块类型
    const result = await importLedgerZip(zip)
    expect(result.skippedImages).toBe(1)
    expect(result.assets?.map((row) => row.id)).toEqual(['good'])
  })

})
