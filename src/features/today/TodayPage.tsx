import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../../app-context'
import { ComposerCard, DraftReview, hasPendingEntry, QueryAnswer, useComposer } from '../../components/composer'
import { Icon } from '../../components/icons'
import { JournalRow, TxRow } from '../../components/records'
import { cssVars, Empty, InkTitle, MoodPicker, Rolling, Stepper } from '../../components/ui'
import { db } from '../../db/database'
import { repository } from '../../db/repository'
import { dueRecurringRules, recurringToTransaction } from '../../domain/recurring/scheduler'
import { findHistoricalEcho } from '../../domain/report/echoes'
import type { RecurringRule } from '../../domain/types'
import { addDays, dayLabel, daysInMonth, longWeekday, todayISO, WEEKDAYS, weekday } from '../../lib/date'
import { yuan } from '../../lib/format'
import { flow, net } from '../../lib/ledger'
import { TodaySavings } from '../savings/SavingsPage'

function Notices() {
  const { snapshot, refresh, toast, go, syncState } = useApp()
  const today = todayISO()
  const due = useMemo(() => dueRecurringRules(snapshot.recurringRules, today).filter((rule) => !rule.autoPost), [snapshot.recurringRules, today])
  const lastBackup = snapshot.meta.find((item) => item.key === 'lastBackupAt')?.value
  const days = typeof lastBackup === 'number' ? Math.floor((Date.now() - lastBackup) / 86_400_000) : null
  const stale = days === null || days > 7
  const syncNotice = syncState.enabled && (syncState.phase === 'offline' || syncState.phase === 'error' || Boolean(syncState.clockSkewWarning))
    ? syncState.phase === 'offline' ? '当前离线，新记的账还没同步，联网后会自动上传。' : (syncState.error ?? syncState.clockSkewWarning)
    : null
  const post = async (rule: RecurringRule) => { await repository.postRecurringRule(rule, recurringToTransaction(rule, today), today); await refresh(); toast(`${rule.title}已入账`, true) }
  const skip = async (rule: RecurringRule) => { await repository.skipRecurringRule(rule, today); await refresh(); toast(`这次先跳过${rule.title}`, true) }
  if (!due.length && !stale && !syncNotice) return null
  return <div className="notices">
    {syncNotice && <div className="notice"><Icon name="save" /><span>{syncNotice}</span><button type="button" className="btn small" onClick={() => { go('settings'); window.setTimeout(() => document.getElementById('set-cloud')?.scrollIntoView(), 60) }}>去设置</button></div>}
    {due.map((rule) => <div className="notice" key={rule.id}><Icon name="repeat" /><span><b>{rule.title}</b>，{yuan(rule.amountCents)}，今天要记入吗？</span><button type="button" className="btn small ghost" onClick={() => void skip(rule)}>跳过</button><button type="button" className="btn small" onClick={() => void post(rule)}>入账</button></div>)}
    {stale && <div className="notice"><Icon name="save" /><span>{days === null ? '还没有备份过，数据只在这个浏览器里。' : `上次备份是 ${days} 天前。`}</span><button type="button" className="btn small" onClick={() => { go('settings'); window.setTimeout(() => document.getElementById('set-backup')?.scrollIntoView(), 60) }}>去备份</button></div>}
  </div>
}

function DayLine({ date }: { date: string }) {
  const { ix, refresh } = useApp()
  const day = ix.day(date)
  const [line, setLine] = useState(day.line)
  useEffect(() => setLine(day.line), [day.line, date])
  const save = async () => { const next = line.trim(); if (next !== day.line) { await repository.patchDay(date, { line: next }); await refresh() } }
  return <input type="text" className="dline" maxLength={80} aria-label="给这一天写一句话" placeholder="给这一天写一句话" value={line} onChange={(event) => setLine(event.target.value)} onBlur={() => void save()} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
}

