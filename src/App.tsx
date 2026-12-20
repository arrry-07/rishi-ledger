import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownLeft, ArrowLeft, ArrowRight, ArrowRightLeft, ArrowUpRight, BarChart3, Bell, BookOpen, CalendarDays,
  Check, ChevronLeft, ChevronRight, CircleHelp, Cloud, Command, Copy, Download, FileArchive, FileJson, ImagePlus,
  KeyRound, Lock, Menu, Mic, Moon, MoreHorizontal, PanelLeft, Paperclip, Plus, RotateCcw, Search, Send, Settings2,
  ScanLine, Shield, Sparkles, Sun, Tag, Trash2, Upload, Users, Wallet, X, Zap
} from 'lucide-react'
import type { ReactNode } from 'react'
import { parseWithAIFallback, polishReportClosing, testAIConnection, type AIConfig } from './domain/nlp/aiAdapter'
import type { JournalDraft, ParseResult, TransactionDraft } from './domain/nlp/types'
import { parseNaturalLanguage } from './domain/nlp/localParser'
import { queryTransactions, type QueryResult } from './domain/nlp/queryEngine'
import { aggregateReport, markdownReport, type ReportSummary } from './domain/report/aggregator'
import { findHistoricalEcho } from './domain/report/echoes'
import { renderReportPoster } from './domain/report/posterRenderer'
import { TrendChart, DonutChart, CompareChart, type CompareItem, type SeriesPoint } from './features/insights/ChartPrimitives'
import { formatCents, formatSignedCents, monthKey, netWorthCents, sumCents, toCents, transactionNetCents } from './domain/money'
import type { Account, Category, JournalEntry, LedgerSnapshot, MediaAsset, RecurringRule, SavingsGoal, Transaction } from './domain/types'
import { compressImage } from './domain/media/imageCompressor'
import { deduplicateTransactions, type ImportedTransaction } from './domain/csv/deduplicator'
import { parseAlipayCsv } from './domain/csv/alipayParser'
import { parseWechatCsv } from './domain/csv/wechatParser'
import { bindDirectoryAndSync, supportsDirectorySync } from './domain/sync/fileSystemSync'
import { decodeQrChunksWithPassword, encodeQrChunksWithPassword, parseQrPayloads, qrDataUrl, type QrChunk } from './domain/sync/qrTransfer'
import { startQrCamera } from './domain/sync/qrCamera'
import { hashPin, verifyPin, type PinRecord } from './domain/security/pinLock'
import { dueRecurringRules, recurringToTransaction } from './domain/recurring/scheduler'
import { repository, undoStack } from './db/repository'

type View = 'today' | 'calendar' | 'insights' | 'chronicle'
type Theme = 'paper' | 'charcoal'

interface SpeechResultEvent { results: ArrayLike<ArrayLike<{ transcript: string }>> }
interface SpeechRecognitionLike {
  lang: string
  start: () => void
  onresult: ((event: SpeechResultEvent) => void) | null
  onend: (() => void) | null
  onerror: (() => void) | null
}
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike

const VIEW_LABELS: Record<View, string> = { today: '今日', calendar: '月历', insights: '洞察', chronicle: '回顾' }

function todayISO(): string {
  const now = new Date()
  const offset = now.getTimezoneOffset() * 60_000
  return new Date(now.getTime() - offset).toISOString().slice(0, 10)
}

function dateFromISO(value: string): Date { return new Date(`${value}T12:00:00`) }

function addDays(value: string, amount: number): string {
  const date = dateFromISO(value)
  date.setDate(date.getDate() + amount)
  const offset = date.getTimezoneOffset() * 60_000
  return new Date(date.getTime() - offset).toISOString().slice(0, 10)
}

function formatChineseDate(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }).format(dateFromISO(value))
}

function formatMonth(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long' }).format(dateFromISO(`${value}-01`))
}

function uid(prefix: string): string { return `${prefix}-${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}` }

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function iconForType(type: Transaction['type']) {
  if (type === 'income') return ArrowDownLeft
  if (type === 'transfer') return ArrowRightLeft
  return ArrowUpRight
}

function categoryFor(categories: Category[], name: string, flow: 'expense' | 'income' = 'expense'): Category {
  return categories.find((item) => item.name === name) ?? categories.find((item) => item.name === (flow === 'income' ? '其他收入' : '其他') && !item.deletedAt) ?? categories.find((item) => item.flow === flow && !item.deletedAt) ?? categories[0]
}

function accountFor(accounts: Account[], name: string): Account {
  return accounts.find((item) => item.name === name) ?? ['微信', '支付宝', '银行卡', '现金'].map((preferred) => accounts.find((item) => item.name === preferred && !item.deletedAt)).find(Boolean) ?? accounts.find((item) => !item.deletedAt) ?? accounts[0]
}

function draftSource(source: ParseResult['source']): Transaction['source'] { return source === 'ai' ? 'nlp_ai' : 'nlp_local' }

function buildRecordsFromDraft(result: ParseResult, snapshot: LedgerSnapshot): { transactions: Transaction[]; journals: JournalEntry[] } {
  const now = Date.now()
  const journalIds = result.journals.map(() => uid('journal'))
  const transactions = result.transactions.map((draft, index) => {
    const category = categoryFor(snapshot.categories, draft.category, draft.type === 'income' ? 'income' : 'expense')
    const account = accountFor(snapshot.accounts, draft.account)
    const journalId = draft.linkedJournalIndex === undefined ? undefined : journalIds[draft.linkedJournalIndex]
    return {
      id: draft.id || uid('tx'),
      date: draft.date,
      time: draft.time,
      type: draft.type,
      amountCents: Math.max(1, Math.round(draft.amountCents)),
      categoryId: category?.id ?? snapshot.categories[0]?.id ?? '',
      accountId: account?.id ?? snapshot.accounts[0]?.id ?? '',
      targetAccountId: draft.targetAccount ? accountFor(snapshot.accounts, draft.targetAccount).id : undefined,
      note: draft.note,
      tags: draft.tags,
      worthy: draft.worthy,
      linkedJournalId: journalId,
      source: draftSource(result.source),
      updatedAt: now + index,
      deletedAt: null
    } satisfies Transaction
  })
  const journals = result.journals.map((draft, index) => {
    const linkedTxIds = draft.linkedTransactionIndexes.map((txIndex) => transactions[txIndex]?.id).filter((id): id is string => Boolean(id))
    return {
      id: journalIds[index],
      date: draft.date,
      title: draft.title,
      body: draft.body,
      mood: draft.mood,
      tags: draft.tags,
      assetIds: [],
      linkedTxIds,
      highlight: draft.highlight,
      updatedAt: now + 100 + index,
      deletedAt: null
    } satisfies JournalEntry
  })
  return { transactions, journals }
}

interface ToastState { message: string; undoable: boolean }

function BrandMark() { return <div className="brand-mark" aria-hidden="true"><Sparkles /></div> }

