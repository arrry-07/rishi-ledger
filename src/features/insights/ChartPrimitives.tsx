import { useMemo, useState } from 'react'
import { formatCents } from '../../domain/money'

export interface SeriesPoint { label: string; value: number; secondary?: number }

function monotoneTangents(points: Array<{ x: number; y: number }>): number[] {
  const n = points.length
  if (n < 2) return points.map(() => 0)
  const slopes = points.slice(0, -1).map((point, index) => {
    const next = points[index + 1]
    return (next.y - point.y) / Math.max(1, next.x - point.x)
  })
  const tangents = [slopes[0]]
  for (let i = 1; i < n - 1; i += 1) {
    if (slopes[i - 1] * slopes[i] <= 0) tangents.push(0)
    else tangents.push((slopes[i - 1] + slopes[i]) / 2)
  }
  tangents.push(slopes.at(-1) ?? 0)
  for (let i = 0; i < slopes.length; i += 1) {
    if (slopes[i] === 0) { tangents[i] = 0; tangents[i + 1] = 0; continue }
    const a = tangents[i] / slopes[i]
    const b = tangents[i + 1] / slopes[i]
    const magnitude = Math.hypot(a, b)
    if (magnitude > 3) {
      const scale = 3 / magnitude
      tangents[i] = scale * a * slopes[i]
      tangents[i + 1] = scale * b * slopes[i]
    }
  }
  return tangents
}

