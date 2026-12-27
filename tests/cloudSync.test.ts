import 'fake-indexeddb/auto'
import { createSqliteD1 } from './sqliteD1'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LedgerRepository, UndoStack } from '../src/db/repository'
import { FolioDB } from '../src/db/schema'
import { decryptLedgerSnapshot, deriveSyncCredentials, encryptLedgerSnapshot, generateSyncCode, MAX_CLOUD_PAYLOAD_BYTES } from '../src/domain/sync/cloudCrypto'
import { CLOCK_SKEW_WARN_MS, CloudSyncClient, DEFAULT_DEBOUNCE_MS, parseRevisionEtag } from '../src/domain/sync/cloudSync'
import type { LedgerSnapshot, MediaAsset, SavingsGoal, Transaction } from '../src/domain/types'
import { buildIndex } from '../src/lib/ledger'
import { handleRequest, type Env } from '../worker/index'

const SETUP_CODE = 'cloud-sync-setup-code-2026'

function createServer() {
  const { raw, db } = createSqliteD1()
  const env: Env = { DB: db, SETUP_CODE }
  const fetchFn: typeof globalThis.fetch = async (input, init) => {
    const req = input instanceof Request ? input : new Request(String(input), init)
    return handleRequest(req, env)
  }
  return { raw, env, fetch: fetchFn }
}

const makeTx = (id: string, note: string, updatedAt: number, deletedAt: number | null = null, assetIds?: string[]): Transaction => ({
  id,
  date: '2026-12-20',
  time: '12:00',
  type: 'expense',
  amountCents: 1800,
  categoryId: 'cat-food',
  accountId: 'account-wechat',
  note,
  tags: [],
  worthy: false,
  assetIds,
  source: 'manual',
  updatedAt,
  deletedAt
})

const makeGoal = (id: string, patch: Partial<SavingsGoal> = {}): SavingsGoal => ({
  id,
  name: '降噪耳机',
  targetCents: 100_000,
  currentCents: 2_000,
  deadline: '2027-01-31',
  deposits: [{ id: 'dep-1', date: '2026-12-20', amountCents: 2_000, updatedAt: 100, deletedAt: null }],
  updatedAt: 100,
  deletedAt: null,
  ...patch
})

const makeAsset = (id: string, sha256: string, updatedAt = 100): MediaAsset => {
  const blob = new Blob([`image-${id}`], { type: 'image/webp' })
  return { id, sha256, mimeType: 'image/webp', blob, thumbBlob: blob, width: 10, height: 10, sizeBytes: blob.size, createdAt: updatedAt, updatedAt, deletedAt: null }
}