function Layout({ view, setView, theme, setTheme, collapsed, setCollapsed, openVault, children, onLock }: {
  view: View
  setView: (view: View) => void
  theme: Theme
  setTheme: (theme: Theme) => void
  collapsed: boolean
  setCollapsed: (collapsed: boolean) => void
  openVault: () => void
  onLock: () => void
  children: ReactNode
}) {
  const navItems: Array<{ id: View; icon: typeof Wallet }> = [
    { id: 'today', icon: Wallet }, { id: 'calendar', icon: CalendarDays }, { id: 'insights', icon: BarChart3 }, { id: 'chronicle', icon: BookOpen }
  ]
  return <div className="app-shell">
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`}>
      <div className="brand-row"><div style={{ display: 'flex', alignItems: 'center', gap: 9 }}><BrandMark /><span className="brand-word">拾日</span></div><button className="icon-button" aria-label="折叠侧栏" onClick={() => setCollapsed(!collapsed)}><PanelLeft /></button></div>
      <nav className="nav-section" aria-label="主导航">{navItems.map(({ id, icon: Icon }) => <button key={id} className={`nav-item ${view === id ? 'active' : ''}`} onClick={() => setView(id)} title={VIEW_LABELS[id]}><Icon /><span>{VIEW_LABELS[id]}</span></button>)}</nav>
      <div className="sidebar-spacer" />
      <div className="sidebar-footer">
        <button className="nav-item vault-link" onClick={openVault} title="保险箱"><Shield /><span>保险箱</span></button>
        <button className="nav-item" onClick={onLock} title="立即上锁"><Lock /><span>锁住拾日</span></button>
        <button className="nav-item" onClick={() => setTheme(theme === 'paper' ? 'charcoal' : 'paper')} title="切换主题">{theme === 'paper' ? <Moon /> : <Sun />}<span>{theme === 'paper' ? '炭墨主题' : '暖纸主题'}</span></button>
      </div>
      <div className="bottom-note">本地优先 · 数据留在设备里</div>
    </aside>
    <section className="main-shell">
      <header className="topbar"><div className="mobile-brand"><BrandMark /><span>拾日</span></div><div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><span className="topbar-meta">{theme === 'paper' ? '暖纸' : '炭墨'} · {new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric' }).format(new Date())}</span><button className="icon-button" aria-label="切换主题" onClick={() => setTheme(theme === 'paper' ? 'charcoal' : 'paper')}>{theme === 'paper' ? <Moon /> : <Sun />}</button><button className="icon-button" aria-label="打开保险箱" onClick={openVault}><Shield /></button></div></header>
      <main className="main-content">{children}</main>
    </section>
  </div>
}

function TodayPage({ snapshot, onRefresh, toast, setToast, openVault }: { snapshot: LedgerSnapshot; onRefresh: () => Promise<void>; toast: (message: string, undoable?: boolean) => void; setToast: (value: ToastState | null) => void; openVault: () => void }) {
  const today = todayISO()
  const [mode, setMode] = useState<'natural' | 'manual'>('natural')
  const [input, setInput] = useState('')
  const [parsing, setParsing] = useState(false)
  const [draft, setDraft] = useState<ParseResult | null>(null)
  const [query, setQuery] = useState<QueryResult | null>(null)
  const [manual, setManual] = useState({ type: 'expense' as 'expense' | 'income', amount: '', category: '', account: '', note: '', date: today, worthy: false })
  const [listening, setListening] = useState(false)
  const switchMode = (next: 'natural' | 'manual') => { setMode(next); setDraft(null); setQuery(null); setInput('') }
  const liveTransactions = useMemo(() => snapshot.transactions.filter((item) => !item.deletedAt), [snapshot.transactions])
  const liveJournals = useMemo(() => snapshot.journalEntries.filter((item) => !item.deletedAt), [snapshot.journalEntries])
  const todayTransactions = liveTransactions.filter((item) => item.date === today).sort((a, b) => b.time.localeCompare(a.time))
  const todayJournals = liveJournals.filter((item) => item.date === today).sort((a, b) => b.updatedAt - a.updatedAt)
  const dueRules = useMemo(() => dueRecurringRules(snapshot.recurringRules, today).filter((rule) => !rule.autoPost), [snapshot.recurringRules, today])
  const autoPosted = useRef(new Set<string>())
  const todayIncome = sumCents(todayTransactions.filter((item) => item.type === 'income').map((item) => item.amountCents))
  const todayExpense = sumCents(todayTransactions.filter((item) => item.type === 'expense').map((item) => item.amountCents))
  const monthExpense = sumCents(liveTransactions.filter((item) => item.type === 'expense' && monthKey(item.date) === monthKey(today)).map((item) => item.amountCents))
  const foodCategory = snapshot.categories.find((item) => item.name === '餐饮')
  const foodSpent = foodCategory ? sumCents(liveTransactions.filter((item) => item.categoryId === foodCategory.id && item.type === 'expense' && monthKey(item.date) === monthKey(today)).map((item) => item.amountCents)) : 0
  const foodBudget = foodCategory?.monthlyBudgetCents ?? 90000
  const lastBackupAt = snapshot.meta.find((item) => item.key === 'lastBackupAt')?.value
  const backupStale = typeof lastBackupAt !== 'number' || Date.now() - lastBackupAt > 7 * 86_400_000

  const parseInput = async () => {
    if (!input.trim()) return
    setParsing(true)
    const config = await repository.getMeta<AIConfig>('aiConfig')
    const result = await parseWithAIFallback(input, config, { date: today, accounts: snapshot.accounts.filter((item) => !item.deletedAt).map((item) => item.name), categories: snapshot.categories.filter((item) => !item.deletedAt).map((item) => item.name) })
    setDraft(result.result)
    setQuery(result.result.kind === 'query' && result.result.query ? queryTransactions(liveTransactions, result.result.query, snapshot.categories, snapshot.accounts) : null)
    if (result.error) setToast({ message: `本地规则已接手：${result.error}`, undoable: false })
    setParsing(false)
  }

  const startVoice = () => {
    const speechWindow = window as Window & { SpeechRecognition?: SpeechRecognitionConstructor; webkitSpeechRecognition?: SpeechRecognitionConstructor }
    const SpeechConstructor = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition
    if (!SpeechConstructor) { setToast({ message: '当前浏览器没有语音识别，仍可使用系统键盘语音', undoable: false }); return }
    const recognition = new SpeechConstructor()
    recognition.lang = 'zh-CN'
    setListening(true)
    recognition.onresult = (event) => { const transcript = event.results[0]?.[0]?.transcript; if (transcript) setInput((current) => `${current}${current ? '，' : ''}${transcript}`) }
    recognition.onend = () => setListening(false)
    recognition.onerror = () => { setListening(false); setToast({ message: '语音识别没有完成，请再试一次', undoable: false }) }
    recognition.start()
  }

  const saveDraft = async () => {
    if (!draft || draft.kind !== 'entry') return
    const records = buildRecordsFromDraft(draft, snapshot)
    if (!records.transactions.length && !records.journals.length) return
    await repository.putBatch(records.transactions, records.journals, uid('batch'))
    await onRefresh()
    setInput('')
    setDraft(null)
    setQuery(null)
    toast(`${records.transactions.length + records.journals.length} 条记录已写入`, true)
  }

  const saveManual = async () => {
    const amount = Number(manual.amount)
    if (!Number.isFinite(amount) || amount <= 0) { setToast({ message: '先填入一个大于 0 的金额', undoable: false }); return }
    const category = categoryFor(snapshot.categories, manual.category, manual.type)
    const account = accountFor(snapshot.accounts, manual.account)
    const transaction: Transaction = { id: uid('tx'), date: manual.date, time: new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()), type: manual.type, amountCents: Math.round(amount * 100), categoryId: category?.id ?? '', accountId: account?.id ?? '', note: manual.note || (manual.type === 'income' ? '收入' : '日常消费'), tags: [], worthy: manual.worthy, source: 'manual', updatedAt: Date.now(), deletedAt: null }
    await repository.putTransaction(transaction)
    await onRefresh()
    setManual((current) => ({ ...current, amount: '', note: '', worthy: false }))
    toast('手动记录已保存', true)
  }

  const postRecurring = async (rule: RecurringRule) => {
    await repository.postRecurringRule(rule, recurringToTransaction(rule, today), today)
    await onRefresh()
    toast(`${rule.title} 已入账`, true)
  }

  const skipRecurring = async (rule: RecurringRule) => {
    await repository.skipRecurringRule(rule, today)
    await onRefresh()
    toast(`本月先跳过 ${rule.title}`, false)
  }

  useEffect(() => {
    const automatic = dueRecurringRules(snapshot.recurringRules, today).filter((rule) => rule.autoPost && !autoPosted.current.has(rule.id))
    if (!automatic.length) return
    automatic.forEach((rule) => autoPosted.current.add(rule.id))
    void Promise.all(automatic.map((rule) => repository.postRecurringRule(rule, recurringToTransaction(rule, today), today))).then(async () => { await onRefresh(); toast(`${automatic.length} 条固定收支已自动入账`, true) })
  }, [snapshot.recurringRules, today, onRefresh, toast])

  const updateDraftTransaction = (index: number, patch: Partial<TransactionDraft>) => setDraft((current) => current ? ({ ...current, transactions: current.transactions.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item) }) : current)
  const updateDraftJournal = (index: number, patch: Partial<JournalDraft>) => setDraft((current) => current ? ({ ...current, journals: current.journals.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item) }) : current)
  const queryCopy = draft?.query ? draft.rawText : ''
  return <div className="page today-page">
    <div className="today-header"><div className="today-date"><h1>{formatChineseDate(today)}</h1><p>今天也值得被记下 <strong>· {todayJournals.length ? `${todayJournals.length} 件有意义的事` : '留一行给今天'}</strong></p></div><div className="page-heading-actions"><button className="button quiet" onClick={openVault}><Shield />数据与隐私</button></div></div>
    {backupStale && <div className="backup-reminder"><Bell /><span>距上次备份已经超过 7 天，给今天的记录留一份副本。</span><button onClick={openVault}>去备份</button></div>}
    {dueRules.map((rule) => <div className="recurring-reminder" key={rule.id}><RotateCcw /><span><strong>{rule.title}</strong> · {formatCents(rule.amountCents)}，今天要记入吗？</span><button onClick={() => void postRecurring(rule)}>入账</button><button className="skip" onClick={() => void skipRecurring(rule)}>跳过</button></div>)}
    <div className="metric-ruler"><div className="metric-ruler-item"><span className="metric-ruler-label">今日收入</span><span className="metric-ruler-value income">{formatCents(todayIncome)}</span></div><div className="metric-ruler-item"><span className="metric-ruler-label">今日支出</span><span className="metric-ruler-value expense">{formatCents(todayExpense)}</span></div><div className="metric-ruler-item"><span className="metric-ruler-label">今日结余</span><span className="metric-ruler-value">{formatCents(todayIncome - todayExpense, true)}</span></div></div>
    <section className="composer" aria-label="添加记录"><textarea value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') void parseInput() }} placeholder="写下今天发生的事，例如：午餐 26 元，用微信付的，和同学聊到很开心，值得" aria-label="自然语言记账输入" />
      {mode === 'manual' && <div className="manual-form"><div className="field"><label>类型</label><select value={manual.type} onChange={(event) => setManual({ ...manual, type: event.target.value as 'expense' | 'income', category: '' })}><option value="expense">支出</option><option value="income">收入</option></select></div><div className="field"><label>金额（元）</label><input inputMode="decimal" value={manual.amount} onChange={(event) => setManual({ ...manual, amount: event.target.value })} placeholder="0.00" /></div><div className="field"><label>分类</label><select value={manual.category} onChange={(event) => setManual({ ...manual, category: event.target.value })}><option value="">选择分类</option>{snapshot.categories.filter((item) => item.flow === manual.type && !item.deletedAt).map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}</select></div><div className="field"><label>账户</label><select value={manual.account} onChange={(event) => setManual({ ...manual, account: event.target.value })}><option value="">选择账户</option>{snapshot.accounts.filter((item) => !item.deletedAt).map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}</select></div><div className="field full"><label>备注</label><input value={manual.note} onChange={(event) => setManual({ ...manual, note: event.target.value })} placeholder="这笔钱去了哪里" /></div><label className="worthy-toggle"><input type="checkbox" checked={manual.worthy} onChange={(event) => setManual({ ...manual, worthy: event.target.checked })} /> 标记为值得的花费</label></div>}
      <div className="composer-footer"><div className="mode-switch"><button className={`mode-option ${mode === 'natural' ? 'active' : ''}`} onClick={() => switchMode('natural')}>自然语言</button><button className={`mode-option ${mode === 'manual' ? 'active' : ''}`} onClick={() => switchMode('manual')}>手动记账</button></div><div className="composer-actions"><button className={`icon-button voice-button ${listening ? 'listening' : ''}`} aria-label="语音输入" onClick={startVoice}><Mic /></button>{mode === 'manual' ? <button className="button primary" onClick={() => void saveManual()}><Check />保存</button> : <button className="send-button" aria-label="解析这段话" onClick={() => void parseInput()} disabled={parsing}>{parsing ? <RotateCcw className="spin" /> : <Send />}</button>}</div></div>{parsing && <div className="progress-line" />}</section>
    {draft?.kind === 'entry' && <section className="draft-card"><div className="draft-header"><strong>先看一眼，再记入账本</strong><span className="source-chip">{draft.source === 'ai' ? 'AI 增强解析' : '本地规则兜底'}</span></div><div className="draft-list">{draft.transactions.map((item, index) => { const Icon = iconForType(item.type); return <div key={item.id} className="draft-row"><span className="draft-icon"><Icon /></span><div className="draft-main"><strong>{item.note}</strong><span>{item.type === 'transfer' ? `${item.account} → ${item.targetAccount}` : `${item.category} · ${item.account}`}</span><div className="draft-edit-grid"><div className="field"><label>金额（元）</label><input value={(item.amountCents / 100).toFixed(2)} onChange={(event) => updateDraftTransaction(index, { amountCents: Math.round(Number(event.target.value || 0) * 100) })} /></div><div className="field"><label>备注</label><input value={item.note} onChange={(event) => updateDraftTransaction(index, { note: event.target.value })} /></div><div className="field"><label>分类</label><select value={item.category} onChange={(event) => updateDraftTransaction(index, { category: event.target.value })}>{snapshot.categories.map((category) => <option key={category.id} value={category.name}>{category.name}</option>)}</select></div><div className="field"><label>账户</label><select value={item.account} onChange={(event) => updateDraftTransaction(index, { account: event.target.value })}>{snapshot.accounts.map((account) => <option key={account.id} value={account.name}>{account.name}</option>)}</select></div><label className="worthy-toggle"><input type="checkbox" checked={item.worthy} onChange={(event) => updateDraftTransaction(index, { worthy: event.target.checked })} /> 值得的花费</label></div></div><span className={`draft-amount ${item.type}`}>{formatCents(item.amountCents, item.type === 'income')}</span></div> })}</div>{draft.journals.map((item, index) => <div className="draft-row" key={item.id}><span className="draft-icon"><BookOpen /></span><div className="draft-main"><strong>{item.title}</strong><span>有意义的事 · {item.highlight ? '高光' : '日常'}</span><div className="draft-edit-grid"><div className="field"><label>标题</label><input value={item.title} onChange={(event) => updateDraftJournal(index, { title: event.target.value })} /></div><div className="field"><label>正文</label><input value={item.body} onChange={(event) => updateDraftJournal(index, { body: event.target.value })} /></div></div></div><span className="draft-amount">记事</span></div>)}<div className="draft-actions"><button className="button quiet" onClick={() => setDraft(null)}>放弃</button><button className="button primary" onClick={() => void saveDraft()}><Check />确认记入</button></div></section>}
    {draft?.kind === 'query' && query && <section className="query-answer"><h3>把账本交给本地算一遍</h3><div className="query-total">{formatCents(query.totalCents, draft.query?.flow === 'net')}<small>{draft.query?.aggregation === 'count' ? `${query.count} 笔` : `共 ${query.count} 笔`}</small></div>{query.compareTotalCents !== undefined && <div className="anchor-muted">对比区间 {formatCents(query.compareTotalCents)} · 差额 {formatSignedCents(query.deltaCents ?? 0)}</div>}<div className="query-details">{query.matches.slice(0, 5).map(({ transaction, category }) => <div className="query-detail" key={transaction.id}><span>{transaction.date} · {transaction.note}</span><strong>{formatCents(transactionNetCents(transaction), true)}{category ? ` · ${category.name}` : ''}</strong></div>)}{query.matches.length > 5 && <span className="anchor-muted">还有 {query.matches.length - 5} 笔，结果由本地精确聚合</span>}</div><button className="button quiet" style={{ color: 'var(--anchor-ink)', marginTop: 12 }} onClick={() => { setDraft(null); setQuery(null); setInput(queryCopy) }}>继续修改问题</button></section>}
    <div className="today-columns"><section className="section-block"><div className="section-title"><h2>今日收支</h2><span>{todayTransactions.length ? `${todayTransactions.length} 笔` : '还没有记录'}</span></div><div className="transaction-list">{todayTransactions.length ? todayTransactions.map((item) => { const Icon = iconForType(item.type); const category = snapshot.categories.find((entry) => entry.id === item.categoryId); const account = snapshot.accounts.find((entry) => entry.id === item.accountId); return <div className="transaction-row" key={item.id}><span className={`transaction-mark ${item.type}`}><Icon /></span><div className="transaction-copy"><strong>{item.note}{item.worthy && <span className="worthy-dot" title="值得的花费"><Sparkles /></span>}</strong><p>{category?.name ?? '其他'} · {account?.name ?? '账户'}</p></div><span className={`transaction-amount ${item.type}`}>{formatCents(transactionNetCents(item), true)}</span></div> }) : <div className="empty-state">今天还没有流水<small>用上面的鹅卵石命令框记下一笔，或者先写一句发生的事。</small></div>}</div></section><section className="section-block"><div className="section-title"><h2>有意义的事</h2><span>{todayJournals.length ? `${todayJournals.length} 条` : '留一点空白'}</span></div><div className="journal-list">{todayJournals.length ? todayJournals.map((item) => <div className="journal-row" key={item.id}><h3>{item.title}</h3><p>{item.body}</p><div className="journal-meta"><span>{item.mood ?? '今天'}</span>{item.tags.map((tag) => <span className={`tag-pill ${item.highlight ? 'highlight' : ''}`} key={tag}><Tag />{tag}</span>)}</div></div>) : <div className="empty-state">今天还没有故事<small>一句不带金额的话，也会成为一条手账。</small></div>}</div></section></div>
    <div className="notes-grid"><div className="paper-note"><h3>往日回响</h3><p>{liveJournals.find((item) => item.date !== today)?.title ?? '写下第一条，明年会在这里遇见它。'}</p></div><div className="paper-note"><h3>本月餐饮预算</h3><p>{formatCents(foodSpent)} / {formatCents(foodBudget)} · 还剩 {formatCents(Math.max(0, foodBudget - foodSpent))}</p><div className="budget-bar"><span style={{ width: `${Math.min(100, foodSpent / Math.max(1, foodBudget) * 100)}%` }} /></div></div></div>
  </div>
}

function CalendarPage({ snapshot, setView, setToast }: { snapshot: LedgerSnapshot; setView: (view: View) => void; setToast: (value: ToastState | null) => void }) {
  const [selectedDate, setSelectedDate] = useState(todayISO())
  const [month, setMonth] = useState(monthKey(todayISO()))
  const first = dateFromISO(`${month}-01`)
  const firstWeekday = (first.getDay() + 6) % 7
  const daysInMonth = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  const cells = Array.from({ length: Math.ceil((firstWeekday + daysInMonth) / 7) * 7 }, (_, index) => {
    const day = index - firstWeekday + 1
    const value = new Date(first.getFullYear(), first.getMonth(), day)
    const offset = value.getTimezoneOffset() * 60_000
    return { day: value.getDate(), date: new Date(value.getTime() - offset).toISOString().slice(0, 10), inMonth: day >= 1 && day <= daysInMonth }
  })
  const liveTx = snapshot.transactions.filter((item) => !item.deletedAt)
  const liveJournals = snapshot.journalEntries.filter((item) => !item.deletedAt)
  const selectedTx = liveTx.filter((item) => item.date === selectedDate)
  const selectedJournals = liveJournals.filter((item) => item.date === selectedDate)
  const selectedIncome = sumCents(selectedTx.filter((item) => item.type === 'income').map((item) => item.amountCents))
  const selectedExpense = sumCents(selectedTx.filter((item) => item.type === 'expense').map((item) => item.amountCents))
  const moveMonth = (amount: number) => { const date = dateFromISO(`${month}-01`); date.setMonth(date.getMonth() + amount); const offset = date.getTimezoneOffset() * 60_000; setMonth(new Date(date.getTime() - offset).toISOString().slice(0, 7)) }
  const echo = findHistoricalEcho(liveJournals, selectedDate)
  return <div className="page"><div className="page-heading"><div><h1>月历</h1><p>把每一天的轻重放回它原来的位置。</p></div><div className="page-heading-actions"><button className="button" onClick={() => { setView('today'); setToast({ message: '回到今天，从命令框开始记录', undoable: false }) }}><Plus />补一笔</button></div></div><div className="calendar-layout"><section className="calendar-card"><div className="calendar-head"><strong>{formatMonth(month)}</strong><div className="calendar-nav"><button className="icon-button" aria-label="上个月" onClick={() => moveMonth(-1)}><ChevronLeft /></button><button className="icon-button" aria-label="下个月" onClick={() => moveMonth(1)}><ChevronRight /></button></div></div><div className="weekdays">{['一', '二', '三', '四', '五', '六', '日'].map((day) => <span key={day}>{day}</span>)}</div><div className="calendar-grid">{cells.map((cell) => { const tx = liveTx.filter((item) => item.date === cell.date); const journals = liveJournals.filter((item) => item.date === cell.date); const total = sumCents(tx.filter((item) => item.type === 'expense').map((item) => item.amountCents)); return <button key={cell.date} className={`calendar-day ${cell.inMonth ? '' : 'muted'} ${cell.date === selectedDate ? 'selected' : ''} ${cell.date === todayISO() ? 'today' : ''}`} onClick={() => setSelectedDate(cell.date)}><span className="day-number">{cell.day}</span><span className="day-flow">{tx.some((item) => item.type === 'income') && <i className="day-dot income" />}{tx.some((item) => item.type === 'expense') && <i className="day-dot expense" />}{journals.length > 0 && <i className="day-dot journal" />}</span>{total > 0 && <span className="day-total">{formatCents(total)}</span>}</button> })}</div></section><section className="calendar-card calendar-detail"><h2>{formatChineseDate(selectedDate)}</h2><p className="detail-date">{selectedDate === todayISO() ? '今天' : selectedDate < todayISO() ? '已经走过的一天' : '还没到来的日子'}</p><div className="daily-summary"><div><span>收入</span><strong style={{ color: 'var(--income)' }}>{formatCents(selectedIncome)}</strong></div><div><span>支出</span><strong style={{ color: 'var(--expense)' }}>{formatCents(selectedExpense)}</strong></div><div><span>结余</span><strong>{formatCents(selectedIncome - selectedExpense, true)}</strong></div></div><div className="detail-list">{selectedTx.map((item) => <div className="transaction-row" key={item.id}><span className={`transaction-mark ${item.type}`}>{(() => { const Icon = iconForType(item.type); return <Icon /> })()}</span><div className="transaction-copy"><strong>{item.note}</strong><p>{snapshot.categories.find((category) => category.id === item.categoryId)?.name ?? '其他'}</p></div><span className={`transaction-amount ${item.type}`}>{formatCents(transactionNetCents(item), true)}</span></div>)}{selectedJournals.map((item) => <div className="journal-row" key={item.id}><h3>{item.title}</h3><p>{item.body}</p></div>)}{!selectedTx.length && !selectedJournals.length && <div className="detail-empty">这一页还没有字迹。它在等你。</div>}</div>{selectedDate !== todayISO() && <div className="history-callout"><h3>{echo && echo.date.slice(0, 4) !== selectedDate.slice(0, 4) ? '那年今日' : '往日回响'}</h3><p>{echo?.body ?? '首年没有对应记录时，拾日会替你留住一段随机回响。'}</p></div>}</section></div></div>
}

function InsightsPage({ snapshot, setToast }: { snapshot: LedgerSnapshot; setToast: (value: ToastState | null) => void }) {
  const today = todayISO()
  const [trendMode, setTrendMode] = useState<'flow' | 'balance'>('flow')
  const [posterTheme, setPosterTheme] = useState<'paper' | 'charcoal'>('paper')
  const [reportPeriod, setReportPeriod] = useState<'week' | 'month'>('month')
  const currentMonth = monthKey(today)
  const currentStart = `${currentMonth}-01`
  const previousDate = dateFromISO(currentStart); previousDate.setMonth(previousDate.getMonth() - 1)
  const previousMonth = `${previousDate.getFullYear()}-${String(previousDate.getMonth() + 1).padStart(2, '0')}`
  const previousStart = `${previousMonth}-01`
  const previousEnd = new Date(previousDate.getFullYear(), previousDate.getMonth() + 1, 0); const previousEndISO = `${previousEnd.getFullYear()}-${String(previousEnd.getMonth() + 1).padStart(2, '0')}-${String(previousEnd.getDate()).padStart(2, '0')}`
  const tx = snapshot.transactions.filter((item) => !item.deletedAt && item.type !== 'transfer')
  const currentTx = tx.filter((item) => item.date >= currentStart && item.date <= today)
  const previousTx = tx.filter((item) => item.date >= previousStart && item.date <= previousEndISO)
  const income = sumCents(currentTx.filter((item) => item.type === 'income').map((item) => item.amountCents))
  const expense = sumCents(currentTx.filter((item) => item.type === 'expense').map((item) => item.amountCents))
  const previousExpense = sumCents(previousTx.filter((item) => item.type === 'expense').map((item) => item.amountCents))
  const balances = netWorthCents(snapshot.accounts, snapshot.transactions)
  const reportFrom = reportPeriod === 'week' ? addDays(today, -6) : currentStart
  const report = aggregateReport(snapshot.transactions, snapshot.journalEntries, snapshot.categories, reportFrom, today, reportPeriod === 'week' ? '周报' : '月报')
  const [closing, setClosing] = useState(report.closing)
  const [polishing, setPolishing] = useState(false)
  useEffect(() => setClosing(report.closing), [report.closing])
  const reportWithClosing: ReportSummary = { ...report, closing }
  const trendPoints: SeriesPoint[] = Array.from({ length: 14 }, (_, index) => {
    const date = addDays(today, -13 + index)
    const dayTx = tx.filter((item) => item.date === date)
    const value = sumCents(dayTx.filter((item) => item.type === 'expense').map((item) => item.amountCents))
    return { label: date.slice(5), value: Math.max(0, value), secondary: Math.max(0, balances + sumCents(tx.filter((item) => item.date >= date && item.date <= today).map((item) => transactionNetCents(item)))) }
  })
  const donutItems = report.topCategories.map((item) => ({ name: item.name, cents: item.cents, color: item.colorToken === 'ochre' ? '#C48A34' : item.colorToken === 'slate' ? '#5E7A8A' : item.colorToken === 'pine' ? '#2E6F52' : item.colorToken === 'clay' ? '#8C7A6B' : 'var(--coral)' }))
  const compareItems: CompareItem[] = [{ name: '总支出', current: expense, previous: previousExpense }, ...report.topCategories.slice(0, 3).map((item) => ({ name: item.name, current: item.cents, previous: sumCents(previousTx.filter((txItem) => txItem.categoryId === snapshot.categories.find((category) => category.name === item.name)?.id).map((txItem) => txItem.amountCents)) }))]
  const seriesAccountBalances = snapshot.accounts.filter((item) => !item.deletedAt).map((account) => ({ account, balance: snapshot.accounts.length ? (snapshot.transactions.filter((item) => !item.deletedAt).length ? 0 : 0) : 0 }))
  const actualBalances = new Map<string, number>()
  for (const account of snapshot.accounts) actualBalances.set(account.id, account.initialBalanceCents)
  for (const item of snapshot.transactions.filter((entry) => !entry.deletedAt)) { actualBalances.set(item.accountId, (actualBalances.get(item.accountId) ?? 0) + (item.type === 'income' ? item.amountCents : -item.amountCents)); if (item.type === 'transfer' && item.targetAccountId) actualBalances.set(item.targetAccountId, (actualBalances.get(item.targetAccountId) ?? 0) + item.amountCents) }
  const exportPoster = async () => { try { downloadBlob(await renderReportPoster(reportWithClosing, { theme: posterTheme }), `folio-${currentMonth}-${posterTheme}.png`); setToast({ message: '周报海报已导出为高清 PNG', undoable: false }) } catch (error) { setToast({ message: error instanceof Error ? error.message : '海报导出失败', undoable: false }) } }
  const copyMarkdown = async () => { await navigator.clipboard?.writeText(markdownReport(reportWithClosing)); setToast({ message: '周报 Markdown 已复制', undoable: false }) }
  const polishClosing = async () => { setPolishing(true); const config = await repository.getMeta<AIConfig>('aiConfig'); const result = await polishReportClosing({ periodLabel: `${reportFrom} 至 ${today}`, incomeCents: report.incomeCents, expenseCents: report.expenseCents, netCents: report.netCents, highlights: report.highlights.map((item) => item.title) }, config); setClosing(result.text); setPolishing(false); setToast({ message: result.usedFallback ? '没有可用 AI 设置，已使用本地编辑结语' : '周报结语已润色', undoable: false }) }
  return <div className="page"><div className="page-heading"><div><h1>洞察</h1><p>让数字留下方向感，也让值得的花费被看见。</p></div><div className="page-heading-actions"><button className="button" onClick={() => setPosterTheme(posterTheme === 'paper' ? 'charcoal' : 'paper')}><Sparkles />{posterTheme === 'paper' ? '暖纸版' : '炭墨版'}</button></div></div><div className="insights-grid"><section className="anchor-card"><h2>这个月，手里有多少余地</h2><div className="anchor-total">{formatCents(balances)}</div><span className="anchor-muted">纳入净资产的账户余额</span><div className="anchor-flow"><span>收入<strong className="income">{formatCents(income)}</strong></span><span>支出<strong className="expense">{formatCents(expense)}</strong></span><span>净结余<strong>{formatCents(income - expense, true)}</strong></span></div></section><DonutChart items={donutItems} /><TrendChart points={trendPoints} mode={trendMode} onModeChange={setTrendMode} /><CompareChart items={compareItems} /></div><div className="insight-lower"><section className="chart-card"><div className="chart-card-head"><div><h3>账户余额</h3><div className="chart-subtitle">内部转账只改变位置，不改变总支出</div></div><Wallet size={18} color="var(--muted)" /></div><div className="account-list">{seriesAccountBalances.map(({ account }) => <div className="account-row" key={account.id}><span className="account-name"><Wallet />{account.name}</span><span className="account-balance">{formatCents(actualBalances.get(account.id) ?? 0)}</span></div>)}</div></section><section className="chart-card"><div className="chart-card-head"><div><h3>存钱目标</h3><div className="chart-subtitle">给未来留下一点明确的形状</div></div><Sparkles size={18} color="var(--coral)" /></div>{snapshot.savingsGoals.filter((item) => !item.deletedAt).map((goal: SavingsGoal) => <div className="goal-list" key={goal.id}><strong style={{ color: 'var(--ink)', fontFamily: 'Georgia, serif', fontWeight: 400 }}>{goal.name}</strong><div className="goal-progress"><span style={{ width: `${Math.min(100, goal.currentCents / Math.max(1, goal.targetCents) * 100)}%` }} /></div><div className="goal-meta"><span>{formatCents(goal.currentCents)} / {formatCents(goal.targetCents)}</span><span>还剩 {Math.max(0, Math.ceil((dateFromISO(goal.deadline).getTime() - dateFromISO(today).getTime()) / 86_400_000))} 天</span></div></div>)}{!snapshot.savingsGoals.length && <div className="empty-state">还没有存钱目标<small>在保险箱里为下一件想做的事划一条线。</small></div>}</section></div><div className="report-strip"><div><strong>把这一段装订成一张海报</strong><p>{closing}</p></div><div className="segmented-control"><button className={reportPeriod === "week" ? "active" : ""} onClick={() => setReportPeriod("week")}>近 7 天</button><button className={reportPeriod === "month" ? "active" : ""} onClick={() => setReportPeriod("month")}>本月</button></div><div className="report-actions"><button className="button" onClick={() => void polishClosing()} disabled={polishing}><Sparkles />{polishing ? '正在润色' : '润色结语'}</button><button className="button" onClick={() => void copyMarkdown()}><Copy />复制 Markdown</button><button className="button primary" onClick={() => void exportPoster()}><Download />导出 PNG</button></div></div></div>
}

function ChroniclePage({ snapshot, setToast }: { snapshot: LedgerSnapshot; setToast: (value: ToastState | null) => void }) {
  const [filter, setFilter] = useState<'all' | 'highlight' | string>('all')
  const fileRef = useRef<HTMLInputElement>(null)
  const journals = snapshot.journalEntries.filter((item) => !item.deletedAt && (filter === 'all' || (filter === 'highlight' ? item.highlight : item.tags.includes(filter)))).sort((a, b) => b.date.localeCompare(a.date))
  const echo = findHistoricalEcho(snapshot.journalEntries, todayISO())
  const photos = useMemo(() => snapshot.assets.filter((item) => !item.deletedAt).map((asset) => ({ asset, url: URL.createObjectURL(asset.thumbBlob) })), [snapshot.assets])
  useEffect(() => () => { photos.forEach(({ url }) => URL.revokeObjectURL(url)) }, [photos])
  const tags = [...new Set(snapshot.journalEntries.flatMap((item) => item.tags))].slice(0, 5)
  const uploadPhoto = async (file: File) => { try { const compressed = await compressImage(file); const asset: MediaAsset = { id: uid('asset'), sha256: compressed.sha256, mimeType: 'image/webp', blob: compressed.blob, thumbBlob: compressed.thumbBlob, width: compressed.width, height: compressed.height, sizeBytes: compressed.blob.size, createdAt: Date.now(), updatedAt: Date.now(), deletedAt: null }; await repository.putAsset(asset); setToast({ message: '照片已压缩并保存在本地', undoable: true }) } catch (error) { setToast({ message: error instanceof Error ? error.message : '照片处理失败', undoable: false }) } }
  return <div className="page"><div className="page-heading"><div><h1>回顾</h1><p>有意义的事不会被流水淹没，它们会慢慢形成一条时间线。</p></div><div className="page-heading-actions"><button className="button" onClick={() => fileRef.current?.click()}><ImagePlus />加入照片</button><input ref={fileRef} type="file" accept="image/*" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadPhoto(file); event.currentTarget.value = '' }} /></div></div><div className="filters"><button className={`filter-pill ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>全部</button><button className={`filter-pill ${filter === 'highlight' ? 'active' : ''}`} onClick={() => setFilter('highlight')}><Sparkles size={13} /> 高光</button>{tags.map((tag) => <button key={tag} className={`filter-pill ${filter === tag ? 'active' : ''}`} onClick={() => setFilter(tag)}><Tag size={13} /> {tag}</button>)}</div><div className="chronicle-layout"><section className="timeline">{journals.length ? journals.map((item) => <article className="timeline-entry" key={item.id}><span className="timeline-dot" /><span className="timeline-date">{item.date}</span><h2>{item.title}</h2><p>{item.body}</p><div className="journal-meta"><span>{item.mood ?? '这一刻'}</span>{item.highlight && <span className="tag-pill highlight"><Sparkles /> 值得保留</span>}{item.tags.map((tag) => <span className="tag-pill" key={tag}><Tag />{tag}</span>)}</div></article>) : <div className="empty-state">还没有匹配的回顾<small>写一句话，或把一笔值得的花费标记出来。</small></div>}</section><aside className="timeline-side"><div className="side-note"><h3>那年今日</h3><p>{echo?.body ?? '首年会自动回退到上月今日，再往后才会遇见真正的那年今日。'}</p></div><div className="side-note"><h3>照片会留在这里</h3>{photos.length ? <div className="photo-grid">{photos.map(({ asset, url }) => <img key={asset.id} src={url} alt="本地回顾照片" />)}</div> : <div className="photo-drop"><div><Paperclip /><br />选择照片后会压缩为 WebP<br />长边不超过 1600px</div></div>}</div><div className="side-note"><h3>给自己一个标签</h3><p>用「成长」「人与人」「远方」这样的词，把以后想找回的片段轻轻标记。</p></div></aside></div></div>
}

