import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useApp } from '../app-context'
import { repository } from '../db/repository'
import { isReady, modeOf, parseWithAIFallback, readImages, type AIConfig, type ParseMode } from '../domain/nlp/aiAdapter'
import { parseNaturalLanguage } from '../domain/nlp/localParser'
import { queryTransactions, type QueryResult } from '../domain/nlp/queryEngine'
import type { QueryDSL } from '../domain/nlp/types'
import { sumCents, toCents } from '../domain/money'
import type { MediaAsset } from '../domain/types'
import { cssVars } from '../lib/css'
import { dayLabel, nowHM, todayISO } from '../lib/date'
import { toDraft, toRecords, type Draft, type DraftJournal, type DraftTx } from '../lib/draft'
import { uid, yuan } from '../lib/format'
import { accountFor, categoryFor, pickable } from '../lib/ledger'
import { filesToAssets } from '../lib/photos'
import { useLocalDraft, useSaveLock } from './useLocalDraft'
import { Icon } from './icons'
import { PendingPhotos, PhotoInput, Shot } from './photos'
import { TxRow } from './records'
import { Field, InlineFeedback, Seg, Star } from './ui'

interface SpeechResultEvent { results: ArrayLike<ArrayLike<{ transcript: string }>> }
interface SpeechRecognitionLike { lang: string; start: () => void; onresult: ((event: SpeechResultEvent) => void) | null; onend: (() => void) | null; onerror: (() => void) | null }
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike

const TAG = /#([^\s#，。,.；;！!？?]+)/g
/** #标签 先摘出来，剩下的原样交给解析器。 */
function takeTags(input: string): { text: string; tags: string[] } {
  return { text: input.replace(TAG, '').trim(), tags: [...new Set([...input.matchAll(TAG)].map((match) => match[1]))] }
}

export interface Saved { date: string; ids: string[] }

/** 读图要等很久，记下点按钮那一刻页面上的内容；返回时有一样变了，结果就作废。 */
interface Shown { input: string; photos: MediaAsset[]; date: string; mode: 'natural' | 'manual'; draft: Draft | null }
const unchanged = (a: Shown, b: Shown) => a.input === b.input && a.photos === b.photos && a.date === b.date && a.mode === b.mode && a.draft === b.draft

function emptyComposer(date: string) {
  return {
    date, mode: 'natural' as 'natural' | 'manual', input: '', draft: null as Draft | null,
    photos: [] as MediaAsset[],
    manual: { type: 'expense' as 'expense' | 'income', amount: '', category: '', account: '', note: '', worthy: false }
  }
}

type ComposerDraft = ReturnType<typeof emptyComposer>
export function hasPendingEntry(value: unknown): boolean {
  const data = value as ComposerDraft
  return Boolean(data.input?.trim() || data.draft || data.photos?.length || data.manual?.amount || data.manual?.note || data.manual?.worthy)
}

