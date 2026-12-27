import posterNumber from '@fontsource-variable/newsreader/files/newsreader-latin-opsz-normal.woff2?url'
import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../../app-context'
import { Duo } from '../../components/icons'
import { Button, Card, Meter, useSlip } from '../../components/kit'
import { TxRow } from '../../components/records'
import { Empty, PageHead, Rolling, Seg, Stepper } from '../../components/ui'
import { repository } from '../../db/repository'
import { calculateAccountBalances, netWorthCents } from '../../domain/money'
import { polishReportClosing, type AIConfig } from '../../domain/nlp/aiAdapter'
import { aggregateAnnualReport, aggregateReport, markdownAnnualReport, markdownReport, type AnnualReport } from '../../domain/report/aggregator'
import { POSTER_NUMBER, renderAnnualReportPoster, renderReportPoster } from '../../domain/report/posterRenderer'
import type { Transaction } from '../../domain/types'
import { accountLook, type Badge } from '../../lib/categoryLook'
import { cssVars } from '../../lib/css'
import { addDays, dayLabel, daysBetween, daysInMonth, monthLabel, shiftMonth, todayISO, weekday } from '../../lib/date'
import { downloadBlob, listAmount, percent, qty, wholeYuan, yuan } from '../../lib/format'
import { flow, net } from '../../lib/ledger'
import { resolveSkin } from '../../lib/look'
import { DailyChart, MonthsChart, type DayPoint } from './charts'

function comparison(now: number, before: number, format = yuan) {
  const diff = Math.round(now) - Math.round(before)
  if (!diff) return '持平'
  const percentChange = before ? Math.round(Math.abs(diff / before) * 100) : Infinity
  const amount = percentChange >= 100 || !percentChange ? format(Math.abs(diff)) : `${percentChange}%`
  return `${diff > 0 ? '多' : '少'} ${amount}`
}

function Delta({ now, before, good, label, hasBefore }: { now: number; before: number; good: 'up' | 'down'; label: string; hasBefore: boolean }) {
  if (!hasBefore) return <span className="delta">{label}没有记录</span>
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
  const prevTotal = flow(previous, 'expense')
  const hasPrevious = prevTotal > 0
  const difference = total - prevTotal
  const max = Math.max(1, ...rows.flatMap((item) => [item.now, item.before]))
  const footNote = by === 'category'
    ? [hasPrevious ? `${label === '上月同期' ? '截至今天的支出' : '总支出'}比${label}${difference >= 0 ? '多' : '少'} ${yuan(Math.abs(difference))}，竖线是${label}的位置。` : '', futureExpense > 0 ? `另有日期在今天之后的支出 ${yuan(futureExpense)}，计入整月总额，未计入本图和日均。` : ''].filter(Boolean).join(' ')
    : `账户里一共 ${yuan(netWorthCents(snapshot.accounts, snapshot.transactions))}，转账不算支出。${futureExpense > 0 ? ` 另有日期在今天之后的支出 ${yuan(futureExpense)}，计入整月总额，未计入本图和日均。` : ''}`
  return <Card title="钱花在哪里" extra={<Seg label="统计方式" value={by} options={[['category', '分类'], ['channel', '渠道']]} onChange={setBy} />}>
    {rows.length ? <div className="rank bars">{rows.map((item) => <div className="hb cat" key={`${by}-${item.id}`}>
      <Duo name={item.icon} color={item.color} />
      <span>{item.name}</span>
      <span className="v num">{wholeYuan(item.now)}<small>{percent(item.now, total)}%</small></span>
      <Meter thin value={item.now / max * 100} color={by === 'category' ? item.color : undefined} mark={hasPrevious ? item.before / max * 100 : undefined} title={`${label} ${yuan(item.before)}`} />
      <span className="x">{item.note ?? (item.before ? `${label} ${yuan(item.before)}` : `${label}没有`)}</span>
    </div>)}</div> : <p className="mu">这个月还没有支出</p>}
    {footNote && <p className="foot-note">{footNote}</p>}
  </Card>
}

const annualRate = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 1 })
const signedYuan = (cents: number) => (cents > 0 ? `+${yuan(cents)}` : yuan(cents))

