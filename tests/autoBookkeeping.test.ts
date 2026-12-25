import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LedgerRepository, UndoStack } from '../src/db/repository'
import { FolioDB } from '../src/db/schema'
import {
  AUTO_BOOK_PENDING_KEY, AUTO_BOOK_PREFS_KEY, DEFAULT_AUTO_BOOK_PREFS, DEFAULT_PACKAGES,
  createAutoBookkeepingProcessor, normalizeAutoBookPrefs, parsePaymentNotification,
  type AutoBookPrefs, type PaymentNotification
} from '../src/domain/autoBookkeeping'
import type { AIConfig } from '../src/domain/nlp/aiAdapter'
import type { Account, Category, Transaction } from '../src/domain/types'
import { AutoBookkeeping } from '../src/lib/autoBookkeepingNative'

const wechat = 'com.tencent.mm'
const alipay = 'com.eg.android.AlipayGphone'
const unionpay = 'com.unionpay'
const postedAt = new Date(2026, 11, 22, 23, 59, 30).getTime()
const notification = (packageName: string, title: string, text: string, offset = 0): PaymentNotification =>
  ({ key: `sample-${offset}`, packageName, title, text, postedAt: postedAt + offset })
const pay = notification(wechat, '微信支付', '支付成功 ¥20.00\n商户：合成咖啡店')
const unknown = notification(alipay, '支付宝', '付款成功 18.50元，商家：合成小店')
const category = (id: string, name: string, flow: Category['flow'] = 'expense'): Category => ({
  id, name, flow, deletedAt: null, updatedAt: 1, icon: '', colorToken: '', monthlyBudgetCents: null, sortOrder: 0
})
const categories: Category[] = [
  category('cat-food', '餐饮'), category('cat-traffic', '交通出行'), category('cat-other', '其他'),
  category('cat-other-income', '其他收入', 'income'), category('cat-refund', '退款', 'income'),
  category('cat-red-packet', '红包', 'income'), category('test-custom', '合成器材')
]