/** 记一笔的全部状态：今日页和「补一条」抽屉共用。 */
export function useComposer(initial: string, onSaved: (saved: Saved) => void, drawer = false) {
  const { snapshot, ix, refresh, toast } = useApp()
  const local = useLocalDraft(`${drawer ? 'compose' : 'today'}:${initial}`, emptyComposer(initial))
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
  const [busy, setBusy] = useState(false)
  const [listening, setListening] = useState(false)
  const [answer, setAnswer] = useState<{ query: QueryDSL; result: QueryResult; notices?: string[] } | null>(null)
  const request = useRef<AbortController | null>(null)
  useLayoutEffect(() => {
    setAnswer(null)
    setBusy(false)
    setImageRead(null)
    return () => { request.current?.abort(); asked.current = null }
  }, [initial])

  const [parseMode, setParseMode] = useState<ParseMode>()
  const [canRead, setCanRead] = useState(false)
  const [imageRead, setImageRead] = useState<{ of: Shown; error?: string } | null>(null)
  const asked = useRef<Shown | null>(null)
  const shown = useRef<Shown | null>(null)
  const now: Shown = { input, photos, date, mode, draft }
  // 离开页面或关掉抽屉后 shown 是 null，晚到的结果没有地方可写
  useLayoutEffect(() => { shown.current = now; return () => { shown.current = null } })
  const hasPhotos = photos.length > 0
  useEffect(() => {
    if (!hasPhotos) return
    let alive = true
    void repository.getMeta<AIConfig>('aiConfig').then((config) => { if (alive) { setParseMode(modeOf(config)); setCanRead(isReady(config)) } })
    return () => { alive = false }
  }, [hasPhotos])

  const context = useMemo(() => ({ date, accounts: ix.accounts.map((item) => item.name), categories: ix.categories.map((item) => item.name) }), [date, ix])
  const live = useMemo(() => { const { text } = takeTags(input); return text ? parseNaturalLanguage(text, context) : null }, [input, context])

  const cancel = () => {
    request.current?.abort()
    request.current = null
    asked.current = null
    setImageRead(null)
    setBusy(false)
  }
  const reset = () => { cancel(); local.clear(); setAnswer(null) }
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
      if (!photos.length) return
      setAnswer(null)
      setDraft({ date, source: 'local', tx: [], journals: [{ id: uid('journal'), title: `${dayLabel(date)}的照片`, body: '', tags, highlight: false }] })
      return
    }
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
      if (result.kind === 'query' && result.query) { setDraft(null); setAnswer({ query: result.query, result: queryTransactions(ix.tx, result.query, snapshot.categories, snapshot.accounts), notices: result.notices }) }
      else { setAnswer(null); setDraft(toDraft(result, snapshot, date, tags)) }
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
      setDraft({ ...toDraft(result, snapshot, date, tags), fromImage: true })
    } catch (error) {
      if (current()) setImageRead({ of, error: error instanceof Error ? error.message : '原因不明' })
    } finally {
      if (asked.current === of) { request.current = null; asked.current = null; setImageRead((value) => value?.error ? value : null) }
    }
  }

  const freshPhotos = () => photos.filter((item) => !ix.asset(item.id))

  const commit = () => run(async () => {
    if (!draft || busy || reading) return
    const { transactions, journals } = toRecords(draft, snapshot, photos.map((item) => item.id), draft.date === todayISO())
    if (!transactions.length && !journals.length) { toast('还没有可以入账的内容'); return }
    const keepManual = manual.amount || manual.note || manual.worthy || manual.category || manual.account || manual.type !== 'expense'
    const remaining = keepManual ? { ...local.value, input: '', draft: null, photos: [] } : undefined
    await repository.putBatch(transactions, journals, uid('batch'), freshPhotos(), local.key, remaining)
    afterCommit(remaining)
    await refresh()
    onSaved({ date: draft.date, ids: [...transactions, ...journals].map((item) => item.id) })
    toast(`记下了${transactions.length ? ` ${transactions.length} 笔账` : ''}${transactions.length && journals.length ? '、' : journals.length ? ' ' : ''}${journals.length ? `${journals.length} 条记事` : ''}`, true)
  })

  const saveManual = () => run(async () => {
    const amountCents = toCents(manual.amount)
    if (amountCents <= 0) { toast('先填一个大于 0 的金额'); return }
    const category = manual.category ? categoryFor(snapshot.categories, manual.category, manual.type) : pickable(ix.categories, manual.type)[0]
    const id = uid('tx')
    const remaining = { ...local.value, manual: { ...manual, amount: '', note: '', worthy: false }, photos: [] }
    await repository.putBatch([{
      id, date, time: date === todayISO() ? nowHM() : '', type: manual.type, amountCents, categoryId: category?.id ?? '', accountId: accountFor(snapshot.accounts, manual.account)?.id ?? '',
      note: manual.note.trim() || category?.name || '日常消费', tags: [], worthy: manual.worthy, source: 'manual', assetIds: photos.map((item) => item.id), updatedAt: Date.now(), deletedAt: null
    }], [], uid('batch'), freshPhotos(), local.key, remaining)
    afterCommit(remaining)
    await refresh()
    onSaved({ date, ids: [id] })
    toast('记下了 1 笔账', true)
  })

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

  const setDate = (next: string) => local.change({ date: next, draft: draft ? { ...draft, date: next } : null })
  return { ready: local.ready, dirty: local.dirty && hasPendingEntry(local.value), reset, saving, cancel, setDate, date, mode, setMode, input, setInput, busy, listening, listen, live, draft, setDraft, answer, setAnswer, photos, setPhotos, addFiles, recognize, commit, manual, setManual, saveManual, parseMode, canRead, readPhotos, reading, imageError, imageDropped }
}

