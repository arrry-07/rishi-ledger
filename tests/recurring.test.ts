import { describe, expect, it } from 'vitest'
import { pendingDates, planRecurring, recurringToTransaction } from '../src/domain/recurring/scheduler'
import type { RecurringRule } from '../src/domain/types'

const at = (day: string) => new Date(`${day}T09:00:00`).getTime()
const make = (patch: Partial<RecurringRule> = {}): RecurringRule => ({
  id: 'rent', title: '房租', type: 'expense', amountCents: 100_000, categoryId: 'c', accountId: 'a',
  cadence: 'monthly', dayOfPeriod: 1, autoPost: false, enabled: true,
  startDate: '2026-09-10', lastTriggeredDate: '2026-11-01', updatedAt: at('2026-11-01'), deletedAt: null, ...patch
})

describe('固定收支到期', () => {
  it('到期那天没打开，之后一直算没处理，处理过就不再出现', () => {
    expect(pendingDates(make(), '2026-11-30')).toEqual([])
    for (const today of ['2026-12-01', '2026-12-02', '2026-12-31']) expect(pendingDates(make(), today)).toEqual(['2026-12-01'])
    expect(pendingDates(make({ lastTriggeredDate: '2026-12-01' }), '2026-12-31')).toEqual([])
  })

  it('漏了几期就列几期，31 号遇到小月算最后一天', () => {
    expect(pendingDates(make({ dayOfPeriod: 31, lastTriggeredDate: '2027-01-31' }), '2027-04-30')).toEqual(['2027-02-28', '2027-03-31', '2027-04-30'])
    expect(pendingDates(make({ cadence: 'weekly', dayOfPeriod: 7, lastTriggeredDate: '2026-12-06' }), '2026-12-21')).toEqual(['2026-12-13', '2026-12-20'])
    expect(pendingDates(make({ cadence: 'daily', lastTriggeredDate: '2026-12-18' }), '2026-12-20')).toEqual(['2026-12-19', '2026-12-20'])
  })

  it('不补规则生效以前的日子：新建的从当天算，停用期间的不算', () => {
    expect(pendingDates(make({ startDate: '2026-12-23', lastTriggeredDate: null }), '2026-12-31')).toEqual([])
    expect(pendingDates(make({ startDate: '2026-12-23', lastTriggeredDate: null }), '2027-01-02')).toEqual(['2027-01-01'])
    expect(pendingDates(make({ startDate: '2026-12-23', lastTriggeredDate: '2026-09-01' }), '2026-12-31')).toEqual([])
    expect(pendingDates(make({ enabled: false }), '2026-12-31')).toEqual([])
    expect(pendingDates(make({ deletedAt: 1 }), '2026-12-31')).toEqual([])
    expect(pendingDates(make({ dayOfPeriod: null }), '2026-12-31')).toEqual([])
  })

  it('旧规则没有起始日：触发过的接着上次算，没触发过的从最后改动那天算', () => {
    const old = { startDate: undefined }
    expect(pendingDates(make(old), '2026-12-05')).toEqual(['2026-12-01'])
    expect(pendingDates(make({ ...old, lastTriggeredDate: null, updatedAt: at('2026-12-05') }), '2026-12-31')).toEqual([])
    expect(pendingDates(make({ ...old, lastTriggeredDate: null, updatedAt: at('2026-11-20') }), '2026-12-31')).toEqual(['2026-12-01'])
    // 另一台设备的时钟快几天，当天到期的仍要算
    expect(pendingDates(make({ ...old, lastTriggeredDate: null, updatedAt: at('2026-12-09') }), '2026-12-01')).toEqual(['2026-12-01'])
  })

  it('时间戳或日期坏掉时最多往回找一年', () => {
    expect(pendingDates(make({ cadence: 'daily', startDate: undefined, lastTriggeredDate: null, updatedAt: 22 }), '2026-12-20').length).toBeLessThanOrEqual(367)
    expect(pendingDates(make({ lastTriggeredDate: '坏日期' }), '2026-12-20')).toEqual([])
  })

  it('自动入账的直接补，其余问一句', () => {
    const auto = make({ id: 'auto', autoPost: true })
    const ask = make({ id: 'ask' })
    const plan = planRecurring([auto, ask], '2026-12-05', 'ready')
    expect(plan.post).toEqual([{ rule: auto, dates: ['2026-12-01'] }])
    expect(plan.ask).toEqual([{ rule: ask, dates: ['2026-12-01'] }])
  })

  it('旧的自动规则漏掉的先问一次，当天到期的照旧直接记', () => {
    const old = make({ autoPost: true, startDate: undefined })
    expect(planRecurring([old], '2026-12-01', 'ready').post).toHaveLength(1)
    const late = planRecurring([old], '2027-01-01', 'ready')
    expect(late.post).toEqual([])
    expect(late.ask).toEqual([{ rule: old, dates: ['2026-12-01', '2027-01-01'] }])
  })

  it('开了云同步：没对完账先等，连不上时漏掉的改为询问', () => {
    const auto = make({ id: 'auto', autoPost: true })
    const ask = make({ id: 'ask' })
    expect(planRecurring([auto, ask], '2026-12-05', 'waiting')).toEqual({ post: [], ask: [] })
    expect(planRecurring([auto, ask], '2026-12-01', 'waiting')).toEqual({ post: [], ask: [{ rule: ask, dates: ['2026-12-01'] }] })
    expect(planRecurring([auto], '2026-12-05', 'offline')).toEqual({ post: [], ask: [{ rule: auto, dates: ['2026-12-01'] }] })
    expect(planRecurring([auto], '2026-12-01', 'offline').post).toHaveLength(1)
  })

  it('补记的流水落在原到期日', () => {
    const now = new Date('2026-12-05T21:30:00')
    expect(recurringToTransaction(make(), '2026-12-01', now)).toMatchObject({ date: '2026-12-01', time: '12:00', amountCents: 100_000, source: 'recurring' })
    expect(recurringToTransaction(make(), '2026-12-05', now)).toMatchObject({ date: '2026-12-05', time: '21:30' })
  })
})