function Week({ date, onPick }: { date: string; onPick: (date: string) => void }) {
  const { ix } = useApp()
  const days = Array.from({ length: 7 }, (_, index) => addDays(date, index - 6))
  const values = days.map((day) => flow(ix.txOn(day), 'expense'))
  const max = Math.max(1, ...values)
  return <div className="card">
    <div className="ch"><h3>最近七天的支出</h3><span className="num">{yuan(values.reduce((sum, value) => sum + value, 0))}</span></div>
    <div className="wk">{days.map((day, index) => <button key={day} type="button" className={day === date ? 'cur' : ''} aria-label={`${dayLabel(day)}支出 ${yuan(values[index])}`} onClick={() => onPick(day)}>
      <small className="num">{values[index] ? Math.round(values[index] / 100) : ''}</small><i style={{ height: Math.max(3, values[index] / max * 78) }} />{WEEKDAYS[weekday(day)].slice(1)}
    </button>)}</div>
  </div>
}

function Budget({ date }: { date: string }) {
  const { ix, go } = useApp()
  const month = date.slice(0, 7)
  const now = todayISO()
  const items = ix.txIn(month)
  const spent = flow(items, 'expense')
  const total = ix.budgetCents
  const length = daysInMonth(month)
  const passed = month === now.slice(0, 7) ? Number(now.slice(8)) : month < now.slice(0, 7) ? length : 0
  const left = total - spent
  const daily = left > 0 && month === now.slice(0, 7) ? left / (length - passed + 1) : 0
  const quick = total > 0 && spent / total * 100 > passed / length * 100 + 5
  const byCategory = ix.categories.filter((item) => item.monthlyBudgetCents)
    .map((item) => ({ item, used: flow(items.filter((entry) => entry.categoryId === item.id), 'expense'), budget: item.monthlyBudgetCents ?? 1 }))
    .sort((a, b) => Number(b.item.name === '餐饮') - Number(a.item.name === '餐饮') || b.used / b.budget - a.used / a.budget).slice(0, 2)
  return <div className="card">
    <h3>{Number(month.slice(5))}月预算</h3>
    {total ? <>
      <p className="num bbig">{yuan(spent)} <span className="mu">/ {yuan(total)}</span></p>
      <div className="meter" title="竖线是按日期应走到的位置"><i className={left < 0 ? 'over' : ''} style={{ width: `${Math.min(100, spent / total * 100)}%` }} />{passed > 0 && <em style={{ left: `${passed / length * 100}%` }} />}</div>
      <p className="sm">{left >= 0 ? `还剩 ${yuan(left)}${daily ? `，接下来每天大约可以花 ${yuan(daily)}` : ''}。${quick ? '比日期进度快了一些。' : '节奏正常。'}` : `已经超出 ${yuan(-left)}。`}</p>
    </> : <p className="mu">还没有定预算。<button type="button" className="link" onClick={() => go('settings')}>去设置里填一个</button></p>}
    {byCategory.length > 0 && <div className="cbl">{byCategory.map(({ item, used, budget }) => <div className="hb" key={item.id}><span>{item.name}</span><span className="t"><i style={{ width: `${Math.min(100, used / budget * 100)}%`, ...cssVars({ '--c': used > budget ? 'var(--out)' : ix.color(item.id) }) }} /></span><span className="v num">{yuan(used)}<small>/ {yuan(budget)}</small></span></div>)}</div>}
  </div>
}