describe('local notification parser', () => {
  const examples = [
    [wechat, '微信支付', '支付成功 ￥２０．３１\n商户：合成咖啡店', 'expense', 2031, '微信', '餐饮'],
    [wechat, '微信支付', '支付成功 ¥20.00, 收款方：合成咖啡店。如需退款请联系商家', 'expense', 2000, '微信', '餐饮'],
    [wechat, '微信支付 · 支付成功', '支付金额：0.01元\n付款方式：零钱', 'expense', 1, '零钱', '其他'],
    [wechat, '微信支付', '消费金额：¥1,234.56\n付款方式：零钱通', 'expense', 123456, '零钱通', '其他'],
    [wechat, '微信收款助手', '收款成功 15元', 'income', 1500, '微信', '其他收入'],
    [wechat, '微信支付', '退款金额：23.45元\n商户：合成车站', 'income', 2345, '微信', '退款'],
    [wechat, '微信红包', '收到合成用户的红包 8.88元', 'income', 888, '微信', '红包'],
    [wechat, '微信转账', '收到一笔转账 10元', 'income', 1000, '微信', '其他收入'],
    [alipay, '支付宝：付款成功', '实付 ¥12.3\n商家：合成外卖', 'expense', 1230, '支付宝', '餐饮'],
    [alipay, '花呗', '支付成功 200元，付款方式：花呗', 'expense', 20000, '花呗', '其他'],
    [alipay, '余额宝', '付款成功 15.99元，付款方式：余额宝', 'expense', 1599, '余额宝', '其他'],
    [alipay, '支付宝收款助手', '收钱到账：¥13.12', 'income', 1312, '支付宝', '其他收入'],
    [alipay, '支付宝', '原支付金额：99元，退款金额：9元', 'income', 900, '支付宝', '退款'],
    [alipay, '支付宝自动扣款', '自动扣款成功 ¥18.01', 'expense', 1801, '支付宝', '其他'],
    [unionpay, '云闪付交易提醒', '实付人民币310元，商户：合成地铁站', 'expense', 31000, '云闪付', '交通出行'],
    [unionpay, '云闪付退款', '退款到账 20元', 'income', 2000, '云闪付', '退款'],
    ['cmb.pb', '招商银行', '您的账户尾号1234消费人民币35.99元，可用余额9000元', 'expense', 3599, '招商银行', '其他'],
    ['com.icbc', '工商银行', '您的账户转入¥120.53，余额888元', 'income', 12053, '工商银行', '其他收入'],
    ['com.chinamworld.main', '建设银行动账通知', '账户支出金额10.8元，当前余额6,999.00元', 'expense', 1080, '建设银行', '其他'],
    ['com.android.bankabc', '农业银行', '入账人民币18元，余额人民币20元', 'income', 1800, '农业银行', '其他收入'],
    ['com.chinamworld.bocmbci', '中国银行', '借记 ¥26.88，余额 ¥120', 'expense', 2688, '中国银行', '其他'],
    ['com.bankcomm.Bankcomm', '交通银行', '贷记 ¥2.33', 'income', 233, '交通银行', '其他收入'],
    ['com.pingan.paces.ccms', '平安银行', '刷卡消费 CNY 30.50，商户：合成器材铺', 'expense', 3050, '平安银行', '合成器材'],
    ['com.ecitic.bank.mobile', '中信银行', '消费金额：人民币1000.00元', 'expense', 100000, '中信银行', '其他']
  ] as const

  it.each(examples)('%s %s resolves sample %s', (packageName, title, text, type, amountCents, accountName, categoryName) => {
    expect(parsePaymentNotification(notification(packageName, title, text), categories)).toMatchObject({
      type, amountCents, accountName, categoryName, date: '2026-12-22', time: '23:59'
    })
  })

  it.each([
    [wechat, '合成好友', '今天买了20元奶茶'],
    [wechat, '合成群聊', '支付成功 ¥20.00'],
    [wechat, '微信支付', '你收到一条新消息'],
    [wechat, '微信支付', '发现商品20元，付款方式：零钱'],
    [wechat, '微信支付', '收到合成好友说今天买了20元奶茶'],
    [wechat, '微信支付', '支付失败 20元，请重试'],
    [wechat, '微信支付', '可用余额20元'],
    [wechat, '微信支付', '消费提醒，可用余额20元'],
    [wechat, '微信支付', '你有一笔待领取的红包20元'],
    [wechat, '微信支付', '支付成功 12.345元'],
    [wechat, '微信支付', '支付成功 0.00元'],
    [alipay, '支付宝', '余额不足，扣款20元失败'],
    [alipay, '支付宝', '退款处理中 50元'],
    [alipay, '支付宝', '领取优惠券，消费满20减5元'],
    [alipay, '支付宝', '支付验证码123456，金额20元'],
    [alipay, '支付宝', '物流消息，商品20元已签收'],
    [unionpay, '云闪付', '请支付20元'],
    [unionpay, '云闪付', '已授权港币 20元消费'],
    ['com.example.synthetic', '微信支付', '支付成功 20元'],
    ['toString', '微信支付', '支付成功 20元']
  ])('rejects %s %s %s', (packageName, title, text) => {
    expect(parsePaymentNotification(notification(packageName, title, text), categories)).toBeNull()
  })

  it('normalizes merchant fingerprints without retaining identifiers in the summary', () => {
    const first = parsePaymentNotification(pay, categories)!
    const second = parsePaymentNotification({ ...pay, key: 'other', postedAt: postedAt + 10_000,
      text: '支付金额 20元\n商户：合成 咖啡店 10000000' }, categories)!
    expect(second.fingerprint).toBe(first.fingerprint)
    expect(second.rawSummary).not.toContain('10000000')
    expect(first).toMatchObject({ platform: 'wechat', confidence: 'high' })
  })

  it('uses actual categories and configured ignored keywords', () => {
    expect(parsePaymentNotification(pay, categories, ['合成咖啡'])).toBeNull()
    expect(parsePaymentNotification(pay, [category('unrelated', '其他收入', 'income')])?.categoryName).toBe('')
    expect(parsePaymentNotification(pay, [category('only-other', '其他')])?.categoryName).toBe('其他')
  })

  it.each([
    ['支付成功 ¥20.00\n商户：合成咖啡店\n支持7天无理由退回', 2000],
    ['支付成功 ¥35.00，商家已收款', 3500],
    ['向合成小店付款 ¥35.00，对方已收款', 3500],
    ['转出100.00元，对方已入账', 10000],
    ['付款成功 35元，收款方入账金额35元', 3500]
  ])('keeps the local payer direction for %s', (body, amountCents) => {
    expect(parsePaymentNotification(notification(wechat, '微信支付', body), categories)).toMatchObject({ type: 'expense', amountCents })
  })

  it('uses the completed refund amount even when the original payment is listed', () => {
    const item = notification(alipay, '支付宝', '原交易：付款成功 35元，退款到账 ¥9.00')
    expect(parsePaymentNotification(item, categories)).toMatchObject({ type: 'income', amountCents: 900 })
  })

  it.each(['收款成功 -20.00元', '支付成功 -20.00元', '支付成功 ¥−20.00', '支付成功 -¥20.00', '转出100.00元，消费金额-20.00元',
    '消费成功，余额为：200.00元', '消费成功，余额是：¥200.00', '借记 ¥-26.88，余额 ¥120'])('rejects non-bookable amounts in %s', body => {
    expect(parsePaymentNotification(notification(wechat, '微信支付', body), categories)).toBeNull()
  })

  it('matches ignored keywords after NFKC folding', () => {
    const item = notification(wechat, '微信支付', '支付成功 ¥20.00\n商户：株式会社测试店')
    expect(parsePaymentNotification(item, categories, ['㍿测试'])).toBeNull()
  })
})

