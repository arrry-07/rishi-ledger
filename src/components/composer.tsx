import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useApp } from '../app-context'
import { LedgerRuleError, repository, snapshotEpoch, undoStack } from '../db/repository'
import { isReady, modeOf, normalizeAIConfig, parseWithAIFallback, readImages, setActiveAIProfile, type AIConfig, type AIProfile, type AIProviderKind, type ParseMode } from '../domain/nlp/aiAdapter'
import { findAmounts } from '../domain/nlp/amount'
import { parseNaturalLanguage } from '../domain/nlp/localParser'
import { queryTransactions, type QueryResult } from '../domain/nlp/queryEngine'
import type { JournalDraft, ParseResult, QueryDSL } from '../domain/nlp/types'
import { toCents } from '../domain/money'
import type { MediaAsset, Transaction } from '../domain/types'
import { cssVars } from '../lib/css'
import { dayLabel, nowHM, rangeLabel, todayISO } from '../lib/date'
import { countRecords, handAdded, liveDraft, needsCheck, toDraft, toRecords, transferPair, wantsPhotoNote, withoutRow, type Draft, type DraftJournal, type DraftTx } from '../lib/draft'
import { triggerFeedback } from '../lib/feedback'
import { qty, uid, yuan } from '../lib/format'
import { accountFor, categoryFor, pickable } from '../lib/ledger'
import { filesToAssets } from '../lib/photos'
import { stagePendingAIConfig } from '../lib/localSettingsStore'
import { useLocalDraft, useSaveLock } from './useLocalDraft'
import { Icon, Tile } from './icons'
import { Button, Card, Grow, quiet, Rows, Tool } from './kit'
import { PendingPhotos, PhotoInput, Shot } from './photos'
import { TxRow } from './records'
import { Select } from './Select'
import { Field, InlineFeedback, Star } from './ui'
import { isNativeAndroid } from '../lib/nativeAndroid'

interface SpeechResultEvent { results: ArrayLike<ArrayLike<{ transcript: string }>> }
interface SpeechRecognitionLike { lang: string; start: () => void; onresult: ((event: SpeechResultEvent) => void) | null; onend: (() => void) | null; onerror: (() => void) | null }
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike

const TAG = /#([^\s#，。,.；;！!？?]+)/g
/** #标签 先摘出来，剩下的原样交给解析器。 */
function takeTags(input: string): { text: string; tags: string[] } {
  return { text: input.replace(TAG, '').trim(), tags: [...new Set([...input.matchAll(TAG)].map((match) => match[1]))] }
}

export const AI_PROVIDER_NAMES: Record<AIProviderKind, string> = {
  zhipu: '智谱',
  openai_compatible: '自定义接口',
  local_magpie: '本机接口',
  local_model: '本机接口',
  rules: '本地规则'
}

export function canUseLocalApi(): boolean {
  return !isNativeAndroid() && typeof location !== 'undefined' && ['localhost', '127.0.0.1'].includes(location.hostname)
}

function displayProfileName(profile: AIProfile): string {
  const name = profile.name.trim()
  if (profile.providerKind === 'local_magpie' && name === 'Magpie') return '本机网关'
  return name
}

export function aiProfileKeyStatus(profile: AIProfile): string {
  if (profile.providerKind === 'rules') return '离线可用'
  if (profile.providerKind === 'local_model' || profile.providerKind === 'local_magpie') {
    return profile.apiKey.trim() ? '已填 Key' : '免 Key'
  }
  return profile.apiKey.trim() ? '已填 Key' : '未填 Key'
}

export function aiProfileOptionLabel(profile: AIProfile): string {
  const provider = AI_PROVIDER_NAMES[profile.providerKind]
  const name = displayProfileName(profile)
  if (profile.providerKind === 'rules') {
    return `${name && name !== '本地规则' ? `${name} · 本地规则` : '本地规则'} · 离线可用`
  }
  const head = !name || name === provider ? provider : `${name} · ${provider}`
  const isUnconfigured = (profile.providerKind === 'openai_compatible' || profile.providerKind === 'local_model')
    && !profile.baseUrl.trim() && !profile.model.trim() && !profile.apiKey.trim()
  if (isUnconfigured) return `${head} · 未配置`
  const model = profile.model.trim() || '未填模型'
  return `${head} · ${model} · ${aiProfileKeyStatus(profile)}`
}

export function AIProfileSelect({ id, config, label = '当前 API 配置', className = '', disabled, onChange }: {
  id?: string
  config: AIConfig | undefined
  label?: string
  className?: string
  disabled?: boolean
  onChange: (profileId: string) => void
}) {
  const normalized = normalizeAIConfig(config)
  const value = normalized.activeProfileId ?? ''
  const allowLocal = canUseLocalApi()
  const profiles = normalized.profiles.filter((profile) => {
    if (allowLocal) return true
    if (profile.id === value) return true
    return profile.providerKind !== 'local_model' && profile.providerKind !== 'local_magpie'
  })
  return <Select id={id} className={`ai-sel ${className}`.trim()} aria-label={label} value={value} disabled={disabled} onChange={(event) => { if (event.target.value) onChange(event.target.value) }}>
    {!value && <option value="">未选择配置（本地规则）</option>}
    {profiles.map((profile) => <option key={profile.id} value={profile.id}>{aiProfileOptionLabel(profile)}</option>)}
  </Select>
}

