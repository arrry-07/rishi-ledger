import type { ReportSummary } from './aggregator'
import { categoryLook } from '../../lib/categoryLook'
import { formatCents } from '../money'

/** 海报的数字字体名。和界面用的分开，导出后界面上的数字才不会跟着变。 */
export const POSTER_NUMBER = 'Newsreader Poster'

export interface PosterOptions {
  theme: 'paper' | 'charcoal'
  scale?: number
}

const FALLBACK: Record<'paper' | 'night', Record<string, string>> = {
  paper: {
    '--bg': '#faf7f2',
    '--ink': '#221f1c',
    '--mu': '#5c564e',
    '--ln': '#e6dfd5',
    '--sf2': '#f2ece3',
    '--ac0': '#b83825',
    '--chart': '#346094',
    '--c-food': '#af7242',
    '--c-social': '#8e4864',
    '--c-digital': '#6b73b4',
    '--c-learn': '#4e4200',
    '--c-move': '#1789a3',
    '--c-home': '#7f5e09',
    '--c-fun': '#48408b',
    '--c-other': '#877c66'
  },
  night: {
    '--bg': '#181715',
    '--ink': '#f2eee7',
    '--mu': '#b5aea3',
    '--ln': '#312e29',
    '--sf2': '#2b2925',
    '--ac0': '#e56b55',
    '--chart': '#7ca8d4',
    '--c-food': '#ab6f3e',
    '--c-social': '#a8467a',
    '--c-digital': '#7178ba',
    '--c-learn': '#5faa7e',
    '--c-move': '#04829c',
    '--c-home': '#b09d50',
    '--c-fun': '#bd86bd',
    '--c-other': '#897e6a'
  }
}

function fillRoundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, radius)
  } else {
    ctx.moveTo(x + radius, y)
    ctx.arcTo(x + w, y, x + w, y + h, radius)
    ctx.arcTo(x + w, y + h, x, y + h, radius)
    ctx.arcTo(x, y + h, x, y, radius)
    ctx.arcTo(x, y, x + w, y, radius)
    ctx.closePath()
  }
  ctx.fill()
}

export function renderReportPoster(summary: ReportSummary, options: PosterOptions = { theme: 'paper' }): Promise<Blob> {
  const scale = options.scale ?? 2
  const width = 720
  const height = 1040
  const canvas = document.createElement('canvas')
  canvas.width = width * scale
  canvas.height = height * scale
  const context = canvas.getContext('2d')
  if (!context) return Promise.reject(new Error('当前浏览器不支持 Canvas'))
  const look: 'paper' | 'night' = options.theme === 'charcoal' ? 'night' : 'paper'
  const fallback = FALLBACK[look]
  const topFive = summary.topCategories.slice(0, 5)
  const probe = document.createElement('div')
  probe.dataset.look = look
  probe.style.cssText = 'position: fixed; left: -9999px; width: 0; height: 0; pointer-events: none; visibility: hidden;'
  let bg: string
  let ink: string
  let muted: string
  let line: string
  let track: string
  let accent: string
  let barColors: string[]
  document.body.appendChild(probe)
  try {
    const computed = getComputedStyle(probe)
    const read = (name: string) => computed.getPropertyValue(name).trim() || fallback[name] || fallback['--c-other']
    bg = read('--bg')
    ink = read('--ink')
    muted = read('--mu')
    line = read('--ln')
    track = read('--sf2')
    accent = read('--ac0')
    barColors = topFive.map((item) => {
      const match = categoryLook(item.id).color.match(/var\((--[^)]+)\)/)
      return read(match?.[1] ?? '--c-other')
    })
  } finally {
    probe.remove()
  }
  context.scale(scale, scale)
  context.fillStyle = bg
  context.fillRect(0, 0, width, height)
  const title = '"LXGW WenKai", "Noto Serif SC", Georgia, serif'
  const number = `"${POSTER_NUMBER}", "Newsreader Variable", Georgia, serif`
  const body = '"Noto Sans SC Variable", "Microsoft YaHei", system-ui, sans-serif'
  context.fillStyle = accent
  context.fillRect(48, 48, 54, 4)
  context.fillStyle = ink
  context.font = `400 42px ${title}`
  context.fillText(`日拾 · ${summary.periodLabel}`, 48, 112)
  context.font = `400 19px ${body}`
  context.fillStyle = muted
  context.fillText(`${summary.from} — ${summary.to}`, 48, 146)
  context.fillStyle = ink
  context.font = `500 68px ${number}`
  context.fillText(formatCents(summary.netCents, true), 48, 236)
  context.font = `400 16px ${body}`
  context.fillStyle = muted
  context.fillText('这一段的净结余', 50, 270)
  context.strokeStyle = line
  context.beginPath()
  context.moveTo(48, 306)
  context.lineTo(672, 306)
  context.stroke()
  context.fillStyle = ink
  context.font = `400 22px ${title}`
  context.fillText('支出落在这些地方', 48, 354)
  let y = 394
  topFive.forEach((item, index) => {
    context.fillStyle = track
    fillRoundRect(context, 48, y - 15, 480, 8, 4)
    context.fillStyle = barColors[index]
    fillRoundRect(context, 48, y - 15, Math.max(12, 480 * item.share), 8, 4)
    context.fillStyle = ink
    context.font = `400 17px ${body}`
    context.fillText(item.name, 48, y + 18)
    context.textAlign = 'right'
    context.font = `500 19px ${number}`
    context.fillText(formatCents(item.cents), 672, y + 18)
    context.textAlign = 'left'
    y += 64
  })
  y += 26
  context.fillStyle = ink
  context.font = `400 22px ${title}`
  context.fillText('值得记住', 48, y)
  y += 38
  context.font = `400 17px ${body}`
  for (const item of summary.highlights.slice(0, 3)) {
    const title = item.title.length > 31 ? `${item.title.slice(0, 31)}…` : item.title
    context.fillText(`· ${title}`, 48, y)
    y += 30
  }
  context.fillStyle = muted
  context.font = `400 20px ${title}`
  const words = summary.closing.match(/.{1,28}/g) ?? [summary.closing]
  y = Math.max(y + 24, 800)
  for (const word of words.slice(0, 3)) { context.fillText(word, 48, y); y += 28 }
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('周报海报导出失败')), 'image/png'))
}