export function monotonePath(points: Array<{ x: number; y: number }>): string {
  if (!points.length) return ''
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`
  const tangents = monotoneTangents(points)
  let path = `M ${points[0].x} ${points[0].y}`
  for (let i = 0; i < points.length - 1; i += 1) {
    const current = points[i]
    const next = points[i + 1]
    const dx = (next.x - current.x) / 3
    path += ` C ${current.x + dx} ${current.y + tangents[i] * dx}, ${next.x - dx} ${next.y - tangents[i + 1] * dx}, ${next.x} ${next.y}`
  }
  return path
}

interface TrendChartProps { points: SeriesPoint[]; mode: 'flow' | 'balance'; onModeChange: (mode: 'flow' | 'balance') => void }

export function TrendChart({ points, mode, onModeChange }: TrendChartProps) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null)
  const width = 700
  const height = 250
  const pad = { top: 20, right: 20, bottom: 32, left: 48 }
  const values = points.map((point) => mode === 'flow' ? point.value : (point.secondary ?? point.value))
  const max = Math.max(...values, 1)
  const min = Math.min(...values, 0)
  const span = Math.max(1, max - min)
  const coords = points.map((point, index) => ({ x: pad.left + (index / Math.max(1, points.length - 1)) * (width - pad.left - pad.right), y: pad.top + (1 - (values[index] - min) / span) * (height - pad.top - pad.bottom) }))
  const line = monotonePath(coords)
  const area = `${line} L ${coords.at(-1)?.x ?? 0} ${height - pad.bottom} L ${coords[0]?.x ?? 0} ${height - pad.bottom} Z`
  const guideValues = [0, .5, 1].map((ratio) => Math.round(min + span * ratio))
  const hovered = hoverIndex === null ? undefined : { point: points[hoverIndex], coord: coords[hoverIndex], value: values[hoverIndex] }
  const handlePointer = (event: React.PointerEvent<SVGRectElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
    setHoverIndex(Math.round(ratio * Math.max(0, points.length - 1)))
  }
  return <div className="chart-card">
    <div className="chart-card-head">
      <div><h3>现金流的纹理</h3><div className="chart-subtitle">非负曲线以单调样条绘制，保留真实的起伏</div></div>
      <div className="segmented-control" aria-label="趋势图模式">
        <button className={mode === 'flow' ? 'active' : ''} onClick={() => onModeChange('flow')}>日收支</button>
        <button className={mode === 'balance' ? 'active' : ''} onClick={() => onModeChange('balance')}>累计结余</button>
      </div>
    </div>
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="现金流趋势图">
        {guideValues.map((value, index) => { const y = pad.top + (1 - index / 2) * (height - pad.top - pad.bottom); return <g key={index}><line className="chart-grid-line" x1={pad.left} x2={width - pad.right} y1={y} y2={y} /><text className="chart-axis-label" x={4} y={y + 3}>{formatCents(value)}</text></g> })}
        <path d={area} fill="var(--coral-soft)" stroke="none" />
        <path d={line} fill="none" stroke="var(--coral)" strokeWidth="2.2" strokeLinecap="round" />
        {hovered && <><line x1={hovered.coord.x} x2={hovered.coord.x} y1={pad.top} y2={height - pad.bottom} stroke="var(--coral)" strokeDasharray="2 4" /><circle cx={hovered.coord.x} cy={hovered.coord.y} r="4.5" fill="var(--surface)" stroke="var(--coral)" strokeWidth="2" /></>}
        {points.map((point, index) => <text key={point.label} className="chart-axis-label" textAnchor="middle" x={coords[index].x} y={height - 9}>{point.label}</text>)}
        <rect x={pad.left} y={pad.top} width={width - pad.left - pad.right} height={height - pad.top - pad.bottom} fill="transparent" onPointerMove={handlePointer} onPointerLeave={() => setHoverIndex(null)} />
      </svg>
      {hovered && <div className="chart-tooltip" style={{ left: `${(hovered.coord.x / width) * 100}%`, top: `${(hovered.coord.y / height) * 100}%` }}><strong>{hovered.point.label}</strong><span>{mode === 'flow' ? '日收支' : '累计结余'} · {formatCents(hovered.value, true)}</span></div>}
    </div>
  </div>
}

interface DonutChartProps { items: Array<{ name: string; cents: number; color: string }>; }

export function DonutChart({ items }: DonutChartProps) {
  const [active, setActive] = useState(0)
  const total = items.reduce((sum, item) => sum + item.cents, 0)
  const radius = 56
  const circumference = 2 * Math.PI * radius
  let consumed = 0
  const selected = items[active] ?? { name: '还没有支出', cents: 0, color: 'var(--hairline)' }
  return <div className="chart-card">
    <div className="chart-card-head"><div><h3>支出落在哪里</h3><div className="chart-subtitle">悬停图例，环心会跟着你的注意力移动</div></div></div>
    <div className="donut-layout">
      <div className="donut">
        <svg viewBox="0 0 140 140" role="img" aria-label="支出分类环形图">
          <circle cx="70" cy="70" r={radius} fill="none" stroke="var(--surface-warm)" strokeWidth="18" />
          {items.map((item, index) => {
            const length = total ? circumference * item.cents / total : 0
            const offset = -consumed
            consumed += length
            return <circle key={item.name} cx="70" cy="70" r={radius} fill="none" stroke={item.color} strokeWidth={index === active ? 22 : 18} strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={offset} opacity={index === active ? 1 : .35} strokeLinecap="round" onMouseEnter={() => setActive(index)} />
          })}
        </svg>
        <div className="donut-center"><strong>{formatCents(selected.cents)}</strong><span>{selected.name} · {total ? Math.round(selected.cents / total * 100) : 0}%</span></div>
      </div>
      <div className="legend-list">
        {items.length ? items.map((item, index) => <div className="legend-row" key={item.name} onMouseEnter={() => setActive(index)}><span className="legend-dot" style={{ background: item.color }} /><span>{item.name}</span><strong>{formatCents(item.cents)}</strong></div>) : <span className="anchor-muted">这段时间还没有支出</span>}
      </div>
    </div>
  </div>
}

export interface CompareItem { name: string; current: number; previous: number }
export function CompareChart({ items }: { items: CompareItem[] }) {
  const max = Math.max(1, ...items.flatMap((item) => [item.current, item.previous]))
  return <div className="chart-card"><div className="chart-card-head"><div><h3>这个月与上月</h3><div className="chart-subtitle">同一口径，只比较真实收支</div></div></div><div className="compare-list">{items.map((item) => { const delta = item.current - item.previous; return <div className="compare-row" key={item.name}><div className="compare-label"><span>{item.name}</span><span className="compare-delta">{delta === 0 ? '持平' : `${delta > 0 ? '↑' : '↓'} ${formatCents(Math.abs(delta))}`}</span></div><div className="compare-bars"><div className="compare-track"><span className="current" style={{ width: `${Math.max(2, item.current / max * 100)}%` }} /></div><div className="compare-track"><span className="previous" style={{ width: `${Math.max(2, item.previous / max * 100)}%` }} /></div></div></div> })}</div></div>
}