interface ImportPreview { platform: 'wechat' | 'alipay'; rows: ImportedTransaction[]; encoding: string; added: ImportedTransaction[]; duplicates: ImportedTransaction[] }

function VaultDrawer({ open, close, snapshot, onRefresh, setToast, onLock }: { open: boolean; close: () => void; snapshot: LedgerSnapshot; onRefresh: () => Promise<void>; setToast: (value: ToastState | null) => void; onLock: () => void }) {
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [aiConfig, setAIConfig] = useState<AIConfig>({ baseUrl: '', model: '', apiKey: '', enabled: false })
  const [aiMessage, setAIMessage] = useState('')
  const [pin, setPin] = useState('')
  const [pinConfirm, setPinConfirm] = useState('')
  const [qr, setQr] = useState<{ chunk: QrChunk; dataUrl: string } | null>(null)
  const [qrChunks, setQrChunks] = useState<QrChunk[]>([])
  const [qrPassword, setQrPassword] = useState('')
  const [qrPaste, setQrPaste] = useState('')
  const [qrImportPassword, setQrImportPassword] = useState('')
  const [cameraOpen, setCameraOpen] = useState(false)
  const cameraVideoRef = useRef<HTMLVideoElement>(null)
  const cameraStopRef = useRef<(() => void) | null>(null)
  const [syncMessage, setSyncMessage] = useState('')
  const [filePlatform, setFilePlatform] = useState<'wechat' | 'alipay'>('wechat')
  const [newAccountName, setNewAccountName] = useState('')
  const [newAccountKind, setNewAccountKind] = useState<Account['kind']>('other')
  const [goalName, setGoalName] = useState('')
  const [goalTarget, setGoalTarget] = useState('')
  const [goalDeadline, setGoalDeadline] = useState('')
  const [budgetCategoryId, setBudgetCategoryId] = useState('')
  const [budgetAmount, setBudgetAmount] = useState('')
  const [depositGoalId, setDepositGoalId] = useState('')
  const [depositAmount, setDepositAmount] = useState('')
  const [recurringTitle, setRecurringTitle] = useState('')
  const [recurringAmount, setRecurringAmount] = useState('')
  const [recurringType, setRecurringType] = useState<'income' | 'expense'>('expense')
  const [recurringCategoryId, setRecurringCategoryId] = useState('')
  const [recurringAccountId, setRecurringAccountId] = useState('')
  const [recurringCadence, setRecurringCadence] = useState<RecurringRule['cadence']>('monthly')
  const [recurringDay, setRecurringDay] = useState('1')
  const [recurringAuto, setRecurringAuto] = useState(false)
  useEffect(() => { if (open) void repository.getMeta<AIConfig>('aiConfig').then((value) => value && setAIConfig(value)) }, [open])
  const handleCsv = async (file: File) => {
    const buffer = await file.arrayBuffer()
    const parsed = filePlatform === 'wechat' ? await parseWechatCsv(buffer) : await parseAlipayCsv(buffer)
    const deduped = deduplicateTransactions(parsed.rows, snapshot.transactions.map((item) => item.fingerprint).filter((value): value is string => Boolean(value)))
    setPreview({ platform: filePlatform, rows: parsed.rows, encoding: parsed.encoding, added: deduped.added, duplicates: deduped.duplicates })
  }
  const importBatches = snapshot.meta.filter((item) => item.key.startsWith('batch:')).sort((a, b) => Number((b.value as { createdAt?: number }).createdAt ?? 0) - Number((a.value as { createdAt?: number }).createdAt ?? 0))
  const revertBatch = async (key: string) => { await repository.revertImportBatch(key.slice('batch:'.length)); await onRefresh(); setToast({ message: '这批导入已撤销，流水保留删除墓碑', undoable: false }) }
  const confirmImport = async () => {
    if (!preview) return
    const batchId = uid('import')
    const transactions: Transaction[] = preview.added.map((item, index) => ({ id: item.id, date: item.date, time: item.time, type: item.type, amountCents: item.amountCents, categoryId: categoryFor(snapshot.categories, item.category, item.type === 'income' ? 'income' : 'expense').id, accountId: accountFor(snapshot.accounts, item.account).id, targetAccountId: item.targetAccount ? accountFor(snapshot.accounts, item.targetAccount).id : undefined, note: item.note, tags: ['账单导入'], worthy: false, source: item.source, fingerprint: item.fingerprint, importBatchId: batchId, updatedAt: Date.now() + index, deletedAt: null }))
    await repository.putBatch(transactions, [], batchId)
    await onRefresh(); setPreview(null); setToast({ message: `已导入 ${transactions.length} 笔，重复项已跳过`, undoable: true })
  }
  const exportJson = async () => { const { exportLedgerJson } = await import('./domain/sync/archiveZip'); downloadBlob(exportLedgerJson(snapshot), `folio-${todayISO()}.json`); await repository.setMeta('lastBackupAt', Date.now()); await onRefresh(); setToast({ message: 'JSON 账本已导出', undoable: false }) }
  const exportZip = async () => { const { exportLedgerZip } = await import('./domain/sync/archiveZip'); downloadBlob(await exportLedgerZip(snapshot), `folio-${todayISO()}.zip`); await repository.setMeta('lastBackupAt', Date.now()); await onRefresh(); setToast({ message: '含照片的 ZIP 归档已导出', undoable: false }) }
  const restoreBackup = async (file: File) => { try { const imported = file.name.toLowerCase().endsWith('.zip') ? await import('./domain/sync/archiveZip').then(async ({ importLedgerZip }) => importLedgerZip(await file.arrayBuffer())) : JSON.parse(await file.text()) as Partial<LedgerSnapshot>; await repository.mergeSnapshot(imported); await repository.setMeta('lastBackupAt', Date.now()); await onRefresh(); setSyncMessage('备份已合并，较新的删除记录继续保留。'); setToast({ message: '备份已恢复', undoable: false }) } catch (error) { setSyncMessage(error instanceof Error ? error.message : '备份文件无法读取') } }
  const bindSync = async () => { try { const result = await bindDirectoryAndSync(snapshot); await repository.mergeSnapshot(result.snapshot); setSyncMessage(result.message); await repository.setMeta('lastBackupAt', Date.now()); await onRefresh() } catch (error) { setSyncMessage(error instanceof Error ? error.message : '目录同步没有完成') } }
  const showQr = async (chunks: QrChunk[], index: number) => { const chunk = chunks[index]; if (chunk) setQr({ chunk, dataUrl: await qrDataUrl(chunk) }) }
  const generateQr = async () => { const chunks = await encodeQrChunksWithPassword(snapshot, qrPassword); setQrChunks(chunks); await showQr(chunks, 0); setSyncMessage(qrPassword ? '已用 AES-GCM 加密，接收设备需要同一口令。' : '二维码未加密，建议跨设备传输时设置口令。') }
  const importQr = async () => { try { const chunks = parseQrPayloads(qrPaste); const remote = await decodeQrChunksWithPassword(chunks, qrImportPassword); await repository.mergeSnapshot(remote); await onRefresh(); setQrPaste(''); setSyncMessage('二维码账本已合并，较新的删除记录会继续保留。'); setToast({ message: '二维码账本已合并', undoable: false }) } catch (error) { setSyncMessage(error instanceof Error ? error.message : '二维码导入失败') } }
  const openQrCamera = () => { setCameraOpen(true); window.setTimeout(() => { if (!cameraVideoRef.current) return; cameraStopRef.current = startQrCamera(cameraVideoRef.current, (value) => { setQrPaste((current) => current ? `${current}\n${value}` : value); setCameraOpen(false); setSyncMessage('已读到一片二维码口令，可以继续扫描下一片。') }, (message) => { setSyncMessage(message); setCameraOpen(false) }) }, 0) }
  const closeQrCamera = () => { cameraStopRef.current?.(); cameraStopRef.current = null; setCameraOpen(false) }
  const addAccount = async () => { if (!newAccountName.trim()) return; await repository.putAccount({ id: uid('account'), name: newAccountName.trim(), kind: newAccountKind, initialBalanceCents: 0, includeInNetWorth: true, sortOrder: snapshot.accounts.length + 1, updatedAt: Date.now(), deletedAt: null }); setNewAccountName(''); await onRefresh(); setToast({ message: '新账户已添加', undoable: true }) }
  const addGoal = async () => { if (!goalName.trim() || !Number(goalTarget) || !goalDeadline) return; await repository.putSavingsGoal({ id: uid('goal'), name: goalName.trim(), targetCents: toCents(Number(goalTarget)), currentCents: 0, deadline: goalDeadline, deposits: [], updatedAt: Date.now(), deletedAt: null }); setGoalName(''); setGoalTarget(''); setGoalDeadline(''); await onRefresh(); setToast({ message: '存钱目标已添加', undoable: true }) }
  const updateBudget = async () => { const category = snapshot.categories.find((item) => item.id === budgetCategoryId); if (!category || !Number(budgetAmount)) return; await repository.putCategory({ ...category, monthlyBudgetCents: toCents(Number(budgetAmount)), updatedAt: Date.now() }); setBudgetAmount(''); await onRefresh(); setToast({ message: `${category.name} 月预算已更新`, undoable: true }) }
  const addDeposit = async () => { const goal = snapshot.savingsGoals.find((item) => item.id === depositGoalId); if (!goal || !Number(depositAmount)) return; const amountCents = toCents(Number(depositAmount)); await repository.putSavingsGoal({ ...goal, currentCents: goal.currentCents + amountCents, deposits: [...goal.deposits, { id: uid('deposit'), date: todayISO(), amountCents }], updatedAt: Date.now() }); setDepositAmount(''); await onRefresh(); setToast({ message: `已向「${goal.name}」划入 ${formatCents(amountCents)}`, undoable: true }) }
  const saveRecurring = async () => { if (!recurringTitle.trim() || !Number(recurringAmount) || !recurringCategoryId || !recurringAccountId) return; await repository.putRecurringRule({ id: uid('rule'), title: recurringTitle.trim(), type: recurringType, amountCents: toCents(Number(recurringAmount)), categoryId: recurringCategoryId, accountId: recurringAccountId, cadence: recurringCadence, dayOfPeriod: Math.max(1, Number(recurringDay) || 1), autoPost: recurringAuto, enabled: true, lastTriggeredDate: null, updatedAt: Date.now(), deletedAt: null }); setRecurringTitle(''); setRecurringAmount(''); await onRefresh(); setToast({ message: '固定收支规则已添加', undoable: true }) }
  const toggleRecurring = async (rule: RecurringRule) => { await repository.putRecurringRule({ ...rule, enabled: !rule.enabled, updatedAt: Date.now() }); await onRefresh(); setToast({ message: rule.enabled ? `已暂停 ${rule.title}` : `已启用 ${rule.title}`, undoable: true }) }
  const removeRecurring = async (rule: RecurringRule) => { await repository.softDeleteRecurringRule(rule.id); await onRefresh(); setToast({ message: `${rule.title} 已移除`, undoable: true }) }
  const savePin = async () => { if (!/^\d{4,6}$/.test(pin) || pin !== pinConfirm) { setToast({ message: 'PIN 需要是两次一致的 4–6 位数字', undoable: false }); return } const record = await hashPin(pin); await repository.setMeta('pinAuth', record); await onRefresh(); setPin(''); setPinConfirm(''); setToast({ message: '隐私锁已设置，切后台会自动模糊', undoable: false }) }
  return <div className={`vault-drawer-backdrop ${open ? 'open' : ''}`} onMouseDown={(event) => { if (event.target === event.currentTarget) close() }}><aside className="vault-drawer" aria-label="保险箱"><div className="drawer-head"><div><h2>保险箱</h2><p>同步、备份、隐私与导入，都收在这里。</p></div><button className="icon-button" aria-label="关闭保险箱" onClick={close}><X /></button></div><div className="drawer-body"><section className="drawer-section"><h3>账本状态</h3><div className="drawer-row"><div><strong>{snapshot.transactions.filter((item) => !item.deletedAt).length} 笔流水</strong><span> · {snapshot.journalEntries.filter((item) => !item.deletedAt).length} 条事件</span></div><span>{snapshot.assets.filter((item) => !item.deletedAt).length} 张照片</span></div><div className="drawer-actions"><button className="button" onClick={async () => { if (!window.confirm('载入演示账本会替换当前本地账本，继续吗？')) return; await repository.clearLedger(); await repository.seedDemo(true); await onRefresh(); setToast({ message: '30 天演示账本已载入', undoable: false }) }}><Sparkles />载入 30 天演示账本</button><button className="button danger" onClick={async () => { if (!window.confirm('会清空本设备上的拾日数据，继续吗？')) return; await repository.clearLedger(); await onRefresh(); setToast({ message: '本地账本已清空', undoable: false }) }}><Trash2 />彻底清空本地账本</button></div></section><section className="drawer-section"><h3>账户与存钱目标</h3><p>账户间转账只改变余额位置，月度预算与目标都留在本地。</p><div className="account-list">{snapshot.accounts.filter((account) => !account.deletedAt).map((account) => <div className="drawer-row" key={account.id}><strong>{account.name}</strong><span>{account.kind === "wechat" ? "微信" : account.kind === "alipay" ? "支付宝" : account.kind === "bank" ? "银行卡" : account.kind === "cash" ? "现金" : "自定义"}</span></div>)}</div><div className="pin-form"><input placeholder="账户名称" value={newAccountName} onChange={(event) => setNewAccountName(event.target.value)} /><select value={newAccountKind} onChange={(event) => setNewAccountKind(event.target.value as Account["kind"])}><option value="wechat">微信</option><option value="alipay">支付宝</option><option value="bank">银行卡</option><option value="cash">现金</option><option value="other">其他</option></select><button className="button" onClick={() => void addAccount()}><Plus />添加账户</button></div><div className="pin-form" style={{ marginTop: 12 }}><input placeholder="存钱目标，例如去海边看日落" value={goalName} onChange={(event) => setGoalName(event.target.value)} /><input inputMode="decimal" placeholder="目标金额（元）" value={goalTarget} onChange={(event) => setGoalTarget(event.target.value)} /><input type="date" value={goalDeadline} onChange={(event) => setGoalDeadline(event.target.value)} /><button className="button" onClick={() => void addGoal()}><Sparkles />添加存钱目标</button></div><div className="pin-form" style={{ marginTop: 12 }}><select value={budgetCategoryId} onChange={(event) => setBudgetCategoryId(event.target.value)}><option value="">选择分类预算</option>{snapshot.categories.filter((category) => category.flow === "expense" && !category.deletedAt).map((category) => <option key={category.id} value={category.id}>{category.name} · 当前 {formatCents(category.monthlyBudgetCents ?? 0)}</option>)}</select><input inputMode="decimal" placeholder="月预算（元）" value={budgetAmount} onChange={(event) => setBudgetAmount(event.target.value)} /><button className="button" onClick={() => void updateBudget()}><Check />更新月预算</button></div><div className="pin-form" style={{ marginTop: 12 }}><select value={depositGoalId} onChange={(event) => setDepositGoalId(event.target.value)}><option value="">选择存钱目标</option>{snapshot.savingsGoals.filter((goal) => !goal.deletedAt).map((goal) => <option key={goal.id} value={goal.id}>{goal.name}</option>)}</select><input inputMode="decimal" placeholder="划拨金额（元）" value={depositAmount} onChange={(event) => setDepositAmount(event.target.value)} /><button className="button" onClick={() => void addDeposit()}><ArrowDownLeft />记录划拨</button></div></section><section className="drawer-section"><h3>固定收支</h3><p>生活费、话费和订阅可以每天提醒确认，也可以自动入账。</p><div className="recurring-list">{snapshot.recurringRules.filter((rule) => !rule.deletedAt).map((rule) => <div className="drawer-row" key={rule.id}><div><strong>{rule.title}</strong><span> · {formatCents(rule.amountCents)} · {rule.cadence === "daily" ? "每天" : rule.cadence === "weekly" ? "每周" : "每月"}</span></div><div style={{ display: "flex", gap: 4 }}><button className="button quiet" onClick={() => void toggleRecurring(rule)}>{rule.enabled ? "暂停" : "启用"}</button><button className="button quiet" onClick={() => void removeRecurring(rule)}>删除</button></div></div>)}</div><div className="pin-form"><input placeholder="规则名称" value={recurringTitle} onChange={(event) => setRecurringTitle(event.target.value)} /><input inputMode="decimal" placeholder="金额（元）" value={recurringAmount} onChange={(event) => setRecurringAmount(event.target.value)} /><select value={recurringType} onChange={(event) => setRecurringType(event.target.value as "income" | "expense")}><option value="expense">支出</option><option value="income">收入</option></select><select value={recurringCategoryId} onChange={(event) => setRecurringCategoryId(event.target.value)}><option value="">选择分类</option>{snapshot.categories.filter((category) => category.flow === recurringType && !category.deletedAt).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select><select value={recurringAccountId} onChange={(event) => setRecurringAccountId(event.target.value)}><option value="">选择账户</option>{snapshot.accounts.filter((account) => !account.deletedAt).map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select><select value={recurringCadence} onChange={(event) => setRecurringCadence(event.target.value as RecurringRule["cadence"])}><option value="daily">每天</option><option value="weekly">每周</option><option value="monthly">每月</option></select><input inputMode="numeric" placeholder="周期日（周 1–7 / 月 1–31）" value={recurringDay} onChange={(event) => setRecurringDay(event.target.value)} /><label className="worthy-toggle"><input type="checkbox" checked={recurringAuto} onChange={(event) => setRecurringAuto(event.target.checked)} /> 到期自动入账</label><button className="button" onClick={() => void saveRecurring()}><Plus />添加规则</button></div></section><section className="drawer-section"><h3>微信 / 支付宝账单导入</h3><p>自动识别 UTF-8 BOM 与 GB18030，先预览，确认后才写入。</p><div className="segmented-control"><button className={filePlatform === 'wechat' ? 'active' : ''} onClick={() => setFilePlatform('wechat')}>微信 CSV</button><button className={filePlatform === 'alipay' ? 'active' : ''} onClick={() => setFilePlatform('alipay')}>支付宝 CSV</button></div><label className="button" style={{ marginTop: 10, width: '100%' }}><Upload />选择账单文件<input type="file" accept=".csv,text/csv" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) void handleCsv(file); event.currentTarget.value = '' }} /></label>{preview && <div className="import-preview"><strong>{preview.platform === 'wechat' ? '微信' : '支付宝'} · {preview.encoding}</strong><div className="import-stats"><div className="import-stat"><strong>{preview.added.length}</strong>新增</div><div className="import-stat"><strong>{preview.duplicates.length}</strong>重复跳过</div><div className="import-stat"><strong>{preview.added.filter((item) => item.type === 'transfer').length}</strong>内部转账</div></div><button className="button primary" style={{ width: '100%', marginTop: 10 }} onClick={() => void confirmImport()}><Check />确认导入</button></div>}{importBatches.length > 0 && <div className="import-history"><span className="drawer-section-label">导入历史</span>{importBatches.slice(0, 4).map((batch) => <div className="drawer-row" key={batch.key}><div><strong>{new Intl.DateTimeFormat("zh-CN", { month: "short", day: "numeric" }).format(new Date(Number((batch.value as { createdAt?: number }).createdAt ?? Date.now())))}</strong><span> · {(batch.value as { transactionIds?: string[] }).transactionIds?.length ?? 0} 笔</span></div><button className="button quiet" onClick={() => void revertBatch(batch.key)}><RotateCcw />撤销</button></div>)}</div>}</section><section className="drawer-section"><h3>同步与备份</h3><p>每次合并都保留 updatedAt 与删除墓碑，避免另一台设备把删除记录复活。</p><div className="drawer-actions"><button className="button" onClick={() => void exportJson()}><FileJson />导出轻量 JSON</button><button className="button" onClick={() => void exportZip()}><FileArchive />导出含照片 ZIP</button><label className="button"><Upload />恢复 JSON / ZIP<input type="file" accept=".json,.zip,application/json,application/zip" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) void restoreBackup(file); event.currentTarget.value = "" }} /></label><button className="button" onClick={() => void bindSync()} disabled={!supportsDirectorySync()}><Cloud />{supportsDirectorySync() ? '绑定同步目录并合并' : '本浏览器不支持目录直绑'}</button><button className="button" onClick={() => void generateQr()}><Command />生成轻量二维码分片</button></div>{syncMessage && <div className="drawer-message">{syncMessage}</div>}<input className="drawer-text-input" placeholder="生成二维码时设置同步口令（可选）" type="password" value={qrPassword} onChange={(event) => setQrPassword(event.target.value)} />{qr && <div className="import-preview" style={{ textAlign: "center", marginTop: 10 }}><img src={qr.dataUrl} alt="拾日同步二维码" width="180" height="180" /><div className="anchor-muted">第 {qr.chunk.index + 1} / {qr.chunk.total} 片 · {qrPassword ? "已加密" : "未加密"}</div><div style={{ display: "flex", justifyContent: "center", gap: 6, marginTop: 8 }}><button className="button quiet" disabled={qr.chunk.index === 0} onClick={() => void showQr(qrChunks, qr.chunk.index - 1)}><ChevronLeft />上一片</button><button className="button quiet" disabled={qr.chunk.index >= qr.chunk.total - 1} onClick={() => void showQr(qrChunks, qr.chunk.index + 1)}><ChevronRight />下一片</button><button className="button quiet" onClick={() => void navigator.clipboard?.writeText(qr.chunk.payload)}><Copy />复制口令</button></div></div>}<textarea className="drawer-text-input" placeholder="粘贴一组二维码口令，用空格或换行分隔" value={qrPaste} onChange={(event) => setQrPaste(event.target.value)} /><button className="button" onClick={openQrCamera}><ScanLine />相机扫码（支持时）</button><input className="drawer-text-input" placeholder="接收端同步口令" type="password" value={qrImportPassword} onChange={(event) => setQrImportPassword(event.target.value)} /><button className="button" onClick={() => void importQr()} disabled={!qrPaste.trim()}><Download />合并二维码账本</button></section><section className="drawer-section"><h3>AI 解析增强（可选）</h3><p>Key 只保存在本设备。超时、CORS 或接口失败会无感退回本地规则。</p><div className="pin-form"><input placeholder="Base URL，例如 https://api.example.com" value={aiConfig.baseUrl} onChange={(event) => setAIConfig({ ...aiConfig, baseUrl: event.target.value })} /><input placeholder="Model" value={aiConfig.model} onChange={(event) => setAIConfig({ ...aiConfig, model: event.target.value })} /><input placeholder="API Key" type="password" value={aiConfig.apiKey} onChange={(event) => setAIConfig({ ...aiConfig, apiKey: event.target.value })} /><button className={`toggle ${aiConfig.enabled ? 'on' : ''}`} aria-label="启用 AI 解析" onClick={() => setAIConfig({ ...aiConfig, enabled: !aiConfig.enabled })}><span /></button><div style={{ display: 'flex', gap: 8 }}><button className="button" onClick={() => void repository.setMeta('aiConfig', aiConfig).then(() => setAIMessage('AI 设置已保存在本地'))}>保存设置</button><button className="button" onClick={() => void testAIConnection(aiConfig).then((result) => setAIMessage(result.message))}>连通性测试</button></div>{aiMessage && <div className="drawer-message">{aiMessage}</div>}</div></section><section className="drawer-section"><h3>PIN 隐私锁</h3><p>用 Web Crypto 加盐 PBKDF2 保存哈希，离开页面后内容会模糊。</p><div className="pin-form"><input inputMode="numeric" maxLength={6} placeholder="设置 4–6 位 PIN" type="password" value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, ''))} /><input inputMode="numeric" maxLength={6} placeholder="再次输入" type="password" value={pinConfirm} onChange={(event) => setPinConfirm(event.target.value.replace(/\D/g, ''))} /><button className="button primary" onClick={() => void savePin()}><KeyRound />保存 PIN</button><button className="button quiet" onClick={onLock}><Lock />立即上锁</button></div></section></div></aside>{cameraOpen && <aside className="camera-modal" aria-label="相机扫码"><div className="camera-panel"><div className="camera-head"><strong>扫描二维码分片</strong><button className="icon-button" aria-label="关闭相机" onClick={closeQrCamera}><X /></button></div><video ref={cameraVideoRef} muted playsInline /><p>把二维码放进取景框，识别后会追加到口令框。</p><button className="button" onClick={closeQrCamera}>结束扫描</button></div></aside>}</div>
}

