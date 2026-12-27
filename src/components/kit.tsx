import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps, type FormEvent, type ReactNode } from 'react'
import { useApp } from '../app-context'
import { useLocalText } from './useLocalText'
import { cssVars } from '../lib/css'
import { formatCents, inputCents, toCents } from '../domain/money'
import { triggerFeedback } from '../lib/feedback'
import type { Badge } from '../lib/categoryLook'
import { Tile } from './icons'
import { InlineFeedback } from './ui'

export * from './motion'

/** 共用小件：按钮、卡片、设置行、进度条、单选列表、金额输入。样式都在 base.css；动效在 motion.tsx，从这里一起导出。 */

type ButtonProps = ComponentProps<'button'> & { kind?: 'pri' | 'danger' | 'ghost'; small?: boolean }
export function Button({ kind, small, className = '', type = 'button', onClick, disabled, ...rest }: ButtonProps) {
  return <button type={type} disabled={disabled} className={['btn', kind, small && 'small', className].filter(Boolean).join(' ')} onClick={(event) => { if (!disabled) void triggerFeedback('tap'); onClick?.(event) }} {...rest} />
}

/** 带文字或只有图标的安静按钮，label 在只剩图标时给读屏用。 */
export function Tool({ label, className = '', type = 'button', onClick, disabled, ...rest }: ComponentProps<'button'> & { label?: string }) {
  return <button type={type} disabled={disabled} className={`tool ${className}`} aria-label={label} title={label} onClick={(event) => { if (!disabled) void triggerFeedback('tap'); onClick?.(event) }} {...rest} />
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
  return <div className={`run ${thin ? 'thin' : ''}`}><i style={cssVars({ '--at': `${Math.min(100, Math.max(0, value))}%`, ...(color && { '--c': color }) })} />{mark !== undefined && mark > 0 && <em style={{ left: `${Math.min(100, mark)}%` }} title={title} />}</div>
}

/** 带说明的单选列表。 */
export function Pick<T extends string>({ name, label, value, options, onChange }: { name: string; label: string; value: T; options: ReadonlyArray<readonly [T, string, ReactNode]>; onChange: (value: T) => void }) {
  return <div className="pick" role="radiogroup" aria-label={label}>{options.map(([id, text, hint]) => <label key={id}><input type="radio" name={name} value={id} checked={value === id} onChange={() => { void triggerFeedback('tap'); onChange(id) }} aria-describedby={`${name}-${id}`} aria-label={text} /><span>{text}</span><small id={`${name}-${id}`}>{hint}</small></label>)}</div>
}

/** 失焦或回车时保存的金额输入。grouped：没在打字时带千分位显示。认不出时不保存并提示原因。 */
export function MoneyInput({ id, label, cents, onSave, placeholder, grouped, prefix }: { id?: string; label?: string; cents: number | null; onSave: (cents: number) => void; placeholder: string; grouped?: boolean; prefix?: string }) {
  const initial = cents ? inputCents(cents) : ''
  const [text, setText] = useLocalText(initial)
  const [typing, setTyping] = useState(false)
  const [error, setError] = useState('')
  const errId = useId()
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => { setError('') }, [initial])
  // 聚焦时去掉千分位，换了字选区会丢；换完再全选，按 Tab 进来直接打字才是替换而不是接在后面
  useLayoutEffect(() => { if (grouped && typing) box.current?.select() }, [grouped, typing])
  const commit = () => {
    setTyping(false)
    if (text === initial) { setError(''); return }
    const raw = text.trim()
    if (raw === '') { setError(''); onSave(0); return }
    const body = raw.replace(/^[¥￥]\s*/, '')
    if (!/^(?:\d+|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(body)) { setError('只能填数字，例如 3650'); return }
    const clean = body.replaceAll(',', '')
    if (/^0+(?:\.0{1,2})?$/.test(clean)) { setError(''); onSave(0); return }
    const next = toCents(clean)
    if (next <= 0) { setError('只能填数字，例如 3650'); return }
    setError('')
    onSave(next)
  }
  const input = <input ref={box} id={id} type="text" className="num" inputMode="decimal" aria-label={label} aria-invalid={error ? true : undefined} aria-describedby={error ? errId : undefined} placeholder={placeholder} value={grouped && !typing && cents && !error ? formatCents(cents, false, '') : text} onFocus={() => setTyping(true)} onChange={(event) => { setText(event.target.value); if (error) setError('') }} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} onBlur={commit} />
  if (!prefix) return <span className={`money-wrap ${error ? 'err' : ''}`}>{input}{error && <span className="ferr" id={errId} role="alert">{error}</span>}</span>
  return <span className={`money-wrap grouped ${error ? 'err' : ''}`}><span className="yen">{prefix}{input}</span>{error && <span className="ferr" id={errId} role="alert">{error}</span>}</span>
}

/**
 * 编辑抽屉底下那排按钮：一直贴在抽屉底边。出错提示放在按钮正上方，出现时滚进视野。
 * 手机键盘多数只盖住页面、不缩小页面，所以跟着可见区域把遮罩底边抬起来，保存按钮才不会压在键盘下面。
 */
export function FootBar({ summary, children }: { summary?: ReactNode; children: ReactNode }) {
  const { feedback } = useApp()
  const bar = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const view = window.visualViewport
    const scrim = bar.current?.closest<HTMLElement>('.scrim')
    if (!view || !scrim) return
    const fit = () => {
      // 双指放大也会让可见区域变小，那时不动
      const covered = view.scale > 1.01 ? 0 : Math.round(window.innerHeight - view.height - view.offsetTop)
      scrim.style.bottom = covered > 0 ? `${covered}px` : ''
      const field = document.activeElement
      if (covered > 0 && field instanceof HTMLElement && scrim.contains(field)) field.scrollIntoView({ block: 'nearest' })
    }
    fit()
    view.addEventListener('resize', fit)
    view.addEventListener('scroll', fit)
    return () => { view.removeEventListener('resize', fit); view.removeEventListener('scroll', fit); scrim.style.bottom = '' }
  }, [])
  return <div ref={bar} className={`footbar ${feedback ? 'has-msg' : ''}`}><InlineFeedback />{summary && <div className="footbar-sum">{summary}</div>}<div className="rva">{children}</div></div>
}

export const submit = (run: () => Promise<void>) => (event: FormEvent) => { event.preventDefault(); void run() }
