import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { useApp } from '../app-context'
import { triggerFeedback } from '../lib/feedback'
import { MOODS } from '../lib/ledger'
import { yuan } from '../lib/format'
import { pushAndroidBarScrim } from '../lib/look'
import { isNativeAndroid } from '../lib/nativeAndroid'
import { SpringDriver } from '../lib/spring'
import { Icon, Moon } from './icons'
import { Button, FootBar, pop, quiet, useExit, useGlide } from './kit'

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: ReadonlyArray<readonly [T, string]>; onChange: (value: T) => void; label: string }) {
  const box = useGlide<HTMLDivElement>()
  return <div ref={box} className="seg" role="group" aria-label={label}>{options.map(([id, text]) => <button key={id} type="button" aria-pressed={value === id} onClick={() => { void triggerFeedback('tap'); onChange(id) }}>{text}</button>)}</div>
}

/** 金额变化时从旧值滚到新值，默认带 ¥ 和两位小数。 */
export function Rolling({ cents, className = '', format = yuan }: { cents: number; className?: string; format?: (cents: number) => string }) {
  const [shown, setShown] = useState(cents)
  const current = useRef(cents)
  useEffect(() => {
    const from = current.current
    if (from === cents || quiet()) { current.current = cents; setShown(cents); return }
    const start = performance.now()
    let frame = 0
    const step = (time: number) => {
      if (quiet()) { current.current = cents; setShown(cents); return }
      const progress = Math.min(1, Math.max(0, (time - start) / 240))
      current.current = progress === 1 ? cents : from + (cents - from) * (1 - (1 - progress) ** 3)
      setShown(current.current)
      if (progress < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [cents])
  return <b className={`num ${className}`}>{format(Math.round(shown))}</b>
}

export function MoodPicker({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  return <div className="moods" role="group" aria-label="这一天的心情"><span aria-hidden="true">{MOODS[1]}</span>{[1, 2, 3, 4, 5].map((level) => <button key={level} type="button" title={MOODS[level]} aria-label={MOODS[level]} aria-pressed={value === level} onClick={(event) => { if (value !== level) pop(event.currentTarget.firstElementChild); void triggerFeedback('tap'); onChange(value === level ? 0 : level) }}><Moon level={level} /></button>)}<span aria-hidden="true">{MOODS[5]}</span></div>
}

export function Star({ on, onClick, label, className = '' }: { on: boolean; onClick: () => void; label: string; className?: string }) {
  return <button type="button" className={`star ${on ? 'on' : ''} ${className}`} aria-pressed={on} aria-label={label} title={label} onClick={(event) => { if (!on) pop(event.currentTarget.firstElementChild); void triggerFeedback('tap'); onClick() }}><Icon name={on ? 'star' : 'staroff'} /></button>
}

/** 弹层栈：Esc 只关最上面一层；有弹层时全局单键快捷键停用。 */
const layers: Array<{ close: () => void }> = []
// 弹层只在当前位置叠加同 URL 的历史项，页面（包括未来的设置子页）仍由 hash 导航。
const depth = () => Number(history.state?.folioDepth ?? 0)
interface ReturnTrip { origin: string; target: number; destination?: string; timer: number; retried: boolean }
let returning: ReturnTrip | undefined
export function layerHistoryPending() { return Boolean(returning) }

function finish(trip: ReturnTrip, timedOut = false) {
  if (returning !== trip) return
  window.clearTimeout(trip.timer)
  returning = undefined
  // 浏览器忽略了 go 或跳到了不同的历史项时，不再猜测剩余距离。
  if (timedOut && depth()) history.replaceState({ ...history.state, folioDepth: 0 }, '')
  if (trip.destination !== undefined && location.hash !== trip.destination) location.hash = trip.destination
  else syncHistory()
}

function unwind(target: number, destination?: string) {
  const trip: ReturnTrip = { origin: location.hash, target, destination, timer: 0, retried: false }
  returning = trip
  // 有些浏览器会丢弃或合并历史操作。超时只解除等待，不重复发出后退。
  trip.timer = window.setTimeout(() => finish(trip, true), 750)
  history.go(target - depth())
}

function syncHistory() {
  if (returning) return
  const count = depth()
  if (count > layers.length) {
    unwind(layers.length)
    return
  }
  if (!count && layers.length) history.replaceState({ ...history.state, folioDepth: 0 }, '')
  for (let i = count; i < layers.length; i++) history.pushState({ ...history.state, folioDepth: i + 1 }, '')
}

export function navigate(hash: string) {
  const target = hash.startsWith('#') ? hash : '#' + hash
  if (returning) returning.destination = target
  else if (depth()) unwind(0, target)
  else if (target !== location.hash) location.hash = target
}

window.addEventListener('popstate', () => {
  const trip = returning
  if (trip) {
    // 链接和直接写 hash 都可能在旧的 go 之前生效，最后一次导航优先。
    if (history.state?.folioDepth === undefined && location.hash !== trip.origin) {
      trip.destination = location.hash
      return
    }
    // Firefox 可能从新 hash 回到原弹层。仅在确认仍在同页的旧弹层时补退一次。
    if (trip.destination !== undefined && location.hash === trip.origin && depth() > trip.target && !trip.retried) {
      trip.retried = true
      history.go(trip.target - depth())
      return
    }
    finish(trip, depth() !== trip.target || location.hash !== trip.origin)
    return
  }
  // 浏览器自主跨格前进/后退：以落点为准，绝不再发 go。前进到已关闭的弹层也不重开。
  const keep = depth() < layers.length ? depth() : 0
  if (depth() !== keep) history.replaceState({ ...history.state, folioDepth: keep }, '')
  for (const layer of layers.slice(keep).reverse()) layer.close()
})
// 刷新不重开弹层，先退回同页的基项。
if (depth()) unwind(0)

export function hasLayer(): boolean { return layers.length > 0 }
let layerLocked = false
const topDismissers: Array<() => void> = []
export function registerTopDismiss(close: () => void): () => void {
  topDismissers.push(close)
  return () => {
    const idx = topDismissers.indexOf(close)
    if (idx >= 0) topDismissers.splice(idx, 1)
  }
}
export function setLayerLocked(locked: boolean): void { layerLocked = locked }
export function closeTopLayer(): boolean {
  if (layerLocked) return false
  if (topDismissers.length) {
    topDismissers.at(-1)?.()
    return true
  }
  if (!layers.length) return false
  layers.at(-1)?.close()
  return true
}

/** 安卓原生壳内打开弹层不自动聚焦输入框，避免激活 IME 吞掉首次硬件返回键或弹出软键盘遮挡。 */
export function resolveLayerFocusTarget(node: HTMLElement): HTMLElement {
  return isNativeAndroid() ? node : (node.querySelector<HTMLElement>('[data-autofocus]') ?? node)
}

export function useLayer(onClose: () => void, onKey?: (event: KeyboardEvent) => void) {
  const ref = useRef<HTMLDivElement>(null)
  const idRef = useRef<{ close: () => void } | null>(null)
  const handlers = useRef({ onClose, onKey })
  handlers.current = { onClose, onKey }
  useLayoutEffect(() => {
    const id = { close: () => handlers.current.onClose() }
    idRef.current = id
    layers.push(id)
    window.dispatchEvent(new Event('folio-layer-open'))
    queueMicrotask(syncHistory)
    return () => {
      layers.splice(layers.indexOf(id), 1)
      idRef.current = null
      queueMicrotask(syncHistory)
    }
  }, [])
  useEffect(() => {
    const id = idRef.current
    const opener = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const node = ref.current
    if (node && !node.contains(document.activeElement)) resolveLayerFocusTarget(node).focus({ preventScroll: true })
    const listener = (event: KeyboardEvent) => {
      if (layerLocked || layers.at(-1) !== id) return
      if (event.key === 'Escape') {
        if (topDismissers.length) return
        event.preventDefault(); event.stopImmediatePropagation(); handlers.current.onClose(); return
      }
      if (event.key === 'Tab' && node) {
        const items = [...node.querySelectorAll<HTMLElement>('button:not(:disabled), input:not([hidden]), select, textarea, a[href]')].filter((item) => item.offsetParent !== null)
        const edge = event.shiftKey ? items[0] : items.at(-1)
        if (!items.length || document.activeElement === edge || !node.contains(document.activeElement)) { event.preventDefault(); (event.shiftKey ? items.at(-1) : items[0])?.focus() }
        return
      }
      handlers.current.onKey?.(event)
    }
    window.addEventListener('keydown', listener, true)
    return () => {
      window.removeEventListener('keydown', listener, true)
      document.body.style.overflow = overflow
      opener?.focus?.({ preventScroll: true })
    }
  }, [])
  return ref
}

export function InlineFeedback() {
  const { feedback } = useApp()
  const ref = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (feedback) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [feedback])
  return feedback ? <p ref={ref} className="msg" role="status">{feedback}</p> : null
}

export function Drawer({ title, sub, wide, inlineFeedback = true, onClose, children }: { title: string; sub?: ReactNode; wide?: boolean; inlineFeedback?: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useLayer(onClose)
  const scrim = useRef<HTMLDivElement>(null)
  useExit(scrim)
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; lastY: number; lastTime: number; vy: number; offset: number; locked: boolean } | null>(null)
  const driverRef = useRef<SpringDriver | null>(null)
  const cleanupRef = useRef<(() => void) | null>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => pushAndroidBarScrim(0.34, false), [])

  useEffect(() => () => {
    cleanupRef.current?.()
    driverRef.current?.stop()
  }, [])

  const applyOffset = (y: number) => {
    const node = ref.current
    if (!node) return
    node.style.transform = y > 0.5 ? `translate3d(0, ${y.toFixed(2)}px, 0)` : ''
  }

  const onPullDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return
    if (!matchMedia('(max-width: 600px)').matches) return
    if (event.clientX <= 32 || event.clientX >= window.innerWidth - 32) return
    const target = event.target instanceof Element ? event.target : null
    if (target?.closest('button, a, input, select, textarea')) return
    cleanupRef.current?.()
    driverRef.current?.stop()
    const now = performance.now()
    const drag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, lastY: event.clientY, lastTime: now, vy: 0, offset: 0, locked: false }
    dragRef.current = drag

    const detach = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      cleanupRef.current = null
    }
    const onMove = (ev: PointerEvent) => {
      if (dragRef.current !== drag || ev.pointerId !== drag.pointerId) return
      const dx = ev.clientX - drag.startX
      const dy = ev.clientY - drag.startY
      if (!drag.locked) {
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
          dragRef.current = null
          detach()
          return
        }
        if (dy > 6 && dy > Math.abs(dx)) drag.locked = true
        else return
      }
      const tick = performance.now()
      const dt = tick - drag.lastTime
      if (dt > 0) {
        const instant = ((ev.clientY - drag.lastY) / dt) * 1000
        drag.vy = dt > 120 ? instant : drag.vy * 0.4 + instant * 0.6
        drag.lastY = ev.clientY
        drag.lastTime = tick
      }
      drag.offset = Math.max(0, dy)
      applyOffset(drag.offset)
    }
    const finish = (ev: PointerEvent, cancelled: boolean) => {
      if (dragRef.current !== drag || ev.pointerId !== drag.pointerId) return
      dragRef.current = null
      detach()
      if (!drag.locked) return
      const idleMs = performance.now() - drag.lastTime
      const vy = idleMs > 80 ? 0 : drag.vy
      if (!cancelled && (drag.offset >= 96 || (drag.offset >= 44 && vy > 650))) {
        closeRef.current()
        return
      }
      if (quiet() || drag.offset <= 0.5) {
        applyOffset(0)
        return
      }
      const driver = new SpringDriver(drag.offset, (value) => applyOffset(Math.max(0, value)), (finished) => { if (finished) applyOffset(0) })
      driverRef.current = driver
      driver.start(0, 'snappy', 0)
    }
    const onUp = (ev: PointerEvent) => finish(ev, false)
    const onCancel = (ev: PointerEvent) => finish(ev, true)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    cleanupRef.current = detach
  }

  return <div ref={scrim} className="scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <div ref={ref} className={`drw ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
      <div className="drw-handle" aria-hidden="true" onMouseDown={(event) => event.preventDefault()} onPointerDown={onPullDown}><i /></div>
      <div className="dh" onPointerDown={onPullDown}><div>{sub && <p className="mu">{sub}</p>}<h2>{title}</h2></div><button type="button" className="ib" aria-label="关闭" onClick={() => { void triggerFeedback('tap'); onClose() }}><Icon name="close" /></button></div>
      {children}
      {inlineFeedback && <InlineFeedback />}
    </div>
  </div>
}