describe('automatic booking processor', () => {
  const databases: FolioDB[] = []
  const accounts: Account[] = (['wechat', 'alipay', 'bank'] as const).map((kind, index) => ({
    id: kind, kind, name: ['微信', '支付宝', '银行卡'][index], initialBalanceCents: 0,
    deletedAt: null, updatedAt: 1, includeInNetWorth: true, sortOrder: index
  }))
  const aiConfig: AIConfig = { enabled: true, baseUrl: 'https://example.invalid', model: 'synthetic', apiKey: 'synthetic' }

  async function setup(prefs: Partial<AutoBookPrefs> = { enabled: true }) {
    const database = new FolioDB(`auto-book-test-${crypto.randomUUID()}`)
    databases.push(database)
    const undo = new UndoStack()
    const repository = new LedgerRepository(database, undo)
    await repository.ready()
    await database.accounts.bulkPut(accounts)
    await database.categories.bulkPut(categories)
    await repository.setMeta(AUTO_BOOK_PREFS_KEY, normalizeAutoBookPrefs(prefs), { recordUndo: false })
    return { database, repository, undo, processor: createAutoBookkeepingProcessor(database, repository) }
  }

  afterEach(async () => {
    vi.unstubAllGlobals()
    await Promise.all(databases.splice(0).map(database => database.delete()))
  })

  it('defaults to disabled on all platforms and only allows supported packages', async () => {
    const { database, processor } = await setup({ packages: ['com.example.synthetic', wechat, wechat] })
    expect(DEFAULT_AUTO_BOOK_PREFS).toMatchObject({ enabled: false, mode: 'auto', useAiEnrich: true, updatedAt: 0, ignoreKeywords: [] })
    expect(DEFAULT_PACKAGES).toHaveLength(11)
    expect(normalizeAutoBookPrefs({ packages: ['com.example.synthetic', wechat, wechat] }).packages).toEqual([wechat])
    expect(await processor.processNotifications([pay])).toMatchObject({ posted: 0, skipped: 1, pending: 0 })
    expect(await database.transactions.count()).toBe(0)
    expect(await AutoBookkeeping.getStatus()).toEqual({ supported: false, granted: false, enabled: false, pendingCount: 0 })
    expect(await AutoBookkeeping.drainPending()).toEqual({ items: [] })
  })

  it('posts a synced transaction, notifies listeners, and reuses batch undo', async () => {
    const { database, repository, processor } = await setup()
    const changed = vi.fn()
    repository.onChange(changed)
    const result = await processor.processNotifications([pay, pay])
    expect(result).toMatchObject({ posted: 1, skipped: 1, pending: 0 })
    expect(result.postedIds).toHaveLength(1)
    expect(changed).toHaveBeenCalledOnce()
    const id = result.postedIds[0]
    expect(await database.transactions.get(id)).toMatchObject({ source: 'auto_notify', amountCents: 2000, accountId: 'wechat', categoryId: 'cat-food' })
    await repository.revertImportBatch(result.batchId!)
    expect((await database.transactions.get(id))?.deletedAt).toEqual(expect.any(Number))
    const retry = await processor.processNotifications([pay])
    expect(retry.postedIds).toEqual([id])
    expect((await database.transactions.get(id))?.deletedAt).toBeNull()
  })

  it('checks existing fingerprints, amount/time/platform across midnight, and concurrent drains', async () => {
    const { database, processor } = await setup()
    const base = await processor.processNotifications([pay])
    const posted = (await database.transactions.get(base.postedIds[0]))!
    const duplicate = { ...pay, postedAt: postedAt + 120_000, text: '支付成功 ¥20.00\n商户：另一合成店' }
    expect((await processor.processNotifications([duplicate])).skipped).toBe(1)
    const existing: Transaction = { ...posted, id: 'csv-sample', date: '2026-12-23', time: '00:04', fingerprint: 'csv', source: 'csv_alipay', amountCents: 1850, accountId: 'alipay' }
    await database.transactions.put(existing)
    expect((await processor.processNotifications([{ ...unknown, postedAt: postedAt + 240_000 }])).skipped).toBe(1)
    const differentDay = { ...pay, postedAt: postedAt + 86_400_000 }
    const results = await Promise.all([processor.processNotifications([differentDay]), processor.processNotifications([differentDay])])
    expect(results.map(result => result.posted).sort()).toEqual([0, 1])
  })

  it('stores review entries, deduplicates them, and approves or dismisses once', async () => {
    const { database, processor } = await setup({ enabled: true, mode: 'review' })
    expect(await processor.processNotifications([pay, unknown, pay])).toMatchObject({ posted: 0, skipped: 1, pending: 2 })
    expect(await database.transactions.count()).toBe(0)
    const [first, second] = await processor.getPending()
    expect((await database.meta.get(AUTO_BOOK_PENDING_KEY))?.value).toHaveLength(2)
    const outcomes = await Promise.all([processor.approvePending(first.id), processor.approvePending(first.id)])
    expect(outcomes.filter(Boolean)).toHaveLength(1)
    expect(await processor.dismissPending(second.id)).toBe(true)
    expect(await processor.dismissPending(second.id)).toBe(false)
    expect(await processor.getPending()).toEqual([])
    expect(await database.transactions.count()).toBe(1)
  })

  it('keeps a payment in review if the target ledger has no matching account', async () => {
    const { database, processor } = await setup()
    await database.accounts.delete('wechat')
    expect(await processor.processNotifications([pay])).toMatchObject({ posted: 0, pending: 1 })
    const [{ id }] = await processor.getPending()
    expect(await processor.approvePending(id)).toBeNull()
    expect(await processor.getPending()).toHaveLength(1)
    await database.accounts.put(accounts[0])
    expect(await processor.approvePending(id)).toMatchObject({ accountId: 'wechat' })
  })

  it('rejects approvePending, dismissPending, and revertImportBatch with a stale expectedEpoch', async () => {
    const { database, repository, processor } = await setup({ enabled: true, mode: 'review', useAiEnrich: false })
    expect(await processor.processNotifications([pay])).toMatchObject({ pending: 1 })
    const [{ id }] = await processor.getPending()
    await expect(processor.approvePending(id, 'stale-epoch')).rejects.toMatchObject({ code: 'stale_epoch' })
    await expect(processor.dismissPending(id, 'stale-epoch')).rejects.toMatchObject({ code: 'stale_epoch' })
    expect(await processor.getPending()).toHaveLength(1)
    expect(await database.transactions.count()).toBe(0)

    const currentEpoch = await repository.localEpoch()
    await repository.setMeta(AUTO_BOOK_PREFS_KEY, normalizeAutoBookPrefs({ enabled: true, mode: 'auto', useAiEnrich: false }), { recordUndo: false })
    const posted = await processor.processNotifications([unknown], currentEpoch)
    expect(posted.batchId).toBeTruthy()
    expect(await repository.revertImportBatch(posted.batchId!, { expectedEpoch: 'stale-epoch' })).toBe(false)
    expect((await database.transactions.get(posted.postedIds[0]))?.deletedAt).toBeNull()
    expect(await repository.revertImportBatch(posted.batchId!, { expectedEpoch: currentEpoch })).toBe(true)
    expect((await database.transactions.get(posted.postedIds[0]))?.deletedAt).toEqual(expect.any(Number))
  })

  it('stamps importBatchId on auto-posted transactions so reverting and re-importing isolates batches', async () => {
    const { database, repository, processor } = await setup({ enabled: true, mode: 'auto', useAiEnrich: false })
    const first = await processor.processNotifications([pay])
    const txId = first.postedIds[0]
    expect((await database.transactions.get(txId))?.importBatchId).toBe(first.batchId)
    expect(await repository.revertImportBatch(first.batchId!)).toBe(true)

    const second = await processor.processNotifications([pay])
    expect(second.batchId).not.toBe(first.batchId)
    expect((await database.transactions.get(txId))?.importBatchId).toBe(second.batchId)

    // Reverting the old batch must NOT delete the transaction revived by the new batch
    await repository.revertImportBatch(first.batchId!)
    expect((await database.transactions.get(txId))?.deletedAt).toBeNull()
  })

  it('does not write a drained batch to a different ledger epoch', async () => {
    const { database, processor } = await setup()
    await expect(processor.processNotifications([pay], 'stale-epoch')).rejects.toThrow()
    expect(await database.transactions.count()).toBe(0)
  })

  it('commits locally while one background AI request is pending', async () => {
    const { database, repository, processor, undo } = await setup()
    await repository.setMeta('aiConfig', aiConfig)
    let reply!: (response: Response) => void
    const fetcher = vi.fn(() => new Promise<Response>(resolve => { reply = resolve }))
    vi.stubGlobal('fetch', fetcher)
    const result = await processor.processNotifications([unknown, pay, unknown])
    const lastUserUndo = undo.peek()
    const [id] = result.postedIds
    expect(result).toMatchObject({ posted: 2, skipped: 1 })
    expect(await database.transactions.get(id)).toMatchObject({ categoryId: 'cat-other' })
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce())
    expect(fetcher).toHaveBeenCalledWith('/api/ai/chat', expect.objectContaining({
      headers: expect.objectContaining({ 'X-AI-Base': 'https://example.invalid/v1' }),
      body: expect.not.stringContaining('18.50')
    }))
    reply(Response.json({ choices: [{ message: { content: '餐饮' } }] }))
    await result.enrichment
    expect(await database.transactions.get(id)).toMatchObject({ categoryId: 'cat-food' })
    expect(undo.peek()).toBe(lastUserUndo)
    await repository.revertImportBatch(result.batchId!)
    expect((await database.transactions.get(id))?.deletedAt).toEqual(expect.any(Number))
  })

  it.each([
    '付款成功 18.50元\n商户：合成小店 2026/12/22 23:59 18.50元',
    '您尾号1234卡在12月22日23:59向合成小店付款18.50元',
    '付款成功 18.50元\n商户：合成小店 2026-12-22T23:59:59+08:00 CNY 18.50',
    '付款成功 18.50元\n商户：合成小店 二〇二六年十二月二十二日二十三点五十九分 十八元五角'
  ])('keeps payment metadata out of the actual AI request for %s', async body => {
    const { repository, processor } = await setup()
    await repository.setMeta('aiConfig', aiConfig, { recordUndo: false })
    const fetcher = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ choices: [{ message: { content: '餐饮' } }] }))
    vi.stubGlobal('fetch', fetcher)
    const result = await processor.processNotifications([{ ...unknown, text: body }])
    await result.enrichment
    expect(fetcher).toHaveBeenCalledOnce()
    const [ , init] = fetcher.mock.calls[0]
    const request = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: string }> }
    expect(JSON.parse(request.messages[1].content)).toMatchObject({ merchant: '合成小店' })
    expect(String(init.body)).not.toMatch(/18\.50|2026|12月|23:59|1234|二〇二六|十二月|五十九分|十八元/)
  })

  it('keeps the default category when a user edits the transaction while AI is in flight', async () => {
    const { database, repository, processor } = await setup()
    await repository.setMeta('aiConfig', aiConfig, { recordUndo: false })
    let reply!: (response: Response) => void
    const fetcher = vi.fn(() => new Promise<Response>(resolve => { reply = resolve }))
    vi.stubGlobal('fetch', fetcher)
    const result = await processor.processNotifications([unknown])
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce())
    const transaction = (await database.transactions.get(result.postedIds[0]))!
    await repository.putTransaction({ ...transaction, amountCents: 2550, tags: ['待报销'] })
    reply(Response.json({ choices: [{ message: { content: '餐饮' } }] }))
    await result.enrichment
    expect(await database.transactions.get(transaction.id)).toMatchObject({ amountCents: 2550, tags: ['待报销'], categoryId: 'cat-other' })
  })

  it('reports an interrupted background write without rejecting enrichment after the database closes', async () => {
    const { database, repository, processor } = await setup()
    await repository.setMeta('aiConfig', aiConfig, { recordUndo: false })
    let reply!: (response: Response) => void
    const fetcher = vi.fn(() => new Promise<Response>(resolve => { reply = resolve }))
    vi.stubGlobal('fetch', fetcher)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const result = await processor.processNotifications([unknown])
      await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce())
      database.close()
      reply(Response.json({ choices: [{ message: { content: '餐饮' } }] }))
      await expect(result.enrichment).resolves.toBeUndefined()
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('DatabaseClosedError'))
    } finally {
      warn.mockRestore()
    }
  })

  it('matches the persisted timestamp when batch insertion revives a deleted transaction', async () => {
    const { database, repository, processor } = await setup()
    const first = await processor.processNotifications([unknown])
    const id = first.postedIds[0]
    const previous = (await database.transactions.get(id))!
    const tombstoneTime = Date.now() + 10_000
    await database.transactions.put({ ...previous, updatedAt: tombstoneTime, deletedAt: tombstoneTime })
    await repository.setMeta('aiConfig', aiConfig, { recordUndo: false })
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ choices: [{ message: { content: '餐饮' } }] })))
    const retry = await processor.processNotifications([unknown])
    await retry.enrichment
    expect(retry.postedIds).toEqual([id])
    expect(await database.transactions.get(id)).toMatchObject({ deletedAt: null, categoryId: 'cat-food' })
  })

  it('keeps the newest 200 notifications even when older notifications arrive last', async () => {
    const { processor } = await setup({ enabled: true, mode: 'review', useAiEnrich: false })
    const payments = Array.from({ length: 210 }, (_, index) =>
      notification(wechat, '微信支付', `支付成功 ${index + 1}元`, index * 180_000))
    await processor.processNotifications(payments.slice(100))
    expect(await processor.processNotifications(payments.slice(0, 100))).toMatchObject({ pending: 90, skipped: 10, posted: 0 })
    const queue = await processor.getPending()
    expect(queue).toHaveLength(200)
    expect(queue.map(entry => entry.amountCents)).toEqual(payments.slice(10).map((_, index) => (index + 11) * 100))
  })

  it.each([429, 503, 'network', 'timeout', 'unknown category'])('keeps the local booking on AI fallback %s', async outcome => {
    const { database, repository, processor } = await setup()
    await repository.setMeta('aiConfig', aiConfig)
    const fetcher = vi.fn(async () => {
      if (outcome === 'network') throw new TypeError('synthetic network error')
      if (outcome === 'timeout') throw new DOMException('synthetic timeout', 'TimeoutError')
      if (typeof outcome === 'number') return new Response(null, { status: outcome })
      return Response.json({ choices: [{ message: { content: '不存在的分类' } }] })
    })
    vi.stubGlobal('fetch', fetcher)
    const result = await processor.processNotifications([unknown])
    await result.enrichment
    expect(fetcher).toHaveBeenCalledOnce()
    expect(await database.transactions.get(result.postedIds[0])).toMatchObject({ categoryId: 'cat-other' })
  })

  it.each([
    [{ enabled: true, useAiEnrich: false }, aiConfig, true],
    [{ enabled: true }, undefined, true],
    [{ enabled: true }, aiConfig, false]
  ] as const)('skips AI when disabled, unconfigured, or offline', async (prefs, config, online) => {
    const { repository, processor } = await setup(prefs)
    if (config) await repository.setMeta('aiConfig', config)
    vi.stubGlobal('navigator', { onLine: online })
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    const result = await processor.processNotifications([unknown])
    await result.enrichment
    expect(result.posted).toBe(1)
    expect(fetcher).not.toHaveBeenCalled()
  })
})
