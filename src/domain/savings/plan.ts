import { addDays, daysBetween } from '../../lib/date'
import type { SavingsGoal } from '../types'

export interface SavingsPlan {
  /** done 攒够了；overdue 过了计划日期还没攒够；其余按最近的速度和计划日期比 */
  status: 'done' | 'overdue' | 'idle' | 'ontrack' | 'late'
  leftCents: number
  /** 到计划日期还有几天，今天也算一天 */
  daysLeft: number
  /** 从今天起平均每天要存多少，取整到元 */
  perDayCents: number
  /** 今天还该存多少，今天已存的会扣掉 */
  dueTodayCents: number
  savedTodayCents: number
  /** 按最近的速度哪天能攒够；最近没存过，或要十年以上就没有 */
  etaDate?: string
}

const WINDOW = 30
const YUAN = 100

/** 最近 30 天平均每天存多少。刚开始存时至少按 7 天摊，免得第一天就显得飞快。 */
function pace(goal: SavingsGoal, today: string): number {
  const liveDeposits = goal.deposits.filter((item) => !item.deletedAt)
  const recent = liveDeposits.filter((item) => item.date <= today && daysBetween(item.date, today) < WINDOW)
  if (!recent.length) return 0
  const first = liveDeposits.reduce((date, item) => item.date < date ? item.date : date, today)
  const days = Math.min(WINDOW, Math.max(7, daysBetween(first, today) + 1))
  return recent.reduce((sum, item) => sum + item.amountCents, 0) / days
}

export function savingsPlan(goal: SavingsGoal, today: string): SavingsPlan {
  const leftCents = Math.max(0, goal.targetCents - goal.currentCents)
  const daysLeft = Math.max(0, daysBetween(today, goal.deadline) + 1)
  const liveDeposits = goal.deposits.filter((item) => !item.deletedAt)
  const savedTodayCents = Math.max(0, liveDeposits.filter((item) => item.date === today).reduce((sum, item) => sum + item.amountCents, 0))
  if (!leftCents) return { status: 'done', leftCents, daysLeft, perDayCents: 0, dueTodayCents: 0, savedTodayCents }
  const speed = pace(goal, today)
  const wait = speed > 0 ? Math.ceil(leftCents / speed) : Infinity
  const etaDate = wait <= 3650 ? addDays(today, wait) : undefined
  if (!daysLeft) return { status: 'overdue', leftCents, daysLeft, perDayCents: 0, dueTodayCents: 0, savedTodayCents, etaDate }
  const morning = leftCents + savedTodayCents
  const perDayCents = Math.min(morning, Math.ceil(morning / daysLeft / YUAN) * YUAN)
  return {
    status: speed <= 0 ? 'idle' : etaDate && etaDate <= goal.deadline ? 'ontrack' : 'late',
    leftCents, daysLeft, perDayCents, savedTodayCents, etaDate,
    dueTodayCents: Math.min(leftCents, Math.max(0, perDayCents - savedTodayCents))
  }
}

/** 「每天存多少」换算成计划日期，从今天开始存。 */
export function deadlineFor(leftCents: number, dailyCents: number, today: string): string {
  return addDays(today, Math.max(1, Math.ceil(leftCents / dailyCents)) - 1)
}

export const openGoals = (goals: SavingsGoal[]) => goals.filter((item) => !item.deletedAt && !item.boughtAt).sort((a, b) => a.deadline.localeCompare(b.deadline))
