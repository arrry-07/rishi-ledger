import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useApp } from '../app-context'
import { MOODS } from '../lib/ledger'
import { yuan } from '../lib/format'
import { Icon, Moon } from './icons'

export const cssVars = (vars: Record<string, string | number>) => vars as CSSProperties

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: ReadonlyArray<readonly [T, string]>; onChange: (value: T) => void; label: string }) {
  return <div className="seg" role="group" aria-label={label}>{options.map(([id, text]) => <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>{text}</button>)}</div>
}

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** 金额变化时从旧值滚到新值。 */
export function Rolling({ cents, className = '' }: { cents: number; className?: string }) {
  const [shown, setShown] = useState(cents)
  const current = useRef(cents)
  useEffect(() => {
    const from = current.current
    if (from === cents || still()) { current.current = cents; setShown(cents); return }
    const start = performance.now()
    let frame = 0
    const step = (time: number) => {
      const progress = Math.min(1, Math.max(0, (time - start) / 700))
      current.current = progress === 1 ? cents : from + (cents - from) * (1 - (1 - progress) ** 3)
      setShown(current.current)
      if (progress < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [cents])
  return <b className={`num ${className}`}>{yuan(Math.round(shown))}</b>
}

export function MoodPicker({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  return <div className="moods" role="group" aria-label="这一天的心情">{[1, 2, 3, 4, 5].map((level) => <button key={level} type="button" title={MOODS[level]} aria-label={MOODS[level]} aria-pressed={value === level} onClick={() => onChange(value === level ? 0 : level)}><Moon level={level} />{value === level && MOODS[level]}</button>)}</div>
}

export function Star({ on, onClick, label, className = '' }: { on: boolean; onClick: () => void; label: string; className?: string }) {
  return <button type="button" className={`star ${on ? 'on' : ''} ${className}`} aria-pressed={on} aria-label={label} title={label} onClick={onClick}><Icon name="star" /></button>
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
  if (trip.destination !== undefined) {
    if (location.hash !== trip.destination) location.hash = trip.destination
  } else if (!timedOut) syncHistory()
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
// 刷新不会重开弹层。
if (depth()) history.replaceState({ ...history.state, folioDepth: 0 }, '')

export function hasLayer(): boolean { return layers.length > 0 }

export function useLayer(onClose: () => void, onKey?: (event: KeyboardEvent) => void) {
  const ref = useRef<HTMLDivElement>(null)
  const handlers = useRef({ onClose, onKey })
  handlers.current = { onClose, onKey }
  useEffect(() => {
    const id = { close: () => handlers.current.onClose() }
    layers.push(id)
    window.dispatchEvent(new Event('folio-layer-open'))
    queueMicrotask(syncHistory)
    const opener = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const node = ref.current
    if (node && !node.contains(document.activeElement)) (node.querySelector<HTMLElement>('[data-autofocus]') ?? node).focus({ preventScroll: true })
    const listener = (event: KeyboardEvent) => {
      if (layers.at(-1) !== id) return
      if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); handlers.current.onClose(); return }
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
      layers.splice(layers.indexOf(id), 1)
      queueMicrotask(syncHistory)
      document.body.style.overflow = overflow
      opener?.focus?.({ preventScroll: true })
    }
  }, [])
  return ref
}

export function InlineFeedback() {
  const { feedback } = useApp()
  return feedback ? <p className="msg" role="status">{feedback}</p> : null
}

export function Drawer({ title, sub, wide, onClose, children }: { title: string; sub?: ReactNode; wide?: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useLayer(onClose)
  return <div className="scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <div ref={ref} className={`drw ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
      <div className="dh"><div>{sub && <p className="mu">{sub}</p>}<h2>{title}</h2></div><button type="button" className="ib" aria-label="关闭" onClick={onClose}><Icon name="close" /></button></div>
      {children}
      <InlineFeedback />
    </div>
  </div>
}

export function Field({ label, full, children }: { label: string; full?: boolean; children: ReactNode }) {
  return <label className={`f ${full ? 'full' : ''}`}><span>{label}</span>{children}</label>
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><b>{title}</b>{children}</div>
}

/** 首屏标题逐字落墨。只在进入页面时播一次，播完换回纯文本，之后切换日期不重播。 */
export function InkTitle({ text }: { text: string }) {
  const [playing, setPlaying] = useState(true)
  if (!playing) return <h1>{text}</h1>
  return <h1 className="ink" aria-label={text} onAnimationEnd={(event) => { if (event.target === event.currentTarget.lastElementChild) setPlaying(false) }}>
    {[...text].map((char, index) => <span key={index} style={{ animationDelay: `${index * 30}ms` }}>{char}</span>)}
  </h1>
}

export function PageHead({ sub, title, long, children }: { sub: ReactNode; title: string; long?: boolean; children?: ReactNode }) {
  return <header className={`vh ${long ? 'long' : ''}`}><div><p className="sub">{sub}</p><h1>{title}</h1></div>{children && <div className="acts">{children}</div>}</header>
}

export function Stepper({ unit, label, showReset, onStep, onReset }: { unit: string; label: string; showReset: boolean; onStep: (amount: number) => void; onReset: () => void }) {
  return <>
    {showReset && <button type="button" className="pill" onClick={onReset}>{label}</button>}
    <button type="button" className="ib" aria-label={`前一${unit}`} onClick={() => onStep(-1)}><Icon name="left" /></button>
    <button type="button" className="ib" aria-label={`后一${unit}`} onClick={() => onStep(1)}><Icon name="right" /></button>
  </>
}
