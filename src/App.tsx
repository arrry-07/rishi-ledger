import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AppContext, ROUTE_NAMES, ROUTES, type AppContextValue, type Layer, type Route } from './app-context'
import { Icon, Logo, type IconName } from './components/icons'
import { Lightbox } from './components/photos'
import { JournalEditor, TxEditor } from './components/records'
import { hasLayer, layerHistoryPending, navigate } from './components/ui'
import { repository, undoStack, type UndoAction } from './db/repository'
import { dueRecurringRules, recurringToTransaction } from './domain/recurring/scheduler'
import type { PinRecord } from './domain/security/pinLock'
import { cloudSync, type CloudSyncState } from './domain/sync/cloudSync'
import type { LedgerSnapshot } from './domain/types'
import { CalendarPage, ComposeDrawer, DayDrawer } from './features/calendar/CalendarPage'
import { InsightsPage } from './features/insights/InsightsPage'
import { ReviewPage } from './features/review/ReviewPage'
import { SavingsPage } from './features/savings/SavingsPage'
import { SettingsPage } from './features/settings/SettingsPage'
import { CommandPalette } from './features/shell/CommandPalette'
import { LockScreen } from './features/shell/LockScreen'
import { TodayPage } from './features/today/TodayPage'
import { addDays, shiftMonth, todayISO } from './lib/date'
import { buildIndex } from './lib/ledger'
import { SKINS, useLook } from './lib/look'

interface Notice { id: number; message: string; action?: UndoAction; after?: Notice }

const readRoute = (): Route => ROUTES.find((item) => item === location.hash.slice(1)) ?? 'today'
const CYCLE = SKINS.filter((item) => item.id !== 'auto')