export interface Saved { date: string; ids: string[] }

/** 读图要等很久，记下点按钮那一刻页面上的内容；返回时有一样变了，结果就作废。 */
interface Shown { input: string; photos: MediaAsset[]; date: string; mode: 'natural' | 'manual'; draft: Draft | null }
const unchanged = (a: Shown, b: Shown) => a.input === b.input && a.photos === b.photos && a.date === b.date && a.mode === b.mode && a.draft === b.draft

function emptyComposer(date: string) {
  return {
    date, mode: 'natural' as 'natural' | 'manual', input: '', draft: null as Draft | null,
    photos: [] as MediaAsset[],
    // target 是转账的转入账户；旧版本存下的草稿没有它
    manual: { type: 'expense' as Transaction['type'], amount: '', category: '', account: '', target: '', note: '', worthy: false }
  }
}

type ComposerDraft = ReturnType<typeof emptyComposer>
export function hasPendingEntry(value: unknown): boolean {
  const data = value as ComposerDraft
  return Boolean(data.input?.trim() || data.draft || data.photos?.length || data.manual?.amount || data.manual?.note || data.manual?.worthy)
}

/** 记一笔的全部状态：今日页和「补一条」抽屉共用。 */
export function useComposer(initial: string, onSaved: (saved: Saved) => void, drawer = false) {
  const { snapshot, ix, refresh, toast, setBusyActivity } = useApp()
  const [busy, setBusy] = useState(false)
  const [listening, setListening] = useState(false)
  const [answer, setAnswer] = useState<{ query: QueryDSL; result: QueryResult; notices?: string[] } | null>(null)
  const request = useRef<AbortController | null>(null)
  const [imageRead, setImageRead] = useState<{ of: Shown; error?: string } | null>(null)
  const asked = useRef<Shown | null>(null)
  const cancel = () => {
    request.current?.abort()
    request.current = null
    asked.current = null
    setImageRead(null)
    setBusy(false)
  }
  const local = useLocalDraft(`${drawer ? 'compose' : 'today'}:${initial}`, emptyComposer(initial), {
    onConflict: () => { cancel(); setAnswer(null) }
  })
  const { date, mode, input, draft, photos, manual } = local.value
  const setInput = local.field('input')
  const setDraft = local.field('draft')
  const setPhotos = local.field('photos')
  const setManual = local.field('manual')
  const { saving, run } = useSaveLock()
  const refocus = useRef(false)
  useLayoutEffect(() => {
    if (local.ready && !saving && refocus.current) { refocus.current = false; document.getElementById('cin')?.focus() }
  }, [saving, local.ready])
  useLayoutEffect(() => {
    setAnswer(null)
    setBusy(false)
    setImageRead(null)
    return () => { request.current?.abort(); asked.current = null }
  }, [initial])

  // 只有用户自己配齐了接口才会外发；否则全程本地规则，可以边写边列
  const config = snapshot.meta.find((item) => item.key === 'aiConfig')?.value as AIConfig | undefined
  const parseMode: ParseMode = modeOf(config)
  const canRead = isReady(config)
  const shown = useRef<Shown | null>(null)
  const now: Shown = { input, photos, date, mode, draft }
  // 离开页面或关掉抽屉后 shown 是 null，晚到的结果没有地方可写
  useLayoutEffect(() => { shown.current = now; return () => { shown.current = null } })
  // categoryRows 含已删除的：入账只认在用分类，查账连删掉的也认
  const context = useMemo(() => ({ date, accounts: ix.accounts.map((item) => item.name), categories: ix.categories.map((item) => item.name), categoryRows: snapshot.categories }), [date, ix, snapshot.categories])
  const live = useMemo(() => { const { text } = takeTags(input); return text ? parseNaturalLanguage(text, context) : null }, [input, context])

  /** 只有照片没有文字时，记成一条「某月某日的照片」。 */
  const photoNote = (tags: string[]): JournalDraft => ({ id: '', date, title: `${dayLabel(date)}的照片`, body: '', tags, highlight: false, linkedTransactionIndexes: [], source: 'local' })
  const relist = (previous: Draft | null) => {
    const { text, tags } = takeTags(input)
    const read: ParseResult = text ? parseNaturalLanguage(text, context) : { kind: 'entry', source: 'local', rawText: '', transactions: [], journals: photos.length && wantsPhotoNote(previous) ? [photoNote(tags)] : [] }
    if (read.kind === 'query') return handAdded(previous)
    const next = liveDraft(previous, read, snapshot, date, tags)
    return next && { ...next, from: input }
  }
  // 边写边列：文字、照片或日期一变就重新列。大模型列出来的不动
  useLayoutEffect(() => {
    if (!local.ready || canRead || mode !== 'natural' || draft && !draft.live) return
    const next = relist(draft)
    if (JSON.stringify(next) !== JSON.stringify(draft)) setDraft(next)
  }, [local.ready, canRead, mode, input, photos.length > 0, date])

  const reset = async () => { cancel(); setAnswer(null); await local.reload() }
  const clearDraft = () => {
    const saved = local.value
    cancel()
    setAnswer(null)
    void local.clear().then((cleared) => {
      if (!cleared) return
      undoStack.push({ label: '清空草稿', epoch: cleared.epoch, undo: () => local.restore(saved, cleared) })
      toast('草稿已清空', true)
    })
  }
  const afterCommit = (remaining?: ComposerDraft) => {
    cancel()
    local.reset(remaining)
    setAnswer(null)
    refocus.current = !drawer && (mode === 'manual' || matchMedia('(pointer: fine)').matches)
  }
  const setMode = (next: 'natural' | 'manual') => { cancel(); local.field('mode')(next); setAnswer(null) }

  const addFiles = async (files: File[]) => {
    try {
      const assets = await filesToAssets(files, [...ix.assets, ...photos])
      setPhotos((current) => [...current, ...assets.filter((item) => !current.some((entry) => entry.id === item.id))])
    } catch (error) { toast(error instanceof Error ? error.message : '图片没有读出来') }
  }

  const recognize = async (localOnly = false) => {
    const { text, tags } = takeTags(input)
    if (saving || (busy && !localOnly)) return
    cancel()
    if (!text) {
      if (!photos.length) { if (tags.length) toast('只有标签，再写点什么才能记'); return }
      setAnswer(null)
      setDraft(canRead ? { ...toDraft({ kind: 'entry', source: 'local', rawText: '', transactions: [], journals: [photoNote(tags)] }, snapshot, date, []), from: input } : relist(null))
      return
    }
    // 取消过清单、文字没变，再点一次就重新列出来
    if (!canRead && live?.kind !== 'query') { setAnswer(null); setDraft(relist(null)); return }
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    try {
      const config = localOnly ? undefined : await repository.getMeta<AIConfig>('aiConfig')
      if (controller.signal.aborted) return
      const { result, error } = localOnly ? { result: parseNaturalLanguage(text, context), error: undefined }
        : await parseWithAIFallback(text, config, context, undefined, controller.signal)
      if (controller.signal.aborted || !shown.current || !unchanged(now, shown.current)) return
      if (error) toast(`这次用了本地规则：${error}`)
      if (result.kind === 'query' && result.query) { setDraft(handAdded(draft)); setAnswer({ query: result.query, result: queryTransactions(ix.tx, result.query, snapshot.categories, snapshot.accounts), notices: result.notices }) }
      else { setAnswer(null); setDraft({ ...toDraft(result, snapshot, date, tags), from: input }) }
    } finally { if (request.current === controller) { request.current = null; setBusy(false) } }
  }

  /** 只有点「读取图片」才会走到这里：附图和文字识别都不发图片。 */
  const readPhotos = async () => {
    if (busy || asked.current && unchanged(asked.current, now)) return
    cancel()
    const controller = new AbortController()
    request.current = controller
    const of = now
    asked.current = of
    setImageRead({ of })
    const current = () => asked.current === of && shown.current !== null && unchanged(of, shown.current)
    const { text, tags } = takeTags(of.input)
    try {
      const config = await repository.getMeta<AIConfig>('aiConfig')
      if (!current()) return
      const result = await readImages(of.photos.map((item) => item.blob), text, config, context, undefined, controller.signal)
      if (!current()) return
      setAnswer(null)
      setDraft({ ...toDraft(result, snapshot, date, tags), fromImage: true, from: input })
    } catch (error) {
      if (current()) setImageRead({ of, error: error instanceof Error ? error.message : '原因不明' })
    } finally {
      if (asked.current === of) { request.current = null; asked.current = null; setImageRead((value) => value?.error ? value : null) }
    }
  }

  const freshPhotos = () => photos.filter((item) => !ix.asset(item.id))

  const commit = () => run(async () => {
    if (!draft || busy || reading) return
    if (needsCheck(draft)) { toast('先核对标红的金额'); return }
    const { transactions, journals } = toRecords(draft, snapshot, photos.map((item) => item.id), draft.date === todayISO())
    if (!transactions.length && !journals.length) { toast('还没有可以入账的内容'); return }
    const expectedEpoch = await local.prepareSubmit()
    if (!expectedEpoch) return
    const keepManual = manual.amount || manual.note || manual.worthy || manual.category || manual.account || manual.type !== 'expense'
    const remaining = keepManual ? { ...local.value, input: '', draft: null, photos: [] } : undefined
    try {
      await repository.putBatch(transactions, journals, uid('batch'), freshPhotos(), { key: local.key, expectedEpoch, remaining })
    } catch (error) {
      if (error instanceof LedgerRuleError && error.code === 'stale_epoch') {
        await local.conflict(expectedEpoch)
        return
      }
      throw error
    }
    afterCommit(remaining)
    await refresh()
    void triggerFeedback('stamp')
    onSaved({ date: draft.date, ids: [...transactions, ...journals].map((item) => item.id) })
    toast(`记下了${transactions.length ? ` ${qty(transactions.length, '笔账')}` : ''}${transactions.length && journals.length ? '、' : journals.length ? ' ' : ''}${journals.length ? qty(journals.length, '条记事') : ''}`, true)
  }, '没有保存成功，刚填的还在，再试一次；一直不行就看看手机空间')

  const saveManual = () => {
    const amountCents = toCents(manual.amount)
    if (amountCents <= 0) { toast('先填一个大于 0 的金额'); return false }
    void run(async () => {
      const { type } = manual
      const pair = type === 'transfer' ? transferPair(ix.accounts, manual.account, manual.target) : undefined
      if (pair && !pair.target) { toast('转账要两个账户，先去加账户'); return }
      const expectedEpoch = await local.prepareSubmit()
      if (!expectedEpoch) return
      const category = type === 'transfer' ? categoryFor(snapshot.categories, '内部转账')
        : manual.category ? categoryFor(snapshot.categories, manual.category, type) : pickable(ix.categories, type)[0]
      const id = uid('tx')
      const remaining = { ...local.value, manual: { ...manual, amount: '', note: '', worthy: false }, photos: [] }
      try {
        await repository.putBatch([{
          id, date, time: date === todayISO() ? nowHM() : '', type, amountCents, categoryId: category?.id ?? '', accountId: (pair ? pair.source : accountFor(snapshot.accounts, manual.account))?.id ?? '', targetAccountId: pair?.target?.id,
          note: manual.note.trim() || (pair ? '账户间转账' : category?.name || '日常消费'), tags: [], worthy: !pair && manual.worthy, source: 'manual', assetIds: photos.map((item) => item.id), updatedAt: Date.now(), deletedAt: null
        }], [], uid('batch'), freshPhotos(), { key: local.key, expectedEpoch, remaining })
      } catch (error) {
        if (error instanceof LedgerRuleError && error.code === 'stale_epoch') {
          await local.conflict(expectedEpoch)
          return
        }
        throw error
      }
      afterCommit(remaining)
      await refresh()
      void triggerFeedback('stamp')
      onSaved({ date, ids: [id] })
      toast(`记下了 ${qty(1, '笔账')}`, true)
    }, '没有保存成功，刚填的还在，再试一次；一直不行就看看手机空间')
    return true
  }

  const listen = () => {
    const host = window as Window & { SpeechRecognition?: SpeechRecognitionConstructor; webkitSpeechRecognition?: SpeechRecognitionConstructor }
    const Recognition = host.SpeechRecognition ?? host.webkitSpeechRecognition
    if (!Recognition) { toast('这个浏览器不支持语音识别，可以用键盘自带的语音输入'); return }
    const recognition = new Recognition()
    recognition.lang = 'zh-CN'
    recognition.onresult = (event) => { const transcript = event.results[0]?.[0]?.transcript; if (transcript) setInput((current) => `${current}${current ? '，' : ''}${transcript}`) }
    recognition.onend = () => setListening(false)
    recognition.onerror = () => { setListening(false); toast('没有听清，再试一次') }
    setListening(true)
    recognition.start()
  }

  const sameAsRead = Boolean(imageRead && unchanged(imageRead.of, now))
  const reading = sameAsRead && !imageRead?.error
  const imageError = sameAsRead ? imageRead?.error : undefined
  const imageDropped = Boolean(imageRead && !imageRead.error && !sameAsRead)
  useEffect(() => {
    setBusyActivity({ recognizing: busy || reading })
    return () => setBusyActivity({ recognizing: false })
  }, [busy, reading, setBusyActivity])

  const switchProfile = async (profileId: string) => {
    const epoch = snapshotEpoch(snapshot)
    const latest = normalizeAIConfig(await repository.getMeta<AIConfig>('aiConfig'))
    const next = setActiveAIProfile(latest, profileId)
    stagePendingAIConfig(next, epoch)
    await repository.setMeta('aiConfig', next)
    await refresh()
    const active = next.profiles.find((item) => item.id === next.activeProfileId)
    if (active) toast(`已切换到${active.name}`)
  }

  const setDate = (next: string) => local.change({ date: next, draft: draft ? { ...draft, date: next } : null })
  return { ready: local.ready, dirty: local.dirty && hasPendingEntry(local.value), reset, clearDraft, saving, cancel, setDate, date, mode, setMode, input, setInput, busy, listening, listen, live, draft, setDraft, answer, setAnswer, photos, setPhotos, addFiles, recognize, commit, manual, setManual, saveManual, config, parseMode, canRead, switchProfile, readPhotos, reading, imageError, imageDropped }
}