function AnnualDetail({ report }: { report: AnnualReport }) {
  const maxCents = Math.max(1, ...report.monthlyTrend.map((item) => Math.max(item.incomeCents, item.expenseCents)))
  const peak = report.highestExpenseMonth
  const coverage = report.noSpendCoverage
  return <div className="annual-detail">
    <div className="annual-kpis" aria-label="年度汇总">
      <div><span>全年收入</span><b className="num in">{report.incomeCents > 0 ? `+${yuan(report.incomeCents)}` : yuan(0)}</b></div>
      <div><span>全年支出</span><b className="num">{yuan(report.expenseCents)}</b></div>
      <div><span>净结余</span><b className={`num ${report.netCents > 0 ? 'in' : ''}`}>{signedYuan(report.netCents)}</b></div>
      <div><span>储蓄率</span><b className="num">{report.savingsRate == null ? '—' : annualRate.format(report.savingsRate)}</b></div>
    </div>
    <p className="annual-facts mu sm">
      <span>消费最高月：<b>{peak ? `${peak.month} 月（${yuan(peak.expenseCents)}）` : '暂无支出'}</b></span>
      <span>值得的花费：<b>{qty(report.worthyCount, '笔')}</b>（{annualRate.format(report.worthyShare)}）</span>
      <span>无消费天数：<b>{coverage ? qty(report.noSpendDays, '天') : '暂无统计'}</b></span>
    </p>
    <div className="annual-trend">
      <div className="annual-trend-head">
        <h3>12 个月收支趋势</h3>
        <span className="chart-legend sm"><span className="mleg"><i style={{ background: 'var(--in)' }} />收入</span><span className="mleg"><i style={{ background: 'var(--ac)' }} />支出</span></span>
      </div>
      <div className="annual-bars" role="img" aria-label={`${report.year} 年 12 个月收支趋势图`}>
        {report.monthlyTrend.map((item) => {
          const isPeak = peak?.month === item.month
          const incPct = item.incomeCents > 0 ? Math.max(3, item.incomeCents / maxCents * 100) : 0
          const expPct = item.expenseCents > 0 ? Math.max(3, item.expenseCents / maxCents * 100) : 0
          return <div key={item.month} className={`annual-col${isPeak ? ' peak' : ''}`} title={`${item.month}月 · 收入 ${yuan(item.incomeCents)} · 支出 ${yuan(item.expenseCents)} · 结余 ${signedYuan(item.netCents)}`}>
            <div className="annual-pair">
              <i className="inc" style={{ height: `${incPct}%` }} />
              <i className="exp" style={{ height: `${expPct}%` }} />
            </div>
            <span className="annual-m">{item.month}月</span>
          </div>
        })}
      </div>
      <div className="annual-tbl-wrap">
        <table className="annual-tbl">
          <thead>
            <tr>
              <th scope="col">月份</th>
              <th scope="col">收入（元）</th>
              <th scope="col">支出（元）</th>
              <th scope="col">净结余（元）</th>
            </tr>
          </thead>
          <tbody>
            {report.monthlyTrend.map((item) => {
              const isPeak = peak?.month === item.month
              return <tr key={item.month} className={isPeak ? 'peak' : undefined}>
                <td>{item.month} 月{isPeak && <span className="annual-peak">最高</span>}</td>
                <td className="num in">{listAmount(item.incomeCents, true)}</td>
                <td className="num">{listAmount(item.expenseCents)}</td>
                <td className={`num ${item.netCents > 0 ? 'in' : ''}`}>{listAmount(item.netCents, true)}</td>
              </tr>
            })}
          </tbody>
        </table>
      </div>
    </div>
  </div>
}

type ReportPeriod = 'week' | 'month' | 'year'

