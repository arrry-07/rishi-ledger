import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useApp } from '../app-context'
import { triggerFeedback } from '../lib/feedback'
import { syncAndroidGestureExclusionRects } from '../lib/nativeAndroid'
import {
  deriveShibao,
  initialShibaoState,
  nextShibaoState,
  type ShibaoAction,
  type ShibaoMood,
  type ShibaoPose,
  type ShibaoProp,
  type ShibaoSnapshot,
  type ShibaoState
} from '../lib/shibaoState'
import { SpringDriver } from '../lib/spring'
import { Icon } from './icons'
import { quiet } from './motion'

const AVATAR_SIZE = 44
const PAD = 12
const BUBBLE_AUTO_CLOSE_MS = 4500
const ACTION_LABELS: Record<ShibaoAction, string> = {
  openImport: '导入',
  openBudget: '看预算',
  openSavings: '看攒钱',
  quiet: '安静'
}

interface Bounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
  width: number
}

let cachedBarMetrics: { minY: number; maxY: number; width: number } | null = null

function refreshBarMetrics(): { minY: number; maxY: number; width: number } {
  const width = window.innerWidth
  const height = window.innerHeight
  const topBar = document.querySelector<HTMLElement>('.top')
  const tabBar = document.querySelector<HTMLElement>('.tab')
  const topRect = topBar && getComputedStyle(topBar).display !== 'none' ? topBar.getBoundingClientRect() : null
  const tabRect = tabBar && getComputedStyle(tabBar).display !== 'none' ? tabBar.getBoundingClientRect() : null
  const minY = topRect ? Math.ceil(topRect.bottom) + 8 : 16
  const maxY = tabRect
    ? Math.max(minY, Math.floor(tabRect.top) - AVATAR_SIZE - 12)
    : Math.max(minY, height - AVATAR_SIZE - 20)
  cachedBarMetrics = { minY, maxY, width }
  return cachedBarMetrics
}

