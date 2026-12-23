import { describe, expect, it } from 'vitest'
import { decodeQrChunksWithPassword, encodeQrChunksWithPassword, parseQrPayloads } from '../src/domain/sync/qrTransfer'

describe('QR transfer envelope', () => {
  it('compresses, encrypts, shards and restores a ledger with the same password', async () => {
    const source = { transactions: [{ id: 'one', amountCents: 1234, deletedAt: null, updatedAt: 2 }] }
    const chunks = await encodeQrChunksWithPassword(source, 'folio-pass', 30)
    expect(chunks.length).toBeGreaterThan(1)
    const restored = await decodeQrChunksWithPassword(parseQrPayloads(chunks.map((chunk) => chunk.payload).join('\n')), 'folio-pass')
    expect(restored.transactions?.[0]).toMatchObject({ id: 'one', amountCents: 1234 })
    await expect(decodeQrChunksWithPassword(chunks, 'wrong-pass')).rejects.toThrow('口令不对，或者内容没复制全')
  })
})
