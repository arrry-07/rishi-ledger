import { useMemo, useState } from 'react'
import { useApp } from '../../app-context'
import { Icon } from '../../components/icons'
import { PhotoInput, PhotoStrip } from '../../components/photos'
import { JournalRow, TxRow } from '../../components/records'
import { Empty, PageHead } from '../../components/ui'
import { findHistoricalEcho } from '../../domain/report/echoes'
import type { JournalEntry, Transaction } from '../../domain/types'
import { cssVars } from '../../lib/css'
import { addDays, dayLabel, daysBetween, longWeekday, monthLabel, todayISO, toISO, WEEKDAYS, weekday } from '../../lib/date'
import { yuan } from '../../lib/format'
import { flow, MOODS } from '../../lib/ledger'

const ALL = ''
const MEANINGFUL = '*meaningful'
const WITH_PHOTO = '*photo'
const PAGE = 40
const HEAT = [0, 16, 34, 54, 76, 100]

interface Day { date: string; journals: JournalEntry[]; tx: Transaction[]; loose: string[] }

/** 同一句话拆出来的账和记事：账并到记事那一行，不重复列。带图片的账仍单独显示。 */
function mergedInto(bill: Transaction, day: Day): string | undefined {
  return bill.assetIds?.length ? undefined : day.journals.find((item) => item.id === bill.linkedJournalId)?.id
}

function useTimeline(filter: string, search: string): Day[] {
  const { ix } = useApp()
  return useMemo(() => {
    const word = search.trim().toLowerCase()
    const days = new Map<string, Day>()
    const day = (date: string) => { const found = days.get(date) ?? { date, journals: [], tx: [], loose: [] }; days.set(date, found); return found }
    const hasPhoto = (ids?: string[]) => Boolean(ids?.some((id) => ix.asset(id)))
    const passes = (tags: string[], meaningful: boolean, ids?: string[]) => filter === ALL || (filter === MEANINGFUL ? meaningful : filter === WITH_PHOTO ? hasPhoto(ids) : tags.includes(filter))
    for (const item of ix.journals) if (passes(item.tags, item.highlight, item.assetIds) && (!word || `${item.title} ${item.body} ${item.mood ?? ''} ${item.tags.join(' ')}`.toLowerCase().includes(word))) day(item.date).journals.push(item)
    // 账目只有「值得的」或带图片的才进时间线；搜索时全部都能搜到
    for (const item of ix.tx) if ((word || item.worthy || hasPhoto(item.assetIds)) && passes(item.tags, item.worthy, item.assetIds) && (!word || `${item.note} ${ix.category(item.categoryId)?.name ?? ''} ${item.tags.join(' ')}`.toLowerCase().includes(word))) day(item.date).tx.push(item)
    if (!word && (filter === ALL || filter === WITH_PHOTO)) {
      // 旧版单独上传、没有挂到记录上的照片，按上传那天放
      const used = new Set([...ix.journals.flatMap((item) => item.assetIds), ...ix.tx.flatMap((item) => item.assetIds ?? [])])
      for (const item of ix.assets) if (!used.has(item.id)) day(toISO(new Date(item.createdAt))).loose.push(item.id)
    }
    return [...days.values()].sort((a, b) => b.date.localeCompare(a.date))
  }, [ix, filter, search])
}

function MoodGrid() {
  const { ix, open } = useApp()
  const today = todayISO()
  const start = addDays(today, -(77 + (weekday(today) + 6) % 7))
  return <div className="card"><h3>最近十二周的心情</h3>
    <div className="mg">{Array.from({ length: 84 }, (_, index) => { const date = addDays(start, index); const mood = ix.moodOf(date); const text = `${dayLabel(date)}${mood ? `，${MOODS[mood]}` : ''}`; return <button key={date} type="button" disabled={date > today} title={text} aria-label={text} style={cssVars({ '--p': HEAT[mood] })} onClick={() => open({ kind: 'day', date })} /> })}</div>
    <div className="mlegend">低落{[1, 2, 3, 4, 5].map((level) => <i key={level} style={cssVars({ '--p': HEAT[level] })} />)}很好</div>
  </div>
}

function Echo() {
  const { ix, openDay } = useApp()
  const today = todayISO()
  const echo = findHistoricalEcho(ix.journals, today)
  if (!echo) return <div className="card otd"><h3>那年今日</h3><p className="mu">记满一个月后，这里会把过去的某一天翻出来给你看。</p></div>
  const years = Number(today.slice(0, 4)) - Number(echo.date.slice(0, 4))
  return <div className="card otd"><h3>{echo.date.slice(5) === today.slice(5) && years > 0 ? (years === 1 ? '去年的今天' : `${years} 年前的今天`) : `${daysBetween(echo.date, today)} 天前的这一天`}</h3>
    <p className="t">{echo.title}</p>{echo.body !== echo.title && <p>{echo.body}</p>}<p className="mu sm">{dayLabel(echo.date)}，{longWeekday(echo.date)}</p>
    <div className="rva"><button type="button" className="btn" onClick={() => openDay(echo.date)}>看看那天</button></div></div>
}

