import { useCallback, useEffect, useState } from 'react'

export type Skin = 'paper' | 'swiss' | 'night' | 'auto'
export interface Look { skin: Skin; accent: number; rs: number; fs: number; gap: number; slim: boolean }

export const SKINS: Array<{ id: Skin; name: string; hint: string }> = [
  { id: 'paper', name: '纸本', hint: '暖纸、文楷标题' },
  { id: 'swiss', name: '瑞士', hint: '黑白网格、无衬线' },
  { id: 'night', name: '夜读', hint: '深色、低亮度' },
  { id: 'auto', name: '跟随系统', hint: '白天纸本，夜里夜读' }
]
/** 用户可选的强调色，覆盖 --ac；浅色主题用 light，夜读用 dark。 */
export const ACCENTS = [
  { name: '默认', light: '', dark: '' },
  { name: '靛', light: '#33467a', dark: '#a9bfd6' },
  { name: '黛', light: '#2f5d55', dark: '#8fc2b5' },
  { name: '柿', light: '#a04e1d', dark: '#e8a27a' },
  { name: '莓', light: '#8e3456', dark: '#e29ab4' },
  { name: '墨', light: '#1e1e1e', dark: '#e8e2d4' }
]

const KEY = 'rishi-look'
const DEFAULT: Look = { skin: 'paper', accent: 0, rs: 1, fs: 1, gap: 1, slim: false }

function load(): Look {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Look> | null
    if (saved) return { ...DEFAULT, ...saved }
  } catch { /* 存坏了就用默认外观 */ }
  // 旧版只有暖纸 / 炭墨两个主题
  return { ...DEFAULT, skin: localStorage.getItem('folio-theme') === 'charcoal' ? 'night' : 'paper' }
}

const systemDark = () => matchMedia('(prefers-color-scheme: dark)')
export function resolveSkin(skin: Skin): Exclude<Skin, 'auto'> { return skin === 'auto' ? (systemDark().matches ? 'night' : 'paper') : skin }

function apply(look: Look): void {
  const root = document.documentElement
  const skin = resolveSkin(look.skin)
  root.dataset.look = skin
  const accent = ACCENTS[look.accent] ?? ACCENTS[0]
  const color = skin === 'night' ? accent.dark : accent.light
  if (color) root.style.setProperty('--ac', color)
  else root.style.removeProperty('--ac')
  for (const key of ['rs', 'fs', 'gap'] as const) root.style.setProperty(`--${key}`, String(look[key]))
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--bg').trim())
}

/** 在首次渲染前调用，避免夜读用户先看到一闪的浅色。 */
export function applySavedLook(): void { apply(load()) }

export function useLook(): [Look, (patch: Partial<Look>) => void] {
  const [look, setLook] = useState(load)
  useEffect(() => {
    apply(look)
    localStorage.setItem(KEY, JSON.stringify(look))
    const media = systemDark()
    const listener = () => apply(look)
    media.addEventListener('change', listener)
    return () => media.removeEventListener('change', listener)
  }, [look])
  const patch = useCallback((value: Partial<Look>) => setLook((current) => ({ ...current, ...value })), [])
  return [look, patch]
}
