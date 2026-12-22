import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type FocusEvent, type FormEvent, type ReactNode, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { useLocalText } from './useLocalText'
import { cssVars } from '../lib/css'
import { formatCents, inputCents, toCents } from '../domain/money'
import type { Badge } from '../lib/categoryLook'
import { Tile } from './icons'

/** 共用小件：按钮、卡片、设置行、进度条、单选列表、金额输入、弹层退场。样式都在 base.css。 */

type ButtonProps = ComponentProps<'button'> & { kind?: 'pri' | 'danger' | 'ghost'; small?: boolean }
export function Button({ kind, small, className = '', type = 'button', ...rest }: ButtonProps) {
  return <button type={type} className={['btn', kind, small && 'small', className].filter(Boolean).join(' ')} {...rest} />
}

/** 带文字或只有图标的安静按钮，label 在只剩图标时给读屏用。 */
export function Tool({ label, className = '', type = 'button', ...rest }: ComponentProps<'button'> & { label?: string }) {
  return <button type={type} className={`tool ${className}`} aria-label={label} title={label} {...rest} />
}

export function Card({ title, extra, className = '', label, id, children }: { title?: ReactNode; extra?: ReactNode; className?: string; label?: string; id?: string; children: ReactNode }) {
  return <section className={`card ${className}`} aria-label={label} id={id}>{title !== undefined && <h2><span>{title}</span>{extra}</h2>}{children}</section>
}

/** 设置里的一行：左边名字和说明，右边控件。wide 的行在手机上换成上下排。 */
export function Row({ title, hint, badge, wide, below, htmlFor, children }: { title: ReactNode; hint?: ReactNode; badge?: Badge; wide?: boolean; below?: ReactNode; htmlFor?: string; children?: ReactNode }) {
  const text = <>{title}{hint && <small>{hint}</small>}</>
  return <div className={`srow ${badge ? 'has-tile' : ''} ${wide ? 'wide' : ''}`}>{badge && <Tile name={badge.icon} color={badge.color} />}{htmlFor ? <label htmlFor={htmlFor}>{text}</label> : <div>{text}</div>}<div className="ctl">{children}</div>{below && <div className="below">{below}</div>}</div>
}

/** 进度条。mark 是竖线的位置（按日期该到哪）。 */
export function Meter({ value, color, mark, thin, title }: { value: number; color?: string; mark?: number; thin?: boolean; title?: string }) {
  return <div className={`run ${thin ? 'thin' : ''}`}><i style={{ width: `${Math.min(100, Math.max(0, value))}%`, ...(color ? cssVars({ '--c': color }) : {}) }} />{mark !== undefined && mark > 0 && <em style={{ left: `${Math.min(100, mark)}%` }} title={title} />}</div>
}

/** 带说明的单选列表。 */
export function Pick<T extends string>({ name, label, value, options, onChange }: { name: string; label: string; value: T; options: ReadonlyArray<readonly [T, string, ReactNode]>; onChange: (value: T) => void }) {
  return <div className="pick" role="radiogroup" aria-label={label}>{options.map(([id, text, hint]) => <label key={id}><input type="radio" name={name} value={id} checked={value === id} onChange={() => onChange(id)} aria-describedby={`${name}-${id}`} aria-label={text} /><span>{text}</span><small id={`${name}-${id}`}>{hint}</small></label>)}</div>
}

/** 失焦或回车时保存的金额输入。grouped：没在打字时带千分位显示。 */
export function MoneyInput({ id, label, cents, onSave, placeholder, grouped }: { id?: string; label?: string; cents: number | null; onSave: (cents: number) => void; placeholder: string; grouped?: boolean }) {
  const initial = cents ? inputCents(cents) : ''
  const [text, setText] = useLocalText(initial)
  const [typing, setTyping] = useState(false)
  // 聚焦时去掉千分位，换了字选区会丢；当场换完再全选，按 Tab 进来直接打字才是替换而不是接在后面
  const focus = (event: FocusEvent<HTMLInputElement>) => { if (grouped) { flushSync(() => setTyping(true)); event.target.select() } else setTyping(true) }
  return <input id={id} type="text" className="num" inputMode="decimal" aria-label={label} placeholder={placeholder} value={grouped && !typing && cents ? formatCents(cents, false, '') : text} onFocus={focus} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} onBlur={() => { setTyping(false); if (text !== initial) { const next = toCents(text); if (next >= 0) onSave(next) } }} />
}

export const submit = (run: () => Promise<void>) => (event: FormEvent) => { event.preventDefault(); void run() }

export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * 弹层退场。弹层一关就立刻卸载，历史和焦点按原来的时机处理；这里只留一份不能点的影子淡出去。
 * 影子去掉 id、名字和角色，读屏和查找都碰不到它。
 */
export function useExit(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    return () => {
      if (still() || document.visibilityState === 'hidden') return
      const ghost = node.cloneNode(true) as HTMLElement
      ghost.setAttribute('aria-hidden', 'true')
      ghost.inert = true
      // 类名也换一个，页面上「有没有弹层」的判断不会把影子算进去
      for (const item of [ghost, ...ghost.querySelectorAll('*')]) for (const name of ['scrim', 'drw', 'pal', 'lb']) if (item.classList.contains(name)) item.classList.replace(name, `${name}-out`)
      for (const item of [ghost, ...ghost.querySelectorAll('*')]) for (const name of ['id', 'for', 'role', 'aria-modal', 'aria-label', 'name']) item.removeAttribute(name)
      // 开发模式会假卸载一次，节点还在页面上就不用放影子
      queueMicrotask(() => {
        if (node.isConnected) return
        const host = document.createElement('exit-shadow')
        host.append(ghost)
        document.body.append(host)
        window.setTimeout(() => host.remove(), 150)
      })
    }
  }, [ref])
}

/** 换日期时内容按方向轻移。只动 data-slip 标出来的部分，箭头留在原地，连点才点得准。 */
export function useSlip<T extends HTMLElement>(key: string): RefObject<T | null> {
  const ref = useRef<T>(null)
  const last = useRef(key)
  useEffect(() => {
    const from = last.current
    last.current = key
    if (from === key || still()) return
    const by = key > from ? 18 : -18
    for (const node of ref.current?.querySelectorAll<HTMLElement>('[data-slip]') ?? []) node.animate([{ transform: `translateX(${by}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 200, easing: 'cubic-bezier(.2, .7, .2, 1)' })
  }, [key])
  return ref
}
