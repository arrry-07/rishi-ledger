import {
  Children,
  Fragment,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ChangeEventHandler,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode
} from 'react'
import { createPortal } from 'react-dom'
import { triggerFeedback } from '../lib/feedback'
import { Icon } from './icons'
import { registerTopDismiss } from './ui'

interface ParsedOption {
  value: string
  label: string
  disabled: boolean
}

function textOf(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children)
  return ''
}

function parseOptions(children: ReactNode, out: ParsedOption[] = []): ParsedOption[] {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return
    const el = child as ReactElement<{ value?: string | number | readonly string[]; disabled?: boolean; children?: ReactNode }>
    if (el.type === Fragment || el.type === 'optgroup') {
      parseOptions(el.props.children, out)
      return
    }
    if (el.type === 'option') {
      const label = textOf(el.props.children)
      const value = el.props.value !== undefined ? String(el.props.value) : label
      out.push({ value, label, disabled: Boolean(el.props.disabled) })
      return
    }
    // 支持少量只包着 <option> / Fragment 的小组件（如 AccountOptions）
    if (typeof el.type === 'function') {
      try {
        const rendered = (el.type as (props: Record<string, unknown>) => ReactNode)(el.props as Record<string, unknown>)
        parseOptions(rendered, out)
      } catch {
        // 含 Hook 的组件无法直接调用，兜底交给 DOM 同步读取
      }
    }
  })
  return out
}

function readDomOptions(select: HTMLSelectElement | null): ParsedOption[] {
  if (!select) return []
  return Array.from(select.options).map((opt) => ({
    value: opt.value,
    label: opt.textContent ?? opt.label ?? opt.value,
    disabled: opt.disabled
  }))
}

function setNativeSelectValue(select: HTMLSelectElement, nextValue: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')
  if (descriptor?.set) descriptor.set.call(select, nextValue)
  else select.value = nextValue
  select.dispatchEvent(new Event('change', { bubbles: true }))
}

export interface SelectProps {
  id?: string
  name?: string
  value?: string | number | readonly string[]
  defaultValue?: string | number | readonly string[]
  disabled?: boolean
  required?: boolean
  className?: string
  style?: CSSProperties
  title?: string
  sheetTitle?: string
  variant?: 'default' | 'inline'
  'aria-label'?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean | 'true' | 'false'
  onChange?: ChangeEventHandler<HTMLSelectElement>
  children?: ReactNode
}

interface PopPos {
  top?: number
  bottom?: number
  left: number
  width: number
  maxHeight: number
  flip: boolean
}

