import { describe, expect, it } from 'vitest'
import { createDemoLedger } from '../src/db/demoSeed'
import { parseNaturalLanguage } from '../src/domain/nlp/localParser'
import type { LedgerSnapshot } from '../src/domain/types'
import { countRecords, handAdded, liveDraft, needsCheck, toRecords, wantsPhotoNote, withoutRow, type Draft } from '../src/lib/draft'

const demo = createDemoLedger(new Date('2026-12-22T12:00:00+08:00'))
const snapshot: LedgerSnapshot = { ...demo, assets: [], meta: [] }
const DATE = '2026-12-22'
const context = { date: DATE, accounts: demo.accounts.map((item) => item.name), categories: demo.categories.map((item) => item.name) }
const type = (previous: Draft | null, text: string) => liveDraft(previous, parseNaturalLanguage(text, context), snapshot, DATE, [])
const edit = (draft: Draft, index: number, patch: Partial<Draft['tx'][number]>): Draft => ({ ...draft, tx: draft.tx.map((item, at) => at === index ? { ...item, ...patch } : item) })

describe('边写边列', () => {
  it('接着打字时行的 id 不变，新的一笔排在后面', () => {
    const first = type(null, '午餐 26 元')!
    const next = type(first, '午餐 26 元，打车 18.5 元')!
    expect(next.tx.map((item) => item.note)).toEqual(['午餐', '打车'])
    expect(next.tx[0].id).toBe(first.tx[0].id)
    expect(type(next, '早餐 8 元，午餐 26 元，打车 18.5 元')!.tx.slice(1).map((item) => item.id)).toEqual(next.tx.map((item) => item.id))
  })

  it('用户改过的分类和账户，原话没动那一项就留着；原话改了的用新的', () => {
    const mine = edit(type(null, '午餐 26 元')!, 0, { category: '社交聚餐', amount: '30', worthy: true })
    const more = type(mine, '午餐 26 元，地铁 4 元')!
    expect(more.tx[0]).toMatchObject({ category: '社交聚餐', amount: '30', worthy: true })
    const changed = type(more, '午餐 28 元，地铁 4 元')!
    expect(changed.tx[0]).toMatchObject({ category: '社交聚餐', amount: '28', worthy: true })
  })

  it('去掉的行接着打字也不会回来，那一句改了才重新列', () => {
    const both = type(null, '午餐 26 元，地铁 4 元')!
    const one = withoutRow(both, both.tx[0].id)
    expect(type(one, '午餐 26 元，地铁 4 元，水果 9 元')!.tx.map((item) => item.note)).toEqual(['地铁', '水果'])
    expect(type(one, '午餐 27 元，地铁 4 元')!.tx.map((item) => item.note)).toEqual(['午餐', '地铁'])
  })

  it('去掉的行不会因为后面补的话改了星标、账户或核对提示而回来', () => {
    const first = type(null, '午餐 26 元')!
    const gone = withoutRow(first, first.tx[0].id)
    for (const more of ['，很开心', '，和朋友一起', '，用支付宝', '，都用支付宝', '，每人一半']) expect(type(gone, `午餐 26 元${more}`)?.tx ?? [], more).toEqual([])
  })

  it('翻成收入以后接着打字，分类跟着收入走，不会挂到支出分类上', () => {
    const mine = edit(type(null, '50 元')!, 0, { type: 'income', category: '其他收入' })
    const more = type(mine, '50 元打车')!
    expect(more.tx[0]).toMatchObject({ type: 'income', category: '其他收入', amount: '50' })
    const saved = toRecords(more, snapshot, [], true).transactions[0]
    expect(demo.categories.find((item) => item.id === saved.categoryId)?.flow).toBe('income')
  })

  it('手动加的行一直在，文字清空了也在', () => {
    const typed = type(null, '午餐 26 元')!
    const added: Draft = { ...typed, tx: [...typed.tx, { id: 'mine', type: 'expense', amount: '5', category: '其他', account: '微信', note: '手动', tags: [], worthy: false, time: '' }] }
    expect(type(added, '午餐 26 元，地铁 4 元')!.tx.map((item) => item.note)).toEqual(['午餐', '地铁', '手动'])
  })

  it('选过的日期留着，没选过就跟着原话走', () => {
    const typed = type(null, '昨天午餐 26 元')!
    expect(typed.date).toBe('2026-12-21')
    expect(type({ ...typed, date: '2026-12-10' }, '昨天午餐 26 元，地铁 4 元')!.date).toBe('2026-12-10')
    expect(type(typed, '前天午餐 26 元')!.date).toBe('2026-12-20')
  })

  it('点过「没问题」的不再问，金额一变就要重新核对', () => {
    const unsure = type(null, '和室友吃火锅 AA 了 120 我出一半')!
    expect(needsCheck(unsure)).toBe(true)
    const fine = edit(unsure, 0, { check: undefined })
    expect(needsCheck(fine)).toBe(false)
    expect(needsCheck(type(fine, '和室友吃火锅 AA 了 120 我出一半。地铁 4 元')!)).toBe(false)
    expect(needsCheck(type(fine, '和室友吃火锅 AA 了 150 我出一半')!)).toBe(true)
  })

  it('账连着的记事在重新列之后仍然连着', () => {
    const typed = type(null, '午餐 26 元，和同学聊到很开心')!
    const next = type(typed, '午餐 26 元，和同学聊到很开心。打车 18 元')!
    expect(next.tx[0].journalId).toBe(next.journals[0].id)
    const saved = toRecords(next, snapshot, [], true)
    expect(saved.transactions[0].linkedJournalId).toBe(saved.journals[0].id)
    expect(saved.transactions[0]).not.toHaveProperty('read')
  })

  it('去掉过的行，文字全删掉重写同一句会重新列出来', () => {
    const typed = type(null, '咖啡 18 元')!
    const none = withoutRow(typed, typed.tx[0].id)
    expect(type(none, '咖啡 18 元')!.tx).toEqual([])
    expect(type(none, '')).toBeNull()
    expect(type(type(none, ''), '咖啡 18 元')!.tx).toHaveLength(1)
  })

  it('整句换成另一笔，不带着原来的星标和账户', () => {
    const mine = edit(type(null, '咖啡 18 元')!, 0, { worthy: true, account: '支付宝' })
    expect(type(mine, '地铁 4 元')!.tx[0]).toMatchObject({ note: '地铁', worthy: false, account: '微信' })
    expect(type(mine, '咖啡 20 元')!.tx[0]).toMatchObject({ amount: '20', worthy: true, account: '支付宝' })
  })

  it('变成查账句子时只留手动加的行', () => {
    const typed = type(null, '午餐 26 元')!
    const added: Draft = { ...typed, tx: [...typed.tx, { id: 'mine', type: 'expense', amount: '5', category: '其他', account: '微信', note: '手动', tags: [], worthy: false, time: '' }] }
    expect(handAdded(added)!.tx.map((item) => item.note)).toEqual(['手动'])
    expect(handAdded(typed)).toBeNull()
    // 大模型列的清单不跟着文字走，问一句账不能把它清掉
    const listed = { ...added, live: undefined }
    expect(handAdded(listed)).toBe(listed)
  })

  describe('只有照片时列的那条记事', () => {
    const photos = (previous: Draft | null, title = '12月22日的照片', tags: string[] = []) => liveDraft(previous, { kind: 'entry', source: 'local', rawText: '', transactions: [], journals: !wantsPhotoNote(previous) ? [] : [{ id: '', date: DATE, title, body: '', tags: [], highlight: false, linkedTransactionIndexes: [], source: 'local' }] }, snapshot, DATE, tags)
    const gone = (previous: Draft) => liveDraft(previous, { kind: 'entry', source: 'local', rawText: '', transactions: [], journals: [] }, snapshot, DATE, [])
    const named = () => { const draft = photos(null)!; return { ...draft, journals: [{ ...draft.journals[0], title: '周末爬山', highlight: true }] } }

    it('没改过就让位给写的内容', () => { expect(type(photos(null), '门票 30 元')!.journals).toEqual([]) })
    it('改过标题，再写字、问账、换日期、重新打开都还在，也不会多出一条', () => {
      const mine = [{ title: '周末爬山', highlight: true }]
      expect(type(named(), '门票 30 元')!.journals).toMatchObject(mine)
      expect(handAdded(named())!.journals).toMatchObject(mine)
      expect(photos(named(), '12月23日的照片')!.journals).toMatchObject(mine)
      expect(photos(type(named(), '门票 30 元'))!.journals).toMatchObject(mine)
    })
    it('旁边另加了一条记事，重新列时两条都在', () => {
      const extra = { id: 'mine', title: '排队很久', body: '', tags: [], highlight: false }
      const both = named()
      expect(photos({ ...both, journals: [...both.journals, extra] })!.journals.map((item) => item.title).sort()).toEqual(['周末爬山', '排队很久'].sort())
      const plain = photos(null)!
      expect(photos({ ...plain, journals: [...plain.journals, extra] })!.journals.map((item) => item.title)).toEqual(['12月22日的照片', '排队很久'])
    })
    it('改过标题后再打标签，标签跟着输入框走', () => {
      expect(photos(named(), undefined, ['爬山'])!.journals).toMatchObject([{ title: '周末爬山', tags: ['爬山'] }])
      expect(photos(photos(named(), undefined, ['爬山']))!.journals).toMatchObject([{ title: '周末爬山', tags: [] }])
    })
    it('只点过星标：换日期标题跟着变，照片全删掉就撤下', () => {
      const plain = photos(null)!
      const starred = { ...plain, journals: [{ ...plain.journals[0], highlight: true }] }
      expect(photos(starred, '12月23日的照片')!.journals).toMatchObject([{ title: '12月23日的照片', highlight: true }])
      expect(gone(starred)).toBeNull()
      expect(gone(named())!.journals).toMatchObject([{ title: '周末爬山' }])
    })
    it('已经手动写了一条记事再加图，不多列一条', () => {
      const typed = type(null, '午餐 15 元')!
      const mine = { ...typed, journals: [{ id: 'mine', title: '爬山', body: '', tags: [], highlight: false }] }
      expect(photos(mine)!.journals.map((item) => item.title)).toEqual(['爬山'])
    })
    it('再写字，照片仍挂在改过标题的那条上', () => {
      const both = type(named(), '今天很开心')!
      expect(both.journals.map((item) => item.title)).toEqual(['周末爬山', expect.any(String)])
      expect(toRecords(both, snapshot, ['photo'], true).journals[0]).toMatchObject({ title: '周末爬山', assetIds: ['photo'] })
    })
    it('文字记事的星标不会带到照片上', () => {
      const happy = type(null, '今天很开心')!
      const starred = { ...happy, journals: happy.journals.map((item) => ({ ...item, highlight: true })) }
      const cleared = photos(starred)!
      expect(cleared.journals).toMatchObject([{ title: '12月22日的照片', highlight: false }])
      expect(type(cleared, '天气好')!.journals).toHaveLength(1)
    })
  })

  it('条数只算真会入账的', () => {
    const typed = type(null, '午餐 26 元，地铁 4 元')!
    expect(countRecords(typed)).toBe(2)
    expect(countRecords(edit(typed, 0, { amount: '' }))).toBe(1)
  })
})