export function TodayPage({ date, setDate }: { date: string; setDate: (date: string) => void }) {
  const { snapshot, ix, refresh, toast, openDay } = useApp()
  const today = todayISO()
  const isToday = date === today
  const [fresh, setFresh] = useState<string[]>([])
  const composer = useComposer(date, (saved) => { setFresh(saved.ids); if (saved.date !== date) setDate(saved.date) })
  const [otherDrafts, setOtherDrafts] = useState<string[]>([])
  useEffect(() => {
    let alive = true
    void db.drafts.where('key').startsWith('today:').filter((row) => row.key !== 'today:' + date && hasPendingEntry(row.value)).primaryKeys()
      .then((keys) => { if (alive) setOtherDrafts(keys.map((key) => key.slice(6)).reverse()) })
      .catch(() => { if (alive) toast('其他日期的草稿读取失败') })
    return () => { alive = false }
  }, [date, toast])
  const items = ix.txOn(date)
  const journals = ix.journalsOn(date)
  const echo = findHistoricalEcho(ix.journals, date)
  const demo = snapshot.meta.find((item) => item.key === 'demoMode')?.value === 'loaded'
  const setMood = async (mood: number) => { await repository.patchDay(date, { mood: mood || -1 }); await refresh() }
  const clear = async () => {
    if (!window.confirm('会清空这个浏览器里的全部记录，包括你后来自己记的。继续吗？')) return
    await repository.clearLedger(); setOtherDrafts([]); composer.reset(); await refresh(); toast('已经清空，从今天开始记', true)
  }
  return <div className="view">
    <header className="vh">
      <div><p className="sub">{date.slice(0, 4)}年，{longWeekday(date)}{isToday && '，今天'}</p><InkTitle text={dayLabel(date)} /><DayLine date={date} /></div>
      <div className="acts"><MoodPicker value={ix.moodOf(date)} onChange={(mood) => void setMood(mood)} /><Stepper unit="天" label="回到今天" showReset={!isToday} onStep={(amount) => setDate(addDays(date, amount))} onReset={() => setDate(today)} /></div>
    </header>
    {otherDrafts.length > 0 && <div className="notice"><span>其他日期还有未入账的草稿</span>
      {otherDrafts.map((day) => <button type="button" key={day} className="link" onClick={() => setDate(day)}>{day.slice(0, 4)}年{dayLabel(day)}的草稿</button>)}
    </div>}
    {isToday && <Notices />}
    <div className={`tg ${composer.draft || composer.answer ? 'drafting' : ''}`}>
      <ComposerCard c={composer} title={isToday ? '今天发生了什么？' : `补记 ${dayLabel(date)}`} />
      {composer.draft ? <DraftReview c={composer} /> : <QueryAnswer c={composer} />}
      <div className="card figs">
        <div className="fig lead"><span>这一天结余</span><Rolling cents={net(items)} /></div>
        <div className="fig"><span>收入</span><Rolling cents={flow(items, 'income')} className="in" /></div>
        <div className="fig"><span>支出</span><Rolling cents={flow(items, 'expense')} className="out" /></div>
      </div>
      <div className="card day">
        <div className="cols">
          <section><div className="sh"><h2>收支</h2><span>{items.length ? `${items.length} 笔` : ''}</span></div>
            {items.length ? <div className="rows">{items.map((item) => <TxRow key={item.id} item={item} photos fresh={fresh.includes(item.id)} />)}</div> : <Empty title="还没有账目">在上面说一段话，钱会落到这里。</Empty>}</section>
          <section><div className="sh"><h2>有意义的事</h2><span>{journals.length ? `${journals.length} 条` : ''}</span></div>
            {journals.length ? <div className="rows">{journals.map((item) => <JournalRow key={item.id} item={item} fresh={fresh.includes(item.id)} />)}</div> : <Empty title="这一天还空着">不带金额的一句话，会成为一条记事。</Empty>}</section>
        </div>
        {echo ? <button type="button" className="echo" onClick={() => openDay(echo.date)}><span className="sm mu">{echo.date.slice(5) === date.slice(5) ? '那年今日' : '往日回响'}，{echo.date.slice(0, 4) === date.slice(0, 4) ? '' : `${echo.date.slice(0, 4)}年`}{dayLabel(echo.date)}</span><span className="disp">{echo.title}</span>{echo.body !== echo.title && <span>{echo.body}</span>}<Icon name="right" /></button>
          : <p className="echo"><span className="sm mu">往日回响</span><span className="disp">写下第一条，以后会在这里遇见它。</span></p>}
      </div>
      <div className="side">{isToday && <TodaySavings />}<Week date={date} onPick={setDate} /><Budget date={date} /></div>
    </div>
    {demo && <p className="demo">现在看到的是演示数据。<button type="button" className="link" onClick={() => void clear()}>清空，从零开始</button></p>}
  </div>
}
