import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDemoLedger } from '../src/db/demoSeed'
import {
  applyAIDuplicateResults, classifyMerchants, createReviewSession, editReviewRow, extractFile, groupReviewRows, runAIImport,
  screenDuplicatesWithAI, sessionToCommitPayload, type Extraction, type ImportCandidate
} from '../src/domain/import'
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

describe('AI 疑似重复审核', () => {
  const ledger = { ...createDemoLedger(), transactions: [] }
  const base = { ...tx('蓝松书店'), note: '图书 · 蓝松书店' }
  const { transactions } = sessionToCommitPayload(createReviewSession(
    Array.from({ length: 27 }, (_, index) => ({ ...base, amountCents: base.amountCents + index })), ledger
  ))
  const review = (count: number) => createReviewSession([
    { ...base, amountCents: 321, fingerprint: 'not-a-candidate' },
    ...Array.from({ length: count }, (_, index) => ({
      ...base, amountCents: base.amountCents + index, time: '12:13', note: '蓝松书店 order_id: DEMO-ABC 手机：13 100 000 000 卡号 1234567890123456 单号：TOKENXYZ',
      account: '银行卡 SAMPLE001'
    }))
  ], { ...ledger, transactions })

  it('只发配对摘要并正确应用重复、不同、无法确定，保留人工路径', async () => {
    const session = review(3)
    const fetch = fake(() => ({ results: [
        { id: 'row-0', verdict: 'duplicate', reason: '金额与商户吻合' },
        { id: 'row-1', verdict: ' DISTINCT ', reason: '两次消费' },
        { id: 'row-2', verdict: 'uncertain', reason: '仍要核对' },
        { id: 'unknown', verdict: 'duplicate', reason: '请求外的行' }
      ] }))
    const { results, warnings } = await screenDuplicatesWithAI(session.rows, options)
    const sent = JSON.parse(String(fetch.mock.calls[0][1].body)).messages[1].content
    expect(sent).not.toMatch(/DEMO-ABC|13 100 000 000|1234567890123456|TOKENXYZ|SAMPLE001|not-a-candidate|fingerprint|sourceSnippet/)
    const pairs = JSON.parse(sent)
    expect(pairs).toHaveLength(3)
    expect(pairs[0]).toMatchObject({ id: 'row-0', current: { amountYuan: 5, time: '12:13' }, other: { amountYuan: 5, time: '12:00', account: '微信' } })
    expect(warnings).toEqual([])
    const updated = applyAIDuplicateResults(session, results)
    const grouped = groupReviewRows(updated)
    expect(grouped.duplicate).toMatchObject([{ id: 'row-1', aiDupVerdict: 'duplicate', aiDupReason: '金额与商户吻合', selected: false }])
    expect(grouped.ready).toContainEqual(expect.objectContaining({ id: 'row-2', aiDupVerdict: 'distinct', selected: true, duplicateKind: undefined }))
    expect(grouped.needs_check).toMatchObject([{ id: 'row-3', aiDupVerdict: 'uncertain', aiDupReason: '仍要核对', selected: true, confirmed: false }])
    const restored = editReviewRow(updated, 'row-1', { selected: true })
    expect(restored.rows[1].selected).toBe(true)
    expect(restored.rows[2].duplicateKind).toBeUndefined()
    expect(session.rows[3].selected).toBe(false)
  })

  it('单批限 25 对，坏结论或接口失败降级，本地判断保留', async () => {
    const session = review(27)
    const fetch = fake(sent => {
      expect(JSON.parse(sent)).toHaveLength(25)
      return { results: [{ id: 'row-0', verdict: 'skip', reason: '不支持' }] }
    })
    expect(await screenDuplicatesWithAI(session.rows, options)).toMatchObject({ results: [], warnings: [expect.any(String), expect.stringContaining('25')] })
    expect(fetch).toHaveBeenCalledOnce()
    expect(await screenDuplicatesWithAI(session.rows, {})).toMatchObject({ results: [], warnings: [expect.stringContaining('不可用')] })
    vi.stubGlobal('navigator', { onLine: false })
    expect(await screenDuplicatesWithAI(session.rows, options)).toMatchObject({ results: [], warnings: [expect.stringContaining('不可用')] })
    expect(fetch).toHaveBeenCalledOnce()
    vi.stubGlobal('navigator', { onLine: true })
    fake(() => Response.json({ error: '模拟失败' }, { status: 503 }))
    expect(await screenDuplicatesWithAI(session.rows, options)).toMatchObject({ results: [], warnings: [expect.stringContaining('未完成')] })
    expect(session.rows[1]).toMatchObject({ duplicateKind: 'soft', selected: false })
  })

  it('AI 映射得到的小荷包转入进入相同的资金流核对', async () => {
    fake(() => ({ headerRow: 0, date: 0, amount: 1, type: 2, note: 3, account: 4 }))
    const mapped = await runAIImport(data({ tables: [[['发生日期', '金额', '收支', '摘要', '账户'],
      ['2030-04-17 14:12', '4.50', '支出', '支付宝小荷包转入', '支付宝']]] }), options)
    expect(groupReviewRows(createReviewSession(mapped.candidates, ledger)).needs_check).toMatchObject([
      { flowReviewKind: 'uncertain_transfer', selected: true, confirmed: false }
    ])
  })
})

