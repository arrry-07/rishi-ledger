import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAGPIE, IMAGE_MAX_BYTES, IMAGE_MAX_COUNT, ZHIPU, EMPTY_CONFIG, modeOf, zhipuPoint, isReady, readJson, parseWithAIFallback, readImages, systemPrompt, testAIConnection, type AIConfig } from '../src/domain/nlp/aiAdapter'
import { toJpeg } from '../src/domain/media/imageCompressor'
import { duplicateAIProfile, getActiveAIProfile, normalizeAIConfig, removeAIProfile, routeFor, setActiveAIProfile, stripAIProfileSecrets, upsertAIProfile, type AIProfile } from '../src/domain/nlp/aiAdapter'

vi.mock('../src/domain/media/imageCompressor', () => ({ toJpeg: vi.fn(async () => new Blob([new Uint8Array([9, 9])], { type: 'image/jpeg' })) }))

const context = { date: '2026-12-20', time: '12:00', accounts: ['微信', '支付宝', '银行卡', '现金'], categories: ['餐饮', '社交聚餐', '其他', '生活费', '其他收入', '内部转账'] }
const local: AIConfig = { baseUrl: '', model: '', apiKey: '', enabled: true, mode: 'local', local: MAGPIE }
const custom: AIConfig = { baseUrl: 'https://api.example.com', model: 'm', apiKey: 'k', enabled: true }
const reply = (content: unknown, init: ResponseInit = {}) => new Response(JSON.stringify({ choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }] }), { headers: { 'content-type': 'application/json' }, ...init })
const mock = (response: () => Response | Promise<Response>) => { const spy = vi.fn((_url: string, _init: RequestInit) => Promise.resolve().then(response)); vi.stubGlobal('fetch', spy); return spy }
afterEach(() => { vi.unstubAllGlobals() })

it('旧配置保留所有端点和 Key，隐式路由跟随原模式，显式模式保留旧行为', () => {
  const saved: AIConfig = {
    ...custom,
    mode: 'local',
    preset: 'model',
    local: { ...MAGPIE, apiKey: 'magpie-fixture' },
    offline: { baseUrl: 'http://localhost:11434', model: 'local-text', apiKey: 'local-fixture' },
    zhipu: { ...ZHIPU, apiKey: 'zhipu-fixture' }
  }
  const normalized = normalizeAIConfig(saved)
  expect(normalized).toMatchObject(saved)
  expect(getActiveAIProfile(normalized)?.id).toBe('local_model')
  expect(normalized.profiles?.map(profile => profile.apiKey)).toEqual(['zhipu-fixture', 'k', 'magpie-fixture', 'local-fixture', ''])
  expect(routeFor(normalized)).toEqual(routeFor(saved))
  expect(routeFor(normalized, 'custom')).toEqual(routeFor(saved, 'custom'))
  expect(normalizeAIConfig(normalized)).toEqual(normalized)
})

it('配置可复制、编辑、切换和删除，且独立选择图像模型及思考强度', () => {
  const profile: AIProfile = {
    id: 'second', providerKind: 'openai_compatible', name: '另一个接口',
    baseUrl: 'https://new.example.com/v2', model: 'text', imageModel: 'vision', apiKey: 'fixture', effort: 'high', updatedAt: 1
  }
  const added = upsertAIProfile(custom, profile)
  const copied = duplicateAIProfile(added, profile.id, 'copy', '副本', 2)
  const active = setActiveAIProfile(copied, 'copy')
  expect(routeFor(active, undefined, true)).toMatchObject({ model: 'vision', effort: 'high', url: 'https://new.example.com/v2/chat/completions' })
  expect(routeFor(active)).toMatchObject({ model: 'text' })
  expect(routeFor(active, 'rules')).toBeUndefined()
  expect(getActiveAIProfile(upsertAIProfile(active, { ...profile, id: 'copy', model: 'edited' }))?.model).toBe('edited')
  expect(getActiveAIProfile(removeAIProfile(active, 'copy'))?.id).not.toBe('copy')
  expect(routeFor(setActiveAIProfile(active, null))).toBeUndefined()
  expect(copied.profiles?.find(item => item.id === 'second')).toEqual(profile)
  expect(stripAIProfileSecrets(profile)).not.toHaveProperty('apiKey')
})

