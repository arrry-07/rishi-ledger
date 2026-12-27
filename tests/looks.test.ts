import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { CATEGORY_LOOKS, categoryLook } from '../src/lib/categoryLook'
import { ACCENTS, accentIndex, applySavedLook, hexRgb, mixHex } from '../src/lib/look'
import { createDemoLedger } from '../src/db/demoSeed'

const css = readFileSync('src/styles/looks.css', 'utf8')
const theme = (name: string) => Object.fromEntries([...css.slice(css.indexOf(`[data-look='${name}'] {`)).split('\n}')[0].matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map((match) => [match[1], match[2]]))
const THEMES = { paper: theme('paper'), swiss: theme('swiss'), night: theme('night') }

const linear = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((value) => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
const contrast = (a: string, b: string) => {
  const [low, high] = [a, b].map((hex) => { const [r, g, b] = linear(hex); return .2126 * r + .7152 * g + .0722 * b }).sort((x, y) => x - y)
  return (high + .05) / (low + .05)
}
const oklab = (rgb: number[]) => {
  const [r, g, b] = rgb.map((value) => Math.max(0, value))
  const [l, m, s] = [.4122214708 * r + .5363325363 * g + .0514459929 * b, .2119034982 * r + .6806995451 * g + .1073969566 * b, .0883024619 * r + .2817188376 * g + .6299787005 * b].map(Math.cbrt)
  return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s]
}
// 红色弱、绿色弱的模拟矩阵（Machado 2009，程度 1.0）
const BLIND = [[[.152286, 1.052583, -.204868], [.114503, .786281, .099216], [-.003882, -.048116, 1.051998]], [[.367322, .860646, -.227968], [.280085, .672501, .047413], [-.01182, .04294, .968881]]]
const distance = (a: number[], b: number[]) => 100 * Math.hypot(...a.map((value, index) => value - b[index]))
const between = (a: string, b: string) => {
  const [x, y] = [linear(a), linear(b)]
  const seen = (matrix: number[][], rgb: number[]) => oklab(matrix.map((row) => row.reduce((sum, part, index) => sum + part * rgb[index], 0)))
  return { normal: distance(oklab(x), oklab(y)), weak: Math.min(...BLIND.map((matrix) => distance(seen(matrix, x), seen(matrix, y)))) }
}

describe('color-scheme', () => {
  it('浅色主题写 only light，挡住浏览器强制深色；夜读写 dark', () => {
    const scheme = (name: string) => css.slice(css.indexOf(`[data-look='${name}'] {`)).split('\n}')[0].match(/color-scheme: ([^;]+);/)?.[1]
    expect(['paper', 'swiss', 'night'].map(scheme)).toEqual(['only light', 'only light', 'dark'])
    expect(readFileSync('index.html', 'utf8')).toContain('<meta name="color-scheme" content="only light" />')
  })
  it.each([['paper', 'only light'], ['swiss', 'only light'], ['night', 'dark'], ['auto', 'dark']])('系统深色下应用 %s，meta 写 %s', (skin, expected) => {
    const set = vi.fn()
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ skin }) })
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }))
    vi.stubGlobal('document', { documentElement: { dataset: {}, style: { setProperty() {}, removeProperty() {} } }, querySelector: (selector: string) => ({ setAttribute: (_name: string, value: string) => set(selector, value) }) })
    applySavedLook()
    expect(set).toHaveBeenCalledWith('meta[name="color-scheme"]', expected)
    vi.unstubAllGlobals()
  })
})

