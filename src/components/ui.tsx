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
let returning: { depth: number; destination?: string } | undefined
let activeDepth = 0

function unwind(count: number, target: number, destination?: string) {
  returning = { depth: target, destination }
  history.go(-count)
}

function syncHistory() {
  if (returning) return
  const count = depth()
  if (count > layers.length) {
    unwind(count - layers.length, layers.length)
    return
  }
  if (!count && layers.length) history.replaceState({ ...history.state, folioDepth: 0 }, '')
  for (let i = count; i < layers.length; i++) history.pushState({ ...history.state, folioDepth: i + 1 }, '')
  activeDepth = layers.length
}

export function navigate(hash: string) {
  const target = hash.startsWith('#') ? hash : '#' + hash
  if (returning) returning.destination = target
  else if (depth()) unwind(depth(), 0, target)
  else if (target !== location.hash) location.hash = target
}

window.addEventListener('popstate', () => {
  // hash 和普通链接也会同步触发 popstate，但只有真正退回原历史项才有深度标记。
  if (returning) {
    if (history.state?.folioDepth !== returning.depth) {
      returning.destination = location.hash
      return
    }
    const { destination } = returning
    returning = undefined
    activeDepth = depth()
    if (destination !== undefined) navigate(destination)
    else syncHistory()
    return
  }
  if (activeDepth && history.state?.folioDepth === undefined) {
    // 点击关闭和 React 清理之间直接跳页，新 hash 已额外压入一项。
    unwind(activeDepth + 1, 0, location.hash)
    return
  }
  activeDepth = depth()
  if (activeDepth < layers.length) layers.at(-1)?.close()
  else if (!layers.length && activeDepth) syncHistory()
})
// 刷新不会重开弹层。
if (depth()) syncHistory()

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
