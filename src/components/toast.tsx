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
  useEffect(() => {
    let timer: number
    const duration = action?.scope === 'ledger' ? LEDGER_SHOWN : SHOWN
    const start = () => { timer = notice.held && hasLayer() ? window.setTimeout(start, 200) : window.setTimeout(onExpire, duration) }
    start()
    return () => window.clearTimeout(timer)
  }, [notice.id, notice.held, action?.scope, onExpire])
  return <div ref={ref} className="toast" role="status"><span>{notice.message}</span>{action && <button type="button" onClick={() => onUndo(action)}>撤销</button>}</div>
}
