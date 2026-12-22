import type { ReactNode } from 'react'
import { cssVars } from '../lib/css'

/** 全站图标：24 画板、圆头圆角。带 fl 的闭合图形在双色图标里填同色浅底，单色时不填。 */
const PATHS = {
  today: <><circle className="fl" cx="12" cy="12" r="4.2" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></>,
  calendar: <><rect className="fl" x="3.5" y="5" width="17" height="15" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  insights: <><rect className="fl" x="4" y="11.5" width="4" height="8.5" rx="1.2" /><rect className="fl" x="10" y="4.5" width="4" height="15.5" rx="1.2" /><rect className="fl" x="16" y="8.5" width="4" height="11.5" rx="1.2" /></>,
  review: <><path className="fl" d="M6 3.5h9.5A2.5 2.5 0 0 1 18 6v14.5l-6-3.6-6 3.6z" /><path d="M9.5 8h5M9.5 11.5h5" /></>,
  savings: <><path className="fl" d="M9 8 7.5 4h9L15 8c3 2 4.5 4.8 4.5 7.5 0 2.9-1.9 4.5-4.5 4.5H9c-2.6 0-4.5-1.6-4.5-4.5C4.5 12.8 6 10 9 8z" /><path d="M12 11.5v5M9.8 14h4.4" /></>,
  settings: <><path d="M4 7h9M18.5 7H20M4 17h1.5M11 17h9" /><circle className="fl" cx="15.8" cy="7" r="2.5" /><circle className="fl" cx="8.2" cy="17" r="2.5" /></>,
  food: <><path className="fl" d="M3.5 11.5h17a8.5 8.5 0 0 1-5 7.6v1.4h-7v-1.4a8.5 8.5 0 0 1-5-7.6z" /><path d="M9 3.5c-1.2 1.3 1.2 2.6 0 4.2M14 3.5c-1.2 1.3 1.2 2.6 0 4.2" /></>,
  social: <><circle className="fl" cx="9" cy="8.5" r="3.3" /><path className="fl" d="M2.8 19.5c0-3.4 2.7-5.6 6.2-5.6s6.2 2.2 6.2 5.6z" /><path d="M15.6 5.5a3.2 3.2 0 0 1 0 6M17.8 14.3c2.1.7 3.4 2.5 3.4 5.2" /></>,
  digital: <><rect className="fl" x="6.5" y="3" width="11" height="18" rx="2.8" /><path d="M10.7 17.7h2.6" /></>,
  learn: <><path className="fl" d="M12 6.5C10 5 7 4.6 3.5 5v13c3.5-.4 6.5 0 8.5 1.5 2-1.5 5-1.9 8.5-1.5V5C17 4.6 14 5 12 6.5z" /><path d="M12 6.5v13" /></>,
  move: <><rect className="fl" x="5" y="3.5" width="14" height="14" rx="3.2" /><path d="M5 10.5h14M8.7 14.2h.01M15.3 14.2h.01M8.2 17.5l-1.5 3M15.8 17.5l1.5 3" /></>,
  home: <><path className="fl" d="M4 11.2 12 4.5l8 6.7V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19z" /><path d="M9.7 20.5v-5.8h4.6v5.8" /></>,
  fun: <><path className="fl" d="M3.5 7h17v3.2a1.9 1.9 0 0 0 0 3.6V17h-17v-3.2a1.9 1.9 0 0 0 0-3.6z" /><path d="M14.5 7.2v1.6M14.5 11.2v1.6M14.5 15.2v1.6" /></>,
  other: <><circle className="fl" cx="12" cy="12" r="8.2" /><path d="M8.3 12h.01M12 12h.01M15.7 12h.01" /></>,
  income: <><circle className="fl" cx="12" cy="12" r="8.2" /><path d="M15 9l-6 6M9 10.3V15h4.7" /></>,
  budget: <><path className="fl" d="M11 4.5a8 8 0 1 0 8.5 8.5H11z" /><path d="M14.5 3.8a7.2 7.2 0 0 1 5.7 5.7h-5.7z" /></>,
  wallet: <><path className="fl" d="M4 7.3A2.3 2.3 0 0 1 6.3 5H17v3.2h1.3A1.7 1.7 0 0 1 20 9.9v7.4a1.7 1.7 0 0 1-1.7 1.7h-12A2.3 2.3 0 0 1 4 16.7z" /><path d="M4.2 7.3c.3.6 1 .9 1.9.9H17M16 13.6h.01" /></>,
  repeat: <path d="M4 11a8 8 0 0 1 13.7-4.6L20 8.6M20 4v4.6h-4.6M20 13a8 8 0 0 1-13.7 4.6L4 15.4M4 20v-4.6h4.6" />,
  read: <><path className="fl" d="m11 3.5 1.9 5.6 5.6 1.9-5.6 1.9L11 18.5l-1.9-5.6L3.5 11l5.6-1.9z" /><path d="M18.5 16v4.5M16.3 18.2h4.5" /></>,
  backup: <><path className="fl" d="M4 8.5l2-4h12l2 4V18a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18z" /><path d="M4 8.5h16M12 11.3v5M9.8 14.2l2.2 2.2 2.2-2.2" /></>,
  sync: <path className="fl" d="M7 18.5a4 4 0 0 1-.6-7.9 5.8 5.8 0 0 1 11.2 1A3.5 3.5 0 0 1 17.2 18.5z" />,
  swap: <><rect className="fl" x="3" y="5" width="12.5" height="9.5" rx="1.8" /><path d="M6.5 18h4.5" /><rect className="fl" x="14" y="9.5" width="7" height="11" rx="1.8" /></>,
  bill: <><path className="fl" d="M6 3.5h8l4.5 4.5v11a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19V5A1.5 1.5 0 0 1 6 3.5z" /><path d="M14 3.5V8h4.5M11.5 10.8v5.7M9.2 14.3l2.3 2.3 2.3-2.3" /></>,
  look: <><path className="fl" d="M12 3.8a8.2 8.2 0 1 0 0 16.4c1.3 0 1.9-.9 1.6-2-.4-1.4.5-2.5 1.9-2.5h1.9c1.7 0 2.8-1.2 2.8-3 0-5-3.7-8.9-8.2-8.9z" /><path d="M7.7 12.3h.01M9.7 8.3h.01M14.3 8.3h.01" /></>,
  lock: <><rect className="fl" x="5" y="10.5" width="14" height="9.8" rx="2.4" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.3v2" /></>,
  keys: <><rect className="fl" x="3" y="6" width="18" height="12" rx="2.4" /><path d="M6.7 10h.01M10.2 10h.01M13.8 10h.01M17.3 10h.01M8.2 14.2h7.6" /></>,
  bin: <><path className="fl" d="M6.5 9.5h11l-.7 9.2a1.5 1.5 0 0 1-1.5 1.3H8.7a1.5 1.5 0 0 1-1.5-1.3z" /><path d="M4.5 9.5h15M12 7V2.8M9.7 5l2.3-2.3L14.3 5" /></>,
  swapmoney: <><circle className="fl" cx="12" cy="12" r="8.2" /><path d="M8 10.3h7.5M13.5 8.2l2.1 2.1M16 13.7H8.5M10.5 15.8l-2.1-2.1" /></>,
  warn: <><path className="fl" d="M12 4 21 19.5H3z" /><path d="M12 10v4.5M12 17.2h.01" /></>,
  reset: <><path className="fl" d="M6 7.5h12l-.8 11.1a1.5 1.5 0 0 1-1.5 1.4H8.3a1.5 1.5 0 0 1-1.5-1.4z" /><path d="M4 7.5h16M9.3 7.5V5a1 1 0 0 1 1-1h3.4a1 1 0 0 1 1 1v2.5" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4-4" /></>,
  left: <path d="m15 6-6 6 6 6" />,
  right: <path d="m9 6 6 6-6 6" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  star: <path d="m12 3.5 2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.8l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z" />,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" /></>,
  photo: <><rect x="3.5" y="5" width="17" height="14" rx="2.5" /><circle cx="9" cy="10" r="1.6" /><path d="m4 17 5-4 3.5 2.8L16 12l4.5 4" /></>,
  form: <path d="M4 6h7M4 12h7M4 18h7M15 6h5M15 12h5M15 18h5" />,
  skin: <><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" /></>,
  rail: <><rect x="3.5" y="5" width="17" height="14" rx="2.5" /><path d="M9.5 5v14" /></>,
  trash: <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5" />
} satisfies Record<string, ReactNode>

