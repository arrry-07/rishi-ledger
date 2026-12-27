import { useEffect, useLayoutEffect, useRef } from 'react'
import type { UndoAction } from '../db/repository'
import type { Notice } from '../lib/notice'
import { useExit } from './kit'
import { hasLayer } from './ui'

const SHOWN = 5200
const LEDGER_SHOWN = 15000

export function Toast({
  notice,
  onExpire,
  onFeedbackExpire,
  onUndo
}: {
  notice: Notice
  onExpire: (feedbackLeft?: number) => void
  onFeedbackExpire: (id: number) => void
  onUndo: (action: UndoAction) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useExit(ref)
  const { action, feedback } = notice
  useLayoutEffect(() => {
    const node = ref.current
    if (!action || !node) return
    let raf = 0
    let above = node.classList.contains('above-review')
    const position = () => {
      raf = 0
      const review = document.querySelector('.review')
      if (!review) {
        if (above) {
          above = false
          node.classList.remove('above-review')
        }
        return
      }
      const card = review.getBoundingClientRect()
      const bar = node.getBoundingClientRect()
      const next = bar.top < card.bottom && bar.bottom > card.top && bar.left < card.right && bar.right > card.left
      if (next !== above) {
        above = next
        node.classList.toggle('above-review', next)
      }
    }
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(position)
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(document.body)
    observer.observe(node)
    position()
    window.addEventListener('scroll', schedule, { passive: true, capture: true })
    return () => {
      if (raf) cancelAnimationFrame(raf)
      observer.disconnect()
      window.removeEventListener('scroll', schedule, true)
    }
  }, [action])
  const remaining = useRef(notice.duration ?? (action?.scope === 'ledger' ? LEDGER_SHOWN : SHOWN))
  const feedbackId = feedback?.id
  const latestFeedbackId = useRef(feedbackId)
  latestFeedbackId.current = feedbackId
  const feedbackState = useRef<{ id: number; endsAt: number } | null>(null)
  useEffect(() => {
    if (feedbackId === undefined) {
      feedbackState.current = null
      return
    }
    const state = { id: feedbackId, endsAt: Date.now() + SHOWN }
    feedbackState.current = state
    const timer = window.setTimeout(() => {
      state.endsAt = 0
      onFeedbackExpire(feedbackId)
    }, SHOWN)
    return () => window.clearTimeout(timer)
  }, [feedbackId, onFeedbackExpire])
  const held = Boolean(notice.held)
  useEffect(() => {
    let timer = 0
    let startedAt: number | null = null
    const finish = () => {
      const id = latestFeedbackId.current
      const state = feedbackState.current
      const left = id === undefined ? 0 : state?.id === id ? Math.max(0, state.endsAt - Date.now()) : SHOWN
      onExpire(left)
    }
    const run = () => {
      if (held && hasLayer()) {
        timer = window.setTimeout(run, 200)
        return
      }
      if (remaining.current <= 0) {
        finish()
        return
      }
      startedAt = Date.now()
      timer = window.setTimeout(() => {
        remaining.current = 0
        startedAt = null
        finish()
      }, remaining.current)
    }
    run()
    return () => {
      window.clearTimeout(timer)
      if (startedAt !== null) {
        remaining.current = Math.max(0, remaining.current - Math.max(0, Date.now() - startedAt))
      }
    }
  }, [held, onExpire])
  return <div ref={ref} className={`toast ${feedback ? 'toast-stack' : ''}`} role="status">
    {feedback ? <>
      <span>{feedback.message}</span>
      <div className="toast-sub">
        <span>{notice.message}</span>
        {action && <button type="button" onClick={() => onUndo(action)}>撤销</button>}
      </div>
    </> : <>
      <span>{notice.message}</span>
      {action && <button type="button" onClick={() => onUndo(action)}>撤销</button>}
    </>}
  </div>
}
