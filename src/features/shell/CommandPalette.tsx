import { useEffect, useRef, useState } from 'react'
import { ROUTE_NAMES, ROUTES, useApp } from '../../app-context'
import { undoStack } from '../../db/repository'
import { Icon } from '../../components/icons'
import { useExit } from '../../components/kit'
import { useLayer } from '../../components/ui'
import { transactionNetCents } from '../../domain/money'
import { dayLabel, todayISO } from '../../lib/date'
import { qty, signed } from '../../lib/format'
import { pushAndroidBarScrim, SKINS } from '../../lib/look'
import { SECTIONS, statusOf, type SectionId } from '../settings/sections'

interface Item { group: string; text: string; hint?: string; key?: string; run: () => void; search?: string }

const SETTING_KEYWORDS: Record<SectionId, string> = {
  budget: '分类 预算',
  accounts: '账户 余额',
  repeat: '固定收支 话费 房租 订阅',
  read: '识别方式 智谱 大模型 Key AI',
  autobook: '自动记账 通知 监听 微信 支付宝 银行',
  backup: '备份 导出 ZIP JSON 照片 同步文件夹',
  bin: '最近删除 回收站 恢复',
  sync: '账号 登录 注册 云同步',
  move: '换设备 二维码 同步',
  import: '导入账单 微信 支付宝 CSV',
  look: '外观 主题 风格 纸本 瑞士 夜读',
  lock: '隐私锁 PIN 锁屏',
  keys: '快捷键',
  about: '版本 更新 检查更新 下载 APK GitHub Release 关于',
  reset: '重新开始 清空 演示'
}

const NARROW_PAL = '(max-width: 860px)'

