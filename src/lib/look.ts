import { useCallback, useEffect, useState } from 'react'
import { syncAndroidSystemBars } from './nativeAndroid'
import { readStored } from './localSettingsStore'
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
  try {
    const saved = JSON.parse(readStored(KEY) ?? 'null') as Partial<Look> | null
    if (saved) return { ...DEFAULT, ...saved, accent: accentIndex(saved.accent) }
  } catch { /* 存坏了就用默认外观 */ }
  // 旧版只有暖纸 / 炭墨两个主题
  return { ...DEFAULT, skin: readStored('folio-theme') === 'charcoal' ? 'night' : 'paper' }
}

const systemDark = () => matchMedia('(prefers-color-scheme: dark)')
export function resolveSkin(skin: Skin): Exclude<Skin, 'auto'> { return skin === 'auto' ? (systemDark().matches ? 'night' : 'paper') : skin }

const SKIN_BASE: Record<Exclude<Skin, 'auto'>, { bg: string; ink: string; sf: string }> = {
  paper: { bg: '#faf7f2', ink: '#221f1c', sf: '#ffffff' },
  swiss: { bg: '#ffffff', ink: '#000000', sf: '#ffffff' },
  night: { bg: '#181715', ink: '#f2eee7', sf: '#1f1e1b' }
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

interface BarScrimEntry { id: number; alpha: number; dimNav: boolean }
let activeBarTheme: { skin: Exclude<Skin, 'auto'>; bg: string } | null = null
let nextScrimId = 1
const scrimStack: BarScrimEntry[] = []

function syncActiveBars(persistBase: boolean): void {
  const current = activeBarTheme
  if (!current) return
  if (!scrimStack.length) {
    void syncAndroidSystemBars(current.skin, current.bg, current.bg, persistBase ? undefined : { persist: false })
    return
  }
  if (persistBase) void syncAndroidSystemBars(current.skin, current.bg, current.bg)
  let maxAlpha = 0
  let dimNav = false
  for (const item of scrimStack) {
    if (item.alpha > maxAlpha) maxAlpha = item.alpha
    if (item.dimNav) dimNav = true
  }
  const clamped = Math.min(1, Math.max(0, maxAlpha))
  const dimmed = mixHex(current.bg, '#000000', 1 - clamped)
  const navColor = dimNav ? dimmed : current.bg
  const dark = current.skin === 'night' || clamped >= 0.55
  void syncAndroidSystemBars(current.skin, dimmed, navColor, { persist: false, dark })
}

/** 模态遮罩打开时按透明度压暗安卓状态栏，避免状态栏与遮罩形成硬切缝；卸载后自动恢复且不持久化临时暗色。 */
export function pushAndroidBarScrim(alpha: number, dimNav = false): () => void {
  const id = nextScrimId++
  scrimStack.push({ id, alpha, dimNav })
  syncActiveBars(false)
  let released = false
  return () => {
    if (released) return
    released = true
    const idx = scrimStack.findIndex((item) => item.id === id)
    if (idx >= 0) scrimStack.splice(idx, 1)
    syncActiveBars(false)
  }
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
  const bg = hexOr(styles.getPropertyValue('--bg').trim(), SKIN_BASE[skin].bg)
  // 和 looks.css 里的 color-scheme 一致
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', skin === 'night' ? 'dark' : 'only light')
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg)
  activeBarTheme = { skin, bg }
  syncActiveBars(true)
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
    setLook(next)
    persistBrowserPreference('pref:look', next)
  }, [])
  return [look, patch]
}
