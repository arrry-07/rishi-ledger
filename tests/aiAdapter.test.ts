import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAGPIE, modeOf, parseWithAIFallback, systemPrompt, testAIConnection, type AIConfig } from '../src/domain/nlp/aiAdapter'

const context = { date: '2026-12-20', time: '12:00', accounts: ['微信', '支付宝', '银行卡', '现金'], categories: ['餐饮', '社交聚餐', '其他', '生活费', '其他收入', '内部转账'] }
const local: AIConfig = { baseUrl: '', model: '', apiKey: '', enabled: true, mode: 'local', local: MAGPIE }
const custom: AIConfig = { baseUrl: 'https://api.example.com', model: 'm', apiKey: 'k', enabled: true }
const reply = (content: unknown, init: ResponseInit = {}) => new Response(JSON.stringify({ choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }] }), { headers: { 'content-type': 'application/json' }, ...init })
const mock = (response: () => Response | Promise<Response>) => { const spy = vi.fn((_url: string, _init: RequestInit) => Promise.resolve().then(response)); vi.stubGlobal('fetch', spy); return spy }
afterEach(() => { vi.unstubAllGlobals() })

describe('解析方式', () => {
  it('旧配置没有 mode，启用过的算自带 Key', () => {
    expect(modeOf(undefined)).toBe('rules')
    expect(modeOf(custom)).toBe('custom')
    expect(modeOf({ ...custom, enabled: false })).toBe('rules')
  })

  it('本地规则不发请求', async () => {
    const spy = mock(() => reply({}))
    expect((await parseWithAIFallback('午餐26元', { ...local, mode: 'rules' }, context)).result.source).toBe('local')
    expect(spy).not.toHaveBeenCalled()
  })

  it('本机 API 走转发，没填 Key 就不带 Authorization', async () => {
    const spy = mock(() => reply({ kind: 'entry', transactions: [{ type: 'expense', amount: 26, category: '餐饮', account: '支付宝', note: '午餐' }], journals: [] }))
    const { result, usedFallback } = await parseWithAIFallback('午餐26元', local, context)
    expect(usedFallback).toBe(false)
    expect(result.transactions[0]).toMatchObject({ amountCents: 2600, category: '餐饮', account: '支付宝', check: undefined })
    const [url, init] = spy.mock.calls[0]
    expect(url).toBe('/local-api/chat/completions')
    expect(JSON.parse(String(init.body))).toMatchObject({ model: MAGPIE.model, reasoning_effort: 'high' })
    expect(init.headers).toEqual({ 'Content-Type': 'application/json', 'X-Local-Api-Base': MAGPIE.baseUrl })
  })

  it('思考强度按设置传；旧配置没有这一项时用中档', async () => {
    const spy = mock(() => reply({ kind: 'entry', journals: [{ title: '散步' }] }))
    await parseWithAIFallback('散步', { ...local, local: { ...MAGPIE, effort: 'none' } }, context)
    await parseWithAIFallback('散步', { ...local, local: { baseUrl: MAGPIE.baseUrl, model: MAGPIE.model, apiKey: '' } }, context)
    await parseWithAIFallback('散步', custom, context)
    expect(spy.mock.calls.map(([, init]) => JSON.parse(String(init.body)).reasoning_effort)).toEqual(['none', 'high', undefined])
  })

  it('自带 Key 直连填的地址', async () => {
    const spy = mock(() => reply({ kind: 'entry', transactions: [], journals: [{ title: '散步' }] }))
    await parseWithAIFallback('散步', custom, context)
    expect(spy.mock.calls[0][0]).toBe('https://api.example.com/v1/chat/completions')
    expect(spy.mock.calls[0][1].headers).toMatchObject({ Authorization: 'Bearer k' })
  })

  it.each([
    ['接口报错', () => new Response('{"error":{"message":"额度用完"}}', { status: 429, headers: { 'content-type': 'application/json' } }), '额度用完'],
    ['连不上', () => { throw new TypeError('Failed to fetch') }, '连不上接口'],
    ['不是 JSON', () => reply('好的，我来帮你记账'), '不是 JSON'],
    ['空结果', () => reply({ kind: 'entry', transactions: [], journals: [] }), '无法识别'],
    ['静态站点没有转发', () => new Response('<html>', { headers: { 'content-type': 'text/html' } }), 'npm run dev']
  ])('%s时退回本地规则', async (_, response, message) => {
    mock(response)
    const answer = await parseWithAIFallback('午餐26元', local, context)
    expect(answer.usedFallback).toBe(true)
    expect(answer.error).toContain(message)
    expect(answer.result.transactions[0].amountCents).toBe(2600)
  })

  it('超时也退回本地规则', async () => {
    vi.stubGlobal('fetch', (_: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('', 'AbortError')))))
    expect((await parseWithAIFallback('午餐26元', local, context, 20)).error).toContain('没有回应')
  })

  it('测试连接会说清楚缺什么', async () => {
    expect((await testAIConnection({ ...local, local: { ...MAGPIE, model: '' } })).message).toContain('模型名')
    expect((await testAIConnection({ ...custom, apiKey: '' })).ok).toBe(false)
  })
})

