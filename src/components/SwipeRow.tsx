import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { triggerFeedback } from '../lib/feedback'
import { applyRubberBand, isEdgeBackGesture, SpringDriver, undoRubberBand } from '../lib/spring'
import { Icon, type IconName } from './icons'
import { quiet } from './motion'

export interface SwipeAction {
  label: string
  icon: IconName
  tone: 'worthy' | 'delete'
  onTrigger: () => void
}

const RIGHT_THRESHOLD = 72
const LEFT_THRESHOLD = 68
const MAX_DRAG = 108
const FLING_MIN_OFFSET = 42
const FLING_VELOCITY = 750

interface DragState {
  pointerId: number
  startX: number
  startY: number
  originX: number
  baseRaw: number
  raw: number
  lastX: number
  lastTime: number
  vx: number
  axis: 'none' | 'x' | 'y'
  crossedRight: boolean
  crossedLeft: boolean
}

export function SwipeRow({
  children,
  rightAction,
  leftAction,
  enabled = true,
  className = ''
}: {
  children: ReactNode
  rightAction?: SwipeAction
  leftAction?: SwipeAction
  enabled?: boolean
  className?: string
}) {
  const rowRef = useRef<HTMLDivElement>(null)
  const fgRef = useRef<HTMLDivElement>(null)
  const offsetRef = useRef(0)
  const driverRef = useRef<SpringDriver | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const suppressClickUntil = useRef(0)
  const actionsRef = useRef({ rightAction, leftAction, enabled })
  actionsRef.current = { rightAction, leftAction, enabled }

  const paint = (offset: number, active: boolean) => {
    offsetRef.current = offset
    const row = rowRef.current
    const fg = fgRef.current
    if (!row || !fg) return
    if (!active && Math.abs(offset) < 0.5) {
      fg.style.transform = ''
      delete row.dataset.swiping
      delete row.dataset.dir
      delete row.dataset.armed
      return
    }
    row.dataset.swiping = 'true'
    if (offset > 1) row.dataset.dir = 'right'
    else if (offset < -1) row.dataset.dir = 'left'
    else delete row.dataset.dir
    const armed = offset >= RIGHT_THRESHOLD || offset <= -LEFT_THRESHOLD
    row.dataset.armed = armed ? 'true' : 'false'
    fg.style.transform = `translate3d(${offset.toFixed(2)}px, 0, 0)`
  }

  const snapBack = (velocity = 0) => {
    driverRef.current?.stop()
    if (quiet() || Math.abs(offsetRef.current) < 0.5) {
      paint(0, false)
      return
    }
    // 仅保留朝向归零方向的速度，避免松手回弹时先继续向外甩出
    const towardZero = Math.sign(velocity) === -Math.sign(offsetRef.current) ? velocity : 0
    const driver = new SpringDriver(
      offsetRef.current,
      (value) => paint(value, true),
      (finished) => {
        if (finished && !dragRef.current) paint(0, false)
      }
    )
    driverRef.current = driver
    driver.start(0, 'snappy', towardZero)
  }

  useEffect(() => () => { driverRef.current?.stop() }, [])

  useEffect(() => {
    if (!enabled && (offsetRef.current !== 0 || dragRef.current)) {
      dragRef.current = null
      driverRef.current?.stop()
      paint(0, false)
    }
  }, [enabled])

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!actionsRef.current.enabled || !event.isPrimary) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (!actionsRef.current.rightAction && !actionsRef.current.leftAction) return
    if (isEdgeBackGesture(event.clientX, window.innerWidth)) return
    const now = performance.now()
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: event.clientX,
      baseRaw: 0,
      raw: 0,
      lastX: event.clientX,
      lastTime: now,
      vx: 0,
      axis: 'none',
      crossedRight: offsetRef.current >= RIGHT_THRESHOLD,
      crossedLeft: offsetRef.current <= -LEFT_THRESHOLD
    }
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    if (drag.axis === 'y') return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY

    if (drag.axis === 'none') {
      if (Math.abs(dy) >= 8 && Math.abs(dy) >= Math.abs(dx)) {
        drag.axis = 'y'
        return
      }
      if (Math.abs(dx) >= 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        const allow = (dx > 0 && Boolean(actionsRef.current.rightAction)) || (dx < 0 && Boolean(actionsRef.current.leftAction))
        if (!allow) {
          drag.axis = 'y'
          return
        }
        driverRef.current?.stop()
        drag.axis = 'x'
        drag.originX = event.clientX
        const current = offsetRef.current
        const sameDir = current !== 0 && Math.sign(dx) === Math.sign(current)
        drag.baseRaw = sameDir ? undoRubberBand(current, current >= 0 ? RIGHT_THRESHOLD : LEFT_THRESHOLD, MAX_DRAG) : 0
        drag.raw = drag.baseRaw
        drag.lastX = event.clientX
        drag.lastTime = performance.now()
        try { window.getSelection()?.removeAllRanges() } catch { /* ignore */ }
        try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* synthetic event */ }
      } else {
        return
      }
    }

    const now = performance.now()
    const dt = now - drag.lastTime
    if (dt > 0) {
      const instant = ((event.clientX - drag.lastX) / dt) * 1000
      drag.vx = dt > 120 ? instant : drag.vx * 0.4 + instant * 0.6
      drag.lastX = event.clientX
      drag.lastTime = now
    }

    let raw = drag.baseRaw + (event.clientX - drag.originX)
    if (!actionsRef.current.rightAction && raw > 0) raw = 0
    if (!actionsRef.current.leftAction && raw < 0) raw = 0
    drag.raw = raw

    const threshold = raw >= 0 ? RIGHT_THRESHOLD : LEFT_THRESHOLD
    const displayed = applyRubberBand(raw, threshold, MAX_DRAG)

    if (displayed >= RIGHT_THRESHOLD && !drag.crossedRight) {
      drag.crossedRight = true
      void triggerFeedback('swipeThreshold')
    } else if (displayed < RIGHT_THRESHOLD - 6 && drag.crossedRight) {
      drag.crossedRight = false
    }

    if (displayed <= -LEFT_THRESHOLD && !drag.crossedLeft) {
      drag.crossedLeft = true
      void triggerFeedback('swipeThreshold')
    } else if (displayed > -LEFT_THRESHOLD + 6 && drag.crossedLeft) {
      drag.crossedLeft = false
    }

    paint(displayed, true)
  }

  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    if (drag.axis !== 'x') return
    suppressClickUntil.current = performance.now() + 350
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
    } catch { /* synthetic event */ }

    const offset = offsetRef.current
    const idleMs = performance.now() - drag.lastTime
    const vx = idleMs > 80 ? 0 : drag.vx
    if (!cancelled) {
      const triggerRight = Boolean(actionsRef.current.rightAction) && (
        offset >= RIGHT_THRESHOLD || (offset >= FLING_MIN_OFFSET && vx > FLING_VELOCITY)
      )
      const triggerLeft = Boolean(actionsRef.current.leftAction) && (
        offset <= -LEFT_THRESHOLD || (offset <= -FLING_MIN_OFFSET && vx < -FLING_VELOCITY)
      )
      if (triggerRight) actionsRef.current.rightAction?.onTrigger()
      else if (triggerLeft) actionsRef.current.leftAction?.onTrigger()
    }
    snapBack(cancelled ? 0 : vx)
  }

  const onClickCapture = (event: React.MouseEvent<HTMLDivElement>) => {
    if (performance.now() < suppressClickUntil.current) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  return (
    <div ref={rowRef} className={`swipe-row ${className}`} onClickCapture={onClickCapture}>
      <div className="swipe-bg" aria-hidden="true">
        {rightAction && (
          <div className={`swipe-act left ${rightAction.tone}`}>
            <Icon name={rightAction.icon} small />
            <span>{rightAction.label}</span>
          </div>
        )}
        {leftAction && (
          <div className={`swipe-act right ${leftAction.tone}`}>
            <span>{leftAction.label}</span>
            <Icon name={leftAction.icon} small />
          </div>
        )}
      </div>
      <div
        ref={fgRef}
        className="swipe-fg"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(event) => finishDrag(event, false)}
        onPointerCancel={(event) => finishDrag(event, true)}
      >
        {children}
      </div>
    </div>
  )
}