export default function App() {
  const [route, setRoute] = useState<Route>(readRoute)
  const [look, setLook] = useLook()
  const [snapshot, setSnapshot] = useState<LedgerSnapshot | null>(null)
  const [date, setDate] = useState(todayISO)
  const [calendarMonth, setCalendarMonth] = useState(() => todayISO().slice(0, 7))
  const [insightMonth, setInsightMonth] = useState(() => todayISO().slice(0, 7))
  const [layers, setLayers] = useState<Layer[]>([])
  const [palette, setPalette] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const noticeRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = noticeRef.current
    if (!notice?.action || !node) return
    const position = () => {
      const review = document.querySelector('.review')
      node.classList.remove('above-review')
      if (!review) return
      const card = review.getBoundingClientRect()
      const bar = node.getBoundingClientRect()
      if (bar.top < card.bottom && bar.bottom > card.top && bar.left < card.right && bar.right > card.left) node.classList.add('above-review')
    }
    const observer = new ResizeObserver(position)
    observer.observe(document.body)
    position()
    window.addEventListener('scroll', position, true)
    return () => { observer.disconnect(); window.removeEventListener('scroll', position, true) }
  }, [notice])
  const [locked, setLocked] = useState<boolean | null>(null)
  const [failure, setFailure] = useState('')
  const [syncState, setSyncState] = useState<CloudSyncState>(() => cloudSync.getState())

  const refresh = useCallback(async () => setSnapshot(await repository.snapshot()), [])
  const toast = useCallback((message: string, undoable = false, automatic = false) => {
    const next = { id: Date.now(), message, action: undoable ? undoStack.peek() : undefined }
    setNotice((current) => automatic && current?.action?.scope === 'ledger' ? { ...current, after: next } : next)
  }, [])
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice((current) => current?.after ?? null), 5200)
    return () => window.clearTimeout(timer)
  }, [notice?.id])

  useEffect(() => {
    let prevPhase = cloudSync.getState().phase
    let prevRev = cloudSync.getState().revision
    const unsub = cloudSync.subscribe((next) => {
      setSyncState(next)
      if ((prevPhase === 'syncing' && next.phase === 'idle') || (next.revision !== null && next.revision !== prevRev)) {
        void refresh()
      }
      prevPhase = next.phase
      prevRev = next.revision
    })
    const detach = cloudSync.attachLifecycleListeners()
    return () => { unsub(); detach() }
  }, [refresh])

  useEffect(() => {
    repository.seedDemo()
      .then(() => repository.ensureBasics())
      .then(refresh)
      .then(() => cloudSync.init())
      .then(() => { if (cloudSync.getState().enabled) return refresh() })
      .catch((error: unknown) => setFailure(error instanceof Error ? error.message : '未知原因'))
  }, [refresh])

  const pin = snapshot?.meta.find((item) => item.key === 'pinAuth')?.value as PinRecord | undefined
  // 设过 PIN 的话，刷新或重新打开页面也要先解锁
  useEffect(() => { if (snapshot && locked === null) setLocked(Boolean(pin)) }, [snapshot, locked, pin])
  useEffect(() => {
    const listener = () => { if (document.visibilityState === 'hidden' && pin) setLocked(true) }
    document.addEventListener('visibilitychange', listener)
    return () => document.removeEventListener('visibilitychange', listener)
  }, [pin])

  // 到期的固定收支自动入账，每条规则每次打开只处理一次
  const posted = useRef(new Set<string>())
  useEffect(() => {
    if (!snapshot) return
    const today = todayISO()
    const due = dueRecurringRules(snapshot.recurringRules, today).filter((rule) => rule.autoPost && !posted.current.has(rule.id))
    if (!due.length) return
    due.forEach((rule) => posted.current.add(rule.id))
    void Promise.all(due.map((rule) => repository.postRecurringRule(rule, recurringToTransaction(rule, today), today))).then(refresh).then(() => toast(`${due.length} 条固定收支已自动入账`, due.length === 1, true))
  }, [snapshot, refresh, toast])

  useEffect(() => {
    const listener = () => { setRoute(readRoute()); setLayers([]); window.scrollTo(0, 0) }
    const dismiss = () => setNotice(null)
    window.addEventListener('hashchange', listener)
    window.addEventListener('folio-layer-open', dismiss)
    return () => {
      window.removeEventListener('hashchange', listener)
      window.removeEventListener('folio-layer-open', dismiss)
    }
  }, [])

  const [jump, setJump] = useState<{ page: Route; id: string }>()
  const go = useCallback((next: Route, target?: string) => {
    setLayers([])
    setJump(target ? { page: next, id: target } : undefined)
    if (location.hash === `#${next}`) window.scrollTo(0, 0)
    navigate(next)
  }, [])
  // 页面和本机草稿可能分两次挂载。只在目标就绪且弹层已关闭后操作。
  useEffect(() => {
    if (!jump || jump.page !== route || locked || palette || layers.length) return
    const reveal = () => {
      const node = document.getElementById(jump.id)
      if (!node) return false
      if (jump.id === 'cin') node.focus({ preventScroll: true })
      node.scrollIntoView({ block: jump.id === 'cin' ? 'center' : 'start' })
      setJump(undefined)
      return true
    }
    const observer = new MutationObserver(() => { if (reveal()) observer.disconnect() })
    // popstate 返回后浏览器还会恢复滚动位置，等退栈结束后的绘制帧再定位。
    let frame: number
    const settle = () => {
      if (layerHistoryPending()) { frame = requestAnimationFrame(settle); return }
      if (!reveal()) observer.observe(document.body, { childList: true, subtree: true })
    }
    frame = requestAnimationFrame(settle)
    return () => { cancelAnimationFrame(frame); observer.disconnect() }
  }, [jump, route, locked, palette, layers])
  const openDay = useCallback((next: string) => { setDate(next); go('today') }, [go])
  const open = useCallback((layer: Layer) => setLayers((current) => [...current, layer]), [])
  const write = useCallback(() => go('today', 'cin'), [go])
  const nextSkin = useCallback(() => { const next = CYCLE[(CYCLE.findIndex((item) => item.id === look.skin) + 1) % CYCLE.length]; setLook({ skin: next.id }); toast(`风格：${next.name}`) }, [look.skin, setLook, toast])
  const undo = async (action: UndoAction) => { setNotice(null); const done = await undoStack.undo(action); await refresh(); if (done) toast('已撤销') }
  const lock = useCallback(() => setLocked(Boolean(pin)), [pin])

  const ix = useMemo(() => snapshot && buildIndex(snapshot), [snapshot])
  const context = useMemo<AppContextValue | null>(() => snapshot && ix && { snapshot, ix, look, setLook, refresh, toast, feedback: notice?.action ? undefined : notice?.message, go, openDay, open, lock, hasPin: Boolean(pin), syncState }, [snapshot, ix, look, setLook, refresh, toast, go, openDay, open, lock, pin, syncState, notice])

  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (locked) return
      const typing = (event.target as HTMLElement).closest?.('input, textarea, select')
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); if (!hasLayer()) setPalette(true); return }
      if (typing || event.ctrlKey || event.metaKey || event.altKey || hasLayer()) return
      const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
      const index = ROUTES.findIndex((_, at) => event.key === String(at + 1))
      if (index >= 0) go(ROUTES[index])
      else if (event.key === '/') { event.preventDefault(); setPalette(true) }
      else if (event.key.toLowerCase() === 'n') { event.preventDefault(); write() }
      else if (event.key.toLowerCase() === 's') nextSkin()
      else if (event.key.toLowerCase() === 't') { const today = todayISO(); setCalendarMonth(today.slice(0, 7)); setInsightMonth(today.slice(0, 7)); openDay(today) }
      else if (event.key === '?') go('settings', 'set-keys')
      else if (step && route === 'today') setDate((current) => addDays(current, step))
      else if (step && route === 'calendar') setCalendarMonth((current) => shiftMonth(current, step))
      else if (step && route === 'insights') setInsightMonth((current) => shiftMonth(current, step))
    }
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [go, locked, nextSkin, openDay, route, write])

  if (failure) return <div className="loading"><p>账本没有打开：{failure}</p></div>
  if (!context || locked === null) return <div className="loading">日拾正在翻开今天</div>
  if (locked && pin) return <LockScreen record={pin} onUnlock={() => setLocked(false)} />

  const link = (item: Route) => <a key={item} href={`#${item}`} title={ROUTE_NAMES[item]} aria-current={route === item ? 'page' : undefined}><Icon name={item as IconName} /><span>{ROUTE_NAMES[item]}</span><kbd>{ROUTES.indexOf(item) + 1}</kbd></a>
  const tab = (item: Route) => <a key={item} href={`#${item}`} aria-current={route === item ? 'page' : undefined}><Icon name={item as IconName} />{ROUTE_NAMES[item]}</a>
  return <AppContext.Provider value={context}>
    <div className={`app ${look.slim ? 'slim' : ''}`}>
      <aside className="rail" aria-label="侧栏">
        <div className="brand"><Logo /><span className="word">日拾</span><button type="button" className="ib" aria-label={look.slim ? '展开侧栏' : '收起侧栏'} title={look.slim ? '展开侧栏' : '收起侧栏'} onClick={() => setLook({ slim: !look.slim })}><Icon name="rail" /></button></div>
        <nav className="nav" aria-label="主导航">{ROUTES.map(link)}</nav>
        <div className="foot">
          {pin && <button type="button" className="railbtn" title="锁住日拾" onClick={lock}><Icon name="lock" /><span>锁住日拾</span></button>}
          <button type="button" className="railbtn framed" title="搜索和命令" onClick={() => setPalette(true)}><Icon name="search" /><span>搜索和命令</span><kbd>Ctrl K</kbd></button>
          <div className="skins" role="group" aria-label="风格">{CYCLE.map((item) => <button key={item.id} type="button" aria-pressed={look.skin === item.id} onClick={() => setLook({ skin: item.id })}>{item.name}</button>)}</div>
        </div>
      </aside>
      <header className="top"><div className="brand"><Logo />日拾</div><div className="acts"><button type="button" className="ib" aria-label="切换风格" onClick={nextSkin}><Icon name="skin" /></button><button type="button" className="ib" aria-label="搜索" onClick={() => setPalette(true)}><Icon name="search" /></button><a className="ib" href="#savings" aria-label="攒钱" aria-current={route === 'savings' ? 'page' : undefined}><Icon name="savings" /></a><a className="ib" href="#settings" aria-label="设置" aria-current={route === 'settings' ? 'page' : undefined}><Icon name="settings" /></a></div></header>
      <main>
        {route === 'today' && <TodayPage date={date} setDate={setDate} />}
        {route === 'calendar' && <CalendarPage month={calendarMonth} setMonth={setCalendarMonth} />}
        {route === 'insights' && <InsightsPage month={insightMonth} setMonth={setInsightMonth} />}
        {route === 'review' && <ReviewPage />}
        {route === 'savings' && <SavingsPage />}
        {route === 'settings' && <SettingsPage />}
      </main>
      <nav className="tab" aria-label="底部导航">{tab('today')}{tab('calendar')}<button type="button" className="rec" aria-label="记一笔" onClick={write}>记</button>{tab('insights')}{tab('review')}</nav>
    </div>
    {layers.map((layer, index) => {
      const close = () => setLayers((current) => current.filter((item) => item !== layer))
      if (layer.kind === 'day') return <DayDrawer key={index} date={layer.date} onClose={close} />
      if (layer.kind === 'compose') return <ComposeDrawer key={index} date={layer.date} files={layer.files} onClose={close} />
      if (layer.kind === 'tx') return <TxEditor key={index} record={layer.record} onClose={close} />
      if (layer.kind === 'journal') return <JournalEditor key={index} record={layer.record} onClose={close} />
      return <Lightbox key={index} ids={layer.ids} index={layer.index} onClose={close} />
    })}
    {palette && <CommandPalette undo={() => {
      const last = undoStack.peekRecord()
      if (last) void undo(last)
      else toast('没有可以撤销的操作')
    }} onClose={() => setPalette(false)} write={write} />}
    {notice && <div ref={noticeRef} className="toast" role="status" key={notice.id}><span>{notice.message}</span>{notice.action && <button type="button" onClick={() => { if (notice.action) void undo(notice.action) }}>撤销</button>}</div>}
  </AppContext.Provider>
}
