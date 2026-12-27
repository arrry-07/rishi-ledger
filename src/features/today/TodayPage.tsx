import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../../app-context'
import { ComposerCard, hasPendingEntry, QueryAnswer, useComposer } from '../../components/composer'
import { Duo, Icon } from '../../components/icons'
import { Button, Card, Grow, Ink, Meter, Rows, Tool, useSlip } from '../../components/kit'
import { JournalRow, TxRow } from '../../components/records'
import { useHorizontalSwipe } from '../../components/SwipeRow'
import { ConfirmDrawer, MoodPicker, Rolling } from '../../components/ui'
import { useSaveLock } from '../../components/useLocalDraft'
import { db } from '../../db/database'
import { LedgerRuleError, repository, snapshotEpoch, snapshotSyncCode } from '../../db/repository'
import { autoBookkeepingProcessor, PAYMENT_PLATFORMS, type PendingAutoBookEntry } from '../../domain/autoBookkeeping'
import { recurringToTransaction, type DueRule } from '../../domain/recurring/scheduler'
import { findHistoricalEcho } from '../../domain/report/echoes'
import { backupAlert } from '../../lib/backup'
import { addDays, dayLabel, longWeekday, monthLabel, todayISO, WEEKDAYS, weekday } from '../../lib/date'
import { dailyQuoteOf } from '../../lib/dailyQuote'
import { listAmount, qty, wholeYuan, yuan } from '../../lib/format'
import { flow, net } from '../../lib/ledger'
import { lunarLabel, solarTerm } from '../../lib/solarTerms'
import { reason, saveZip } from '../settings/shared'
import { TodaySavings } from '../savings/SavingsPage'
import { budgetFigures, echoNote, echoTitle, pastDays, syncReminder, weekSpending } from './figures'

function Notices({ isToday, drafts, onDraft }: { isToday: boolean; drafts: string[]; onDraft: (date: string) => void }) {
  const { refresh, toast, go, syncState, dueRules, appUpdate, dismissedUpdateVersion, dismissUpdate, openUpdateDrawer } = useApp()
  const [busyRuleId, setBusyRuleId] = useState('')
  const today = todayISO()
  const due = isToday ? dueRules : []
  const sync = isToday ? syncReminder(syncState) : null
  const update = isToday && appUpdate?.status === 'update-available' && dismissedUpdateVersion !== appUpdate.latest.version
    ? appUpdate
    : null
  const post = async ({ rule, dates }: DueRule) => {
    if (busyRuleId) return
    setBusyRuleId(rule.id)
    try {
      let saved = 0
      for (const day of dates) if (await repository.postRecurringRule(rule, recurringToTransaction(rule, day), day)) saved += 1
      await refresh()
      if (saved) toast(saved > 1 ? `${rule.title}记了 ${qty(saved, '笔')}` : `${rule.title}已入账`, saved === 1)
    } finally {
      setBusyRuleId('')
    }
  }
  const skip = async ({ rule, dates }: DueRule) => {
    if (busyRuleId) return
    setBusyRuleId(rule.id)
    try {
      await repository.skipRecurringRule(rule, dates[dates.length - 1])
      await refresh()
      toast(`这次先跳过${rule.title}`, true)
    } finally {
      setBusyRuleId('')
    }
  }
  const ask = (dates: string[]) => dates.length > 1 ? `${dayLabel(dates[0])}到${dayLabel(dates[dates.length - 1])}有 ${qty(dates.length, '期')}没记，要补上吗？` : dates[0] === today ? '今天要记入吗？' : `${dayLabel(dates[0])}的还没记，要补上吗？`
  if (!due.length && !sync && !drafts.length && !update) return null
  return <Card className="notices" label="提醒">
    {update && <div className="notice"><Duo name="update" color="var(--i-plum)" /><span>{update.isMajor ? '发现重大更新 ' : '发现新版本 '}<b>v{update.latest.version}</b>，可在应用内直接下载安装</span><span className="do"><Button small onClick={() => dismissUpdate(update.latest.version)}>稍后</Button><Button small kind="pri" onClick={() => openUpdateDrawer()}>立即更新</Button></span></div>}
    {drafts.length > 0 && <div className="notice"><Duo name="write" color="var(--i-gold)" /><span>其他日期还有未入账的草稿</span><span className="do">{drafts.map((day) => <Button small key={day} onClick={() => onDraft(day)}>{day.slice(0, 4) === today.slice(0, 4) ? '' : `${day.slice(0, 4)}年`}{dayLabel(day)}的草稿</Button>)}</span></div>}
    {due.map((item) => <div className="notice" key={item.rule.id}><Duo name="repeat" color="var(--i-gold)" /><span><b>{item.rule.title}</b> {item.dates.length > 1 && '每期 '}{yuan(item.rule.amountCents)}，{ask(item.dates)}</span><span className="do"><Button small disabled={busyRuleId === item.rule.id} onClick={() => void skip(item)}>{item.dates.length > 1 ? '都跳过' : '跳过'}</Button><Button small kind="pri" disabled={busyRuleId === item.rule.id} aria-busy={busyRuleId === item.rule.id} onClick={() => void post(item)}>{busyRuleId === item.rule.id ? '处理中…' : (item.dates.length > 1 ? '都入账' : '入账')}</Button></span></div>)}
    {sync && <div className="notice"><Duo name="sync" color="var(--i-teal)" /><span>{sync}</span><span className="do"><Button small onClick={() => go('settings', 'sync')}>查看</Button></span></div>}
  </Card>
}

