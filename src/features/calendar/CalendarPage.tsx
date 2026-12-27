import { useEffect, useLayoutEffect, useRef } from 'react'
import { useApp } from '../../app-context'
import { ComposerCard, QueryAnswer, useComposer } from '../../components/composer'
import { Icon } from '../../components/icons'
import { Button, Card, FootBar, play } from '../../components/kit'
import { JournalRow, TxRow } from '../../components/records'
import { useHorizontalSwipe } from '../../components/SwipeRow'
import { Drawer, Empty, PageHead, Stepper } from '../../components/ui'
import { findHistoricalEcho } from '../../domain/report/echoes'
import { cssVars } from '../../lib/css'
import { dayLabel, daysBetween, daysInMonth, longWeekday, monthLabel, shiftMonth, todayISO, toISO } from '../../lib/date'
import { listAmount, qty, signed, signedShort, yuan } from '../../lib/format'
import { flow, MOODS, net } from '../../lib/ledger'

/** 换月时整块横移，方向跟箭头一致。只有点按钮才动：方向键翻月是快捷键，不加动画。 */
function useSlide(month: string) {
  const ref = useRef<HTMLDivElement>(null)
  const from = useRef<string | null>(null)
  useLayoutEffect(() => {
    const before = from.current
    from.current = null
    if (before === null || before === month) return
    play(ref.current, [{ transform: `translateX(${month > before ? 40 : -40}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { name: 'slide', duration: 220 })
  }, [month])
  return { ref, arm: () => { from.current = month } }
}

/** 同类里最多的那天最深：花得越多，格子的蓝越深；收入另算，只影响绿点。 */
const depth = (cents: number, max: number) => Math.round(8 + 38 * (cents / max) ** 0.8)

export function CalendarPage({ month, setMonth }: { month: string; setMonth: (month: string) => void }) {
  const { ix, open } = useApp()
  const today = todayISO()
  const [year, mon] = month.split('-').map(Number)
  const lead = (new Date(year, mon - 1, 1).getDay() + 6) % 7
  const length = daysInMonth(month)
  const cells = Array.from({ length: Math.ceil((lead + length) / 7) * 7 }, (_, index) => toISO(new Date(year, mon - 1, 1 - lead + index)))
  const spends = cells.map((date) => flow(ix.txOn(date), 'expense'))
  const earns = cells.map((date) => flow(ix.txOn(date), 'income'))
  const maxOut = Math.max(1, ...spends)
  const maxIn = Math.max(1, ...earns)
  const slide = useSlide(month)
  const turn = (next: string) => { slide.arm(); setMonth(next) }
  const swipe = useHorizontalSwipe({
    onPrev: () => turn(shiftMonth(month, -1)),
    onNext: () => turn(shiftMonth(month, 1))
  })
  const items = ix.txIn(month)
  const before = ix.txIn(shiftMonth(month, -1))
  const journals = ix.journals.filter((item) => item.date.startsWith(month))
  const recorded = new Set([...items, ...journals].map((item) => item.date)).size
  const passed = month === today.slice(0, 7) ? Number(today.slice(8)) : month < today.slice(0, 7) ? length : 0
  const income = flow(items, 'income')
  const expense = flow(items, 'expense')
  // 默认补今天；翻到过去的月份时，默认补那个月的最后一天
  const target = month === today.slice(0, 7) || month > today.slice(0, 7) ? today : `${month}-${String(length).padStart(2, '0')}`
  return <div className="view" {...swipe}>
    <PageHead sub="点开看当天" title={monthLabel(month)}>
      <Stepper unit="月" label="本月" showReset={month !== today.slice(0, 7)} onStep={(amount) => turn(shiftMonth(month, amount))} onReset={() => turn(today.slice(0, 7))} />
      <Button kind="pri" className="cal-add" onClick={() => open({ kind: 'compose', date: target })}><Icon name="plus" />补一条</Button>
    </PageHead>
    <div className="month" ref={slide.ref}>
      <div className="card board" aria-label="月度看板">
        <div><span>收入</span><b className="num in">{income > 0 ? `+${yuan(income)}` : yuan(0)}</b><small>上月 {yuan(flow(before, 'income'))}</small></div>
        <div><span>支出</span><b className="num">{yuan(expense)}</b><small>上月 {yuan(flow(before, 'expense'))}</small></div>
        <div><span>结余</span><b className={`num ${income - expense > 0 ? 'in' : ''}`}>{income - expense > 0 ? `+${yuan(income - expense)}` : yuan(income - expense)}</b><small>上月 {yuan(net(before))}</small></div>
      </div>
      <div className="card cal">
        <div className="cwd">{[...'一二三四五六日'].map((item) => <div key={item}>{item}</div>)}</div>
        <div className="cg">{cells.map((date, index) => {
          const marks = ix.journalsOn(date).length
          const spent = spends[index]
          const earned = earns[index]
          const heat = spent ? depth(spent, maxOut) : earned ? depth(earned, maxIn) : 6
          return <button key={date} type="button" className={`cc ${date.startsWith(month) ? '' : 'off'} ${date === today ? 'tdy' : ''} ${spent ? 'out' : ''}`} style={cssVars({ '--p': heat, ...(earned ? { '--q': depth(earned, maxIn) } : {}) })}
            aria-label={`${dayLabel(date)}${spent ? `，支出 ${yuan(spent)}` : ''}${earned ? `，收入 ${yuan(earned)}` : ''}${marks ? `，${qty(marks, '条记事')}` : ''}`} onClick={() => open({ kind: 'day', date })}>
            <span className="d num">{Number(date.slice(8))}</span>
            {(earned > 0 || marks > 0) && <span className="marks">{earned > 0 && <i className="got" />}{Array.from({ length: Math.min(3, marks) }, (_, dot) => <i key={dot} />)}</span>}
            <span className={`n ${!spent && earned > 0 ? 'in' : ''}`}>{spent > 0 ? <><span className="full">{signed(-spent)}</span><span className="short">{signedShort(-spent)}</span>{earned > 0 && <span className="both full">{signed(earned)}</span>}</> : earned > 0 ? <><span className="full">{signed(earned)}</span><span className="short">{signedShort(earned)}</span></> : null}</span>
          </button>
        })}</div>
      </div>
      <div className="leg"><span>花得少</span><span className="grad" /><span>花得多</span><span><i className="got" />有收入</span><span><i />有记事</span></div>
      <p className="cal-meta mu sm">记录 {qty(recorded, '天')}（共 {qty(passed || length, '天')}，{qty(items.length, '笔账')}）· {qty(journals.filter((item) => item.highlight).length, '件有意义的事')}（共 {qty(journals.length, '条记事')}）</p>
    </div>
  </div>
}

export function DayDrawer({ date, onClose }: { date: string; onClose: () => void }) {
  const { ix, open, openDay } = useApp()
  const items = ix.txOn(date)
  const journals = ix.journalsOn(date)
  const mood = ix.moodOf(date)
  const line = ix.day(date).line
  const echo = findHistoricalEcho(ix.journals, date)
  const today = todayISO()
  const dayIncome = flow(items, 'income')
  const daySpent = flow(items, 'expense')
  const dayNet = net(items)
  return <Drawer inlineFeedback={false} title={dayLabel(date)} sub={`${longWeekday(date)}${date === today ? '，今天' : date > today ? '，还没到' : ''}${mood ? `，心情${MOODS[mood]}` : ''}`} onClose={onClose}>
    <div className="trio"><div><span>收入</span><b className="num in">{dayIncome > 0 ? `+${yuan(dayIncome)}` : yuan(0)}</b></div><div><span>支出</span><b className="num">{yuan(daySpent)}</b></div><div><span>结余</span><b className={`num ${dayNet > 0 ? 'in' : ''}`}>{dayNet > 0 ? `+${yuan(dayNet)}` : yuan(dayNet)}</b></div></div>
    {line && <p className="quote">“{line}”</p>}
    {items.length || journals.length ? <div className="daylists">
      {journals.length > 0 && <Card className="list" title="记事"><div className="rows">{journals.map((item) => <JournalRow key={item.id} item={item} />)}</div></Card>}
      <Card className="list" title={`${date === today ? '今天' : '这天'}的账`} extra={items.length > 0 && <span className="day-head-sum">{dayIncome > 0 && <span className="num in">+¥{listAmount(dayIncome)}</span>}{daySpent > 0 ? <span className="num">¥{listAmount(daySpent)}</span> : dayIncome === 0 ? <span className="mu sm">内部划转</span> : null}</span>}>
        {items.length ? <div className="rows">{items.map((item) => <TxRow key={item.id} item={item} photos />)}</div> : <p className="none">没有记账。</p>}
      </Card>
    </div> : <Empty title="这一天还空着">点「补一条」，账和事都能补上。</Empty>}
    {echo && <Card className="dayecho" title={echo.date.slice(5) === date.slice(5) ? '那年今日' : `往日回响，${qty(daysBetween(echo.date, date), '天')}前`}><button type="button" className="quote" onClick={() => open({ kind: 'journal', record: echo })}>{echo.title}</button>{echo.body !== echo.title && <p>{echo.body}</p>}</Card>}
    <FootBar><Button onClick={() => openDay(date)}>打开这一天</Button><span className="sp" /><Button kind="pri" onClick={() => open({ kind: 'compose', date })}><Icon name="plus" />补一条</Button></FootBar>
  </Drawer>
}

/** 「补一条」：给任意一天补记，账目、记事、图片都行。 */
export function ComposeDrawer({ date: initial, files, onClose }: { date: string; files?: File[]; onClose: () => void }) {
  const composer = useComposer(initial, onClose, true)
  const { date } = composer
  const pending = useRef(files)
  useEffect(() => { if (!composer.ready) return; const list = pending.current; pending.current = undefined; if (list) void composer.addFiles(list) })
  return <Drawer wide title={date === todayISO() ? '记一条' : '补一条'} onClose={onClose}>
    <div className="row" style={{ borderTop: 0, paddingTop: 0 }}><label className="lb2" htmlFor="compose-date">记到哪一天</label><input id="compose-date" disabled={!composer.ready || composer.saving} type="date" max={todayISO()} value={date} onChange={(event) => { if (!event.target.value) return; composer.setDate(event.target.value) }} /></div>
    <ComposerCard bare c={composer} placeholder={`${dayLabel(date)}花了什么、遇到什么，写在一起就行`} />
    <QueryAnswer c={composer} />
  </Drawer>
}