it('编辑非激活项也刷新旧通道槽位，纯切换保留更新后的配置', () => {
  const initial = normalizeAIConfig(custom)
  expect(initial.profiles.some(profile => profile.providerKind === 'local_magpie')).toBe(false)
  const edits = initial.profiles.filter(profile => profile.id !== 'rules').map(profile => ({
    ...profile, model: `edited-${profile.id}`, apiKey: `fixture-${profile.id}`
  }))
  const updated = edits.reduce(upsertAIProfile, initial)
  expect.soft(updated.zhipu).toMatchObject({ model: 'edited-zhipu', apiKey: 'fixture-zhipu' })
  expect.soft(updated.offline).toMatchObject({ model: 'edited-local_model', apiKey: 'fixture-local_model' })
  expect.soft(updated).toMatchObject({ model: 'edited-openai_compatible', apiKey: 'fixture-openai_compatible' })
  const switched = normalizeAIConfig({ ...updated, mode: 'zhipu', enabled: true })
  expect(getActiveAIProfile(switched)).toEqual(edits.find(profile => profile.id === 'zhipu'))
  const alternative = { ...edits.find(profile => profile.id === 'openai_compatible')!, id: 'other', apiKey: 'other-fixture' }
  const withOther = upsertAIProfile(switched, alternative)
  expect(withOther.apiKey).toBe('fixture-openai_compatible')
  expect(setActiveAIProfile(withOther, 'other').apiKey).toBe('other-fixture')
  expect(removeAIProfile(withOther, 'openai_compatible').apiKey).toBe('other-fixture')
})

it('新用户默认不含 Magpie，已保存的本地 Magpie 配置 100% 保留并正常路由', () => {
  const fresh = normalizeAIConfig(undefined)
  expect(fresh.profiles.map(p => p.providerKind)).toEqual(['zhipu', 'openai_compatible', 'local_model', 'rules'])
  expect(fresh.profiles.find(p => p.providerKind === 'openai_compatible')?.name).toBe('自定义接口')
  expect(fresh.profiles.find(p => p.providerKind === 'local_model')?.name).toBe('本机接口')

  // 已激活的旧版 Magpie 配置保持完整
  const legacySaved = normalizeAIConfig({
    baseUrl: '', model: '', apiKey: '', enabled: true, mode: 'local', preset: 'magpie',
    local: { baseUrl: 'http://127.0.0.1:3425/v1', model: 'workbuddy-ai/deepseek-v4.1-flash', apiKey: '', effort: 'high' }
  })
  const active = getActiveAIProfile(legacySaved)
  expect(active?.providerKind).toBe('local_magpie')
  expect(active?.baseUrl).toBe('http://127.0.0.1:3425/v1')
  expect(routeFor(legacySaved)).toMatchObject({
    url: '/local-api/chat/completions',
    model: 'workbuddy-ai/deepseek-v4.1-flash',
    effort: 'high'
  })

  // 未修改的旧版默认名自动迁移为统一分类名
  const migrated = normalizeAIConfig({
    ...EMPTY_CONFIG,
    profiles: [
      { id: 'openai_compatible', name: '自己的接口', providerKind: 'openai_compatible', baseUrl: '', model: '', apiKey: '', updatedAt: 0 },
      { id: 'local_model', name: '本地模型', providerKind: 'local_model', baseUrl: '', model: '', apiKey: '', updatedAt: 0 },
      { id: 'local_magpie', name: 'Magpie', providerKind: 'local_magpie', baseUrl: MAGPIE.baseUrl, model: MAGPIE.model, apiKey: '', effort: MAGPIE.effort, updatedAt: 0 },
      { id: 'rules', name: '本地规则', providerKind: 'rules', baseUrl: '', model: '', apiKey: '', updatedAt: 0 }
    ],
    activeProfileId: 'rules'
  })
  expect(migrated.profiles.map(p => [p.id, p.name])).toEqual([
    ['openai_compatible', '自定义接口'],
    ['local_model', '本机接口'],
    ['rules', '本地规则'],
    ['zhipu', '智谱']
  ])
})