export type Composer = ReturnType<typeof useComposer>

/** 把认出来的金额描一层底色，垫在输入框文字下面，也用它撑开高度。 */
function Mirror({ text, highlight = true }: { text: string; highlight?: boolean }) {
  if (!highlight) return <div className="mirror" aria-hidden="true">{text}{' '}</div>
  const parts: ReactNode[] = []
  let at = 0
  for (const hit of findAmounts(text)) { parts.push(text.slice(at, hit.start), <mark key={hit.start}>{text.slice(hit.start, hit.end)}</mark>); at = hit.end }
  return <div className="mirror" aria-hidden="true">{parts}{text.slice(at)}{' '}</div>
}

const NO_READ: Record<ParseMode, string> = {
  zhipu: '想从图片里读账目，先到「设置 → 识别方式」填智谱 API Key。',
  rules: '想从图片里读账目，先到「设置 → 识别方式」选智谱或其他能读图的接口。',
  local: '想从图片里读账目，先到「设置 → 识别方式」把接口信息填完整。',
  custom: '想从图片里读账目，先到「设置 → 识别方式」把接口信息填完整。'
}
const RECEIVER: Record<ParseMode, string> = { zhipu: '智谱', rules: '', local: '本机接口', custom: '你配置的接口' }

function Photos({ c }: { c: Composer }) {
  if (!c.photos.length) return null
  return <div className="pics">
    <PendingPhotos assets={c.photos} onRemove={(id) => c.setPhotos((current) => current.filter((item) => item.id !== id))} />
    {c.mode === 'natural' && (c.canRead
      ? <div className="hintline"><p>{c.parseMode === 'zhipu' ? '点「读取图片」才会把图片和文字发给智谱，由本站转发，不保存。' : '点「读取图片」才会把图片和文字发给你配置的接口，需要支持图片的模型。'}不读也可以直接把图存下来。</p><Button small disabled={c.reading || c.busy} onClick={() => void c.readPhotos()}>{c.reading ? '读取中' : '读取图片'}</Button></div>
      : <p className="hintline">{NO_READ[c.parseMode]}</p>)}
    {c.imageDropped && <p className="hintline" role="status">内容改过了，刚才那次读取的结果不会使用。</p>}
    {c.imageError && <p className="hintline bad" role="alert">没读出来：{c.imageError}。图片和文字都还在。</p>}
  </div>
}