describe('本地模型预设', () => {
  const offline: AIConfig = { ...local, preset: 'model', offline: { baseUrl: 'http://127.0.0.1:11434', model: 'qwen', apiKey: '', effort: '' } }

  it('用自己填的地址和模型，没指定思考强度就不传', async () => {
    const spy = mock(() => reply({ kind: 'entry', journals: [{ title: '散步' }] }))
    expect((await parseWithAIFallback('散步', offline, context)).usedFallback).toBe(false)
    const [url, init] = spy.mock.calls[0]
    expect(url).toBe('/local-api/chat/completions')
    expect(init.headers).toMatchObject({ 'X-Local-Api-Base': 'http://127.0.0.1:11434/v1' })
    expect(JSON.parse(String(init.body))).toMatchObject({ model: 'qwen' })
    expect(String(init.body)).not.toContain('reasoning_effort')
  })

  it('服务不认额外参数时去掉再试一次，Magpie 不重试', async () => {
    const refuse = () => new Response('{"error":{"message":"response_format"}}', { status: 400, headers: { 'content-type': 'application/json' } })
    let calls = 0
    const spy = mock(() => calls++ ? reply('```json\n{"kind":"entry","journals":[{"title":"散步"}]}\n```') : refuse())
    expect((await parseWithAIFallback('散步', { ...offline, offline: { ...offline.offline!, effort: 'low' } }, context)).usedFallback).toBe(false)
    expect(String(spy.mock.calls[1][1].body)).not.toMatch(/response_format|reasoning_effort/)
    const once = mock(refuse)
    expect((await parseWithAIFallback('散步', local, context)).usedFallback).toBe(true)
    expect(once).toHaveBeenCalledTimes(1)
  })

  it('没填地址时不发请求，直接用本地规则', async () => {
    const spy = mock(() => reply({}))
    expect((await parseWithAIFallback('午餐26元', { ...local, preset: 'model' }, context)).result.source).toBe('local')
    expect(spy).not.toHaveBeenCalled()
  })
})

describe('模型结果的校验', () => {
  const parse = async (text: string, content: unknown) => { mock(() => reply(content)); return (await parseWithAIFallback(text, local, context)).result }

  it('算出来的金额要核对，没有实付金额就留空', async () => {
    const result = await parse('AA了120我出一半，满100减20买了洗发水', { kind: 'entry', transactions: [{ type: 'expense', amount: 60, note: 'AA' }, { type: 'expense', amount: null, note: '洗发水' }] })
    expect(result.transactions.map((item) => [item.amountCents, Boolean(item.check)])).toEqual([[6000, true], [0, true]])
  })

  it('不认识的分类、账户、类型和将来的日期都换成安全值', async () => {
    const result = await parse('午餐26元', { kind: 'entry', date: '2999-01-01', transactions: [{ type: 'gift', amount: '26', category: '不存在', account: '比特币', note: '午餐' }, 'x', null], journals: 'x' })
    expect(result.transactions).toHaveLength(1)
    expect(result.transactions[0]).toMatchObject({ type: 'expense', category: '其他', account: '微信', date: '2026-12-20' })
  })

  it('转账缺了转入账户就不当转账', async () => {
    const result = await parse('转了300元', { kind: 'entry', transactions: [{ type: 'transfer', amount: 300, account: '微信', targetAccount: '微信' }, { type: 'transfer', amount: 300, account: '银行卡', targetAccount: '支付宝' }], journals: [] })
    expect(result.transactions.map((item) => [item.type, Boolean(item.check)])).toEqual([['expense', true], ['transfer', false]])
  })

  it('查账缺条件时用本地规则补上', async () => {
    const result = await parse('上个月餐饮花了多少', { kind: 'query', query: { flow: 'drop table' } })
    expect(result.query).toMatchObject({ flow: 'expense', categoryNames: ['餐饮'], aggregation: 'sum' })
    expect(result.query?.dateRange?.from).toMatch(/-01$/)
  })

  it('提示词带上日期、星期、分类和账户', () => {
    const prompt = systemPrompt(context)
    expect(prompt).toContain('2026-12-20（星期日）')
    expect(prompt).toContain('社交聚餐')
    expect(prompt).not.toContain('内部转账')
  })
})