function LockOverlay({ record, unlock }: { record: PinRecord; unlock: () => void }) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const submit = async () => { if (await verifyPin(pin, record)) { setPin(''); setError(''); unlock() } else { setError('PIN 不正确，再试一次') } }
  return <div style={{ position: 'fixed', inset: 0, zIndex: 80, display: 'grid', placeItems: 'center', background: 'var(--canvas)' }}><div style={{ width: 'min(320px, calc(100% - 40px))', textAlign: 'center' }}><BrandMark /><h1 style={{ color: 'var(--ink)', fontFamily: 'Georgia, serif', fontWeight: 400, fontSize: 32 }}>拾日已锁上</h1><p style={{ color: 'var(--muted)', fontSize: 13 }}>输入 PIN，继续回到你的账本。</p><input autoFocus inputMode="numeric" maxLength={6} type="password" value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, ''))} onKeyDown={(event) => { if (event.key === 'Enter') void submit() }} style={{ width: '100%', minHeight: 44, border: '1px solid var(--hairline)', borderRadius: 10, padding: '8px 12px', textAlign: 'center', letterSpacing: '.3em', background: 'var(--surface-warm)' }} />{error && <div style={{ color: 'var(--expense)', fontSize: 12, marginTop: 8 }}>{error}</div>}<button className="button primary" style={{ width: '100%', marginTop: 14 }} onClick={() => void submit()}><KeyRound />解锁</button></div></div>
}