function insideHorizontalScroller(target: EventTarget | null, boundary: Element | null): boolean {
  let node = target instanceof Element ? target : null
  while (node && node !== boundary) {
    if (node.scrollWidth > node.clientWidth + 1) {
      const overflowX = getComputedStyle(node).overflowX
      if (overflowX === 'auto' || overflowX === 'scroll') return true
    }
    node = node.parentElement
  }
  return false
}

function hasActiveTextSelection(): boolean {
  if (typeof window === 'undefined' || typeof window.getSelection !== 'function') return false
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return false
  return true
}

/**
 * 页内横向轻扫切日/切月：避让边缘返回区、表单输入、文本选择、SwipeRow 和内部横向滚动容器，不劫持纵向滚动。
 */
export function useHorizontalSwipe({
  onPrev,
  onNext,
  enabled = true
}: {
  onPrev: () => void
  onNext: () => void
  enabled?: boolean
}) {
  const stateRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    lastX: number
    lastTime: number
    vx: number
  } | null>(null)
  const callbacks = useRef({ onPrev, onNext, enabled })
  callbacks.current = { onPrev, onNext, enabled }

  useEffect(() => {
    if (typeof document === 'undefined') return
    const onSelectionChange = () => {
      if (stateRef.current && hasActiveTextSelection()) {
        stateRef.current = null
      }
    }
    document.addEventListener('selectionchange', onSelectionChange)
    return () => document.removeEventListener('selectionchange', onSelectionChange)
  }, [])

  return {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      if (!callbacks.current.enabled || !event.isPrimary) return
      if (event.pointerType === 'mouse' && event.button !== 0) return
      if (event.shiftKey || event.detail >= 2) return
      if (event.pointerType !== 'mouse' && hasActiveTextSelection()) return
      if (isEdgeBackGesture(event.clientX, window.innerWidth)) return
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('input, textarea, select, [contenteditable="true"], .swipe-row, [data-no-page-swipe]')) return
      if (insideHorizontalScroller(target, event.currentTarget)) return
      const now = performance.now()
      stateRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastTime: now,
        vx: 0
      }
    },
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
      const drag = stateRef.current
      if (!drag || drag.pointerId !== event.pointerId) return
      if (hasActiveTextSelection()) {
        stateRef.current = null
        return
      }
      const dx = event.clientX - drag.startX
      const dy = event.clientY - drag.startY
      if (Math.abs(dy) >= 10 && Math.abs(dy) >= Math.abs(dx)) {
        stateRef.current = null
        return
      }
      const now = performance.now()
      const dt = now - drag.lastTime
      if (dt > 0) {
        const instant = ((event.clientX - drag.lastX) / dt) * 1000
        drag.vx = drag.vx * 0.4 + instant * 0.6
        drag.lastX = event.clientX
        drag.lastTime = now
      }
    },
    onPointerUp: (event: ReactPointerEvent<HTMLElement>) => {
      const drag = stateRef.current
      if (!drag || drag.pointerId !== event.pointerId) return
      stateRef.current = null
      if (hasActiveTextSelection()) return
      const dx = event.clientX - drag.startX
      const dy = event.clientY - drag.startY
      if (Math.abs(dx) <= Math.abs(dy) * 1.6) return
      const triggered = Math.abs(dx) >= 56 || (Math.abs(dx) >= 36 && Math.abs(drag.vx) > 500)
      if (!triggered) return
      if (dx < 0) callbacks.current.onNext()
      else callbacks.current.onPrev()
    },
    onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => {
      if (stateRef.current?.pointerId === event.pointerId) stateRef.current = null
    },
    onDragStart: () => {
      stateRef.current = null
    }
  }
}
