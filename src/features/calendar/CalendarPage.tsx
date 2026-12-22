import { useEffect, useRef } from 'react'
import { useApp } from '../../app-context'
import { ComposerCard, DraftReview, QueryAnswer, useComposer } from '../../components/composer'
import { Icon } from '../../components/icons'
import { JournalRow, TxRow } from '../../components/records'
import { cssVars, Drawer, Empty, PageHead, Stepper } from '../../components/ui'
import { findHistoricalEcho } from '../../domain/report/echoes'
import { dayLabel, daysBetween, daysInMonth, longWeekday, monthLabel, shiftMonth, todayISO, toISO } from '../../lib/date'
import { signed, signedShort, yuan } from '../../lib/format'
import { flow, MOODS, net } from '../../lib/ledger'

export function CalendarPage({ month, setMonth }: { month: string; setMonth: (month: string) => void }) {
  const { ix, open } = useApp()
  const today = todayISO()
  const [year, mon] = month.split('-').map(Number)
  const lead = (new Date(year, mon - 1, 1).getDay() + 6) % 7
  const length = daysInMonth(month)
  const cells = Array.from({ length: Math.ceil((lead + length) / 7) * 7 }, (_, index) => toISO(new Date(year, mon - 1, 1 - lead + index)))
  const nets = cells.map((date) => net(ix.txOn(date)))
  const maxIn = Math.max(1, ...nets)
  const maxOut = Math.max(1, ...nets.map((value) => -value))
  const items = ix.txIn(month)
  const before = ix.txIn(shiftMonth(month, -1))
  const journals = ix.journals.filter((item) => item.date.startsWith(month))
  const recorded = new Set([...items, ...journals].map((item) => item.date)).size
  const passed = month === today.slice(0, 7) ? Number(today.slice(8)) : month < today.slice(0, 7) ? length : 0
  const income = flow(items, 'income')
  const expense = flow(items, 'expense')
  // 默认补今天；翻到过去的月份时，默认补那个月的最后一天
  const target = month === today.slice(0, 7) || month > today.slice(0, 7) ? today : `${month}-${String(length).padStart(2, '0')}`
  return <div className="view">
    <PageHead sub="每一格按当天结余着色，点开看详情" title={monthLabel(month)}>
      <Stepper unit="月" label="本月" showReset={month !== today.slice(0, 7)} onStep={(amount) => setMonth(shiftMonth(month, amount))} onReset={() => setMonth(today.slice(0, 7))} />
      <button type="button" className="btn pri" onClick={() => open({ kind: 'compose', date: target })}><Icon name="plus" />补一条</button>
    </PageHead>
    <div className="board" aria-label="月度看板">
      <div><span>收入</span><b className="num in">{yuan(income)}</b><small>上月 {yuan(flow(before, 'income'))}</small></div>
      <div><span>支出</span><b className="num out">{yuan(expense)}</b><small>上月 {yuan(flow(before, 'expense'))}</small></div>
      <div><span>结余</span><b className="num">{yuan(income - expense)}</b><small>上月 {yuan(net(before))}</small></div>
      <div><span>记录天数</span><b className="num">{recorded} <small>/ {passed || length} 天</small></b><small>共 {items.length} 笔账</small></div>
      <div><span>有意义的事</span><b className="num">{journals.filter((item) => item.highlight).length}</b><small>共 {journals.length} 条记事</small></div>
    </div>
    <div className="card cal">
      <div className="cwd">{[...'一二三四五六日'].map((item) => <div key={item}>{item}</div>)}</div>
      <div className="cg">{cells.map((date, index) => {
        const has = ix.txOn(date).some((item) => item.type !== 'transfer')
        const marks = ix.journalsOn(date).length
        const max = nets[index] >= 0 ? maxIn : maxOut
        const heat = has ? Math.round(10 + 36 * Math.sqrt(Math.abs(nets[index]) / max)) : 6
        return <button key={date} type="button" className={`cc ${date.startsWith(month) ? '' : 'off'} ${date === today ? 'tdy' : ''}`} style={cssVars({ '--p': heat, '--tone': !has ? 'var(--mu)' : nets[index] >= 0 ? 'var(--in)' : 'var(--out)' })}
          aria-label={`${dayLabel(date)}${has ? `，结余 ${yuan(nets[index])}` : ''}${marks ? `，${marks} 条记事` : ''}`} onClick={() => open({ kind: 'day', date })}>
          <span className="d num">{Number(date.slice(8))}</span>
          {marks > 0 && <span className="dots">{Array.from({ length: Math.min(3, marks) }, (_, dot) => <i key={dot} />)}</span>}
          <span className="n">{has && <><span className="full">{signed(nets[index])}</span><span className="short">{signedShort(nets[index])}</span></>}</span>
        </button>
      })}</div>
    </div>
    <div className="leg"><span>支出多</span><span className="grad" /><span>收入多</span><span><i className="pt" />有记事</span></div>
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
  return <Drawer title={dayLabel(date)} sub={`${longWeekday(date)}${date === today ? '，今天' : date > today ? '，还没到' : ''}${mood ? `，心情${MOODS[mood]}` : ''}`} onClose={onClose}>
    <div className="trio"><div><span>收入</span><b className="num in">{yuan(flow(items, 'income'))}</b></div><div><span>支出</span><b className="num out">{yuan(flow(items, 'expense'))}</b></div><div><span>结余</span><b className="num">{yuan(net(items))}</b></div></div>
    {line && <p className="quote">“{line}”</p>}
    <div className="rows">{journals.map((item) => <JournalRow key={item.id} item={item} />)}{items.map((item) => <TxRow key={item.id} item={item} photos />)}</div>
    {!items.length && !journals.length && <Empty title="这一天还空着">点「补一条」，账和事都能补上。</Empty>}
    <div className="rva"><button type="button" className="btn" onClick={() => openDay(date)}>打开这一天</button><span className="sp" /><button type="button" className="btn pri" onClick={() => open({ kind: 'compose', date })}><Icon name="plus" />补一条</button></div>
    {echo && <div style={{ marginTop: 26, borderTop: '1px solid var(--ln)', paddingTop: 14 }}><p className="mu sm">{echo.date.slice(5) === date.slice(5) ? '那年今日' : `往日回响，${daysBetween(echo.date, date)} 天前`}</p><button type="button" className="quote" onClick={() => open({ kind: 'journal', record: echo })}>{echo.title}</button>{echo.body !== echo.title && <p>{echo.body}</p>}</div>}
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
    <ComposerCard bare c={composer} title={`${dayLabel(date)}发生了什么？`} />
    <DraftReview bare c={composer} />
    <QueryAnswer c={composer} />
  </Drawer>
}
