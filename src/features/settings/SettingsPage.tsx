import { useEffect, useLayoutEffect, useRef, useState, type ComponentType } from 'react'
import { useApp } from '../../app-context'
import { Icon, Tile } from '../../components/icons'
import { play } from '../../components/kit'
import { hasLayer, layerHistoryPending } from '../../components/ui'
import { triggerFeedback } from '../../lib/feedback'
import { backToIndex, NARROW } from '../../lib/settingsHistory'
import { AboutPanel } from './about-panel'
import { AutoBookPanel } from './autobook-panel'
import { AccountsPanel, BudgetPanel, RepeatPanel } from './ledger-panels'
import { KeysPanel, LockPanel, LookPanel } from './look-panels'
import { ReadPanel } from './read-panel'
import { GROUPS, sectionOf, SECTIONS, statusOf, type SectionId } from './sections'
import { SyncPanel } from './sync-panel'
import { BackupPanel, BinPanel, ImportPanel, MovePanel, ResetPanel } from './vault-panels'

const PANELS: Record<SectionId, ComponentType> = {
  budget: BudgetPanel, accounts: AccountsPanel, repeat: RepeatPanel, read: ReadPanel, autobook: AutoBookPanel,
  backup: BackupPanel, bin: BinPanel, sync: SyncPanel, move: MovePanel, import: ImportPanel,
  look: LookPanel, lock: LockPanel, keys: KeysPanel, about: AboutPanel, reset: ResetPanel
}

function useNarrow() {
  const [narrow, setNarrow] = useState(() => matchMedia(NARROW).matches)
  useEffect(() => {
    const media = matchMedia(NARROW)
    const listener = () => setNarrow(media.matches)
    media.addEventListener('change', listener)
    return () => media.removeEventListener('change', listener)
  }, [])
  return narrow
}

/** 离开目录时的滚动位置和那一行，返回时用。 */
let left: { top: number; id: SectionId } | undefined

function Index({ current, onLeave }: { current?: SectionId; onLeave: (id: SectionId) => void }) {
  const app = useApp()
  const [noHover, setNoHover] = useState(() => matchMedia('(hover: none)').matches)
  useEffect(() => {
    const media = matchMedia('(hover: none)')
    const listener = () => setNoHover(media.matches)
    media.addEventListener('change', listener)
    return () => media.removeEventListener('change', listener)
  }, [])
  return <nav className="idx" aria-label="设置目录"><h1>设置</h1>{GROUPS.map((group) => <div key={group.name}>
    {group.name && <h2>{group.name}</h2>}
    <div className={`card ${group.name ? '' : 'alone'}`}>{group.items.filter((item) => !noHover || item.id !== 'keys').map((item) => {
      const status = statusOf(item.id, app)
      return <a key={item.id} id={`row-${item.id}`} className="ix" href={`#settings/${item.id}`} aria-current={current === item.id ? 'true' : undefined} onClick={() => { void triggerFeedback('tap'); onLeave(item.id) }}>
        <Tile name={item.icon} color={item.color} /><b>{item.name}</b><span className={`v ${status.bad ? 'bad' : ''}`}>{status.text}</span><Icon name="right" />
      </a>
    })}</div>
  </div>)}</nav>
}

function Detail({ id, focus, up }: { id: SectionId; focus: boolean; up: boolean }) {
  const section = SECTIONS.find((item) => item.id === id)!
  const Panel = PANELS[id]
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (!focus) return
    // 从命令面板过来时，浏览器退栈会恢复滚动位置，等它结束再把标题露出来
    let frame: number
    const settle = () => {
      if (layerHistoryPending() || hasLayer()) { frame = requestAnimationFrame(settle); return }
      title.current?.focus({ preventScroll: true })
      const box = title.current?.getBoundingClientRect()
      if (box && (box.top < 0 || box.bottom > innerHeight)) title.current?.closest('.det')?.scrollIntoView({ block: 'start' })
    }
    frame = requestAnimationFrame(settle)
    return () => cancelAnimationFrame(frame)
  }, [focus])
  return <section className="det" id={`set-${id}`} aria-label={section.name}>
    {up && <button type="button" className="up" onClick={backToIndex}><Icon name="left" />设置</button>}
    <header className="title"><Tile name={section.icon} color={section.color} /><div><h2 ref={title} tabIndex={-1}>{section.name}</h2>{section.hint && <p>{section.hint}</p>}</div></header>
    <div className="body"><Panel /></div>
  </section>
}

export function SettingsPage({ section }: { section?: string }) {
  const narrow = useNarrow()
  const chosen = sectionOf(section)?.id
  const shown = chosen ?? (narrow ? undefined : 'budget')
  // 离开设置就忘掉，下次进来从头看
  useEffect(() => () => { left = undefined }, [])
  // 回到目录：先回原来的位置，焦点落在刚才那一行
  useLayoutEffect(() => {
    if (chosen || !left) return
    const { top, id } = left
    left = undefined
    if (narrow) window.scrollTo(0, top)
    document.getElementById(`row-${id}`)?.focus({ preventScroll: true })
  }, [chosen, narrow])
  // 手机上进详情从右边推进来，返回从左边推回来；电脑上目录不动，只有详情淡入
  const page = useRef<HTMLDivElement>(null)
  const last = useRef(shown)
  useLayoutEffect(() => {
    const from = last.current
    last.current = shown
    if (from === shown) return
    const by = !narrow || (from && shown) ? '0' : shown ? '30%' : '-30%'
    play(page.current?.querySelector(shown ? '.det' : '.idx'), [{ transform: `translateX(${by})`, opacity: 0 }, { transform: 'none', opacity: 1 }], { name: 'push' })
  }, [shown, narrow])
  return <div className="view set" ref={page}>
    {(!narrow || !chosen) && <Index current={shown} onLeave={(id) => { left = { top: window.scrollY, id } }} />}
    {shown && <Detail key={shown} id={shown} focus={chosen !== undefined} up={narrow} />}
  </div>
}
