import { useEffect, useRef, useState } from 'react'
import { ROUTE_NAMES, ROUTES, useApp } from '../../app-context'
import { undoStack } from '../../db/repository'
import { useExit } from '../../components/kit'
import { useLayer } from '../../components/ui'
import { transactionNetCents } from '../../domain/money'
import { dayLabel, todayISO } from '../../lib/date'
import { signed } from '../../lib/format'
import { SKINS } from '../../lib/look'

interface Item { group: string; text: string; hint: string; run: () => void }

export function CommandPalette({ onClose, write, undo }: { undo: () => void; onClose: () => void; write: () => void }) {
  const { ix, go, open, openDay, setLook, lock, hasPin } = useApp()
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const word = query.trim().toLowerCase()
  const jump = (id: string) => go('settings', id)
  const last = undoStack.peekRecord()
  const commands: Item[] = [
    { group: '命令', text: '写一段话记账', hint: 'N', run: write },
    { group: '命令', text: '补一条', hint: '', run: () => open({ kind: 'compose', date: todayISO() }) },
    ...(last ? [{ group: '命令', text: '撤销上一步', hint: last.label, run: undo }] : []),
    ...ROUTES.map((item, index) => ({ group: '命令', text: `去${ROUTE_NAMES[item]}`, hint: String(index + 1), run: () => go(item) })),
    ...SKINS.map((item) => ({ group: '命令', text: `风格：${item.name}`, hint: '', run: () => setLook({ skin: item.id }) })),
    { group: '命令', text: '备份和导出', hint: '', run: () => jump('backup') },
    { group: '命令', text: '导入微信 / 支付宝账单', hint: '', run: () => jump('import') },
    ...(hasPin ? [{ group: '命令', text: '锁住日拾', hint: '', run: lock }] : []),
    { group: '命令', text: '快捷键', hint: '?', run: () => jump('keys') }
  ].filter((item) => !word || item.text.toLowerCase().includes(word))
  const hits = !word ? [] : [
    ...ix.journals.filter((item) => `${item.title} ${item.body} ${item.tags.join(' ')}`.toLowerCase().includes(word)).map((item) => ({ date: item.date, group: '记录', text: item.title, hint: dayLabel(item.date), run: () => openDay(item.date) })),
    ...ix.tx.filter((item) => `${item.note} ${ix.category(item.categoryId)?.name ?? ''} ${ix.account(item.accountId)?.name ?? ''}`.toLowerCase().includes(word)).map((item) => ({ date: item.date, group: '记录', text: `${item.note}　${signed(transactionNetCents(item))}`, hint: dayLabel(item.date), run: () => openDay(item.date) }))
  ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12)
  const items: Item[] = [...commands, ...hits]
  const at = Math.min(selected, items.length - 1)
  const run = (item: Item | undefined) => { if (!item) return; onClose(); item.run() }
  const ref = useLayer(onClose, (event) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); setSelected(Math.min(items.length - 1, at + 1)) }
    if (event.key === 'ArrowUp') { event.preventDefault(); setSelected(Math.max(0, at - 1)) }
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); run(items[at]) }
  })
  const backdrop = useRef<HTMLDivElement>(null)
  useExit(backdrop)
  useEffect(() => { list.current?.querySelector('.sel')?.scrollIntoView({ block: 'nearest' }) }, [at])
  return <div ref={backdrop} className="pal" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <div ref={ref} className="palb" role="dialog" aria-modal="true" aria-label="搜索和命令" tabIndex={-1}>
      <input type="text" data-autofocus aria-label="搜索" placeholder="搜索记录，或输入命令，比如「夜读」「备份」" value={query} onChange={(event) => { setQuery(event.target.value); setSelected(0) }} />
      <div className="pall" ref={list}>{items.length ? items.map((item, index) => <div key={index}>{(index === 0 || items[index - 1].group !== item.group) && <div className="grp">{item.group}</div>}<button type="button" className={index === at ? 'sel' : ''} onClick={() => run(item)}><span>{item.text}</span>{item.hint && <small>{item.hint}</small>}</button></div>) : <div className="empty">没有匹配的内容</div>}</div>
    </div>
  </div>
}