export function Select({
  id,
  name,
  value,
  defaultValue,
  disabled,
  required,
  className = '',
  style,
  title,
  sheetTitle,
  variant,
  'aria-label': ariaLabel,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  onChange,
  children
}: SelectProps) {
  const wrapRef = useRef<HTMLSpanElement>(null)
  const nativeRef = useRef<HTMLSelectElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && window.innerWidth <= 600)
  const [pos, setPos] = useState<PopPos | null>(null)
  const [domOptions, setDomOptions] = useState<ParsedOption[] | null>(null)
  const [activeIndex, setActiveIndex] = useState(-1)

  const parsedOptions = useMemo(() => parseOptions(children), [children])
  const options = domOptions && domOptions.length > 0 ? domOptions : parsedOptions
  const isInline = variant === 'inline' || /\bed\b/.test(className)

  const currentValue = value !== undefined
    ? String(value)
    : nativeRef.current?.value ?? (defaultValue !== undefined ? String(defaultValue) : options[0]?.value ?? '')

  // 确保即使 children 里包含使用 Hook 的子组件（如 AccountOptions），也能从真实 DOM options 读取文字
  useLayoutEffect(() => {
    const el = nativeRef.current
    if (!el) return
    const next = readDomOptions(el)
    setDomOptions((prev) => {
      if (
        prev
        && prev.length === next.length
        && prev.every((item, i) => item.value === next[i].value && item.label === next[i].label && item.disabled === next[i].disabled)
      ) {
        return prev
      }
      return next
    })
  }, [children, value, open])

  const selectedOption = options.find((opt) => opt.value === currentValue) ?? options[0]
  const displayLabel = selectedOption?.label ?? ''

  const resolvedTitle = sheetTitle ?? ariaLabel ?? title ?? '请选择'

  const closeMenu = useCallback(() => {
    setOpen(false)
  }, [])

  const openMenu = useCallback(() => {
    if (disabled) return
    const isNarrow = typeof window !== 'undefined' && window.innerWidth <= 600
    setMobile(isNarrow)
    const idx = options.findIndex((opt) => opt.value === currentValue && !opt.disabled)
    setActiveIndex(idx >= 0 ? idx : options.findIndex((opt) => !opt.disabled))
    setOpen(true)
    void triggerFeedback('tap')
  }, [disabled, options, currentValue])

  const toggleMenu = useCallback(() => {
    if (open) closeMenu()
    else openMenu()
  }, [open, closeMenu, openMenu])

  // 桌面端弹出层定位与翻转
  useLayoutEffect(() => {
    if (!open || mobile) {
      setPos(null)
      return
    }
    const updatePosition = () => {
      const anchor = wrapRef.current
      if (!anchor) return
      const rect = anchor.getBoundingClientRect()
      const vw = window.innerWidth
      const vh = window.innerHeight
      const pad = 8
      const gap = 6
      const spaceBelow = vh - rect.bottom - pad - gap
      const spaceAbove = rect.top - pad - gap
      const estimated = Math.min(320, Math.max(48, options.length * 42 + 12))
      const flip = spaceBelow < Math.min(200, estimated) && spaceAbove > spaceBelow
      const width = Math.min(Math.max(rect.width, 168), vw - pad * 2)
      const left = Math.max(pad, Math.min(rect.left, vw - width - pad))
      const maxHeight = Math.max(120, Math.min(320, Math.floor((flip ? spaceAbove : spaceBelow) || vh * 0.5), Math.floor(vh * 0.5)))
      setPos(flip
        ? { bottom: vh - rect.top + gap, left, width, maxHeight, flip: true }
        : { top: rect.bottom + gap, left, width, maxHeight, flip: false })
    }
    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [open, mobile, options.length])

  // 注册顶层关闭器（Android 返回键/Esc 先关闭 Select 菜单，不误关底层 Drawer）
  useEffect(() => {
    if (!open) return
    const unregister = registerTopDismiss(closeMenu)
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        closeMenu()
        nativeRef.current?.focus({ preventScroll: true })
        return
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        event.stopImmediatePropagation()
        const step = event.key === 'ArrowDown' ? 1 : -1
        setActiveIndex((prev) => {
          if (!options.length) return -1
          for (let i = 1; i <= options.length; i += 1) {
            const candidate = (Math.max(0, prev) + step * i + options.length) % options.length
            if (!options[candidate].disabled) return candidate
          }
          return prev
        })
        return
      }
      if ((event.key === 'Enter' || event.key === ' ') && activeIndex >= 0 && options[activeIndex] && !options[activeIndex].disabled) {
        event.preventDefault()
        event.stopImmediatePropagation()
        const picked = options[activeIndex]
        if (nativeRef.current && picked.value !== currentValue) {
          setNativeSelectValue(nativeRef.current, picked.value)
        }
        void triggerFeedback('tap')
        closeMenu()
        nativeRef.current?.focus({ preventScroll: true })
      }
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (!target) return
      if (wrapRef.current?.contains(target) || popRef.current?.contains(target)) return
      closeMenu()
    }
    window.addEventListener('keydown', onKeyDown, true)
    if (!mobile) document.addEventListener('pointerdown', onPointerDown, true)
    return () => {
      unregister()
      window.removeEventListener('keydown', onKeyDown, true)
      if (!mobile) document.removeEventListener('pointerdown', onPointerDown, true)
    }
  }, [open, mobile, options, activeIndex, currentValue, closeMenu])

  // 将当前高亮选项滚入视野
  useEffect(() => {
    if (!open || activeIndex < 0) return
    const item = popRef.current?.querySelector<HTMLElement>(`[data-opt-idx="${activeIndex}"]`)
    item?.scrollIntoView({ block: 'nearest' })
  }, [open, activeIndex])

  const handleSelectPick = (option: ParsedOption) => {
    if (option.disabled) return
    if (nativeRef.current && option.value !== currentValue) {
      setNativeSelectValue(nativeRef.current, option.value)
    }
    void triggerFeedback('tap')
    closeMenu()
    nativeRef.current?.focus({ preventScroll: true })
  }

  const onNativeMouseDown = (event: MouseEvent<HTMLSelectElement>) => {
    if (disabled) return
    event.preventDefault()
  }

  const onNativeClick = (event: MouseEvent<HTMLSelectElement>) => {
    event.preventDefault()
    if (disabled) return
    nativeRef.current?.focus({ preventScroll: true })
    toggleMenu()
  }

  const onNativeKeyDown = (event: KeyboardEvent<HTMLSelectElement>) => {
    if (disabled || open) return
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      openMenu()
    }
  }

  const wrapClass = [
    'sel-wrap',
    isInline && 'sel-inline',
    className
  ].filter(Boolean).join(' ')

  const optionNodes = options.map((opt, idx) => {
    const selected = opt.value === currentValue
    const active = idx === activeIndex
    return <button
      key={`${opt.value}-${idx}`}
      type="button"
      role="option"
      aria-selected={selected}
      data-opt-idx={idx}
      disabled={opt.disabled}
      className={['sel-opt', selected && 'is-sel', active && 'is-act'].filter(Boolean).join(' ')}
      onMouseEnter={() => { if (!opt.disabled) setActiveIndex(idx) }}
      onClick={() => handleSelectPick(opt)}
    >
      <span className="sel-opt-text">{opt.label}</span>
      {selected && <span className="sel-check" aria-hidden="true">✓</span>}
    </button>
  })

  const portal = open && typeof document !== 'undefined'
    ? createPortal(
      mobile
        ? <div className="sel-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) closeMenu() }} onClick={(event) => { if (event.target === event.currentTarget) closeMenu() }}>
          <div ref={popRef} className="sel-sheet" role="listbox" id={listId} aria-label={resolvedTitle}>
            <div className="sel-handle" aria-hidden="true"><i /></div>
            <div className="sel-sheet-head">
              <b>{resolvedTitle}</b>
              <button type="button" className="ib" aria-label="关闭" onClick={closeMenu}><Icon name="close" /></button>
            </div>
            <div className="sel-sheet-list">{optionNodes}</div>
          </div>
        </div>
        : pos
          ? <div
            ref={popRef}
            className={`sel-pop${pos.flip ? ' flip' : ''}`}
            role="listbox"
            id={listId}
            aria-label={resolvedTitle}
            style={{
              top: pos.top !== undefined ? `${pos.top}px` : undefined,
              bottom: pos.bottom !== undefined ? `${pos.bottom}px` : undefined,
              left: `${pos.left}px`,
              width: `${pos.width}px`,
              maxHeight: `${pos.maxHeight}px`
            }}
          >
            {optionNodes}
          </div>
          : null,
      document.body
    )
    : null

  return <>
    <span
      ref={wrapRef}
      className={wrapClass}
      style={style}
      data-open={open ? 'true' : undefined}
      data-disabled={disabled ? 'true' : undefined}
    >
      <select
        ref={nativeRef}
        id={id}
        name={name}
        value={value}
        defaultValue={defaultValue}
        disabled={disabled}
        required={required}
        title={title}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        aria-invalid={ariaInvalid}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onChange={onChange}
        onMouseDown={onNativeMouseDown}
        onClick={onNativeClick}
        onKeyDown={onNativeKeyDown}
      >
        {children}
      </select>
      <span className="sel-face" aria-hidden="true">
        <span className="sel-face-text">{displayLabel}</span>
        {!isInline && <span className="sel-arrow"><Icon name="down" small /></span>}
      </span>
    </span>
    {portal}
  </>
}
