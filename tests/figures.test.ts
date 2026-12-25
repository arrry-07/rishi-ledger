import { describe, expect, it } from 'vitest'
import { createDemoLedger } from '../src/db/demoSeed'
import type { LedgerSnapshot, Transaction } from '../src/domain/types'
import { backupReminder, budgetFigures, echoNote, echoTitle, pastDays, syncReminder, weekSpending } from '../src/features/today/figures'
import { backupLabel, backupStale, daysSinceBackup } from '../src/lib/backup'
import { buildIndex } from '../src/lib/ledger'
import { dismissed, enqueueNotice, expireNotice, expireNoticeFeedback, feedbackMessage } from '../src/lib/notice'
import { readPlace } from '../src/lib/route'

const NOW = new Date('2026-12-22T12:00:00+08:00')
const demo: LedgerSnapshot = { ...createDemoLedger(NOW), assets: [], meta: [] }
const ix = buildIndex(demo)
const spend = (id: string, date: string, amountCents: number, categoryId = 'cat-food'): Transaction => ({ id, date, time: '08:00', type: 'expense', amountCents, categoryId, accountId: 'account-wechat', note: id, tags: [], worthy: false, source: 'manual', updatedAt: 1, deletedAt: null })
const withTx = (...items: Transaction[]) => buildIndex({ ...demo, transactions: [...demo.transactions, ...items] })

describe('预算', () => {
  it('这个月：还能花多少，含今天剩 10 天', () => {
    const got = budgetFigures(ix, '2026-12', '2026-12-22')
    expect(got).toMatchObject({ totalCents: 365000, spentCents: 66600, leftCents: 298400, daysLeft: 10, perDayCents: 29840 })
    expect(Math.round(got.pace)).toBe(71)
    expect(got.categories.slice(0, 2).map(({ item, usedCents }) => [item.name, usedCents])).toEqual([['学习成长', 26700], ['餐饮', 18300]])
  })
  it('超支：剩余是负数，每天能花的归零，超的分类排最前', () => {
    const got = budgetFigures(withTx(spend('大餐', '2026-12-22', 322640)), '2026-12', '2026-12-22')
    expect(got.leftCents).toBe(365000 - 66600 - 322640)
    expect(got.perDayCents).toBe(0)
    expect(got.categories[0].item.name).toBe('餐饮')
  })
  it('过去的月份不算剩几天', () => { expect(budgetFigures(ix, '2026-11', '2026-12-22')).toMatchObject({ daysLeft: 0, perDayCents: 0, pace: 100 }) })
})

describe('七天和前几天', () => {
  it('跨年仍按本地日期和月边界聚合，计入转账笔数但排除转账金额', () => {
    const items: Transaction[] = [
      spend('一月支出', '2030-01-01', 940),
      { ...spend('十二月转账', '2029-12-31', 900000), type: 'transfer', targetAccountId: 'account-bank' },
      { ...spend('十二月收入', '2029-12-31', 6750), type: 'income' },
      spend('十二月支出', '2029-12-31', 1305),
      { ...spend('转账一天', '2029-12-29', 700000), type: 'transfer', targetAccountId: 'account-bank' },
      { ...spend('已删除', '2029-12-31', 80000), deletedAt: 1 }
    ]
    const mixed = buildIndex({ ...demo, transactions: items, journalEntries: [] })
    expect(budgetFigures(mixed, '2029-12', '2030-01-01')).toMatchObject({ spentCents: 1305, daysLeft: 0 })
    expect(budgetFigures(mixed, '2030-01', '2030-01-01')).toMatchObject({ spentCents: 940, daysLeft: 31 })
    expect(weekSpending(mixed, '2030-01-01').map(({ date, cents }) => [date, cents])).toEqual([
      ['2029-12-26', 0], ['2029-12-27', 0], ['2029-12-28', 0], ['2029-12-29', 0], ['2029-12-30', 0], ['2029-12-31', 1305], ['2030-01-01', 940]
    ])
    expect(pastDays(mixed, '2030-01-01', 3)).toMatchObject({ days: [
      { date: '2029-12-31', title: '十二月收入', expenseCents: 1305, incomeCents: 6750, txCount: 3, transferCount: 1 },
      { date: '2029-12-30', empty: true, expenseCents: 0, incomeCents: 0, txCount: 0, transferCount: 0 },
      { date: '2029-12-29', empty: false, expenseCents: 0, incomeCents: 0, txCount: 1, transferCount: 1 }
    ], more: false })
  })
  it('七天止于这一天，转账不算', () => {
    expect(weekSpending(ix, '2026-12-22').map((item) => item.cents / 100)).toEqual([0, 118, 0, 28, 0, 73, 26])
  })
  it('挨着的三天空着也列，再往前只列有记录的', () => {
    const { days, more } = pastDays(ix, '2026-12-22', 4)
    expect(days.map((item) => [item.date.slice(8), item.title, item.empty])).toEqual([['21', '给朋友的生日小礼物', false], ['20', '没有记录', true], ['19', '公交往返', false], ['17', '讨论毕业设计的晚上', false]])
    expect(days[3]).toMatchObject({ own: true, note: '打印和装订', expenseCents: 11800 })
    expect(more).toBe(true)
  })
  it('第一条记录之前不列，没有记录就是空的', () => {
    expect(pastDays(buildIndex({ ...demo, journalEntries: [], transactions: [spend('一', '2026-12-21', 100)] }), '2026-12-22', 4).days.map((item) => item.date)).toEqual(['2026-12-21'])
    expect(pastDays(buildIndex({ ...demo, journalEntries: [], transactions: [] }), '2026-12-22', 4)).toEqual({ days: [], more: false })
  })
})

