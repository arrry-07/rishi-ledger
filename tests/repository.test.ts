import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { exportLedgerZip, importLedgerZip, serializeLedger, withoutSecrets } from '../src/domain/sync/archiveZip'
import { decodeQrChunks, encodeQrChunks } from '../src/domain/sync/qrTransfer'
import { prepareCloudSnapshot } from '../src/domain/sync/cloudCrypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LedgerRepository, snapshotEpoch, snapshotSyncCode, UndoStack } from '../src/db/repository'
import { bindDirectoryAndSync } from '../src/domain/sync/fileSystemSync'
import { FolioDB } from '../src/db/schema'
import { netWorthCents } from '../src/domain/money'
import { createDemoLedger } from '../src/db/demoSeed'
import { createReviewSession, editReviewRow, extractFile, sessionToCommitPayload } from '../src/domain/import'
import { accountFor, buildIndex, categoryFor, flow, linkedTransactions, net } from '../src/lib/ledger'
import { addDays, todayISO } from '../src/lib/date'
import { CATEGORY_COLORS, CATEGORY_ICONS } from '../src/lib/categoryLook'
import { mergeLedgers } from '../src/domain/sync/mergeEngine'
import { pendingDates, planRecurring } from '../src/domain/recurring/scheduler'
import type { Account, Category, JournalEntry, LedgerSnapshot, MediaAsset, RecurringRule, SavingsGoal, Transaction } from '../src/domain/types'

const empty = (): LedgerSnapshot => ({
  accounts: [],
  categories: [],
  transactions: [],
  journalEntries: [],
  assets: [],
  recurringRules: [],
  savingsGoals: [],
  meta: []
})

const makeTx = (id: string, note: string, updatedAt = 100, deletedAt: number | null = null): Transaction => ({
  id,
  date: '2026-12-20',
  time: '12:00',
  type: 'expense',
  amountCents: 1200,
  categoryId: 'cat-food',
  accountId: 'account-wechat',
  note,
  tags: [],
  worthy: false,
  source: 'manual',
  updatedAt,
  deletedAt
})

const makeJournal = (id: string, title: string, updatedAt = 100, deletedAt: number | null = null): JournalEntry => ({
  id,
  date: '2026-12-20',
  title,
  body: title,
  tags: [],
  assetIds: [],
  linkedTxIds: [],
  highlight: false,
  updatedAt,
  deletedAt
})

const makeAccount = (id: string, name: string, updatedAt = 100, deletedAt: number | null = null): Account => ({
  id,
  name,
  kind: 'bank',
  initialBalanceCents: 5000,
  includeInNetWorth: true,
  sortOrder: 1,
  updatedAt,
  deletedAt
})

const makeCategory = (id: string, name: string, updatedAt = 100, deletedAt: number | null = null): Category => ({
  id,
  name,
  flow: 'expense',
  icon: '',
  colorToken: 'stone',
  monthlyBudgetCents: 50000,
  sortOrder: 1,
  updatedAt,
  deletedAt
})

const makeRule = (id: string, title: string, updatedAt = 100, deletedAt: number | null = null): RecurringRule => ({
  id,
  title,
  type: 'expense',
  amountCents: 3000,
  categoryId: 'cat-food',
  accountId: 'account-wechat',
  cadence: 'monthly',
  dayOfPeriod: 1,
  autoPost: false,
  enabled: true,
  lastTriggeredDate: null,
  updatedAt,
  deletedAt
})

const makeGoal = (id: string, patch: Partial<SavingsGoal> = {}): SavingsGoal => ({
  id,
  name: '降噪耳机',
  targetCents: 100_000,
  currentCents: 5_000,
  deadline: '2026-12-30',
  deposits: [{ id: 'dep-base', date: '2026-12-19', amountCents: 5_000 }],
  updatedAt: 100,
  deletedAt: null,
  ...patch
})

const makeAsset = (id: string, sha256: string, updatedAt = 100, deletedAt: number | null = null): MediaAsset => {
  const blob = new Blob([`img-${id}`], { type: 'image/webp' })
  return {
    id,
    sha256,
    mimeType: 'image/webp',
    blob,
    thumbBlob: blob,
    width: 10,
    height: 10,
    sizeBytes: blob.size,
    createdAt: updatedAt,
    updatedAt,
    deletedAt
  }
}