function Manual({ c, bare, amountError, amountErrorId }: { c: Composer; bare?: boolean; amountError?: string; amountErrorId?: string }) {
  const { ix, go } = useApp()
  const { manual } = c
  const set = (patch: Partial<Composer['manual']>) => c.setManual((current) => ({ ...current, ...patch }))
  const pair = manual.type === 'transfer' ? transferPair(ix.accounts, manual.account, manual.target) : undefined
  const account = (label: string, value: string | undefined, options: typeof ix.accounts, key: 'account' | 'target') =>
    <Field label={label}><Select aria-label={label} value={value} onChange={(event) => set({ [key]: event.target.value })}>{options.map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}</Select></Field>
  return <div className="manual">
    <Field label="类型"><Select aria-label="类型" value={manual.type} onChange={(event) => set({ type: event.target.value as Transaction['type'], category: '' })}><option value="expense">支出</option><option value="income">收入</option><option value="transfer">转账</option></Select></Field>
    <Field label="金额（元）" error={amountError} errorId={amountErrorId}><input type="text" id={bare ? 'cin-drawer' : 'cin'} data-autofocus className="num" inputMode="decimal" placeholder="0.00" aria-invalid={amountError ? true : undefined} aria-describedby={amountError ? amountErrorId : undefined} value={manual.amount} onChange={(event) => set({ amount: event.target.value })} /></Field>
    {manual.type !== 'transfer' && <Field label="分类"><Select aria-label="分类" value={manual.category} onChange={(event) => set({ category: event.target.value })}>{pickable(ix.categories, manual.type).map((item, index) => <option key={item.id} value={index === 0 ? '' : item.name}>{item.name}</option>)}</Select></Field>}
    {account(pair ? '转出账户' : '账户', manual.account || accountFor(ix.accounts, '')?.name, ix.accounts, 'account')}
    {pair?.target && account('转入账户', pair.target.name, pair.others, 'target')}
    <div className="broad"><Field label="备注"><input type="text" placeholder={pair ? '可以不写' : '这笔钱去了哪里'} value={manual.note} onChange={(event) => set({ note: event.target.value })} /></Field></div>
    {!pair && <label className="check"><input type="checkbox" checked={manual.worthy} onChange={(event) => set({ worthy: event.target.checked })} />值得的花费</label>}
    {pair && !pair.target && <p className="hintline broad" role="status"><span>转账要两个账户，现在只有一个。先去加账户。</span><Button small onClick={() => go('settings', 'accounts')}>去加账户</Button></p>}
  </div>
}