describe('提醒', () => {
  const at = (days: number) => [{ key: 'lastBackupAt', value: NOW.getTime() - days * 86_400_000, updatedAt: 0 }]
  it('超过 7 天才提醒备份', () => {
    expect(backupReminder({ ...demo, meta: at(7) }, NOW.getTime())).toBeNull()
    expect(backupReminder({ ...demo, meta: at(12) }, NOW.getTime())).toBe('上次备份是 12\u00A0天前。')
    expect([null, 0, 7, 8].map((days) => backupStale(days))).toEqual([true, false, false, true])
    expect(backupLabel(daysSinceBackup(at(0), NOW.getTime()))).toBe('今天备份过')
    expect(backupLabel(12)).toBe('12\u00A0天前备份')
  })
  it('从没备份过：纯演示和首条不满 7 天不提醒，满 7 天才提醒', () => {
    expect(backupReminder(demo, NOW.getTime())).toBeNull()
    expect(backupReminder({ ...demo, transactions: [...demo.transactions, spend('today', '2026-12-22', 100)] }, NOW.getTime())).toBeNull()
    expect(backupReminder({ ...demo, transactions: [...demo.transactions, spend('week', '2026-12-15', 100)] }, NOW.getTime())).toContain('还没有备份过')
  })
  it('开着云同步：不说数据只在浏览器里，说清照片只在本机', () => {
    const mine = { ...demo, transactions: [...demo.transactions, spend('week', '2026-12-15', 100)] }
    expect(backupReminder(mine, NOW.getTime(), true)).toBe('还没有备份过。云同步不带照片，照片只在这台设备上。')
    expect(backupReminder({ ...demo, meta: at(12) }, NOW.getTime(), true)).toBe('上次备份是 12\u00A0天前。云同步不带照片，照片只在这台设备上。')
    expect(backupReminder(demo, NOW.getTime(), true)).toBeNull()
  })
  it('同步：没开不提醒，离线、出错、时钟偏差各说各的', () => {
    const state = { enabled: true, phase: 'idle' as const, error: null, clockSkewWarning: null }
    expect(syncReminder(state)).toBeNull()
    expect(syncReminder({ ...state, enabled: false, phase: 'offline' })).toBeNull()
    expect(syncReminder({ ...state, phase: 'offline' })).toContain('还没同步')
    expect(syncReminder({ ...state, phase: 'error', error: '口令不对' })).toBe('口令不对')
    expect(syncReminder({ ...state, clockSkewWarning: '时钟差了 10 分钟' })).toBe('时钟差了 10 分钟')
  })
  it('往日回响的说法', () => {
    const echo = demo.journalEntries[0]
    expect(echoTitle(echo, '2026-12-22')).toBe('22\u00A0天前你写过')
    expect(echoNote(echo, '2026-12-22')).toMatch(/^11月30日，和室友/)
    expect(echoTitle(echo, '2027-11-30')).toBe('去年今天你写过')
    expect(echoTitle(echo, '2028-11-30')).toBe('2\u00A0年前的今天你写过')
  })
})

describe('地址和提示条', () => {
  it('设置有二级地址，别的页没有', () => {
    expect(readPlace('#settings/budget')).toEqual({ page: 'settings', section: 'budget' })
    expect(readPlace('#settings')).toEqual({ page: 'settings' })
    expect(readPlace('#calendar/x')).toEqual({ page: 'calendar' })
    expect(readPlace('')).toEqual({ page: 'today' })
  })
  it('坏备份立即报错，保留上一次整本撤销和排队的自动入账', () => {
    const ledger = { id: 1, message: '备份已合并', action: { scope: 'ledger' as const, label: '合并', undo: async () => {} } }
    const auto = { id: 2, message: '固定收支已自动入账' }
    const queued = enqueueNotice(ledger, auto, true)
    const error = { id: 3, message: '没有恢复' }
    const both = enqueueNotice(queued, error)
    expect(feedbackMessage(both)).toBe(error.message)
    expect(both.action).toBe(ledger.action)
    expect(expireNoticeFeedback(both, error.id)).toEqual(queued)
    const tail = expireNotice(both, 500)
    expect(tail).toEqual({ ...error, duration: 500, after: auto })
    expect(expireNotice(tail)).toEqual(auto)
  })

  it('打开弹层收起提示条，排队的自动入账留下来，再开一层也还在', () => {
    const after = { id: 2, message: '2 条固定收支已自动入账' }
    expect(dismissed({ id: 1, message: '已合并' })).toBeNull()
    const kept = dismissed({ id: 1, message: '已合并', after })
    expect(kept).toEqual({ ...after, held: true })
    expect(dismissed(kept)).toBe(kept)
    const ledger = { id: 3, message: '已经清空', action: { scope: 'ledger' as const, label: '清空', undo: async () => {} } }
    expect(dismissed(ledger)).toEqual({ ...ledger, held: true })
  })
})
