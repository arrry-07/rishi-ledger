import type { RecurringRule, Transaction } from '../types'

function dayOfWeek(date: string): number {
  return new Date(`${date}T12:00:00`).getDay() || 7
}

export function dueRecurringRules(rules: RecurringRule[], today: string): RecurringRule[] {
  const day = Number(today.slice(8, 10))
  const weekDay = dayOfWeek(today)
  return rules.filter((rule) => {
    if (rule.deletedAt || !rule.enabled || rule.dayOfPeriod === null || rule.lastTriggeredDate === today) return false
    if (rule.cadence === 'daily') return true
    if (rule.cadence === 'weekly') return rule.dayOfPeriod === weekDay
    return Math.min(rule.dayOfPeriod, new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0).getDate()) === day
  })
}

export function recurringToTransaction(rule: RecurringRule, today: string, now = new Date()): Transaction {
  return {
    id: crypto.randomUUID(),
    date: today,
    time: new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }).format(now),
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
