import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useApp } from '../../app-context'
import { Icon } from '../../components/icons'
import { Button, Card, play } from '../../components/kit'
import { PhotoInput, PhotoStrip } from '../../components/photos'
import { JournalRow, TxRow } from '../../components/records'
import { Select } from '../../components/Select'
import { Empty, Field, PageHead } from '../../components/ui'
import { exportTransactionsCsv } from '../../domain/export/csvExporter'
import { filterTransactions, summarizeFilteredTransactions, type TransactionFilter } from '../../domain/filter/transactionFilter'
import { findHistoricalEcho } from '../../domain/report/echoes'
import type { FlowType, JournalEntry, Transaction } from '../../domain/types'
import { cssVars } from '../../lib/css'
import { addDays, dayLabel, daysInMonth, monthLabel, shiftMonth, todayISO, toISO, WEEKDAYS, weekday } from '../../lib/date'
import { downloadBlob, qty, yuan } from '../../lib/format'
import { flow, MOODS } from '../../lib/ledger'
import { isNativeAndroid } from '../../lib/nativeAndroid'
import { echoNote, echoTitle } from '../today/figures'

const ALL = ''
const MEANINGFUL = '*meaningful'
const WITH_PHOTO = '*photo'
const PAGE = 40
const HEAT = [0, 22, 40, 58, 78, 100]
/** 标签太多会把时间线挤到屏幕下面，先列这么多。 */
const FEW_TAGS = 14
const ADV_PAGE = 50
const FLOW_OPTIONS: ReadonlyArray<readonly [FlowType, string]> = [['expense', '支出'], ['income', '收入'], ['transfer', '转账']]
const SORT_OPTIONS: ReadonlyArray<readonly [NonNullable<TransactionFilter['sortBy']>, string]> = [
  ['date_desc', '日期从新到旧'],
  ['date_asc', '日期从旧到新'],
  ['amount_desc', '金额从高到低'],
  ['amount_asc', '金额从低到高']
]

interface AdvState {
  from: string
  to: string
  types: FlowType[]
  categoryIds: string[]
  accountIds: string[]
  minText: string
  maxText: string
  tags: string[]
  keyword: string
  worthyOnly: boolean
  hasPhotosOnly: boolean
  sortBy: NonNullable<TransactionFilter['sortBy']>
}

const EMPTY_ADV: AdvState = {
  from: '', to: '', types: [], categoryIds: [], accountIds: [],
  minText: '', maxText: '', tags: [], keyword: '',
  worthyOnly: false, hasPhotosOnly: false, sortBy: 'date_desc'
}

function parseFilterCents(text: string): { cents: number | null; invalid: boolean } {
  const raw = text.trim().replace(/[¥￥,\s]/g, '')
  if (!raw) return { cents: null, invalid: false }
  if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) return { cents: null, invalid: true }
  const [intPart, fracPart = ''] = raw.split('.')
  const digits = `${intPart}${fracPart.padEnd(2, '0')}`.replace(/^0+(?=\d)/, '')
  if (BigInt(digits) > BigInt(Number.MAX_SAFE_INTEGER)) return { cents: null, invalid: true }
  const cents = Number(digits)
  if (!Number.isSafeInteger(cents)) return { cents: null, invalid: true }
  return { cents, invalid: false }
}

function toggleInList<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value]
}

const signedYuan = (cents: number) => (cents > 0 ? `+${yuan(cents)}` : yuan(cents))

interface Day { date: string; journals: JournalEntry[]; tx: Transaction[]; loose: string[] }

