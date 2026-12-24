import type { UndoAction } from '../db/repository'

export interface FeedbackNotice { id: number; message: string }

/**
 * held：打开弹层时留下来的那条，等弹层关了再开始计时，免得没看见就没了。
 * feedback：整本撤销还在时收到的即时普通反馈，与整本提示同时可见、独立到期，不顶掉撤销也不延后。
 */
export interface Notice {
  id: number
  message: string
  action?: UndoAction
  after?: Notice
  held?: boolean
  feedback?: FeedbackNotice
  duration?: number
}

/** 新提示入队：整本撤销期间，自动入账排进 after，普通反馈即时并行显示，新可撤销操作直接接管。 */
export function enqueueNotice(current: Notice | null, next: Notice, automatic = false): Notice {
  if (current?.action?.scope === 'ledger') {
    if (automatic) return { ...current, after: next }
    if (!next.action) return { ...current, feedback: { id: next.id, message: next.message } }
  }
  if (!next.action && current?.after) return { ...next, after: current.after }
  return next
}

/** 主提示到期：若仍有未到期的即时反馈，保留其剩余时长继续显示，再接排队的 after。 */
export function expireNotice(current: Notice | null, feedbackLeft = 0): Notice | null {
  if (!current) return null
  if (current.feedback && feedbackLeft > 0) {
    return { id: current.feedback.id, message: current.feedback.message, after: current.after, duration: feedbackLeft }
  }
  return current.after ?? null
}

/** 整本提示附带的即时反馈独立到期，不影响整本撤销及其剩余时间。 */
export function expireNoticeFeedback(current: Notice | null, id: number): Notice | null {
  if (!current?.feedback || current.feedback.id !== id) return current
  const { feedback: _, ...rest } = current
  return rest
}

/** 打开弹层时收起当前提示；整本撤销和排在后面的「已自动入账」留下来接着显示。 */
export function dismissed(current: Notice | null): Notice | null {
  if (current?.action?.scope === 'ledger') {
    if (current.feedback) {
      const { feedback: _, ...rest } = current
      return { ...rest, held: true }
    }
    return current.held ? current : { ...current, held: true }
  }
  if (current?.after) return { ...current.after, held: true }
  return current?.held ? current : null
}

/** 给抽屉内联提示用的当前普通反馈文案（不把带撤销动作的提示误当表单错误）。 */
export function feedbackMessage(current: Notice | null): string | undefined {
  if (!current) return undefined
  if (current.feedback) return current.feedback.message
  return current.action ? undefined : current.message
}
