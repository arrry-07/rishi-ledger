import { describe, expect, it } from 'vitest'
import { deadlineFor, savingsPlan } from '../src/domain/savings/plan'
import { mergeLedgers } from '../src/domain/sync/mergeEngine'
import type { LedgerSnapshot, SavingsGoal } from '../src/domain/types'

const TODAY = '2026-12-20'
const goal = (patch: Partial<SavingsGoal> = {}): SavingsGoal => ({ id: 'g', name: '耳机', targetCents: 100_000, currentCents: 0, deadline: '2026-12-29', deposits: [], updatedAt: 1, deletedAt: null, ...patch })
const put = (id: string, date: string, amountCents: number) => ({ id, date, amountCents })

describe('攒钱计划', () => {
  it('还没开始存时，把差额平摊到剩下的每一天，今天也算', () => {
    expect(savingsPlan(goal(), TODAY)).toMatchObject({ status: 'idle', leftCents: 100_000, daysLeft: 10, perDayCents: 10_000, dueTodayCents: 10_000, etaDate: undefined })
  })
  it('今天存过的从今天该存的里扣掉，每天的数不会跟着变', () => {
    expect(savingsPlan(goal({ currentCents: 4_000, deposits: [put('a', TODAY, 4_000)] }), TODAY)).toMatchObject({ perDayCents: 10_000, dueTodayCents: 6_000, savedTodayCents: 4_000 })
    expect(savingsPlan(goal({ currentCents: 30_000, deposits: [put('a', TODAY, 30_000)] }), TODAY).dueTodayCents).toBe(0)
  })
  it('今天取出过，不会算成负的已存', () => {
    expect(savingsPlan(goal({ currentCents: 10_000, deposits: [put('a', TODAY, -5_000)] }), TODAY)).toMatchObject({ savedTodayCents: 0, perDayCents: 9_000, dueTodayCents: 9_000 })
  })
  it('每天的数取整到元，但不超过还差的钱', () => {
    expect(savingsPlan(goal({ targetCents: 10_050 }), TODAY).perDayCents).toBe(1_100)
    expect(savingsPlan(goal({ targetCents: 50 }), TODAY).perDayCents).toBe(50)
  })
  it('按最近 30 天的速度推算日期，并和计划比快慢', () => {
    const steady = Array.from({ length: 30 }, (_, index) => put(`d${index}`, `2026-${index < 10 ? '11' : '12'}-${String(index < 10 ? 21 + index : index - 9).padStart(2, '0')}`, 1_000))
    const base = { currentCents: 30_000, targetCents: 40_000, deposits: steady }
    expect(savingsPlan(goal({ ...base, deadline: '2026-12-30' }), TODAY)).toMatchObject({ status: 'ontrack', etaDate: '2026-12-30' })
    expect(savingsPlan(goal({ ...base, deadline: '2026-12-29' }), TODAY)).toMatchObject({ status: 'late', etaDate: '2026-12-30' })
  })
  it('第一天存的钱至少按 7 天摊，不会显得飞快', () => {
    expect(savingsPlan(goal({ currentCents: 7_000, targetCents: 17_000, deposits: [put('a', TODAY, 7_000)] }), TODAY).etaDate).toBe('2026-12-30')
  })
  it('很久没存就没有推算日期', () => {
    expect(savingsPlan(goal({ currentCents: 7_000, deposits: [put('a', '2026-10-01', 7_000)] }), TODAY)).toMatchObject({ status: 'idle', etaDate: undefined })
  })
  it('攒够和过期', () => {
    expect(savingsPlan(goal({ currentCents: 120_000 }), TODAY)).toMatchObject({ status: 'done', leftCents: 0, dueTodayCents: 0 })
    expect(savingsPlan(goal({ deadline: '2026-12-19' }), TODAY)).toMatchObject({ status: 'overdue', daysLeft: 0, dueTodayCents: 0 })
  })
  it('每天存多少换算成日期', () => {
    expect(deadlineFor(100_000, 10_000, TODAY)).toBe('2026-12-29')
    expect(deadlineFor(100, 10_000, TODAY)).toBe(TODAY)
  })
})

describe('两台设备的攒钱记录合并', () => {
  const ledger = (item: SavingsGoal): LedgerSnapshot => ({ accounts: [], categories: [], transactions: [], journalEntries: [], assets: [], recurringRules: [], savingsGoals: [item], meta: [] })
  // 5000 是没有明细的起始金额
  const phone = goal({ currentCents: 8_000, deposits: [put('a', TODAY, 1_000), put('b', TODAY, 2_000)], updatedAt: 5 })
  const laptop = goal({ name: '新耳机', currentCents: 10_000, deposits: [put('a', TODAY, 1_000), put('c', TODAY, 4_000)], updatedAt: 6 })

  it('两边各存的一笔都留下，其余字段用较新的', () => {
    for (const [one, two] of [[phone, laptop], [laptop, phone]]) {
      const merged = mergeLedgers(ledger(one), ledger(two)).snapshot.savingsGoals[0]
      expect(merged).toMatchObject({ name: '新耳机', currentCents: 12_000 })
      expect(merged.deposits.map((item) => item.id).sort()).toEqual(['a', 'b', 'c'])
    }
  })
  it('重复合并结果不变', () => {
    const once = mergeLedgers(ledger(phone), ledger(laptop)).snapshot
    expect(mergeLedgers(once, ledger(phone)).snapshot.savingsGoals).toEqual(once.savingsGoals)
  })
  it('较新的删除照样生效', () => {
    expect(mergeLedgers(ledger(phone), ledger({ ...laptop, deletedAt: 6 })).snapshot.savingsGoals[0].deletedAt).toBe(6)
  })
})