describe('导入 AI 外发范围', () => {
  it.each([1, null])('长前言样本剔除敏感列并把表头 %s 映回原表', async headerRow => {
    const rows = [...Array.from({ length: 25 }, (_, i) => ['说明' + i]), ['日期', '订单号', '金额', '收支'],
      ...Array.from({ length: 14 }, (_, i) => ['2030-03-01 08:00', 'hidden-' + i, String(i + 1), '支出'])]
    const fetch = fake(() => ({ headerRow, date: 0, amount: 1, type: 2 }))
    const result = await runAIImport(data({ tables: [rows] }), options)
    const sent = JSON.parse(String(fetch.mock.calls[0][1].body)).messages[1].content
    expect(sent).not.toMatch(/订单号|hidden-/)
    const sample = JSON.parse(sent)
    expect(sample).toHaveLength(12)
    expect(sample[0][0]).toBe('说明24')
    expect(sample[1]).toEqual({ 0: '日期', 1: '金额', 2: '收支' })
    expect(result.candidates).toHaveLength(14)
    expect(result.candidates.at(-1)).toMatchObject({ amountCents: 1400, fingerprint: expect.any(String) })
  })

  it('无表头时即使采样窗口后移也从原表首行读取', async () => {
    const rows = Array.from({ length: 6 }, (_, i) => ['2030-03-01 08:00', String(i + 1), i < 4 ? '' : '支出'])
    fake(() => ({ headerRow: -1, date: 0, amount: 1, type: 2 }))
    const result = await runAIImport(data({ tables: [rows] }), options)
    expect(result.candidates.map(row => row.amountCents)).toEqual([100, 200, 300, 400, 500, 600])
  })

  it.each([
    ['记录时间,消费金额,类型,分类,账户名称,名称,商户,状态', '2026-12-25T16:02:36.000Z,-¥12.505,支出,通讯,校园卡,手机话费,营业厅,成功'],
    ['record_time,money,flow_type,industry_type,pay_type,name,merchant,state', '2026-12-25T16:02:36+08:00,¥-12.505,expense,通讯,校园卡,手机话费,营业厅,completed']
  ])('Cashbook 中英文 CSV 在 AI 接口失败后离线保留原分类 %s', async (header, row) => {
    const input = await extractFile({ name: 'cashbook_record_20261225_160236.csv', bytes: new TextEncoder().encode(header + '\n' + row) })
    const fetch = fake(() => Response.json({}, { status: 401 }))
    const result = await runAIImport(input, options)
    expect(fetch).toHaveBeenCalledOnce()
    expect(result.warnings[0]).toContain('401')
    expect(result.candidates).toMatchObject([{ date: '2026-12-25', time: '16:02', type: 'expense',
      amountCents: 1251, category: '通讯', account: '校园卡', note: '手机话费 · 营业厅', counterparty: '营业厅' }])
  })

  it('AI 与离线同时失败时保留接口原因，原本离线时只提示离线失败', async () => {
    const input = data({ tables: [[['未知', '内容'], ['甲', '乙']]] })
    const fetch = fake(() => Response.json({ error: { message: '服务繁忙' } }, { status: 503 }))
    await expect(runAIImport(input, options)).rejects.toThrow(/AI.*503.*服务繁忙.*离线.*表头/)
    await expect(runAIImport(input, { config: EMPTY_CONFIG })).rejects.toThrow(/^有一张表格未能离线/)
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('表头号无效或非 JSON 时说明列映射失败原因', async () => {
    const input = data({ tables: [[['甲', '乙'], ['1', '2']]] })
    fake(() => ({ headerRow: '12', date: 0, amount: 1 }))
    await expect(runAIImport(input, options)).rejects.toThrow('表头行号')
    fake(() => Response.json({ choices: [{ message: { content: '无法解析' } }] }))
    await expect(runAIImport(input, options)).rejects.toThrow(/表格.*JSON/)
  })

  it.each([undefined, '1'])('表头在说明后，使用脱敏列号和拆分金额，headerRow 为 %s', async headerRow => {
    const rows = [...Array(6).fill(['导出说明']), ['日期', 'order_id', '支出', '收入', '分类', '账户', '备注', '状态'],
      ['20261225', 'private', '(1,234.565)', '', '餐饮', '银行卡', '外卖订单', '成功'],
      ['2026年1月2日', 'private', '', 'CNY 5.005', '红包', '校园卡', '手机', '成功'],
      ['2026/1/3', 'private', '', '80', '工资', '现金', 'x'.repeat(100), '未支付']]
    fake(sample => {
      expect(sample).not.toMatch(/order_id|private|x{61}/)
      expect(JSON.parse(sample)[1]).toMatchObject({ 0: '日期', 1: '支出', 2: '收入', 3: '分类' })
      return { headerRow, date: '0', debit: '1', credit: '2', category: '3', account: '4', note: '5', status: '6' }
    })
    const { candidates } = await runAIImport(data({ tables: [rows] }), options)
    expect(candidates).toMatchObject([
      { date: '2026-12-25', amountCents: 123457, type: 'expense', category: '餐饮', account: '银行卡', note: '外卖订单' },
      { date: '2026-01-02', amountCents: 501, type: 'income', category: '红包', account: '校园卡', note: '手机' }
    ])
  })

  it('仅发送十二行脱敏样本，映射到原表列并本地读取所有金额，不采用模型账目', async () => {
    const rows = [['日期', '订单号', '金额', '卡号', '收支', '商户'], ...Array.from({ length: 14 }, (_, i) => [
      '2024/2/1 8:10:11', 'secret' + i, i + '.41', 'fake-card', '支出', 'shop' + i
    ])]
    const fetch = fake(sample => {
      expect(JSON.parse(sample)).toHaveLength(12)
      expect(sample).not.toMatch(/secret|fake-card|shop11|订单号|卡号/)
      return { headerRow: 0, date: 0, amount: 1, type: 2, counterparty: 3, transactions: [{ amount: 900 }] }
    })
    const result = await runAIImport(data({ tables: [rows] }), options)
    expect(fetch).toHaveBeenCalledTimes(1)
    const [route, init] = fetch.mock.calls[0]
    expect(route).toContain('/api/ai/chat')
    expect(JSON.parse(String(init.body))).toMatchObject({ thinking: { type: 'disabled' } })
    expect(result.candidates).toHaveLength(14)
    expect(result.candidates[13]).toMatchObject({ source: 'file_local', amountCents: 1341, date: '2024-02-01', time: '08:10', counterparty: 'shop13' })
    expect(result.candidates[13].fingerprint).toHaveLength(64)
    expect(JSON.stringify(result)).not.toContain('secret')
  })

  it('模型列号越界拒绝导入，不把全表重发给模型', async () => {
    const fetch = fake(() => ({ headerRow: 0, date: 0, amount: 2 }))
    await expect(runAIImport(data({ tables: [[['日期', '金额'], ['2024-04-01', '5']]] }), options)).rejects.toThrow('列号')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('单金额映射保留原分类、转入账户及 ISO 时钟，并跳过取消的记录', async () => {
    const table = [['datetime', 'type', 'amount', 'account', 'to_account', 'category', 'state'],
      ['2026-12-25T16:02:36.000Z', 'transfer', '¥-5.005', '卡1', '卡2', '调拨', 'completed'],
      ['2026-12-25', 'expense', '1.00', '卡1', '', '餐饮', 'canceled']]
    fake(() => ({ headerRow: '0', date: '0', type: 1, amount: '2', account: 3, targetAccount: 4, status: 6 }))
    const { candidates } = await runAIImport(data({ tables: [table] }), options)
    expect(candidates).toMatchObject([{ date: '2026-12-25', time: '16:02', type: 'transfer', amountCents: 501,
      category: '调拨', account: '卡1', targetAccount: '卡2' }])
  })

  it('拒绝非整数与冲突的拆分金额列，不推测缺失的表头', async () => {
    const input = data({ tables: [[['甲', '乙'], ['20261225', '2']]] })
    fake(() => ({ date: 0, amount: 1 }))
    await expect(runAIImport(input, options)).rejects.toThrow('表头行号')
    fake(() => ({ headerRow: 0, date: 0, amount: 1, category: '1.5' }))
    await expect(runAIImport(input, options)).rejects.toThrow('category')
    fake(() => ({ headerRow: 0, date: 0, debit: 1, credit: 1 }))
    await expect(runAIImport(input, options)).rejects.toThrow('收入支出列')
  })

  it('第二次退避时取消文件导入，立即停止且不发第三次请求', async () => {
    vi.useFakeTimers()
    const controller = new AbortController()
    const fetch = fake(() => Response.json({}, { status: 429 }))
    const pending = runAIImport(data({ texts: ['早餐10元'] }), { ...options, signal: controller.signal })
    await vi.advanceTimersByTimeAsync(2000)
    controller.abort()
    await expect(pending).rejects.toThrow('已取消文件识别')
    expect(fetch).toHaveBeenCalledTimes(2)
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

  it('杂乱表全文也保留像列名的正文，重新出现表头时继续剔除敏感列', async () => {
    const table = [['日期', '金额', '类型', '备注', '摘要'], ['20261225', '18', '支出', '手机', '话费'],
      ['日期', '金额', '类型', '备注', '订单号'], ['20261226', '25', '支出', '银行卡', 'private']]
    fake(text => {
      expect(text).not.toContain('private')
      if (text.startsWith('[')) return { messy: true }
      expect(text).toContain('手机')
      return { transactions: [{ amount: 18, sourceSnippet: '手机' }] }
    })
    const result = await runAIImport(data({ tables: [table] }), { ...options, allowMessyTableText: true })
    expect(result.candidates[0].sourceSnippet).toBe('手机')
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
    await vi.advanceTimersByTimeAsync(4500)
    const result = await pending
    expect(fetch).toHaveBeenCalledTimes(4)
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
    await vi.advanceTimersByTimeAsync(4500)
    const result = await pending
    expect(fetch).toHaveBeenCalledTimes(4)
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