export type Composer = ReturnType<typeof useComposer>

function Detected({ c }: { c: Composer }) {
  if (!c.live) return <span className="hint">{c.photos.length ? '可以直接保存图片，也可以再写几句' : '写完按 Ctrl + 回车，或点识别'}</span>
  if (c.live.kind === 'query') return <span className="chip"><i style={cssVars({ '--c': 'var(--ac)' })} />这是在查账，点查账看结果</span>
  const part = (type: string) => c.live?.transactions.filter((item) => item.type === type) ?? []
  const chips = ([['expense', '支出', 'var(--bad)'], ['income', '收入', 'var(--in)'], ['transfer', '转账', 'var(--mu)']] as const).flatMap(([type, name, color]) => {
    const items = part(type)
    return items.length ? [<span key={type} className="chip"><i style={cssVars({ '--c': color })} />{name} {items.length} 笔，{yuan(sumCents(items.map((item) => item.amountCents)))}</span>] : []
  })
  const unsure = c.live.transactions.some((item) => item.check)
  return <>{chips}{unsure && <span className="chip"><i style={cssVars({ '--c': 'var(--bad)' })} />有金额请核对</span>}{c.live.journals.length > 0 && <span className="chip"><i style={cssVars({ '--c': 'var(--ac)' })} />记事 {c.live.journals.length} 条</span>}</>
}

