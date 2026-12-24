import type { AnnualReport, ReportSummary } from './aggregator'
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

const ANNUAL_PALETTE = {
  paper: { background: '#faf7f2', accent: '#b83825', ink: '#251f19', muted: '#66584e', line: '#ddd3c6', surface: '#f1e9de', income: '#427565' },
  charcoal: { background: '#181715', accent: '#e56b55', ink: '#f2e7db', muted: '#c2b3a4', line: '#483e35', surface: '#29241f', income: '#86b6a2' }
}

function posterText(value: string, limit: number): string {
  const characters = Array.from(value.replace(/\s+/g, ' ').trim())
  return characters.length > limit ? `${characters.slice(0, limit - 1).join('')}…` : characters.join('')
}

export function renderAnnualReportPoster(report: AnnualReport, options: PosterOptions = { theme: 'paper' }): Promise<Blob> {
  const scale = options.scale ?? 2
  const width = 720
  const height = 1160
  const canvas = document.createElement('canvas')
  canvas.width = width * scale
  canvas.height = height * scale
  const ctx = canvas.getContext('2d')
  if (!ctx) return Promise.reject(new Error('当前浏览器不支持 Canvas'))
  const palette = ANNUAL_PALETTE[options.theme]
  const title = '"LXGW WenKai", "Noto Serif SC", Georgia, serif'
  const number = `"${POSTER_NUMBER}", "Newsreader Variable", Georgia, serif`
  const body = '"Noto Sans SC Variable", "Microsoft YaHei", system-ui, sans-serif'
  const percent = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 1 })

  ctx.scale(scale, scale)
  ctx.fillStyle = palette.background
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = palette.accent
  ctx.fillRect(48, 45, 44, 4)
  ctx.fillStyle = palette.ink
  ctx.font = `400 42px ${title}`
  ctx.fillText(`日拾 · ${report.year} 年度报告`, 48, 102, 624)

  ctx.fillStyle = palette.surface
  fillRoundRect(ctx, 48, 134, 624, 166, 16)
  ctx.fillStyle = palette.muted
  ctx.font = `400 17px ${body}`
  ctx.fillText('年度净结余', 72, 169)
  ctx.fillStyle = palette.ink
  ctx.font = `500 55px ${number}`
  ctx.fillText(formatCents(report.netCents, true), 72, 225, 576)
  const metrics = [
    `收入 ${formatCents(report.incomeCents)}`,
    `支出 ${formatCents(report.expenseCents)}`,
    `储蓄率 ${report.savingsRate == null ? '—' : percent.format(report.savingsRate)}`
  ]
  ctx.font = `400 17px ${body}`
  metrics.forEach((label, index) => ctx.fillText(label, 72 + index * 198, 269, 180))

  ctx.font = `400 25px ${title}`
  ctx.fillText('月度收支', 48, 350)
  ctx.font = `400 16px ${body}`
  ctx.fillStyle = palette.income
  ctx.fillText('收入', 552, 350)
  ctx.fillStyle = palette.accent
  ctx.fillText('支出', 620, 350)
  const maxCents = Math.max(1, ...report.monthlyTrend.map((item) => Math.max(item.incomeCents, item.expenseCents)))
  ctx.fillStyle = palette.line
  ctx.fillRect(48, 506, 624, 1)
  for (const item of report.monthlyTrend) {
    const x = 48 + (item.month - 1) * 52
    const incomeHeight = 126 * item.incomeCents / maxCents
    const expenseHeight = 126 * item.expenseCents / maxCents
    ctx.fillStyle = palette.income
    ctx.fillRect(x + 11, 506 - incomeHeight, 13, incomeHeight)
    ctx.fillStyle = palette.accent
    ctx.fillRect(x + 28, 506 - expenseHeight, 13, expenseHeight)
    ctx.fillStyle = palette.muted
    ctx.textAlign = 'center'
    ctx.fillText(`${item.month}月`, x + 26, 530)
  }
  ctx.textAlign = 'left'
  const peak = report.highestExpenseMonth
  ctx.fillText(peak ? `${peak.month} 月支出最高 · ${formatCents(peak.expenseCents)}` : '全年无支出记录', 48, 562)

  ctx.fillStyle = palette.line
  ctx.fillRect(48, 583, 624, 1)
  ctx.fillStyle = palette.ink
  ctx.font = `400 24px ${title}`
  ctx.fillText('主要支出分类', 48, 621)
  ctx.fillText('最大五笔支出', 378, 621)
  ctx.font = `400 16px ${body}`
  const drawRows = (rows: Array<{ label: string; amount: string }>, x: number) => {
    if (!rows.length) ctx.fillText('还没有支出', x, 654)
    rows.forEach(({ label, amount }, index) => {
      const y = 654 + index * 28
      ctx.textAlign = 'left'
      ctx.fillText(label, x, y, 158)
      ctx.textAlign = 'right'
      ctx.fillText(amount, x + 294, y, 130)
    })
    ctx.textAlign = 'left'
  }
  drawRows(report.topCategories.map((item) => ({ label: posterText(item.name, 9), amount: `${formatCents(item.cents)} · ${percent.format(item.share)}` })), 48)
  drawRows(report.largestExpenses.map((item) => ({ label: posterText(item.note, 9) || item.date, amount: formatCents(item.amountCents) })), 378)

  ctx.fillStyle = palette.line
  ctx.fillRect(48, 816, 624, 1)
  ctx.fillStyle = palette.ink
  ctx.font = `400 17px ${body}`
  ctx.fillText(`值得的花费 ${report.worthyCount} 笔 · 占支出笔数的 ${percent.format(report.worthyShare)}`, 48, 849)
  const coverage = report.noSpendCoverage
  ctx.fillText(coverage ? `无消费 ${report.noSpendDays} 天 · 统计范围 ${coverage.from} 至 ${coverage.to}` : '无消费天数 · 暂无可统计的交易日期', 48, 878)

  ctx.font = `400 24px ${title}`
  ctx.fillText('有意义的事', 48, 934)
  ctx.font = `400 17px ${body}`
  if (!report.highlights.length) ctx.fillText('还没有高光记事', 48, 968)
  report.highlights.slice(0, 3).forEach((item, index) => {
    ctx.fillText(`${item.date} · ${posterText(item.title, 24) || '记事'}`, 48, 968 + index * 28, 624)
  })
  ctx.fillStyle = palette.accent
  ctx.font = `400 22px ${title}`
  ctx.fillText(posterText(report.closing, 28), 48, 1104, 624)

  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('年度报告海报导出失败')), 'image/png'))
}