function DayLine({ date }: { date: string }) {
  const { ix, refresh } = useApp()
  const day = ix.day(date)
  const [line, setLine] = useState(day.line)
  useEffect(() => setLine(day.line), [day.line, date])
  const save = async () => { const next = line.trim(); if (next !== day.line) { await repository.patchDay(date, { line: next }); await refresh() } }
  return <input type="text" className="dline" maxLength={80} aria-label="给这一天写一句话" placeholder="给这一天写一句话" value={line} onChange={(event) => setLine(event.target.value)} onBlur={() => void save()} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
}

function Budget({ date }: { date: string }) {
  const { ix, go } = useApp()
  const month = date.slice(0, 7)
  const got = budgetFigures(ix, month, todayISO())
  const name = `${Number(month.slice(5))}月`
  const over = got.leftCents < 0
  if (!got.totalCents) return <Card title={`${name}预算`}><p className="mu">还没有定预算。<button type="button" className="link" onClick={() => go('settings', 'budget')}>去设置里填一个</button></p></Card>
  const days = got.daysLeft ? over ? `还有 ${qty(got.daysLeft, '天')}，预算已经用完` : `剩下 ${qty(got.daysLeft, '天')}，每天约 ${wholeYuan(got.perDayCents)}` : ''
  return <Card title={over ? `${name}超了` : got.daysLeft ? `${name}还能花` : `${name}还剩`}>
    <p className={`left ${over ? 'bad' : ''}`}><Rolling key={month} cents={Math.abs(got.leftCents)} format={wholeYuan} /></p>
    {days && <p className="mu">{days}</p>}
    <Meter value={got.spentCents / got.totalCents * 100} color={over ? 'var(--bad)' : undefined} mark={over ? undefined : got.pace} title="按日期该到的位置" />
    <p className="mu">已花 {wholeYuan(got.spentCents)}，预算 {wholeYuan(got.totalCents)}</p>
    {got.categories.slice(0, 2).map(({ item, usedCents, budgetCents }) => {
      const badge = ix.badge(item.id)
      const past = usedCents > budgetCents
      return <div className="cat" key={item.id}><Duo name={badge.icon} color={badge.color} /><span>{item.name}</span>
        {past ? <span className="bad">超了 <span className="num">{wholeYuan(usedCents - budgetCents)}</span></span> : <span className="num">{wholeYuan(usedCents)} <span className="mu">/ {wholeYuan(budgetCents)}</span></span>}
        <Meter thin value={usedCents / budgetCents * 100} color={past ? 'var(--bad)' : badge.color} /></div>
    })}
  </Card>
}

function Week({ date, onPick }: { date: string; onPick: (date: string) => void }) {
  const { ix } = useApp()
  const days = weekSpending(ix, date)
  const total = days.reduce((sum, item) => sum + item.cents, 0)
  const top = Math.max(1, ...days.map((item) => item.cents))
  return <Card title="最近七天" extra={<span className="num">{wholeYuan(total)}</span>}>
    <div className={`wk ${total === 0 ? 'is-zero' : ''}`}>{days.map((item) => <button key={item.date} type="button" className={item.date === date ? 'cur' : item.cents ? '' : 'z'} aria-label={`${dayLabel(item.date)}支出 ${yuan(item.cents)}`} title={`${WEEKDAYS[weekday(item.date)]}，${item.cents ? yuan(item.cents) : '没有花钱'}`} onClick={() => onPick(item.date)}>
      {item.cents ? Math.round(item.cents / 100) : ''}<i style={{ height: item.cents ? Math.max(3, item.cents / top * 72) : 3 }} />{WEEKDAYS[weekday(item.date)].slice(1)}
    </button>)}</div>
    {total === 0 && <p className="wk-empty-hint">记下第一笔，七天支出脉络会在这里展开</p>}
  </Card>
}