export type IconName = keyof typeof PATHS

/** 单色图标，跟着文字颜色走：搜索、箭头、关闭、加图、语音这些操作用。 */
export function Icon({ name }: { name: IconName }) {
  return <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">{PATHS[name]}</svg>
}

/** 双色图标：深色描边加同色浅填充。color 传 CSS 颜色，一般是 var(--i-xx) 或 var(--c-xx)。 */
export function Duo({ name, color }: { name: IconName; color: string }) {
  return <svg className="icon duo" viewBox="0 0 24 24" aria-hidden="true" style={cssVars({ '--c': color })}>{PATHS[name]}</svg>
}

/** 带浅底色的小方块图标，账目、设置行、标题前都用它。 */
export function Tile({ name, color, className = '' }: { name: IconName; color: string; className?: string }) {
  return <span className={`tile ${className}`} style={cssVars({ '--c': color })}><svg className="icon duo" viewBox="0 0 24 24" aria-hidden="true">{PATHS[name]}</svg></span>
}

/** 日拾的标志：太阳落在两条地平线上。 */
export function Logo() {
  return <svg className="logo" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><circle cx="16" cy="15" r="9" /><path d="M3 21h26M8 26h16" strokeLinecap="round" /></svg>
}

/** 心情月相：1 空心圆 → 5 满月。 */
export function Moon({ level }: { level: number }) {
  const phase = [0, -1, -0.5, 0, 0.5, 1][level] ?? 0
  return <svg viewBox="0 0 30 30" aria-hidden="true">
    <circle cx="15" cy="15" r="11" fill={level === 5 ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.7" />
    {level > 1 && level < 5 && <path d={`M15 4A11 11 0 0 1 15 26A${Math.abs(phase) * 11} 11 0 0 ${phase >= 0 ? 1 : 0} 15 4Z`} fill="currentColor" />}
  </svg>
}
