import { useEffect, useLayoutEffect, useRef } from 'react'
import type { UndoAction } from '../db/repository'
import type { Notice } from '../lib/notice'
import { useExit } from './kit'
import { hasLayer } from './ui'

const SHOWN = 5200
const LEDGER_SHOWN = 15000

export function Toast({ notice, onExpire, onUndo }: { notice: Notice; onExpire: () => void; onUndo: (action: UndoAction) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useExit(ref)
  const { action } = notice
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
    position()
    window.addEventListener('scroll', position, true)
    return () => { observer.disconnect(); window.removeEventListener('scroll', position, true) }
  }, [action])
  const remaining = useRef(action?.scope === 'ledger' ? LEDGER_SHOWN : SHOWN)
  const held = Boolean(notice.held)
  useEffect(() => {
    let timer = 0
    let startedAt: number | null = null
    const run = () => {
      if (held && hasLayer()) {
        timer = window.setTimeout(run, 200)
        return
      }
      if (remaining.current <= 0) {
        onExpire()
        return
      }
      startedAt = Date.now()
      timer = window.setTimeout(() => {
        remaining.current = 0
        startedAt = null
        onExpire()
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
  return <div ref={ref} className="toast" role="status"><span>{notice.message}</span>{action && <button type="button" onClick={() => onUndo(action)}>撤销</button>}</div>
}