export function ComposerCard({ c, bare, placeholder }: { c: Composer; bare?: boolean; placeholder: string }) {
  const { open } = useApp()
  const id = bare ? 'cin-drawer' : 'cin'
  const amountErrId = useId()
  const [manualError, setManualError] = useState('')
  useLayoutEffect(() => {
    if (bare && c.ready) document.getElementById('cin-drawer')?.focus({ preventScroll: true })
  }, [bare, c.ready])
  useLayoutEffect(() => {
    if (manualError && toCents(c.manual.amount) > 0) setManualError('')
  }, [manualError, c.manual.amount])
  if (!c.ready) return null
  const manual = c.mode === 'manual'
  const listed = !manual && c.draft !== null
  const asking = c.live?.kind === 'query'
  // 清单还留着时查账的按钮也要露出来；外发的方式由清单里的提示来问
  const query = asking && !manual && !c.canRead && (!c.draft || Boolean(c.draft.live) || c.draft.from !== c.input)
  const submitManual = () => {
    if (!c.saveManual()) {
      setManualError('先填一个大于 0 的金额')
      const input = document.getElementById(id)
      input?.scrollIntoView({ block: 'center', behavior: quiet() ? 'auto' : 'smooth' })
      input?.focus()
    } else setManualError('')
  }
  const main = () => {
    if (manual) return submitManual()
    if (!c.input.trim() && !c.photos.length) return document.getElementById(id)?.focus()
    void c.recognize()
  }
  const onKey = (event: KeyboardEvent) => {
    if (!(event.metaKey || event.ctrlKey) || event.key !== 'Enter') return
    event.preventDefault()
    event.stopPropagation()
    if (c.saving || c.busy || c.reading || event.repeat) return
    // 文字已经换成问账的句子，回车就是问，不能把之前列的入了账
    const ask = asking && (query || c.draft !== null && c.draft.from !== c.input)
    if (manual) submitManual()
    else void (c.draft && !ask ? c.commit() : c.recognize())
  }
  const sends = c.canRead && !manual && !listed && !c.busy && c.live !== null
  return <section className={`say composer ${bare ? 'bare' : 'card'}`} aria-label="记一笔" inert={c.saving} onKeyDown={onKey}>
    {manual ? <Manual c={c} bare={bare} amountError={manualError} amountErrorId={amountErrId} /> : <div className="paper"><Mirror text={c.input || placeholder} highlight={Boolean(c.input)} /><textarea id={id} data-autofocus aria-label="写一段话" rows={2} value={c.input} onChange={(event) => c.setInput(event.target.value)} placeholder={placeholder} /></div>}
    <Photos c={c} />
    {(c.busy || c.reading) && <div className="hintline ai-busy" role="status"><span className="ai-track" aria-hidden="true"><i /></span><span>{c.reading ? '正在读图片，要等一会儿' : '正在识别'}</span><Button small onClick={c.cancel}>取消识别</Button>{c.live && <Button small onClick={() => void c.recognize(true)}>先用本地结果</Button>}</div>}
    {sends && <p className="hintline">点「{asking ? '查账' : '记下'}」会把这段话发给{RECEIVER[c.parseMode]}{asking ? '' : '识别，列出来再确认一次'}。</p>}
    <div className="bar">
      <PhotoInput className="tool" onFiles={(files) => void c.addFiles(files)}><Icon name="photo" /><span>加图</span></PhotoInput>
      <Tool label="导入文件" onClick={() => open({ kind: 'import' })}><Icon name="bill" /><span>导文件</span></Tool>
      {!manual && <Tool label="语音输入" className={c.listening ? 'live' : ''} onClick={c.listen}><Icon name="mic" /><span>{c.listening ? '在听' : '说话'}</span></Tool>}
      <Tool className="words" onClick={() => { setManualError(''); c.setMode(manual ? 'natural' : 'manual') }}><Icon name={manual ? 'write' : 'form'} /><span>{manual ? '写一段话' : '逐项填'}</span></Tool>
      {c.dirty && !listed && <button type="button" className="quiet" onClick={c.clearDraft}>清空草稿</button>}
      {(!listed || query) && <Button kind="pri" disabled={c.busy || c.saving} title="Ctrl + 回车" onClick={main}>{c.busy ? '识别中' : asking && !manual ? '查账' : '记下'}</Button>}
    </div>
    {!manual && <div className="api-strip">
      <i className={`api-dot ${c.canRead ? 'is-live' : 'is-local'}`} aria-hidden="true" />
      <span className="mu xs">识别</span>
      <AIProfileSelect config={c.config} label="记账栏 API 配置" disabled={c.busy || c.reading || c.saving} onChange={(id) => void c.switchProfile(id)} />
    </div>}
    <Rows scope={c.date}>{listed && <Grow id="review"><DraftReview c={c} bare={bare} /></Grow>}</Rows>
  </section>
}