function Echo({ date }: { date: string }) {
  const { ix, openDay } = useApp()
  const echo = findHistoricalEcho(ix.journals, date)
  if (!echo) return null
  return <Card className="echo" title={echoTitle(echo, date)}><button type="button" title="翻到那一天" onClick={() => openDay(echo.date)}><b>{echo.title}</b><span>{echoNote(echo, date)}</span></button></Card>
}

function DailyQuote({ date }: { date: string }) {
  const [offset, setOffset] = useState(0)
  useEffect(() => setOffset(0), [date])
  const quote = dailyQuoteOf(date, offset)
  return <Card className="quote" title="今日一句" extra={<button type="button" className="quote-next" onClick={() => setOffset((n) => n + 1)}>换一句</button>}>
    <p className="quote-text">{quote}</p>
  </Card>
}

const NEAR = 6
function Past({ date, onPick }: { date: string; onPick: (date: string) => void }) {
  const { ix } = useApp()
  const [limit, setLimit] = useState(NEAR)
  const { days, more } = pastDays(ix, date, limit)
  if (!days.length) return null
  const groups: Array<{ month: string; items: typeof days }> = []
  for (const item of days) {
    const month = item.date.slice(0, 7)
    const last = groups.at(-1)
    if (last && last.month === month) last.items.push(item)
    else groups.push({ month, items: [item] })
  }
  return <Card className="list past" title="近期每日明细" extra={<span className="mu sm">按日期分组 · 点击查看当天全部</span>}>
    <div className="past-groups">
      {groups.map((group) => <section key={group.month} className="past-month">
        <h3 className="past-month-head">{monthLabel(group.month)}</h3>
        <div className="rows">{group.items.map((item) => {
          const dayTx = ix.txOn(item.date)
          const previewNotes = dayTx.slice(0, 2).map((tx) => tx.note).filter(Boolean)
          const sources = [...new Set(dayTx.map((tx) => ix.account(tx.accountId)?.name).filter(Boolean))]
          return <button type="button" key={item.date} className={`tx past-day ${item.empty ? 'off' : ''}`} onClick={() => onPick(item.date)}>
            <span className="past-date-col">
              <span className="d">{Number(item.date.slice(5, 7))}/{Number(item.date.slice(8))}</span>
              <span className="past-wk">{WEEKDAYS[weekday(item.date)]}</span>
            </span>
            <span className="past-body">
              <span className="past-title-line">
                <span className={`nt ${item.own ? 'own' : ''}`}>{item.title}</span>
                {item.txCount > 0 && <span className="past-count">{qty(item.txCount, '笔')}</span>}
              </span>
              <span className="meta past-meta">
                {item.empty
                  ? `${dayLabel(item.date)} · 暂无记录`
                  : [
                      previewNotes.length > 1 ? previewNotes.join(' / ') + (item.txCount > 2 ? ` 等 ${qty(item.txCount, '笔')}` : '') : (item.note || `${dayLabel(item.date)}`),
                      sources.length ? sources.join(' · ') : '',
                      item.transferCount > 0 ? `含 ${qty(item.transferCount, '笔')}转账` : ''
                    ].filter(Boolean).join(' · ')}
              </span>
            </span>
            {item.empty ? <span className="add">补一条</span> : <span className="past-amts">
              {item.expenseCents > 0 && <span className="amt">{listAmount(item.expenseCents)}</span>}
              {item.incomeCents > 0 && <span className="amt in">{listAmount(item.incomeCents, true)}</span>}
              {!item.expenseCents && !item.incomeCents && <span className="mu sm">转账</span>}
            </span>}
          </button>
        })}</div>
      </section>)}
    </div>
    {more && <button type="button" className="more" onClick={() => setLimit(limit + 10)}>再往前翻更多日期</button>}
  </Card>
}