export default function App() {
  const [view, setView] = useState<View>('today')
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('folio-theme') as Theme) || 'paper')
  const [collapsed, setCollapsed] = useState(false)
  const [snapshot, setSnapshot] = useState<LedgerSnapshot | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [commandOpen, setCommandOpen] = useState(false)
  const [toastState, setToastState] = useState<ToastState | null>(null)
  const [pinRecord, setPinRecord] = useState<PinRecord | null>(null)
  const [locked, setLocked] = useState(false)
  const [loading, setLoading] = useState(true)
  const refresh = useCallback(async () => { setSnapshot(await repository.snapshot()); setPinRecord(await repository.getMeta<PinRecord>('pinAuth') ?? null) }, [])
  useEffect(() => { document.documentElement.dataset.theme = theme === 'paper' ? 'paper' : 'charcoal'; localStorage.setItem('folio-theme', theme) }, [theme])
  useEffect(() => { let mounted = true; void repository.seedDemo().then(refresh).finally(() => { if (mounted) setLoading(false) }); return () => { mounted = false } }, [refresh])
  useEffect(() => { const handler = (event: KeyboardEvent) => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setCommandOpen(true) } if (event.key === 'Escape') { setCommandOpen(false); setDrawerOpen(false) } }; window.addEventListener('keydown', handler); return () => window.removeEventListener('keydown', handler) }, [])
  useEffect(() => { const handler = () => { if (document.visibilityState === 'hidden' && pinRecord) setLocked(true) }; document.addEventListener('visibilitychange', handler); return () => document.removeEventListener('visibilitychange', handler) }, [pinRecord])
  const setToast = useCallback((value: ToastState | null) => setToastState(value), [])
  const showToast = useCallback((message: string, undoable = false) => { setToastState({ message, undoable }); window.setTimeout(() => setToastState((current) => current?.message === message ? null : current), 5200) }, [])
  const undo = async () => { await undoStack.pop(); await refresh(); setToastState(null) }
  const commandItems = [{ label: '回到今日', icon: Wallet, run: () => setView('today') }, { label: '打开洞察', icon: BarChart3, run: () => setView('insights') }, { label: '打开保险箱', icon: Shield, run: () => setDrawerOpen(true) }, { label: theme === 'paper' ? '切换到炭墨主题' : '切换到暖纸主题', icon: theme === 'paper' ? Moon : Sun, run: () => setTheme(theme === 'paper' ? 'charcoal' : 'paper') }]
  if (loading || !snapshot) return <div className="loading">拾日正在翻开今天…</div>
  return <><Layout view={view} setView={setView} theme={theme} setTheme={setTheme} collapsed={collapsed} setCollapsed={setCollapsed} openVault={() => setDrawerOpen(true)} onLock={() => setLocked(Boolean(pinRecord))}>{view === 'today' && <TodayPage snapshot={snapshot} onRefresh={refresh} toast={showToast} setToast={setToast} openVault={() => setDrawerOpen(true)} />}{view === 'calendar' && <CalendarPage snapshot={snapshot} setView={setView} setToast={setToast} />}{view === 'insights' && <InsightsPage snapshot={snapshot} setToast={setToast} />}{view === 'chronicle' && <ChroniclePage snapshot={snapshot} setToast={setToast} />}</Layout><VaultDrawer open={drawerOpen} close={() => setDrawerOpen(false)} snapshot={snapshot} onRefresh={refresh} setToast={setToast} onLock={() => { setDrawerOpen(false); setLocked(Boolean(pinRecord)) }} />{toastState && <div className="toast show"><span>{toastState.message}</span>{toastState.undoable && <button onClick={() => void undo()}>撤销</button>}</div>}{commandOpen && <div className="command-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setCommandOpen(false) }}><div className="command-panel"><input autoFocus className="command-input" placeholder="跳到哪里，或做什么…" onKeyDown={(event) => { if (event.key === 'Escape') setCommandOpen(false) }} /><div className="command-list">{commandItems.map(({ label, icon: Icon, run }) => <button key={label} className="command-item" onClick={() => { run(); setCommandOpen(false) }}><Icon />{label}</button>)}</div></div></div>}{locked && pinRecord && <LockOverlay record={pinRecord} unlock={() => setLocked(false)} />}</>
}












