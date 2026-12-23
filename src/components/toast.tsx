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
    const position = () => {
      const review = document.querySelector('.review')
      node.classList.remove('above-review')
      if (!review) return
      const card = review.getBoundingClientRect()
      const bar = node.getBoundingClientRect()
      if (bar.top < card.bottom && bar.bottom > card.top && bar.left < card.right && bar.right > card.left) node.classList.add('above-review')
    }
    const observer = new ResizeObserver(position)
    observer.observe(document.body)
    observer.observe(node)
    position()
    window.addEventListener('scroll', position, true)
    return () => { observer.disconnect(); window.removeEventListener('scroll', position, true) }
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
  return <div ref={ref} className="toast" role="status" style={feedback ? { flexDirection: 'column', alignItems: 'stretch', gap: 8 } : undefined}>
    {feedback ? <>
      <span>{feedback.message}</span>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, paddingTop: 8, borderTop: '1px solid color-mix(in oklab, var(--bg) 18%, transparent)', fontSize: '.92em' }}>
        <span style={{ opacity: .88 }}>{notice.message}</span>
        {action && <button type="button" onClick={() => onUndo(action)}>撤销</button>}
      </div>
    </> : <>
      <span>{notice.message}</span>
      {action && <button type="button" onClick={() => onUndo(action)}>撤销</button>}
    </>}
  </div>
}
