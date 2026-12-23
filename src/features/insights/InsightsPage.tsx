import posterNumber from '@fontsource-variable/newsreader/files/newsreader-latin-opsz-normal.woff2?url'
import { useEffect, useState } from 'react'
import { useApp } from '../../app-context'
import { Duo } from '../../components/icons'
import { Button, Card, Meter } from '../../components/kit'
import { TxRow } from '../../components/records'
import { PageHead, Rolling, Seg, Stepper } from '../../components/ui'
import { repository } from '../../db/repository'
import { calculateAccountBalances, netWorthCents } from '../../domain/money'
import { polishReportClosing, type AIConfig } from '../../domain/nlp/aiAdapter'
import { aggregateReport, markdownReport } from '../../domain/report/aggregator'
import { POSTER_NUMBER, renderReportPoster } from '../../domain/report/posterRenderer'
import { openGoals, savingsPlan } from '../../domain/savings/plan'
import type { Transaction } from '../../domain/types'
import { accountLook, type Badge } from '../../lib/categoryLook'
import { cssVars } from '../../lib/css'
import { addDays, dayLabel, daysInMonth, monthLabel, shiftMonth, todayISO, weekday } from '../../lib/date'
import { downloadBlob, percent, wholeYuan, yuan } from '../../lib/format'
import { flow, net } from '../../lib/ledger'
import { resolveSkin } from '../../lib/look'
import { DailyChart, MonthsChart, type DayPoint } from './charts'

function comparison(now: number, before: number) {
  const diff = Math.round(now) - Math.round(before)
  if (!diff) return '持平'
  const percentChange = before ? Math.round(Math.abs(diff / before) * 100) : Infinity
  const amount = percentChange >= 100 || !percentChange ? yuan(Math.abs(diff)) : `${percentChange}%`
  return `${diff > 0 ? '多' : '少'} ${amount}`
}

function Delta({ now, before, good, label }: { now: number; before: number; good: 'up' | 'down'; label: string }) {
  const tone = now !== before && (now > before) === (good === 'up') ? 'in' : ''
  return <span className="delta"><span className={tone}>{comparison(now, before)}，</span><span>{label} {yuan(before)}</span></span>
}

interface Slice extends Badge { id: string; name: string; now: number; before: number; note?: string }

function slices(current: Transaction[], previous: Transaction[], key: (item: Transaction) => string, describe: (id: string) => Omit<Slice, 'id' | 'now' | 'before'>, always: string[] = []): Slice[] {
  const total = new Map<string, { now: number; before: number }>(always.map((id) => [id, { now: 0, before: 0 }]))
  const add = (items: Transaction[], field: 'now' | 'before') => { for (const item of items) { if (item.type !== 'expense') continue; const entry = total.get(key(item)) ?? { now: 0, before: 0 }; entry[field] += item.amountCents; total.set(key(item), entry) } }
  add(current, 'now'); add(previous, 'before')
  return [...total].map(([id, value]) => ({ id, ...value, ...describe(id) })).sort((a, b) => b.now - a.now || b.before - a.before)
}

/** 一张卡看两种拆法：钱花在哪类事情上，从哪个渠道出去。竖线表示上月对照值。 */
function Where({ current, previous, label, futureExpense }: { futureExpense: number; label: string; current: Transaction[]; previous: Transaction[] }) {
  const { snapshot, ix } = useApp()
  const [by, setBy] = useState<'category' | 'channel'>('category')
  const balances = new Map(calculateAccountBalances(snapshot.accounts, snapshot.transactions).map((item) => [item.accountId, item.balanceCents]))
  const rows = by === 'category'
    ? slices(current, previous, (item) => item.categoryId, (id) => ({ name: ix.category(id)?.name ?? '其他', ...ix.badge(id) }))
    : slices(current, previous, (item) => item.accountId, (id) => ({ name: ix.account(id)?.name ?? '其他', icon: accountLook(ix.account(id)?.kind ?? 'other').icon, color: 'var(--mu)', note: balances.has(id) ? `余额 ${yuan(balances.get(id) ?? 0)}` : undefined }), ix.accounts.map((item) => item.id))
  const total = flow(current, 'expense')
  const difference = total - flow(previous, 'expense')
  const max = Math.max(1, ...rows.flatMap((item) => [item.now, item.before]))
  return <Card title="钱花在哪里" extra={<Seg label="统计方式" value={by} options={[['category', '分类'], ['channel', '渠道']]} onChange={setBy} />}>
    {rows.length ? <div className="rank">{rows.map((item) => <div className="hb cat" key={`${by}-${item.id}`}>
      <Duo name={item.icon} color={item.color} />
      <span>{item.name}</span>
      <span className="v num">{yuan(item.now)}<small>{percent(item.now, total)}%</small></span>
      <Meter thin value={item.now / max * 100} color={by === 'category' ? item.color : undefined} mark={item.before / max * 100} title={`${label} ${yuan(item.before)}`} />
      <span className="x">{item.note ?? (item.before ? `${label} ${yuan(item.before)}` : `${label}没有`)}</span>
    </div>)}</div> : <p className="mu">这个月还没有支出</p>}
    <p className="foot-note">{by === 'category' ? `${label === '上月同期' ? '截至今天的支出' : '总支出'}比${label}${difference >= 0 ? '多' : '少'} ${yuan(Math.abs(difference))}，竖线是${label}的位置。` : `账户里一共 ${yuan(netWorthCents(snapshot.accounts, snapshot.transactions))}，转账不算支出。`}{futureExpense > 0 && ` 另有日期在今天之后的支出 ${yuan(futureExpense)}，计入整月总额，未计入本图和日均。`}</p>
  </Card>
}

