import { describe, expect, it } from 'vitest'
import { createDemoLedger } from '../src/db/demoSeed'
import type { ParseResult } from '../src/domain/nlp/types'
import { parseNaturalLanguage } from '../src/domain/nlp/localParser'
import { serializeLedger, withoutSecrets } from '../src/domain/sync/archiveZip'
import { mergeLedgers } from '../src/domain/sync/mergeEngine'
import type { LedgerSnapshot } from '../src/domain/types'
import { toDraft, toRecords } from '../src/lib/draft'
import { buildIndex, moodFromWord } from '../src/lib/ledger'

const snapshot = (): LedgerSnapshot => ({ ...createDemoLedger(new Date('2026-12-20T12:00:00')), assets: [], meta: [] })

describe('draft to records', () => {
  it('keeps the link between a bill and its note when other rows are removed', () => {
    const book = snapshot()
    const draft = toDraft(parseNaturalLanguage('早餐 8 元。晚上和朋友吃砂锅 68 元，聊到很开心', { date: '2026-12-10' }), book, '2026-12-10', ['生活'])
    draft.tx = draft.tx.slice(1)
    const { transactions, journals } = toRecords(draft, book, ['photo-1'], false)
    expect(transactions).toHaveLength(1)
    expect(transactions[0]).toMatchObject({ amountCents: 6800, linkedJournalId: journals[0].id, date: '2026-12-10', time: '' })
    expect(journals[0]).toMatchObject({ linkedTxIds: [transactions[0].id], assetIds: ['photo-1'] })
    expect(journals[0].tags).toContain('生活')
  })

  it('skips empty rows and hangs photos on the bill when there is no note', () => {
    const book = snapshot()
    const draft = toDraft(parseNaturalLanguage('午餐 26 元', { date: '2026-12-10' }), book, '2026-12-10', [])
    draft.tx.push({ ...draft.tx[0], id: 'blank', amount: '' })
    const { transactions, journals } = toRecords(draft, book, ['photo-1'], true)
    expect(journals).toHaveLength(0)
    expect(transactions.map((item) => item.assetIds)).toEqual([['photo-1']])
  })

  it('记事标题和正文相同时只填标题，长正文保留', () => {
    const draft = toDraft(parseNaturalLanguage('和朋友看日出，特别开心', {}), snapshot(), '2026-12-10', [])
    expect(draft.journals[0]).toMatchObject({ title: '和朋友看日出，特别开心', body: '' })
    const long = '和朋友看日出，特别开心，下次还想带爸妈一起来看'
    expect(toDraft(parseNaturalLanguage(long, {}), snapshot(), '2026-12-10', []).journals[0].body).toBe(long)
  })

  it('accepts partial model output with amounts in yuan', () => {
    const result = { kind: 'entry', source: 'ai', rawText: '', transactions: [{ type: 'expense', amount: 12.5, note: '咖啡' }], journals: [{ title: '考完了' }] } as unknown as ParseResult
    const draft = toDraft(result, snapshot(), '2026-12-10', [])
    expect(draft.tx[0]).toMatchObject({ amount: '12.50', note: '咖啡', tags: [] })
    expect(draft.journals[0]).toMatchObject({ title: '考完了', body: '' })
  })
})

describe('day notes', () => {
  it('falls back to the mood word of old notes, and respects an explicit choice', () => {
    const book = snapshot()
    expect(moodFromWord('充实')).toBe(5)
    expect(buildIndex(book).moodOf('2026-11-28')).toBe(4)
    book.meta = [{ key: 'day:2026-11-28', value: { mood: -1, line: '' }, updatedAt: 1 }]
    expect(buildIndex(book).moodOf('2026-11-28')).toBe(0)
  })

  it('merges day notes by time but never takes secrets from another device', () => {
    const local = { ...snapshot(), meta: [{ key: 'day:2026-12-01', value: { mood: 2, line: '' }, updatedAt: 1 }, { key: 'pinAuth', value: 'mine', updatedAt: 1 }] }
    const remote = { ...snapshot(), meta: [{ key: 'day:2026-12-01', value: { mood: 5, line: '好' }, updatedAt: 2 }, { key: 'pinAuth', value: 'theirs', updatedAt: 9 }] }
    expect(mergeLedgers(local, remote).snapshot.meta.map((item) => item.value)).toEqual([{ mood: 5, line: '好' }, 'mine'])
  })

  it('leaves the API key and PIN out of exports', () => {
    const book = { ...snapshot(), meta: [{ key: 'aiConfig', value: { apiKey: 'secret-a', mode: 'local', local: { apiKey: 'secret-b' }, offline: { apiKey: 'secret-c' } }, updatedAt: 1 }, { key: 'pinAuth', value: {}, updatedAt: 1 }, { key: 'lastBackupAt', value: 1, updatedAt: 1 }] }
    expect(withoutSecrets(book).meta.map((item) => item.key)).toEqual(['lastBackupAt'])
    expect(serializeLedger(book)).not.toMatch(/secret-|aiConfig/)
  })
})