/** linked 按记事 id 放并进去的账。 */
function useTimeline(filter: string, search: string): { days: Day[]; linked: Map<string, Transaction[]> } {
  const { ix } = useApp()
  return useMemo(() => {
    const word = search.trim().toLowerCase()
    const days = new Map<string, Day>()
    const day = (date: string) => { const found = days.get(date) ?? { date, journals: [], tx: [], loose: [] }; days.set(date, found); return found }
    const hasPhoto = (ids?: string[]) => Boolean(ids?.some((id) => ix.asset(id)))
    const passes = (tags: string[], meaningful: boolean, ids?: string[]) => filter === ALL || (filter === MEANINGFUL ? meaningful : filter === WITH_PHOTO ? hasPhoto(ids) : tags.includes(filter))
    for (const item of ix.journals) if (passes(item.tags, item.highlight, item.assetIds) && (!word || `${item.title} ${item.body} ${item.mood ?? ''} ${item.tags.join(' ')}`.toLowerCase().includes(word))) day(item.date).journals.push(item)
    // 账并到关联的记事那一行（不管是不是同一天），不重复列；带图片的账、记事没进时间线的账仍单独显示
    const listed = new Set([...days.values()].flatMap((item) => item.journals.map((entry) => entry.id)))
    const linked = new Map<string, Transaction[]>()
    // 账目只有「值得的」或带图片的才进时间线；搜索时全部都能搜到
    for (const item of ix.tx) if ((word || item.worthy || hasPhoto(item.assetIds)) && passes(item.tags, item.worthy, item.assetIds) && (!word || `${item.note} ${ix.category(item.categoryId)?.name ?? ''} ${item.tags.join(' ')}`.toLowerCase().includes(word))) {
      const journal = item.assetIds?.length ? undefined : ix.journalFor(item.id)
      if (journal && listed.has(journal.id)) linked.set(journal.id, [...linked.get(journal.id) ?? [], item])
      else day(item.date).tx.push(item)
    }
    if (!word && (filter === ALL || filter === WITH_PHOTO)) {
      // 旧版单独上传、没有挂到记录上的照片，按上传那天放
      const used = new Set([...ix.journals.flatMap((item) => item.assetIds), ...ix.tx.flatMap((item) => item.assetIds ?? [])])
      for (const item of ix.assets) if (!used.has(item.id)) day(toISO(new Date(item.createdAt))).loose.push(item.id)
    }
    return { days: [...days.values()].sort((a, b) => b.date.localeCompare(a.date)), linked }
  }, [ix, filter, search])
}

/** 首屏可见的时间线日期依次淡入上移一次，不藏内容。 */
function useReveal(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    if (!ref.current) return
    const nodes = [...ref.current.querySelectorAll<HTMLElement>('[data-day]')]
    const visible = nodes.filter((node) => node.getBoundingClientRect().top < innerHeight).slice(0, 6)
    const list = visible.length ? visible : nodes.slice(0, 6)
    list.forEach((node, index) => play(node, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { name: 'reveal', delay: index * 40 }))
  }, [ref])
}

function MoodGrid() {
  const { ix, open } = useApp()
  const today = todayISO()
  const start = addDays(today, -(77 + (weekday(today) + 6) % 7))
  return <Card title="最近十二周的心情">
    <div className="mg">{Array.from({ length: 84 }, (_, index) => { const date = addDays(start, index); const mood = ix.moodOf(date); const text = `${dayLabel(date)}${mood ? `，${MOODS[mood]}` : ''}`; return <button key={date} type="button" className={`${mood ? '' : 'blank'} ${date === today ? 'tdy' : ''}`} disabled={date > today} title={text} aria-label={text} style={cssVars({ '--p': HEAT[mood] })} onClick={() => open({ kind: 'day', date })} /> })}</div>
    <div className="mlegend">{MOODS[1]}{[1, 2, 3, 4, 5].map((level) => <i key={level} style={cssVars({ '--p': HEAT[level] })} />)}{MOODS[5]}<i className="blank" />没记</div>
  </Card>
}

/** 至少一个月以前的记事才翻出来：太近的和左边时间线重复。 */
function Echo() {
  const { ix, openDay } = useApp()
  const today = todayISO()
  const back = shiftMonth(today.slice(0, 7), -1)
  const monthAgo = `${back}-${String(Math.min(Number(today.slice(8)), daysInMonth(back))).padStart(2, '0')}`
  const echo = findHistoricalEcho(ix.journals.filter((item) => item.date <= monthAgo), today)
  if (!echo) return <Card title="那年今日"><p className="mu">记满一个月后，这里会把过去的某一天翻出来给你看。</p></Card>
  return <Card className="recall" title={echoTitle(echo, today)}>
    <b>{echo.title}</b><p className="mu">{echoNote(echo, today)}</p>
    <div className="rva"><Button small onClick={() => openDay(echo.date)}>看看那天</Button></div>
  </Card>
}