/** 文字大约占几个字宽，给不支持 field-sizing 的浏览器定输入框宽度。 */
const width = (text: string) => cssVars({ '--n': Math.max(1, [...text].reduce((sum, char) => sum + (char.charCodeAt(0) > 255 ? 1 : .58), 0)) })
const Choice = ({ label, value, options, onChange }: { label: string; value?: string; options: string[]; onChange: (value: string) => void }) =>
  <Select className="ed" variant="inline" aria-label={label} value={value} style={width(value ?? '')} onChange={(event) => onChange(event.target.value)}>{options.map((item) => <option key={item}>{item}</option>)}</Select>
const Remove = ({ label, onClick }: { label: string; onClick: () => void }) => <button type="button" className="x" aria-label={label} title={label} onClick={onClick}><Icon name="close" /></button>

/** 会记成这样：每一项看着是带虚线的文字，点进去就能改。 */
function DraftReview({ c, bare }: { c: Composer; bare?: boolean }) {
  const { ix, open } = useApp()
  const draft = c.draft
  if (!draft) return null
  const setTx = (id: string, patch: Partial<DraftTx>) => c.setDraft({ ...draft, tx: draft.tx.map((item) => item.id === id ? { ...item, ...patch } : item) })
  const setJournal = (id: string, patch: Partial<DraftJournal>) => c.setDraft({ ...draft, journals: draft.journals.map((item) => item.id === id ? { ...item, ...patch } : item) })
  const flip = (item: DraftTx) => { const type = item.type === 'income' ? 'expense' : 'income'; setTx(item.id, { type, category: pickable(ix.categories, type)[0]?.name ?? '' }) }
  const accounts = ix.accounts.map((item) => item.name)
  const addTx = () => c.setDraft({ ...draft, tx: [...draft.tx, { id: uid('tx'), type: 'expense', amount: '', category: pickable(ix.categories, 'expense')[0]?.name ?? '', account: accountFor(ix.accounts, '')?.name ?? '', note: '', tags: [], worthy: false, time: nowHM() }] })
  const addJournal = () => c.setDraft({ ...draft, journals: [...draft.journals, { id: uid('journal'), title: '', body: '', tags: [], highlight: false }] })
  const tags = [...new Set([...draft.tx, ...draft.journals].flatMap((item) => item.tags))]
  const count = countRecords(draft)
  const checkCount = draft.tx.filter((item) => item.check).length
  const checking = needsCheck(draft)
  const jumpToCheck = () => {
    const row = document.querySelector<HTMLElement>('.review .line.chk')
    if (!row) return
    row.scrollIntoView({ block: 'center', behavior: quiet() ? 'auto' : 'smooth' })
    row.querySelector<HTMLInputElement>('.ed.amt')?.focus({ preventScroll: true })
  }
  // 会自己跟着文字重列的不用提示。没记下原文的是旧版本留下的清单，分不清文字改没改过
  const known = draft.from !== undefined
  const stale = !(draft.live && !c.canRead) && (known ? draft.from !== c.input : c.input.trim() !== '')
  const again = c.live?.kind === 'query' ? '查账' : '重新识别'
  return <section className="review" aria-label="等你确认" ref={(node) => { if (node && !node.dataset.seen) { node.dataset.seen = '1'; if (!draft.live) node.scrollIntoView({ block: 'nearest', behavior: quiet() ? 'auto' : 'smooth' }) } }}>
    <h2>会记成这样<small>{draft.source === 'ai' ? '这次用大模型识别，' : ''}带虚线的可以点开改</small><button type="button" className="quiet" onClick={c.clearDraft}>清空草稿</button></h2>
    {!bare && <InlineFeedback />}
    {draft.notices?.map((text) => <p className="hintline bad" key={text} role="status">{text}</p>)}
    {draft.fromImage && c.photos.length > 0 && draft.notices?.some((text) => text.includes('不止一个日期')) && <div className="hintline"><span>想保留每笔各自日期，可以切到多日审核台。</span><Button small onClick={() => open({ kind: 'import', initialImages: c.photos.map((item) => item.blob) })}>按多日审核导入</Button></div>}
    {stale && <div className="hintline"><span>{known ? '文字后来改过，下面还是按原来那段列的。' : '下面是之前列的，不会跟着文字变。'}{c.live && c.canRead && `点「${again}」会发给${RECEIVER[c.parseMode]}。`}</span>{(c.live || c.photos.length > 0) && <Button small disabled={c.busy || c.reading} onClick={() => void c.recognize()}>{again}</Button>}</div>}
    {draft.fromImage && c.photos.length > 0 && <details className="shots"><summary>看原图，对照金额</summary><div>{c.photos.map((item) => <Shot key={item.id} asset={item} />)}</div></details>}
    <Rows className="lines">{draft.tx.map((item) => {
      const badge = ix.badge(categoryFor(ix.categories, item.category, item.type === 'income' ? 'income' : 'expense')?.id ?? '', item.type)
      return <Grow key={item.id} id={item.id}><div className={`line ${item.check ? 'chk' : ''}`}>
        <Tile name={badge.icon} color={badge.color} />
        <div className="what">
          <input type="text" className="ed name" aria-label="备注" placeholder={item.category || '备注'} style={width(item.note || item.category)} value={item.note} onChange={(event) => setTx(item.id, { note: event.target.value })} />
          {item.type === 'transfer' ? <><span>转账</span><span className="pairs">从<Choice label="转出账户" value={item.account} options={accounts} onChange={(account) => setTx(item.id, { account })} /></span><span className="pairs">到<Choice label="转入账户" value={item.targetAccount} options={accounts} onChange={(targetAccount) => setTx(item.id, { targetAccount })} /></span></>
            : <><button type="button" className="ed" title="切换收入 / 支出" style={width('支出')} onClick={() => flip(item)}>{item.type === 'income' ? '收入' : '支出'}</button>
              <Choice label="分类" value={item.category} options={pickable(ix.categories, item.type).map((entry) => entry.name)} onChange={(category) => setTx(item.id, { category })} />
              <Choice label="账户" value={item.account} options={accounts} onChange={(account) => setTx(item.id, { account })} /></>}
        </div>
        <div className="sum-in"><input type="text" className="ed amt" inputMode="decimal" aria-label="金额" placeholder="填金额" aria-describedby={item.check ? `chk-${item.id}` : undefined} style={width(item.amount)} value={item.amount} onChange={(event) => setTx(item.id, { amount: event.target.value, check: undefined })} /></div>
        <Star on={item.worthy} label="值得的花费" onClick={() => setTx(item.id, { worthy: !item.worthy })} />
        <Remove label="去掉这笔" onClick={() => c.setDraft(withoutRow(draft, item.id))} />
        {item.check && <p className="warn" id={`chk-${item.id}`}><Icon name="warn" /><span>请核对：{item.check}</span><button type="button" onClick={() => setTx(item.id, { check: undefined })}>没问题</button></p>}
      </div></Grow>
    })}
    {draft.journals.map((item) => <Grow key={item.id} id={item.id}><div className="line">
      <Tile name="review" color="var(--ac)" />
      <div className="what">
        <input type="text" className="ed own" aria-label="记事标题" placeholder="标题" style={width(item.title)} value={item.title} onChange={(event) => setJournal(item.id, { title: event.target.value })} />
        <span>记事</span>
        <input type="text" className="ed" aria-label="记事正文" placeholder="正文，可以不写" style={width(item.body || '正文，可以不写')} value={item.body} onChange={(event) => setJournal(item.id, { body: event.target.value })} />
      </div>
      <span />
      <Star on={item.highlight} label="有意义的事" onClick={() => setJournal(item.id, { highlight: !item.highlight })} />
      <Remove label="去掉这条" onClick={() => c.setDraft(withoutRow(draft, item.id))} />
    </div></Grow>)}</Rows>
    {(tags.length > 0 || c.photos.length > 0) && <p className="belong">{tags.length > 0 && `标签：${tags.map((tag) => `#${tag}`).join(' ')}　`}{c.photos.length > 0 && `${qty(c.photos.length, '张图片')}会挂在${draft.journals.length ? '第一条记事' : '第一笔账'}上`}</p>}
    <div className="review-tools">
      <Button small onClick={addTx}>加一笔</Button><Button small onClick={addJournal}>加记事</Button>
      {(!bare || draft.date !== c.date) && <label className="whenpick">记到<b>{draft.date.slice(0, 4) === todayISO().slice(0, 4) ? '' : `${draft.date.slice(0, 4)}年`}{dayLabel(draft.date)}</b><input type="date" aria-label="记到哪一天" value={draft.date} onClick={(event) => { try { event.currentTarget.showPicker() } catch { /* 不支持就用键盘改 */ } }} onChange={(event) => { if (event.target.value) c.setDraft({ ...draft, date: event.target.value }) }} /></label>}
    </div>
    <footer>
      <Button onClick={() => c.setDraft(null)}>取消</Button>
      <Button kind="pri" disabled={!count || c.saving || c.busy || c.reading} title={checking ? '跳到需要核对的金额' : 'Ctrl + 回车'} onClick={() => checking ? jumpToCheck() : void c.commit()}>{checking ? `还有 ${qty(checkCount, '处')}要核对` : `记下${count > 0 ? `这 ${qty(count, '条')}` : ''}`}</Button>
    </footer>
  </section>
}

export function QueryAnswer({ c }: { c: Composer }) {
  if (!c.answer) return null
  const { query, result, notices } = c.answer
  const range = query.dateRange && rangeLabel(query.dateRange.from, query.dateRange.to, todayISO())
  const name = { income: '收入', expense: '支出', transfer: '转账', net: '结余' }[query.flow ?? 'expense']
  const main = query.aggregation === 'count' ? qty(result.count, '笔') : yuan(query.aggregation === 'avg' ? result.averageCents : result.totalCents)
  const title = `${range}的${query.accountNames ? `${query.accountNames.join('、')}` : ''}${query.worthyOnly ? '值得的' : ''}${query.categoryNames?.join('、') ?? ''}${name}${query.aggregation === 'avg' ? query.perDay ? '，平均每天' : '，平均每笔' : ''}`
  return <Card className="list answer" label="查账结果" title={title} extra={<Tool label="关闭查账结果" onClick={() => c.setAnswer(null)}><Icon name="close" /></Tool>}>
    <div aria-live="polite">
      <p className="num big">{main}</p>
      {notices?.map((text) => <p className="hintline bad" key={text}>{text}</p>)}
      <p className="mu sm">{query.aggregation === 'count' ? `合计 ${yuan(result.totalCents)}` : `共 ${qty(result.count, '笔')}`}{result.compareTotalCents !== undefined && `，前一段 ${yuan(result.compareTotalCents)}，${(result.deltaCents ?? 0) >= 0 ? '多' : '少'} ${yuan(Math.abs(result.deltaCents ?? 0))}`}</p>
    </div>
    <div className="rows">{result.matches.slice(-5).reverse().map(({ transaction }) => <TxRow key={transaction.id} item={transaction} dated />)}</div>
    {result.matches.length > 5 && <p className="foot-note">还有 {qty(result.matches.length - 5, '笔')}没有列出</p>}
  </Card>
}
