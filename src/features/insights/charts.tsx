import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { yuan } from '../../lib/format'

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

export interface DayPart { id: string; color: string; cents: number }
export interface DayEntry { id: string; name: string; color: string; cents: number; income: boolean }
export interface DayPoint { day: number; income: number; expense: number; balance: number; past: boolean; today: boolean; parts: DayPart[]; entries: DayEntry[] }

/** 只圆上面两个角的柱子顶段。 */
function capped(x: number, y: number, width: number, height: number): string {
  const r = Math.min(3, height, width / 2)
  return `M ${x} ${y + height} V ${y + r} Q ${x} ${y} ${x + r} ${y} H ${x + width - r} Q ${x + width} ${y} ${x + width} ${y + r} V ${y + height} Z`
}

const SHOWN = 5
/** 长柱子进页时从基线依次长出，只这一次。 */
const INTRO = 800

/** 读数跟着指针；鼠标移开就收，手指点过后留着，点别处才收。 */
export function DailyChart({ points, mode, month }: { points: DayPoint[]; mode: 'spend' | 'balance'; month: number }) {
  const { ref, width } = useWidth()
  const [picked, setHover] = useState<number | null>(null)
  // 停着不动时用方向键翻到天数少的月份，原来那一列可能不存在了
  const hover = picked !== null && picked < points.length ? picked : null
  const [intro, setIntro] = useState(true)
  useEffect(() => { const timer = window.setTimeout(() => setIntro(false), INTRO); return () => window.clearTimeout(timer) }, [])
  useEffect(() => {
    if (hover === null) return
    const away = (event: globalThis.PointerEvent) => { if (!ref.current?.querySelector('svg')?.contains(event.target as Node)) setHover(null) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [hover, ref])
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

  const cross = hover === null ? 0 : hover * step + step / 2
  const tipWidth = Math.min(196, Math.max(148, width * .52))
  const tipLeft = Math.max(0, Math.min(width - tipWidth, cross > width / 2 ? cross - tipWidth - 10 : cross + 10))
  const entries = active ? [...active.entries].sort((a, b) => b.cents - a.cents) : []

  return <div className="chart" ref={ref}>
    <p className="chart-read mu">{mode === 'spend' ? '颜色是分类，圆点是有收入的日子，虚线是日均' : '所有账户合计，转账不影响'}</p>
    <div className="chart-plot">
      <svg viewBox={`0 0 ${width} ${height}`} height={height} role="img" aria-label={mode === 'spend' ? '每日支出柱状图' : '累计结余曲线'} onPointerMove={move} onPointerDown={move} onPointerLeave={(event) => { if (event.pointerType === 'mouse') setHover(null) }} style={{ touchAction: 'pan-y' }}>
        <rect width={width} height={height} fill="transparent" />
        {hover !== null && (mode === 'spend' ? <rect x={hover * step} y={top - 8} width={step} height={base - top + 8} style={{ fill: 'var(--sf2)' }} /> : <line className="cross" x1={cross} x2={cross} y1={top - 8} y2={base} />)}
        {mode === 'spend' ? <>
          {points.map((item, index) => {
            const x = index * step + step * .16
            let floor = base
            return <g key={item.day} className={`day ${intro ? 'sprout' : ''}`} style={intro ? { transformOrigin: `0px ${base}px`, animationDelay: `${index * 14}ms` } : undefined}>
              {item.parts.map((part, at) => {
                const tall = bar(part.cents)
                floor -= tall
                // 段与段之间留 1px 底色，挨着的两类分得开
                const shown = at > 0 && tall > 2 ? tall - 1 : tall
                return at === item.parts.length - 1 ? <path key={part.id} d={capped(x, floor, step * .68, shown)} style={{ fill: part.color }} /> : <rect key={part.id} x={x} y={floor} width={step * .68} height={shown} style={{ fill: part.color }} />
              })}
              {item.income > 0 && <circle cx={index * step + step / 2} cy={12} r={Math.min(5, step * .28)} style={{ fill: 'var(--in)' }} />}
              {item.today && <rect x={x} y={base + 2} width={step * .68} height={2.5} rx={1} style={{ fill: 'var(--ac)' }} />}
            </g>
          })}
          {average > 0 && <><line x1={0} x2={width} y1={base - bar(average)} y2={base - bar(average)} style={{ stroke: 'var(--ink)', strokeDasharray: '3 4', opacity: .55 }} /><text x={width - 2} y={base - bar(average) - 6} textAnchor="end" className="over">日均 {yuan(average)}</text></>}
        </> : past.length > 0 && <>
          <path d={monotonePath(line)} fill="none" style={{ stroke: 'var(--chart)', strokeWidth: 2.2 }} strokeLinecap="round" />
          {line.length > 0 && <circle cx={(spot ?? line[line.length - 1]).x} cy={(spot ?? line[line.length - 1]).y} r={4.5} style={{ fill: 'var(--sf)', stroke: 'var(--chart)', strokeWidth: 2.2 }} />}
          <text x={2} y={14} style={{ fill: 'var(--ink)' }}>最高 {yuan(low + span)}，最低 {yuan(low)}</text>
        </>}
        <line x1={0} x2={width} y1={base} y2={base} style={{ stroke: 'var(--ln)' }} />
        {labels.map((item) => <text key={item.day} x={(item.day - 1) * step + step / 2} y={height - 6} textAnchor="middle">{item.day}</text>)}
      </svg>
      <div className="chart-tip" aria-live="polite" style={{ left: tipLeft, width: tipWidth }}>{active && <>
        <p><span>{month}月{active.day}日</span>{mode === 'spend' ? <b className="num">支出 {yuan(active.expense)}</b> : active.past ? <b className="num">账户共 {yuan(active.balance)}</b> : <b>还没到</b>}</p>
        {mode === 'spend' && entries.length > 0 && <ul>{entries.slice(0, SHOWN).map((item) => <li key={item.id}><i style={{ background: item.color }} /><span>{item.name}</span><em className={`num ${item.income ? 'in' : ''}`}>{item.income ? '+' : ''}{yuan(item.cents)}</em></li>)}</ul>}
        {mode === 'spend' && entries.length > SHOWN && <small>还有 {entries.length - SHOWN} 笔</small>}
      </>}</div>
    </div>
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
    <text x={0} y={12} style={{ fill: 'var(--in)', fontWeight: 600 }}>收入</text><text x={36} y={12} style={{ fill: 'var(--chart)', fontWeight: 600 }}>支出</text>
    {data.map((item, index) => {
      const x = index * step + step / 2
      const opacity = item.month === current ? 1 : .6
      return <g key={item.month}>
        <rect x={x - size - 2} y={base - tall(item.income)} width={size} height={tall(item.income)} rx={3} style={{ fill: 'var(--in)', opacity }}><title>{Number(item.month.slice(5))}月收入 {yuan(item.income)}</title></rect>
        <rect x={x + 2} y={base - tall(item.expense)} width={size} height={tall(item.expense)} rx={3} style={{ fill: 'var(--chart)', opacity }}><title>{Number(item.month.slice(5))}月支出 {yuan(item.expense)}</title></rect>
        <text x={x} y={height - 6} textAnchor="middle" style={item.month === current ? { fill: 'var(--ink)', fontWeight: 600 } : undefined}>{Number(item.month.slice(5))}月</text>
      </g>
    })}
    <line x1={0} x2={width} y1={base} y2={base} style={{ stroke: 'var(--ln)' }} />
  </svg></div>
}