export function ComposerCard({ c, bare, title }: { c: Composer; bare?: boolean; title?: string; placeholder?: string }) {
  const { ix } = useApp()
  useLayoutEffect(() => {
    if (bare && c.ready) document.getElementById('cin-drawer')?.focus({ preventScroll: true })
  }, [bare, c.ready])
  if (!c.ready) return null
  const onKey = (event: KeyboardEvent) => { if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); if (c.saving || c.busy || c.reading || event.repeat) return; void (c.mode === 'manual' ? c.saveManual() : c.draft ? c.commit() : c.recognize()) } }
  const set = (patch: Partial<Composer['manual']>) => c.setManual((current) => ({ ...current, ...patch }))
  return <section className={`composer ${bare ? 'bare' : 'card'}`} aria-label="记一笔" inert={c.saving} onKeyDown={onKey}>
    <div className="ch"><label htmlFor={bare ? 'cin-drawer' : 'cin'} className="cq">{title}</label><Seg label="记录方式" value={c.mode} options={[['natural', '一段话'], ['manual', '手动']]} onChange={c.setMode} /></div>
    {c.mode === 'natural'
      ? <textarea id={bare ? 'cin-drawer' : 'cin'} data-autofocus className="cin" rows={3} value={c.input} onChange={(event) => c.setInput(event.target.value)} placeholder="随便说一段，比如：午餐 26 元，用微信付，和同学聊到很开心。也可以问：本月餐饮花了多少" />
      : <div className="manual"><div className="fgrid">
        <Field label="类型"><select value={c.manual.type} onChange={(event) => set({ type: event.target.value as 'expense' | 'income', category: '' })}><option value="expense">支出</option><option value="income">收入</option></select></Field>
        <Field label="金额（元）"><input type="text" id={bare ? 'cin-drawer' : 'cin'} className="num" inputMode="decimal" placeholder="0.00" value={c.manual.amount} onChange={(event) => set({ amount: event.target.value })} /></Field>
        <Field label="分类"><select value={c.manual.category} onChange={(event) => set({ category: event.target.value })}>{pickable(ix.categories, c.manual.type).map((item, index) => <option key={item.id} value={index === 0 ? '' : item.name}>{item.name}</option>)}</select></Field>
        <Field label="账户"><select value={c.manual.account || accountFor(ix.accounts, '')?.name} onChange={(event) => set({ account: event.target.value })}>{ix.accounts.map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}</select></Field>
        <div className="wide"><Field label="备注"><input type="text" placeholder="这笔钱去了哪里" value={c.manual.note} onChange={(event) => set({ note: event.target.value })} /></Field></div>
        <label className="check"><input type="checkbox" checked={c.manual.worthy} onChange={(event) => set({ worthy: event.target.checked })} />值得的花费</label>
      </div></div>}
    <PendingPhotos assets={c.photos} onRemove={(id) => c.setPhotos((current) => current.filter((item) => item.id !== id))} />
    {c.mode === 'natural' && c.photos.length > 0 && c.parseMode && (!c.canRead
      ? <p className="imread">{{ zhipu: '想从图片里读账目，先到「设置 → 解析方式」填智谱 API Key。', rules: '想从图片里读账目，先到「设置 → 解析方式」选智谱或其他能读图的接口。', local: '想从图片里读账目，先到「设置 → 解析方式」把接口信息填完整。', custom: '想从图片里读账目，先到「设置 → 解析方式」把接口信息填完整。' }[c.parseMode]}</p>
      : <div className="imread">
        <button type="button" className="btn small" disabled={c.reading || c.busy} onClick={() => void c.readPhotos()}>{c.reading ? '读取中' : '读取图片'}</button>
        <span>{c.parseMode === 'zhipu' ? '点了才会把图片和输入框里的文字发给智谱，由本站转发，不保存。' : '点了才会把图片和输入框里的文字发给你配置的接口，需要支持图片的模型。'}</span>
      </div>)}
    {c.imageDropped && c.photos.length > 0 && <p className="imread" role="status">内容改过了，刚才那次读取的结果不会使用。</p>}
    {c.imageError && c.photos.length > 0 && <p className="notice-line" role="alert">没读出来：{c.imageError}。图片和文字都还在。</p>}
    {(c.busy || c.reading) && <div className="imread">
      <progress aria-label="正在识别" style={{ height: 4, maxWidth: '25%' }} />
      <button type="button" className="btn small" onClick={c.cancel}>取消识别</button>
      {c.live && <button type="button" className="btn small" onClick={() => void c.recognize(true)}>先用本地结果</button>}
    </div>}
    {c.dirty && <button type="button" className="link sm" onClick={c.reset}>清空草稿</button>}
    <div className="crow">
      <div className="det" aria-live="polite">{c.mode === 'natural' ? <Detected c={c} /> : <span>记到 {dayLabel(c.date)}</span>}</div>
      <PhotoInput className="ib" onFiles={(files) => void c.addFiles(files)}><Icon name="photo" /></PhotoInput>
      {c.mode === 'natural' && <button type="button" className={`ib ${c.listening ? 'live' : ''}`} aria-label="语音输入" title="语音输入" onClick={c.listen}><Icon name="mic" /></button>}
      {c.mode === 'manual' ? <button type="button" className="btn pri" disabled={c.saving} onClick={() => void c.saveManual()}>保存</button>
        : <button type="button" className="btn pri" disabled={c.busy || c.saving} onClick={() => void c.recognize()}>{c.busy ? '识别中' : c.live?.kind === 'query' ? '查账' : '识别'}<kbd>Ctrl ↵</kbd></button>}
    </div>
  </section>
}

