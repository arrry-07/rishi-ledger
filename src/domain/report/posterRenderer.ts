import type { ReportSummary } from './aggregator'
import { formatCents } from '../money'

/** 海报的数字字体名。和界面用的分开，导出后界面上的数字才不会跟着变。 */
export const POSTER_NUMBER = 'Newsreader Poster'

export interface PosterOptions {
  theme: 'paper' | 'charcoal'
  scale?: number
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
  context.scale(scale, scale)
  context.fillStyle = options.theme === 'charcoal' ? '#14130F' : '#F3EFE6'
  context.fillRect(0, 0, width, height)
  const ink = options.theme === 'charcoal' ? '#F6F0E3' : '#16130E'
  const muted = options.theme === 'charcoal' ? '#C4BAA6' : '#4D473C'
  const accent = options.theme === 'charcoal' ? '#F09B7D' : '#A03821'
  const title = '"LXGW WenKai", "Noto Serif SC", Georgia, serif'
  const number = `"${POSTER_NUMBER}", "Newsreader Variable", Georgia, serif`
  const body = '"Noto Sans SC Variable", "Microsoft YaHei", system-ui, sans-serif'
  context.fillStyle = accent
  context.fillRect(48, 48, 54, 4)
  context.fillStyle = ink
  context.font = `700 42px ${title}`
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
  context.strokeStyle = options.theme === 'charcoal' ? '#3B362C' : '#D6CCB8'
  context.beginPath()
  context.moveTo(48, 306)
  context.lineTo(672, 306)
  context.stroke()
  context.fillStyle = ink
  context.font = `700 22px ${title}`
  context.fillText('支出落在这些地方', 48, 354)
  let y = 394
  for (const item of summary.topCategories.slice(0, 5)) {
    context.fillStyle = accent
    context.fillRect(48, y - 15, Math.max(12, 480 * item.share), 8)
    context.fillStyle = ink
    context.font = `400 17px ${body}`
    context.fillText(item.name, 48, y + 18)
    context.textAlign = 'right'
    context.font = `500 19px ${number}`
    context.fillText(formatCents(item.cents), 672, y + 18)
    context.textAlign = 'left'
    y += 64
  }
  y += 26
  context.fillStyle = ink
  context.font = `700 22px ${title}`
  context.fillText('值得记住', 48, y)
  y += 38
  context.font = `400 17px ${body}`
  for (const item of summary.highlights.slice(0, 3)) {
    const title = item.title.length > 31 ? `${item.title.slice(0, 31)}…` : item.title
    context.fillText(`· ${title}`, 48, y)
    y += 30
  }
  context.fillStyle = muted
  context.font = `700 20px ${title}`
  const words = summary.closing.match(/.{1,28}/g) ?? [summary.closing]
  y = Math.max(y + 24, 800)
  for (const word of words.slice(0, 3)) { context.fillText(word, 48, y); y += 28 }
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('周报海报导出失败')), 'image/png'))
}
