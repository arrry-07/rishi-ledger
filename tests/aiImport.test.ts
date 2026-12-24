import { afterEach, describe, expect, it, vi } from 'vitest'
import { classifyMerchants, extractFile, runAIImport, type Extraction, type ImportCandidate } from '../src/domain/import'
import { EMPTY_CONFIG, readImages, ZHIPU } from '../src/domain/nlp/aiAdapter'

const options = { config: { ...EMPTY_CONFIG, zhipu: { ...ZHIPU, apiKey: 'test-only' } } }
const data = (input: Partial<Extraction>): Extraction => ({ candidates: [], texts: [], tables: [], warnings: [], images: [], ...input })
const response = (value: unknown) => Response.json({ choices: [{ message: { content: JSON.stringify(value) } }] })
const fake = (fn: (text: string) => unknown) => {
  const fetch = vi.fn(async (_url: string, init: RequestInit) => {
    const message = JSON.parse(String(init.body)).messages[1].content
    const value = fn(message)
    return value instanceof Response ? value : response(value)
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}
const tx = (counterparty: string): ImportCandidate => ({
  date: '2024-02-10', time: '12:00', type: 'expense', amountCents: 500, note: '只存在本地的备注', counterparty, account: '微信', category: '其他', source: 'file_local'
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('导入 AI 外发范围', () => {
  it('仅发送五行脱敏样本，映射到原表列并本地读取所有金额，不采用模型账目', async () => {
    const rows = [['日期', '订单号', '金额', '卡号', '收支', '商户'], ...Array.from({ length: 8 }, (_, i) => [
      '2024/2/1 8:10:11', 'secret' + i, i + '.41', 'fake-card', '支出', 'shop' + i
    ])]
    const fetch = fake(sample => {
      expect(JSON.parse(sample)).toHaveLength(5)
      expect(sample).not.toMatch(/secret|fake-card|shop4|订单号|卡号/)
      return { headerRow: 0, date: 0, amount: 1, type: 2, counterparty: 3, transactions: [{ amount: 900 }] }
    })
    const result = await runAIImport(data({ tables: [rows] }), options)
    expect(fetch).toHaveBeenCalledTimes(1)
    const [route, init] = fetch.mock.calls[0]
    expect(route).toContain('/api/ai/chat')
    expect(JSON.parse(String(init.body))).toMatchObject({ thinking: { type: 'disabled' } })
    expect(result.candidates).toHaveLength(8)
    expect(result.candidates[7]).toMatchObject({ source: 'file_local', amountCents: 741, date: '2024-02-01', time: '08:10', counterparty: 'shop7' })
    expect(result.candidates[7].fingerprint).toHaveLength(64)
    expect(JSON.stringify(result)).not.toContain('secret')
  })

  it('模型列号越界拒绝导入，不把全表重发给模型', async () => {
    const fetch = fake(() => ({ headerRow: 0, date: 0, amount: 2 }))
    await expect(runAIImport(data({ tables: [[['日期', '金额'], ['2024-04-01', '5']]] }), options)).rejects.toThrow('列号')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('正负号、千分位、状态和非法金额在本地处理', async () => {
    fake(() => ({ headerRow: 0, date: 0, amount: 1, status: 2 }))
    const table = [['日期', '发生额', '状态'], ['2024-03-01', '+1,001.23'], ['2024-03-01', '-0.01'], ['2024-03-01', '1e8'], ['2024-03-01', '8', '交易取消']]
    const { candidates } = await runAIImport(data({ tables: [table] }), options)
    expect(candidates.map(x => [x.type, x.amountCents])).toEqual([['income', 100123], ['expense', 1], ['expense', 0]])
    expect(candidates[2].check).toBeTruthy()
  })

  it('杂乱表按脱敏文字重新分块，必须保留原文核对', async () => {
    const table = [['摘要', '手机号'], ['早餐 6 元', 'private']]
    const fetch = fake(text => {
      expect(text).not.toContain('private')
      return text.startsWith('[') ? { messy: true } : { transactions: [{ amount: 6, sourceSnippet: '早餐 6 元' }] }
    })
    await expect(runAIImport(data({ tables: [table] }), options)).rejects.toThrow('表格全文')
    expect(fetch).toHaveBeenCalledTimes(1)
    const { candidates } = await runAIImport(data({ tables: [table] }), { ...options, allowMessyTableText: true })
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(candidates[0]).toMatchObject({ source: 'file_ai', amountCents: 600, date: '', sourceSnippet: '早餐 6 元' })
    expect(candidates[0].check).toBeTruthy()
  })

  it('长文本分片不超过 4000，丢弃缺少或捏造原文的明细并提示', async () => {
    const fetch = fake(text => {
      expect(text.length).toBeLessThanOrEqual(4000)
      return { transactions: [{ amount: '12.50', sourceSnippet: text.slice(0, 5), date: '2024-03-21' }, { amount: 10 }, { amount: 90, sourceSnippet: '假原文' }] }
    })
    const { candidates, warnings } = await runAIImport(data({ texts: ['a'.repeat(4000) + 'b'.repeat(3200)] }), options)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(candidates.map(tx => tx.sourceSnippet)).toEqual(['aaaaa', 'bbbbb'])
    expect(candidates.every(tx => tx.amountCents === 1250 && tx.check)).toBe(true)
    expect(warnings).toHaveLength(4)
  })

  it('每批最多 40 个去重商户，第二批限流重试失败时保留已分类明细', async () => {
    vi.useFakeTimers()
    const candidates = [...Array.from({ length: 41 }, (_, i) => tx('商户' + i)), tx('商户0')]
    const fetch = fake(text => {
      expect(text).not.toContain('只存在本地')
      const names: string[] = JSON.parse(text)
      if (names.length === 40) return { categories: names.map(() => '餐饮') }
      return Response.json({}, { status: 429 })
    })
    const pending = classifyMerchants(candidates, options)
    await vi.advanceTimersByTimeAsync(1600)
    const result = await pending
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(result.candidates).toHaveLength(42)
    expect(result.candidates.filter(tx => tx.category === '餐饮')).toHaveLength(41)
    expect(result.warnings[0]).toContain('429')
  })

  it('超时降级保留原明细，且失败消息不会回显密钥', async () => {
    vi.stubGlobal('fetch', (_: string, { signal }: RequestInit) => new Promise((_, reject) => {
      signal?.addEventListener('abort', () => reject(new DOMException('', 'AbortError')))
    }))
    const candidates = [tx('早餐铺')]
    const result = await classifyMerchants(candidates, { ...options, timeoutMs: 5 })
    expect(result.candidates).toEqual(candidates)
    expect(result.warnings[0]).toContain('没有回应')
    fake(() => Response.json({ error: { message: 'test-only' } }, { status: 500 }))
    expect((await classifyMerchants(candidates, options)).warnings[0]).not.toContain('test-only')
  })

  it('扫描页保留每笔日期，原来的单日读图仍显示首日', async () => {
    const blob = new Blob(['fake'], { type: 'image/jpeg' })
    const parsed = await extractFile({ name: 'scan.pdf', bytes: Uint8Array.of(1) }, { pdf: {
      async extractPdf() { return { textPages: [], scannedPageImages: [{ page: 1, blob }], totalPages: 1, truncated: false } }
    } })
    fake(() => ({ kind: 'entry', transactions: [{ amount: 5, date: '2024-02-10' }, { amount: 10, date: '2024-02-11' }] }))
    const { candidates } = await runAIImport(parsed, options)
    expect(candidates.map(tx => tx.date)).toEqual(['2024-02-10', '2024-02-11'])
    expect(candidates.every(tx => tx.check)).toBe(true)
    const original = await readImages([blob], '', options.config)
    expect(original.transactions.map(tx => tx.date)).toEqual(['2024-02-10', '2024-02-10'])
  })

  it('图片缺日期不填今天，转账缺目标账户也不改成支出', async () => {
    fake(() => ({ kind: 'entry', transactions: [{ type: 'transfer', amount: 10, date: null }] }))
    const { candidates } = await runAIImport(data({ images: [new Blob(['scan'], { type: 'image/png' })] }), options)
    expect(candidates[0]).toMatchObject({ type: 'transfer', date: '', targetAccount: '' })
  })

  it('后续页失败显式提示，已解析部分仍可核对', async () => {
    fake(() => Response.json({}, { status: 500 }))
    const result = await runAIImport(data({ candidates: [tx('早餐铺')], texts: ['第二张发票'] }), options)
    expect(result.candidates).toHaveLength(1)
    expect(result.warnings[0]).toContain('部分识别')
  })

  it('无 Key 时表格、文本与商户分类均用本地规则，不发网络请求', async () => {
    const fetch = fake(() => { throw new Error('离线流程发出了网络请求') })
    const context = { date: '2026-12-25', categories: ['交通出行', '餐饮'] }
    const result = await runAIImport(data({
      tables: [[['交易日期', '发生额', '商户名称'], ['2026-12-20', '-6.00', '合成地铁']]],
      texts: ['12月21日 咖啡 20元\n地铁5元'], images: [new Blob(['synthetic'])]
    }), { config: EMPTY_CONFIG, context })
    expect(result.candidates.map(row => [row.date, row.category, row.amountCents])).toEqual([
      ['2026-12-20', '交通出行', 600], ['2026-12-21', '餐饮', 2000], ['2026-12-21', '交通出行', 500]
    ])
    expect(result.warnings[0]).toContain('无法读取图片')
    expect((await classifyMerchants([tx('瑞幸咖啡')], { context })).candidates[0].category).toBe('餐饮')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('文本已识别批次保留，429 后只离线处理剩余材料', async () => {
    vi.useFakeTimers()
    const fetch = fake(text => text === '2026-12-20 咖啡 10元'
      ? { transactions: [{ sourceSnippet: text, date: '2026-12-20', amount: 10 }] }
      : Response.json({}, { status: 429 }))
    const pending = runAIImport(data({ texts: ['2026-12-20 咖啡 10元', '2026-12-21 地铁 4元', '2026-12-22 午饭 20元'] }), {
      ...options, context: { categories: ['餐饮', '交通出行'] }
    })
    await vi.advanceTimersByTimeAsync(1600)
    const result = await pending
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(result.candidates.map(row => [row.source, row.date, row.amountCents])).toEqual([
      ['file_ai', '2026-12-20', 1000], ['file_local', '2026-12-21', 400], ['file_local', '2026-12-22', 2000]
    ])
    expect(result.warnings[0]).toContain('429')
  })

  it('网络失败时通用银行表头以本地金额解析，不重试外发整表', async () => {
    const fetch = vi.fn(async () => { throw new TypeError('offline') })
    vi.stubGlobal('fetch', fetch)
    const { candidates, warnings } = await runAIImport(data({ tables: [[['交易日期', '借方金额', '贷方金额'], ['2026-12-20', '', '20.12']]] }), options)
    expect(fetch).toHaveBeenCalledOnce()
    expect(candidates[0]).toMatchObject({ source: 'file_local', type: 'income', amountCents: 2012 })
    expect(warnings[0]).toContain('连不上接口')
  })
})