export function DraftReview({ c, bare }: { c: Composer; bare?: boolean }) {
  const { ix } = useApp()
  const draft = c.mode === 'natural' ? c.draft : null
  if (!draft) return null
  const setTx = (id: string, patch: Partial<DraftTx>) => c.setDraft({ ...draft, tx: draft.tx.map((item) => item.id === id ? { ...item, ...patch } : item) })
  const setJournal = (id: string, patch: Partial<DraftJournal>) => c.setDraft({ ...draft, journals: draft.journals.map((item) => item.id === id ? { ...item, ...patch } : item) })
  const flip = (item: DraftTx) => { const type = item.type === 'income' ? 'expense' : 'income'; setTx(item.id, { type, category: pickable(ix.categories, type)[0]?.name ?? '' }) }
  const accounts = ix.accounts.map((item) => <option key={item.id}>{item.name}</option>)
  const addTx = () => c.setDraft({ ...draft, tx: [...draft.tx, { id: uid('tx'), type: 'expense', amount: '', category: pickable(ix.categories, 'expense')[0]?.name ?? '', account: accountFor(ix.accounts, '')?.name ?? '', note: '', tags: [], worthy: false, time: nowHM() }] })
  const addJournal = () => c.setDraft({ ...draft, journals: [...draft.journals, { id: uid('journal'), title: '', body: '', tags: [], highlight: false }] })
  const tags = [...new Set([...draft.tx, ...draft.journals].flatMap((item) => item.tags))]
  return <section className={`review ${bare ? 'bare' : 'card'}`} aria-label="确认入账" inert={c.saving} ref={(node) => { if (node && !node.dataset.seen) { node.dataset.seen = '1'; node.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) } }} onKeyDown={(event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); if (!event.repeat && !c.saving) void c.commit() }
  }}>
    <div className="rvh"><h2>认出 {draft.tx.length} 笔账、{draft.journals.length} 条记事</h2>{(!bare || draft.date !== c.date) && <label>记到<input type="date" value={draft.date} onChange={(event) => { if (event.target.value) c.setDraft({ ...draft, date: event.target.value }) }} /></label>}</div>
    {!bare && <InlineFeedback />}
    <p className="rnote">{draft.source === 'ai' ? '这次用大模型识别，' : ''}检查一下，都可以直接改。确认后才会入账。</p>
    {draft.notices?.map((text) => <p className="notice-line" key={text} role="status">{text}</p>)}
    {draft.fromImage && c.photos.length > 0 && <details className="shots"><summary>看原图，对照金额</summary><div>{c.photos.map((item) => <Shot key={item.id} asset={item} />)}</div></details>}
    {draft.tx.map((item) => <div className={`rr ${item.check ? 'chk' : ''}`} key={item.id}>
      <button type="button" className={`tt ${item.type}`} disabled={item.type === 'transfer'} title="切换收入 / 支出" onClick={() => flip(item)}>{item.type === 'income' ? '收入' : item.type === 'transfer' ? '转账' : '支出'}</button>
      <input type="text" className="num" inputMode="decimal" aria-label="金额" aria-describedby={item.check ? `chk-${item.id}` : undefined} value={item.amount} onChange={(event) => setTx(item.id, { amount: event.target.value, check: undefined })} />
      {item.type === 'transfer'
        ? <select className="r-cat" aria-label="转入账户" value={item.targetAccount} onChange={(event) => setTx(item.id, { targetAccount: event.target.value })}>{accounts}</select>
        : <select className="r-cat" aria-label="分类" value={item.category} onChange={(event) => setTx(item.id, { category: event.target.value })}>{pickable(ix.categories, item.type).map((entry) => <option key={entry.id}>{entry.name}</option>)}</select>}
      <select className="r-acc" aria-label={item.type === 'transfer' ? '转出账户' : '账户'} value={item.account} onChange={(event) => setTx(item.id, { account: event.target.value })}>{accounts}</select>
      <input type="text" className="r-note" aria-label="备注" placeholder="备注" value={item.note} onChange={(event) => setTx(item.id, { note: event.target.value })} />
      <Star className="r-star" on={item.worthy} label="值得的花费" onClick={() => setTx(item.id, { worthy: !item.worthy })} />
      <button type="button" className="ib r-del" aria-label="去掉这笔" onClick={() => c.setDraft({ ...draft, tx: draft.tx.filter((entry) => entry.id !== item.id) })}><Icon name="close" /></button>
      {item.check && <p className="r-chk" id={`chk-${item.id}`}><b>请核对</b>{item.check}<button type="button" className="link" onClick={() => setTx(item.id, { check: undefined })}>没问题</button></p>}
    </div>)}
    {draft.journals.map((item) => <div className="rr nt" key={item.id}>
      <Star className="r-star" on={item.highlight} label="有意义的事" onClick={() => setJournal(item.id, { highlight: !item.highlight })} />
      <input type="text" aria-label="记事标题" placeholder="标题" value={item.title} onChange={(event) => setJournal(item.id, { title: event.target.value })} />
      <input type="text" className="r-body" aria-label="记事正文" placeholder="正文（可以不写）" value={item.body} onChange={(event) => setJournal(item.id, { body: event.target.value })} />
      <button type="button" className="ib r-del" aria-label="去掉这条" onClick={() => c.setDraft({ ...draft, journals: draft.journals.filter((entry) => entry.id !== item.id) })}><Icon name="close" /></button>
    </div>)}
    {(tags.length > 0 || c.photos.length > 0) && <p className="rnote" style={{ margin: '10px 0 0' }}>{tags.length > 0 && `标签：${tags.map((tag) => `#${tag}`).join(' ')}　`}{c.photos.length > 0 && `${c.photos.length} 张图片会挂在${draft.journals.length ? '第一条记事' : '第一笔账'}上`}</p>}
    <div className="rva"><button type="button" className="btn ghost small" onClick={addTx}>加一笔</button><button type="button" className="btn ghost small" onClick={addJournal}>加一条记事</button><span className="sp" /><button type="button" className="btn" onClick={() => c.setDraft(null)}>取消</button><button type="button" className="btn pri" disabled={c.saving || c.busy || c.reading} onClick={() => void c.commit()}>确认入账</button></div>
  </section>
}

export function QueryAnswer({ c }: { c: Composer }) {
  if (!c.answer) return null
  const { query, result, notices } = c.answer
  const range = query.dateRange && (query.dateRange.from === query.dateRange.to ? dayLabel(query.dateRange.from) : `${dayLabel(query.dateRange.from)}到${dayLabel(query.dateRange.to)}`)
  const name = { income: '收入', expense: '支出', transfer: '转账', net: '结余' }[query.flow ?? 'expense']
  const main = query.aggregation === 'count' ? `${result.count} 笔` : yuan(query.aggregation === 'avg' ? result.averageCents : result.totalCents)
  return <section className="answer card" aria-label="查账结果" aria-live="polite">
    <div className="rvh"><h3>{range}的{query.accountNames ? `${query.accountNames.join('、')}` : ''}{query.worthyOnly ? '值得的' : ''}{query.categoryNames?.join('、')}{name}{query.aggregation === 'avg' ? query.perDay ? '，平均每天' : '，平均每笔' : ''}</h3><button type="button" className="ib" aria-label="关闭查账结果" onClick={() => c.setAnswer(null)}><Icon name="close" /></button></div>
    <p className="num big">{main}</p>
    {notices?.map((text) => <p className="notice-line" key={text}>{text}</p>)}
    <p className="mu">{query.aggregation === 'count' ? `合计 ${yuan(result.totalCents)}` : `共 ${result.count} 笔`}{result.compareTotalCents !== undefined && `，前一段 ${yuan(result.compareTotalCents)}，${(result.deltaCents ?? 0) >= 0 ? '多' : '少'} ${yuan(Math.abs(result.deltaCents ?? 0))}`}</p>
    <div className="rows">{result.matches.slice(-5).reverse().map(({ transaction }) => <TxRow key={transaction.id} item={transaction} />)}</div>
    {result.matches.length > 5 && <p className="foot-note">还有 {result.matches.length - 5} 笔没有列出</p>}
  </section>
}