describe('强调色', () => {
  it('六个位置和顺序不变，靛已停用', () => {
    expect(ACCENTS.map((item) => item.name)).toEqual(['默认', '靛', '黛', '柿', '莓', '墨'])
    expect(ACCENTS.filter((item) => item.retired).map((item) => item.name)).toEqual(['靛'])
  })
  it('旧下标 1 按默认处理，2 到 5 原样保留，存坏的回到默认', () => {
    expect([0, 1, 2, 3, 4, 5].map(accentIndex)).toEqual([0, 0, 2, 3, 4, 5])
    expect([6, -1, 1.5, NaN, null, undefined, '2'].map(accentIndex)).toEqual([0, 0, 0, 0, 0, 0, 0])
  })
  it('2 到 5 的颜色没有变', () => {
    expect(ACCENTS.slice(2).map((item) => [item.light, item.dark])).toEqual([['#2f5d55', '#8fc2b5'], ['#946200', '#dcb165'], ['#8e3456', '#e29ab4'], ['#1e1e1e', '#e8e2d4']])
  })
  it('选自定义强调色时写入兜底 --pick-rgb/--pick-deep/--pick-wash，切回默认时全部移除', () => {
    const props = new Map<string, string>()
    const removed: string[] = []
    const dataset: Record<string, string> = {}
    const root = {
      dataset,
      style: {
        setProperty: (key: string, value: string) => { props.set(key, value) },
        removeProperty: (key: string) => { props.delete(key); removed.push(key) }
      }
    }
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: (name: string) => ({ '--bg': '#f4f0e8', '--sf': '#fdfbf7', '--ink': '#1b1813' }[name] ?? '') }))
    vi.stubGlobal('document', { documentElement: root, querySelector: () => ({ setAttribute() {} }) })
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ skin: 'paper', accent: 3 }) })
    applySavedLook()
    expect(dataset.accent).toBe('3')
    expect(props.get('--pick')).toBe('#946200')
    expect(props.get('--pick-rgb')).toBe(hexRgb('#946200'))
    expect(props.get('--pick-deep')).toBe(mixHex('#946200', '#1b1813', .82))
    expect(props.get('--pick-wash')).toBe(mixHex('#946200', '#fdfbf7', .14))
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ skin: 'paper', accent: 0 }) })
    applySavedLook()
    expect(dataset.accent).toBeUndefined()
    expect(removed).toEqual(expect.arrayContaining(['--pick', '--pick-rgb', '--pick-deep', '--pick-wash']))
    vi.unstubAllGlobals()
  })
})

describe('Chromium ≤110 color-mix 兼容兜底', () => {
  it('三套主题均补齐 RGB 通道与 Toast 兜底变量', () => {
    const required = ['--mu-rgb:', '--ctl-rgb:', '--sf2-rgb:', '--ac0-rgb:', '--bad-rgb:', '--chart-rgb:', '--chart2-rgb:', '--toast-btn:', '--toast-line:']
    for (const name of ['paper', 'swiss', 'night']) {
      const block = css.slice(css.indexOf(`[data-look='${name}'] {`)).split('\n}')[0]
      for (const token of required) expect(block, `${name} 缺少 ${token}`).toContain(token)
    }
  })
  it('src 下所有 color-mix() 均被 @supports 包裹，避免旧版 WebView 退化透明', () => {
    const bare: string[] = []
    for (const file of readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((name) => /\.(css|tsx?)$/.test(name))) {
      const text = readFileSync(`src/${file}`, 'utf8')
      let inSupports = 0
      let depth = 0
      for (const [index, line] of text.split(/\r?\n/).entries()) {
        if (/@supports\b.*color-mix/.test(line)) inSupports = depth + 1
        if (line.includes('color-mix(') && !/@supports\b/.test(line) && inSupports === 0) bare.push(`${file}:${index + 1}`)
        for (const ch of line) {
          if (ch === '{') depth += 1
          else if (ch === '}') {
            if (depth === inSupports) inSupports = 0
            depth -= 1
          }
        }
      }
    }
    expect(bare).toEqual([])
  })
})

describe('分类图标表', () => {
  it('默认分类一个不漏，包括收入三类、转账、娱乐和其他', () => {
    const ids = [...createDemoLedger().categories.map((item) => item.id), 'cat-fun', 'cat-other']
    expect(Object.keys(CATEGORY_LOOKS).sort()).toEqual(ids.sort())
  })
  it('支出分类的图标和颜色两两不同，三类收入用同一个样子', () => {
    const spend = ['cat-food', 'cat-social', 'cat-digital', 'cat-learning', 'cat-transport', 'cat-housing', 'cat-fun', 'cat-other'].map((id) => categoryLook(id))
    expect(new Set(spend.map((item) => item.icon)).size).toBe(8)
    expect(new Set(spend.map((item) => item.color)).size).toBe(8)
    expect(new Set(['cat-living', 'cat-income', 'cat-other-income'].map((id) => JSON.stringify(categoryLook(id)))).size).toBe(1)
  })
  it('没见过的 id 按收支给默认样子，转账总是转账的样子', () => {
    expect(categoryLook('cat-imported', 'income')).toEqual(categoryLook('cat-income'))
    expect(categoryLook('cat-imported', 'expense')).toEqual(categoryLook('cat-other'))
    expect(categoryLook('constructor')).toEqual(categoryLook('cat-other'))
    expect(categoryLook('cat-food', 'transfer')).toEqual(categoryLook('cat-transfer'))
  })
})

it('样式和组件里没有用到已经删掉的图标色', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((name) => /\.(css|tsx?)$/.test(name))
  const used = new Set(files.flatMap((name) => [...readFileSync(`src/${name}`, 'utf8').matchAll(/var\(--(i-\w+)/g)].map((match) => match[1])))
  expect([...used].filter((name) => !(name in THEMES.paper))).toEqual([])
})