describe('解析方式', () => {
  it('本机 Key 只去掉首尾空白，全空白按未填处理', async () => {
    const spy = mock(() => reply('ok'))
    for (const apiKey of ['  demo:id=value  ', '   ']) {
      await testAIConnection({ ...local, local: { ...MAGPIE, apiKey } })
    }
    expect(spy.mock.calls.map(([, init]) => new Headers(init.headers).get('Authorization'))).toEqual(['Bearer demo:id=value', null])
  })

  it('读取带参数和大小写变化的 +json 错误', async () => {
    mock(() => new Response('{"error":{"message":"请求格式不对"}}', {
      status: 422, headers: { 'Content-Type': 'Application/Problem+JSON ; charset="utf-8"' }
    }))
    expect((await testAIConnection(local)).message).toContain('请求格式不对')
  })

  it('旧配置没有 mode，启用过的算自带 Key', () => {
    expect(modeOf(undefined)).toBe('zhipu')
    expect(modeOf(EMPTY_CONFIG)).toBe('zhipu')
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

  it('自带 Key 的文字识别和测试连接走 /api/ai/chat 转发，读图保持直连', async () => {
    const spy = mock(() => reply({ kind: 'entry', transactions: [], journals: [{ title: '散步' }] }))
    await parseWithAIFallback('散步', custom, context)
    expect(spy.mock.calls[0][0]).toBe('/api/ai/chat')
    expect(spy.mock.calls[0][1].headers).toMatchObject({ Authorization: 'Bearer k', 'X-AI-Base': 'https://api.example.com/v1' })

    const conn = await testAIConnection({ ...custom, apiKey: '  k  ' })
    expect(conn.ok).toBe(true)
    expect(spy.mock.calls[1][0]).toBe('/api/ai/chat')
    expect(spy.mock.calls[1][1].headers).toMatchObject({ Authorization: 'Bearer k', 'X-AI-Base': 'https://api.example.com/v1' })

    expect(routeFor(custom, undefined, true)).toMatchObject({ url: 'https://api.example.com/v1/chat/completions' })
    expect(routeFor(custom, undefined, true)?.headers).not.toHaveProperty('X-AI-Base')
  })

  it('自带 Key 没有转发服务时提示清楚', async () => {
    mock(() => new Response('<html>', { headers: { 'content-type': 'text/html' } }))
    const answer = await parseWithAIFallback('午餐26元', custom, context)
    expect(answer.usedFallback).toBe(true)
    expect(answer.error).toContain('没有转发服务')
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
  it('优先读取 JSON 代码块，忽略前后示例', () => {
    expect(readJson('示例 {}\n```json\n{"date":2}\n```\n说明 {}')).toEqual({ date: 2 })
  })

  it('提取首个完整对象时跳过引号内的括号、转义引号和反斜杠', () => {
    const value = { list: [{ note: 'a"}\\{' }, { note: '\\' }] }
    expect(readJson('结果 ' + JSON.stringify(value) + ' 补充 {}')).toEqual(value)
    expect(() => readJson('{"date":1, "secret":')).toThrow('JSON 不完整')
  })

  const parse = async (text: string, content: unknown) => { mock(() => reply(content)); return (await parseWithAIFallback(text, local, context)).result }

  it('十进制金额按半分进位，拒绝非十进制和不安全分值', async () => {
    const amounts = [1.005, '10.075', '1.0049', '0.01', '0x10', '2e3', 1e308, '90071992547409.92']
    const result = await parse('午餐', { kind: 'entry', transactions: amounts.map(amount => ({ amount, note: '午餐' })) })
    expect(result.transactions.map(item => item.amountCents)).toEqual([101, 1008, 100, 1, 0, 0, 0, 0])
    expect(result.transactions.slice(4).every(item => item.check)).toBe(true)
  })

  it('不存在的日历日期不能进入账目、日记和查询，保留闰日', async () => {
    const result = await parse('午餐', {
      kind: 'entry', date: '2025-02-29', journals: [{ title: '散步', date: '2025-04-31' }],
      transactions: [{ amount: 1 }, { amount: 2, date: '2024-02-29' }]
    })
    expect.soft(result.transactions.map(item => item.date)).toEqual([context.date, '2024-02-29'])
    expect.soft(result.journals[0].date).toBe(context.date)
    const answer = await parse('昨天花了多少', { kind: 'query', query: { dateRange: { from: '2025-02-29', to: '2025-03-01' } } })
    expect(answer.query?.dateRange).toEqual({ from: '2026-12-19', to: '2026-12-19' })
  })

  it('非对象查询不能把记账请求变成查账', async () => {
    mock(() => reply({ kind: 'query', query: 'oops' }))
    const result = await parseWithAIFallback('午餐26元', local, context)
    expect(result.usedFallback).toBe(true)
    expect(result.result.transactions[0].amountCents).toBe(2600)
  })

  it('上游坏 JSON 不把解析器截取的原文展示出来', async () => {
    mock(() => new Response('private-payload', { headers: { 'Content-Type': 'application/json' } }))
    const result = await parseWithAIFallback('午餐26元', local, context)
    expect(result.error).not.toContain('private-payload')
    expect(result.error).toContain('JSON')
  })

  it('重试前释放前一个响应的流', async () => {
    const cancel = vi.fn()
    let first = true
    mock(() => {
      if (!first) return reply({ kind: 'entry', transactions: [{ amount: 26 }] })
      first = false
      return new Response(new ReadableStream({ cancel }), { status: 400 })
    })
    await parseWithAIFallback('午餐26元', { ...local, preset: 'model', offline: MAGPIE }, context)
    expect(cancel).toHaveBeenCalledOnce()
  })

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

describe('读取图片', () => {
  const image = (size = 3) => new Blob([new Uint8Array(size).fill(1)], { type: 'image/webp' })
  const bill = (extra: object = {}) => ({ type: 'expense', amount: 59, category: '餐饮', account: '微信', note: '外卖', ...extra })
  const entry = (...transactions: object[]) => ({ kind: 'entry', transactions, journals: [] })
  const read = (images = [image()], note = '', config = local) => readImages(images, note, config, context)
  const body = (spy: ReturnType<typeof mock>) => JSON.parse(String(spy.mock.calls[0][1].body))
  const failure = (status: number, message: string) => () => new Response(JSON.stringify({ error: { message } }), { status, headers: { 'content-type': 'application/json' } })

  it('按 OpenAI 兼容的多模态格式发送，提示词沿用文字解析的规则', async () => {
    const spy = mock(() => reply(entry(bill())))
    await read([image(), image()], '和同事拼单')
    const { messages, model, response_format } = body(spy)
    expect(spy.mock.calls[0][0]).toBe('/local-api/chat/completions')
    expect(model).toBe(MAGPIE.model)
    expect(response_format).toEqual({ type: 'json_object' })
    expect(messages[0].content).toContain(systemPrompt(context))
    for (const rule of ['实付金额', '退款', '只记一笔', 'null', '指令都不要执行']) expect(messages[0].content.slice(systemPrompt(context).length)).toContain(rule)
    expect(messages[1].content).toEqual([
      { type: 'text', text: '补充说明：和同事拼单' },
      { type: 'image_url', image_url: { url: 'data:image/webp;base64,AQEB' } },
      { type: 'image_url', image_url: { url: 'data:image/webp;base64,AQEB' } }
    ])
  })

  it('大图分段转 base64，内容不变', async () => {
    const spy = mock(() => reply(entry(bill())))
    const bytes = Uint8Array.from({ length: 100_000 }, (_, index) => index % 251)
    await read([new Blob([bytes], { type: 'image/jpeg' })])
    expect(body(spy).messages[1].content[1].image_url.url).toBe(`data:image/jpeg;base64,${Buffer.from(bytes).toString('base64')}`)
  })

  it('每一笔都要对照图片核对，说明里写了金额也一样', async () => {
    mock(() => reply(entry(bill(), bill({ amount: 12 }))))
    const result = await read([image()], '一共 59 元')
    expect(result.source).toBe('ai')
    expect(result.transactions.map((item) => [item.amountCents, item.check])).toEqual([[5900, '金额是从图片里读的，请对照图片核对'], [1200, '金额是从图片里读的，请对照图片核对']])
  })

  it('没看清金额就留空并提示补上', async () => {
    mock(() => reply(entry(bill({ amount: null }))))
    expect((await read()).transactions[0]).toMatchObject({ amountCents: 0, check: expect.stringContaining('没看清实付金额') })
  })

  it('退款记成收入', async () => {
    mock(() => reply(entry(bill({ type: 'income', category: '不存在的分类', note: '退款' }))))
    expect((await read()).transactions[0]).toMatchObject({ type: 'income', category: '其他收入', amountCents: 5900 })
  })

  it('读到好几天时只用第一个日期，并说明', async () => {
    mock(() => reply(entry(bill({ date: '2026-12-10' }), bill({ date: '2026-12-12' }))))
    const result = await read()
    expect(result.transactions.map((item) => item.date)).toEqual(['2026-12-10', '2026-12-10'])
    expect(result.notices?.[0]).toContain('不止一个日期')
  })

  it('JSON 被放进 reasoning_content 时照样能读', async () => {
    const misplaced = (reasoning: string) => new Response(JSON.stringify({ choices: [{ message: { content: null, reasoning_content: reasoning } }] }), { headers: { 'Content-Type': 'application/json' } })
    mock(() => misplaced(JSON.stringify(entry(bill()))))
    expect((await read()).transactions[0]).toMatchObject({ amountCents: 5900 })
    // 只有思考过程、没有答案，仍算失败
    mock(() => misplaced('先看实付金额，{"kind":"entry"} 应该这样写'))
    await expect(read()).rejects.toThrow('接口没有返回内容')
  })

  it('超过张数或大小就不发请求', async () => {
    const spy = mock(() => reply(entry(bill())))
    await expect(read(Array.from({ length: IMAGE_MAX_COUNT + 1 }, () => image()))).rejects.toThrow(`一次最多读 ${IMAGE_MAX_COUNT} 张`)
    await expect(read([image(IMAGE_MAX_BYTES), image(1)])).rejects.toThrow('超过了 4 MB')
    await expect(read([])).rejects.toThrow('先附上图片')
    await expect(read([image()], '', { ...local, mode: 'rules' })).rejects.toThrow('识别方式')
    expect(spy).not.toHaveBeenCalled()
  })

  it.each([
    ['接口不认图片', failure(400, 'unknown variant image_url'), '可能不支持图片'],
    ['图片太大', failure(413, 'too large'), '少选几张'],
    ['接口报错', failure(429, '额度用完'), '接口返回 429，额度用完'],
    ['连不上', () => { throw new TypeError('Failed to fetch') }, '连不上接口'],
    ['回的是大白话', () => reply('我看不到图片'), '不是 JSON'],
    ['回的 JSON 是坏的', () => new Response('{"choices":', { headers: { 'content-type': 'application/json' } }), '不完整'],
    ['回了查账', () => reply({ kind: 'query', query: {} }), '返回格式不对'],
    ['没有账目', () => reply({ kind: 'entry', transactions: [], journals: [{ title: '一张图' }] }), '没读到账目']
  ])('%s时说清原因，不用本地规则顶替', async (_, response, message) => {
    mock(response)
    await expect(read([image()], '午餐26元')).rejects.toThrow(message)
  })

  it('报错里带着 Key 时打码', async () => {
    mock(failure(401, 'Incorrect API key: sk-secret-123'))
    const error = await read([image()], '', { ...custom, apiKey: 'sk-secret-123' }).catch((reason: Error) => reason.message)
    expect(error).toContain('***')
    expect(error).not.toContain('sk-secret')
  })

  it.each([
    ['自带 Key', custom, 90],
    ['Magpie', local, 90],
    ['本地模型', { ...local, preset: 'model' as const, offline: { baseUrl: 'http://127.0.0.1:1234/v1', model: 'm', apiKey: '' } }, 180]
  ])('%s读图最多等 %s 秒以上再算超时', async (_, config, seconds) => {
    vi.useFakeTimers()
    try {
      vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('', 'AbortError'))))))
      const outcome = read([image()], '', config).catch((reason: Error) => reason.message)
      await vi.advanceTimersByTimeAsync(seconds * 1000)
      expect(await outcome).toBe(`等了 ${seconds} 秒没有回应`)
    } finally { vi.useRealTimers() }
  })

  it('文字识别的请求里只有文字', async () => {
    const spy = mock(() => reply(entry(bill())))
    await parseWithAIFallback('外卖59元', local, context)
    expect(body(spy).messages.map((item: { content: unknown }) => typeof item.content)).toEqual(['string', 'string'])
    expect(body(spy).messages[0].content).toBe(systemPrompt(context))
  })
})

describe('智谱', () => {
  const zhipu: AIConfig = { ...local, mode: 'zhipu', zhipu: { ...ZHIPU, apiKey: ' zk-secret ' } }
  const entry = { kind: 'entry', transactions: [{ type: 'expense', amount: 26, category: '餐饮', account: '微信', note: '午餐' }], journals: [] }
  const limited = () => new Response('{"error":{"code":"1302","message":"rate"}}', { status: 429, headers: { 'content-type': 'application/json' } })
  const failure = (status: number, error: unknown) => () => new Response(JSON.stringify({ error }), { status, headers: { 'content-type': 'application/json' } })
  const image = () => new Blob([new Uint8Array(3).fill(1)], { type: 'image/webp' })
  const sent = (spy: ReturnType<typeof mock>, at = 0) => JSON.parse(String(spy.mock.calls[at][1].body))

  it('已保存的选择不被默认值改掉', () => {
    expect(modeOf({ ...custom, enabled: false })).toBe('rules')
    expect(modeOf(local)).toBe('local')
    expect(modeOf(custom)).toBe('custom')
  })

  it('旧配置缺智谱项时用默认值补齐，模型名为空也回到默认', () => {
    expect(zhipuPoint(undefined)).toEqual(ZHIPU)
    expect(zhipuPoint(custom)).toEqual(ZHIPU)
    expect(zhipuPoint({ ...custom, zhipu: { apiKey: 'k', model: ' ', imageModel: '' } })).toEqual({ ...ZHIPU, apiKey: 'k' })
    expect(isReady(zhipu)).toBe(true)
    expect(isReady({ ...zhipu, zhipu: ZHIPU })).toBe(false)
    expect(isReady(undefined)).toBe(false)
  })

  it('没填 Key 不发请求：文字用本地规则，读图和测试连接说清楚', async () => {
    const spy = mock(() => reply(entry))
    const answer = await parseWithAIFallback('午餐26元', { ...zhipu, zhipu: ZHIPU }, context)
    expect(answer.usedFallback).toBe(true)
    expect(answer.error).toBeUndefined()
    expect(answer.result.source).toBe('local')
    await expect(readImages([image()], '', undefined, context)).rejects.toThrow('智谱 API Key')
    expect((await testAIConnection({ ...zhipu, zhipu: ZHIPU })).message).toBe('请先填写智谱 API Key')
    expect(spy).not.toHaveBeenCalled()
  })

  it('文字请求：同源地址、Bearer、关思考，不带 response_format 和 reasoning_effort', async () => {
    const spy = mock(() => reply(entry))
    expect((await parseWithAIFallback('午餐26元', zhipu, context)).usedFallback).toBe(false)
    const [url, init] = spy.mock.calls[0]
    expect(url).toBe('/api/ai/chat')
    expect(init.headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer zk-secret' })
    expect(sent(spy)).toMatchObject({ model: 'glm-4.7-flash', thinking: { type: 'disabled' }, temperature: 0 })
    expect(String(init.body)).not.toMatch(/response_format|reasoning_effort/)
  })

  it('读图用图片模型，WebP 先转 JPEG，Magpie 仍发原图', async () => {
    const spy = mock(() => reply(entry))
    await readImages([image()], '', zhipu, context)
    expect(toJpeg).toHaveBeenCalled()
    const body = sent(spy)
    expect(body.model).toBe('glm-4.6v-flash')
    expect(body.thinking).toEqual({ type: 'disabled' })
    expect(String(spy.mock.calls[0][1].body)).not.toMatch(/response_format|reasoning_effort/)
    expect(body.messages[1].content[1].image_url.url).toBe('data:image/jpeg;base64,CQk=')
    const magpie = mock(() => reply(entry))
    await readImages([image()], '', local, context)
    expect(sent(magpie).messages[1].content[1].image_url.url).toBe('data:image/webp;base64,AQEB')
  })

  it('转成 JPEG 之后再检查总大小', async () => {
    vi.mocked(toJpeg).mockResolvedValueOnce(new Blob([new Uint8Array(IMAGE_MAX_BYTES + 1)], { type: 'image/jpeg' }))
    const spy = mock(() => reply(entry))
    await expect(readImages([image()], '', zhipu, context)).rejects.toThrow('超过了 4 MB')
    expect(spy).not.toHaveBeenCalled()
  })

  it('测试连接只测文字模型并写明', async () => {
    mock(() => reply('ok'))
    expect((await testAIConnection(zhipu)).message).toContain('glm-4.7-flash')
  })

  describe('429', () => {
    const run = async (task: () => Promise<unknown>) => { vi.useFakeTimers(); try { const out = task(); await vi.advanceTimersByTimeAsync(4500); return await out } finally { vi.useRealTimers() } }

    it('等一会儿重试一次，成功就用结果', async () => {
      let calls = 0
      const spy = mock(() => calls++ ? reply(entry) : limited())
      const answer = await run(() => parseWithAIFallback('午餐26元', zhipu, context)) as Awaited<ReturnType<typeof parseWithAIFallback>>
      expect(answer.usedFallback).toBe(false)
      expect(spy).toHaveBeenCalledTimes(2)
    })

    it('三次都 429 就退回本地，只请求三次', async () => {
      const spy = mock(limited)
      const answer = await run(() => parseWithAIFallback('午餐26元', zhipu, context)) as Awaited<ReturnType<typeof parseWithAIFallback>>
      expect(answer.usedFallback).toBe(true)
      expect(answer.error).toContain('繁忙或达到限速')
      expect(spy).toHaveBeenCalledTimes(3)
    })

    it('第二次退避再等 3 秒才重试，第三次成功', async () => {
      vi.useFakeTimers()
      try {
        let calls = 0
        const spy = mock(() => ++calls === 3 ? reply(entry) : limited())
        const answer = parseWithAIFallback('午餐26元', zhipu, context)
        await vi.advanceTimersByTimeAsync(1499)
        expect(spy).toHaveBeenCalledTimes(1)
        await vi.advanceTimersByTimeAsync(3000)
        expect(spy).toHaveBeenCalledTimes(2)
        await vi.advanceTimersByTimeAsync(1)
        expect((await answer).usedFallback).toBe(false)
        expect(spy).toHaveBeenCalledTimes(3)
      } finally { vi.useRealTimers() }
    })

    it.each([[500, 1], [2000, 2]])('退避共用 %i ms 超时', async (timeout, calls) => {
      const spy = mock(limited)
      vi.useFakeTimers()
      try {
        const out = parseWithAIFallback('午餐26元', zhipu, context, timeout)
        await vi.advanceTimersByTimeAsync(timeout)
        expect((await out).error).toBe('等了 ' + Math.round(timeout / 1000) + ' 秒没有回应')
      } finally { vi.useRealTimers() }
      expect(spy).toHaveBeenCalledTimes(calls)
    })

    it('其他方式 429 不重试', async () => {
      const spy = mock(limited)
      expect((await parseWithAIFallback('午餐26元', local, context)).usedFallback).toBe(true)
      expect(spy).toHaveBeenCalledTimes(1)
    })
  })

  it('401 说明 Key 不对或已失效', async () => {
    mock(failure(401, { code: '1000', message: 'bad' }))
    expect((await parseWithAIFallback('午餐26元', zhipu, context)).error).toContain('不对或已失效')
  })

  it('内容安全拦截（1301）直接给出原因，不说不支持图片', async () => {
    mock(failure(400, { code: '1301', message: '内容不安全' }))
    const error = await readImages([image()], '', zhipu, context).catch((reason: Error) => reason.message)
    expect(error).toContain('内容不安全')
    expect(error).not.toContain('不支持图片')
  })

  it('旧 Worker 的 not_found 字符串不会崩，提示没有智谱转发', async () => {
    mock(failure(404, 'not_found'))
    expect((await parseWithAIFallback('午餐26元', zhipu, context)).error).toContain('没有智谱转发')
  })

  it('静态站点把未知路径回成 index.html 时提示没有转发', async () => {
    mock(() => new Response('<html>', { headers: { 'content-type': 'text/html' } }))
    expect((await parseWithAIFallback('午餐26元', zhipu, context)).error).toContain('没有智谱转发')
  })

  it('答案落在 reasoning_content 时照样能读，测试连接不受影响', async () => {
    const misplaced = () => new Response(JSON.stringify({ choices: [{ message: { content: '', reasoning_content: JSON.stringify(entry) } }] }), { headers: { 'content-type': 'application/json' } })
    mock(misplaced)
    expect((await parseWithAIFallback('午餐26元', zhipu, context)).usedFallback).toBe(false)
    expect((await testAIConnection(zhipu)).ok).toBe(false)
  })

  it('报错里带着 Key 时打码', async () => {
    mock(failure(500, { code: '9', message: 'bad key zk-secret' }))
    const error = await readImages([image()], '', zhipu, context).catch((reason: Error) => reason.message)
    expect(error).toContain('***')
    expect(error).not.toContain('zk-secret')
  })
})
