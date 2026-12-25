import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { AppContext, ROUTE_NAMES, ROUTES, type AppContextValue, type Layer, type Route } from './app-context'
import { FileImportDrawer } from './components/FileImportDrawer'
import { Icon, Logo, type IconName } from './components/icons'
import { Button, quiet, Tool, useGlide } from './components/kit'
import { Lightbox } from './components/photos'
import { JournalEditor, TxEditor } from './components/records'
import { ShibaoCompanion } from './components/ShibaoCompanion'
import { Toast } from './components/toast'
import { closeTopLayer, hasLayer, layerHistoryPending, navigate, Seg, setLayerLocked } from './components/ui'
import { invalidateLocalDrafts } from './components/useLocalDraft'
import { repository, snapshotEpoch, undoStack, type UndoAction } from './db/repository'
import { AUTO_BOOK_PREFS_KEY, autoBookkeepingProcessor, normalizeAutoBookPrefs, type AutoBookPrefs } from './domain/autoBookkeeping'
import { planRecurring, recurringToTransaction } from './domain/recurring/scheduler'
import { openGoals } from './domain/savings/plan'
import { lockChannel, type PinRecord } from './domain/security/pinLock'
import { cloudSync, CLOUD_SYNC_META_KEY, type CloudSyncConfig, type CloudSyncState } from './domain/sync/cloudSync'
import { subscribeSyncedPrefs } from './domain/sync/settingsSync'
import type { LedgerSnapshot } from './domain/types'
import { CalendarPage, ComposeDrawer, DayDrawer } from './features/calendar/CalendarPage'
import { InsightsPage } from './features/insights/InsightsPage'
import { ReviewPage } from './features/review/ReviewPage'
import { SavingsPage } from './features/savings/SavingsPage'
import { SettingsPage } from './features/settings/SettingsPage'
import { resetAccountFlow } from './features/settings/account-panel'
import { CommandPalette } from './features/shell/CommandPalette'
import { LockScreen } from './features/shell/LockScreen'
import { TodayPage } from './features/today/TodayPage'
import { budgetFigures } from './features/today/figures'
import { BUILD_APP_VERSION, checkForAppUpdate, dismissUpdateVersion, getDismissedUpdateVersion, getInstalledAppVersion, recordUpdateCheck, shouldAutoCheckUpdate, type UpdateCheckResult } from './lib/appUpdate'
import { AutoBookkeeping } from './lib/autoBookkeepingNative'
import { backupAlert } from './lib/backup'
import { addDays, shiftMonth, todayISO } from './lib/date'
import { getFeedbackPrefs, setFeedbackPrefs as saveFeedbackPrefs, triggerFeedback, type FeedbackPrefs } from './lib/feedback'
import { qty } from './lib/format'
import { buildIndex } from './lib/ledger'
import { resolveSkin, SKINS, useLook, type Look } from './lib/look'
import { isNativeAndroid, registerAndroidBackButton } from './lib/nativeAndroid'
import { dismissed, enqueueNotice, expireNotice, expireNoticeFeedback, feedbackMessage, type Notice } from './lib/notice'
import { readPlace } from './lib/route'
import { NARROW, settleDetail } from './lib/settingsHistory'
import { getShibaoPrefs, setShibaoPrefs as saveShibaoPrefs, type ShibaoPrefs, type ShibaoSnapshot } from './lib/shibaoState'

const CYCLE = SKINS.filter((item) => item.id !== 'auto')