function platformName(platformId: string): string {
  return Object.values(PAYMENT_PLATFORMS).find((item) => item.id === platformId)?.name ?? platformId
}

function AutoBookPendingCard() {
  const { snapshot, refresh, toast } = useApp()
  const [items, setItems] = useState<PendingAutoBookEntry[]>([])
  const [busyId, setBusyId] = useState<string | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => {
    let alive = true
    void autoBookkeepingProcessor.getPending().then((list) => {
      if (alive) setItems(list)
    }).catch(() => {})
    return () => { alive = false }
  }, [snapshot])

  if (!items.length) return null

  const approve = async (item: PendingAutoBookEntry) => {
    if (busyId) return
    const expectedEpoch = snapshotEpoch(snapshot)
    setBusyId(item.id)
    setErrors((prev) => {
      if (!(item.id in prev)) return prev
      const next = { ...prev }
      delete next[item.id]
      return next
    })
    try {
      const tx = await autoBookkeepingProcessor.approvePending(item.id, expectedEpoch)
      const latest = await autoBookkeepingProcessor.getPending()
      if (!mountedRef.current) return
      setItems(latest)
      if (tx) {
        await refresh()
        toast('已确认入账', true)
      } else if (latest.some((row) => row.id === item.id)) {
        const msg = `缺少对应账户（${item.accountName}）或分类（${item.categoryName || '未分类'}），已保留该项，请先去设置补充`
        setErrors((prev) => ({ ...prev, [item.id]: msg }))
        toast(msg)
      } else {
        await refresh()
        toast('已存在相同账目，已跳过重复项')
      }
    } catch (error) {
      if (!mountedRef.current) return
      if (error instanceof LedgerRuleError && error.code === 'stale_epoch') {
        await refresh()
        const latest = await autoBookkeepingProcessor.getPending().catch(() => [])
        if (mountedRef.current) {
          setItems(latest)
          setErrors({})
          toast('账本已在别处更换，请刷新后重试')
        }
        return
      }
      const msg = error instanceof Error ? error.message : '确认入账失败，已保留该项'
      setErrors((prev) => ({ ...prev, [item.id]: msg }))
      toast(msg)
    } finally {
      if (mountedRef.current) setBusyId(null)
    }
  }

  const dismiss = async (item: PendingAutoBookEntry) => {
    if (busyId) return
    const expectedEpoch = snapshotEpoch(snapshot)
    setBusyId(item.id)
    try {
      await autoBookkeepingProcessor.dismissPending(item.id, expectedEpoch)
      const latest = await autoBookkeepingProcessor.getPending()
      if (!mountedRef.current) return
      setItems(latest)
      setErrors((prev) => {
        if (!(item.id in prev)) return prev
        const next = { ...prev }
        delete next[item.id]
        return next
      })
      await refresh()
      toast('已忽略该条待确认通知')
    } catch (error) {
      if (!mountedRef.current) return
      if (error instanceof LedgerRuleError && error.code === 'stale_epoch') {
        await refresh()
        const latest = await autoBookkeepingProcessor.getPending().catch(() => [])
        if (mountedRef.current) {
          setItems(latest)
          setErrors({})
          toast('账本已在别处更换，请刷新后重试')
        }
        return
      }
      toast(error instanceof Error ? error.message : '忽略失败，请重试')
    } finally {
      if (mountedRef.current) setBusyId(null)
    }
  }

  return <Card className="autobook-queue" title="待确认自动记账" extra={<span className="mu sm">{qty(items.length, '条')}</span>}>
    <div className="abq-list">
      {items.map((item) => {
        const busy = busyId === item.id
        const err = errors[item.id]
        const title = item.merchant || item.rawSummary || '未识别商户'
        return <div className="abq-item" key={item.id}>
          <div className="abq-main">
            <div className="abq-top">
              <span className="abq-tag">{platformName(item.platform)}</span>
              <b className="abq-merchant">{title}</b>
              <span className={`abq-amt num ${item.type === 'income' ? 'in' : ''}`}>
                {item.type === 'income' ? '+' : '-'}{yuan(item.amountCents)}
              </span>
            </div>
            <p className="abq-meta mu sm">
              {item.date} {item.time} · {item.accountName} · {item.categoryName || '未分类'}
            </p>
            {err && <p className="abq-err msg bad" role="alert">{err}</p>}
          </div>
          <div className="abq-actions">
            <Button small disabled={busy} onClick={() => void dismiss(item)}>忽略</Button>
            <Button small kind="pri" disabled={busy} onClick={() => void approve(item)}>确认入账</Button>
          </div>
        </div>
      })}
    </div>
  </Card>
}