export function ReviewPage() {
  const { snapshot, ix, go, open, toast } = useApp()
  const [filter, setFilter] = useState(ALL)
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [advOpen, setAdvOpen] = useState(false)
  const [adv, setAdv] = useState<AdvState>(EMPTY_ADV)
  const [advLimit, setAdvLimit] = useState(ADV_PAGE)
  const [advAllTags, setAdvAllTags] = useState(false)
  const { days, linked } = useTimeline(filter, search)
  const shown = days.slice(0, limit)
  const gallery = days.flatMap((item) => [...item.journals.flatMap((entry) => entry.assetIds), ...item.tx.flatMap((entry) => entry.assetIds ?? []), ...item.loose]).filter((id) => ix.asset(id))
  const [allTags, setAllTags] = useState(false)
  const tags = [...new Set([...ix.journals.flatMap((item) => item.tags), ...ix.tx.filter((item) => item.worthy).flatMap((item) => item.tags)])]
  // 收起时，正在筛的那个标签就算排在后面也留着
  const listedTags = allTags ? tags : tags.filter((tag, index) => index < FEW_TAGS || tag === filter)
  const txTags = useMemo(() => [...new Set(ix.tx.flatMap((item) => item.tags))], [ix.tx])
  const listedAdvTags = advAllTags ? txTags : txTags.filter((tag, index) => index < FEW_TAGS || adv.tags.includes(tag))
  const minParsed = parseFilterCents(adv.minText)
  const maxParsed = parseFilterCents(adv.maxText)
  const hasInvalidAmount = minParsed.invalid || maxParsed.invalid
  const activeCount = [
    adv.from, adv.to, adv.keyword.trim(),
    adv.types.length > 0, adv.categoryIds.length > 0, adv.accountIds.length > 0,
    minParsed.cents != null, maxParsed.cents != null, adv.tags.length > 0,
    adv.worthyOnly, adv.hasPhotosOnly
  ].filter(Boolean).length
  const hasFilter = activeCount > 0 || adv.sortBy !== 'date_desc' || hasInvalidAmount
  const canReset = hasFilter || Boolean(adv.minText.trim()) || Boolean(adv.maxText.trim()) || hasInvalidAmount
  const showFiltered = advOpen || hasFilter
  const filteredTx = useMemo(() => {
    if (!showFiltered || hasInvalidAmount) return []
    const criteria: TransactionFilter = {
      from: adv.from || undefined,
      to: adv.to || undefined,
      types: adv.types.length ? adv.types : undefined,
      categoryIds: adv.categoryIds.length ? adv.categoryIds : undefined,
      accountIds: adv.accountIds.length ? adv.accountIds : undefined,
      minCents: minParsed.cents,
      maxCents: maxParsed.cents,
      tags: adv.tags.length ? adv.tags : undefined,
      keyword: adv.keyword || undefined,
      worthyOnly: adv.worthyOnly || undefined,
      hasPhotosOnly: adv.hasPhotosOnly || undefined,
      sortBy: adv.sortBy
    }
    return filterTransactions(snapshot.transactions, criteria, { accounts: snapshot.accounts, categories: snapshot.categories })
  }, [showFiltered, hasInvalidAmount, snapshot.transactions, snapshot.accounts, snapshot.categories, adv, minParsed.cents, maxParsed.cents])
  const filteredSummary = useMemo(() => summarizeFilteredTransactions(filteredTx), [filteredTx])
  const filteredGallery = useMemo(() => filteredTx.flatMap((item) => item.assetIds ?? []).filter((id) => ix.asset(id)), [filteredTx, ix])
  const updateAdv = (patch: Partial<AdvState>) => { setAdv((current) => ({ ...current, ...patch })); setAdvLimit(ADV_PAGE) }
  const resetAdv = () => { setAdv(EMPTY_ADV); setAdvLimit(ADV_PAGE) }
  const exportFiltered = async () => {
    if (hasInvalidAmount || !filteredTx.length) return
    try {
      const blob = exportTransactionsCsv(filteredTx, { categories: snapshot.categories, accounts: snapshot.accounts })
      await downloadBlob(blob, `日拾筛选账目-${todayISO()}.csv`)
      toast(`已导出 ${qty(filteredTx.length, '笔')}筛选结果`)
    } catch (error) {
      toast(error instanceof Error ? error.message : 'CSV 没有导出来')
    }
  }
  const latest = [...ix.assets].sort((a, b) => b.createdAt - a.createdAt)
  const pick = (value: string) => { setFilter(value); setLimit(PAGE) }
  const option = (value: string, text: string) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => pick(filter === value ? ALL : value)}>{text}</button>
  const addPhotos = (files: File[]) => open({ kind: 'compose', date: todayISO(), files })
  const column = useRef<HTMLDivElement>(null)
  useReveal(column)
  return <div className="view">
    <PageHead sub={`一共记下 ${qty(ix.journals.filter((item) => item.highlight).length, '件有意义的事')}，${qty(ix.journals.length, '条记事')}，${qty(ix.assets.length, '张照片')}`} title="回顾"><PhotoInput className="btn" onFiles={addPhotos}><Icon name="photo" />加照片</PhotoInput></PageHead>
    <div className="rg">
      <div ref={column}>
        <div className="search-row">
          <div className="searchbox"><Icon name="search" /><input type="search" aria-label="搜索记事和账目" placeholder="搜索记事和账目" value={search} onChange={(event) => { setSearch(event.target.value); setLimit(PAGE) }} /></div>
          <Button className={`adv-toggle${advOpen || hasFilter ? ' is-on' : ''}`} aria-expanded={advOpen} aria-controls="review-adv-panel" onClick={() => setAdvOpen(!advOpen)}>{activeCount > 0 ? `高级筛选 · ${activeCount}` : '高级筛选'}</Button>
        </div>
        {advOpen && <section id="review-adv-panel" className="card adv-panel" aria-label="账目高级筛选">
          <div className="fgrid">
            <Field label="开始日期"><input type="date" aria-label="开始日期" value={adv.from} onChange={(event) => updateAdv({ from: event.target.value })} /></Field>
            <Field label="结束日期"><input type="date" aria-label="结束日期" value={adv.to} onChange={(event) => updateAdv({ to: event.target.value })} /></Field>
            <Field label="最低金额（元）" error={minParsed.invalid ? '请填合法的非负金额' : undefined} errorId="adv-min-err"><input type="text" className="num" inputMode="decimal" aria-label="最低金额" aria-invalid={minParsed.invalid || undefined} aria-describedby={minParsed.invalid ? 'adv-min-err' : undefined} placeholder="不限" value={adv.minText} onChange={(event) => updateAdv({ minText: event.target.value })} /></Field>
            <Field label="最高金额（元）" error={maxParsed.invalid ? '请填合法的非负金额' : undefined} errorId="adv-max-err"><input type="text" className="num" inputMode="decimal" aria-label="最高金额" aria-invalid={maxParsed.invalid || undefined} aria-describedby={maxParsed.invalid ? 'adv-max-err' : undefined} placeholder="不限" value={adv.maxText} onChange={(event) => updateAdv({ maxText: event.target.value })} /></Field>
            <Field label="账目关键词" full><input type="search" aria-label="账目关键词" placeholder="备注、分类、账户或标签" value={adv.keyword} onChange={(event) => updateAdv({ keyword: event.target.value })} /></Field>
            <Field label="排序方式" full><Select aria-label="排序方式" value={adv.sortBy} onChange={(event) => updateAdv({ sortBy: event.target.value as AdvState['sortBy'] })}>{SORT_OPTIONS.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</Select></Field>
          </div>
          <div className="adv-group" role="group" aria-label="收支类型">
            <span className="adv-label">收支类型</span>
            <div className="adv-chips">{FLOW_OPTIONS.map(([id, text]) => <button key={id} type="button" aria-pressed={adv.types.includes(id)} onClick={() => updateAdv({ types: toggleInList(adv.types, id) })}>{text}</button>)}</div>
          </div>
          <div className="adv-group" role="group" aria-label="分类筛选">
            <span className="adv-label">分类</span>
            <div className="adv-chips">{ix.categories.map((cat) => <button key={cat.id} type="button" aria-pressed={adv.categoryIds.includes(cat.id)} onClick={() => updateAdv({ categoryIds: toggleInList(adv.categoryIds, cat.id) })}>{cat.name}</button>)}</div>
          </div>
          <div className="adv-group" role="group" aria-label="账户筛选">
            <span className="adv-label">账户</span>
            <div className="adv-chips">{ix.accounts.map((acc) => <button key={acc.id} type="button" aria-pressed={adv.accountIds.includes(acc.id)} onClick={() => updateAdv({ accountIds: toggleInList(adv.accountIds, acc.id) })}>{acc.name}</button>)}</div>
          </div>
          {txTags.length > 0 && <div className="adv-group" role="group" aria-label="标签筛选">
            <span className="adv-label">标签</span>
            <div className="adv-chips">
              {listedAdvTags.map((tag) => <button key={tag} type="button" aria-pressed={adv.tags.includes(tag)} onClick={() => updateAdv({ tags: toggleInList(adv.tags, tag) })}>#{tag}</button>)}
              {txTags.length > FEW_TAGS && <button type="button" aria-expanded={advAllTags} onClick={() => setAdvAllTags(!advAllTags)}>{advAllTags ? '收起' : `全部 ${qty(txTags.length, '个')}`}</button>}
            </div>
          </div>}
          <div className="adv-checks">
            <label className="check"><input type="checkbox" checked={adv.worthyOnly} onChange={(event) => updateAdv({ worthyOnly: event.target.checked })} />仅看值得的花费</label>
            <label className="check"><input type="checkbox" checked={adv.hasPhotosOnly} onChange={(event) => updateAdv({ hasPhotosOnly: event.target.checked })} />仅看有图账目</label>
          </div>
          <div className="adv-foot">
            <Button kind="ghost" small disabled={!canReset} onClick={resetAdv}>重置条件</Button>
            <span className="sp" />
            <Button kind="ghost" small onClick={() => setAdvOpen(false)}>收起面板</Button>
          </div>
        </section>}
        {showFiltered ? <div className="adv-out">
          <section className="card adv-sum" aria-label="筛选汇总">
            <div className="adv-sum-head">
              <b>{hasInvalidAmount ? '金额条件无效' : `共筛选 ${qty(filteredSummary.count, '笔')}`}</b>
              <div className="acts">
                {!advOpen && canReset && <Button small onClick={resetAdv}>回到时间线</Button>}
                <Button kind="pri" small disabled={hasInvalidAmount || !filteredTx.length} onClick={() => void exportFiltered()}>导出筛选结果 CSV</Button>
              </div>
            </div>
            {hasInvalidAmount ? <p className="ferr" role="alert">请填非负数字（最多两位小数，且不超过安全金额上限），已暂停筛选与导出。</p> : <>
              <div className="adv-kpis">
                <div><span>收入</span><b className="num in">{yuan(filteredSummary.incomeCents)}</b></div>
                <div><span>支出</span><b className="num">{yuan(filteredSummary.expenseCents)}</b></div>
                <div><span>净额</span><b className="num">{signedYuan(filteredSummary.netCents)}</b></div>
              </div>
              {filteredSummary.transferCents > 0 && <p className="foot-note">另含转账 {yuan(filteredSummary.transferCents)}（不计入收支净额）</p>}
            </>}
          </section>
          {hasInvalidAmount ? <div className="card"><Empty title="请修正金额条件">修正或点击「重置条件」后恢复筛选结果。</Empty></div> : filteredTx.length ? <section className="card list adv-results" aria-label="筛选结果">
            <div className="rows">{filteredTx.slice(0, advLimit).map((item) => <TxRow key={item.id} item={item} dated photos gallery={filteredGallery} />)}</div>
            {filteredTx.length > advLimit && <div className="rva" style={{ justifyContent: 'center' }}><Button onClick={() => setAdvLimit(advLimit + ADV_PAGE)}>再看 {qty(Math.min(ADV_PAGE, filteredTx.length - advLimit), '笔')}</Button></div>}
          </section> : <div className="card"><Empty title="没有符合条件的账目">放宽日期、金额或筛选条件再试试。</Empty></div>}
        </div> : <>
        <div className="tags">{option(ALL, '全部')}{option(MEANINGFUL, '有意义')}{option(WITH_PHOTO, '有照片')}{listedTags.map((tag) => option(tag, `#${tag}`))}{tags.length > FEW_TAGS && <button type="button" aria-expanded={allTags} onClick={() => setAllTags(!allTags)}>{allTags ? '收起标签' : `全部 ${qty(tags.length, '个标签')}`}</button>}</div>
        {shown.length ? <div className="tl">{shown.map((item, index) => {
          const month = item.date.slice(0, 7)
          const first = index === 0 || shown[index - 1].date.slice(0, 7) !== month
          const all = ix.txOn(item.date)
          const spent = flow(all, 'expense')
          const earned = flow(all, 'income')
          return <div key={item.date} data-day={item.date}>
            {first && <div className="tlm"><h2>{monthLabel(month)}</h2><span>{qty(days.filter((entry) => entry.date.startsWith(month)).length, '天')}</span></div>}
            <article className={`tday ${item.journals.some((entry) => entry.highlight) ? 'hi' : ''}`}>
              <button type="button" className="dd num" aria-label={`打开${dayLabel(item.date)}`} onClick={() => open({ kind: 'day', date: item.date })}>{Number(item.date.slice(8))}<small>{WEEKDAYS[weekday(item.date)]}</small></button>
              <div className="bdy card">
                {item.journals.map((entry) => <JournalRow key={entry.id} item={entry} large gallery={gallery} linked={linked.get(entry.id)} />)}
                {item.tx.map((entry) => <TxRow key={entry.id} item={entry} photos gallery={gallery} />)}
                <PhotoStrip ids={item.loose} gallery={gallery} large />
                <p className="dsum">{all.length ? `当天${earned ? `收入 ${yuan(earned)}` : ''}${earned && spent ? '，' : ''}${spent ? `支出 ${yuan(spent)}` : ''}${!earned && !spent ? '只有转账' : ''}` : '当天没有记账'}</p>
              </div>
            </article>
          </div>
        })}</div> : <div className="card"><Empty title={search || filter ? '没有找到' : '还没有可以回顾的事'}>{search || filter ? '换个词试试，或者点「全部」。' : <>写一句话，或把一笔值得的花费标出来。<p style={{ marginTop: 14 }}><Button kind="pri" onClick={() => go('today', 'cin')}>去写一句</Button></p></>}</Empty></div>}
        {days.length > limit && <div className="rva" style={{ justifyContent: 'center' }}><Button onClick={() => setLimit(limit + PAGE)}>再往前看</Button></div>}
        </>}
      </div>
      <aside className="sidecol">
        <MoodGrid />
        <Echo />
        <Card title="照片" extra={latest.length > 0 && <span className="mu sm">{qty(latest.length, '张')}</span>}>
          {latest.length ? <PhotoStrip className="wall" ids={latest.slice(0, 9).map((item) => item.id)} gallery={latest.map((item) => item.id)} /> : <p className="mu">给记事加上图片，会收在这里。图片先压缩，再存进{isNativeAndroid() ? '这台设备' : '这个浏览器'}，不会上传。</p>}
          <p className="foot-note">用「成长」「人与人」「远方」这样的标签，以后更容易找回这些片段。</p>
        </Card>
      </aside>
    </div>
  </div>
}