function Report({ month, period, setPeriod }: { month: string; period: ReportPeriod; setPeriod: (period: ReportPeriod) => void }) {
  const { snapshot, look, toast } = useApp()
  const today = todayISO()
  const current = month === today.slice(0, 7)
  const year = Number(month.slice(0, 4))
  const [theme, setTheme] = useState<'paper' | 'charcoal'>(resolveSkin(look.skin) === 'night' ? 'charcoal' : 'paper')
  const isYear = period === 'year'
  const to = current && period === 'week' ? today : `${month}-${String(daysInMonth(month)).padStart(2, '0')}`
  const from = period === 'week' ? addDays(to, -6) : `${month}-01`
  const annual = useMemo(
    () => (isYear ? aggregateAnnualReport(snapshot.transactions, snapshot.journalEntries, snapshot.categories, year) : null),
    [isYear, snapshot.transactions, snapshot.journalEntries, snapshot.categories, year]
  )
  const report = useMemo(
    () => annual ?? aggregateReport(snapshot.transactions, snapshot.journalEntries, snapshot.categories, from, to, period === 'week' ? '周报' : '月报'),
    [annual, snapshot.transactions, snapshot.journalEntries, snapshot.categories, from, to, period]
  )
  const [closing, setClosing] = useState(report.closing)
  const [busy, setBusy] = useState(false)
  useEffect(() => setClosing(report.closing), [report.closing, from, to, isYear, year])
  const full = { ...report, closing }
  const polish = async () => {
    setBusy(true)
    const result = await polishReportClosing({ periodLabel: isYear ? `${year}年` : `${dayLabel(from)}到${dayLabel(to)}`, incomeCents: report.incomeCents, expenseCents: report.expenseCents, netCents: report.netCents, highlights: report.highlights.slice(0, 5).map((item) => item.title) }, await repository.getMeta<AIConfig>('aiConfig'))
    setClosing(result.text); setBusy(false)
    toast(result.usedFallback ? '没有可用的大模型，换了一句本地结语' : '结语改好了')
  }
  const copy = async () => {
    try {
      const text = annual ? markdownAnnualReport({ ...annual, closing }) : markdownReport(full)
      await navigator.clipboard.writeText(text)
      toast(annual ? '年度 Markdown 已复制' : 'Markdown 已复制')
    } catch { toast('浏览器不让复制，换成导出图片试试') }
  }
  const [exporting, setExporting] = useState(false)
  const poster = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const sample = `日拾${full.closing}${full.topCategories.map((item) => item.name).join('')}${full.highlights.map((item) => item.title).join('')}支出落在这些地方值得记住这一段的净结余年度报告储蓄率月度收支最高主要支出分类最大五笔值得的花费无消费天数有意义的事`
      // 海报改用常规文楷，不再载入粗体 CSS。数字字体带视觉尺寸且另起名字，导出时才载入，不顶替界面上的
      // 上次断网没下载下来的字体不会自己重试，换一个新的
      const loaded = [...document.fonts].find((font) => font.family.includes(POSTER_NUMBER))
      if (loaded?.status === 'error') document.fonts.delete(loaded)
      if (!loaded || loaded.status === 'error') document.fonts.add(new FontFace(POSTER_NUMBER, `url(${posterNumber})`, { weight: '200 800' }))
      const fonts = await Promise.allSettled(['400 42px "LXGW WenKai"', '400 17px "Noto Sans SC Variable"', `500 64px "${POSTER_NUMBER}"`].map((font) => document.fonts.load(font, `${sample}¥0123456789`)))
      if (annual) {
        await downloadBlob(await renderAnnualReportPoster({ ...annual, closing }, { theme }), `日拾-${year}年度报告.png`)
      } else {
        await downloadBlob(await renderReportPoster(full, { theme }), `日拾-${from}-${to}.png`)
      }
      // 断网时字体可能下载不到，图照样导出
      toast(fonts.some((item) => item.status === 'rejected') ? '图片已导出，有的字体没下载下来，用了系统字体' : (annual ? '年度海报已导出' : '图片已导出'))
    } catch (error) { toast(error instanceof Error ? error.message : '图片没有导出来') }
    finally { setExporting(false) }
  }
  return <section className={`card wide rpt${isYear ? ' is-year' : ''}`}>
    <div className="rpt-head">
      <div><h2>{isYear ? `${year} 年，装订成一页` : `${period === 'week' ? '这七天' : `${Number(month.slice(5))}月`}，装订成一页`}</h2><p className="mu sm">{isYear ? `${year}-01-01 到 ${year}-12-31` : `${dayLabel(from)}到${dayLabel(to)}`}，{qty(report.transactionCount, '笔账')}，{qty(report.highlights.length, '件有意义的事')}</p><p className="quote">{closing}</p></div>
      <div>
        <div className="ctl" style={{ marginBottom: 10 }}><Seg label="报告范围" value={period} options={[['week', '近 7 天'], ['month', current ? '本月' : '整月'], ['year', '年度']]} onChange={setPeriod} /><Seg label="图片底色" value={theme} options={[['paper', '浅色'], ['charcoal', '深色']]} onChange={setTheme} /></div>
        <div className="ctl"><Button kind="ghost" disabled={busy} onClick={() => void polish()}>{busy ? '正在润色' : '润色结语'}</Button><Button kind="ghost" onClick={() => void copy()}>复制 Markdown</Button><Button kind="pri" disabled={exporting} aria-busy={exporting} onClick={() => void poster()}>{exporting ? '正在导出…' : (isYear ? '导出年度海报' : '导出图片')}</Button></div>
      </div>
    </div>
    {annual && <AnnualDetail report={annual} />}
  </section>
}

