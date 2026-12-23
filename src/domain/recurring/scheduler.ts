import { addDays, daysInMonth, toISO, weekday } from '../../lib/date'
import type { RecurringRule, Transaction } from '../types'

export interface DueRule {
  rule: RecurringRule
  /** 到期还没处理的日期，从早到晚 */
  dates: string[]
}

/** 和云端对账的情况：ready 对过了（没开同步也算），waiting 还在对，offline 连不上。 */
export type CloudCheck = 'ready' | 'waiting' | 'offline'

function fallsOn(rule: RecurringRule, date: string): boolean {
  if (rule.cadence === 'daily') return true
  if (rule.cadence === 'weekly') return rule.dayOfPeriod === (weekday(date) || 7)
  return Math.min(rule.dayOfPeriod!, daysInMonth(date.slice(0, 7))) === Number(date.slice(8))
}

/** 从哪天起算到期。旧规则没记起始日：触发过的接着上次算，没触发过的从最后改动那天算。 */
function startOf(rule: RecurringRule): string {
  return rule.startDate ?? (rule.lastTriggeredDate ? addDays(rule.lastTriggeredDate, 1) : toISO(new Date(rule.updatedAt)))
}

/** 撤销 date 那一期时要还原成的规则。没触发过的旧规则靠改动时间起算，时间戳会变，得把起点记下来。 */
export function beforeDate(rule: RecurringRule, date: string): RecurringRule {
  if (rule.startDate || rule.lastTriggeredDate) return rule
  const start = startOf(rule)
  return { ...rule, lastTriggeredDate: addDays(start < date ? start : date, -1) }
}

/** 到期还没入账也没跳过的日期，最多往回找一年。 */
export function pendingDates(rule: RecurringRule, today: string): string[] {
  if (rule.deletedAt || !rule.enabled || rule.dayOfPeriod === null) return []
  // 别的设备时钟快了，旧规则的改动时间会落在今天以后
  let date = startOf(rule)
  if (!rule.startDate && date > today && !rule.lastTriggeredDate) date = today
  if (rule.lastTriggeredDate && rule.lastTriggeredDate >= date) date = addDays(rule.lastTriggeredDate, 1)
  const oldest = addDays(today, -366)
  const dates: string[] = []
  for (date = date < oldest ? oldest : date; date <= today; date = addDays(date, 1)) if (fallsOn(rule, date)) dates.push(date)
  return dates
}

/** 分成直接入账的和要问一句的。漏掉的那几天可能已在别处记过，没把握时不自动补。 */
export function planRecurring(rules: RecurringRule[], today: string, cloud: CloudCheck): { post: DueRule[]; ask: DueRule[] } {
  const plan = { post: [] as DueRule[], ask: [] as DueRule[] }
  for (const rule of rules) {
    const dates = pendingDates(rule, today)
    if (!dates.length) continue
    const late = dates[0] < today
    if (cloud === 'waiting' && (late || rule.autoPost)) continue
    // 旧规则漏掉的日子，用户可能已经手动记过，第一次先问
    const sure = !late || (rule.startDate && cloud === 'ready')
    plan[rule.autoPost && sure ? 'post' : 'ask'].push({ rule, dates })
  }
  return plan
}

export function recurringToTransaction(rule: RecurringRule, date: string, now = new Date()): Transaction {
  return {
    id: crypto.randomUUID(),
    date,
    time: date === toISO(now) ? new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }).format(now) : '12:00',
    type: rule.type,
    amountCents: rule.amountCents,
    categoryId: rule.categoryId,
    accountId: rule.accountId,
    note: rule.title,
    tags: ['固定收支'],
    worthy: false,
    source: 'recurring',
    updatedAt: Date.now(),
    deletedAt: null
  }
}