export function ReviewPage() {
  const { ix, open } = useApp()
  const [filter, setFilter] = useState(ALL)
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const days = useTimeline(filter, search)
  const shown = days.slice(0, limit)
  const gallery = days.flatMap((item) => [...item.journals.flatMap((entry) => entry.assetIds), ...item.tx.flatMap((entry) => entry.assetIds ?? []), ...item.loose]).filter((id) => ix.asset(id))
  const tags = [...new Set([...ix.journals.flatMap((item) => item.tags), ...ix.tx.filter((item) => item.worthy).flatMap((item) => item.tags)])].slice(0, 14)
  const latest = [...ix.assets].sort((a, b) => b.createdAt - a.createdAt)
  const pick = (value: string) => { setFilter(value); setLimit(PAGE) }
  const option = (value: string, text: string) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => pick(filter === value ? ALL : value)}>{text}</button>
  const addPhotos = (files: File[]) => open({ kind: 'compose', date: todayISO(), files })
  return <div className="view">
    <PageHead sub={`一共记下 ${ix.journals.filter((item) => item.highlight).length} 件有意义的事，${ix.journals.length} 条记事，${ix.assets.length} 张照片`} title="回顾"><PhotoInput className="btn" onFiles={addPhotos}><Icon name="photo" />加照片</PhotoInput></PageHead>
    <div className="rg">
      <div>
        <div className="searchbox"><Icon name="search" /><input type="search" aria-label="搜索记事和账目" placeholder="搜索记事和账目" value={search} onChange={(event) => { setSearch(event.target.value); setLimit(PAGE) }} /></div>
        <div className="tags">{option(ALL, '全部')}{option(MEANINGFUL, '有意义')}{option(WITH_PHOTO, '有照片')}{tags.map((tag) => option(tag, `#${tag}`))}</div>
        {shown.length ? <div className="tl">{shown.map((item, index) => {
          const month = item.date.slice(0, 7)
          const first = index === 0 || shown[index - 1].date.slice(0, 7) !== month
          const all = ix.txOn(item.date)
          const spent = flow(all, 'expense')
          const earned = flow(all, 'income')
          return <div key={item.date}>
            {first && <div className="tlm"><h2>{monthLabel(month)}</h2><span>{days.filter((entry) => entry.date.startsWith(month)).length} 天</span></div>}
            <article className={`tday ${item.journals.some((entry) => entry.highlight) ? 'hi' : ''}`}>
              <button type="button" className="dd num" aria-label={`打开${dayLabel(item.date)}`} onClick={() => open({ kind: 'day', date: item.date })}>{Number(item.date.slice(8))}<small>{WEEKDAYS[weekday(item.date)]}</small></button>
              <div className="bdy">
                {item.journals.map((entry) => <JournalRow key={entry.id} item={entry} large gallery={gallery} linked={item.tx.filter((bill) => mergedInto(bill, item) === entry.id)} />)}
                {item.tx.filter((bill) => !mergedInto(bill, item)).map((entry) => <TxRow key={entry.id} item={entry} photos gallery={gallery} />)}
                <PhotoStrip ids={item.loose} gallery={gallery} large />
                <p className="dsum">{all.length ? `当天${earned ? `收入 ${yuan(earned)}` : ''}${earned && spent ? '，' : ''}${spent ? `支出 ${yuan(spent)}` : ''}${!earned && !spent ? '只有转账' : ''}` : '当天没有记账'}</p>
              </div>
            </article>
          </div>
        })}</div> : <Empty title={search || filter ? '没有找到' : '还没有可以回顾的事'}>{search || filter ? '换个词试试，或者点「全部」。' : '写一句话，或把一笔值得的花费标出来。'}</Empty>}
        {days.length > limit && <div className="rva" style={{ justifyContent: 'center' }}><button type="button" className="btn" onClick={() => setLimit(limit + PAGE)}>再往前看</button></div>}
      </div>
      <aside>
        <MoodGrid />
        <Echo />
        <div className="card"><div className="ch" style={{ marginBottom: latest.length ? 4 : 8 }}><h3>照片</h3>{latest.length > 0 && <span className="mu sm">{latest.length} 张</span>}</div>
          {latest.length ? <PhotoStrip className="wall" ids={latest.slice(0, 9).map((item) => item.id)} gallery={latest.map((item) => item.id)} /> : <p className="mu sm">给记事加上图片，会收在这里。图片先压缩，再存进这个浏览器，不会上传。</p>}
          <p className="foot-note">用「成长」「人与人」「远方」这样的标签，以后更容易找回这些片段。</p></div>
      </aside>
    </div>
  </div>
}