export function CommandPalette({ onClose, write, undo }: { undo: () => void; onClose: () => void; write: () => void }) {
  const app = useApp()
  const { ix, go, open, openDay, setLook, lock, hasPin } = app
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const [narrow, setNarrow] = useState(() => matchMedia(NARROW_PAL).matches)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const media = matchMedia(NARROW_PAL)
    const listener = () => setNarrow(media.matches)
    media.addEventListener('change', listener)
    return () => media.removeEventListener('change', listener)
  }, [])
  const word = query.trim().toLowerCase()
  const jump = (id: string) => go('settings', id)
  const last = undoStack.peekRecord()
  const matches = (item: Item) => !word || (item.search ?? item.text).toLowerCase().includes(word)
  const settingsItems: Item[] = SECTIONS.map((section) => ({
    group: '设置',
    text: section.name,
    hint: statusOf(section.id, app).text,
    key: section.id === 'keys' ? '?' : undefined,
    search: `${section.name} ${typeof section.hint === 'string' ? section.hint : ''} ${section.id} ${SETTING_KEYWORDS[section.id]}`,
    run: () => jump(section.id)
  }))
  const desktopCommands: Item[] = [
    { group: '命令', text: '写一段话记账', key: 'N', run: write },
    { group: '命令', text: '补一条', run: () => open({ kind: 'compose', date: todayISO() }) },
    ...(last ? [{ group: '命令', text: '撤销上一步', hint: last.label, run: undo }] : []),
    ...ROUTES.map((item, index) => ({ group: '命令', text: `去${ROUTE_NAMES[item]}`, key: String(index + 1), run: () => go(item) })),
    ...SKINS.map((item) => ({ group: '命令', text: `风格：${item.name}`, run: () => setLook({ skin: item.id }) })),
    ...(hasPin ? [{ group: '命令', text: '锁住日拾', run: lock }] : [])
  ]
  const narrowCommon: Item[] = [
    ...(last ? [{ group: '常用', text: '撤销上一步', hint: last.label, run: undo }] : []),
    { group: '常用', text: '备份', run: () => jump('backup') },
    { group: '常用', text: '导入账单', run: () => jump('import') },
    ...SKINS.filter((item) => item.id !== 'auto').map((item) => ({ group: '常用', text: `风格：${item.name}`, run: () => setLook({ skin: item.id }) })),
    ...(hasPin ? [{ group: '常用', text: '锁住日拾', run: lock }] : [])
  ]
  const allRecords = [
    ...ix.journals.map((item) => ({ date: item.date, text: item.title, search: `${item.title} ${item.body} ${item.tags.join(' ')}`, hint: dayLabel(item.date), run: () => openDay(item.date) })),
    ...ix.tx.map((item) => ({ date: item.date, text: `${item.note}　${signed(transactionNetCents(item))}`, search: `${item.note} ${ix.category(item.categoryId)?.name ?? ''} ${ix.account(item.accountId)?.name ?? ''}`, hint: dayLabel(item.date), run: () => openDay(item.date) }))
  ].sort((a, b) => b.date.localeCompare(a.date))
  const allHits = word ? allRecords.filter((item) => item.search.toLowerCase().includes(word)) : []
  const totalHits = allHits.length
  const hits: Item[] = allHits.slice(0, 12).map((item) => ({ group: '记录', text: item.text, hint: item.hint, run: item.run }))
  const recent: Item[] = !word && narrow ? allRecords.slice(0, 5).map((item) => ({ group: '最近记录', text: item.text, hint: item.hint, run: item.run })) : []
  const items: Item[] = word
    ? [...hits, ...desktopCommands.filter(matches), ...settingsItems.filter(matches)]
    : narrow
      ? [...recent, ...narrowCommon]
      : [...desktopCommands, ...settingsItems]
  const at = Math.min(selected, items.length - 1)
  const run = (item: Item | undefined) => { if (!item) return; onClose(); item.run() }
  const ref = useLayer(onClose, (event) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); setSelected(Math.min(items.length - 1, at + 1)) }
    if (event.key === 'ArrowUp') { event.preventDefault(); setSelected(Math.max(0, at - 1)) }
    if (event.key === 'Enter' && !event.isComposing) {
      if (document.activeElement instanceof HTMLButtonElement && list.current?.contains(document.activeElement)) return
      event.preventDefault()
      run(items[at])
    }
  })
  const backdrop = useRef<HTMLDivElement>(null)
  useExit(backdrop)
  useEffect(() => pushAndroidBarScrim(0.3, true), [])
  useEffect(() => { list.current?.querySelector('.sel')?.scrollIntoView({ block: 'nearest' }) }, [at])
  return <div ref={backdrop} className="pal" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <div ref={ref} className="palb" role="dialog" aria-modal="true" aria-label="搜索和命令" tabIndex={-1}>
      <div className="pal-head">
        <Icon name="search" small />
        <input type="text" data-autofocus aria-label="搜索" placeholder={narrow ? '搜账目、记事或设置' : '搜索记录，或输入命令，比如「夜读」「备份」'} value={query} onChange={(event) => { setQuery(event.target.value); setSelected(0) }} />
        <kbd className="pal-esc" aria-hidden="true">Esc</kbd>
      </div>
      <div className="pall" ref={list}>{items.length ? <>{items.map((item, index) => <div key={index}>{(index === 0 || items[index - 1].group !== item.group) && <div className="grp">{item.group}</div>}<button type="button" className={index === at ? 'sel' : ''} onMouseEnter={() => setSelected(index)} onClick={() => run(item)}><span>{item.text}</span>{item.hint && <small>{item.hint}</small>}{item.key && <kbd>{item.key}</kbd>}</button></div>)}{totalHits > 12 && <div className="pal-more">还有 {qty(totalHits - 12, '条')}，换个更具体的词</div>}</> : <div className="empty">没有找到「{query.trim()}」，换个短一点的词试试</div>}</div>
      {!narrow && <div className="pal-foot" aria-hidden="true"><span><kbd>↑</kbd><kbd>↓</kbd> 选择</span><span><kbd>↵</kbd> 执行</span><span><kbd>Esc</kbd> 关闭</span></div>}
    </div>
  </div>
}