function safeBounds(forceRefresh = false): Bounds {
  const metrics = (!forceRefresh && cachedBarMetrics && cachedBarMetrics.width === window.innerWidth)
    ? cachedBarMetrics
    : refreshBarMetrics()
  const minX = PAD
  const maxX = Math.max(minX, metrics.width - AVATAR_SIZE - PAD)
  return { minX, maxX, minY: metrics.minY, maxY: metrics.maxY, width: metrics.width }
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/**
 * 原创像素印章小兽「拾宝」SVG：18x18 网格，暖朱印泥身躯 + 玉印钮小耳 + 宣纸面颊 + 4 种随身物件。
 */
function ShibaoPixelSvg({ mood, prop, pose }: { mood: ShibaoMood; prop: ShibaoProp; pose: ShibaoPose | null }) {
  const happy = pose === 'wave' || pose === 'combo2' || pose === 'combo3' || pose === 'cheer' || mood === 'content' || mood === 'proud'
  const petting = pose === 'petting'
  const grabbed = pose === 'grabbed'
  const sleepy = pose === 'sleepy' || mood === 'waiting'
  const stamp = pose === 'stamp'
  const careful = mood === 'careful' && !pose
  const busy = mood === 'busy' && !pose
  const saving = mood === 'saving' && !pose
  const wagUp = pose === 'wave' || pose === 'combo2' || pose === 'combo3' || pose === 'cheer' || pose === 'petting'

  return (
    <svg className="shibao-svg" viewBox="0 0 18 18" width="38" height="38" shapeRendering="crispEdges" aria-hidden="true">
      {/* 小尾：印章流苏短尾 */}
      <rect x="15" y={wagUp ? 9 : 10} width="2" height="2" fill="var(--sb-dark)" />
      <rect x="16" y={wagUp ? 8 : 11} width="1" height="1" fill="var(--sb-body)" />

      {/* 顶部一对印钮尖耳 */}
      <rect x="4" y="2" width="3" height="3" fill="var(--sb-dark)" />
      <rect x="5" y="3" width="1" height="1" fill="var(--sb-face)" />
      <rect x="11" y="2" width="3" height="3" fill="var(--sb-dark)" />
      <rect x="12" y="3" width="1" height="1" fill="var(--sb-face)" />
      {/* 印顶金饰小冠 */}
      <rect x="8" y="3" width="2" height="1" fill="var(--sb-gold)" />

      {/* 方形圆角朱印身躯 */}
      <rect x="4" y="4" width="10" height="1" fill="var(--sb-dark)" />
      <rect x="3" y="5" width="12" height="9" fill="var(--sb-body)" />
      <rect x="4" y="5" width="10" height="1" fill="var(--sb-hi)" />
      <rect x="3" y="13" width="12" height="1" fill="var(--sb-dark)" />
      <rect x="14" y="6" width="1" height="7" fill="var(--sb-dark)" />

      {/* 宣纸暖白面颊与肚皮 */}
      <rect x="5" y="6" width="8" height="6" fill="var(--sb-face)" />
      <rect x="6" y="12" width="6" height="1" fill="var(--sb-face)" />
      {/* 肚皮朱砂小印记 */}
      <rect x="8" y="12" width="2" height="1" fill="var(--sb-body)" />

      {/* 表情眼睛 */}
      {petting ? (
        <>
          <rect x="6" y="8" width="2" height="1" fill="var(--sb-eye)" />
          <rect x="10" y="8" width="2" height="1" fill="var(--sb-eye)" />
          <rect x="5" y="9" width="1" height="1" fill="var(--sb-cheek)" />
          <rect x="12" y="9" width="1" height="1" fill="var(--sb-cheek)" />
        </>
      ) : grabbed ? (
        <>
          <rect x="6" y="7" width="2" height="2" fill="var(--sb-eye)" />
          <rect x="6" y="7" width="1" height="1" fill="var(--sb-face)" />
          <rect x="10" y="7" width="2" height="2" fill="var(--sb-eye)" />
          <rect x="10" y="7" width="1" height="1" fill="var(--sb-face)" />
          <rect x="8" y="10" width="2" height="1" fill="var(--sb-eye)" />
        </>
      ) : sleepy ? (
        <>
          <rect x="6" y="8" width="2" height="1" fill="var(--sb-eye)" />
          <rect x="10" y="8" width="2" height="1" fill="var(--sb-eye)" />
          <rect x="15" y="2" width="2" height="1" fill="var(--sb-muted)" />
          <rect x="15" y="3" width="1" height="1" fill="var(--sb-muted)" />
          <rect x="15" y="4" width="2" height="1" fill="var(--sb-muted)" />
        </>
      ) : happy ? (
        <>
          <rect x="6" y="8" width="1" height="1" fill="var(--sb-eye)" />
          <rect x="7" y="7" width="1" height="1" fill="var(--sb-eye)" />
          <rect x="10" y="7" width="1" height="1" fill="var(--sb-eye)" />
          <rect x="11" y="8" width="1" height="1" fill="var(--sb-eye)" />
          <rect x="5" y="9" width="1" height="1" fill="var(--sb-cheek)" />
          <rect x="12" y="9" width="1" height="1" fill="var(--sb-cheek)" />
        </>
      ) : careful ? (
        <>
          <rect x="6" y="7" width="2" height="1" fill="var(--sb-dark)" />
          <rect x="10" y="7" width="2" height="1" fill="var(--sb-dark)" />
          <rect x="6" y="8" width="1" height="1" fill="var(--sb-eye)" />
          <rect x="11" y="8" width="1" height="1" fill="var(--sb-eye)" />
        </>
      ) : busy ? (
        <>
          <rect x="6" y="8" width="2" height="1" fill="var(--sb-eye)" />
          <rect x="10" y="8" width="2" height="1" fill="var(--sb-eye)" />
          <rect x="8" y="10" width="2" height="1" fill="var(--sb-dark)" />
        </>
      ) : (
        <>
          <rect x="6" y="7" width="1" height="2" fill="var(--sb-eye)" />
          <rect x="11" y="7" width="1" height="2" fill="var(--sb-eye)" />
          {saving && <rect x="6" y="7" width="1" height="1" fill="var(--sb-gold)" />}
          {saving && <rect x="11" y="7" width="1" height="1" fill="var(--sb-gold)" />}
          <rect x="5" y="9" width="1" height="1" fill="var(--sb-cheek)" />
          <rect x="12" y="9" width="1" height="1" fill="var(--sb-cheek)" />
        </>
      )}

      {/* 小口 / 盖章小爪 */}
      {!grabbed && !busy && <rect x="8" y="10" width="2" height="1" fill="var(--sb-dark)" />}
      {(pose === 'wave' || pose === 'combo2' || pose === 'combo3' || pose === 'cheer') && (
        <rect x="13" y="6" width="2" height="2" fill="var(--sb-hi)" />
      )}
      {stamp && <rect x="7" y="14" width="4" height="2" fill="var(--sb-body)" />}

      {/* 小脚丫 */}
      <rect x="5" y={grabbed ? 15 : 14} width="2" height={grabbed ? 2 : 1} fill="var(--sb-dark)" />
      <rect x="11" y={grabbed ? 15 : 14} width="2" height={grabbed ? 2 : 1} fill="var(--sb-dark)" />

      {/* 随身 4 种原创像素物件 */}
      {prop === 'seal' && (
        <>
          <rect x="1" y="10" width="2" height="1" fill="var(--sb-gold)" />
          <rect x="0" y="11" width="4" height="3" fill="var(--sb-dark)" />
          <rect x="1" y="12" width="2" height="1" fill="var(--sb-face)" />
          <rect x="1" y="14" width="2" height="1" fill="var(--sb-body)" />
        </>
      )}
      {prop === 'abacus' && (
        <>
          <rect x="0" y="9" width="4" height="5" fill="var(--sb-wood)" />
          <rect x="1" y="10" width="2" height="1" fill="var(--sb-face)" />
          <rect x="1" y="12" width="2" height="1" fill="var(--sb-face)" />
          <rect x="1" y="10" width="1" height="1" fill="var(--sb-eye)" />
          <rect x="2" y="12" width="1" height="1" fill="var(--sb-eye)" />
        </>
      )}
      {prop === 'lantern' && (
        <>
          <rect x="1" y="8" width="2" height="1" fill="var(--sb-dark)" />
          <rect x="0" y="9" width="4" height="4" fill="var(--sb-gold)" />
          <rect x="1" y="10" width="2" height="2" fill="var(--sb-face)" />
          <rect x="1" y="13" width="2" height="1" fill="var(--sb-dark)" />
          <rect x="2" y="14" width="1" height="1" fill="var(--sb-body)" />
        </>
      )}
      {prop === 'pouch' && (
        <>
          <rect x="1" y="9" width="2" height="1" fill="var(--sb-gold)" />
          <rect x="0" y="10" width="4" height="4" fill="var(--sb-pouch)" />
          <rect x="1" y="11" width="2" height="1" fill="var(--sb-gold)" />
          <rect x="1" y="14" width="2" height="1" fill="var(--sb-pouch)" />
        </>
      )}
    </svg>
  )
}

export function ShibaoCompanion({ snapshot }: { snapshot: ShibaoSnapshot }) {
  const { shibaoPrefs, setShibaoPrefs, open, go, toast } = useApp()
  const [state, setState] = useState<ShibaoState>(initialShibaoState)
  const [bubbleOpen, setBubbleOpen] = useState(false)
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const [avoidTop, setAvoidTop] = useState<number | null>(null)
  const [restDim, setRestDim] = useState(false)
  const [dockSide, setDockSide] = useState<'left' | 'right'>('right')
  const stageRef = useRef<HTMLDivElement>(null)
  const avatarRef = useRef<HTMLButtonElement>(null)
  const posRef = useRef<{ x: number; y: number } | null>(null)
  posRef.current = pos
  const stateRef = useRef(state)
  stateRef.current = state
  const bubbleOpenRef = useRef(bubbleOpen)
  bubbleOpenRef.current = bubbleOpen
  const bubbleTimerRef = useRef<number | null>(null)
  const lastSeq = useRef(0)
  const xDriver = useRef<SpringDriver | null>(null)
  const yDriver = useRef<SpringDriver | null>(null)
  const pointerHandled = useRef(0)

  const dragRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    originX: number
    originY: number
    grabbed: boolean
    petted: boolean
    edgeBlocked: boolean
    maxAbsDx: number
    holdTimer: number
    vx: number
    vy: number
    lastX: number
    lastY: number
    lastTime: number
  } | null>(null)

  const derived = deriveShibao(snapshot, state, shibaoPrefs)

  const dispatch = useCallback((event: Parameters<typeof nextShibaoState>[1]) => {
    setState((current) => nextShibaoState(current, event, Date.now()))
  }, [])

  const clearBubbleTimer = useCallback(() => {
    if (bubbleTimerRef.current !== null) {
      window.clearTimeout(bubbleTimerRef.current)
      bubbleTimerRef.current = null
    }
  }, [])

  const hideBubble = useCallback(() => {
    clearBubbleTimer()
    bubbleOpenRef.current = false
    setBubbleOpen(false)
  }, [clearBubbleTimer])

  const openBubble = useCallback((autoClose = true) => {
    clearBubbleTimer()
    bubbleOpenRef.current = true
    setBubbleOpen(true)
    if (autoClose) {
      bubbleTimerRef.current = window.setTimeout(() => {
        bubbleTimerRef.current = null
        bubbleOpenRef.current = false
        setBubbleOpen(false)
      }, BUBBLE_AUTO_CLOSE_MS)
    }
  }, [clearBubbleTimer])

  const handleTap = useCallback(() => {
    if (!shibaoPrefs.visible || shibaoPrefs.quiet) return
    const now = Date.now()
    // 连击窗口内保持展开并累计连击；静止展开后再次轻点则收起气泡
    if (bubbleOpenRef.current && now >= stateRef.current.comboUntil) {
      hideBubble()
      setState(initialShibaoState)
      return
    }
    openBubble(true)
    dispatch('tap')
  }, [dispatch, hideBubble, openBubble, shibaoPrefs.quiet, shibaoPrefs.visible])

  // 仅在 sequence 递增时触发一次对应声震反馈
  useEffect(() => {
    if (state.sequence > lastSeq.current) {
      lastSeq.current = state.sequence
      if (derived.feedback) void triggerFeedback(derived.feedback)
    }
  }, [state.sequence, derived.feedback])

  // poseUntil / comboUntil 到期时派发 tick 复位
  useEffect(() => {
    const deadlines = [state.poseUntil, state.comboUntil].filter((t) => Number.isFinite(t) && t > 0)
    if (!deadlines.length) return
    const nextAt = Math.min(...deadlines)
    const wait = Math.max(16, nextAt - Date.now() + 10)
    const timer = window.setTimeout(() => {
      setState((current) => nextShibaoState(current, 'tick', Date.now()))
    }, wait)
    return () => window.clearTimeout(timer)
  }, [state.poseUntil, state.comboUntil])

  // 隐藏或切入安静模式时复位姿态并收起气泡
  useEffect(() => {
    if (!shibaoPrefs.visible || shibaoPrefs.quiet) {
      setState(initialShibaoState)
      hideBubble()
    }
  }, [hideBubble, shibaoPrefs.visible, shibaoPrefs.quiet])

  // 气泡展开时支持点外部或按 Esc 立即收起，避免挡住页面操作
  useEffect(() => {
    if (!bubbleOpen) return
    const onOutside = (event: PointerEvent) => {
      if (stageRef.current && event.target instanceof Node && !stageRef.current.contains(event.target)) {
        hideBubble()
      }
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') hideBubble()
    }
    window.addEventListener('pointerdown', onOutside, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onOutside, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [bubbleOpen, hideBubble])

  const stopSprings = useCallback(() => {
    const running = Boolean(xDriver.current || yDriver.current)
    xDriver.current?.stop()
    yDriver.current?.stop()
    xDriver.current = null
    yDriver.current = null
    if (running && stageRef.current) stageRef.current.style.transform = ''
  }, [])

  useEffect(() => {
    const onResize = () => {
      const b = safeBounds(true)
      const current = posRef.current
      if (!current) return
      const nextX = clamp(current.x, b.minX, b.maxX)
      const nextY = clamp(current.y, b.minY, b.maxY)
      setPos({ x: nextX, y: nextY })
      setDockSide(nextX + AVATAR_SIZE / 2 < b.width / 2 ? 'left' : 'right')
    }
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      stopSprings()
      clearBubbleTimer()
      if (dragRef.current) window.clearTimeout(dragRef.current.holdTimer)
    }
  }, [clearBubbleTimer, stopSprings])

  // 默认未手动拖动时，若右下角停靠位与「最近七天」图表或「换一句」按钮重叠，则自动停到卡片上方留白处
  useEffect(() => {
    if (!derived.visible || pos !== null) {
      setAvoidTop(null)
      setRestDim(false)
      return
    }
    let raf = 0
    let scrollTimer = 0
    const compute = () => {
      raf = 0
      if (posRef.current !== null || window.innerWidth > 860 || document.documentElement.hasAttribute('data-kb-open')) {
        setAvoidTop(null)
        setRestDim(false)
        return
      }
      const b = safeBounds()
      const defaultTop = b.maxY
      const hits = (top: number, el: HTMLElement) => {
        const rect = el.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) return false
        const bottom = top + AVATAR_SIZE
        return bottom > rect.top - 4 && top < rect.bottom + 4 && b.maxX + AVATAR_SIZE > rect.left - 4 && b.maxX < rect.right + 4
      }
      const targets = Array.from(document.querySelectorAll<HTMLElement>('.wk, .quote-next, #set-look .seg'))
      const blocking = targets.find((el) => hits(defaultTop, el))
      let next: number | null = null
      if (blocking) {
        const liftAbove = (el: HTMLElement) => {
          const card = el.closest<HTMLElement>('.card') ?? el
          const cardRect = card.getBoundingClientRect()
          const above = Math.floor(cardRect.top) - AVATAR_SIZE - 8
          const below = Math.ceil(cardRect.bottom) + 8
          if (above >= b.minY) return clamp(above, b.minY, b.maxY)
          if (below <= b.maxY) return clamp(below, b.minY, b.maxY)
          return null
        }
        next = liftAbove(blocking)
        if (next !== null) {
          const second = targets.find((el) => el !== blocking && hits(next!, el))
          if (second) {
            const higher = liftAbove(second)
            if (higher !== null) next = higher
          }
        }
      }
      const finalTop = next ?? defaultTop
      const staticNumbers = Array.from(document.querySelectorAll<HTMLElement>('.cat .num, .hb .v, .tx .amt, .past-amts'))
      const dim = staticNumbers.some((el) => hits(finalTop, el))
      setRestDim(dim)
      setAvoidTop((prev) => {
        if (prev === next) return prev
        if (prev !== null && next !== null && Math.abs(prev - next) < 2) return prev
        return next
      })
    }
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(compute)
    }
    const onScroll = () => {
      if (scrollTimer) window.clearTimeout(scrollTimer)
      scrollTimer = window.setTimeout(() => {
        scrollTimer = 0
        schedule()
      }, 140)
    }
    const onBoundsDirty = () => {
      safeBounds(true)
      schedule()
    }
    safeBounds(true)
    schedule()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('scrollend', schedule, { passive: true })
    window.addEventListener('resize', onBoundsDirty)
    window.addEventListener('hashchange', onBoundsDirty)
    window.addEventListener('rishi-kb-change', onBoundsDirty)
    const main = document.querySelector('main')
    const observer = main && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null
    if (main && observer) observer.observe(main)
    return () => {
      if (raf) cancelAnimationFrame(raf)
      if (scrollTimer) window.clearTimeout(scrollTimer)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('scrollend', schedule)
      window.removeEventListener('resize', onBoundsDirty)
      window.removeEventListener('hashchange', onBoundsDirty)
      window.removeEventListener('rishi-kb-change', onBoundsDirty)
      observer?.disconnect()
    }
  }, [derived.visible, pos, snapshot])

  // 仅对 44dp 拾宝按钮声明 Android 系统手势排除区，让右边缘竖向拖动不被系统返回劫持
  useEffect(() => {
    if (!derived.visible) {
      void syncAndroidGestureExclusionRects([])
      return
    }
    let syncTimer = 0
    const syncRect = () => {
      syncTimer = 0
      if (document.documentElement.hasAttribute('data-kb-open')) {
        void syncAndroidGestureExclusionRects([])
        return
      }
      const rect = avatarRef.current?.getBoundingClientRect()
      if (!rect || rect.width <= 0 || rect.height <= 0) {
        void syncAndroidGestureExclusionRects([])
        return
      }
      const pad = 4
      void syncAndroidGestureExclusionRects([{
        left: Math.max(0, Math.floor(rect.left - pad)),
        top: Math.max(0, Math.floor(rect.top - pad)),
        right: Math.min(window.innerWidth, Math.ceil(rect.right + pad)),
        bottom: Math.min(window.innerHeight, Math.ceil(rect.bottom + pad))
      }])
    }
    const schedule = () => {
      if (syncTimer) window.clearTimeout(syncTimer)
      syncTimer = window.setTimeout(syncRect, 180)
    }
    schedule()
    window.addEventListener('resize', schedule)
    window.addEventListener('rishi-kb-change', schedule)
    return () => {
      if (syncTimer) window.clearTimeout(syncTimer)
      window.removeEventListener('resize', schedule)
      window.removeEventListener('rishi-kb-change', schedule)
      void syncAndroidGestureExclusionRects([])
    }
  }, [derived.visible, pos, avoidTop, dockSide])

  const applyPos = (next: { x: number; y: number }) => {
    posRef.current = next
    setPos(next)
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return
    const rect = avatarRef.current?.getBoundingClientRect()
    stopSprings()
    const originX = posRef.current?.x ?? rect?.left ?? safeBounds().maxX
    const originY = posRef.current?.y ?? rect?.top ?? safeBounds().maxY
    const edgeBlocked = event.clientX <= 32 || event.clientX >= window.innerWidth - 32
    const now = performance.now()
    const holdTimer = window.setTimeout(() => {
      const drag = dragRef.current
      if (!drag || drag.grabbed) return
      drag.petted = true
      if (!shibaoPrefs.quiet) openBubble(true)
      dispatch('petting')
    }, 420)
    // 立即捕获指针：头像仅 44px 高，快速滑出按钮边界后仍须持续收到 move/up
    try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* synthetic event */ }
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX,
      originY,
      grabbed: false,
      petted: false,
      edgeBlocked,
      maxAbsDx: 0,
      holdTimer,
      vx: 0,
      vy: 0,
      lastX: event.clientX,
      lastY: event.clientY,
      lastTime: now
    }
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    const dist = Math.hypot(dx, dy)
    if (dist >= 10) window.clearTimeout(drag.holdTimer)

    if (!drag.grabbed) {
      drag.maxAbsDx = Math.max(drag.maxAbsDx, Math.abs(dx))
      if (drag.edgeBlocked) {
        // 边缘返回区内仍拦截横向滑动，但允许明确的竖向拖动挪动拾宝
        const clearVertical = Math.abs(dy) >= 12 && Math.abs(dy) > Math.abs(dx) * 1.4 && drag.maxAbsDx < 18
        if (!clearVertical) return
        drag.grabbed = true
        if (!shibaoPrefs.quiet) openBubble(false)
        dispatch('grabbed')
      } else if (dist >= 24 || Math.abs(dy) >= 16) {
        drag.grabbed = true
        if (!shibaoPrefs.quiet) openBubble(false)
        dispatch('grabbed')
      } else {
        return
      }
    }

    const now = performance.now()
    const dt = now - drag.lastTime
    if (dt > 0) {
      drag.vx = drag.vx * 0.4 + ((event.clientX - drag.lastX) / dt) * 1000 * 0.6
      drag.vy = drag.vy * 0.4 + ((event.clientY - drag.lastY) / dt) * 1000 * 0.6
      drag.lastX = event.clientX
      drag.lastY = event.clientY
      drag.lastTime = now
    }

    const b = safeBounds()
    const nextX = clamp(drag.originX + dx, b.minX, b.maxX)
    const nextY = clamp(drag.originY + dy, b.minY, b.maxY)
    applyPos({ x: nextX, y: nextY })
    setDockSide(nextX + AVATAR_SIZE / 2 < b.width / 2 ? 'left' : 'right')
  }

  const finishPointer = (event: ReactPointerEvent<HTMLButtonElement>, cancelled: boolean) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    window.clearTimeout(drag.holdTimer)
    pointerHandled.current = performance.now() + 350
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
    } catch { /* synthetic event */ }

    if (drag.grabbed) {
      const b = safeBounds()
      const cur = posRef.current ?? { x: drag.originX, y: drag.originY }
      const snapX = cur.x + AVATAR_SIZE / 2 < b.width / 2 ? b.minX : b.maxX
      const snapY = clamp(cur.y, b.minY, b.maxY)
      setDockSide(snapX === b.minX ? 'left' : 'right')
      if (!shibaoPrefs.quiet) openBubble(true)
      dispatch('landing')
      if (cancelled || quiet() || !stageRef.current) {
        if (stageRef.current) stageRef.current.style.transform = ''
        applyPos({ x: snapX, y: snapY })
        return
      }
      // 先将锚点一次落位到目标停靠点，再用 GPU transform 从松手位置弹性滑回，避免 60fps 重渲与重排
      const stage = stageRef.current
      applyPos({ x: snapX, y: snapY })
      let offsetX = cur.x - snapX
      let offsetY = cur.y - snapY
      let xDone = Math.abs(offsetX) < 0.5
      let yDone = Math.abs(offsetY) < 0.5
      const paint = () => {
        stage.style.transform = `translate3d(${offsetX.toFixed(2)}px, ${offsetY.toFixed(2)}px, 0)`
      }
      const settle = () => {
        if (xDone && yDone) stage.style.transform = ''
      }
      paint()
      const xd = new SpringDriver(offsetX, (val) => {
        offsetX = val
        paint()
      }, () => { xDone = true; settle() })
      const yd = new SpringDriver(offsetY, (val) => {
        offsetY = val
        paint()
      }, () => { yDone = true; settle() })
      xDriver.current = xd
      yDriver.current = yd
      xd.start(0, 'interactive', drag.vx)
      yd.start(0, 'interactive', drag.vy)
      return
    }

    if (cancelled || drag.petted) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (drag.edgeBlocked && Math.max(Math.abs(dx), drag.maxAbsDx) >= 12) return
    if (Math.abs(dx) >= 12 && Math.abs(dy) < 16) {
      if (!shibaoPrefs.quiet) openBubble(true)
      dispatch('petting')
    } else {
      handleTap()
    }
  }

  const handleAction = (action: ShibaoAction) => {
    void triggerFeedback('tap')
    hideBubble()
    if (action === 'openImport') open({ kind: 'import' })
    else if (action === 'openBudget') go('settings', 'budget')
    else if (action === 'openSavings') go('savings')
    else if (action === 'quiet') {
      setShibaoPrefs({ quiet: true })
      toast('拾宝已切到安静模式')
    }
  }

  if (!derived.visible) return null

  const positioned = pos !== null
  const avoidDy = !positioned && avoidTop !== null ? avoidTop - safeBounds().maxY : 0
  const stageStyle = positioned
    ? {
        left: dockSide === 'left' ? `${pos.x}px` : undefined,
        right: dockSide === 'right' ? `${Math.max(PAD, window.innerWidth - pos.x - AVATAR_SIZE)}px` : undefined,
        top: `${pos.y}px`,
        bottom: 'auto'
      }
    : avoidDy !== 0
      ? { transform: `translate3d(0, ${avoidDy}px, 0)` }
      : undefined

  return (
    <aside
      ref={stageRef}
      className={`shibao-stage side-${dockSide}`}
      style={stageStyle}
      aria-label="拾宝桌宠"
      data-shibao="stage"
      data-mood={derived.mood}
      data-prop={derived.prop}
      data-pose={derived.pose ?? ''}
      data-no-page-swipe="true"
    >
      {bubbleOpen && derived.bubble && (
        <div className="shibao-bubble" data-shibao="bubble">
          <span className="shibao-text">{derived.bubble.text}</span>
          {derived.bubble.action && (
            <button
              type="button"
              className="shibao-act"
              data-shibao-action={derived.bubble.action}
              onClick={() => handleAction(derived.bubble!.action!)}
            >
              {ACTION_LABELS[derived.bubble.action]}
            </button>
          )}
          <button
            type="button"
            className="shibao-close"
            data-shibao="bubble-close"
            aria-label="收起气泡"
            onClick={hideBubble}
          >
            <Icon name="close" small />
          </button>
        </div>
      )}
      <button
        ref={avatarRef}
        type="button"
        className={`shibao-avatar ${derived.pose ? `pose-${derived.pose}` : ''}`}
        data-shibao="avatar"
        data-rest-dim={restDim && !bubbleOpen && !derived.pose ? 'true' : undefined}
        aria-label="拾宝桌宠"
        aria-expanded={bubbleOpen}
        title="轻点拾宝，长按摸摸，拖动可挪到角落"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(event) => finishPointer(event, false)}
        onPointerCancel={(event) => finishPointer(event, true)}
        onClick={() => {
          if (performance.now() < pointerHandled.current) return
          handleTap()
        }}
      >
        <ShibaoPixelSvg mood={derived.mood} prop={derived.prop} pose={derived.pose} />
      </button>
    </aside>
  )
}