it('样式里的字号统一走 --t-* 变量，不另写零散 rem', () => {
  const offenders: string[] = []
  for (const name of ['base.css', 'entry.css', 'today.css', 'pages.css', 'settings.css']) {
    for (const line of readFileSync(`src/styles/${name}`, 'utf8').split(/\r?\n/)) {
      if (line.includes('--t-') || line.includes('.bigday') || line.includes('clamp(')) continue
      if (/(?:font-size\s*:|font\s*:)[^;]*\d*\.?\d+rem/.test(line)) offenders.push(`${name}: ${line.trim()}`)
    }
  }
  expect(offenders).toEqual([])
})

describe('设计反模板防回归门禁', () => {
  const STYLE_FILES = ['base.css', 'entry.css', 'today.css', 'pages.css', 'settings.css']

  it('禁止 transition: all 与 >1px 侧边彩色粗竖条', () => {
    const violations: string[] = []
    for (const name of STYLE_FILES) {
      readFileSync(`src/styles/${name}`, 'utf8').split(/\r?\n/).forEach((line, idx) => {
        if (/transition\s*:\s*all\b/i.test(line)) violations.push(`${name}:${idx + 1} transition:all`)
        if (/border-(?:left|right)\s*:\s*[2-9]px\b/i.test(line)) violations.push(`${name}:${idx + 1} thick side border`)
      })
    }
    expect(violations).toEqual([])
  })

  it('组件样式文件不写死主题字面 #hex 色值（色值单一真源在 looks.css）', () => {
    const allowedLine = /@supports\b.*color-mix|\.lb\b|\.qr\s+img\b|\.cam\s+video\b/
    const offenders: string[] = []
    for (const name of STYLE_FILES) {
      readFileSync(`src/styles/${name}`, 'utf8').split(/\r?\n/).forEach((line, idx) => {
        if (allowedLine.test(line)) return
        if (/#[0-9a-fA-F]{3,6}\b/.test(line)) offenders.push(`${name}:${idx + 1}: ${line.trim()}`)
      })
    }
    expect(offenders).toEqual([])
  })
})

describe.each(Object.entries(THEMES))('%s 的颜色', (_name, color) => {
  const categories = ['food', 'social', 'digital', 'learn', 'move', 'home', 'fun', 'other'].map((id) => color[`c-${id}`])
  it('相邻两个分类色看得出区别，色弱也行，对底色不低于 3:1', () => {
    categories.forEach((item, index) => {
      expect(contrast(item, color.sf), item).toBeGreaterThanOrEqual(3)
      if (!index) return
      const gap = between(categories[index - 1], item)
      expect(gap.normal, `${categories[index - 1]} 和 ${item}`).toBeGreaterThanOrEqual(15)
      expect(gap.weak, `色弱：${categories[index - 1]} 和 ${item}`).toBeGreaterThanOrEqual(8)
    })
  })
  it('任意两个分类色以及分类色与收入/错误色都分得开', () => {
    for (let i = 0; i < categories.length; i += 1) {
      for (let j = i + 1; j < categories.length; j += 1) {
        expect(between(categories[i], categories[j]).normal, `${categories[i]} 和 ${categories[j]}`).toBeGreaterThanOrEqual(7)
      }
      expect(between(categories[i], color.in).normal, `${categories[i]} 和 收入 ${color.in}`).toBeGreaterThanOrEqual(10)
      expect(between(categories[i], color.bad).normal, `${categories[i]} 和 错误 ${color.bad}`).toBeGreaterThanOrEqual(10)
    }
  })
  it('文字不低于 4.5:1，图标不低于 3:1', () => {
    for (const [text, under] of [['ink', 'bg'], ['ink', 'sf'], ['ink', 'sf2'], ['mu', 'bg'], ['mu', 'sf'], ['bad', 'sf'], ['in', 'sf'], ['deep', 'wash'], ['deep', 'bg'], ['acx', 'ac0']]) expect(contrast(color[text], color[under]), `${text} 在 ${under} 上`).toBeGreaterThanOrEqual(4.5)
    // rose、violet、green、grey 已删；留下的按正文的标准要求，比原来的 3:1 严
    expect(Object.keys(color).filter((name) => name.startsWith('i-')).sort()).toEqual(['i-gold', 'i-plum', 'i-teal'])
    for (const name of ['gold', 'teal', 'plum']) expect(contrast(color[`i-${name}`], color.sf), name).toBeGreaterThanOrEqual(4.5)
    for (const line of ['ctl', 'chart']) expect(contrast(color[line], color.sf), line).toBeGreaterThanOrEqual(3)
  })
})