export function ConfirmDrawer({ title, body, confirmLabel, busy, onExport, onConfirm, onClose }: { title: string; body: ReactNode; confirmLabel: string; busy?: boolean; onExport?: () => void; onConfirm: () => void; onClose: () => void }) {
  const close = () => { if (!busy) onClose() }
  return <Drawer title={title} inlineFeedback={false} onClose={close}>
    <div className="confirm-body">{body}</div>
    <FootBar>
      {onExport && <Button disabled={busy} onClick={onExport}>先导出 ZIP</Button>}
      <span className="sp" />
      <Button disabled={busy} onClick={close}>取消</Button>
      <Button kind="danger" disabled={busy} onClick={onConfirm}>{confirmLabel}</Button>
    </FootBar>
  </Drawer>
}

export function Field({ label, full, error, errorId, children }: { label: string; full?: boolean; error?: string; errorId?: string; children: ReactNode }) {
  return <label className={`f ${full ? 'full' : ''} ${error ? 'err' : ''}`}><span>{label}</span>{children}{error && <span className="ferr" id={errorId} role="alert">{error}</span>}</label>
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><b>{title}</b>{children}</div>
}

function highlightHeadlineNumbers(text: string): ReactNode {
  const tokens = text.split(/(¥[\d,]+(?:\.\d+)?|\d+(?:\.\d+)?%)/g)
  if (tokens.length === 1) return text
  return tokens.map((token, idx) =>
    idx % 2 === 1 ? <em key={idx} className="vh-fig">{token}</em> : token
  )
}

export function PageHead({ sub, title, long, children }: { sub: ReactNode; title: string; long?: boolean; children?: ReactNode }) {
  const parts = long ? (title.match(/[^，]+，?/g) ?? [title]) : null
  return <header className={`vh ${long ? 'long' : ''}`}><div><p className="sub">{sub}</p><h1>{parts ? parts.map((part, index) => <span key={index}>{highlightHeadlineNumbers(part)}</span>) : title}</h1></div>{children && <div className="acts">{children}</div>}</header>
}

export function Stepper({ unit, label, showReset, onStep, onReset }: { unit: string; label: string; showReset: boolean; onStep: (amount: number) => void; onReset: () => void }) {
  return <>
    {showReset && <button type="button" className="pill" onClick={onReset}>{label}</button>}
    <button type="button" className="ib" aria-label={`前一${unit}`} onClick={() => onStep(-1)}><Icon name="left" /></button>
    <button type="button" className="ib" aria-label={`后一${unit}`} onClick={() => onStep(1)}><Icon name="right" /></button>
  </>
}