export default function App() {
  const [place, setPlace] = useState(() => readPlace(location.hash))
  const route = place.page
  const [look, applyLook] = useLook()
  // 换主题时整页一起变，不让各处颜色先后跳
  const setLook = useCallback((patch: Partial<Look>) => {
    if (patch.skin === undefined) { applyLook(patch); return }
    const root = document.documentElement
    if (quiet() || !document.startViewTransition) {
      root.setAttribute('data-swap', '')
      applyLook(patch)
      requestAnimationFrame(() => root.removeAttribute('data-swap'))
      return
    }
    const clear = () => root.removeAttribute('data-swap')
    const transition = document.startViewTransition(() => {
      root.setAttribute('data-swap', '')
      flushSync(() => applyLook(patch))
    })
    transition.ready.then(clear, clear)
  }, [applyLook])
  const [snapshot, setSnapshot] = useState<LedgerSnapshot | null>(null)
  const [date, setDate] = useState(todayISO)
  const [calendarMonth, setCalendarMonth] = useState(() => todayISO().slice(0, 7))
  const [insightMonth, setInsightMonth] = useState(() => todayISO().slice(0, 7))
  const [layers, setLayers] = useState<Layer[]>([])
  const [palette, setPalette] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [locked, setLocked] = useState<boolean | null>(null)
  const lockedRef = useRef(false)
  lockedRef.current = Boolean(locked)
  const [lockVersion, setLockVersion] = useState(0)
  const [mountKey, setMountKey] = useState(0)
  const [lockReadFailed, setLockReadFailed] = useState(false)
  const [failure, setFailure] = useState('')
  const rail = useGlide<HTMLElement>()
  const bottom = useGlide<HTMLElement>()
  const [feedbackPrefs, setFeedbackPrefsState] = useState<FeedbackPrefs>(getFeedbackPrefs)
  const setFeedbackPrefs = useCallback((patch: Partial<FeedbackPrefs>) => {
    setFeedbackPrefsState(saveFeedbackPrefs(patch))
  }, [])
  const [shibaoPrefs, setShibaoPrefsState] = useState<ShibaoPrefs>(getShibaoPrefs)
  const setShibaoPrefs = useCallback((patch: Partial<ShibaoPrefs>) => {
    setShibaoPrefsState(saveShibaoPrefs(patch))
  }, [])
  const [busyActivity, setBusyActivityState] = useState<{ recognizing: boolean; importing: boolean }>({ recognizing: false, importing: false })
  const setBusyActivity = useCallback((patch: { recognizing?: boolean; importing?: boolean }) => {
    setBusyActivityState((current) => {
      const next = {
        recognizing: patch.recognizing ?? current.recognizing,
        importing: patch.importing ?? current.importing
      }
      return next.recognizing === current.recognizing && next.importing === current.importing ? current : next
    })
  }, [])
  const [syncState, setSyncState] = useState<CloudSyncState>(() => cloudSync.getState())
  const [appVersion, setAppVersion] = useState(BUILD_APP_VERSION)
  const [appBuild, setAppBuild] = useState<string | null>(null)
  const [appUpdate, setAppUpdate] = useState<UpdateCheckResult | null>(null)
  const [checkingUpdate, setCheckingUpdate] = useState(false)
  const [dismissedUpdateVersion, setDismissedUpdateVersion] = useState<string | null>(() => getDismissedUpdateVersion())
  const checkingUpdateRef = useRef(false)
  /** 哪天和云端对过账 */
  const [syncedOn, setSyncedOn] = useState('')
  const noticeId = useRef(0)
  const wipeEpoch = useRef(0)
  const knownWipeEpoch = useRef<number | null>(null)
  const mountedRef = useRef(true)
  const drainingAutoRef = useRef(false)
  const drainAgainRef = useRef(false)
  const autoBatchMapRef = useRef(new WeakMap<UndoAction, string>())
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const refresh = useCallback(async () => {
    const epoch = wipeEpoch.current
    const next = await repository.snapshot()
    if (wipeEpoch.current === epoch) setSnapshot(next)
  }, [])
  const toast = useCallback((message: string, undoable = false, automatic = false) => {
    const next: Notice = { id: ++noticeId.current, message, action: undoable ? undoStack.peek() : undefined }
    setNotice((current) => enqueueNotice(current, next, automatic))
  }, [])
  const expire = useCallback((feedbackLeft?: number) => setNotice((current) => expireNotice(current, feedbackLeft)), [])
  const expireFeedback = useCallback((id: number) => setNotice((current) => expireNoticeFeedback(current, id)), [])

  useEffect(() => {
    let prevPhase = cloudSync.getState().phase
    let prevRev = cloudSync.getState().revision
    const unsub = cloudSync.subscribe((next) => {
      setSyncState(next)
      const done = prevPhase === 'syncing' && next.phase === 'idle'
      const left = prevPhase !== 'disabled' && next.phase === 'disabled'
      const revChanged = next.revision !== null && next.revision !== prevRev
      if (done && revChanged) void triggerFeedback('syncDone')
      if (done || left || (next.revision !== null && next.revision !== prevRev)) {
        const epoch = wipeEpoch.current
        // 先读到合并后的账本，再放行补记
        void refresh().then(() => { if (done && wipeEpoch.current === epoch) setSyncedOn(todayISO()) })
      }
      prevPhase = next.phase
      prevRev = next.revision
    })
    const detach = cloudSync.attachLifecycleListeners()
    return () => { unsub(); detach() }
  }, [refresh])

  const configureNativeAutoBook = useCallback(async () => {
    try {
      const raw = await repository.getMeta<AutoBookPrefs>(AUTO_BOOK_PREFS_KEY)
      const prefs = normalizeAutoBookPrefs(raw)
      await AutoBookkeeping.configure({
        enabled: prefs.enabled,
        packages: prefs.packages,
        ignoreKeywords: prefs.ignoreKeywords
      })
    } catch {
      // 忽略原生配置失败（Web 或未授权场景）
    }
  }, [])

  const drainAutoBookkeeping = useCallback(async () => {
    if (drainingAutoRef.current) {
      drainAgainRef.current = true
      return
    }
    drainingAutoRef.current = true
    try {
      do {
        drainAgainRef.current = false
        if (!mountedRef.current) break
        const expectedEpoch = await repository.localEpoch()
        const wipe = wipeEpoch.current
        const { items } = await AutoBookkeeping.drainPending()
        if (!items.length || !mountedRef.current) continue
        try {
          const result = await autoBookkeepingProcessor.processNotifications(items, expectedEpoch)
          if (!mountedRef.current || wipeEpoch.current !== wipe) break
          if (result.posted > 0 || result.pending > 0) {
            await refresh()
            if (!mountedRef.current || wipeEpoch.current !== wipe) break
            if (result.posted > 0) {
              const latestAction = result.batchId ? undoStack.peek() : undefined
              if (latestAction && result.batchId) autoBatchMapRef.current.set(latestAction, result.batchId)
              const extra = result.pending > 0 ? `，另有 ${qty(result.pending, '条')}待确认` : ''
              toast(`自动记账已入账 ${qty(result.posted, '笔')}${extra}`, Boolean(latestAction), true)
            } else {
              toast(`有 ${qty(result.pending, '条')}自动记账待确认`, false, true)
            }
          }
          void result.enrichment.then(async () => {
            if (!mountedRef.current || wipeEpoch.current !== wipe) return
            if (await repository.localEpoch() !== expectedEpoch) return
            await refresh()
            if (result.posted > 0) cloudSync.schedule()
          }).catch((error: unknown) => {
            console.warn('[auto-bookkeeping] 后台补分类失败', error)
          })
        } catch (error) {
          console.warn('[auto-bookkeeping] 处理待入账通知失败', error)
        }
      } while (drainAgainRef.current && mountedRef.current)
    } finally {
      drainingAutoRef.current = false
    }
  }, [refresh, toast])

  useEffect(() => subscribeSyncedPrefs(() => {
    setFeedbackPrefsState(getFeedbackPrefs())
    setShibaoPrefsState(getShibaoPrefs())
    void configureNativeAutoBook()
    void refresh()
  }), [configureNativeAutoBook, refresh])

  useEffect(() => {
    repository.ensureBasics()
      .then(async () => { knownWipeEpoch.current = await repository.getLocalWipeEpoch() })
      .then(refresh)
      .then(() => {
        void configureNativeAutoBook()
        void drainAutoBookkeeping()
      })
      .then(() => cloudSync.init())
      .then(() => { if (cloudSync.getState().enabled) return refresh() })
      .catch((error: unknown) => setFailure(error instanceof Error ? error.message : '未知原因'))
  }, [configureNativeAutoBook, drainAutoBookkeeping, refresh])

  useEffect(() => {
    let alive = true
    let removeHandle: (() => Promise<void>) | undefined
    const onVisible = () => {
      if (document.visibilityState === 'visible') void drainAutoBookkeeping()
    }
    document.addEventListener('visibilitychange', onVisible)
    // 事件仅作唤醒信号，禁止直接按 event.item 入账，统一走 drainPending()
    void AutoBookkeeping.addListener('notificationReceived', () => {
      void drainAutoBookkeeping()
    }).then((handle) => {
      if (alive) removeHandle = () => handle.remove()
      else void handle.remove()
    }).catch(() => {})
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', onVisible)
      if (removeHandle) void removeHandle()
    }
  }, [drainAutoBookkeeping])

  // 设过 PIN 的话，刷新或重新打开页面也要先解锁
  const initialized = useRef(false)
  const everUnlocked = useRef(false)
  const wasLocked = useRef(false)
  const savedScroll = useRef(0)
  const posted = useRef(new Set<string>())
  const resetForWipe = useCallback(() => {
    wipeEpoch.current += 1
    everUnlocked.current = false
    savedScroll.current = 0
    posted.current.clear()
    invalidateLocalDrafts()
    resetAccountFlow()
    undoStack.clear()
    const now = todayISO()
    flushSync(() => {
      setLocked(true)
      setMountKey((key) => key + 1)
      setLayers([])
      setPalette(false)
      setNotice(null)
      setJump(undefined)
      setSyncedOn('')
      setLockReadFailed(false)
      setDate(now)
      setCalendarMonth(now.slice(0, 7))
      setInsightMonth(now.slice(0, 7))
    })
  }, [])
  const handleRemoteWipe = useCallback(async (epoch: number) => {
    knownWipeEpoch.current = epoch
    resetForWipe()
    cloudSync.forgetLocalConnection()
    window.location.reload()
  }, [resetForWipe])
  const checkMissedWipe = useCallback(async (): Promise<boolean> => {
    const latest = await repository.getLocalWipeEpoch()
    if (knownWipeEpoch.current !== null && latest > knownWipeEpoch.current) {
      await handleRemoteWipe(latest)
      return true
    }
    return false
  }, [handleRemoteWipe])
  const pin = snapshot?.meta.find((item) => item.key === 'pinAuth')?.value as PinRecord | undefined
  useEffect(() => {
    const lockFromOtherTab = ({ data }: MessageEvent) => {
      // 忘 PIN 清本机：确认本机 PIN 已清或代次递增后立即卸载旧树、重置内存并重载，和普通关闭 PIN 区分
      if (data === 'wipe') {
        void Promise.all([repository.getMeta<PinRecord | null>('pinAuth'), repository.getLocalWipeEpoch()]).then(async ([record, latest]) => {
          if (record && (knownWipeEpoch.current === null || latest <= knownWipeEpoch.current)) return
          await handleRemoteWipe(latest)
        }).catch(() => {})
        return
      }
      // 别的标签页关掉了隐私锁：数据库里确实没有了才放开这一页；若代次已递增按忘 PIN 清本机处理
      if (data === 'off') {
        void repository.getMeta<PinRecord | null>('pinAuth').then(async (record) => {
          if (record) return
          if (await checkMissedWipe()) return
          await refresh()
          setLocked(false)
          setLockReadFailed(false)
        }).catch(() => {})
        return
      }
      setLocked(true)
      setLockVersion((version) => version + 1)
      void refresh().then(() => setLockReadFailed(false), () => setLockReadFailed(true))
    }
    lockChannel?.addEventListener('message', lockFromOtherTab)
    return () => lockChannel?.removeEventListener('message', lockFromOtherTab)
  }, [refresh, handleRemoteWipe, checkMissedWipe])
  useEffect(() => {
    if (snapshot && !initialized.current) {
      initialized.current = true
      setLocked((current) => current ?? Boolean(pin))
    }
  }, [snapshot, pin])
  useLayoutEffect(() => {
    const nowLocked = Boolean(locked)
    setLayerLocked(nowLocked)
    if (locked === false) everUnlocked.current = true
    if (nowLocked && !wasLocked.current) savedScroll.current = window.scrollY
    else if (!nowLocked && wasLocked.current) window.scrollTo(0, savedScroll.current)
    wasLocked.current = nowLocked
  }, [locked])
  useEffect(() => {
    const listener = () => {
      if (document.visibilityState !== 'hidden' || !pin) return
      setLocked(true)
      // 换一张锁屏，离开前还没验完的 PIN 作废
      setLockVersion((version) => version + 1)
    }
    document.addEventListener('visibilitychange', listener)
    return () => document.removeEventListener('visibilitychange', listener)
  }, [pin])

  // 漏掉的那几期可能已在另一台设备处理过，开了云同步就等当天对过账再补
  const today = todayISO()
  const linked = (snapshot?.meta.find((item) => item.key === CLOUD_SYNC_META_KEY)?.value as CloudSyncConfig | undefined)?.enabled
  const cloud = !linked || syncedOn === today ? 'ready' : syncState.phase === 'offline' || syncState.phase === 'error' ? 'offline' : 'waiting'
  const recurring = useMemo(() => planRecurring(snapshot?.recurringRules ?? [], today, cloud), [snapshot, today, cloud])

  // 到期的固定收支自动入账，每一期每次打开只处理一次
  useEffect(() => {
    const jobs = recurring.post.flatMap(({ rule, dates }) => dates.map((day) => ({ rule, day, key: `${rule.id}:${day}` }))).filter(({ key }) => !posted.current.has(key))
    if (!jobs.length) return
    jobs.forEach(({ key }) => posted.current.add(key))
    const epoch = wipeEpoch.current
    void (async () => {
      let count = 0
      // 同一条规则要从早到晚记，不能并行
      for (const { rule, day } of jobs) {
        if (wipeEpoch.current !== epoch) return
        if (await repository.postRecurringRule(rule, recurringToTransaction(rule, day), day)) count += 1
      }
      if (wipeEpoch.current !== epoch) return
      await refresh()
      if (wipeEpoch.current !== epoch) return
      if (count) toast(`${qty(count, '条')}固定收支已自动入账`, count === 1, true)
    })()
  }, [recurring, refresh, toast])

  useEffect(() => {
    let last = readPlace(location.hash)
    // 首次渲染到开始监听之间地址可能已经变了
    setPlace(last)
    settleDetail()
    const listener = (event: HashChangeEvent) => {
      const next = readPlace(location.hash)
      setPlace(next)
      setLayers([])
      // 电脑上设置的目录和详情并排，换一项时目录不该跳走
      if (next.page !== 'settings' || last.page !== 'settings' || matchMedia(NARROW).matches) window.scrollTo(0, 0)
      last = next
      if (event.newURL === location.href) settleDetail(new URL(event.oldURL).hash)
    }
    const dismiss = () => setNotice(dismissed)
    window.addEventListener('hashchange', listener)
    window.addEventListener('folio-layer-open', dismiss)
    const unregBack = registerAndroidBackButton({
      closeTopLayer,
      isLocked: () => lockedRef.current
    })
    return () => {
      window.removeEventListener('hashchange', listener)
      window.removeEventListener('folio-layer-open', dismiss)
      unregBack()
    }
  }, [])

  const [jump, setJump] = useState<{ page: Route; id: string }>()
  const go = useCallback((next: Route, target?: string) => {
    const section = next === 'settings' ? target : undefined
    const hash = section ? `${next}/${section}` : next
    setLayers([])
    setJump(target && !section ? { page: next, id: target } : undefined)
    if (location.hash === `#${hash}`) window.scrollTo(0, 0)
    navigate(hash)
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
  const nextSkin = useCallback(() => {
    const active = resolveSkin(look.skin)
    const next = CYCLE[(CYCLE.findIndex((item) => item.id === active) + 1) % CYCLE.length]
    setLook({ skin: next.id })
    toast(look.skin === 'auto' ? `风格：${next.name}，不再跟随系统` : `风格：${next.name}`)
  }, [look.skin, setLook, toast])
  const undo = async (action: UndoAction) => {
    const epoch = wipeEpoch.current
    setNotice(null)
    const batchId = autoBatchMapRef.current.get(action)
    if (batchId) {
      autoBatchMapRef.current.delete(action)
      if (action.epoch && action.epoch !== await repository.localEpoch()) {
        await refresh()
        if (wipeEpoch.current === epoch) toast('账本已在别处更换，没能撤销')
        return
      }
      await repository.revertImportBatch(batchId)
      if (wipeEpoch.current !== epoch) return
      await refresh()
      if (wipeEpoch.current !== epoch) return
      toast('已撤销')
      return
    }
    const done = await undoStack.undo(action)
    if (wipeEpoch.current !== epoch) return
    await refresh()
    if (wipeEpoch.current !== epoch) return
    toast(done ? '已撤销' : '没撤销成，这条内容后来又变过')
  }
  const lock = useCallback(() => {
    if (pin) {
      setLocked(true)
      lockChannel?.postMessage('lock')
    }
  }, [pin])

  const checkUpdate = useCallback(async ({ silent = false }: { silent?: boolean } = {}): Promise<UpdateCheckResult> => {
    if (checkingUpdateRef.current) {
      return appUpdate ?? { status: 'no-release', currentVersion: appVersion, currentBuild: appBuild, releasesUrl: '', checkedAt: Date.now() }
    }
    checkingUpdateRef.current = true
    setCheckingUpdate(true)
    try {
      const result = await checkForAppUpdate({ currentVersion: appVersion, currentBuild: appBuild })
      setAppUpdate(result)
      recordUpdateCheck(result.checkedAt)
      if (!silent) {
        if (result.status === 'update-available') toast(`发现新版本 v${result.latest.version}`)
        else if (result.status === 'up-to-date') toast(`当前已是最新版本（v${result.currentVersion}）`)
        else if (result.status === 'no-release') toast('暂时还没有发布新版本')
        else toast(result.message)
      }
      return result
    } finally {
      checkingUpdateRef.current = false
      setCheckingUpdate(false)
    }
  }, [appBuild, appUpdate, appVersion, toast])

  const dismissUpdate = useCallback((version: string) => {
    dismissUpdateVersion(version)
    setDismissedUpdateVersion(getDismissedUpdateVersion())
  }, [])

  useEffect(() => {
    let alive = true
    let timer = 0
    void getInstalledAppVersion().then(({ version, build }) => {
      if (!alive) return
      setAppVersion(version)
      setAppBuild(build)
      if (!isNativeAndroid() || !shouldAutoCheckUpdate()) return
      timer = window.setTimeout(() => {
        if (!alive || checkingUpdateRef.current) return
        checkingUpdateRef.current = true
        setCheckingUpdate(true)
        void checkForAppUpdate({ currentVersion: version, currentBuild: build }).then((result) => {
          if (!alive) return
          if (result.status === 'update-available' || result.status === 'up-to-date') {
            setAppUpdate(result)
            recordUpdateCheck(result.checkedAt)
          }
        }).finally(() => {
          checkingUpdateRef.current = false
          if (alive) setCheckingUpdate(false)
        })
      }, 1500)
    })
    return () => { alive = false; window.clearTimeout(timer) }
  }, [])

  const ix = useMemo(() => snapshot && buildIndex(snapshot), [snapshot])
  const shibaoSnapshot = useMemo<ShibaoSnapshot>(() => {
    if (!snapshot || !ix) return {}
    const todayExpenseCount = ix.txOn(today).filter((item) => item.type === 'expense').length
    const budget = budgetFigures(ix, today.slice(0, 7), today)
    const goals = openGoals(snapshot.savingsGoals).filter((goal) => goal.targetCents > 0)
    const savingsReached = goals.some((goal) => goal.currentCents >= goal.targetCents)
    const savingsProgress = goals.length ? Math.max(...goals.map((goal) => goal.currentCents / goal.targetCents)) : undefined
    return {
      todayExpenseCount,
      noSpendDay: undefined,
      budgetProgress: budget.totalCents > 0 ? budget.spentCents / budget.totalCents : undefined,
      overBudget: budget.totalCents > 0 ? budget.leftCents < 0 : undefined,
      recognizing: busyActivity.recognizing,
      importing: busyActivity.importing,
      syncPhase: syncState.enabled ? syncState.phase : undefined,
      savingsProgress,
      savingsReached
    }
  }, [snapshot, ix, today, busyActivity, syncState.enabled, syncState.phase])
  const context = useMemo<AppContextValue | null>(() => snapshot && ix && { snapshot, ix, look, setLook, feedbackPrefs, setFeedbackPrefs, shibaoPrefs, setShibaoPrefs, setBusyActivity, refresh, toast, feedback: feedbackMessage(notice), go, openDay, open, lock, hasPin: Boolean(pin), syncState, dueRules: recurring.ask, appVersion, appBuild, appUpdate, checkingUpdate, dismissedUpdateVersion, checkUpdate, dismissUpdate }, [snapshot, ix, look, setLook, feedbackPrefs, setFeedbackPrefs, shibaoPrefs, setShibaoPrefs, setBusyActivity, refresh, toast, go, openDay, open, lock, pin, syncState, recurring, notice, appVersion, appBuild, appUpdate, checkingUpdate, dismissedUpdateVersion, checkUpdate, dismissUpdate])

  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (locked) return
      // 单选、勾选和滑块不是在打字，字母和数字键照常用；方向键留给它们自己
      const field = (event.target as HTMLElement).closest?.('input, textarea, select')
      const typing = field && !field.matches('[type=radio], [type=checkbox], [type=range]')
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); if (!hasLayer()) setPalette(true); return }
      if (typing || event.ctrlKey || event.metaKey || event.altKey || hasLayer()) return
      const step = field ? 0 : event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
      const index = ROUTES.findIndex((_, at) => event.key === String(at + 1))
      if (index >= 0) go(ROUTES[index])
      else if (event.key === '/') { event.preventDefault(); setPalette(true) }
      else if (event.key.toLowerCase() === 'n') { event.preventDefault(); write() }
      else if (event.key.toLowerCase() === 's') nextSkin()
      else if (event.key.toLowerCase() === 't') { const today = todayISO(); setCalendarMonth(today.slice(0, 7)); setInsightMonth(today.slice(0, 7)); openDay(today) }
      else if (event.key === '?') go('settings', 'keys')
      else if (step && route === 'today') setDate((current) => addDays(current, step))
      else if (step && route === 'calendar') setCalendarMonth((current) => shiftMonth(current, step))
      else if (step && route === 'insights') setInsightMonth((current) => shiftMonth(current, step))
    }
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [go, locked, nextSkin, openDay, route, write])

  if (failure) return <div className="loading" role="alert"><div className="fail-box"><h1>账本暂时打不开</h1><p className="mu">{isNativeAndroid() ? '先别清除应用数据，账本可能还在。试着重新打开应用。' : '先别清除网站数据，账本可能还在。试着重新打开页面。'}</p><Button kind="pri" onClick={() => location.reload()}>重新打开</Button><details className="sm mu"><summary>查看错误详情</summary><p>{failure}</p></details></div></div>
  if (!context || locked === null) return <div className="loading">日拾正在翻开今天</div>

  const here = (item: Route) => route === item ? 'page' as const : undefined
  const mark = (item: Route) => <Icon name={item as IconName} />
  const link = (item: Route) => <a key={item} href={`#${item}`} title={ROUTE_NAMES[item]} aria-current={here(item)}>{mark(item)}<span>{ROUTE_NAMES[item]}</span></a>
  const tab = (item: Route) => <a key={item} href={`#${item}`} aria-current={here(item)}>{mark(item)}{ROUTE_NAMES[item]}</a>
  const corner = (item: Route) => <a className="tool" href={`#${item}`} aria-label={ROUTE_NAMES[item]} aria-current={here(item)}>{mark(item)}</a>
  const slim = look.slim ? '展开侧栏' : '收起侧栏'
  const backup = backupAlert(context.snapshot, Date.now(), syncState.enabled)
  const keepMounted = !locked || everUnlocked.current
  return <AppContext.Provider value={context}>
    {keepMounted && <div key={`app-${mountKey}`} hidden={Boolean(locked)} inert={locked ? true : undefined}>
      <div className={`app ${look.slim ? 'slim' : ''}`}>
        <aside className="rail" aria-label="侧栏">
          <div className="brand"><Logo /><span className="word">日拾</span><Tool label={slim} onClick={() => setLook({ slim: !look.slim })}><Icon name="rail" /></Tool></div>
          <nav ref={rail} className="nav" aria-label="主导航">{ROUTES.map(link)}</nav>
          <div className="foot">
            <a href="#settings/backup" title={backup.label} className={backup.stale ? 'bad' : undefined}><Icon name="backup" /><span>{backup.label}</span></a>
            {pin && <button type="button" title="锁住日拾" onClick={lock}><Icon name="lock" /><span>锁住日拾</span></button>}
            <button type="button" title="搜索和命令" onClick={() => setPalette(true)}><Icon name="search" /><span>搜索</span><kbd>Ctrl K</kbd></button>
            <div title={look.skin === 'auto' ? '现在跟随系统' : undefined}><Seg label="风格" value={resolveSkin(look.skin)} options={CYCLE.map((item) => [item.id, item.name] as const)} onChange={(skin) => setLook({ skin })} /></div>
          </div>
        </aside>
        <header className="top"><div className="brand"><Logo />日拾</div><div className="acts"><Tool label="声音反馈" aria-pressed={feedbackPrefs.soundEnabled} className={feedbackPrefs.soundEnabled ? 'live' : 'muted'} onClick={() => { setFeedbackPrefs({ soundEnabled: !feedbackPrefs.soundEnabled }); void triggerFeedback('tap', { preview: true }) }}><Icon name={feedbackPrefs.soundEnabled ? 'sound' : 'soundoff'} /></Tool><Tool label="震动反馈" aria-pressed={feedbackPrefs.hapticsEnabled} className={feedbackPrefs.hapticsEnabled ? 'live' : 'muted'} onClick={() => { setFeedbackPrefs({ hapticsEnabled: !feedbackPrefs.hapticsEnabled }); void triggerFeedback('tap', { preview: true }) }}><Icon name={feedbackPrefs.hapticsEnabled ? 'haptics' : 'hapticsoff'} /></Tool><Tool label="切换风格" onClick={nextSkin}><Icon name="look" /></Tool><Tool label="搜索" onClick={() => setPalette(true)}><Icon name="search" /></Tool>{corner('savings')}{corner('settings')}</div></header>
        <main>
          {route === 'today' && <TodayPage date={date} setDate={setDate} />}
          {route === 'calendar' && <CalendarPage month={calendarMonth} setMonth={setCalendarMonth} />}
          {route === 'insights' && <InsightsPage month={insightMonth} setMonth={setInsightMonth} />}
          {route === 'review' && <ReviewPage />}
          {route === 'savings' && <SavingsPage />}
          {route === 'settings' && <SettingsPage section={place.section} />}
        </main>
        <div className="tab-fade" aria-hidden="true" />
        <nav ref={bottom} className="tab" aria-label="底部导航">{tab('today')}{tab('calendar')}<Button kind="pri" className="rec" aria-label="记一笔" onClick={write}><Icon name="plus" /></Button>{tab('insights')}{tab('review')}</nav>
      </div>
      {(route !== 'settings' || place.section === 'look') && <ShibaoCompanion snapshot={shibaoSnapshot} />}
      {layers.map((layer, index) => {
        const close = () => setLayers((current) => current.filter((item) => item !== layer))
        if (layer.kind === 'day') return <DayDrawer key={index} date={layer.date} onClose={close} />
        if (layer.kind === 'compose') return <ComposeDrawer key={index} date={layer.date} files={layer.files} onClose={close} />
        if (layer.kind === 'import') return <FileImportDrawer key={index} initialImages={layer.initialImages} onClose={close} />
        if (layer.kind === 'tx') return <TxEditor key={index} record={layer.record} onClose={close} />
        if (layer.kind === 'journal') return <JournalEditor key={index} record={layer.record} onClose={close} />
        return <Lightbox key={index} ids={layer.ids} index={layer.index} onClose={close} />
      })}
      {palette && <CommandPalette undo={() => {
        const last = undoStack.peekRecord()
        if (last) void undo(last)
        else toast('没有可以撤销的操作')
      }} onClose={() => setPalette(false)} write={write} />}
      {notice && <Toast key={`toast-${notice.id}`} notice={notice} onExpire={expire} onFeedbackExpire={expireFeedback} onUndo={(action) => void undo(action)} />}
    </div>}
    {locked && <LockScreen key={`lock-${lockVersion}`} epoch={snapshotEpoch(context.snapshot)} readFailed={lockReadFailed} refresh={refresh} onBeforeWipe={resetForWipe} onCheckWipe={checkMissedWipe} onWiped={async () => {
      knownWipeEpoch.current = await repository.getLocalWipeEpoch()
      setLockReadFailed(false)
      setLocked(false)
    }} onUnlock={() => {
      setLockReadFailed(false)
      setLocked(false)
    }} />}
  </AppContext.Provider>
}