function Report({ month }: { month: string }) {
  const { snapshot, look, toast } = useApp()
  const today = todayISO()
  const current = month === today.slice(0, 7)
  const [period, setPeriod] = useState<'week' | 'month'>('month')
  const [theme, setTheme] = useState<'paper' | 'charcoal'>(resolveSkin(look.skin) === 'night' ? 'charcoal' : 'paper')
  const to = current && period === 'week' ? today : `${month}-${String(daysInMonth(month)).padStart(2, '0')}`
  const from = period === 'week' ? addDays(to, -6) : `${month}-01`
  const report = aggregateReport(snapshot.transactions, snapshot.journalEntries, snapshot.categories, from, to, period === 'week' ? '周报' : '月报')
  const [closing, setClosing] = useState(report.closing)
  const [busy, setBusy] = useState(false)
  useEffect(() => setClosing(report.closing), [report.closing, from, to])
  const full = { ...report, closing }
  const polish = async () => {
    setBusy(true)
    const result = await polishReportClosing({ periodLabel: `${dayLabel(from)}到${dayLabel(to)}`, incomeCents: report.incomeCents, expenseCents: report.expenseCents, netCents: report.netCents, highlights: report.highlights.slice(0, 5).map((item) => item.title) }, await repository.getMeta<AIConfig>('aiConfig'))
    setClosing(result.text); setBusy(false)
    toast(result.usedFallback ? '没有可用的大模型，换了一句本地结语' : '结语改好了')
  }
  const copy = async () => { try { await navigator.clipboard.writeText(markdownReport(full)); toast('Markdown 已复制') } catch { toast('浏览器不让复制，换成导出图片试试') } }
  const poster = async () => {
    try {
      const sample = `日拾${full.closing}${full.topCategories.map((item) => item.name).join('')}${full.highlights.map((item) => item.title).join('')}支出落在这些地方值得记住这一段的净结余`
      // 海报保留原来的字体（粗体文楷、带视觉尺寸的数字），界面用不到，导出时才载入。数字字体另起名字，不顶替界面上的
      const css = await Promise.allSettled([import('lxgw-wenkai-webfont/lxgwwenkai-bold.css')])
      // 上次断网没下载下来的字体不会自己重试，换一个新的
      const loaded = [...document.fonts].find((font) => font.family.includes(POSTER_NUMBER))
      if (loaded?.status === 'error') document.fonts.delete(loaded)
      if (!loaded || loaded.status === 'error') document.fonts.add(new FontFace(POSTER_NUMBER, `url(${posterNumber})`, { weight: '200 800' }))
      const fonts = await Promise.allSettled(['700 42px "LXGW WenKai"', '400 17px "Noto Sans SC Variable"', `500 64px "${POSTER_NUMBER}"`].map((font) => document.fonts.load(font, `${sample}¥0123456789`)))
      downloadBlob(await renderReportPoster(full, { theme }), `日拾-${from}-${to}.png`)
      // 断网时字体可能下载不到，图照样导出
      toast([...css, ...fonts].some((item) => item.status === 'rejected') ? '图片已导出，有的字体没下载下来，用了系统字体' : '图片已导出')
    } catch (error) { toast(error instanceof Error ? error.message : '图片没有导出来') }
  }
  return <section className="card wide rpt">
    <div><h2>{period === 'week' ? '这七天' : `${Number(month.slice(5))}月`}，装订成一页</h2><p className="mu sm">{dayLabel(from)}到{dayLabel(to)}，{report.transactionCount} 笔账，{report.highlights.length} 件有意义的事</p><p className="quote">{closing}</p></div>
    <div>
      <div className="ctl" style={{ marginBottom: 10 }}><Seg label="报告范围" value={period} options={[['week', '近 7 天'], ['month', current ? '本月' : '整月']]} onChange={setPeriod} /><Seg label="图片底色" value={theme} options={[['paper', '浅色'], ['charcoal', '深色']]} onChange={setTheme} /></div>
      <div className="ctl"><Button kind="ghost" disabled={busy} onClick={() => void polish()}>{busy ? '正在润色' : '润色结语'}</Button><Button kind="ghost" onClick={() => void copy()}>复制 Markdown</Button><Button kind="pri" onClick={() => void poster()}>导出图片</Button></div>
    </div>
  </section>
}