const liveTxIds = (snap: LedgerSnapshot) => snap.transactions.filter((i) => !i.deletedAt).map((i) => i.id).sort()
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('CloudSyncClient', () => {
  let dbCounter = 0
  const cleanup: Array<() => Promise<void>> = []

  function createDevice(fetchFn: typeof globalThis.fetch, options: {
    now?: () => number
    isOnline?: () => boolean
    debounceMs?: number
    timeoutMs?: number
  } = {}) {
    dbCounter += 1
    const database = new FolioDB(`folio-sync-${Date.now()}-${dbCounter}`)
    const stack = new UndoStack()
    const repo = new LedgerRepository(database, stack)
    const sync = new CloudSyncClient({
      repository: repo,
      fetch: fetchFn,
      endpoint: 'https://rishi-ledger.example/api/ledger',
      now: options.now,
      isOnline: options.isOnline,
      debounceMs: options.debounceMs ?? 20,
      timeoutMs: options.timeoutMs
    })
    cleanup.push(async () => {
      sync.dispose()
      database.close()
      await database.delete()
    })
    return { database, stack, repo, sync }
  }

  beforeEach(() => {
    vi.restoreAllMocks()
  })

  afterEach(async () => {
    while (cleanup.length) await cleanup.pop()!()
  })

  it('两台设备同时新增账目并向同一攒钱目标各自存入，同步后全部保留', async () => {
    const server = createServer()
    const a = createDevice(server.fetch)
    const b = createDevice(server.fetch)
    const base = Date.now()

    await a.repo.putTransaction(makeTx('tx-a1', '设备A初始', base))
    await a.repo.putSavingsGoal(makeGoal('g-1', { updatedAt: base }))
    const enabled = await a.sync.enableNew(SETUP_CODE)
    expect(enabled.enabled).toBe(true)
    expect(enabled.phase).toBe('idle')
    expect(enabled.revision).toBe(1)

    const connected = await b.sync.connectExisting(enabled.syncCode!)
    expect(connected.enabled).toBe(true)
    expect(connected.phase).toBe('idle')
    expect(liveTxIds(await b.repo.snapshot())).toEqual(['tx-a1'])

    // 两端各自离线写入
    const t2 = base + 100
    await a.repo.putTransaction(makeTx('tx-a2', '设备A新增', t2))
    const gA = (await a.repo.snapshot()).savingsGoals.find((i) => i.id === 'g-1')!
    await a.repo.putSavingsGoal({
      ...gA,
      currentCents: gA.currentCents + 3_000,
      deposits: [...gA.deposits, { id: 'dep-a', date: '2026-12-20', amountCents: 3_000, updatedAt: t2, deletedAt: null }],
      updatedAt: t2
    })

    const t3 = base + 120
    await b.repo.putTransaction(makeTx('tx-b1', '设备B新增', t3))
    const gB = (await b.repo.snapshot()).savingsGoals.find((i) => i.id === 'g-1')!
    await b.repo.putSavingsGoal({
      ...gB,
      currentCents: gB.currentCents + 4_000,
      deposits: [...gB.deposits, { id: 'dep-b', date: '2026-12-20', amountCents: 4_000, updatedAt: t3, deletedAt: null }],
      updatedAt: t3
    })

    await a.sync.syncNow()
    await b.sync.syncNow()
    await a.sync.syncNow()

    const snapA = await a.repo.snapshot()
    const snapB = await b.repo.snapshot()
    expect(liveTxIds(snapA)).toEqual(['tx-a1', 'tx-a2', 'tx-b1'])
    expect(liveTxIds(snapB)).toEqual(['tx-a1', 'tx-a2', 'tx-b1'])

    const goalA = snapA.savingsGoals.find((i) => i.id === 'g-1')!
    const goalB = snapB.savingsGoals.find((i) => i.id === 'g-1')!
    expect(goalA.currentCents).toBe(9_000)
    expect(goalB.currentCents).toBe(9_000)
    expect(goalA.deposits.map((d) => d.id).sort()).toEqual(['dep-1', 'dep-a', 'dep-b'])
    expect(goalB.deposits.map((d) => d.id).sort()).toEqual(['dep-1', 'dep-a', 'dep-b'])
  })

  it('一台编辑一台删除，取 updatedAt 较新的结果', async () => {
    const server = createServer()
    const a = createDevice(server.fetch)
    const b = createDevice(server.fetch)
    const base = Date.now()

    await a.repo.putTransaction(makeTx('tx-1', '初始', base))
    const enabled = await a.sync.enableNew(SETUP_CODE)
    await b.sync.connectExisting(enabled.syncCode!)

    await a.repo.putTransaction(makeTx('tx-1', '较新编辑', base + 200))
    await b.repo.putTransaction(makeTx('tx-1', '较旧删除', base + 100, base + 100))
    await a.sync.syncNow()
    await b.sync.syncNow()
    await a.sync.syncNow()
    expect((await b.repo.snapshot()).transactions.find((i) => i.id === 'tx-1')).toMatchObject({ note: '较新编辑', deletedAt: null })

    await b.repo.putTransaction(makeTx('tx-1', '较新删除', base + 500, base + 500))
    await b.sync.syncNow()
    await a.sync.syncNow()
    expect((await a.repo.snapshot()).transactions.find((i) => i.id === 'tx-1')?.deletedAt).toBe(base + 500)
  })

  it('撤销与清空在云同步下不复活，只清这台会断开同步且不影响云端', async () => {
    const server = createServer()
    const a = createDevice(server.fetch)
    const b = createDevice(server.fetch)
    const base = Date.now()

    await a.repo.putTransaction(makeTx('tx-undo', '待撤销', base))
    const enabled = await a.sync.enableNew(SETUP_CODE)
    await b.sync.connectExisting(enabled.syncCode!)

    // A 撤销后同步 -> B 同步，两端都不复活
    await a.stack.pop()
    await a.sync.syncNow()
    await b.sync.syncNow()
    expect((await a.repo.snapshot()).transactions.find((i) => i.id === 'tx-undo')?.deletedAt).toBeTruthy()
    expect((await b.repo.snapshot()).transactions.find((i) => i.id === 'tx-undo')?.deletedAt).toBeTruthy()

    // B 新增一条，A 执行「只清这台并断开」
    await a.repo.putTransaction(makeTx('tx-keep-cloud', '云端保留', base + 100))
    await a.sync.syncNow()
    await b.sync.syncNow()
    await a.sync.clearLocalAndDisconnect()
    expect(a.sync.getState().enabled).toBe(false)
    expect(liveTxIds(await a.repo.snapshot())).toEqual([])
    expect(liveTxIds(await b.repo.snapshot())).toEqual(['tx-keep-cloud'])

    // B 执行「云端也清」并同步 -> 另一台连入也看不到旧记录
    const c = createDevice(server.fetch)
    await b.sync.clearLocalAndCloud()
    await c.sync.connectExisting(enabled.syncCode!)
    expect(liveTxIds(await b.repo.snapshot())).toEqual([])
    expect(liveTxIds(await c.repo.snapshot())).toEqual([])
  })

  it('遇到 412 冲突会自动重试并保留双方数据，连续 3 次 412 后停下报错', async () => {
    const server = createServer()
    const a = createDevice(server.fetch)
    const b = createDevice(server.fetch)
    const base = Date.now()

    await a.repo.putTransaction(makeTx('tx-init', '初始', base))
    const enabled = await a.sync.enableNew(SETUP_CODE)
    await b.sync.connectExisting(enabled.syncCode!)

    // 拦截 A 的前 2 次 PUT，抢先让 B 写入以制造真实的 412
    let injected = 0
    const racingFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(String(input), init)
      if (req.method === 'PUT' && injected < 2) {
        injected += 1
        await b.repo.putTransaction(makeTx(`tx-b-race-${injected}`, `抢先写入 ${injected}`, base + 50 * injected))
        await b.sync.syncNow()
      }
      return server.fetch(req)
    }
    const aRace = createDevice(racingFetch)
    await aRace.sync.connectExisting(enabled.syncCode!)
    await aRace.repo.putTransaction(makeTx('tx-a-race', 'A 的改动', base + 200))
    const res = await aRace.sync.syncNow()
    expect(injected).toBe(2)
    expect(res.phase).toBe('idle')
    expect(liveTxIds(await aRace.repo.snapshot())).toEqual(['tx-a-race', 'tx-b-race-1', 'tx-b-race-2', 'tx-init'])

    // 连续 3 次都返回 412 -> 停下报错并保留 pendingChanges
    let putCount = 0
    const always412Fetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(String(input), init)
      if (req.method === 'PUT') {
        putCount += 1
        return new Response(JSON.stringify({ error: 'precondition_failed' }), { status: 412, headers: { 'Content-Type': 'application/json' } })
      }
      return server.fetch(req)
    }
    const aFail = createDevice(always412Fetch)
    await aFail.sync.connectExisting(enabled.syncCode!)
    await aFail.repo.putTransaction(makeTx('tx-conflict', '一直冲突', base + 500))
    const failed = await aFail.sync.syncNow()
    expect(putCount).toBe(3)
    expect(failed.phase).toBe('error')
    expect(failed.pendingChanges).toBe(true)
  })

  it('单飞同步：同步中并发记账不丢失、不污染撤销栈，且会补跑上传', async () => {
    const server = createServer()
    let releaseFirstGet!: () => void
    let getCount = 0
    let blockedOnce = false
    const pausedFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(String(input), init)
      if (req.method === 'GET') {
        getCount += 1
        if (blockedOnce) {
          blockedOnce = false
          await new Promise<void>((resolve) => { releaseFirstGet = resolve })
        }
      }
      return server.fetch(req)
    }
    const a = createDevice(pausedFetch)
    const b = createDevice(server.fetch)
    const base = Date.now()

    await a.repo.putTransaction(makeTx('tx-1', '初始', base))
    const enabled = await a.sync.enableNew(SETUP_CODE)
    await b.sync.connectExisting(enabled.syncCode!)

    getCount = 0
    blockedOnce = true
    const p1 = a.sync.syncNow()
    const p2 = a.sync.syncNow()
    await delay(10)
    await a.repo.putTransaction(makeTx('tx-mid', '同步中记账', base + 100), '用户记了一笔')
    releaseFirstGet()
    await Promise.all([p1, p2])

    expect(a.stack.peek()?.label).toBe('用户记了一笔')
    expect(getCount).toBeLessThanOrEqual(2)
    await b.sync.syncNow()
    expect(liveTxIds(await b.repo.snapshot())).toEqual(['tx-1', 'tx-mid'])
  })

  it('断网时照常记账并显示「还没同步」，恢复联网后自动同步', async () => {
    const server = createServer()
    let online = true
    const flakyFetch: typeof globalThis.fetch = async (input, init) => {
      if (!online) throw new TypeError('Failed to fetch')
      return server.fetch(input, init)
    }
    const a = createDevice(flakyFetch, { isOnline: () => online })
    const b = createDevice(server.fetch)

    await a.repo.putTransaction(makeTx('tx-1', '联网时', Date.now()))
    const enabled = await a.sync.enableNew(SETUP_CODE)
    await b.sync.connectExisting(enabled.syncCode!)

    online = false
    await a.repo.putTransaction(makeTx('tx-off', '断网记账', Date.now() + 50))
    const offlineState = await a.sync.syncNow()
    expect(offlineState.phase).toBe('offline')
    expect(offlineState.statusText).toContain('还没同步')
    expect(offlineState.pendingChanges).toBe(true)

    online = true
    const recovered = await a.sync.syncNow()
    expect(recovered.phase).toBe('idle')
    expect(recovered.pendingChanges).toBe(false)
    await b.sync.syncNow()
    expect(liveTxIds(await b.repo.snapshot())).toEqual(['tx-1', 'tx-off'])
  })

  it('防抖合并多次改动为一次上传，且自动合并远端不会触发死循环上传', async () => {
    const server = createServer()
    let putCount = 0
    const countingFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(String(input), init)
      if (req.method === 'PUT') putCount += 1
      return server.fetch(req)
    }
    const a = createDevice(countingFetch, { debounceMs: 30 })
    const b = createDevice(server.fetch, { debounceMs: 30 })
    const enabled = await a.sync.enableNew(SETUP_CODE)
    await b.sync.connectExisting(enabled.syncCode!)

    putCount = 0
    await a.repo.putTransaction(makeTx('d1', '第1笔', Date.now()))
    await a.repo.putTransaction(makeTx('d2', '第2笔', Date.now() + 1))
    await a.repo.putTransaction(makeTx('d3', '第3笔', Date.now() + 2))
    await delay(100)
    expect(putCount).toBe(1)

    // B 写入新账目，A 拉取合并后不应触发多余的 PUT
    await b.repo.putTransaction(makeTx('from-b', '来自B', Date.now() + 50))
    await b.sync.syncNow()
    putCount = 0
    await a.sync.syncNow()
    await delay(80)
    expect(putCount).toBe(0)
    expect(liveTxIds(await a.repo.snapshot())).toContain('from-b')
  })

  it('开启或接入同步前，demoMode 为 loaded 时先清掉演示数据，绝不混入云端', async () => {
    const server = createServer()
    const a = createDevice(server.fetch)
    const b = createDevice(server.fetch)

    await a.repo.seedDemo()
    expect(await a.repo.getMeta('demoMode')).toBe('loaded')
    await a.database.drafts.put({ key: 'today', value: '本机未完成' })
    const enabled = await a.sync.enableNew(SETUP_CODE)
    expect(enabled.phase).toBe('idle')
    expect(await a.repo.getMeta('demoMode')).toBe('cleared')
    expect((await a.database.drafts.get('today'))?.value).toBe('本机未完成')
    expect(liveTxIds(await a.repo.snapshot())).toEqual([])

    await a.repo.putTransaction(makeTx('real-1', '真账', Date.now() + 100))
    await a.sync.syncNow()

    await b.repo.seedDemo()
    expect(await b.repo.getMeta('demoMode')).toBe('loaded')
    await b.sync.connectExisting(enabled.syncCode!)
    expect(await b.repo.getMeta('demoMode')).toBe('cleared')
    expect(liveTxIds(await b.repo.snapshot())).toEqual(['real-1'])
  })

  it('创建被拒、断网、接入失败或无法解密时本机演示和真账原样保留', async () => {
    const server = createServer()
    const source = await createDevice(server.fetch).sync.enableNew(SETUP_CODE)
    for (const response of [403, 0, 404, 200]) {
      const a = createDevice(async () => {
        if (!response) throw new TypeError('offline')
        return new Response('invalid', { status: response })
      })
      await a.repo.seedDemo()
      await a.repo.putTransaction(makeTx('mine', '我的账', Date.now()))
      const before = await a.repo.snapshot()
      const result = response === 403 || !response ? await a.sync.enableNew('invalid') : await a.sync.connectExisting(source.syncCode!)
      expect(result.enabled).toBe(false)
      expect(await a.repo.snapshot()).toEqual(before)
    }
  })

  it('创建与接入只排除未修改的演示内容，保留个人修改、照片、设置和并发新增', async () => {
    const server = createServer()
    let waiting = false
    const a = createDevice(async (url, init) => {
      if (!waiting && init?.method === 'PUT') {
        waiting = true
        await a.repo.putTransaction(makeTx('during', '上传期间新增', Date.now()))
      }
      return server.fetch(url, init)
    })
    await a.repo.seedDemo()
    const demo = await a.repo.snapshot()
    // 旧版演示标记晚于实际生成时刻。
    await a.database.meta.update('demoMode', { updatedAt: Date.now() + 1234 })
    const tx = demo.transactions[0]
    await a.repo.saveTransaction({ ...tx, note: '改过原账', assetIds: ['photo'], updatedAt: Date.now() }, [makeAsset('photo', 'pic')])
    await a.repo.putTransaction(makeTx('mine', '自己新增', Date.now()))
    await a.repo.setMeta('localSetting', 'keep')
    await a.database.accounts.update('account-bank', { initialBalanceCents: 12345, updatedAt: Date.now() })
    await a.database.categories.update('cat-food', { monthlyBudgetCents: 4321, updatedAt: Date.now() })
    await a.database.recurringRules.update('rule-living', { title: '改过规则', updatedAt: Date.now() })
    await a.database.savingsGoals.update('goal-trip', { name: '改过目标', updatedAt: Date.now() })
    const enabled = await a.sync.enableNew(SETUP_CODE)
    expect(enabled.phase).toBe('idle')
    const local = await a.repo.snapshot()
    expect(liveTxIds(local)).toEqual([tx.id, 'during', 'mine'].sort())
    expect(local.assets).toHaveLength(1)
    expect(await a.repo.getMeta('localSetting')).toBe('keep')
    const b = createDevice(server.fetch)
    await b.repo.seedDemo()
    await b.database.journalEntries.update('demo-journal-1', { title: '接入前改过', updatedAt: Date.now() })
    await b.repo.putTransaction(makeTx('before-connect', '接入前新增', Date.now()))
    await b.sync.connectExisting(enabled.syncCode!)
    const c = createDevice(server.fetch)
    await c.sync.connectExisting(enabled.syncCode!)
    const cloud = await c.repo.snapshot()
    expect(liveTxIds(cloud)).toEqual([tx.id, 'before-connect', 'during', 'mine'].sort())
    expect(cloud.journalEntries.map((item) => item.title)).toEqual(['接入前改过'])
    expect(cloud.recurringRules.map((item) => item.title)).toEqual(['改过规则'])
    expect(cloud.savingsGoals.map((item) => item.name)).toEqual(['改过目标'])
    expect(cloud.accounts.find((item) => item.id === 'account-bank')?.initialBalanceCents).toBe(12345)
    expect(cloud.accounts.find((item) => item.id === 'account-cash')?.initialBalanceCents).toBe(0)
    expect(cloud.categories.find((item) => item.id === 'cat-food')?.monthlyBudgetCents).toBe(4321)
    expect(cloud.categories.find((item) => item.id === 'cat-social')?.monthlyBudgetCents).toBeNull()
    expect(cloud.assets).toHaveLength(0)
  })

  it.each(['清空后撤销', '跨时区'])('%s再创建或接入，不上传演示行、不覆盖云端预算和期初', async (scenario) => {
    const server = createServer()
    const zone = scenario === '跨时区' ? vi.spyOn(Date.prototype, 'getTimezoneOffset') : undefined
    const setup = async () => {
      const device = createDevice(server.fetch)
      // 模拟从 UTC+14 到 UTC−10，确保目标与存入明细的日期也变化。
      zone?.mockReturnValue(-840)
      await device.repo.seedDemo()
      zone?.mockReturnValue(600)
      if (scenario === '清空后撤销') {
        await device.repo.clearLedger()
        await device.stack.pop()
      }
      return device
    }
    const a = await setup()
    const enabled = await a.sync.enableNew(SETUP_CODE)
    expect(enabled.phase).toBe('idle')
    const clean = await a.repo.snapshot()
    expect(clean.categories.find((x) => x.id === 'cat-food')).toMatchObject({ monthlyBudgetCents: null, updatedAt: 0 })
    expect(clean.accounts.find((x) => x.id === 'account-bank')).toMatchObject({ initialBalanceCents: 0, updatedAt: 0 })
    await a.database.categories.update('cat-food', { monthlyBudgetCents: 4321, updatedAt: 42 })
    await a.database.accounts.update('account-bank', { initialBalanceCents: 12345, updatedAt: 42 })
    await a.sync.syncNow()
    const b = await setup()
    expect((await b.sync.connectExisting(enabled.syncCode!)).phase).toBe('idle')
    const c = createDevice(server.fetch)
    expect((await c.sync.connectExisting(enabled.syncCode!)).phase).toBe('idle')
    zone?.mockRestore()
    for (const snapshot of [clean, await b.repo.snapshot(), await c.repo.snapshot()]) {
      expect([...snapshot.transactions, ...snapshot.journalEntries, ...snapshot.recurringRules, ...snapshot.savingsGoals]).toEqual([])
      if (snapshot === clean) continue
      expect(snapshot.categories.find((x) => x.id === 'cat-food')?.monthlyBudgetCents).toBe(4321)
      expect(snapshot.accounts.find((x) => x.id === 'account-bank')?.initialBalanceCents).toBe(12345)
    }
  })

  it('演示账改金额、账户改名都保留，只有未改动的演示期初归零', async () => {
    const a = createDevice(createServer().fetch)
    await a.repo.seedDemo()
    const tx = (await a.repo.snapshot()).transactions[0]
    await a.database.transactions.update(tx.id, { amountCents: 1234 })
    await a.database.accounts.update('account-bank', { name: '自用账户', updatedAt: 123 })
    await a.sync.enableNew(SETUP_CODE)
    const book = await a.repo.snapshot()
    expect(book.transactions).toMatchObject([{ id: tx.id, amountCents: 1234 }])
    expect(book.accounts.find((x) => x.id === 'account-bank')).toMatchObject({ name: '自用账户', initialBalanceCents: 0, updatedAt: 123 })
  })

  it('版本号兼容弱 ETag，其他写法一律不认', () => {
    expect(parseRevisionEtag('"3"')).toBe(3)
    expect(parseRevisionEtag('W/"3"')).toBe(3)
    expect(parseRevisionEtag(' W/"12" ')).toBe(12)
    for (const bad of [null, '', '3', 'W/3', 'w/"3"', 'W/"0"', 'W/"-1"', 'W/"03"', 'W/"1.5"', 'W/"abc"', 'W/W/"3"', '"3", "4"']) {
      expect(parseRevisionEtag(bad)).toBeNull()
    }
  })

  it('服务器回弱 ETag 时照常同步，If-Match 仍发强格式', async () => {
    const server = createServer()
    const sentIfMatch: string[] = []
    const weakFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(String(input), init)
      const ifMatch = req.headers.get('If-Match')
      if (ifMatch !== null) sentIfMatch.push(ifMatch)
      const res = await server.fetch(req)
      const headers = new Headers(res.headers)
      const etag = headers.get('ETag')
      if (etag) headers.set('ETag', `W/${etag}`)
      return new Response(res.body, { status: res.status, headers })
    }
    const a = createDevice(weakFetch)
    await a.sync.enableNew(SETUP_CODE)
    await a.repo.putTransaction(makeTx('tx-weak-1', '第一笔', Date.now()))
    expect((await a.sync.syncNow()).revision).toBe(2)
    await a.repo.putTransaction(makeTx('tx-weak-2', '第二笔', Date.now() + 50))
    const state = await a.sync.syncNow()
    expect(state.phase).toBe('idle')
    expect(state.revision).toBe(3)
    expect(sentIfMatch).toEqual(['"1"', '"2"'])
  })

  it('本机时钟与服务器偏差超过 5 分钟时给出提醒，4 分钟内不提醒', async () => {
    const server = createServer()
    const skewed = createDevice(server.fetch, { now: () => Date.now() + CLOCK_SKEW_WARN_MS + 60_000 })
    const s1 = await skewed.sync.enableNew(SETUP_CODE)
    expect(s1.clockSkewWarning).toContain('5 分钟')

    const normal = createDevice(server.fetch, { now: () => Date.now() + 4 * 60_000 })
    const s2 = await normal.sync.enableNew(SETUP_CODE)
    expect(s2.clockSkewWarning).toBeNull()
  })

  it('不同步图片二进制时，本地图片与两端 assetIds 都保留且缺图不报错', async () => {
    const server = createServer()
    const a = createDevice(server.fetch)
    const b = createDevice(server.fetch)
    const t = Date.now()

    await a.repo.saveTransaction(makeTx('tx-pic', '带图账目', t, null, ['asset-1']), [makeAsset('asset-1', 'sha-pic', t)], [])
    const enabled = await a.sync.enableNew(SETUP_CODE)

    // 检查云端密文里确实不含 assets 二进制，但保留 assetIds
    const creds = await deriveSyncCredentials(enabled.syncCode!)
    const rawRes = await server.fetch(new Request('https://rishi-ledger.example/api/ledger', {
      headers: { Authorization: `Bearer ${creds.accessToken}` }
    }))
    const cloudDecrypted = await decryptLedgerSnapshot(new Uint8Array(await rawRes.arrayBuffer()), creds.encryptionKey)
    expect(cloudDecrypted.assets).toEqual([])
    expect(cloudDecrypted.transactions?.[0].assetIds).toEqual(['asset-1'])

    // A 再次同步后本地图片仍在
    await a.sync.syncNow()
    const snapA = await a.repo.snapshot()
    expect(snapA.assets.filter((i) => !i.deletedAt)).toHaveLength(1)
    expect(snapA.transactions.find((i) => i.id === 'tx-pic')?.assetIds).toEqual(['asset-1'])

    // B 同步后无图但保留 assetIds，buildIndex 正常不报错
    await b.sync.connectExisting(enabled.syncCode!)
    const snapB = await b.repo.snapshot()
    expect(snapB.transactions.find((i) => i.id === 'tx-pic')?.assetIds).toEqual(['asset-1'])
    const ixB = buildIndex(snapB)
    expect(ixB.assets).toEqual([])
    expect(ixB.asset('asset-1')).toBeUndefined()
  })

  it('错误 setupCode、不存在同步码、删除云端和超 1.8 MB 都有明确报错', async () => {
    const server = createServer()
    const a = createDevice(server.fetch)

    const badSetup = await a.sync.enableNew('wrong-setup-code')
    expect(badSetup.phase).toBe('error')
    expect(badSetup.enabled).toBe(false)

    const notFound = await a.sync.connectExisting(generateSyncCode())
    expect(notFound.phase).toBe('error')
    expect(notFound.enabled).toBe(false)

    const enabled = await a.sync.enableNew(SETUP_CODE)
    expect(enabled.enabled).toBe(true)

    // 超 1.8 MB 明确报错，不会悄悄关闭同步
    const chunks: string[] = []
    let bytes = 0
    while (bytes < MAX_CLOUD_PAYLOAD_BYTES + 150_000) {
      const buf = crypto.getRandomValues(new Uint8Array(32_768))
      let bin = ''
      for (let i = 0; i < buf.length; i += 1) bin += String.fromCharCode(buf[i])
      chunks.push(btoa(bin))
      bytes += 32_768
    }
    await a.repo.putTransaction(makeTx('tx-huge', chunks.join(''), Date.now()))
    const tooBig = await a.sync.syncNow()
    expect(tooBig.phase).toBe('error')
    expect(tooBig.error).toContain('1.8 MB')
    expect(tooBig.enabled).toBe(true)

    // 删除云端并断开
    const deleted = await a.sync.deleteCloudAndDisconnect()
    expect(deleted.enabled).toBe(false)
    expect(deleted.phase).toBe('disabled')
    const b = createDevice(server.fetch)
    expect((await b.sync.connectExisting(enabled.syncCode!)).phase).toBe('error')
  })

  it('固定种子双设备随机增删改、撤销和同步后与独立流水清单一致', async () => {
    const server = createServer()
    const devices = [createDevice(server.fetch, { debounceMs: 60000 }), createDevice(server.fetch, { debounceMs: 60000 })]
    const first = await devices[0].sync.enableNew(SETUP_CODE)
    await devices[1].sync.connectExisting(first.syncCode!)
    let seed = 20261223
    const random = (n: number) => Math.floor(((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32) * n)
    const expected = new Map<string, string>()
    const undo: Array<Array<() => void>> = [[], []]
    // 各自编辑自己创建的记录，避免把同一记录的并发冲突误判成丢账。
    for (let step = 0; step < 128; step++) {
      const side = random(2)
      const { repo, stack, sync } = devices[side]
      const ids = [...expected.keys()].filter((id) => id.startsWith(side + '-'))
      const op = random(6)
      if (op === 5) {
        expect((await sync.syncNow()).phase).toBe('idle')
      } else if (op === 4 && undo[side].length) {
        await stack.pop()
        undo[side].pop()!()
      } else if (op >= 2 && ids.length) {
        const id = ids[random(ids.length)]
        const old = expected.get(id)!
        if (op === 2) {
          await repo.softDeleteTransaction(id)
          expected.delete(id)
        } else {
          const { epoch } = await repo.readDraft(id)
          await repo.saveTransaction({ id, changes: { note: String(step) }, draftKey: id, expectedEpoch: epoch })
          expected.set(id, String(step))
        }
        undo[side].push(() => expected.set(id, old))
      } else {
        const id = side + '-' + step
        await repo.putTransaction(makeTx(id, id, Date.now()))
        expected.set(id, id)
        undo[side].push(() => expected.delete(id))
      }
      if (undo[side].length > 10) undo[side].shift()
    }
    for (const side of [0, 1, 0]) expect((await devices[side].sync.syncNow()).phase).toBe('idle')
    const [a, b] = await Promise.all(devices.map(({ repo }) => repo.snapshot()))
    expect(a.transactions).toEqual(b.transactions)
    expect(new Map(a.transactions.filter((t) => !t.deletedAt).map((t) => [t.id, t.note]))).toEqual(expected)
  })

  it('同毫秒编辑、预算和存取明细冲突双向收敛，删除优先', async () => {
    const server = createServer()
    const a = createDevice(server.fetch)
    const b = createDevice(server.fetch)
    const book = (note: string, amount: number) => ({
      transactions: [makeTx('same', note, 100)],
      meta: [{ key: 'monthlyBudgetCents', value: amount, updatedAt: 100 }],
      savingsGoals: [makeGoal('same', { currentCents: amount, deposits: [{ id: 'dep', date: '2026-12-20', amountCents: amount, updatedAt: 100 }] })]
    })
    await a.repo.mergeSnapshot(book('a', 100))
    await b.repo.mergeSnapshot(book('b', 200))
    await b.sync.connectExisting((await a.sync.enableNew(SETUP_CODE)).syncCode!)
    await a.sync.syncNow()
    await b.sync.syncNow()
    const left = await a.repo.snapshot()
    const right = await b.repo.snapshot()
    expect.soft(left.transactions).toEqual(right.transactions)
    expect.soft(left.savingsGoals).toEqual(right.savingsGoals)
    expect(await a.repo.getMeta('monthlyBudgetCents')).toEqual(await b.repo.getMeta('monthlyBudgetCents'))
  })

  it('GET 在只清本机后返回，不能把旧账和连接写回来', async () => {
    const server = createServer()
    let clear = false
    const a = createDevice(async (input, init) => {
      const response = await server.fetch(input, init)
      if (clear && init?.method === 'GET') await a.sync.clearLocalAndDisconnect()
      return response
    })
    await a.repo.putTransaction(makeTx('initial', '旧账', 1))
    await a.sync.enableNew(SETUP_CODE)
    clear = true
    await a.sync.syncNow()
    expect.soft(liveTxIds(await a.repo.snapshot())).toEqual([])
    expect(Boolean(await a.repo.getMeta('cloudSync'))).toBe(false)
  })

  it('另一标签页换码后，旧标签的改动和同步都不能写回旧云端', async () => {
    const server = createServer()
    const a = createDevice(server.fetch, { debounceMs: 60000 })
    const old = await a.sync.enableNew(SETUP_CODE)
    const repo = new LedgerRepository(a.database, new UndoStack())
    const tab = new CloudSyncClient({ repository: repo, fetch: server.fetch, endpoint: 'https://rishi-ledger.example/api/ledger' })
    cleanup.push(async () => tab.dispose())
    await tab.init()
    await a.sync.disconnect()
    const next = await a.sync.enableNew(SETUP_CODE)
    await repo.putTransaction(makeTx('new', '新账', 123))
    await tab.syncNow()
    const reader = createDevice(server.fetch)
    await reader.sync.connectExisting(old.syncCode!)
    expect.soft(liveTxIds(await reader.repo.snapshot())).toEqual([])
    expect((await repo.getMeta<{ syncCode: string }>('cloudSync'))?.syncCode === next.syncCode).toBe(true)
    await tab.deleteCloudAndDisconnect()
    expect((await reader.sync.syncNow()).phase).toBe('idle')
  })

  it('断开后生成新同步码拒绝旧页的草稿清空、回写和入账，同账本重连保留代次', async () => {
    const a = createDevice(createServer().fetch)
    const oldTab = new LedgerRepository(a.database, new UndoStack())
    const first = await a.sync.enableNew(SETUP_CODE)
    const expectedEpoch = await oldTab.localEpoch()
    await oldTab.saveDraft('today', '旧草稿', expectedEpoch)
    await a.sync.disconnect()
    await a.sync.connectExisting(first.syncCode!)
    expect(await a.repo.localEpoch()).toBe(expectedEpoch)
    await a.sync.disconnect()
    await a.repo.putTransaction(makeTx('prior', '换码前', 1))
    expect(a.stack.peekRecord()).toBeDefined()
    const next = await a.sync.enableNew(SETUP_CODE)
    expect(next.enabled).toBe(true)
    expect(next.syncCode).not.toBe(first.syncCode)
    const epoch = await a.repo.localEpoch()
    expect(epoch).not.toBe(expectedEpoch)
    expect(a.stack.peek()).toBeUndefined()
    await a.repo.saveDraft('today', '新草稿', epoch)
    expect(await oldTab.clearDraft('today', expectedEpoch)).toBe(false)
    expect(await oldTab.saveDraft('today', '迟到回写', expectedEpoch)).toBe(false)
    await expect(oldTab.putBatch([makeTx('late', '旧入账', 2)], [], 'late', [], { key: 'today', expectedEpoch }))
      .rejects.toMatchObject({ code: 'stale_epoch' })
    expect(await a.repo.readDraft('today')).toEqual({ value: '新草稿', epoch })
    expect(liveTxIds(await a.repo.snapshot())).toEqual(['prior'])
  })

  it('本机清空后首次生成同步码，旧页整本撤销不能把私人流水传入新云账本', async () => {
    const server = createServer()
    const a = createDevice(server.fetch)
    const oldStack = new UndoStack()
    const oldTab = new LedgerRepository(a.database, oldStack)
    await oldTab.putTransaction(makeTx('private', '旧账', 1))
    await oldTab.clearLedger()
    const undo = oldStack.peek()!
    const next = await a.sync.enableNew(SETUP_CODE)
    expect(next.enabled).toBe(true)
    expect(await oldStack.undo(undo)).toBe(false)
    await a.repo.putTransaction(makeTx('new', '新账', 2))
    await a.sync.syncNow()
    const reader = createDevice(server.fetch)
    await reader.sync.connectExisting(next.syncCode!)
    expect(liveTxIds(await reader.repo.snapshot())).toEqual(['new'])
  })

  it.each(['clearLocalAndDisconnect', 'seedDemoAndDisconnect'] as const)('%s 保留纯本机确认时的空同步码，未传时按本页连接校验', async method => {
    const a = createDevice(createServer().fetch)
    await a.repo.putTransaction(makeTx('local', '本机账', 1))
    const expectedEpoch = await a.repo.localEpoch()
    await a.sync.enableNew(SETUP_CODE)
    expect(await a.repo.localEpoch()).toBe(expectedEpoch)
    const before = await a.repo.snapshot()
    await expect(a.sync[method]({ expectedEpoch, expectedSyncCode: null })).rejects.toMatchObject({ code: 'stale_epoch' })
    expect(a.sync.getState().enabled).toBe(true)
    a.sync.forgetLocalConnection()
    await expect(a.sync[method]({ expectedEpoch })).rejects.toMatchObject({ code: 'stale_epoch' })
    expect(await a.repo.snapshot()).toEqual(before)
  })

  it('seedDemoAndDisconnect 在演示账本提交后仅断开本页，不误删另一页同码重连', async () => {
    const a = createDevice(createServer().fetch)
    const { syncCode } = await a.sync.enableNew(SETUP_CODE)
    const other = new LedgerRepository(a.database, new UndoStack())
    const saved = { syncCode, enabled: true, revision: 2 }
    const seedDemo = a.repo.seedDemo.bind(a.repo)
    // 在写事务提交和本页断开之间插入其他页的重连。
    vi.spyOn(a.repo, 'seedDemo').mockImplementationOnce((force, options) => seedDemo(force, {
      ...options,
      disconnectSync: async () => {
        expect(await other.getMeta('demoMode')).toBe('loaded')
        expect(await other.getMeta('cloudSync')).toBeUndefined()
        await other.commitCloudConnection({ key: 'cloudSync', value: saved, updatedAt: 2 })
        await options?.disconnectSync?.()
      }
    }))
    await a.sync.seedDemoAndDisconnect({ expectedEpoch: await a.repo.localEpoch(), expectedSyncCode: syncCode })
    expect(a.sync.getState().enabled).toBe(false)
    expect(await other.getMeta('cloudSync')).toEqual(saved)
  })

  it('迟到的忘 PIN 通知只断开本页内存，保留另一页同码重连', async () => {
    const a = createDevice(createServer().fetch)
    const { syncCode } = await a.sync.enableNew(SETUP_CODE)
    const other = new LedgerRepository(a.database, new UndoStack())
    await other.resetLocalForForgottenPin()
    const saved = { syncCode, enabled: true, revision: 2 }
    await other.commitCloudConnection({ key: 'cloudSync', value: saved, updatedAt: 2 })
    expect(a.sync.forgetLocalConnection()).toMatchObject({ enabled: false, syncCode: null })
    expect(await other.getMeta('cloudSync')).toEqual(saved)
  })

  it.each(['clearLocalAndDisconnect', 'clearLocalAndCloud'] as const)('%s 拒绝旧确认，不预拉取或断开新连接', async method => {
    const fetch = vi.fn(createServer().fetch)
    const a = createDevice(fetch, { debounceMs: 60000 })
    const expectedEpoch = await a.repo.localEpoch()
    await a.repo.clearLedger()
    await a.sync.enableNew(SETUP_CODE)
    await a.repo.putTransaction(makeTx('new', '新账', 1))
    const before = await a.repo.snapshot()
    const undo = a.stack.peek()
    fetch.mockClear()
    await expect(a.sync[method]({ expectedEpoch })).rejects.toMatchObject({ name: 'LedgerRuleError', code: 'stale_epoch' })
    expect(fetch).not.toHaveBeenCalled()
    expect(a.sync.getState().enabled).toBe(true)
    expect(await a.repo.snapshot()).toEqual(before)
    expect(a.stack.peek()).toBe(undo)
  })

  it.each(['本页断开', '另一页断开', '确认码不符', '预拉取中断开', '清空事务前断开'])('云端清空遇到%s，拒绝并保留本机流水', async step => {
    const server = createServer()
    const fetch = vi.fn(server.fetch)
    const a = createDevice(fetch)
    await a.repo.putTransaction(makeTx('local', '本机账', 1))
    const { syncCode } = await a.sync.enableNew(SETUP_CODE)
    const other = new LedgerRepository(a.database, new UndoStack())
    const expectedEpoch = await a.repo.localEpoch()
    const disconnect = () => other.updateCloudConnection(syncCode!)
    fetch.mockClear()
    if (step === '本页断开') await a.sync.disconnect()
    if (step === '另一页断开') await disconnect()
    if (step === '预拉取中断开') {
      fetch.mockImplementationOnce(async (input, init) => {
        await disconnect()
        return server.fetch(input, init)
      })
    }
    if (step === '清空事务前断开') {
      const clear = a.repo.clearLedger.bind(a.repo)
      vi.spyOn(a.repo, 'clearLedger').mockImplementationOnce(async options => {
        await disconnect()
        await clear(options)
      })
    }
    const expectedSyncCode = step === '确认码不符' ? null : syncCode
    await expect(a.sync.clearLocalAndCloud({ expectedEpoch, expectedSyncCode }))
      .rejects.toMatchObject({ name: 'LedgerRuleError', code: 'stale_epoch' })
    expect(fetch).toHaveBeenCalledTimes(step === '预拉取中断开' || step === '清空事务前断开' ? 1 : 0)
    if (step !== '清空事务前断开') expect(a.sync.getState().enabled).toBe(false)
    expect(liveTxIds(await a.repo.snapshot())).toEqual(['local'])
    expect(await other.localEpoch()).toBe(expectedEpoch)
  })

  it('云端清空预拉取期间另一页换代，即使同步码不变也拒绝继续清空', async () => {
    const server = createServer()
    const fetch = vi.fn(server.fetch)
    const a = createDevice(fetch)
    await a.sync.enableNew(SETUP_CODE)
    const expectedEpoch = await a.repo.localEpoch()
    const other = new LedgerRepository(a.database, new UndoStack())
    fetch.mockImplementationOnce(async (input, init) => {
      await other.clearLedger({ mode: 'tombstone' })
      await other.putTransaction(makeTx('new', '新账', Date.now()))
      return server.fetch(input, init)
    })
    await expect(a.sync.clearLocalAndCloud({ expectedEpoch })).rejects.toMatchObject({ code: 'stale_epoch' })
    expect(liveTxIds(await a.repo.snapshot())).toEqual(['new'])
  })

  it('清空本机并断开后撤销只还原账本，刷新也保持断开', async () => {
    const server = createServer()
    const a = createDevice(server.fetch)
    await a.repo.putTransaction(makeTx('initial', '旧账', 1))
    await a.sync.enableNew(SETUP_CODE)
    await a.sync.clearLocalAndDisconnect()
    await a.stack.pop()
    expect(liveTxIds(await a.repo.snapshot())).toEqual(['initial'])
    expect((await a.sync.init()).enabled).toBe(false)
  })

  it('全部清空包括另一台刚传到云端、尚未拉取的账', async () => {
    const server = createServer()
    const a = createDevice(server.fetch)
    const b = createDevice(server.fetch)
    await b.sync.connectExisting((await a.sync.enableNew(SETUP_CODE)).syncCode!)
    await b.repo.putTransaction(makeTx('remote', '旧账', 1))
    await b.sync.syncNow()
    expect((await a.sync.clearLocalAndCloud()).phase).toBe('idle')
    await b.sync.syncNow()
    expect(liveTxIds(await b.repo.snapshot())).toEqual([])
  })

  it('离线清空后恢复联网时旧账不回流，清空后新记的保留', async () => {
    const server = createServer()
    let online = true
    const a = createDevice(server.fetch, { isOnline: () => online, debounceMs: 60000 })
    const b = createDevice(server.fetch)
    await b.sync.connectExisting((await a.sync.enableNew(SETUP_CODE)).syncCode!)
    await b.repo.putTransaction(makeTx('before', '离线前', 1))
    await b.sync.syncNow()
    online = false
    expect((await a.sync.clearLocalAndCloud()).phase).toBe('offline')
    await a.repo.putTransaction(makeTx('after', '刚记的', Date.now()))
    online = true
    await a.sync.syncNow()
    await b.sync.syncNow()
    expect(liveTxIds(await b.repo.snapshot())).toEqual(['after'])
  })

  it('离线全清联网补清未见的旧账，远端拾宝偏好和保险箱仍可正常同步', async () => {
    const server = createServer()
    let online = true
    const a = createDevice(server.fetch, { isOnline: () => online, debounceMs: 60_000 })
    const b = createDevice(server.fetch, { debounceMs: 60_000 })
    const opened = await a.sync.enableNew(SETUP_CODE)
    await b.sync.connectExisting(opened.syncCode!)
    const shibao = { visible: false, quiet: true }
    await b.repo.putTransaction(makeTx('older', '旧账', 1))
    await b.repo.setMeta('pref:shibao', shibao)
    await b.repo.setMeta('aiConfig', { enabled: true, baseUrl: 'https://fixture.example.test', model: 'text', apiKey: 'fixture' })
    await b.repo.setSyncApiKeysOption(true)
    expect((await b.sync.syncNow()).phase).toBe('idle')
    online = false
    expect((await a.sync.clearLocalAndCloud()).phase).toBe('offline')
    online = true
    expect.soft(await a.sync.syncNow()).toMatchObject({ phase: 'idle', error: null })
    expect.soft(await a.repo.getMeta('pref:shibao')).toEqual(shibao)
    expect.soft(await a.repo.getMeta('secret:aiKeys')).toMatchObject({ v: 1, cipher: expect.any(String) })
    const { encryptionKey } = await deriveSyncCredentials(opened.syncCode!)
    await expect(encryptLedgerSnapshot(await a.repo.snapshot(), encryptionKey)).resolves.toBeInstanceOf(Uint8Array)
    await b.sync.syncNow()
    expect(liveTxIds(await b.repo.snapshot())).toEqual([])
  })

  it('两标签同库并发上传遇到版本冲突，最终各笔只保留一份', async () => {
    const server = createServer()
    const a = createDevice(server.fetch, { debounceMs: 60000 })
    const old = await a.sync.enableNew(SETUP_CODE)
    const repo = new LedgerRepository(a.database, new UndoStack())
    const tab = new CloudSyncClient({ repository: repo, fetch: server.fetch, endpoint: 'https://rishi-ledger.example/api/ledger', debounceMs: 60000 })
    cleanup.push(async () => tab.dispose())
    await tab.init()
    await Promise.all([repo.putTransaction(makeTx('a', '第一笔', 1)), a.repo.putTransaction(makeTx('b', '第二笔', 2))])
    const synced = await Promise.all([tab.syncNow(), a.sync.syncNow()])
    expect(synced.map((state) => state.phase)).toEqual(['idle', 'idle'])
    const reader = createDevice(server.fetch)
    await reader.sync.connectExisting(old.syncCode!)
    expect(liveTxIds(await reader.repo.snapshot())).toEqual(['a', 'b'])
  })

  it.each([false, true])('离线全清后点撤销，再清一次 %s，重连按最后一次选择执行', async (clearAgain) => {
    const server = createServer()
    let online = true
    const a = createDevice(server.fetch, { isOnline: () => online, debounceMs: 60000 })
    const b = createDevice(server.fetch)
    await a.repo.putTransaction(makeTx('mine', '本机', 1))
    await b.sync.connectExisting((await a.sync.enableNew(SETUP_CODE)).syncCode!)
    await b.repo.putTransaction(makeTx('other', '另一台', 2))
    await b.sync.syncNow()
    online = false
    await a.sync.clearLocalAndCloud()
    expect(await a.repo.getMeta('pendingCloudClearAt')).toBeTypeOf('number')
    expect(await a.stack.undo(a.stack.peek()!)).toBe(true)
    expect(await a.repo.getMeta('pendingCloudClearAt')).toBeUndefined()
    expect(liveTxIds(await a.repo.snapshot())).toEqual(['mine'])
    if (clearAgain) await a.sync.clearLocalAndCloud()
    online = true
    expect((await a.sync.syncNow()).phase).toBe('idle')
    expect((await b.sync.syncNow()).phase).toBe('idle')
    expect(liveTxIds(await b.repo.snapshot())).toEqual(clearAgain ? [] : ['mine', 'other'])
    expect(await a.repo.getMeta('pendingCloudClearAt')).toBeUndefined()
  })

  it('本机内容损坏时首次和增量同步都不会发出 PUT', async () => {
    const server = createServer()
    let writes = 0
    const a = createDevice(async (input, init) => {
      if (init?.method === 'PUT') writes++
      return server.fetch(input, init)
    }, { debounceMs: 60000 })
    const invalid = { ...makeTx('invalid', '旧账', 100), amountCents: 0.5 }
    await a.repo.putTransaction(invalid)
    expect((await a.sync.enableNew(SETUP_CODE)).error).toContain('账本内容')
    expect(writes).toBe(0)
    await a.database.transactions.clear()
    await a.sync.enableNew(SETUP_CODE)
    expect(writes).toBe(1)
    await a.repo.putTransaction(invalid)
    expect((await a.sync.syncNow()).error).toContain('账本内容')
    expect(writes).toBe(1)
  })

  it.each(['create', 'join'])('旧连接离线全清后另一标签 %s 新云端不会误删旧账', async (mode) => {
    const server = createServer()
    let online = true
    const a = createDevice(server.fetch, { isOnline: () => online })
    const b = createDevice(server.fetch, { debounceMs: 60000 })
    const shared = new LedgerRepository(a.database, new UndoStack())
    const tab = new CloudSyncClient({ repository: shared, fetch: server.fetch, endpoint: 'https://rishi-ledger.example/api/ledger' })
    cleanup.push(async () => tab.dispose())
    await a.sync.enableNew(SETUP_CODE)
    online = false
    await a.sync.clearLocalAndCloud()
    expect(await shared.getMeta('pendingCloudClearAt')).toBeTypeOf('number')
    if (mode === 'create') await b.sync.connectExisting((await tab.enableNew(SETUP_CODE)).syncCode!)
    else {
      await b.sync.enableNew(SETUP_CODE)
      await shared.commitCloudConnection({ key: 'cloudSync', value: await b.repo.getMeta('cloudSync'), updatedAt: Date.now() }, await b.repo.snapshot())
      expect.soft(await shared.getMeta('pendingCloudClearAt')).toBeUndefined()
      expect((await tab.init()).phase).toBe('idle')
    }
    expect.soft(await shared.getMeta('pendingCloudClearAt')).toBeUndefined()
    await b.repo.putTransaction(makeTx('old', '新云端的历史账', 1))
    await b.sync.syncNow()
    await tab.syncNow()
    await b.sync.syncNow()
    expect(liveTxIds(await b.repo.snapshot())).toEqual(['old'])
  })

  it.each([false, true])('离线全清联网补清后撤销（另一标签先同步 %s），未见流水、目标、心情和月预算同步还原', async (otherFirst) => {
    const server = createServer()
    let online = true
    const a = createDevice(server.fetch, { isOnline: () => online, debounceMs: 60000 })
    const b = createDevice(server.fetch, { debounceMs: 60000 })
    await a.repo.putTransaction(makeTx('mine', '本地', 1))
    await b.sync.connectExisting((await a.sync.enableNew(SETUP_CODE)).syncCode!)
    const day = 'day:2026-12-20'
    const note = { mood: 4, line: '晚霞' }
    await b.repo.putTransaction(makeTx('other', '远端', 2))
    await b.repo.putSavingsGoal(makeGoal('goal'))
    await b.repo.setMeta(day, note)
    await b.repo.setMeta('monthlyBudgetCents', 120000)
    await b.sync.syncNow()
    online = false
    await a.sync.clearLocalAndCloud()
    const clear = a.stack.peek()!
    online = true
    if (otherFirst) {
      const repo = new LedgerRepository(a.database, new UndoStack())
      const tab = new CloudSyncClient({ repository: repo, fetch: server.fetch, endpoint: 'https://rishi-ledger.example/api/ledger' })
      cleanup.push(async () => tab.dispose())
      expect((await tab.init()).phase).toBe('idle')
    }
    expect((await a.sync.syncNow()).phase).toBe('idle')
    await b.sync.syncNow()
    expect(liveTxIds(await b.repo.snapshot())).toEqual([])
    expect(await b.repo.getMeta(day)).toEqual({ mood: 0, line: '' })
    expect(await b.repo.getMeta('monthlyBudgetCents')).toBeNull()
    await b.repo.putTransaction(makeTx('later', '后来新增', Date.now()))
    await b.sync.syncNow()
    await a.sync.syncNow()
    expect(await a.stack.undo(clear)).toBe(true)
    await a.sync.syncNow()
    await b.sync.syncNow()
    for (const device of [a, b]) {
      const book = await device.repo.snapshot()
      expect.soft(liveTxIds(book)).toEqual(['later', 'mine', 'other'])
      expect.soft(book.savingsGoals[0]).toMatchObject({ deletedAt: null, currentCents: 2000 })
      expect.soft(await device.repo.getMeta(day)).toEqual(note)
      expect.soft(await device.repo.getMeta('monthlyBudgetCents')).toBe(120000)
    }
  })

  it('忘 PIN 重置后，另一标签迟到的 enableNew PUT、connectExisting GET 与 syncNow GET/PUT 均不得重新接入或写回', async () => {
    const server = createServer()

    // 1. 迟到的 enableNew PUT
    let wipeDuringPut = false
    const a1 = createDevice(async (input, init) => {
      const res = await server.fetch(input, init)
      if (wipeDuringPut && init?.method === 'PUT') {
        wipeDuringPut = false
        await tabB1.resetLocalForForgottenPin()
      }
      return res
    }, { debounceMs: 60000 })
    const tabB1 = new LedgerRepository(a1.database, new UndoStack())
    await a1.repo.putTransaction(makeTx('old-local', '旧本地账', 100))
    wipeDuringPut = true
    const enabledLate = await a1.sync.enableNew(SETUP_CODE)
    expect(enabledLate.enabled).toBe(false)
    expect(await a1.repo.getMeta('cloudSync')).toBeUndefined()
    expect(await a1.repo.getMeta('lastLedgerId')).toBeUndefined()
    expect(liveTxIds(await a1.repo.snapshot())).toEqual([])

    // 2. 迟到的 connectExisting GET（同步码首次接入）
    const remoteSource = createDevice(server.fetch, { debounceMs: 60000 })
    await remoteSource.repo.putTransaction(makeTx('remote-1', '远端账', 200))
    const remoteCode = (await remoteSource.sync.enableNew(SETUP_CODE)).syncCode!
    let wipeDuringJoin = false
    const a2 = createDevice(async (input, init) => {
      const res = await server.fetch(input, init)
      if (wipeDuringJoin && init?.method === 'GET') {
        wipeDuringJoin = false
        await tabB2.resetLocalForForgottenPin()
      }
      return res
    }, { debounceMs: 60000 })
    const tabB2 = new LedgerRepository(a2.database, new UndoStack())
    wipeDuringJoin = true
    const joinLate = await a2.sync.connectExisting(remoteCode)
    expect(joinLate.enabled).toBe(false)
    expect(await a2.repo.getMeta('cloudSync')).toBeUndefined()
    expect(await a2.repo.getMeta('lastLedgerId')).toBeUndefined()
    expect(liveTxIds(await a2.repo.snapshot())).toEqual([])

    // 3. 已开启同步后，迟到的 syncNow GET 与 syncNow PUT 均不能写回连接或旧数据
    let wipeOnMethod: 'GET' | 'PUT' | null = null
    const a3 = createDevice(async (input, init) => {
      const res = await server.fetch(input, init)
      if (wipeOnMethod && init?.method === wipeOnMethod) {
        wipeOnMethod = null
        await tabB3.resetLocalForForgottenPin()
      }
      return res
    }, { debounceMs: 60000 })
    const tabB3 = new LedgerRepository(a3.database, new UndoStack())
    await a3.repo.putTransaction(makeTx('tx-sync-1', '同步旧账', 300))
    await a3.sync.enableNew(SETUP_CODE)
    wipeOnMethod = 'GET'
    const getLate = await a3.sync.syncNow()
    expect(getLate.enabled).toBe(false)
    expect(await a3.repo.getMeta('cloudSync')).toBeUndefined()
    expect(liveTxIds(await a3.repo.snapshot())).toEqual([])

    // 重新开启后再测 PUT 期间忘 PIN 重置
    await a3.repo.putTransaction(makeTx('tx-sync-2', '同步旧账二', 400))
    await a3.sync.enableNew(SETUP_CODE)
    await a3.repo.putTransaction(makeTx('tx-sync-3', '待上传账', 500))
    wipeOnMethod = 'PUT'
    const putLate = await a3.sync.syncNow()
    expect(putLate.enabled).toBe(false)
    expect(await a3.repo.getMeta('cloudSync')).toBeUndefined()
    expect(liveTxIds(await a3.repo.snapshot())).toEqual([])

    // 4. 同页无参调用 resetLocalForForgottenPin 也会通过 onReset 立即清理 cloudSync 内存态
    await a3.sync.enableNew(SETUP_CODE)
    expect(a3.sync.getState().enabled).toBe(true)
    await a3.repo.resetLocalForForgottenPin()
    expect(a3.sync.getState().enabled).toBe(false)
    expect(a3.sync.getState().phase).toBe('disabled')
  })

  it('schedule(expectedEpoch) 在 init() 前仍持久化 pendingUpload，且同码换代后旧 expectedEpoch 不污染新代', async () => {
    const server = createServer()
    const a = createDevice(server.fetch, { debounceMs: 60000 })
    await a.repo.putTransaction(makeTx('tx-sched-1', '初始', 100))
    const enabled = await a.sync.enableNew(SETUP_CODE)
    const syncCode = enabled.syncCode!
    const oldEpoch = await a.repo.localEpoch()

    // 模拟重启后未调用 init() 的新客户端实例
    const cold = new CloudSyncClient({
      repository: a.repo,
      fetch: server.fetch,
      endpoint: 'https://rishi-ledger.example/api/ledger',
      isOnline: () => false,
      debounceMs: 60000
    })
    try {
      await cold.schedule(oldEpoch)
      const savedAfterCold = await a.repo.getMeta<{ enabled: boolean; pendingUpload: boolean; syncCode: string }>('cloudSync')
      expect(savedAfterCold?.pendingUpload).toBe(true)
      expect(cold.getState().pendingChanges).toBe(true)

      // 模拟同码换代：另一页清空本机再用同一 syncCode 重连（localEpoch 推进）
      const tabB = new LedgerRepository(a.database, new UndoStack())
      const syncB = new CloudSyncClient({
        repository: tabB,
        fetch: server.fetch,
        endpoint: 'https://rishi-ledger.example/api/ledger',
        isOnline: () => true,
        debounceMs: 60000
      })
      try {
        await tabB.clearLedger({ mode: 'local' })
        await syncB.connectExisting(syncCode)
        // 先清掉新代的 pendingUpload
        await tabB.updateCloudConnection(syncCode, { enabled: true, syncCode, revision: 1, lastSyncedAt: Date.now(), pendingUpload: false } as never)
        const newEpoch = await tabB.localEpoch()
        expect(newEpoch).not.toBe(oldEpoch)

        // 旧代次 schedule 不得把新代次的 pendingUpload 改回 true
        await cold.schedule(oldEpoch)
        const afterStale = await a.repo.getMeta<{ pendingUpload: boolean }>('cloudSync')
        expect(afterStale?.pendingUpload).toBe(false)
      } finally {
        syncB.dispose()
      }
    } finally {
      cold.dispose()
    }
  })

  it('请求超时中止挂起同步并返回超时离线态，且纯拉取失败不误设 pendingUpload', async () => {
    const server = createServer()
    let hang = false
    const flakeyFetch: typeof fetch = (input, init) => {
      if (hang) {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
        })
      }
      return server.fetch(input, init)
    }
    const a = createDevice(flakeyFetch, { debounceMs: 60000, timeoutMs: 40 })
    await a.repo.putTransaction(makeTx('tx-to-1', '初始', 100))
    const on = await a.sync.enableNew(SETUP_CODE)
    expect(on.enabled).toBe(true)
    expect(on.pendingChanges).toBe(false)

    hang = true
    const timedOut = await a.sync.syncNow()
    expect(timedOut.phase).toBe('offline')
    expect(timedOut.statusText).toContain('超时')
    expect(timedOut.pendingChanges).toBe(false)
  })

  it('PUT/DELETE 遇 200 HTML 与同步码遇本地 404 对象均被拦截，不产生假成功或误导提示', async () => {
    const server = createServer()
    let hijackPutHtml = false
    let hijackDeleteHtml = false
    const customFetch: typeof fetch = (input, init) => {
      if (hijackPutHtml && init?.method === 'PUT') {
        return Promise.resolve(new Response('<!doctype html><html></html>', { status: 200, headers: { 'Content-Type': 'text/html' } }))
      }
      if (hijackDeleteHtml && init?.method === 'DELETE') {
        return Promise.resolve(new Response('<!doctype html><html></html>', { status: 200, headers: { 'Content-Type': 'text/html' } }))
      }
      return server.fetch(input, init)
    }
    const a = createDevice(customFetch, { debounceMs: 60000 })
    await a.repo.putTransaction(makeTx('tx-h-1', '首笔', 100))
    const on = await a.sync.enableNew(SETUP_CODE)
    expect(on.enabled).toBe(true)

    await a.repo.putTransaction(makeTx('tx-h-2', '新增', 200))
    hijackPutHtml = true
    const failedPut = await a.sync.syncNow()
    expect(failedPut.phase).toBe('error')
    expect(failedPut.pendingChanges).toBe(true)
    hijackPutHtml = false

    hijackDeleteHtml = true
    const failedDel = await a.sync.deleteCloudAndDisconnect()
    expect(failedDel.enabled).toBe(true)
    expect(failedDel.phase).toBe('error')
    hijackDeleteHtml = false

    const local404 = createDevice(() => Promise.resolve(new Response(JSON.stringify({ error: { message: '接口不存在' } }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' }
    })))
    const joined = await local404.sync.connectExisting(on.syncCode!)
    expect(joined.enabled).toBe(false)
    expect(joined.error).toContain('没有可用的云同步接口')
  })

  it('S1-S5: 1.5s 防抖 + cache no-store + 启动早写不丢 + localEpoch 变更重试 + 同步摘要计数', async () => {
    expect(DEFAULT_DEBOUNCE_MS).toBe(1_500)
    const server = createServer()
    const caches: Array<RequestCache | undefined> = []
    const trackingFetch: typeof globalThis.fetch = async (input, init) => {
      caches.push(init?.cache)
      return server.fetch(input, init)
    }

    // 空库注册摘要：cloudEmpty=true, remoteTxCount=0
    const a = createDevice(trackingFetch, { debounceMs: 60_000 })
    const enabled = await a.sync.enableNew(SETUP_CODE)
    expect(enabled.lastSyncSummary).toMatchObject({
      remoteTxCount: 0,
      remoteJournalCount: 0,
      cloudEmpty: true,
      uploaded: true,
      revision: 1
    })
    expect(caches.every((c) => c === 'no-store')).toBe(true)

    // S2: 启动未调用 init() 时早写仍通过 schedule() 持久化 pendingUpload
    const cold = new CloudSyncClient({
      repository: a.repo,
      fetch: trackingFetch,
      endpoint: 'https://rishi-ledger.example/api/ledger',
      isOnline: () => false,
      debounceMs: 60_000
    })
    try {
      await a.repo.putTransaction(makeTx('tx-early', '启动早写', Date.now()))
      await delay(30)
      const saved = await a.repo.getMeta<{ pendingUpload: boolean }>('cloudSync')
      expect(saved?.pendingUpload).toBe(true)
    } finally {
      cold.dispose()
    }

    // 上传后第二台拉取，应拿到 pulledCount=1 且 cloudEmpty=false
    const uploaded = await a.sync.syncNow()
    expect(uploaded.lastSyncSummary).toMatchObject({
      remoteTxCount: 1,
      uploaded: true,
      cloudEmpty: false
    })

    // S3: 同步中另一标签推进 localEpoch 但 syncCode 仍在时，刷新 epoch 并重试而不是伪报已同步
    let shiftedOnce = false
    const otherRepo = new LedgerRepository(a.database, new UndoStack())
    const shiftingFetch: typeof globalThis.fetch = async (input, init) => {
      const res = await server.fetch(input, init)
      if (!shiftedOnce && (!init?.method || init.method === 'GET')) {
        shiftedOnce = true
        const saved = await otherRepo.getMeta('cloudSync')
        await otherRepo.clearLedger({ mode: 'local' })
        await otherRepo.commitCloudConnection({ key: 'cloudSync', value: saved, updatedAt: Date.now() })
      }
      return res
    }
    const aShift = new CloudSyncClient({
      repository: a.repo,
      fetch: shiftingFetch,
      endpoint: 'https://rishi-ledger.example/api/ledger',
      debounceMs: 60_000
    })
    try {
      await aShift.init()
      expect(shiftedOnce).toBe(true)
      expect(aShift.getState().phase).toBe('idle')
      expect(liveTxIds(await a.repo.snapshot())).toEqual(['tx-early'])
    } finally {
      aShift.dispose()
    }

    const b = createDevice(trackingFetch, { debounceMs: 60_000 })
    const joined = await b.sync.connectExisting(enabled.syncCode!)
    expect(joined.lastSyncSummary).toMatchObject({
      remoteTxCount: 1,
      pulledCount: 1,
      cloudEmpty: false,
      uploaded: false
    })
  })

  it('响应头到达后正文读取挂起仍按全流程硬超时取消 reader', async () => {
    const server = createServer()
    let hangBody = false
    let cancelled = false
    const fetchFn: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(String(input), init)
      if (hangBody && req.method === 'GET') {
        const body = new ReadableStream<Uint8Array>({
          pull() {
            return new Promise(() => {})
          },
          cancel() {
            cancelled = true
          }
        })
        return new Response(body, {
          status: 200,
          headers: { 'Content-Type': 'application/octet-stream', ETag: '"2"' }
        })
      }
      return server.fetch(req)
    }
    const a = createDevice(fetchFn, { debounceMs: 60000, timeoutMs: 40 })
    expect((await a.sync.enableNew(SETUP_CODE)).enabled).toBe(true)
    hangBody = true
    const state = await a.sync.syncNow()
    expect(state).toMatchObject({ enabled: true, phase: 'offline' })
    expect(state.statusText).toContain('超时')
    expect(cancelled).toBe(true)
  })

  it('whenReady 只等本地配置，启动期网络失败仍保持 enabled', async () => {
    const server = createServer()
    const a = createDevice(server.fetch, { debounceMs: 60000 })
    await a.sync.enableNew(SETUP_CODE)
    const cold = new CloudSyncClient({
      repository: a.repo,
      fetch: (_input, init) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
      }),
      endpoint: 'https://rishi-ledger.example/api/ledger',
      debounceMs: 60000,
      timeoutMs: 80
    })
    cleanup.push(async () => cold.dispose())
    let startupSettled = false
    const startup = cold.init().then(state => {
      startupSettled = true
      return state
    })
    await cold.whenReady()
    expect(startupSettled).toBe(false)
    expect(cold.getState().enabled).toBe(true)
    const settled = await startup
    expect(settled.enabled).toBe(true)
    expect(settled.phase).toBe('offline')
  })

  it('connectAccount 在配置已提交后抛错也不停留在 syncing', async () => {
    const server = createServer()
    const source = createDevice(server.fetch, { debounceMs: 60000 })
    const enabled = await source.sync.enableNew(SETUP_CODE)
    const target = createDevice(server.fetch, { debounceMs: 60000 })
    const commit = target.repo.commitCloudConnection.bind(target.repo)
    vi.spyOn(target.repo, 'commitCloudConnection').mockImplementationOnce(async (...args) => {
      const local = await commit(...args)
      return { ...local, meta: undefined } as never
    })
    await expect(target.sync.connectAccount(enabled.syncCode!)).rejects.toThrow()
    expect(target.sync.getState().enabled).toBe(true)
    expect(target.sync.getState().phase).not.toBe('syncing')
  })

  it('doSync 在 localEpoch 或失败落盘抛错时也会退出 syncing', async () => {
    const server = createServer()
    const a = createDevice(server.fetch, { debounceMs: 60000 })
    await a.sync.enableNew(SETUP_CODE)
    vi.spyOn(a.repo, 'localEpoch').mockRejectedValueOnce(new Error('epoch unavailable'))
    const epochFailed = await a.sync.syncNow()
    expect(epochFailed.enabled).toBe(true)
    expect(epochFailed.phase).toBe('error')

    let offline = false
    const b = createDevice(async (input, init) => {
      if (offline) throw new TypeError('offline')
      return server.fetch(input, init)
    }, { debounceMs: 60000 })
    await b.sync.enableNew(SETUP_CODE)
    offline = true
    vi.spyOn(b.repo, 'updateCloudConnection').mockRejectedValueOnce(new Error('disk full'))
    const persistFailed = await b.sync.syncNow()
    expect(persistFailed.enabled).toBe(true)
    expect(persistFailed.phase).toBe('error')
    expect(persistFailed.error).toContain('未能保存待同步状态')
  })

  it('PUT 成功响应缺少有效 ETag 时返回 502，不伪报已同步', async () => {
    const server = createServer()
    let stripEtag = false
    const a = createDevice(async (input, init) => {
      const req = input instanceof Request ? input : new Request(String(input), init)
      const response = await server.fetch(req)
      if (stripEtag && req.method === 'PUT') {
        const headers = new Headers(response.headers)
        headers.delete('ETag')
        return new Response(response.body, { status: response.status, headers })
      }
      return response
    }, { debounceMs: 60000 })
    expect((await a.sync.enableNew(SETUP_CODE)).revision).toBe(1)
    await a.repo.putTransaction(makeTx('tx-no-etag', '缺版本号', Date.now()))
    stripEtag = true
    const state = await a.sync.syncNow()
    expect(state).toMatchObject({
      enabled: true,
      phase: 'error',
      statusText: '服务器未返回有效版本号，请稍后重试'
    })
    expect(state.revision).toBe(1)
  })

  it('删除云端带当前版本号，412 时提示先同步确认', async () => {
    const server = createServer()
    const sentIfMatch: Array<string | null> = []
    const a = createDevice(async (input, init) => {
      const req = input instanceof Request ? input : new Request(String(input), init)
      if (req.method === 'DELETE') sentIfMatch.push(req.headers.get('If-Match'))
      return server.fetch(req)
    }, { debounceMs: 60000 })
    const b = createDevice(server.fetch, { debounceMs: 60000 })
    const enabled = await a.sync.enableNew(SETUP_CODE)
    await b.sync.connectExisting(enabled.syncCode!)
    await b.repo.putTransaction(makeTx('tx-b-delete', '另一台新增', Date.now()))
    await b.sync.syncNow()

    const stale = await a.sync.deleteCloudAndDisconnect()
    expect(sentIfMatch).toEqual(['"1"'])
    expect(stale).toMatchObject({ enabled: true, phase: 'error' })
    expect(stale.error).toContain('请先同步确认后再删除')
    await a.sync.syncNow()
    const deleted = await a.sync.deleteCloudAndDisconnect()
    expect(sentIfMatch).toEqual(['"1"', '"2"'])
    expect(deleted.enabled).toBe(false)
  })

  it('连跑补同步最多等待 debounce 与 200ms 的较小值', async () => {
    const server = createServer()
    let releaseGet: (() => void) | undefined
    let blockGet = false
    const pausedFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(String(input), init)
      if (req.method === 'GET' && blockGet) {
        blockGet = false
        await new Promise<void>(resolve => {
          releaseGet = resolve
        })
      }
      return server.fetch(req)
    }
    const a = createDevice(pausedFetch, { debounceMs: 60000 })
    await a.sync.enableNew(SETUP_CODE)
    blockGet = true
    const timer = vi.spyOn(globalThis, 'setTimeout')
    const syncing = a.sync.syncNow()
    await vi.waitFor(() => expect(releaseGet).toBeTypeOf('function'))
    await a.repo.putTransaction(makeTx('tx-rerun', '同步中新增', Date.now()))
    releaseGet!()
    await syncing
    expect(timer.mock.calls.some(call => call[1] === 200)).toBe(true)
  })

  it('updateCloudConnection 不回退 lastSyncedAt', async () => {
    const server = createServer()
    const a = createDevice(server.fetch)
    const enabled = await a.sync.enableNew(SETUP_CODE)
    const code = enabled.syncCode!
    const saved = await a.repo.getMeta<{
      enabled: boolean
      syncCode: string
      revision: number | null
      lastSyncedAt: number | null
      pendingUpload: boolean
    }>('cloudSync')
    const latest = saved!.lastSyncedAt!
    const older = { ...saved!, lastSyncedAt: latest - 5000 }
    await a.repo.updateCloudConnection(code, older)
    expect((await a.repo.getMeta<typeof older>('cloudSync'))?.lastSyncedAt).toBe(latest)
    const newer = { ...saved!, lastSyncedAt: latest + 5000 }
    await a.repo.updateCloudConnection(code, newer)
    expect((await a.repo.getMeta<typeof newer>('cloudSync'))?.lastSyncedAt).toBe(latest + 5000)
  })
})
