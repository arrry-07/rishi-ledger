import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useApp } from '../../app-context'
import { Icon } from '../../components/icons'
import { Button, Card, still } from '../../components/kit'
import { PhotoInput, PhotoStrip } from '../../components/photos'
import { JournalRow, TxRow } from '../../components/records'
import { Empty, PageHead } from '../../components/ui'
import { findHistoricalEcho } from '../../domain/report/echoes'
import type { JournalEntry, Transaction } from '../../domain/types'
import { cssVars } from '../../lib/css'
import { addDays, dayLabel, daysInMonth, monthLabel, shiftMonth, todayISO, toISO, WEEKDAYS, weekday } from '../../lib/date'
import { qty, yuan } from '../../lib/format'
import { flow, MOODS } from '../../lib/ledger'
import { echoNote, echoTitle } from '../today/figures'

const ALL = ''
const MEANINGFUL = '*meaningful'
const WITH_PHOTO = '*photo'
const PAGE = 40
const HEAT = [0, 22, 40, 58, 78, 100]
/** 标签太多会把时间线挤到屏幕下面，先列这么多。 */
const FEW_TAGS = 14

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

/** 时间线的每一天滚进视口时淡入上移，各一次。减少动态效果时什么都不藏。 */
function useReveal(ref: RefObject<HTMLElement | null>, dates: string) {
  const seen = useRef(new Set<string>())
  useLayoutEffect(() => {
    if (still() || !ref.current) return
    const waiting = [...ref.current.querySelectorAll<HTMLElement>('[data-day]')].filter((node) => !seen.current.has(node.dataset.day ?? ''))
    if (!waiting.length) return
    const observer = new IntersectionObserver((entries) => {
      entries.filter((entry) => entry.isIntersecting).forEach((entry, order) => {
        const node = entry.target as HTMLElement
        observer.unobserve(node)
        seen.current.add(node.dataset.day ?? '')
        node.classList.remove('wait')
        if (!still()) node.animate([{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 230, delay: Math.min(order, 5) * 40, easing: 'cubic-bezier(.2, .7, .2, 1)', fill: 'backwards' })
      })
    })
    for (const node of waiting) { node.classList.add('wait'); observer.observe(node) }
    return () => { observer.disconnect(); for (const node of waiting) node.classList.remove('wait') }
  }, [ref, dates])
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
  const { ix, go, open } = useApp()
  const [filter, setFilter] = useState(ALL)
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const { days, linked } = useTimeline(filter, search)
  const shown = days.slice(0, limit)
  const gallery = days.flatMap((item) => [...item.journals.flatMap((entry) => entry.assetIds), ...item.tx.flatMap((entry) => entry.assetIds ?? []), ...item.loose]).filter((id) => ix.asset(id))
  const [allTags, setAllTags] = useState(false)
  const tags = [...new Set([...ix.journals.flatMap((item) => item.tags), ...ix.tx.filter((item) => item.worthy).flatMap((item) => item.tags)])]
  // 收起时，正在筛的那个标签就算排在后面也留着
  const listedTags = allTags ? tags : tags.filter((tag, index) => index < FEW_TAGS || tag === filter)
  const latest = [...ix.assets].sort((a, b) => b.createdAt - a.createdAt)
  const pick = (value: string) => { setFilter(value); setLimit(PAGE) }
  const option = (value: string, text: string) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => pick(filter === value ? ALL : value)}>{text}</button>
  const addPhotos = (files: File[]) => open({ kind: 'compose', date: todayISO(), files })
  const column = useRef<HTMLDivElement>(null)
  useReveal(column, shown.map((item) => item.date).join())
  return <div className="view">
    <PageHead sub={`一共记下 ${qty(ix.journals.filter((item) => item.highlight).length, '件有意义的事')}，${qty(ix.journals.length, '条记事')}，${qty(ix.assets.length, '张照片')}`} title="回顾"><PhotoInput className="btn" onFiles={addPhotos}><Icon name="photo" />加照片</PhotoInput></PageHead>
    <div className="rg">
      <div ref={column}>
        <div className="searchbox"><Icon name="search" /><input type="search" aria-label="搜索记事和账目" placeholder="搜索记事和账目" value={search} onChange={(event) => { setSearch(event.target.value); setLimit(PAGE) }} /></div>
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
      </div>
      <aside className="sidecol">
        <MoodGrid />
        <Echo />
        <Card title="照片" extra={latest.length > 0 && <span className="mu sm">{qty(latest.length, '张')}</span>}>
          {latest.length ? <PhotoStrip className="wall" ids={latest.slice(0, 9).map((item) => item.id)} gallery={latest.map((item) => item.id)} /> : <p className="mu">给记事加上图片，会收在这里。图片先压缩，再存进这个浏览器，不会上传。</p>}
          <p className="foot-note">用「成长」「人与人」「远方」这样的标签，以后更容易找回这些片段。</p>
        </Card>
      </aside>
    </div>
  </div>
}
