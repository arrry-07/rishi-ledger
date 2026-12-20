import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { yuan, yuanRound } from '../../lib/format'

function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(600)
  useEffect(() => {
    if (!ref.current) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.round(entry.contentRect.width))))
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return { ref, width }
}

/** 单调样条：曲线不会冲出真实数据的高低点。 */
export function monotonePath(points: Array<{ x: number; y: number }>): string {
  if (!points.length) return ''
  const slopes = points.slice(0, -1).map((point, index) => (points[index + 1].y - point.y) / Math.max(1, points[index + 1].x - point.x))
  const tangents = points.map((_, index) => {
    const before = slopes[index - 1] ?? slopes[0] ?? 0
    const after = slopes[index] ?? slopes.at(-1) ?? 0
    return before * after <= 0 ? 0 : Math.sign(before) * Math.min(Math.abs(before + after) / 2, 3 * Math.min(Math.abs(before), Math.abs(after)))
  })
  return points.slice(1).reduce((path, next, index) => {
    const current = points[index]
    const dx = (next.x - current.x) / 3
    return `${path} C ${current.x + dx} ${current.y + tangents[index] * dx}, ${next.x - dx} ${next.y - tangents[index + 1] * dx}, ${next.x} ${next.y}`
  }, `M ${points[0].x} ${points[0].y}`)
}

export interface DayPoint { day: number; income: number; expense: number; balance: number; past: boolean; today: boolean }

export function DailyChart({ points, mode, month }: { points: DayPoint[]; mode: 'spend' | 'balance'; month: number }) {
  const { ref, width } = useWidth()
  const [hover, setHover] = useState<number | null>(null)
  const height = 214
  const top = 28
  const base = height - 24
  const step = width / points.length
  const past = points.filter((item) => item.past)
  const average = past.reduce((sum, item) => sum + item.expense, 0) / Math.max(1, past.length)
  const active = hover === null ? undefined : points[hover]
  const move = (event: PointerEvent<SVGSVGElement>) => { const box = event.currentTarget.getBoundingClientRect(); setHover(Math.min(points.length - 1, Math.max(0, Math.floor((event.clientX - box.left) / box.width * points.length)))) }
  const labels = points.filter((item) => item.day === 1 || item.day % 5 === 0)

  const max = Math.max(1000, ...points.map((item) => item.expense))
  const bar = (value: number) => value / max * (base - top)
  const balances = past.map((item) => item.balance)
  const low = Math.min(...balances)
  const span = Math.max(1, Math.max(...balances) - low)
  const line = past.map((item, index) => ({ x: index * step + step / 2, y: top + 8 + (1 - (item.balance - low) / span) * (base - top - 20) }))
  const spot = hover !== null && mode === 'balance' ? line[hover] : undefined

  const readout = !active ? (mode === 'spend' ? '圆点是有收入的日子，虚线是日均' : '所有账户合计，转账不影响')
    : mode === 'spend' ? `${month}月${active.day}日，支出 ${yuan(active.expense)}${active.income ? `，收入 ${yuan(active.income)}` : ''}`
      : active.past ? `${month}月${active.day}日，账户共 ${yuan(active.balance)}` : `${month}月${active.day}日还没到`
  return <div className="chart" ref={ref}>
    <p className="chart-read mu" aria-live="polite">{readout}</p>
    <svg viewBox={`0 0 ${width} ${height}`} height={height} role="img" aria-label={mode === 'spend' ? '每日支出柱状图' : '累计结余曲线'} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)} style={{ touchAction: 'pan-y' }}>
      <rect width={width} height={height} fill="transparent" />
      {mode === 'spend' ? <>
        {points.map((item, index) => <g key={item.day}>
          <rect x={index * step + step * .16} y={base - bar(item.expense)} width={step * .68} height={bar(item.expense)} rx={Math.min(3, step * .2)} style={{ fill: item.today || hover === index ? 'var(--out)' : 'color-mix(in oklab, var(--out) 62%, var(--sf2))' }} />
          {item.income > 0 && <circle cx={index * step + step / 2} cy={12} r={Math.min(5, step * .28)} style={{ fill: 'var(--in)' }} />}
        </g>)}
        {average > 0 && <><line x1={0} x2={width} y1={base - bar(average)} y2={base - bar(average)} style={{ stroke: 'var(--ink)', strokeDasharray: '3 4', opacity: .55 }} /><text x={width - 2} y={base - bar(average) - 6} textAnchor="end" style={{ fill: 'var(--ink)' }}>日均 {yuanRound(average)}</text></>}
      </> : past.length > 0 && <>
        <path d={monotonePath(line)} fill="none" style={{ stroke: 'var(--ac)', strokeWidth: 2.2 }} strokeLinecap="round" />
        {line.length > 0 && <circle cx={(spot ?? line[line.length - 1]).x} cy={(spot ?? line[line.length - 1]).y} r={4.5} style={{ fill: 'var(--sf)', stroke: 'var(--ac)', strokeWidth: 2.2 }} />}
        <text x={2} y={14} style={{ fill: 'var(--ink)' }}>最高 {yuanRound(low + span)}，最低 {yuanRound(low)}</text>
      </>}
      <line x1={0} x2={width} y1={base} y2={base} style={{ stroke: 'var(--ln)' }} />
      {labels.map((item) => <text key={item.day} x={(item.day - 1) * step + step / 2} y={height - 6} textAnchor="middle">{item.day}</text>)}
    </svg>
  </div>
}

export function MonthsChart({ data, current }: { data: Array<{ month: string; income: number; expense: number }>; current: string }) {
  const { ref, width } = useWidth()
  const height = 224
  const base = height - 26
  const step = width / data.length
  const size = Math.min(22, step * .3)
  const max = Math.max(1000, ...data.flatMap((item) => [item.income, item.expense]))
  const tall = (value: number) => value / max * (base - 30)
  return <div className="chart" ref={ref}><svg viewBox={`0 0 ${width} ${height}`} height={height} role="img" aria-label="近六个月收入和支出">
    <text x={0} y={12} style={{ fill: 'var(--in)', fontWeight: 600 }}>收入</text><text x={36} y={12} style={{ fill: 'var(--out)', fontWeight: 600 }}>支出</text>
    {data.map((item, index) => {
      const x = index * step + step / 2
      const opacity = item.month === current ? 1 : .6
      return <g key={item.month}>
        <rect x={x - size - 2} y={base - tall(item.income)} width={size} height={tall(item.income)} rx={3} style={{ fill: 'var(--in)', opacity }}><title>{Number(item.month.slice(5))}月收入 {yuan(item.income)}</title></rect>
        <rect x={x + 2} y={base - tall(item.expense)} width={size} height={tall(item.expense)} rx={3} style={{ fill: 'var(--out)', opacity }}><title>{Number(item.month.slice(5))}月支出 {yuan(item.expense)}</title></rect>
        <text x={x} y={height - 6} textAnchor="middle" style={item.month === current ? { fill: 'var(--ink)', fontWeight: 600 } : undefined}>{Number(item.month.slice(5))}月</text>
      </g>
    })}
    <line x1={0} x2={width} y1={base} y2={base} style={{ stroke: 'var(--ln)' }} />
  </svg></div>
}