export function InsightsPage({ month, setMonth }: { month: string; setMonth: (month: string) => void }) {
  const { snapshot, ix, go } = useApp()
  const [mode, setMode] = useState<'spend' | 'balance'>('spend')
  const [period, setPeriod] = useState<ReportPeriod>('month')
  const page = useSlip<HTMLDivElement>(month)
  const today = todayISO()
  const isCurrent = month === today.slice(0, 7)
  const hasAnyFlow = ix.tx.some((item) => item.type !== 'transfer')
  const items = ix.txIn(month)
  const months = Array.from({ length: 6 }, (_, index) => shiftMonth(month, index - 5)).map((key) => ({ month: key, income: flow(ix.txIn(key), 'income'), expense: flow(ix.txIn(key), 'expense') }))
  const stepper = <Stepper unit="月" label="本月" showReset={!isCurrent} onStep={(amount) => setMonth(shiftMonth(month, amount))} onReset={() => setMonth(today.slice(0, 7))} />

  if (!hasAnyFlow) {
    return <div className="view" ref={page}>
      <PageHead sub={monthLabel(month)} title="这个月还没有支出">{stepper}</PageHead>
      <Card><Empty title="记几笔之后，这里会算出钱花在哪">
        <div className="insight-empty-bars" aria-hidden="true">
          <span><i style={{ width: '76%' }} /></span>
          <span><i style={{ width: '52%' }} /></span>
          <span><i style={{ width: '34%' }} /></span>
        </div>
        <p style={{ marginTop: 14 }}><Button kind="pri" onClick={() => go('today', 'cin')}>去记一笔</Button></p>
      </Empty></Card>
    </div>
  }

  if (items.filter((item) => item.type !== 'transfer').length === 0) {
    return <div className="view" ref={page}>
      <PageHead sub={monthLabel(month)} title="这个月还没有支出">{stepper}</PageHead>
      <div className="sg">
        <Card className="wide"><Empty title="这个月还没有支出"><p style={{ marginTop: 14 }}><Button kind="pri" onClick={() => go('today', 'cin')}>去记一笔</Button></p></Empty></Card>
        <Card className="wide" title="近六个月的收入和支出"><MonthsChart data={months} current={month} /></Card>
        <Report month={month} period={period} setPeriod={setPeriod} />
      </div>
    </div>
  }

  const previousMonth = shiftMonth(month, -1)
  const label = isCurrent ? '上月同期' : '上月'
  const throughToday = (item: Transaction) => !isCurrent || item.date.slice(8) <= today.slice(8)
  const comparable = items.filter(throughToday)
  const comparedIncome = flow(comparable, 'income')
  const comparedExpense = flow(comparable, 'expense')
  const previous = ix.txIn(previousMonth).filter(throughToday)
  const hasPrevExpense = flow(previous, 'expense') > 0
  const income = flow(items, 'income')
  const expense = flow(items, 'expense')
  const length = daysInMonth(month)
  const passed = isCurrent ? Number(today.slice(8)) : length
  const previousDays = isCurrent ? Math.min(passed, daysInMonth(previousMonth)) : daysInMonth(previousMonth)
  const average = Math.round(comparedExpense / passed)
  const averageBefore = Math.round(flow(previous, 'expense') / previousDays)
  const describe = (id: string) => ({ name: ix.category(id)?.name ?? '其他', ...ix.badge(id) })
  const byCategory = slices(comparable, [], (item) => item.categoryId, describe)
  const title = !comparedExpense
    ? (expense ? '截至今天还没有支出' : '这个月还没有支出')
    : `日均花了 ${wholeYuan(average)}，${hasPrevExpense ? `${average === averageBefore ? `与${label}持平` : `比${label}${comparison(average, averageBefore, wholeYuan)}`}，` : ''}${byCategory[0].name}占 ${percent(byCategory[0].now, comparedExpense)}%`

  const worth = netWorthCents(snapshot.accounts, snapshot.transactions)
  // 每天按同一个顺序叠：整月花得最多的分类在最底下
  const stack = slices(items, [], (item) => item.categoryId, describe)
  const legend = stack.length > 5
    ? [...stack.slice(0, 5).map(({ id, name, color }) => ({ id, name, color })), { id: '_other', name: '其他', color: 'var(--mu)' }]
    : stack.map(({ id, name, color }) => ({ id, name, color }))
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

  const anchor = isCurrent ? today : end
  const earliest = ix.tx.reduce<string | undefined>((min, item) => item.type === 'transfer' || item.date > anchor ? min : !min || item.date < min ? item.date : min, undefined)
  const showWeek = Boolean(earliest && daysBetween(earliest, anchor) >= 27)
  const week = Array.from({ length: 7 }, () => ({ sum: 0, days: 0 }))
  if (showWeek && earliest) {
    const start56 = addDays(anchor, -55)
    const from56 = earliest > start56 ? earliest : start56
    for (let cursor = from56; cursor <= anchor; cursor = addDays(cursor, 1)) {
      const slot = week[(weekday(cursor) + 6) % 7]
      slot.days += 1
      slot.sum += flow(ix.txOn(cursor), 'expense')
    }
  }
  const weekAverage = week.map((item) => item.days ? item.sum / item.days : 0)
  const weekMax = Math.max(1, ...weekAverage)
  const largest = items.filter((item) => item.type === 'expense').sort((a, b) => b.amountCents - a.amountCents).slice(0, 5)
  const budgets = ix.categories
    .filter((item) => item.flow === 'expense' && item.monthlyBudgetCents)
    .map((item) => {
      const used = flow(items.filter((entry) => entry.categoryId === item.id), 'expense')
      const budget = item.monthlyBudgetCents ?? 1
      return { item, used, budget }
    })
    .sort((a, b) => b.used / b.budget - a.used / a.budget)

  return <div className="view" ref={page}>
    <PageHead sub={`${monthLabel(month)}${isCurrent ? '，总额含整月，比较截至今天' : ''}`} long title={title}>{stepper}</PageHead>
    <div className="card board" aria-label="月度统计">
      <div><span>收入</span><Rolling cents={income} className="in" format={signedYuan} /><Delta label={label} now={comparedIncome} before={flow(previous, 'income')} good="up" hasBefore={flow(previous, 'income') > 0} /></div>
      <div><span>支出</span><Rolling cents={expense} /><Delta label={label} now={comparedExpense} before={flow(previous, 'expense')} good="down" hasBefore={hasPrevExpense} /></div>
      <div><span>结余</span><Rolling cents={income - expense} className={income - expense > 0 ? 'in' : ''} format={signedYuan} /><Delta label={label} now={comparedIncome - comparedExpense} before={net(previous)} good="up" hasBefore={previous.some((item) => item.type !== 'transfer')} /></div>
    </div>
    <div className="sg" data-slip>
      <Card className="wide" title={mode === 'spend' ? '每天花了多少' : '账户里还有多少'} extra={<Seg label="日图内容" value={mode} options={[['spend', '每天支出'], ['balance', '账户余额']]} onChange={setMode} />}><DailyChart points={points} mode={mode} month={Number(month.slice(5))} legend={legend} /></Card>
      <Where futureExpense={expense - comparedExpense} label={label} current={comparable} previous={previous} />
      <Card title="近六个月的收入和支出"><MonthsChart data={months} current={month} /></Card>
      {showWeek && <Card title="最近八周，星期几花得多">{weekAverage.map((value, index) => <div className="hb wday" key={index}><span>周{'一二三四五六日'[index]}</span><span className="t"><i style={{ width: `${value / weekMax * 100}%`, ...cssVars({ '--c': value === weekMax ? 'var(--chart)' : 'var(--chart2)' }) }} /></span><span className="v num">{wholeYuan(value)}</span></div>)}</Card>}
      <Card className={showWeek ? 'list' : 'list wide'} title="这个月最大的五笔">{largest.length ? <div className="rows">{largest.map((item) => <TxRow key={item.id} item={item} dated />)}</div> : <p className="none">这个月还没有支出</p>}</Card>
      <Card className="wide" title="分类预算">{budgets.length ? <div className="rank">{budgets.map(({ item, used, budget }) => {
        const badge = ix.badge(item.id)
        const over = used > budget
        return <div className="hb cat" key={item.id}><Duo name={badge.icon} color={badge.color} /><span>{item.name}</span><span className="v num">{wholeYuan(used)}<small>/ {wholeYuan(budget)}</small></span><Meter thin value={used / budget * 100} color={over ? 'var(--bad)' : badge.color} />{over && <span className="x bad">超了 {wholeYuan(used - budget)}</span>}</div>
      })}</div> : <p className="mu">还没有给分类定预算。<button type="button" className="link" onClick={() => go('settings', 'budget')}>去设置</button></p>}</Card>
      <Report month={month} period={period} setPeriod={setPeriod} />
    </div>
  </div>
}
