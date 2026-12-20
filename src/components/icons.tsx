import type { ReactNode } from 'react'

/** 全站图标：24 画板、1.8 描边、圆头。 */
const PATHS = {
  today: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  calendar: <><rect x="3.5" y="5" width="17" height="15" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  insights: <path d="M5 20V11M10 20V5M15 20v-7M20 20V8" />,
  review: <path d="M6 4v16M6 7h12M6 12h9M6 17h11" />,
  savings: <path d="M9 8 7.5 4h9L15 8M9 8h6c3 2.4 4.5 5 4.5 7.6 0 2.9-1.9 4.4-4.5 4.4H9c-2.6 0-4.5-1.5-4.5-4.4C4.5 13 6 10.4 9 8zM12 11.5v5M9.8 14h4.4" strokeLinejoin="round" />,
  settings: <><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4-4" /></>,
  left: <path d="m15 6-6 6 6 6" />,
  right: <path d="m9 6 6 6-6 6" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  star: <path d="m12 3.5 2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.8l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z" strokeLinejoin="round" />,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" /></>,
  photo: <><rect x="3.5" y="5" width="17" height="14" rx="2.5" /><circle cx="9" cy="10" r="1.6" /><path d="m4 17 5-4 3.5 2.8L16 12l4.5 4" strokeLinejoin="round" /></>,
  trash: <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5" strokeLinejoin="round" />,
  lock: <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  rail: <><rect x="3.5" y="5" width="17" height="14" rx="2.5" /><path d="M9.5 5v14" /></>,
  skin: <><circle cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 0 0 0 16z" fill="currentColor" /></>,
  repeat: <path d="M4 11a7.5 7.5 0 0 1 13-4.5L19.5 9M19.5 4.5V9H15M20 13a7.5 7.5 0 0 1-13 4.5L4.5 15M4.5 19.5V15H9" strokeLinejoin="round" />,
  save: <path d="M12 4v11M7.5 11 12 15.5 16.5 11M5 20h14" strokeLinejoin="round" />
} satisfies Record<string, ReactNode>

export type IconName = keyof typeof PATHS

export function Icon({ name }: { name: IconName }) {
  return <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">{PATHS[name]}</svg>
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
