import { useCallback, useEffect, useState } from 'react'
import { syncAndroidSystemBars } from './nativeAndroid'

export type Skin = 'paper' | 'swiss' | 'night' | 'auto'
export interface Look { skin: Skin; accent: number; rs: number; fs: number; gap: number; slim: boolean }

export const SKINS: Array<{ id: Skin; name: string; hint: string }> = [
  { id: 'paper', name: '纸本', hint: '暖纸、蓝墨' },
  { id: 'swiss', name: '瑞士', hint: '黑白、无衬线' },
  { id: 'night', name: '夜读', hint: '深色、低亮度' },
  { id: 'auto', name: '跟随系统', hint: '白天纸本，夜里夜读' }
]
export interface Accent { name: string; light: string; dark: string; retired?: boolean }
/**
 * 用户可选的强调色；浅色主题用 light，夜读用 dark，留空就用主题自己的主色。
 * 浏览器里存的是下标，所以位置和顺序不能变。「靛」已并入默认蓝，只留位置，不再显示。
 */
export const ACCENTS: Accent[] = [
  { name: '默认', light: '', dark: '' },
  { name: '靛', light: '', dark: '', retired: true },
  { name: '黛', light: '#2f5d55', dark: '#8fc2b5' },
  { name: '柿', light: '#946200', dark: '#dcb165' },
  { name: '莓', light: '#8e3456', dark: '#e29ab4' },
  { name: '墨', light: '#1e1e1e', dark: '#e8e2d4' }
]

/** 存着的下标换成现在能用的：停用的和不认识的都回到默认。 */
export function accentIndex(saved: unknown): number {
  return typeof saved === 'number' && ACCENTS[saved] && !ACCENTS[saved].retired ? saved : 0
}

const KEY = 'rishi-look'
const DEFAULT: Look = { skin: 'paper', accent: 0, rs: 1, fs: 1, gap: 1, slim: false }

function load(): Look {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Look> | null
    if (saved) return { ...DEFAULT, ...saved, accent: accentIndex(saved.accent) }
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
  const accent = ACCENTS[accentIndex(look.accent)]
  const color = skin === 'night' ? accent.dark : accent.light
  // 深一档和浅底由 looks.css 从 --pick 算出来
  if (color) { root.dataset.accent = String(look.accent); root.style.setProperty('--pick', color) }
  else { delete root.dataset.accent; root.style.removeProperty('--pick') }
  for (const key of ['rs', 'fs', 'gap'] as const) root.style.setProperty(`--${key}`, String(look[key]))
  const styles = getComputedStyle(root)
  const bg = styles.getPropertyValue('--bg').trim()
  const sf = styles.getPropertyValue('--sf').trim()
  // 和 looks.css 里的 color-scheme 一致
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', skin === 'night' ? 'dark' : 'only light')
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg)
  void syncAndroidSystemBars(skin, bg, sf)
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