describe('LedgerRepository 同步边界', () => {
  let database: FolioDB
  let stack: UndoStack
  let repo: LedgerRepository
  let dbCounter = 0

  it.each([true, false])('另一台跳过一期后撤销本机改金额，保留处理进度（旧规则 %s）', async legacy => {
    await repo.ensureBasics()
    const day = '2026-12-01'
    const rule = { ...makeRule('r', '餐费', new Date('2026-11-20T12:00:00').getTime()), ...(!legacy && { startDate: '2026-11-20' }) }
    await repo.putRecurringRule(rule)
    const edited = await repo.editRecurringRule('r', { amountCents: 6800 }, day)
    const remote = { ...edited, startDate: edited.startDate ?? day, lastTriggeredDate: day, updatedAt: edited.updatedAt + 1 }
    await repo.mergeSnapshot({ recurringRules: [remote] }, { recordUndo: false })
    expect(await stack.undo(stack.peek()!)).toBe(true)
    const [restored] = (await repo.snapshot()).recurringRules
    expect(restored).toMatchObject({ amountCents: 3000, startDate: remote.startDate, lastTriggeredDate: day })
    expect(restored.updatedAt).toBeGreaterThan(remote.updatedAt)
    expect(pendingDates(restored, day)).toEqual([])
  })

  it('另一台也改了金额时撤销返回失败，不覆盖同步也不发成功通知', async () => {
    await repo.ensureBasics()
    await repo.putRecurringRule(makeRule('r', '餐费'))
    const edited = await repo.editRecurringRule('r', { amountCents: 6800 }, '2026-12-01')
    const remote = { ...edited, amountCents: 8300, lastTriggeredDate: '2026-12-01', updatedAt: edited.updatedAt + 1 }
    await repo.mergeSnapshot({ recurringRules: [remote] }, { recordUndo: false })
    const changed = vi.fn()
    repo.onChange(changed)
    const action = stack.peek()!
    expect(await stack.undo(action)).toBe(false)
    expect(stack.peek()).not.toBe(action)
    expect(changed).not.toHaveBeenCalled()
    expect((await repo.snapshot()).recurringRules).toEqual([remote])
  })

  it('无起始日的旧规则暂停再撤销，漏期仍先问', async () => {
    const today = todayISO()
    const start = addDays(today, -2)
    const rule = { ...makeRule('r', '早餐', new Date(start + 'T12:00:00').getTime()), cadence: 'daily' as const, autoPost: true }
    await repo.putRecurringRule(rule)
    await repo.putRecurringRule({ ...rule, enabled: false, updatedAt: Date.now() })
    expect(await stack.undo(stack.peek()!)).toBe(true)
    const [restored] = (await repo.snapshot()).recurringRules
    expect(planRecurring([restored], today, 'ready')).toEqual({ post: [], ask: [{ rule: restored, dates: [start, addDays(start, 1), today] }] })
  })

  it.each(['enable', 'edit'] as const)('无起始日的旧规则暂停再%s，连撤两次保留漏期且仍先问', async nextAction => {
    await repo.ensureBasics()
    const today = todayISO()
    const start = addDays(today, -2)
    const rule = { ...makeRule('r', '早餐', new Date(start + 'T12:00:00').getTime()), cadence: 'daily' as const, autoPost: true }
    await repo.putRecurringRule(rule)
    await repo.putRecurringRule({ ...rule, enabled: false, updatedAt: Date.now() })
    const paused = (await repo.snapshot()).recurringRules[0]
    if (nextAction === 'enable') await repo.putRecurringRule({ ...paused, enabled: true, updatedAt: Date.now() })
    else await repo.editRecurringRule('r', { amountCents: 6800 }, today)
    expect(await stack.pop()).toBeTruthy()
    expect(await stack.pop()).toBeTruthy()
    const [restored] = (await repo.snapshot()).recurringRules
    expect(restored).toMatchObject({ enabled: true, amountCents: 3000 })
    expect(restored.startDate).toBeUndefined()
    expect(planRecurring([restored], today, 'ready')).toEqual({ post: [], ask: [{ rule: restored, dates: [start, addDays(start, 1), today] }] })
  })

  it('无起始日的旧规则删除再撤销，保留漏期且仍先问', async () => {
    const today = todayISO()
    const start = addDays(today, -2)
    const rule = { ...makeRule('r', '早餐', new Date(start + 'T12:00:00').getTime()), cadence: 'daily' as const, autoPost: true }
    await repo.putRecurringRule(rule)
    await repo.softDeleteRecurringRule('r')
    expect(await stack.pop()).toBeTruthy()
    const [restored] = (await repo.snapshot()).recurringRules
    expect(restored.deletedAt).toBeNull()
    expect(restored.startDate).toBeUndefined()
    expect(planRecurring([restored], today, 'ready')).toEqual({ post: [], ask: [{ rule: restored, dates: [start, addDays(start, 1), today] }] })
  })

  it('同步后键顺序变化且缺少 undefined 键，撤销仍成功', async () => {
    await repo.ensureBasics()
    const day = '2026-12-01'
    const rule = { ...makeRule('r', '餐费', new Date('2026-11-20T12:00:00').getTime()), startDate: undefined }
    await repo.putRecurringRule(rule)
    const edited = await repo.editRecurringRule('r', { amountCents: 6800 }, day)
    const entries = Object.entries(edited).filter(([, value]) => value !== undefined).reverse()
    const synced = { ...Object.fromEntries(entries), updatedAt: edited.updatedAt + 1 } as RecurringRule
    await repo.mergeSnapshot({ recurringRules: [synced] }, { recordUndo: false })
    expect(await stack.undo(stack.peek()!)).toBe(true)
    expect((await repo.snapshot()).recurringRules[0].amountCents).toBe(3000)
  })

  it('从旧备份读名字时忽略首尾空白，恢复后再合并旧墓碑仍在用', async () => {
    await repo.ensureBasics()
    const account = makeAccount('a', ' 私房钱 ')
    const cat = makeCategory('c', ' 宠物 ')
    await repo.mergeSnapshot({ accounts: [account], categories: [cat] })
    const old = await repo.snapshot()
    expect(categoryFor(old.categories, '宠物').id).toBe('c')
    expect(accountFor(old.accounts, ' 私房钱').id).toBe('a')
    await repo.disableAccount('a')
    await repo.removeCategory('c')
    const backup = await repo.snapshot()
    await repo.restoreAccount('a')
    await repo.restoreCategory('c')
    await repo.mergeSnapshot(backup)
    const ix = buildIndex(await repo.snapshot())
    expect(ix.account('a')).toMatchObject({ name: '私房钱', deletedAt: null })
    expect(ix.category('c')).toMatchObject({ name: '宠物', deletedAt: null })
  })

  it('记事完整勾选跨日保留、转移、解除，和照片正文只撤销一次', async () => {
    const j = { ...makeJournal('j', '旧标题'), linkedTxIds: ['wrong'] }
    await repo.putBatch([
      { ...makeTx('cross', '跨日'), date: '2026-12-19', linkedJournalId: 'j' },
      { ...makeTx('move', '转入'), linkedJournalId: 'other' },
      { ...makeTx('drop', '解除'), linkedJournalId: 'j' },
      { ...makeTx('deleted', '已删', 200, 200), linkedJournalId: 'j' }
    ], [j, makeJournal('other', '另一条')], 'batch')
    stack.clear()
    const ids = async () => linkedTransactions((await repo.snapshot()).transactions, 'j').map(row => row.id)
    expect(await ids()).toEqual(['cross', 'drop'])
    await repo.saveJournal({ id: 'j', changes: { title: '新标题' } }, [makeAsset('pic', 'pic')], [], ['cross', 'move'])
    expect(await ids()).toEqual(['cross', 'move'])
    const applied = await repo.snapshot()
    expect(applied.transactions.find(row => row.id === 'cross')?.updatedAt).toBe(100)
    expect(applied.journalEntries[0]).toMatchObject({ title: '新标题', assetIds: ['pic'] })
    await stack.pop()
    expect(stack.peek()).toBeUndefined()
    const undone = await repo.snapshot()
    expect(await ids()).toEqual(['cross', 'drop'])
    expect(undone.journalEntries[0]).toMatchObject({ title: '旧标题', assetIds: [] })
    expect(undone.assets[0].deletedAt).toBeTruthy()
    expect(mergeLedgers(applied, undone).snapshot.transactions.find(row => row.id === 'move')?.linkedJournalId).toBe('other')
    await repo.saveJournal({ id: 'j', changes: {} }, [], [], [])
    expect(await ids()).toEqual([])
  })

  it('账目侧允许解关联，保留跨日关联，删除记事再恢复不丢关联', async () => {
    await repo.putBatch([makeTx('tx', '账')], [makeJournal('j', '记事')], 'b')
    await repo.saveTransaction({ id: 'tx', changes: { linkedJournalId: 'j' } })
    await repo.saveTransaction({ id: 'tx', changes: { date: '2026-12-21' } })
    await repo.softDeleteJournal('j')
    expect(buildIndex(await repo.snapshot()).journalFor('tx')).toBeUndefined()
    await repo.restoreDeleted({ transactions: [], journals: ['j'] })
    expect(buildIndex(await repo.snapshot()).journalFor('tx')?.title).toBe('记事')
    await repo.saveTransaction({ id: 'tx', changes: { linkedJournalId: undefined } })
    expect((await repo.snapshot()).transactions[0].linkedJournalId).toBeUndefined()
    await expect(repo.saveTransaction({ id: 'tx', changes: { linkedJournalId: 'j' } })).rejects.toMatchObject({ code: 'invalid_link' })
    await stack.pop()
    expect(buildIndex(await repo.snapshot()).journalFor('tx')?.id).toBe('j')
  })

  it('新关联必须同日且存在，失败不写正文、照片或撤销', async () => {
    await repo.putBatch([makeTx('a', '账'), { ...makeTx('b', '隔天'), date: '2026-12-21' }], [makeJournal('j', '旧')], 'b')
    stack.clear()
    for (const id of ['missing', 'b']) {
      await expect(repo.saveJournal({ id: 'j', changes: { title: '新' } }, [makeAsset('pic', 'pic')], [], ['a', id])).rejects.toMatchObject({ code: 'invalid_link' })
    }
    const result = await repo.snapshot()
    expect(result.journalEntries[0].title).toBe('旧')
    expect(result.assets).toEqual([])
    expect(result.transactions[0].linkedJournalId).toBeUndefined()
    expect(stack.peek()).toBeUndefined()
  })

  it('旧规则日期为空只改名称不新增到期日，改到非法日期则拒绝', async () => {
    await repo.ensureBasics()
    await repo.putRecurringRule({ ...makeRule('r', '未设置'), cadence: 'daily', dayOfPeriod: null })
    const edited = await repo.editRecurringRule('r', { title: '保留' }, '2026-12-20')
    expect(pendingDates(edited, '2026-12-20')).toEqual([])
    await expect(repo.editRecurringRule('r', { cadence: 'weekly', dayOfPeriod: 8 }, '2026-12-20')).rejects.toMatchObject({ code: 'invalid_day' })
  })

  it('暂停后分类删掉、账户停用，旧表单不得重新启用，预算不得恢复分类', async () => {
    await repo.ensureBasics()
    const rule = makeRule('r', '饭卡')
    await repo.putRecurringRule({ ...rule, enabled: false })
    const cat = buildIndex(await repo.snapshot()).category('cat-food')!
    await repo.removeCategory('cat-food')
    await expect(repo.putCategory({ ...cat, monthlyBudgetCents: 800 })).rejects.toMatchObject({ code: 'inactive_category' })
    await expect(repo.putRecurringRule(rule)).rejects.toMatchObject({ code: 'inactive_category' })
    await repo.disableAccount('account-wechat')
    await expect(repo.editRecurringRule('r', { categoryId: 'cat-other' }, '2026-12-20')).rejects.toMatchObject({ code: 'inactive_account' })
  })

  it.each([
    ['从未处理', '2026-10-15', null, ['2026-11-01', '2026-12-01']],
    ['已经处理', '2026-12-18', '2026-11-01', ['2026-12-01']],
    ['时钟偏快', '2027-01-13', null, ['2026-12-01']]
  ] as const)('旧规则%s，编辑和撤销都保留漏期且仍先问', async (_, changed, lastTriggeredDate, dates) => {
    await repo.ensureBasics()
    const today = '2026-12-01'
    const rule = { ...makeRule('r', '餐费', new Date(changed + 'T12:00:00').getTime()), lastTriggeredDate, autoPost: true }
    await repo.putRecurringRule(rule)
    const check = async (title: string) => {
      const [row] = (await repo.snapshot()).recurringRules
      expect(row.title).toBe(title)
      expect(row.startDate).toBeUndefined()
      expect(pendingDates(row, today)).toEqual(dates)
      expect(planRecurring([row], '2026-12-02', 'ready').ask[0].dates).toEqual(dates)
    }
    await repo.editRecurringRule('r', { title: ' 饭卡 ', amountCents: 600 }, today)
    await check('饭卡')
    await repo.editRecurringRule('r', { cadence: 'daily', dayOfPeriod: 1 }, today)
    await stack.pop()
    await check('饭卡')
    await stack.pop()
    await check('餐费')
  })

  it('改日期今天起算，已处理的今天不重复，旧提示不能追记或跳过之前的期数', async () => {
    await repo.ensureBasics()
    const today = '2026-12-20'
    const old = { ...makeRule('a', '饭卡'), startDate: '2026-10-01' }
    await repo.putRecurringRule(old)
    const rule = await repo.editRecurringRule('a', { dayOfPeriod: 20 }, today)
    expect(pendingDates(rule, today)).toEqual([today])
    await repo.skipRecurringRule(old, '2026-12-01')
    expect((await repo.snapshot()).recurringRules[0]).toEqual(rule)
    await repo.skipRecurringRule(rule, today)
    const daily = await repo.editRecurringRule('a', { cadence: 'daily', dayOfPeriod: 1 }, today)
    expect(pendingDates(daily, '2026-12-21')).toEqual(['2026-12-21'])
    await stack.pop()
    expect(pendingDates((await repo.snapshot()).recurringRules[0], today)).toEqual([])
  })

  it('只改内容时已入账不变，旧提示补记也用新内容，撤销还原旧规则', async () => {
    await repo.ensureBasics()
    const old = { ...makeRule('a', '饭卡'), startDate: '2026-10-01' }
    await repo.putRecurringRule(old)
    const post = (date: string) => repo.postRecurringRule(old, { ...makeTx('x', '饭卡'), source: 'recurring', date }, date)
    await post('2026-10-01')
    const first = (await repo.snapshot()).transactions[0]
    const edited = await repo.editRecurringRule('a', {
      title: '助学', type: 'income', categoryId: 'cat-income', accountId: 'account-bank', amountCents: 9800, autoPost: true
    }, '2026-12-20')
    expect(pendingDates(edited, '2026-12-20')).toEqual(['2026-11-01', '2026-12-01'])
    expect(await post('2026-11-01')).toBe(true)
    const book = await repo.snapshot()
    expect(book.transactions[0]).toEqual(first)
    expect(book.transactions[1]).toMatchObject({ note: '助学', amountCents: 9800, type: 'income', categoryId: 'cat-income', accountId: 'account-bank' })
    await stack.pop()
    await stack.pop()
    expect((await repo.snapshot()).recurringRules[0].title).toBe('饭卡')
  })

  it('自定义分类跨收支去重，删除后仅历史可见，再添加同方向恢复原外观和预算', async () => {
    await repo.ensureBasics()
    expect(CATEGORY_COLORS).toHaveLength(8)
    expect(CATEGORY_ICONS).toContain('food')
    const input = { name: ' 夜宵 ', flow: 'expense' as const, icon: 'food', colorToken: 'fun' }
    const cat = await repo.addCategory(input)
    await expect(repo.addCategory({ ...input, flow: 'income' })).rejects.toMatchObject({ code: 'duplicate_name' })
    await repo.putCategory({ ...cat, monthlyBudgetCents: 1500 })
    await repo.removeCategory(cat.id)
    const ix = buildIndex(await repo.snapshot())
    expect(ix.categories.some(row => row.id === cat.id)).toBe(false)
    expect(ix.budgetCents).toBe(0)
    expect(ix.category(cat.id)?.name).toBe('夜宵')
    expect(ix.badge(cat.id)).toEqual({ icon: 'food', color: 'var(--c-fun)' })
    expect(ix.badge('cat-food')).toEqual({ icon: 'food', color: 'var(--c-food)' })
    const income = await repo.addCategory({ ...input, flow: 'income' })
    expect(income.id).not.toBe(cat.id)
    await expect(repo.restoreCategory(cat.id)).rejects.toMatchObject({ code: 'duplicate_name' })
    await stack.pop()
    expect(await repo.addCategory({ ...input, icon: 'fun' })).toMatchObject({ id: cat.id, icon: 'food', monthlyBudgetCents: 1500 })
    await stack.pop()
    expect((await repo.restoreCategory(cat.id)).deletedAt).toBeNull()
  })

  it('保留兜底和转账，未知外观回退，只有启用中的固定收支阻止操作', async () => {
    await repo.ensureBasics()
    for (const id of ['cat-other', 'cat-other-income', 'cat-transfer']) {
      await expect(repo.removeCategory(id)).rejects.toMatchObject({ code: 'protected_category' })
    }
    await repo.mergeSnapshot({
      categories: [makeCategory('unknown', '未知')],
      recurringRules: [makeRule('a', '饭卡'), makeRule('b', '外卖'), { ...makeRule('c', '暂停'), enabled: false }, makeRule('d', '已删', 100, 100)]
    })
    const ix = buildIndex(await repo.snapshot())
    expect(ix.badge('unknown')).toEqual(ix.badge('cat-other'))
    const error = { code: 'in_use', ruleNames: ['饭卡', '外卖'] }
    await expect(repo.removeCategory('cat-food')).rejects.toMatchObject(error)
    await expect(repo.disableAccount('account-wechat')).rejects.toMatchObject(error)
    await repo.softDeleteRecurringRule('a')
    await repo.softDeleteRecurringRule('b')
    await repo.removeCategory('cat-food')
    await repo.disableAccount('account-wechat')
  })

  it('按实际余额校准，转账另一端停用仍入账，恢复沿用原账户', async () => {
    const a = await repo.addAccount({ name: ' 信用卡 ', kind: 'bank' })
    const b = await repo.addAccount({ name: '钱包', kind: 'cash' })
    const tx = { ...makeTx('transfer', '转入'), type: 'transfer' as const, accountId: a.id, targetAccountId: b.id }
    await repo.putTransaction(tx)
    await repo.disableAccount(a.id)
    const disabled = await repo.snapshot()
    expect(netWorthCents(disabled.accounts, disabled.transactions)).toBe(1200)
    expect(buildIndex(disabled).account(a.id)?.name).toBe('信用卡')
    await repo.editAccount(b.id, { actualBalanceCents: -900, kind: 'other', name: ' 零钱 ' })
    const edited = await repo.snapshot()
    expect(buildIndex(edited).accounts).toMatchObject([{ name: '零钱', kind: 'other', initialBalanceCents: -2100 }])
    expect(edited.transactions).toEqual(disabled.transactions)
    await stack.pop()
    expect(netWorthCents((await repo.snapshot()).accounts, [tx])).toBe(1200)
    expect((await repo.addAccount({ name: '信用卡', kind: 'other' })).id).toBe(a.id)
    await stack.pop()
    expect(buildIndex(await repo.snapshot()).accounts).toHaveLength(1)
    await repo.restoreAccount(a.id)
    expect(netWorthCents((await repo.snapshot()).accounts, [tx])).toBe(0)
  })

  it('账户校验在同一事务内，失败不进撤销栈', async () => {
    const a = await repo.addAccount({ name: '卡', kind: 'bank' })
    const undo = stack.peek()
    await expect(repo.disableAccount(a.id)).rejects.toMatchObject({ code: 'last_account' })
    await expect(repo.editAccount(a.id, { name: ' ' })).rejects.toMatchObject({ code: 'empty_name' })
    await expect(repo.addAccount({ name: ' 卡 ', kind: 'cash' })).rejects.toMatchObject({ code: 'duplicate_name' })
    expect(stack.peek()).toBe(undo)
    const b = await repo.addAccount({ name: '钱包', kind: 'cash' })
    await repo.disableAccount(a.id)
    await repo.editAccount(b.id, { name: '卡' })
    await expect(repo.restoreAccount(a.id)).rejects.toMatchObject({ code: 'duplicate_name' })
    await expect(repo.editAccount(a.id, { name: '旧卡' })).rejects.toMatchObject({ code: 'inactive_account' })
  })

  it('停用与改名并发时沿用整行合并，同时间停用胜出，撤销改名不复活', async () => {
    await repo.ensureBasics()
    const row = await repo.editAccount('account-bank', { name: '工资卡' })
    const renamed = await repo.snapshot()
    const disabled = { ...row, name: '银行卡', deletedAt: row.updatedAt }
    await repo.mergeSnapshot({ accounts: [disabled] }, { recordUndo: false })
    const merged = await repo.snapshot()
    expect(mergeLedgers(merged, renamed).snapshot.accounts).toEqual(merged.accounts)
    await stack.pop()
    expect(buildIndex(await repo.snapshot()).account(row.id)).toEqual(disabled)
  })

  it('本机清空后用同步码接入新账本，旧撤销按钮也失效', async () => {
    await repo.putTransaction(makeTx('old', '旧账'))
    await repo.clearLedger()
    const clear = stack.peek()!
    await repo.commitCloudConnection({ key: 'cloudSync', value: {}, updatedAt: 123 }, { transactions: [makeTx('new', '新账')] }, { ledgerId: 'new' })
    expect(await stack.undo(clear)).toBe(false)
    expect((await repo.snapshot()).transactions.map(row => row.id)).toEqual(['new'])
  })

  it('清演示时保留停用和删除的版本，旧备份不能复活', async () => {
    await repo.seedDemo()
    const old = await repo.snapshot()
    const stamp = old.accounts[0].updatedAt + 100
    await repo.mergeSnapshot({
      accounts: [{ ...old.accounts[0], deletedAt: stamp, updatedAt: stamp }],
      categories: [{ ...old.categories[0], deletedAt: stamp, updatedAt: stamp }]
    })
    await repo.commitCloudConnection({ key: 'cloudSync', value: {}, updatedAt: 123 }, old)
    const result = await repo.snapshot()
    expect(result.accounts[0].deletedAt).toBe(stamp)
    expect(result.categories[0].deletedAt).toBe(stamp)
  })

  it('入账事务写回另一种方式的未提交内容', async () => {
    const keep = { input: '晚餐', manual: { amount: '' } }
    const { epoch } = await repo.readDraft('today')
    expect(await repo.saveDraft('today', { ...keep, manual: { amount: '9' } }, epoch)).toBe(true)
    await repo.putBatch([makeTx('lunch', '午餐')], [], 'partial', [], { key: 'today', expectedEpoch: epoch, remaining: keep })
    expect((await database.drafts.get('today'))?.value).toEqual(keep)
  })

  it('保存编辑草稿时按最新记录增删图片，不删别人后来加的或共用的图', async () => {
    const images = ['shared', 'mine', 'later'].map((id) => makeAsset(id, id))
    await repo.saveJournal({ ...makeJournal('j', '新标题'), highlight: true, assetIds: ['shared', 'mine', 'later'] }, images)
    await repo.putTransaction({ ...makeTx('tx', '共享图片'), assetIds: ['shared'] })
    const { epoch } = await repo.readDraft('journal:j')
    await repo.saveJournal({ id: 'j', changes: { body: '修改正文' }, draftKey: 'journal:j', expectedEpoch: epoch }, [makeAsset('more', 'more')], ['mine', 'shared'])
    const result = await repo.snapshot()
    expect(result.journalEntries[0]).toMatchObject({ title: '新标题', body: '修改正文', highlight: true, assetIds: ['later', 'more'] })
    expect(result.assets.filter((asset) => asset.deletedAt).map((asset) => asset.id)).toEqual(['mine'])
  })

  it('演示替换只保留一次整账撤销，命令面板没有旧操作', async () => {
    await repo.putTransaction(makeTx('original', '原账'))
    await repo.seedDemo(true)
    expect(stack.peek()?.label).toBe('演示账本已载入')
    expect(stack.peekRecord()).toBeUndefined()
    await stack.pop()
    expect(await stack.pop()).toBeUndefined()
    expect((await repo.snapshot()).transactions.filter((item) => !item.deletedAt).map((item) => item.id)).toEqual(['original'])
  })

  it('入账事务同时移除已使用的草稿，其他入口不受影响', async () => {
    const { epoch } = await repo.readDraft('today')
    await database.drafts.bulkPut([{ key: 'today', value: '午饭' }, { key: 'compose', value: '晚饭' }])
    await repo.putBatch([makeTx('lunch', '午饭')], [], 'lunch', [], { key: 'today', expectedEpoch: epoch })
    expect(await database.drafts.toCollection().primaryKeys()).toEqual(['compose'])
  })

  it('找回后双向合并不再删除，未找回和过期墓碑不复活', async () => {
    const now = Date.now()
    const old = now - 31 * 86400000
    const stamp = now + 1000
    const before = { ...empty(), transactions: [makeTx('a', '午餐'), makeTx('b', '交通')], journalEntries: [makeJournal('j', '日落')] }
    const deleted = { ...empty(),
      transactions: [makeTx('a', '午餐', stamp, now), makeTx('b', '交通', now, now), makeTx('c', '过期', old, old)],
      journalEntries: [{ ...makeJournal('j', '日落', stamp, now), assetIds: ['photo'] }],
      assets: [makeAsset('photo', 'pic', stamp, now)]
    }
    await repo.mergeSnapshot(deleted)
    await repo.restoreDeleted({ transactions: ['a', 'c'], journals: ['j'] })
    const restored = await repo.snapshot()
    for (const book of [mergeLedgers(restored, deleted), mergeLedgers(deleted, restored)]) {
      const result = mergeLedgers(book.snapshot, before).snapshot
      expect(result.transactions.find((item) => item.id === 'a')?.deletedAt).toBeNull()
      expect(result.transactions.filter((item) => item.deletedAt).map((item) => item.id).sort()).toEqual(['b', 'c'])
      expect(result.journalEntries[0].updatedAt).toBeGreaterThan(stamp)
      expect(result.journalEntries[0].deletedAt).toBeNull()
      expect(result.assets[0].deletedAt).toBeNull()
    }
  })

  it('本机草稿和图片不进备份或同步，合并保留，清空移除', async () => {
    await database.drafts.put({ key: 'today', value: { input: '私有草稿', photos: [makeAsset('草稿图片', 'draft')] } })
    const book = await repo.snapshot()
    const zip = await importLedgerZip(await (await exportLedgerZip(book)).arrayBuffer())
    expect(serializeLedger(book)).not.toMatch(/草稿/)
    const qr = decodeQrChunks(encodeQrChunks(book))
    expect(JSON.stringify([book, zip, qr, prepareCloudSnapshot(book)])).not.toMatch(/草稿/)
    expect(book.assets).toHaveLength(0)
    await repo.mergeSnapshot(empty())
    expect(await database.drafts.get('today')).toBeDefined()
    await repo.clearLedger()
    expect(await database.drafts.count()).toBe(0)
  })

  beforeEach(async () => {
    dbCounter += 1
    database = new FolioDB(`folio-test-${Date.now()}-${dbCounter}`)
    stack = new UndoStack()
    repo = new LedgerRepository(database, stack)
    await repo.ready()
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    database.close()
    await database.delete()
  })

  it('并发合并时，合并期间新写入的账目、记事和心情不会丢失', async () => {
    await repo.putTransaction(makeTx('base', '原有账目', 10))
    const remote = empty()
    remote.transactions = [makeTx('remote-1', '远端账目', 20)]

    await Promise.all([
      repo.mergeSnapshot(remote, { recordUndo: false }),
      Promise.resolve().then(() => repo.putTransaction(makeTx('local-race', '并发新账目', 30))),
      Promise.resolve().then(() => repo.putJournal(makeJournal('j-race', '并发新记事', 31))),
      Promise.resolve().then(() => repo.patchDay('2026-12-20', { mood: 5, line: '并发心情' }))
    ])

    const snap = await repo.snapshot()
    expect(snap.transactions.map((item) => item.id).sort()).toEqual(['base', 'local-race', 'remote-1'])
    expect(snap.journalEntries.map((item) => item.id)).toContain('j-race')
    expect(snap.meta.find((item) => item.key === 'day:2026-12-20')?.value).toEqual({ mood: 5, line: '并发心情' })
  })

  it('自动合并（recordUndo: false）不占用也不挤掉用户的撤销栈', async () => {
    await repo.putTransaction(makeTx('user-tx', '用户刚记的一笔', 100), '用户账目已保存')
    expect(stack.peek()?.label).toBe('用户账目已保存')

    for (let i = 0; i < 12; i += 1) {
      await repo.mergeSnapshot({
        ...empty(),
        transactions: [makeTx(`remote-${i}`, `远端账目 ${i}`, 120 + i)]
      }, { recordUndo: false })
    }

    expect(stack.peek()?.label).toBe('用户账目已保存')
    const undone = await stack.pop()
    expect(undone?.label).toBe('用户账目已保存')

    const snap = await repo.snapshot()
    expect(snap.transactions.find((item) => item.id === 'user-tx')?.deletedAt).toBeTruthy()
    expect(snap.transactions.find((item) => item.id === 'remote-11')?.deletedAt).toBeNull()
  })

  it('手动合并默认压入撤销栈', async () => {
    await repo.mergeSnapshot({ ...empty(), transactions: [makeTx('r1', '手动恢复', 100)] })
    expect(stack.peek()?.label).toBe('同步合并已完成')
  })

  it('新增、编辑、软删交易后撤销（含同一毫秒），再合并旧远端都不会复活或被盖回', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-12-20T12:00:00.000Z').getTime())
    const now = Date.now()

    // 新增 -> 同步 -> 撤销 -> 合并远端
    await repo.putTransaction(makeTx('tx-new', '新账目', now))
    const syncedNew = await repo.snapshot()
    await stack.pop()
    await repo.mergeSnapshot(syncedNew, { recordUndo: false })
    expect((await repo.snapshot()).transactions.find((item) => item.id === 'tx-new')?.deletedAt).toBeTruthy()
    expect(mergeLedgers(syncedNew, await repo.snapshot()).snapshot.transactions.find((item) => item.id === 'tx-new')?.deletedAt).toBeTruthy()

    // 编辑 -> 同步 -> 撤销 -> 合并远端
    await repo.putTransaction(makeTx('tx-edit', '旧备注', now))
    await repo.putTransaction(makeTx('tx-edit', '新备注', now))
    const syncedEdit = await repo.snapshot()
    await stack.pop()
    await repo.mergeSnapshot(syncedEdit, { recordUndo: false })
    expect((await repo.snapshot()).transactions.find((item) => item.id === 'tx-edit')?.note).toBe('旧备注')
    expect(mergeLedgers(syncedEdit, await repo.snapshot()).snapshot.transactions.find((item) => item.id === 'tx-edit')?.note).toBe('旧备注')

    // 软删 -> 同步 -> 撤销 -> 合并远端
    await repo.softDeleteTransaction('tx-edit')
    const syncedDel = await repo.snapshot()
    await stack.pop()
    await repo.mergeSnapshot(syncedDel, { recordUndo: false })
    const restored = (await repo.snapshot()).transactions.find((item) => item.id === 'tx-edit')
    expect(restored?.deletedAt).toBeNull()
    expect(restored?.note).toBe('旧备注')
  })

  it('账户、分类、记事、固定收支、照片、批量写入与导入撤销后合并均不复活', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-12-20T12:00:00.000Z').getTime())
    const t = Date.now()

    await repo.putAccount(makeAccount('acc-1', '招行', t))
    const sAcc = await repo.snapshot()
    await stack.pop()
    await repo.mergeSnapshot(sAcc, { recordUndo: false })
    expect((await repo.snapshot()).accounts.find((item) => item.id === 'acc-1')?.deletedAt).toBeTruthy()

    await repo.putCategory(makeCategory('cat-1', '咖啡', t))
    const sCat = await repo.snapshot()
    await stack.pop()
    await repo.mergeSnapshot(sCat, { recordUndo: false })
    expect((await repo.snapshot()).categories.find((item) => item.id === 'cat-1')?.deletedAt).toBeTruthy()

    await repo.putJournal(makeJournal('j-1', '新记事', t))
    const sJ = await repo.snapshot()
    await stack.pop()
    await repo.mergeSnapshot(sJ, { recordUndo: false })
    expect((await repo.snapshot()).journalEntries.find((item) => item.id === 'j-1')?.deletedAt).toBeTruthy()

    await repo.putJournal(makeJournal('j-keep', '留下的记事', t))
    await repo.softDeleteJournal('j-keep')
    const sJDel = await repo.snapshot()
    await stack.pop()
    await repo.mergeSnapshot(sJDel, { recordUndo: false })
    expect((await repo.snapshot()).journalEntries.find((item) => item.id === 'j-keep')?.deletedAt).toBeNull()

    const rule = makeRule('rule-1', '房租', t)
    await repo.putRecurringRule(rule)
    const sRule = await repo.snapshot()
    await stack.pop()
    await repo.mergeSnapshot(sRule, { recordUndo: false })
    expect((await repo.snapshot()).recurringRules.find((item) => item.id === 'rule-1')?.deletedAt).toBeTruthy()

    await repo.putRecurringRule(rule)
    await repo.softDeleteRecurringRule('rule-1')
    const sRuleDel = await repo.snapshot()
    await stack.pop()
    await repo.mergeSnapshot(sRuleDel, { recordUndo: false })
    expect((await repo.snapshot()).recurringRules.find((item) => item.id === 'rule-1')?.deletedAt).toBeNull()

    await repo.postRecurringRule(rule, makeTx('tx-rec', '房租入账', t), '2026-12-20')
    const sPost = await repo.snapshot()
    await stack.pop()
    await repo.mergeSnapshot(sPost, { recordUndo: false })
    expect((await repo.snapshot()).transactions.find((item) => item.id === 'tx-rec')?.deletedAt).toBeTruthy()
    expect((await repo.snapshot()).recurringRules.find((item) => item.id === 'rule-1')!.lastTriggeredDate! < '2026-12-20').toBe(true)

    await repo.skipRecurringRule(rule, '2026-12-20')
    const sSkip = await repo.snapshot()
    await stack.pop()
    await repo.mergeSnapshot(sSkip, { recordUndo: false })
    expect((await repo.snapshot()).recurringRules.find((item) => item.id === 'rule-1')!.lastTriggeredDate! < '2026-12-20').toBe(true)

    const a1 = makeAsset('asset-1', 'sha-1', t)
    await repo.saveTransaction(makeTx('tx-photo', '带图', t), [a1], [])
    const sPhoto = await repo.snapshot()
    await stack.pop()
    await repo.mergeSnapshot(sPhoto, { recordUndo: false })
    expect((await repo.snapshot()).transactions.find((item) => item.id === 'tx-photo')?.deletedAt).toBeTruthy()
    expect((await repo.snapshot()).assets.find((item) => item.id === 'asset-1')?.deletedAt).toBeTruthy()

    const a2 = makeAsset('asset-2', 'sha-2', t)
    await repo.putAsset(a2)
    await repo.softDeleteAsset('asset-2')
    const sAssetDel = await repo.snapshot()
    await stack.pop()
    await repo.mergeSnapshot(sAssetDel, { recordUndo: false })
    expect((await repo.snapshot()).assets.find((item) => item.id === 'asset-2')?.deletedAt).toBeNull()

    const a3 = makeAsset('asset-3', 'sha-3', t)
    await repo.putBatch([makeTx('tx-b1', '批量1', t)], [makeJournal('j-b1', '批量记事', t)], 'b1', [a3])
    const sBatch = await repo.snapshot()
    await stack.pop()
    await repo.mergeSnapshot(sBatch, { recordUndo: false })
    const afterBatchUndo = await repo.snapshot()
    expect(afterBatchUndo.transactions.find((item) => item.id === 'tx-b1')?.deletedAt).toBeTruthy()
    expect(afterBatchUndo.journalEntries.find((item) => item.id === 'j-b1')?.deletedAt).toBeTruthy()
    expect(afterBatchUndo.assets.find((item) => item.id === 'asset-3')?.deletedAt).toBeTruthy()

    await repo.putBatch([makeTx('tx-imp', '导入1', t)], [], 'imp1')
    await repo.revertImportBatch('imp1')
    const sRevert = await repo.snapshot()
    await stack.pop()
    await repo.mergeSnapshot(sRevert, { recordUndo: false })
    expect((await repo.snapshot()).transactions.find((item) => item.id === 'tx-imp')?.deletedAt).toBeNull()
  })

  it('攒钱存入撤销留下墓碑，buyGoal 撤销不复活支出且目标重新打开', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-12-20T12:00:00.000Z').getTime())
    const t = Date.now()

    const goal = makeGoal('g1', { updatedAt: t })
    await repo.putSavingsGoal(goal)

    // 存入一笔 -> 同步 -> 撤销 -> 合并远端
    const withDeposit: SavingsGoal = {
      ...goal,
      currentCents: 7_000,
      deposits: [...goal.deposits, { id: 'dep-2', date: '2026-12-20', amountCents: 2_000 }],
      updatedAt: t
    }
    await repo.putSavingsGoal(withDeposit)
    const syncedDeposit = await repo.snapshot()
    await stack.pop()
    await repo.mergeSnapshot(syncedDeposit, { recordUndo: false })

    const afterUndoDeposit = (await repo.snapshot()).savingsGoals.find((item) => item.id === 'g1')!
    expect(afterUndoDeposit.currentCents).toBe(5_000)
    expect(afterUndoDeposit.deposits.find((item) => item.id === 'dep-2')?.deletedAt).toBeTruthy()

    // 并发：另一台设备在 dep-2 撤销后新增 dep-3，合并后 dep-2 保持墓碑、dep-3 保留
    const remoteConcurrent = empty()
    remoteConcurrent.savingsGoals = [{
      ...withDeposit,
      currentCents: 10_000,
      deposits: [...withDeposit.deposits, { id: 'dep-3', date: '2026-12-20', amountCents: 3_000, updatedAt: t + 50, deletedAt: null }],
      updatedAt: t + 50
    }]
    await repo.mergeSnapshot(remoteConcurrent, { recordUndo: false })
    const mergedGoal = (await repo.snapshot()).savingsGoals.find((item) => item.id === 'g1')!
    expect(mergedGoal.currentCents).toBe(8_000)
    expect(mergedGoal.deposits.find((item) => item.id === 'dep-2')?.deletedAt).toBeTruthy()
    expect(mergedGoal.deposits.find((item) => item.id === 'dep-3')?.deletedAt).toBeNull()

    // buyGoal -> 同步 -> 撤销 -> 合并远端
    const currentGoal = mergedGoal
    const buyTx = makeTx('tx-buy', '买下耳机', t + 60)
    await repo.buyGoal(currentGoal, buyTx)
    const syncedBuy = await repo.snapshot()
    await stack.pop()
    await repo.mergeSnapshot(syncedBuy, { recordUndo: false })
    const afterBuyUndo = await repo.snapshot()
    expect(afterBuyUndo.transactions.find((item) => item.id === 'tx-buy')?.deletedAt).toBeTruthy()
    expect(afterBuyUndo.savingsGoals.find((item) => item.id === 'g1')?.boughtAt).toBeUndefined()
  })

  it('每日心情与月预算撤销后合并旧远端不会复活或被盖回', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-12-20T12:00:00.000Z').getTime())

    await repo.patchDay('2026-12-20', { mood: 5, line: '开心' })
    const syncedDay1 = await repo.snapshot()
    await stack.pop()
    await repo.mergeSnapshot(syncedDay1, { recordUndo: false })
    expect((await repo.snapshot()).meta.find((item) => item.key === 'day:2026-12-20')?.value).toEqual({ mood: 0, line: '' })

    await repo.patchDay('2026-12-20', { mood: 3, line: '平常' })
    await repo.patchDay('2026-12-20', { mood: 1, line: '糟透了' })
    const syncedDay2 = await repo.snapshot()
    await stack.pop()
    await repo.mergeSnapshot(syncedDay2, { recordUndo: false })
    expect((await repo.snapshot()).meta.find((item) => item.key === 'day:2026-12-20')?.value).toEqual({ mood: 3, line: '平常' })

    await repo.setMeta('monthlyBudgetCents', 200_000)
    const syncedBudget1 = await repo.snapshot()
    await stack.pop()
    await repo.mergeSnapshot(syncedBudget1, { recordUndo: false })
    expect((await repo.snapshot()).meta.find((item) => item.key === 'monthlyBudgetCents')?.value).toBeNull()

    await repo.setMeta('monthlyBudgetCents', 150_000)
    await repo.setMeta('monthlyBudgetCents', 300_000)
    const syncedBudget2 = await repo.snapshot()
    await stack.pop()
    await repo.mergeSnapshot(syncedBudget2, { recordUndo: false })
    expect((await repo.snapshot()).meta.find((item) => item.key === 'monthlyBudgetCents')?.value).toBe(150_000)
  })

  it('手动 mergeSnapshot 撤销后，再合并旧远端不会让合并进来的记录复活', async () => {
    await repo.putTransaction(makeTx('local-only', '本地原本的', 100))
    const remote = empty()
    remote.transactions = [makeTx('from-remote', '远端合进来的', 200)]

    await repo.mergeSnapshot(remote)
    const syncedMerged = await repo.snapshot()
    await stack.pop()
    await repo.mergeSnapshot(syncedMerged, { recordUndo: false })

    const snap = await repo.snapshot()
    expect(snap.transactions.find((item) => item.id === 'local-only')?.deletedAt).toBeNull()
    expect(snap.transactions.find((item) => item.id === 'from-remote')?.deletedAt).toBeTruthy()
  })

  it('clearLedger({ mode: "tombstone" }) 清空后合并旧远端不会复活，且撤销清空后能恢复', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-12-20T12:00:00.000Z').getTime())
    const t = Date.now()

    await repo.putAccount({ ...makeAccount('account-wechat', '微信', t), kind: 'wechat', initialBalanceCents: 42000 })
    await repo.putAccount(makeAccount('acc-custom', '私房钱', t))
    await repo.putCategory({ ...makeCategory('cat-food', '餐饮', t), monthlyBudgetCents: 90000 })
    await repo.putCategory(makeCategory('cat-custom', '宠物', t))
    await repo.putTransaction(makeTx('tx-1', '午餐', t))
    await repo.putJournal(makeJournal('j-1', '散步', t))
    await repo.putAsset(makeAsset('a-1', 'sha-a1', t))
    await repo.putRecurringRule(makeRule('r-1', '话费', t))
    await repo.putSavingsGoal(makeGoal('g-1', { updatedAt: t }))
    await repo.patchDay('2026-12-20', { mood: 4, line: '不错' })
    await repo.setMeta('monthlyBudgetCents', 200_000)
    await repo.setMeta('aiConfig', { mode: 'rules', enabled: false })
    await repo.setMeta('pinAuth', { hash: 'fake-hash', salt: 'fake-salt' })

    const beforeClear = await repo.snapshot()
    await repo.clearLedger({ mode: 'tombstone' })

    const cleared = await repo.snapshot()
    expect(cleared.transactions.filter((item) => !item.deletedAt)).toHaveLength(0)
    expect(cleared.journalEntries.filter((item) => !item.deletedAt)).toHaveLength(0)
    expect(cleared.assets.filter((item) => !item.deletedAt)).toHaveLength(0)
    expect(cleared.recurringRules.filter((item) => !item.deletedAt)).toHaveLength(0)
    expect(cleared.savingsGoals.filter((item) => !item.deletedAt)).toHaveLength(0)
    expect(cleared.savingsGoals[0]?.deposits.filter((item) => !item.deletedAt)).toHaveLength(0)
    expect(cleared.accounts.find((item) => item.id === 'account-wechat')?.initialBalanceCents).toBe(0)
    expect(cleared.accounts.find((item) => item.id === 'acc-custom')?.deletedAt).toBeTruthy()
    expect(cleared.categories.find((item) => item.id === 'cat-food')?.monthlyBudgetCents).toBeNull()
    expect(cleared.categories.find((item) => item.id === 'cat-custom')?.deletedAt).toBeTruthy()
    expect(cleared.meta.find((item) => item.key === 'day:2026-12-20')?.value).toEqual({ mood: 0, line: '' })
    expect(cleared.meta.find((item) => item.key === 'monthlyBudgetCents')?.value).toBeNull()
    expect(cleared.meta.find((item) => item.key === 'aiConfig')?.value).toEqual({ mode: 'rules', enabled: false })
    expect(cleared.meta.find((item) => item.key === 'pinAuth')?.value).toEqual({ hash: 'fake-hash', salt: 'fake-salt' })
    expect(cleared.meta.find((item) => item.key === 'demoMode')?.value).toBe('cleared')

    // 双向合并旧远端快照，零复活
    await repo.mergeSnapshot(beforeClear, { recordUndo: false })
    const afterMerge = await repo.snapshot()
    expect(afterMerge.transactions.filter((item) => !item.deletedAt)).toHaveLength(0)
    expect(afterMerge.journalEntries.filter((item) => !item.deletedAt)).toHaveLength(0)
    expect(afterMerge.assets.filter((item) => !item.deletedAt)).toHaveLength(0)
    expect(afterMerge.recurringRules.filter((item) => !item.deletedAt)).toHaveLength(0)
    expect(afterMerge.savingsGoals.filter((item) => !item.deletedAt)).toHaveLength(0)
    expect(afterMerge.savingsGoals.find((item) => item.id === 'g-1')?.deposits.filter((item) => !item.deletedAt)).toHaveLength(0)
    expect(afterMerge.accounts.find((item) => item.id === 'account-wechat')?.initialBalanceCents).toBe(0)
    expect(afterMerge.accounts.find((item) => item.id === 'acc-custom')?.deletedAt).toBeTruthy()
    expect(afterMerge.categories.find((item) => item.id === 'cat-food')?.monthlyBudgetCents).toBeNull()
    expect(afterMerge.categories.find((item) => item.id === 'cat-custom')?.deletedAt).toBeTruthy()
    expect(afterMerge.meta.find((item) => item.key === 'day:2026-12-20')?.value).toEqual({ mood: 0, line: '' })
    expect(afterMerge.meta.find((item) => item.key === 'monthlyBudgetCents')?.value).toBeNull()

    const reverseMerged = mergeLedgers(beforeClear, cleared).snapshot
    expect(reverseMerged.transactions.filter((item) => !item.deletedAt)).toHaveLength(0)
    expect(reverseMerged.savingsGoals.find((item) => item.id === 'g-1')?.deletedAt).toBeTruthy()
    expect(reverseMerged.meta.find((item) => item.key === 'day:2026-12-20')?.value).toEqual({ mood: 0, line: '' })

    // 撤销清空后，再合并已清空快照，恢复出来的数据不被盖掉
    await stack.pop()
    await repo.mergeSnapshot(cleared, { recordUndo: false })
    const afterUndoClear = await repo.snapshot()
    expect(afterUndoClear.transactions.find((item) => item.id === 'tx-1')?.deletedAt).toBeNull()
    expect(afterUndoClear.journalEntries.find((item) => item.id === 'j-1')?.deletedAt).toBeNull()
    expect(afterUndoClear.savingsGoals.find((item) => item.id === 'g-1')?.deletedAt).toBeNull()
    expect(afterUndoClear.meta.find((item) => item.key === 'day:2026-12-20')?.value).toEqual({ mood: 4, line: '不错' })
  })

  it('clearLedger 默认离线清空并调用 disconnectSync，且兼容恢复旧备份', async () => {
    await repo.putTransaction(makeTx('tx-old', '旧账目', 100))
    await repo.putJournal(makeJournal('j-old', '旧记事', 100))
    await repo.putAsset(makeAsset('a-old', 'sha-old', 100))
    await repo.patchDay('2026-12-20', { mood: 5, line: '好' })
    const backup = await repo.snapshot()

    const disconnectSync = vi.fn()
    await repo.clearLedger({ mode: 'local', disconnectSync })
    expect(disconnectSync).toHaveBeenCalledTimes(1)
    expect((await repo.snapshot()).transactions).toHaveLength(0)

    await repo.mergeSnapshot(backup)
    const restored = await repo.snapshot()
    expect(restored.transactions.find((item) => item.id === 'tx-old')?.deletedAt).toBeNull()
    expect(restored.journalEntries.find((item) => item.id === 'j-old')?.deletedAt).toBeNull()
    expect(restored.assets.find((item) => item.id === 'a-old')?.deletedAt).toBeNull()
    expect(restored.meta.find((item) => item.key === 'day:2026-12-20')?.value).toEqual({ mood: 5, line: '好' })
  })

  it('慢时钟修改已同步的未来时间记录，再同步不会被覆盖', async () => {
    const future = Date.now() + 600000
    const tx = makeTx('future', '原始', future)
    await repo.putTransaction(tx)
    await repo.putTransaction({ ...tx, note: '修订', updatedAt: Date.now() })
    await repo.mergeSnapshot({ transactions: [tx] }, { recordUndo: false })
    expect((await repo.snapshot()).transactions[0].note).toBe('修订')
  })

  it('两标签基于同一目标先存后取，撤销取出保留另一笔', async () => {
    const goal = makeGoal('goal')
    await repo.putSavingsGoal(goal)
    for (const amount of [800, -300]) {
      await repo.putSavingsGoal({ ...goal, updatedAt: Date.now(), currentCents: goal.currentCents + amount,
        deposits: [...goal.deposits, { id: String(amount), amountCents: amount, date: '2026-12-21' }] })
    }
    expect((await repo.snapshot()).savingsGoals[0].currentCents).toBe(5500)
    await stack.pop()
    expect((await repo.snapshot()).savingsGoals[0].currentCents).toBe(5800)
  })

  it('整本撤销保留后来同步的新账、修改和本机设置', async () => {
    await repo.putTransaction(makeTx('old', '旧账'))
    await repo.mergeSnapshot({ transactions: [makeTx('backup', '备份')] })
    await repo.mergeSnapshot({ transactions: [makeTx('old', '后来改的', 201), makeTx('late', '后来新增')] }, { recordUndo: false })
    await repo.setMeta('pinAuth', { marker: true }, { recordUndo: false })
    await stack.pop()
    const result = await repo.snapshot()
    expect.soft(result.transactions.filter((t) => !t.deletedAt).map((t) => t.note).sort()).toEqual(['后来改的', '后来新增'].sort())
    expect(await repo.getMeta('pinAuth')).toEqual({ marker: true })
  })

  it('固定收支同日两标签或两设备入账只扣一次，撤销后可再入账', async () => {
    const rule = makeRule('rent', '房租')
    const day = '2026-12-20'
    const post = (id: string) => repo.postRecurringRule(rule, { ...makeTx(id, '房租'), source: 'recurring' }, day)
    await repo.putRecurringRule(rule)
    await Promise.all([post('one'), post('two')])
    const first = await repo.snapshot()
    expect.soft(first.transactions.filter((row) => !row.deletedAt)).toHaveLength(1)
    await stack.pop()
    expect.soft((await repo.snapshot()).transactions.filter((row) => !row.deletedAt)).toHaveLength(0)
    await post('three')
    const again = await repo.snapshot()
    expect(mergeLedgers(first, again).snapshot.transactions.filter((row) => !row.deletedAt)).toHaveLength(1)
  })

  it('固定收支漏了几期就按原日期各记一笔，处理过的日子不再入账', async () => {
    const rule = makeRule('rent', '房租')
    const post = (date: string) => repo.postRecurringRule(rule, { ...makeTx('x', '房租'), date, source: 'recurring' }, date)
    await repo.putRecurringRule(rule)
    expect(await post('2026-11-01')).toBe(true)
    expect(await post('2026-12-01')).toBe(true)
    expect.soft(await post('2026-11-01')).toBe(false)
    const book = await repo.snapshot()
    expect(book.transactions.map((row) => row.date).sort()).toEqual(['2026-11-01', '2026-12-01'])
    expect(book.recurringRules[0].lastTriggeredDate).toBe('2026-12-01')
  })

  it('另一台已记过的日子，补记不盖掉改过的金额，也不让删掉的回来', async () => {
    const day = '2026-12-01'
    await repo.mergeSnapshot({
      recurringRules: [{ ...makeRule('kept', '话费'), autoPost: true }, { ...makeRule('gone', '会员'), autoPost: true }],
      transactions: [
        { ...makeTx(`recurring-kept-${day}`, '话费', 200), amountCents: 3500, source: 'recurring' },
        { ...makeTx(`recurring-gone-${day}`, '会员', 200), deletedAt: 200, source: 'recurring' }
      ]
    }, { recordUndo: false })
    for (const id of ['kept', 'gone']) {
      const rule = (await database.recurringRules.get(id))!
      expect.soft(await repo.postRecurringRule(rule, { ...makeTx('x', rule.title), source: 'recurring' }, day)).toBe(false)
      expect.soft((await database.recurringRules.get(id))?.lastTriggeredDate).toBe(day)
    }
    expect((await database.transactions.get(`recurring-kept-${day}`))?.amountCents).toBe(3500)
    expect((await database.transactions.get(`recurring-gone-${day}`))?.deletedAt).toBe(200)
  })

  it('撤销自动入账后不再补回来，撤销手动入账或跳过后提醒还在', async () => {
    const day = '2026-12-01'
    const today = '2026-12-05'
    const seen = async (id: string) => pendingDates((await database.recurringRules.get(id))!, today)
    // 旧规则：没有起始日，也没触发过
    const old = { updatedAt: new Date('2026-11-20T09:00:00').getTime() }
    for (const [id, autoPost] of [['auto', true], ['ask', false], ['skip', false]] as const) {
      await repo.putRecurringRule({ ...makeRule(id, id), ...old, autoPost })
      const rule = (await database.recurringRules.get(id))!
      expect.soft(await seen(id)).toEqual([day])
      if (id === 'skip') await repo.skipRecurringRule(rule, day)
      else await repo.postRecurringRule(rule, { ...makeTx('x', id), source: 'recurring' }, day)
      expect.soft(await seen(id)).toEqual([])
      await stack.pop()
      expect.soft(await seen(id)).toEqual(autoPost ? [] : [day])
    }
    expect((await repo.snapshot()).transactions.filter((row) => !row.deletedAt)).toEqual([])
  })

  it('同步后规则的起始日推后了，拿旧规则来补记也不入账', async () => {
    const stale = { ...makeRule('rent', '房租'), autoPost: true, startDate: '2026-10-01', lastTriggeredDate: '2026-11-01' }
    await repo.putRecurringRule({ ...stale, startDate: '2026-12-20', updatedAt: 200 })
    expect(await repo.postRecurringRule(stale, { ...makeTx('x', '房租'), source: 'recurring' }, '2026-12-01')).toBe(false)
    expect((await repo.snapshot()).transactions).toEqual([])
  })

  it('撤销跳过后旧规则照样先问，时钟快的设备也还在；连点跳过也能撤销', async () => {
    const day = '2026-12-01'
    const states = {
      late: new Date('2026-11-20T09:00:00').getTime(),
      skewed: new Date('2026-12-09T09:00:00').getTime()
    }
    for (const [id, updatedAt] of Object.entries(states)) {
      await repo.putRecurringRule({ ...makeRule(id, id, updatedAt), autoPost: true })
      const rule = (await database.recurringRules.get(id))!
      await repo.skipRecurringRule(rule, day)
      await repo.skipRecurringRule(rule, day)
      await stack.pop()
      const back = (await database.recurringRules.get(id))!
      expect.soft(planRecurring([back], '2026-12-05', 'ready')).toEqual({ post: [], ask: [{ rule: back, dates: [day] }] })
    }
  })

  it('恢复备份后跳过已有流水的那期，整本撤销时规则一起撤掉', async () => {
    const day = '2026-12-01'
    await repo.mergeSnapshot({
      recurringRules: [{ ...makeRule('kept', '话费'), autoPost: true }],
      transactions: [{ ...makeTx(`recurring-kept-${day}`, '话费', 200), source: 'recurring' }]
    })
    const restore = stack.peek()!
    const rule = (await database.recurringRules.get('kept'))!
    expect(await repo.postRecurringRule(rule, { ...makeTx('x', '话费'), source: 'recurring' }, day)).toBe(false)
    await stack.undo(restore)
    const book = await repo.snapshot()
    expect(book.recurringRules.filter((row) => !row.deletedAt)).toEqual([])
    expect(book.transactions.filter((row) => !row.deletedAt)).toEqual([])
  })

  it('不重复初始化演示分类，改名和删除后重开保留原值', async () => {
    await repo.ensureBasics()
    const cat = (await repo.snapshot()).categories.find((row) => row.id === 'cat-other')!
    await repo.putCategory({ ...cat, name: '杂项', deletedAt: 12, updatedAt: 12 })
    await repo.ensureBasics()
    expect((await database.categories.get(cat.id))?.deletedAt).toBe(12)
  })

  it('撤销批量带图入账后再用同一张图，图片恢复可见', async () => {
    const photo = makeAsset('same', 'same')
    const save = (id: string) => repo.putBatch([{ ...makeTx(id, id), assetIds: [photo.id] }], [], id, [photo])
    await save('a')
    await stack.pop()
    await save('b')
    expect((await database.assets.get(photo.id))?.deletedAt).toBeNull()
  })

  it('只清账本和载入演示都不移除本机隐私锁', async () => {
    await repo.setMeta('pinAuth', { marker: true })
    await repo.seedDemo(true)
    expect.soft(await repo.getMeta('pinAuth')).toEqual({ marker: true })
    await repo.setMeta('pinAuth', { marker: true })
    await repo.clearLedger()
    expect(await repo.getMeta('pinAuth')).toEqual({ marker: true })
  })

  it('CSV 预览后另一标签已写入并编辑，确认时不覆盖、不抢批次', async () => {
    const first = { ...makeTx('import-same', '原始'), fingerprint: 'same', importBatchId: 'first' }
    await repo.putBatch([first], [], 'first')
    await repo.putTransaction({ ...first, note: '修改' })
    await repo.putBatch([{ ...first, importBatchId: 'second' }], [], 'second')
    expect((await repo.snapshot()).transactions[0]).toMatchObject({ note: '修改', importBatchId: 'first' })
  })

  it('并发混合批次追加独立账目，同指纹不同 ID 也只能入账一次', async () => {
    const manual = makeTx('entry', '手记')
    await repo.putBatch([manual], [], 'manual')
    const doc = { ...makeTx('entry', '纸质凭证'), source: 'file_ai' as const, linkedJournalId: 'journal' }
    const journal = { ...makeJournal('journal', '凭证笔记'), linkedTxIds: [doc.id] }
    await repo.putJournal(makeJournal('journal', '原笔记'))
    expect(await repo.putBatch([doc, { ...doc, note: '第二张收据' }], [journal], 'doc')).toBe(3)
    expect(await repo.putBatch([doc, { ...doc, note: '第二张收据' }], [journal], 'doc')).toBe(0)
    const first = { ...makeTx('one', '自动记账'), source: 'auto_notify' as const, fingerprint: 'synthetic-fingerprint' }
    const counts = await Promise.all([
      repo.putBatch([first], [], 'automatic'),
      repo.putBatch([{ ...first, id: 'another-id', source: 'csv_alipay' }], [], 'alipay')
    ])
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(1)
    const { transactions, journalEntries } = await repo.snapshot()
    expect(transactions).toHaveLength(4)
    expect(new Set(transactions.map(row => row.id)).size).toBe(4)
    expect(transactions.find(row => row.id === manual.id)).toMatchObject(manual)
    const receipt = journalEntries.find(row => row.title === journal.title)
    expect(receipt?.id).not.toBe(journal.id)
    expect(transactions.find(row => row.note === doc.note)).toMatchObject({ id: receipt?.linkedTxIds[0], linkedJournalId: receipt?.id })
    await repo.revertImportBatch('doc')
    expect((await repo.snapshot()).transactions.filter(row => !row.deletedAt)).toHaveLength(2)
  })

  it.each([false, true])('混合记账本、微信、支付宝、VIVO、银行与手动，正反顺序 %s 保持金额', async reverse => {
    const { accounts, categories } = createDemoLedger()
    const manual = { ...makeTx('manual', '晚饭'), date: '2030-04-01', time: '18:02', amountCents: 1800 }
    await repo.putBatch([manual], [], 'manual-batch')
    const wallet = [
      ['wechat', '微信支付账单\n交易时间,交易类型,交易对方,商品,收/支,金额(元),交易单号\n2030-04-01 08:20:00,消费,松林茶馆,茶水,支出,12,W-SYNTH'],
      ['alipay', '支付宝交易账单\n交易时间,交易分类,交易对方,商品说明,收/支,金额,交易单号\n2030-04-01 08:21:00,购物,松林茶馆,绿茶,支出,12,A-SYNTH']
    ]
    const sources = [
      ...(reverse ? wallet.reverse() : wallet),
      ['cashbook_record_example', '支付宝记账本\n记录时间,收支类型,金额,分类,账户,备注\n2030-04-01 18:10,支出,18,餐饮,支付宝,饿了么平台代收\n2030-04-02 09:20,支出,30,转账,支付宝,小荷包自动攒'],
      ['vivo', 'VIVO 记账\n消费时间,收支,金额,资金账户,交易对象,备注\n2030-04-02 10:15,支出,26,银行卡,松柏文具,练习纸'],
      ['bank', '招商银行账单\n入账日期,交易金额,借贷方向,交易摘要,银行流水号\n2030-04-02 15:00,500,贷,项目劳务,R-SYNTH']
    ]
    const before = { income: 0, expense: 0 }
    const settled = []
    for (const [name, csv] of sources) {
      const input = await extractFile({ name: name + '.csv', bytes: new TextEncoder().encode(csv) })
      expect(input.candidates.length).toBeGreaterThan(0)
      const live = (await repo.snapshot()).transactions
      const session = createReviewSession(input.candidates, { accounts, categories, transactions: live })
      for (const row of session.rows) if (row.type !== 'transfer') before[row.type] += row.amountCents
      const ok = session.rows.filter(row => row.selected && row.confirmed)
      if (ok.length) {
        const batch = sessionToCommitPayload(session, 0, name + '-batch')
        expect(await repo.putBatch(batch.transactions, [], batch.importBatchId)).toBe(ok.length)
      }
      settled.push(session)
    }
    expect(settled[1].rows[0]).toMatchObject({ duplicateKind: 'hard', duplicateOf: { source: 'existing' } })
    const cashbook = settled[2]
    expect(cashbook.rows[0]).toMatchObject({ duplicateKind: 'soft', duplicateOf: { id: 'manual' } })
    expect(cashbook.rows[1]).toMatchObject({ flowReviewKind: 'internal_transfer', selected: false })
    expect(before).toEqual({ income: 50000, expense: 9800 })
    const after = (await repo.snapshot()).transactions.filter(row => !row.deletedAt)
    expect([flow(after, 'income'), flow(after, 'expense'), net(after)]).toEqual([50000, 5600, 44400])
    const resumed = sessionToCommitPayload(editReviewRow(cashbook, 'row-0', { selected: true }), 0, 'cashbook-confirmed')
    expect(await repo.putBatch(resumed.transactions, [], resumed.importBatchId)).toBe(1)
    const withOverride = (await repo.snapshot()).transactions.filter(row => !row.deletedAt)
    expect([flow(withOverride, 'income'), flow(withOverride, 'expense'), net(withOverride)]).toEqual([50000, 7400, 42600])
  })

  it('同一照片不同 ID 合并后两条引用都能读图', async () => {
    await repo.saveTransaction({ ...makeTx('a', 'A'), assetIds: ['a'] }, [makeAsset('a', 'same')])
    await repo.mergeSnapshot({ transactions: [{ ...makeTx('b', 'B'), assetIds: ['b'] }], assets: [{ ...makeAsset('a', 'same'), id: 'b' }] })
    const result = await repo.snapshot()
    for (const tx of result.transactions) expect(result.assets.some((asset) => tx.assetIds?.includes(asset.id))).toBe(true)
  })

  it('损坏备份拒绝整批写入，包含金额、日期类型、明细和心情校验', async () => {
    await repo.putTransaction(makeTx('local', '原有'))
    const before = await repo.snapshot()
    for (const bad of [
      { transactions: [{ ...makeTx('local', '坏账', 999), amountCents: 1.5 }] },
      { transactions: [{ ...makeTx('bad', '坏账'), date: 42 as unknown as string }] },
      { savingsGoals: [makeGoal('bad', { deposits: [{ id: 'd', amountCents: 0.1, date: '2026-12-20' }] })] },
      { meta: [{ key: 'day:2026-12-20', value: null, updatedAt: 1 }] }
    ]) {
      await expect.soft(repo.mergeSnapshot({ journalEntries: [makeJournal('other', '不应留下')], ...bad })).rejects.toThrow()
    }
    expect(await repo.snapshot()).toEqual(before)
  })

  it('本机撤销存入不能复活另一设备刚撤销的存入', async () => {
    const first = makeGoal('goal')
    await repo.putSavingsGoal(first)
    await repo.putSavingsGoal({ ...first, currentCents: 5800, deposits: [...first.deposits, { id: 'mine', amountCents: 800, date: '2026-12-22' }] })
    const now = Date.now()
    const remote = { ...first, updatedAt: now, currentCents: 0, deposits: [{ ...first.deposits[0], deletedAt: now, updatedAt: now }] }
    await repo.mergeSnapshot({ savingsGoals: [remote] }, { recordUndo: false })
    expect((await repo.snapshot()).savingsGoals[0].currentCents).toBe(800)
    await stack.pop()
    expect((await repo.snapshot()).savingsGoals[0].currentCents).toBe(0)
  })

  it.each([1, 2])('从 v%i 升级保留图片、明细和只有记事的账本，不注入演示流水', async (version) => {
    const name = `upgrade-${version}`
    const old = new Dexie(name)
    old.version(version).stores({
      accounts: 'id', categories: 'id', transactions: 'id', journalEntries: 'id', assets: 'id',
      recurringRules: 'id', savingsGoals: 'id', meta: 'key'
    })
    await old.table('accounts').put(makeAccount('account-bank', '原有账户'))
    await old.table('journalEntries').put(makeJournal('mine', '过去的记事'))
    await old.table('assets').put(makeAsset('image', 'test'))
    await old.table('savingsGoals').put(makeGoal('mine'))
    await old.table('meta').put({ key: 'schemaVersion', value: version, updatedAt: 1 })
    old.close()
    const upgraded = new FolioDB(name)
    try {
      const ledger = new LedgerRepository(upgraded, new UndoStack())
      await ledger.seedDemo()
      await ledger.ensureBasics()
      const result = await ledger.snapshot()
      expect(result.journalEntries.find((row) => row.id === 'mine')?.title).toBe('过去的记事')
      expect(await result.assets[0].blob.text()).toBe('img-image')
      expect(result.savingsGoals.find((row) => row.id === 'mine')?.deposits).toHaveLength(1)
      expect.soft(result.accounts.find((row) => row.id === 'account-bank')?.name).toBe('原有账户')
      expect(result.transactions).toHaveLength(0)
    } finally {
      await upgraded.delete()
    }
  })

  it('旧版 ZIP 和本地旧表缺少列表时保留所有账目与存款起始金额', async () => {
    const old = JSON.parse(JSON.stringify({
      ...empty(), transactions: [{ ...makeTx('zero', '旧账'), amountCents: 0, date: '2025-02-29', tags: undefined }],
      journalEntries: [{ ...makeJournal('day', '日记'), tags: undefined, assetIds: undefined, linkedTxIds: undefined }],
      savingsGoals: [{ ...makeGoal('g'), deadline: '', deposits: undefined }]
    }))
    await database.savingsGoals.put(old.savingsGoals[0])
    expect.soft((await repo.snapshot()).savingsGoals[0].deposits).toEqual([])
    const zip = await exportLedgerZip(old)
    await repo.mergeSnapshot(await importLedgerZip(await zip.arrayBuffer()))
    const book = await repo.snapshot()
    expect(book.transactions[0]).toMatchObject({ amountCents: 0, date: '2025-02-29', tags: [], assetIds: [] })
    expect(book.journalEntries[0]).toMatchObject({ tags: [], assetIds: [], linkedTxIds: [] })
    expect(book.savingsGoals[0]).toMatchObject({ currentCents: 5000, deposits: [] })
  })
  it.each(['undo', 'revert'])('CSV %s 后可重导同一笔，保留活动记录并压过旧墓碑', async (mode) => {
    const item = { ...makeTx('import-one', '导入原文', Date.now() + 5000), fingerprint: 'one', importBatchId: 'initial' }
    await repo.putBatch([item], [], 'initial')
    if (mode === 'undo') await stack.pop()
    else await repo.revertImportBatch('initial')
    const deleted = await repo.snapshot()
    expect(deleted.transactions[0].deletedAt).toBeTruthy()
    const again = { ...item, updatedAt: Date.now(), importBatchId: 'again' }
    expect(await repo.putBatch([again], [], 'again')).toBe(1)
    await repo.mergeSnapshot(deleted, { recordUndo: false })
    expect((await repo.snapshot()).transactions).toMatchObject([{ id: item.id, deletedAt: null, importBatchId: 'again' }])
    await repo.revertImportBatch('initial')
    expect((await repo.snapshot()).transactions[0].deletedAt).toBeNull()
    await repo.revertImportBatch('again')
    expect((await repo.snapshot()).transactions[0].deletedAt).toBeTruthy()
  })

  it('撤销恢复只回退本机自动入账，保留同步来的流水和规则修改', async () => {
    const day = '2026-12-20'
    const local = { ...makeRule('local', '房租'), autoPost: true }
    const remote = { ...makeRule('remote', '电话'), autoPost: true }
    await repo.mergeSnapshot({ recurringRules: [local, remote] })
    const restore = stack.peek()!
    await repo.postRecurringRule(local, { ...makeTx('local-tx', '房租'), source: 'recurring' }, day)
    const changed = { ...remote, title: '已改话费', amountCents: 4500, lastTriggeredDate: day, updatedAt: 200 }
    const posted = { ...makeTx(`recurring-remote-${day}`, '已改话费', 200), amountCents: 4500, source: 'recurring' as const }
    await repo.mergeSnapshot({ recurringRules: [changed], transactions: [posted] }, { recordUndo: false })
    await stack.undo(restore)
    const book = await repo.snapshot()
    expect.soft(book.transactions.filter((row) => !row.deletedAt)).toMatchObject([posted])
    expect(book.recurringRules.filter((row) => !row.deletedAt)).toEqual([changed])
  })

  it('演示载入已含默认分类，撤销保留改名和删除的默认项', async () => {
    await repo.ensureBasics()
    await database.categories.update('cat-fun', { name: '游乐', updatedAt: 50 })
    await database.categories.update('cat-other', { deletedAt: 70, updatedAt: 70 })
    await repo.seedDemo(true)
    expect.soft((await database.categories.get('cat-fun'))?.name).toBe('娱乐')
    await repo.ensureBasics()
    await stack.pop()
    expect.soft((await database.categories.get('cat-fun'))?.name).toBe('游乐')
    expect((await database.categories.get('cat-other'))?.deletedAt).toBe(70)
  })

  it('补清后撤销不回滚补清之后的编辑，补清信息只留本机', async () => {
    await repo.setMeta('cloudSync', { syncCode: 'test' }, { recordUndo: false })
    await repo.clearLedger({ mode: 'tombstone', pendingCloudClearAt: 1000 })
    const clear = stack.peek()!
    const options = { recordUndo: false, expectedSyncCode: 'test' }
    const key = 'day:2026-12-20'
    await repo.mergeSnapshot({
      transactions: [makeTx('remote', '原值')],
      meta: [{ key, value: { mood: 2, line: '补清原文' }, updatedAt: 40 }]
    }, options)
    expect(serializeLedger(await repo.snapshot())).not.toMatch(/cloudClearUndo|补清原文/)
    await repo.mergeSnapshot({
      transactions: [makeTx('remote', '后来改的', 1200)],
      meta: [{ key, value: { mood: 5, line: '后来写的' }, updatedAt: 1200 }]
    }, options)
    await stack.undo(clear)
    expect((await repo.snapshot()).transactions[0].note).toBe('后来改的')
    expect(await repo.getMeta(key)).toEqual({ mood: 5, line: '后来写的' })
    expect(await repo.getMeta('cloudClearUndo')).toBeUndefined()
  })

  it('补清后撤销期间的手动恢复不应重置清空标记或恢复已清账目', async () => {
    await repo.setMeta('cloudSync', { syncCode: 'test' }, { recordUndo: false })
    await repo.clearLedger({ mode: 'tombstone', pendingCloudClearAt: 1000 })
    await repo.mergeSnapshot({ transactions: [makeTx('manual', '手动恢复')] })
    const restore = stack.peek()!
    await repo.mergeSnapshot({ transactions: [makeTx('remote', '应补清')] }, { recordUndo: false, expectedSyncCode: 'test' })
    await stack.undo(restore)
    expect.soft((await database.transactions.get('remote'))?.deletedAt).toBeTruthy()
    expect(await repo.getMeta('pendingCloudClearAt')).toBeUndefined()
  })

  it('无草稿 CSV 预览换代后拒绝整批入账，当前代次可导入', async () => {
    const expectedEpoch = await repo.localEpoch()
    const row = makeTx('csv', '旧预览')
    await new LedgerRepository(database, new UndoStack()).clearLedger()
    await expect(repo.putBatch([row], [], 'old', [], undefined, { expectedEpoch }))
      .rejects.toMatchObject({ name: 'LedgerRuleError', code: 'stale_epoch' })
    expect((await repo.snapshot()).transactions).toEqual([])
    expect(stack.peek()).toBeUndefined()
    expect(await repo.putBatch([row], [], 'new', [], undefined, { expectedEpoch: await repo.localEpoch() })).toBe(1)
  })

  it('旧忘 PIN 确认不能重置新账本、清撤销栈或通知断开', async () => {
    const expectedEpoch = await repo.localEpoch()
    const other = new LedgerRepository(database, new UndoStack())
    await other.clearLedger()
    await other.setMeta('pinAuth', { enabled: true })
    await repo.putTransaction(makeTx('new', '新账'))
    const before = await repo.snapshot()
    const undo = stack.peek()
    const disconnectSync = vi.fn()
    const onReset = vi.fn()
    repo.onReset(onReset)
    await expect(repo.resetLocalForForgottenPin({ expectedEpoch, disconnectSync }))
      .rejects.toMatchObject({ name: 'LedgerRuleError', code: 'stale_epoch' })
    expect(await repo.snapshot()).toEqual(before)
    expect(stack.peek()).toBe(undo)
    expect(disconnectSync).not.toHaveBeenCalled()
    expect(onReset).not.toHaveBeenCalled()
  })

  it('resetLocalForForgottenPin 原子清空本地、清 PIN/撤销并递增代次，代次元信息不导出不同步', async () => {
    expect(await repo.getLocalWipeEpoch()).toBe(0)
    await repo.putTransaction(makeTx('tx-secret', '隐私账目', 100))
    await repo.putJournal(makeJournal('j-secret', '隐私日记', 100))
    await repo.putAsset(makeAsset('a-secret', 'sha-secret', 100))
    await database.drafts.put({ key: 'today:2026-12-23', value: { input: '未提交草稿' } })
    await repo.setMeta('pinAuth', { hash: 'h', salt: 's', iterations: 120000 }, { recordUndo: false })
    await repo.setMeta('cloudSync', { enabled: true, syncCode: 'secret-sync-code', revision: 1, lastSyncedAt: 1, pendingUpload: false }, { recordUndo: false })
    await repo.setMeta('lastLedgerId', 'ledger-secret', { recordUndo: false })
    await repo.setMeta('aiConfig', { apiKey: 'sk-secret' }, { recordUndo: false })
    expect(stack.peek()).toBeDefined()

    const beforeEpoch = await repo.localEpoch()
    const disconnectSync = vi.fn()
    await repo.resetLocalForForgottenPin({ disconnectSync })

    expect(disconnectSync).toHaveBeenCalledTimes(1)
    expect(stack.peek()).toBeUndefined()
    expect(await repo.getLocalWipeEpoch()).toBe(1)
    expect(await repo.localEpoch()).not.toBe(beforeEpoch)
    expect(await repo.getMeta('pinAuth')).toBeNull()
    expect(await repo.getMeta('cloudSync')).toBeUndefined()
    expect(await repo.getMeta('lastLedgerId')).toBeUndefined()
    expect(await repo.getMeta('aiConfig')).toBeUndefined()
    expect(await repo.getMeta('demoMode')).toBe('cleared')
    expect(await database.drafts.count()).toBe(0)
    const snap = await repo.snapshot()
    expect(snap.transactions).toEqual([])
    expect(snap.journalEntries).toEqual([])
    expect(snap.assets).toEqual([])
    expect(snap.accounts.length).toBeGreaterThan(0)
    expect(snap.categories.length).toBeGreaterThan(0)

    // 后续清库/载入演示/替换账本保留单调递增的 localWipeEpoch
    await repo.clearLedger()
    expect(await repo.getLocalWipeEpoch()).toBe(1)
    await repo.seedDemo(true)
    expect(await repo.getLocalWipeEpoch()).toBe(1)
    await repo.commitCloudConnection(
      { key: 'cloudSync', value: { enabled: true, syncCode: 'c2', revision: 1, lastSyncedAt: 1, pendingUpload: false }, updatedAt: 200 },
      { transactions: [makeTx('new-tx', '新账')] },
      { ledgerId: 'new-ledger', login: 'replace' }
    )
    expect(await repo.getLocalWipeEpoch()).toBe(1)
    await repo.resetLocalForForgottenPin()
    expect(await repo.getLocalWipeEpoch()).toBe(2)

    // localEpoch / localWipeEpoch 严禁出现在 JSON、ZIP、云同步与二维码导出中
    const exportedSnap = await repo.snapshot()
    const epoch = await repo.localEpoch()
    const zip = await exportLedgerZip(exportedSnap)
    for (const out of [
      JSON.parse(serializeLedger(exportedSnap)),
      await importLedgerZip(await zip.arrayBuffer()),
      prepareCloudSnapshot(exportedSnap),
      decodeQrChunks(encodeQrChunks(exportedSnap))
    ]) {
      const text = JSON.stringify(out)
      expect(text).not.toContain('localEpoch')
      expect(text).not.toContain('localWipeEpoch')
      expect(text).not.toContain(epoch)
    }
  })

  it.each(['local', 'tombstone', 'demo'] as const)('纯本机首开同步未换代，%s 仍拒绝旧确认', async mode => {
    await repo.putTransaction(makeTx('local', '本机账'))
    const original = await repo.snapshot()
    const expectedEpoch = snapshotEpoch(original)
    expect(snapshotSyncCode(original)).toBeNull()
    const other = new LedgerRepository(database, new UndoStack())
    await other.commitCloudConnection({ key: 'cloudSync', value: { syncCode: 'new' }, updatedAt: 10 }, undefined, { ledgerId: 'new' })
    const before = await other.snapshot()
    expect(snapshotEpoch(before)).toBe(expectedEpoch)
    expect(snapshotSyncCode(before)).toBe('new')
    const disconnectSync = vi.fn()
    const options = { expectedEpoch, expectedSyncCode: snapshotSyncCode(original), disconnectSync }
    await expect(mode === 'demo' ? repo.seedDemo(true, options) : repo.clearLedger({ mode, ...options }))
      .rejects.toMatchObject({ name: 'LedgerRuleError', code: 'stale_epoch' })
    expect(await other.snapshot()).toEqual(before)
    expect(disconnectSync).not.toHaveBeenCalled()
  })

  it.each(['local', 'tombstone', 'demo'] as const)('旧确认 %s 拒绝清除另一页的新流水、连接与同日草稿', async mode => {
    await repo.seedDemo()
    const expectedEpoch = await repo.localEpoch()
    const other = new LedgerRepository(database, new UndoStack())
    await other.commitCloudConnection(
      { key: 'cloudSync', value: { syncCode: 'new' }, updatedAt: 10 },
      { transactions: [makeTx('new', '新账')] }, { ledgerId: 'new', login: 'replace' }
    )
    const before = await other.snapshot()
    await other.saveDraft('today', '新草稿', await other.localEpoch())
    const disconnectSync = vi.fn()
    const options = { expectedEpoch, disconnectSync }
    await expect(mode === 'demo' ? repo.seedDemo(true, options) : repo.clearLedger({ mode, ...options }))
      .rejects.toMatchObject({ name: 'LedgerRuleError', code: 'stale_epoch' })
    expect(await other.snapshot()).toEqual(before)
    expect((await other.readDraft('today')).value).toBe('新草稿')
    expect(disconnectSync).not.toHaveBeenCalled()
    expect(stack.peek()).toBeUndefined()
  })

  it.each(['local', 'tombstone', 'demo'] as const)('%s 提交后才断开同步，清空代次仅本机可见', async mode => {
    const expectedEpoch = snapshotEpoch(await repo.snapshot())
    expect(expectedEpoch).toBe(await repo.localEpoch())
    const disconnectSync = vi.fn(async () => {
      expect(Dexie.currentTransaction).toBeNull()
      expect(await repo.localEpoch()).not.toBe(expectedEpoch)
    })
    if (mode === 'demo') await repo.seedDemo(true, { expectedEpoch, disconnectSync })
    else await repo.clearLedger({ mode, expectedEpoch, disconnectSync })
    expect(disconnectSync).toHaveBeenCalledTimes(mode === 'tombstone' ? 0 : 1)
    const book = await repo.snapshot()
    const epoch = snapshotEpoch(book)
    expect(epoch).not.toBe(expectedEpoch)
    expect(await repo.getMeta('lastClearEpoch')).toBe(epoch)
    expect(serializeLedger(book)).not.toContain(epoch)
    await repo.commitCloudConnection({ key: 'cloudSync', value: { syncCode: 'new' }, updatedAt: 1 }, undefined, { ledgerId: 'new' })
    expect(await repo.localEpoch()).not.toBe(epoch)
    expect(stack.peek()).toBeUndefined()
  })

  it('withoutSecrets 对直接传入的元信息也过滤 lastClearEpoch', () => {
    const budget = { key: 'monthlyBudgetCents', value: 5000, updatedAt: 1 }
    const meta = [budget, { key: 'lastClearEpoch', value: 'local-only', updatedAt: 2 }]
    expect(withoutSecrets({ meta }).meta).toEqual([budget])
  })

  it('选择目录期间已换代，不创建空账本文件', async () => {
    const getFileHandle = vi.fn()
    vi.stubGlobal('window', { showDirectoryPicker: async () => ({ getFileHandle }) })
    try {
      await expect(bindDirectoryAndSync(empty(), { assertCurrent: async () => false }))
        .rejects.toMatchObject({ code: 'stale_epoch' })
      expect(getFileHandle).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it.each(['createWritable', 'write'])('目录同步等待 %s 期间换代，中止写入且不提交文件', async step => {
    const book = await repo.snapshot()
    const writable = {
      write: vi.fn(async () => {
        if (step === 'write') await repo.resetLocalForForgottenPin()
      }),
      abort: vi.fn(async () => {}),
      close: vi.fn()
    }
    const handle = {
      getFile: async () => new Blob(),
      createWritable: async () => {
        if (step === 'createWritable') await repo.resetLocalForForgottenPin()
        return writable
      }
    }
    vi.stubGlobal('window', { showDirectoryPicker: async () => ({ getFileHandle: async () => handle }) })
    try {
      await expect(bindDirectoryAndSync(book, { assertCurrent: async () => await repo.localEpoch() === snapshotEpoch(book) }))
        .rejects.toMatchObject({ name: 'LedgerRuleError', code: 'stale_epoch' })
      expect(writable.write).toHaveBeenCalledTimes(step === 'write' ? 1 : 0)
      expect(writable.abort).toHaveBeenCalledTimes(1)
      expect(writable.close).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('目录同步读文件期间换代，在创建写入流前拒绝', async () => {
    const book = await repo.snapshot()
    const epoch = await repo.localEpoch()
    const handle = {
      getFile: async () => {
        await repo.resetLocalForForgottenPin()
        return new Blob([JSON.stringify({ transactions: [] })])
      },
      createWritable: vi.fn(async () => ({ write: vi.fn(), close: vi.fn() }))
    }
    vi.stubGlobal('window', { showDirectoryPicker: async () => ({ getFileHandle: async () => handle }) })
    try {
      await expect(bindDirectoryAndSync(book, { assertCurrent: async () => await repo.localEpoch() === epoch }))
        .rejects.toMatchObject({ name: 'LedgerRuleError', code: 'stale_epoch' })
      expect(handle.createWritable).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it.each(['换账', '忘 PIN'])('%s 后迟到的 ZIP、二维码和目录快照不能合并或更新备份时间', async action => {
    await repo.putTransaction(makeTx('old', '旧账'))
    const expectedEpoch = await repo.localEpoch()
    const book = await repo.snapshot()
    const zip = await exportLedgerZip(book)
    const qr = encodeQrChunks(book)
    const other = new LedgerRepository(database, new UndoStack())
    if (action === '忘 PIN') await other.resetLocalForForgottenPin()
    else await other.commitCloudConnection(
      { key: 'cloudSync', value: { syncCode: 'new' }, updatedAt: 10 },
      { transactions: [makeTx('new', '新账')] }, { ledgerId: 'new', login: 'replace' }
    )
    const before = await other.snapshot()
    const undo = stack.peek()
    expect(await repo.mergeSnapshot(await importLedgerZip(await zip.arrayBuffer()), { expectedEpoch })).toBeUndefined()
    expect(await repo.mergeSnapshot(decodeQrChunks(qr), { expectedEpoch })).toBeUndefined()
    expect(await repo.mergeSnapshot(book, { expectedEpoch })).toBeUndefined()
    expect(await repo.setMeta('lastBackupAt', 10, expectedEpoch)).toBe(false)
    expect(await other.snapshot()).toEqual(before)
    expect(stack.peek()).toBe(undo)
    const epoch = await other.localEpoch()
    expect(await repo.setMeta('lastBackupAt', 20, epoch)).toBe(true)
    expect(await repo.getMeta('lastBackupAt')).toBe(20)
    expect(stack.peek()?.epoch).toBe(epoch)
  })

  it('迟到图片回调只淘汰旧代次撤销，保留新整本撤销', async () => {
    const stale = await repo.localEpoch()
    await repo.putTransaction(makeTx('old', '清空前'))
    const old = stack.peek()!
    expect(old.epoch).toBe(stale)
    await repo.clearLedger()
    const clear = stack.peek()!
    expect(clear.epoch).toBe(await repo.localEpoch())
    stack.push(old)
    expect(await repo.saveDraft('today', '迟到图片', stale)).toBe(false)
    stack.clearEpoch(stale)
    expect(stack.peek()).toBe(clear)
    expect(await stack.undo(old)).toBe(false)
    expect(await stack.undo(clear)).toBe(true)
    expect((await repo.snapshot()).transactions.map(row => row.id)).toEqual(['old'])
  })

  it('跨标签：B 忘 PIN 清空/清库/替换新账后，A 的普通记录与整本旧撤销必须失效', async () => {
    const stackB = new UndoStack()
    const repoB = new LedgerRepository(database, stackB)

    // 1. A 删除流水，B 忘 PIN 清空，A 撤销不得复活旧流水
    await repo.putTransaction(makeTx('tx-old', '旧流水', 100))
    await repo.softDeleteTransaction('tx-old')
    const undoDelete = stack.peek()!
    await repoB.resetLocalForForgottenPin()
    expect(await stack.undo(undoDelete)).toBe(false)
    expect((await repo.snapshot()).transactions).toEqual([])

    // 2. A 清空旧账，B 忘 PIN 清空，A 撤销旧清空不得复活旧账
    await repo.putTransaction(makeTx('tx-v2', '旧账二', 200))
    await repo.clearLedger()
    const undoClearA = stack.peek()!
    await repoB.resetLocalForForgottenPin()
    expect(await stack.undo(undoClearA)).toBe(false)
    expect((await repo.snapshot()).transactions).toEqual([])

    // 3. A 写流水/记事/预算/心情并软删，B 替换为新账本，A 的旧撤销全部失效
    await repo.putTransaction(makeTx('tx-a', 'A账目', 300))
    await repo.putJournal(makeJournal('j-a', 'A记事', 300))
    await repo.patchDay('2026-12-23', { mood: 5, line: 'A心情' })
    const undoDay = stack.peek()!
    await repo.softDeleteTransaction('tx-a')
    const undoDelTx = stack.peek()!
    await repoB.commitCloudConnection(
      { key: 'cloudSync', value: { enabled: true, syncCode: 'new-code', revision: 1, lastSyncedAt: 1, pendingUpload: false }, updatedAt: 400 },
      { transactions: [makeTx('tx-b', 'B新账', 400)] },
      { ledgerId: 'ledger-b', login: 'replace' }
    )
    expect(await stack.undo(undoDelTx)).toBe(false)
    expect(await stack.undo(undoDay)).toBe(false)
    const finalSnap = await repo.snapshot()
    expect(finalSnap.transactions.map((row) => row.id)).toEqual(['tx-b'])
    expect(await repo.getMeta('day:2026-12-23')).toBeUndefined()

    // 4. A 手动合并备份，B 清库后 A 撤销整本合并也失效
    await repo.mergeSnapshot({ transactions: [makeTx('tx-merged', '合并账', 500)] })
    const undoMerge = stack.peek()!
    await repoB.clearLedger({ mode: 'local' })
    expect(await stack.undo(undoMerge)).toBe(false)
    expect((await repo.snapshot()).transactions).toEqual([])
  })

  it('草稿原子撤销：位置为空且代次未变可恢复，新草稿/忘 PIN/清库/换账本均返回 false，正常更新与合并不误伤', async () => {
    const stackB = new UndoStack()
    const repoB = new LedgerRepository(database, stackB)
    const key = 'today:2026-12-23'
    const draftA = { input: '第一份长日记' }

    // 正常读取、写回、删除并在同代次空位恢复（期间正常记账与手动合并备份不破坏代次）
    const { epoch: epoch1 } = await repo.readDraft(key)
    expect(await repo.saveDraft(key, draftA, epoch1)).toBe(true)
    expect(await repo.clearDraft(key, epoch1)).toBe(true)
    expect(await database.drafts.get(key)).toBeUndefined()
    await repoB.putTransaction(makeTx('tx-normal', '正常记账', 100))
    await repoB.mergeSnapshot({ transactions: [makeTx('tx-backup', '备份恢复', 101)] })
    expect(await repo.restoreDraftIfEmpty(key, draftA, epoch1)).toBe(true)
    expect((await database.drafts.get(key))?.value).toEqual(draftA)

    // 冲突 1：清空后写入了新草稿，撤销旧草稿返回 false 且保留新内容
    expect(await repo.clearDraft(key, epoch1)).toBe(true)
    const draftNew = { input: '刚写的新日记' }
    expect(await repoB.saveDraft(key, draftNew, epoch1)).toBe(true)
    expect(await repo.restoreDraftIfEmpty(key, draftA, epoch1)).toBe(false)
    expect((await database.drafts.get(key))?.value).toEqual(draftNew)

    // 冲突 2：A 清草稿，B 忘 PIN 清空后（此时草稿位为空），A 撤销返回 false 且不复活
    expect(await repo.clearDraft(key, epoch1)).toBe(true)
    await repoB.resetLocalForForgottenPin()
    expect(await database.drafts.get(key)).toBeUndefined()
    expect(await repo.restoreDraftIfEmpty(key, draftNew, epoch1)).toBe(false)
    expect(await database.drafts.get(key)).toBeUndefined()

    // 冲突 3：A 清草稿，B 替换为新账本后，A 撤销返回 false 且不复活
    const { epoch: epoch2 } = await repo.readDraft(key)
    expect(await repo.saveDraft(key, draftA, epoch2)).toBe(true)
    expect(await repo.clearDraft(key, epoch2)).toBe(true)
    await repoB.commitCloudConnection(
      { key: 'cloudSync', value: { enabled: true, syncCode: 'code-x', revision: 1, lastSyncedAt: 1, pendingUpload: false }, updatedAt: 200 },
      { transactions: [makeTx('tx-x', '新账本', 200)] },
      { ledgerId: 'ledger-x', login: 'replace' }
    )
    expect(await repo.restoreDraftIfEmpty(key, draftA, epoch2)).toBe(false)
    expect(await database.drafts.get(key)).toBeUndefined()

    // 冲突 4：A 清草稿，B 普通清库后，A 撤销返回 false
    const { epoch: epoch3 } = await repo.readDraft(key)
    expect(await repo.saveDraft(key, draftA, epoch3)).toBe(true)
    expect(await repo.clearDraft(key, epoch3)).toBe(true)
    await repoB.clearLedger({ mode: 'local' })
    expect(await repo.restoreDraftIfEmpty(key, draftA, epoch3)).toBe(false)
    expect(await database.drafts.get(key)).toBeUndefined()
  })

  it('双实例跨账本顺序反转：B 先替换账本并存新草稿，A 的清空、撤销、编辑、入账与晚到回调均不得污染新账本', async () => {
    const stackB = new UndoStack()
    const repoB = new LedgerRepository(database, stackB)
    const key = 'today:2026-12-23'
    const txDraftKey = 'tx:same-tx'
    const journalDraftKey = 'journal:same-j'
    const draftOld = { input: '旧账本的私人草稿' }
    const draftNew = { input: '新账本的私人草稿' }
    const txDraftNew = { changes: { note: '新账本待保存交易草稿' } }
    const journalDraftNew = { changes: { title: '新账本待保存记事草稿' } }

    // A 在原账本读取草稿与归属代次并写下旧草稿
    await repo.putTransaction(makeTx('same-tx', '旧账目', 100))
    await repo.putJournal(makeJournal('same-j', '旧记事', 100))
    const readA = await repo.readDraft(key)
    const epochA = readA.epoch
    expect(await repo.saveDraft(key, draftOld, epochA)).toBe(true)
    expect(await repo.saveDraft(txDraftKey, { changes: { note: '旧账目草稿' } }, epochA)).toBe(true)
    expect(await repo.saveDraft(journalDraftKey, { changes: { title: '旧记事草稿' } }, epochA)).toBe(true)

    // 顺序反转：B 先替换成另一账本，再存好同日与同 key 新草稿
    await repoB.commitCloudConnection(
      { key: 'cloudSync', value: { enabled: true, syncCode: 'new-book', revision: 1, lastSyncedAt: 1, pendingUpload: false }, updatedAt: 200 },
      {
        transactions: [makeTx('same-tx', '新账本账目', 200)],
        journalEntries: [makeJournal('same-j', '新账本记事', 200)]
      },
      { ledgerId: 'ledger-new', login: 'replace' }
    )
    const readB = await repoB.readDraft(key)
    expect(readB.value).toBeUndefined()
    expect(readB.epoch).not.toBe(epochA)
    expect(await repoB.saveDraft(key, draftNew, readB.epoch)).toBe(true)
    expect(await repoB.saveDraft(txDraftKey, txDraftNew, readB.epoch)).toBe(true)
    expect(await repoB.saveDraft(journalDraftKey, journalDraftNew, readB.epoch)).toBe(true)

    // A 携带旧 epochA 的所有操作都必须在事务内被拒绝，不能删新草稿、写旧草稿或污染新账本
    const beforeUndo = stack.peek()
    expect(await repo.clearDraft(key, epochA)).toBe(false)
    expect(await repo.restoreDraftIfEmpty(key, draftOld, epochA)).toBe(false)
    expect(await repo.saveDraft(key, { input: '旧页继续输入或晚到照片回调' }, epochA)).toBe(false)
    await expect(
      repo.putBatch(
        [makeTx('tx-stale', '旧账晚饭', 300)],
        [makeJournal('j-stale', '旧账日记', 300)],
        'stale-batch',
        [makeAsset('a-stale', 'sha-stale', 300)],
        { key, expectedEpoch: epochA, remaining: { input: '旧剩余草稿' } }
      )
    ).rejects.toMatchObject({ code: 'stale_epoch' })
    await expect(
      repo.saveTransaction(
        { id: 'same-tx', changes: { note: '旧页覆盖新账目' }, draftKey: txDraftKey, expectedEpoch: epochA },
        [makeAsset('a-tx-stale', 'sha-tx-stale', 300)],
        []
      )
    ).rejects.toMatchObject({ code: 'stale_epoch' })
    await expect(
      repo.saveJournal(
        { id: 'same-j', changes: { title: '旧页覆盖新记事' }, draftKey: journalDraftKey, expectedEpoch: epochA },
        [makeAsset('a-j-stale', 'sha-j-stale', 300)],
        []
      )
    ).rejects.toMatchObject({ code: 'stale_epoch' })
    await expect(
      repo.softDeleteTransaction('same-tx', { expectedEpoch: epochA, draftKey: txDraftKey })
    ).rejects.toMatchObject({ code: 'stale_epoch' })
    await expect(
      repo.softDeleteJournal('same-j', { expectedEpoch: epochA, draftKey: journalDraftKey })
    ).rejects.toMatchObject({ code: 'stale_epoch' })

    // 验证新账本与新草稿丝毫未损，且旧栈没有压入新撤销项
    expect(stack.peek()).toBe(beforeUndo)
    expect((await repoB.readDraft(key)).value).toEqual(draftNew)
    expect((await repoB.readDraft(txDraftKey)).value).toEqual(txDraftNew)
    expect((await repoB.readDraft(journalDraftKey)).value).toEqual(journalDraftNew)
    const snap = await repoB.snapshot()
    expect(snap.transactions.map((item) => [item.id, item.note, item.deletedAt])).toEqual([['same-tx', '新账本账目', null]])
    expect(snap.journalEntries.map((item) => [item.id, item.title, item.deletedAt])).toEqual([['same-j', '新账本记事', null]])
    expect(snap.assets).toEqual([])

    // B 携带新代次可正常编辑、入账、清空并撤销
    const editedNew = { input: '新账本晚饭 36 元' }
    expect(await repoB.saveDraft(key, editedNew, readB.epoch)).toBe(true)
    expect(await repoB.clearDraft(key, readB.epoch)).toBe(true)
    expect(await repoB.restoreDraftIfEmpty(key, editedNew, readB.epoch)).toBe(true)
    expect(await repoB.putBatch([makeTx('tx-new', '新账晚饭', 400)], [], 'new-batch', [], { key, expectedEpoch: readB.epoch })).toBe(1)
    expect((await repoB.readDraft(key)).value).toBeUndefined()
  })

  it('草稿与带草稿写入禁止无令牌绕过，同页清库后重新读取可继续正常编辑清空与入账', async () => {
    const key = 'today:2026-12-23'
    await repo.putTransaction(makeTx('tx-1', '原账目', 100))
    await repo.putJournal(makeJournal('j-1', '原记事', 100))
    const { epoch: epoch1 } = await repo.readDraft(key)
    expect(await repo.saveDraft(key, { input: '待提交草稿' }, epoch1)).toBe(true)

    // 空令牌 / 运行时缺失令牌一律拒绝，不修改草稿也不入账
    expect(await repo.saveDraft(key, { input: '无令牌写入' }, '')).toBe(false)
    expect(await repo.clearDraft(key, '')).toBe(false)
    expect(await repo.restoreDraftIfEmpty('today:2026-12-24', { input: '无令牌恢复' }, '')).toBe(false)
    await expect(
      repo.putBatch([makeTx('tx-bypass', '无令牌入账', 200)], [], 'bypass', [], { key, expectedEpoch: '' })
    ).rejects.toMatchObject({ code: 'stale_epoch' })
    await expect(
      repo.saveTransaction({ id: 'tx-1', changes: { note: '无令牌编辑' }, draftKey: 'tx:tx-1', expectedEpoch: '' })
    ).rejects.toMatchObject({ code: 'stale_epoch' })
    await expect(
      repo.saveTransaction({ id: 'tx-1', changes: { note: '运行时缺令牌' }, draftKey: 'tx:tx-1' } as never)
    ).rejects.toMatchObject({ code: 'stale_epoch' })
    await expect(
      repo.saveJournal({ id: 'j-1', changes: { title: '无令牌编辑' }, draftKey: 'journal:j-1', expectedEpoch: '' })
    ).rejects.toMatchObject({ code: 'stale_epoch' })
    await expect(
      repo.softDeleteTransaction('tx-1', { expectedEpoch: '', draftKey: 'tx:tx-1' })
    ).rejects.toMatchObject({ code: 'stale_epoch' })
    await expect(
      repo.softDeleteJournal('j-1', { expectedEpoch: '', draftKey: 'journal:j-1' })
    ).rejects.toMatchObject({ code: 'stale_epoch' })
    expect((await database.drafts.get(key))?.value).toEqual({ input: '待提交草稿' })
    expect((await repo.snapshot()).transactions.map((item) => [item.id, item.note])).toEqual([['tx-1', '原账目']])

    // 模拟同页清演示（clearLedger）后旧回调失效，重新 readDraft 获取新代次后可立即继续输入、清空、撤销和入账
    await repo.clearLedger()
    expect(await repo.saveDraft(key, { input: '清库前晚到回调' }, epoch1)).toBe(false)
    expect(await repo.clearDraft(key, epoch1)).toBe(false)
    const { value: afterClear, epoch: epoch2 } = await repo.readDraft(key)
    expect(afterClear).toBeUndefined()
    expect(epoch2).not.toBe(epoch1)
    expect(await repo.saveDraft(key, { input: '清演示后新写 18 元' }, epoch2)).toBe(true)
    expect(await repo.clearDraft(key, epoch2)).toBe(true)
    expect(await repo.restoreDraftIfEmpty(key, { input: '清演示后新写 18 元' }, epoch2)).toBe(true)
    expect(await repo.putBatch([makeTx('tx-after-clear', '清演示后入账', 300)], [], 'after-clear', [], { key, expectedEpoch: epoch2 })).toBe(1)
    expect((await database.drafts.get(key))).toBeUndefined()
    expect((await repo.snapshot()).transactions.map((item) => item.id)).toEqual(['tx-after-clear'])
  })

  it('切换值得后若已合并新金额或备注，撤销拒绝覆盖且不抬高时间戳（无冲突仍可撤销）', async () => {
    await repo.putTransaction(makeTx('tx-worthy-higher', '原午饭', 100))
    await repo.saveTransaction({ id: 'tx-worthy-higher', changes: { worthy: true } })
    const higherAction = stack.peek()
    const writtenHigher = (await database.transactions.get('tx-worthy-higher'))!
    const mergedHigher: Transaction = {
      ...writtenHigher,
      amountCents: 2800,
      note: '已合并午饭',
      updatedAt: writtenHigher.updatedAt + 100
    }
    await repo.mergeSnapshot({ ...empty(), transactions: [mergedHigher] }, { recordUndo: false })
    expect(await stack.undo(higherAction!)).toBe(false)
    const afterHigher = (await database.transactions.get('tx-worthy-higher'))!
    expect(afterHigher).toMatchObject({ amountCents: 2800, note: '已合并午饭', worthy: true, updatedAt: mergedHigher.updatedAt })

    await repo.putTransaction(makeTx('tx-worthy-same', '原晚饭', 200))
    await repo.saveTransaction({ id: 'tx-worthy-same', changes: { worthy: true } })
    const sameAction = stack.peek()
    const writtenSame = (await database.transactions.get('tx-worthy-same'))!
    const mergedSame: Transaction = {
      ...writtenSame,
      amountCents: 3600,
      note: '同代新备注',
      updatedAt: writtenSame.updatedAt
    }
    await database.transactions.put(mergedSame)
    expect(await stack.undo(sameAction!)).toBe(false)
    const afterSame = (await database.transactions.get('tx-worthy-same'))!
    expect(afterSame).toMatchObject({ amountCents: 3600, note: '同代新备注', worthy: true, updatedAt: writtenSame.updatedAt })

    await repo.putTransaction(makeTx('tx-worthy-clean', '无冲突账目', 300))
    await repo.saveTransaction({ id: 'tx-worthy-clean', changes: { worthy: true } })
    const cleanAction = stack.peek()
    expect(await stack.undo(cleanAction!)).toBe(true)
    const afterClean = (await database.transactions.get('tx-worthy-clean'))!
    expect(afterClean.worthy).toBe(false)
  })
})
