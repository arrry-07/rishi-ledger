import { useCallback, useEffect, useState } from 'react'
import { syncAndroidSystemBars } from './nativeAndroid'
import { persistBrowserPreference, subscribeSyncedPrefs } from '../domain/sync/settingsSync'

export type Skin = 'paper' | 'swiss' | 'night' | 'auto'
export interface Look { skin: Skin; accent: number; rs: number; fs: number; gap: number; slim: boolean }

export const SKINS: Array<{ id: Skin; name: string; hint: string }> = [
  { id: 'paper', name: '纸本', hint: '暖纸、朱印' },
  { id: 'swiss', name: '瑞士', hint: '黑白、无衬线' },
  { id: 'night', name: '夜读', hint: '暖炭、朱砂' },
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

export function getLookPrefs(): Look {
  const storage = globalThis.localStorage
  try {
    const saved = JSON.parse(storage?.getItem(KEY) ?? 'null') as Partial<Look> | null
    if (saved) return { ...DEFAULT, ...saved, accent: accentIndex(saved.accent) }
  } catch { /* 存坏了就用默认外观 */ }
  // 旧版只有暖纸 / 炭墨两个主题
  return { ...DEFAULT, skin: storage?.getItem('folio-theme') === 'charcoal' ? 'night' : 'paper' }
}

const systemDark = () => matchMedia('(prefers-color-scheme: dark)')
export function resolveSkin(skin: Skin): Exclude<Skin, 'auto'> { return skin === 'auto' ? (systemDark().matches ? 'night' : 'paper') : skin }

const SKIN_BASE: Record<Exclude<Skin, 'auto'>, { ink: string; sf: string }> = {
  paper: { ink: '#221f1c', sf: '#ffffff' },
  swiss: { ink: '#000000', sf: '#ffffff' },
  night: { ink: '#f2eee7', sf: '#1f1e1b' }
}
const HEX6 = /^#[0-9a-f]{6}$/i
const parseHex = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]
const hexOr = (value: string, fallback: string) => HEX6.test(value) ? value : fallback
export function hexRgb(hex: string): string { return parseHex(hex).join(', ') }
export function mixHex(a: string, b: string, weightA: number): string {
  const [ar, ag, ab] = parseHex(a)
  const [br, bg, bb] = parseHex(b)
  const blend = (x: number, y: number) => Math.round(x * weightA + y * (1 - weightA)).toString(16).padStart(2, '0')
  return `#${blend(ar, br)}${blend(ag, bg)}${blend(ab, bb)}`
}

function apply(look: Look): void {
  const root = document.documentElement
  const skin = resolveSkin(look.skin)
  root.dataset.look = skin
  for (const key of ['rs', 'fs', 'gap'] as const) root.style.setProperty(`--${key}`, String(look[key]))
  const styles = getComputedStyle(root)
  const accent = ACCENTS[accentIndex(look.accent)]
  const color = skin === 'night' ? accent.dark : accent.light
  // 深一档和浅底先写兜底色值，现代浏览器由 looks.css 的 @supports 升级回 color-mix
  if (color) {
    const ink = hexOr(styles.getPropertyValue('--ink').trim(), SKIN_BASE[skin].ink)
    const sf = hexOr(styles.getPropertyValue('--sf').trim(), SKIN_BASE[skin].sf)
    root.dataset.accent = String(look.accent)
    root.style.setProperty('--pick', color)
    root.style.setProperty('--pick-rgb', hexRgb(color))
    root.style.setProperty('--pick-deep', mixHex(color, ink, .82))
    root.style.setProperty('--pick-wash', mixHex(color, sf, .14))
  } else {
    delete root.dataset.accent
    for (const prop of ['--pick', '--pick-rgb', '--pick-deep', '--pick-wash']) root.style.removeProperty(prop)
  }
  const bg = styles.getPropertyValue('--bg').trim()
  const sf = styles.getPropertyValue('--sf').trim()
  // 和 looks.css 里的 color-scheme 一致
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', skin === 'night' ? 'dark' : 'only light')
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg)
  void syncAndroidSystemBars(skin, bg, sf)
}

/** 在首次渲染前调用，避免夜读用户先看到一闪的浅色。 */
export function applySavedLook(): void { apply(getLookPrefs()) }

export function applySyncedLook(): void {
  if (typeof document !== 'undefined') applySavedLook()
}

export function useLook(): [Look, (patch: Partial<Look>) => void] {
  const [look, setLook] = useState(getLookPrefs)
  useEffect(() => subscribeSyncedPrefs(() => setLook(getLookPrefs())), [])
  useEffect(() => {
    apply(look)
    const media = systemDark()
    const listener = () => apply(look)
    media.addEventListener('change', listener)
    return () => media.removeEventListener('change', listener)
  }, [look])
  const patch = useCallback((value: Partial<Look>) => {
    const next = { ...getLookPrefs(), ...value }
    localStorage.setItem(KEY, JSON.stringify(next))
    setLook(next)
    persistBrowserPreference('pref:look', next)
  }, [])
  return [look, patch]
}