export function InsightsPage({ month, setMonth }: { month: string; setMonth: (month: string) => void }) {
  const { snapshot, ix, go } = useApp()
  const [mode, setMode] = useState<'spend' | 'balance'>('spend')
  const today = todayISO()
  const isCurrent = month === today.slice(0, 7)
  const previousMonth = shiftMonth(month, -1)
  const label = isCurrent ? '上月同期' : '上月'
  const throughToday = (item: Transaction) => !isCurrent || item.date.slice(8) <= today.slice(8)
  const items = ix.txIn(month)
  const comparable = items.filter(throughToday)
  const comparedIncome = flow(comparable, 'income')
  const comparedExpense = flow(comparable, 'expense')
  const previous = ix.txIn(previousMonth).filter(throughToday)
  const income = flow(items, 'income')
  const expense = flow(items, 'expense')
  const length = daysInMonth(month)
  const passed = isCurrent ? Number(today.slice(8)) : length
  const previousDays = isCurrent ? Math.min(passed, daysInMonth(previousMonth)) : daysInMonth(previousMonth)
  const average = Math.round(comparedExpense / passed)
  const averageBefore = Math.round(flow(previous, 'expense') / previousDays)
  const describe = (id: string) => ({ name: ix.category(id)?.name ?? '其他', ...ix.badge(id) })
  const byCategory = slices(comparable, [], (item) => item.categoryId, describe)
  const title = !comparedExpense ? (expense ? '截至今天还没有支出' : '这个月还没有支出') : `日均花了 ${yuan(average)}，${isCurrent ? '截至今天' : ''}${average === averageBefore ? '与' : '比'}${label}${comparison(average, averageBefore)}，${byCategory[0].name}占 ${percent(byCategory[0].now, comparedExpense)}%`

  const worth = netWorthCents(snapshot.accounts, snapshot.transactions)
  // 每天按同一个顺序叠：整月花得最多的分类在最底下
  const stack = slices(items, [], (item) => item.categoryId, describe)
  const points: DayPoint[] = Array.from({ length }, (_, index) => {
    const date = `${month}-${String(index + 1).padStart(2, '0')}`
    const list = ix.txOn(date)
    const spent = list.filter((item) => item.type === 'expense')
    const parts = stack.map(({ id, color }) => ({ id, color, cents: flow(spent.filter((item) => item.categoryId === id), 'expense') })).filter((part) => part.cents > 0)
    const entries = list.filter((item) => item.type !== 'transfer').map((item) => ({ id: item.id, name: item.note || describe(item.categoryId).name, color: item.type === 'income' ? 'var(--in)' : describe(item.categoryId).color, cents: item.amountCents, income: item.type === 'income' }))
    return { day: index + 1, income: flow(list, 'income'), expense: flow(list, 'expense'), balance: 0, past: date <= today, today: date === today, parts, entries }
  })
  const end = `${month}-${String(length).padStart(2, '0')}`
  let running = worth - net(ix.tx.filter((item) => item.date > end))
  for (const point of [...points].reverse()) { point.balance = running; running -= point.income - point.expense }

  const months = Array.from({ length: 6 }, (_, index) => shiftMonth(month, index - 5)).map((key) => ({ month: key, income: flow(ix.txIn(key), 'income'), expense: flow(ix.txIn(key), 'expense') }))
  const week = Array.from({ length: 7 }, () => ({ sum: 0, days: 0 }))
  for (const point of points.slice(0, passed)) { const slot = week[(weekday(`${month}-${String(point.day).padStart(2, '0')}`) + 6) % 7]; slot.sum += point.expense; slot.days += 1 }
  const weekAverage = week.map((item) => item.days ? item.sum / item.days : 0)
  const weekMax = Math.max(1, ...weekAverage)
  const largest = items.filter((item) => item.type === 'expense').sort((a, b) => b.amountCents - a.amountCents).slice(0, 5)
  const budgets = ix.categories.filter((item) => item.flow === 'expense' && item.monthlyBudgetCents)
  const goals = openGoals(snapshot.savingsGoals)

  return <div className="view">
    <PageHead sub={`${monthLabel(month)}${isCurrent ? '，总额含整月，比较截至今天' : ''}`} long title={title}><Stepper unit="月" label="本月" showReset={!isCurrent} onStep={(amount) => setMonth(shiftMonth(month, amount))} onReset={() => setMonth(today.slice(0, 7))} /></PageHead>
    <div className="sfig">
      <div className="card"><span>收入</span><Rolling cents={income} className="in" /><Delta label={label} now={comparedIncome} before={flow(previous, 'income')} good="up" /></div>
      <div className="card"><span>支出</span><Rolling cents={expense}  /><Delta label={label} now={comparedExpense} before={flow(previous, 'expense')} good="down" /></div>
      <div className="card"><span>结余</span><Rolling cents={income - expense} /><Delta label={label} now={comparedIncome - comparedExpense} before={net(previous)} good="up" /></div>
      <div className="card"><span>日均支出</span><Rolling cents={average} /><Delta label={label} now={average} before={averageBefore} good="down" /></div>
    </div>
    <div className="sg">
      <Card className="wide" title={mode === 'spend' ? '每天花了多少' : '账户里还有多少'} extra={<Seg label="日图内容" value={mode} options={[['spend', '每天支出'], ['balance', '累计结余']]} onChange={setMode} />}><DailyChart points={points} mode={mode} month={Number(month.slice(5))} /></Card>
      <Where futureExpense={expense - comparedExpense} label={label} current={comparable} previous={previous} />
      <div className="pile">
        <Card title="近六个月的收入和支出"><MonthsChart data={months} current={month} /></Card>
        <Card title="攒钱" extra={<button type="button" className="link sm" onClick={() => go('savings')}>{goals.length ? '去存一笔' : '去定一个目标'}</button>}>{goals.length ? goals.map((goal) => { const plan = savingsPlan(goal, today); return <div className="goal" key={goal.id}><div className="sh"><b>{goal.name}</b><span>{plan.status === 'done' ? '攒够了' : plan.daysLeft ? `还有 ${plan.daysLeft} 天` : '已到期'}</span></div><Meter value={goal.currentCents / Math.max(1, goal.targetCents) * 100} color="var(--i-green)" /><p className="num">{yuan(goal.currentCents)} <span className="mu">/ {yuan(goal.targetCents)}，{percent(goal.currentCents, goal.targetCents)}%</span></p></div> }) : <p className="mu">还没有想攒的东西。</p>}</Card>
      </div>
      <Card title="一周里哪天花得多（日均）">{weekAverage.map((value, index) => <div className="hb" key={index}><span>周{'一二三四五六日'[index]}</span><span className="t"><i style={{ width: `${value / weekMax * 100}%`, ...cssVars({ '--c': value === weekMax ? 'var(--chart)' : 'var(--chart2)' }) }} /></span><span className="v num">{yuan(value)}</span></div>)}</Card>
      <Card className="list" title="这个月最大的五笔">{largest.length ? <div className="rows">{largest.map((item) => <TxRow key={item.id} item={item} dated />)}</div> : <p className="none">这个月还没有支出</p>}</Card>
      <Card className="wide" title="分类预算">{budgets.length ? <div className="rank">{budgets.map((item) => {
        const used = flow(items.filter((entry) => entry.categoryId === item.id), 'expense')
        const budget = item.monthlyBudgetCents ?? 1
        const badge = ix.badge(item.id)
        const over = used > budget
        return <div className="hb cat" key={item.id}><Duo name={badge.icon} color={badge.color} /><span>{item.name}</span><span className="v num">{yuan(used)}<small>/ {yuan(budget)}</small></span><Meter thin value={used / budget * 100} color={over ? 'var(--bad)' : badge.color} />{over && <span className="x bad">超了 {wholeYuan(used - budget)}</span>}</div>
      })}</div> : <p className="mu">还没有给分类定预算。<button type="button" className="link" onClick={() => go('settings', 'budget')}>去设置</button></p>}</Card>
      <Report month={month} />
    </div>
  </div>
}