export function TodayPage({ date, setDate }: { date: string; setDate: (date: string) => void }) {
  const { snapshot, ix, refresh, toast, go, syncState } = useApp()
  const today = todayISO()
  const isToday = date === today
  const backup = isToday ? backupAlert(snapshot, Date.now(), syncState.enabled).message : null
  const [fresh, setFresh] = useState<string[]>([])
  const composer = useComposer(date, (saved) => { setFresh(saved.ids); if (saved.date !== date) setDate(saved.date) })
  const [otherDrafts, setOtherDrafts] = useState<string[]>([])
  useEffect(() => {
    let alive = true
    void db.drafts.where('key').startsWith('today:').filter((row) => row.key !== 'today:' + date && hasPendingEntry(row.value)).primaryKeys()
      .then((keys) => { if (alive) setOtherDrafts(keys.map((key) => key.slice(6)).reverse()) })
      .catch(() => { if (alive) toast('其他日期的草稿读取失败') })
    return () => { alive = false }
  }, [date, snapshot, toast])
  const page = useSlip<HTMLDivElement>(date)
  const swipe = useHorizontalSwipe({
    onPrev: () => setDate(addDays(date, -1)),
    onNext: () => setDate(addDays(date, 1))
  })
  const back = useRef<HTMLButtonElement>(null)
  /** 从页面下方或「回到今天」换日期：回到页首，焦点落在箭头上，接着按就能继续翻。 */
  const turn = (next: string) => { setDate(next); window.scrollTo(0, 0); back.current?.focus({ preventScroll: true }) }
  const items = ix.txOn(date)
  const journals = ix.journalsOn(date)
  const spent = flow(items, 'expense')
  const income = flow(items, 'income')
  const left = net(items)
  const lunar = lunarLabel(date)
  const term = solarTerm(date)
  const [confirmClear, setConfirmClear] = useState<{ epoch: string; syncCode: string | null } | null>(null)
  const [exporting, setExporting] = useState(false)
  const { saving: clearing, run: runClearLock } = useSaveLock()
  const busy = exporting || clearing
  const demo = snapshot.meta.find((item) => item.key === 'demoMode')?.value === 'loaded'
  const setMood = async (mood: number) => { await repository.patchDay(date, { mood: mood || -1 }); await refresh() }
  const handleStaleClear = async () => {
    setConfirmClear(null)
    await composer.reset()
    await refresh()
    toast('账本已在别处更换，已刷新当前内容，请确认后再操作')
  }
  const runClear = () => {
    if (exporting || !confirmClear) return
    const target = confirmClear
    void runClearLock(async () => {
      try {
        await repository.clearLedger({ expectedEpoch: target.epoch, expectedSyncCode: target.syncCode })
      } catch (error) {
        if (error instanceof LedgerRuleError && error.code === 'stale_epoch') {
          await handleStaleClear()
          return
        }
        throw error
      }
      await composer.reset()
      setConfirmClear(null)
      setOtherDrafts([])
      await refresh()
      toast('已经清空，从今天开始记', true)
    })
  }
  const clear = () => setConfirmClear({ epoch: snapshotEpoch(snapshot), syncCode: snapshotSyncCode(snapshot) })
  const exportZip = async () => {
    if (busy) return
    const expectedEpoch = confirmClear?.epoch ?? snapshotEpoch(snapshot)
    setExporting(true)
    try {
      const saved = await saveZip({ expectedEpoch })
      if (!saved) { await handleStaleClear(); return }
      await refresh()
      toast('ZIP 已导出，图片在里面')
    } catch (error) {
      if (error instanceof LedgerRuleError && error.code === 'stale_epoch') { await handleStaleClear(); return }
      toast(reason(error, 'ZIP 没有导出来'))
    } finally { setExporting(false) }
  }
  return <div className="view today" ref={page} {...swipe}>
    <div className="feed">
      {demo && <p className="demo"><span>这是演示数据，不是你的账。</span><button type="button" onClick={clear}>清空，从零开始</button></p>}
      <header className="head">
        <div className="bigday" aria-hidden="true" data-slip><Ink text={String(Number(date.slice(8)))} /></div>
        <div className="when" data-slip><h1 aria-label={`${dayLabel(date)}，${longWeekday(date)}`}><Ink text={longWeekday(date)} from={2} /></h1><p className="on"><span>{monthLabel(date.slice(0, 7))}　</span>{lunar}{term && <b>{term}</b>}</p></div>
        <div className="step"><button type="button" className={`pill ${isToday ? 'off' : ''}`} onClick={() => turn(today)}>回到今天</button><Tool ref={back} label="前一天" onClick={() => setDate(addDays(date, -1))}><Icon name="left" /></Tool><Tool label="后一天" onClick={() => setDate(addDays(date, 1))}><Icon name="right" /></Tool></div>
        <DayLine date={date} />
        <MoodPicker value={ix.moodOf(date)} onChange={(mood) => void setMood(mood)} />
      </header>
      <Notices isToday={isToday} drafts={otherDrafts} onDraft={setDate} />
      <ComposerCard c={composer} placeholder={`${isToday ? '今天' : '这一天'}花了什么、遇到什么，写在一起就行。也可以问：本月餐饮花了多少`} />
      <QueryAnswer c={composer} />
      <AutoBookPendingCard />
      <Rows scope={date} className="day" data-slip>
        {journals.length > 0 && <Grow id="notes"><Card className="list" title="记事"><Rows scope={date} className="rows">{journals.map((item) => <Grow key={item.id} id={item.id}><JournalRow item={item} fresh={fresh.includes(item.id)} /></Grow>)}</Rows></Card></Grow>}
        <Card className="list" title={`${date.slice(0, 4) === today.slice(0, 4) ? '' : `${date.slice(0, 4)}年`}${dayLabel(date)}的账${isToday ? ' · 今天' : ''}`} extra={items.length > 0 && <span className="day-head-sum"><span className="mu sm">{qty(items.length, '笔')}</span>{income > 0 && <span className="num in day-head-in">+¥{listAmount(income)}</span>}{spent > 0 ? <Rolling key={date} cents={spent} className="spent" format={(cents) => `¥${listAmount(cents)}`} /> : income === 0 ? <span className="mu sm">内部划转</span> : null}</span>}>
          <Rows scope={date} className="rows">
            {items.map((item) => <Grow key={item.id} id={item.id}><TxRow item={item} photos fresh={fresh.includes(item.id)} /></Grow>)}
            {!items.length && <Grow id="none"><div className="empty-ledger">
              <p className="none">没有记账。想起来了，写在上面就能补。</p>
              {isToday && !composer.input && composer.mode === 'natural' && <div className="quick-examples">
                <span>试试一句：</span>
                {['午饭 28', '咖啡 18', '地铁 5'].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    className="quick-chip"
                    onClick={() => {
                      composer.setInput(sample)
                      document.getElementById('cin')?.focus()
                    }}
                  >{sample}</button>
                ))}
              </div>}
            </div></Grow>}
          </Rows>
          {income > 0 && <div className="sum"><span>收入<b className="in">{listAmount(income, true)}</b></span><span>结余<b className={`net ${left > 0 ? 'in' : ''}`}>{listAmount(left, true)}</b></span></div>}
        </Card>
      </Rows>
      {backup && <Card className="notices" label="备份提醒"><div className="notice"><Duo name="backup" color="var(--bad)" /><span>{backup}</span><span className="do"><Button small onClick={() => go('settings', 'backup')}>去备份</Button></span></div></Card>}
    </div>
    <aside className="sidecol" aria-label={`${Number(date.slice(5, 7))}月`}><Budget date={date} /><Week date={date} onPick={setDate} /><TodaySavings /><Echo date={date} /><DailyQuote date={date} /></aside>
    <Past key={date} date={date} onPick={turn} />
    {confirmClear && <ConfirmDrawer title={`清空这台上的 ${qty(ix.tx.length, '笔账')}、${qty(ix.journals.length, '条记事')}？`} body={<p className="mu">除了演示数据，也会清空你自己记的全部记录、图片、个人设置和未入账草稿。账目、记事和图片 15 秒内可以撤销，建议先导出 ZIP；未入账草稿不在 ZIP 和撤销范围内。</p>} confirmLabel="清空这台" busy={busy} onExport={() => void exportZip()} onConfirm={runClear} onClose={() => { if (!busy) setConfirmClear(null) }} />}
  </div>
}
