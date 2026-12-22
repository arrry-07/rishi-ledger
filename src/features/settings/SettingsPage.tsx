import { useApp } from '../../app-context'
import { PhotoStrip } from '../../components/photos'
import { useSaveLock } from '../../components/useLocalDraft'
import { recentlyDeleted, repository } from '../../db/repository'
import { yuan } from '../../lib/format'
import { cssVars, PageHead, Seg } from '../../components/ui'
import { ACCENTS, resolveSkin, SKINS } from '../../lib/look'
import { AccountsCard, BudgetCard, RecurringCard } from './ledger-cards'
import { AiCard, BackupCard, CloudSyncCard, DataCard, ImportCard, PinCard } from './vault-cards'

const SECTIONS = [['look', '外观'], ['budget', '预算'], ['accounts', '账户'], ['recurring', '固定收支'], ['import', '账单导入'], ['cloud', '云同步'], ['backup', '备份与同步'], ['ai', '解析方式'], ['pin', '隐私锁'], ['deleted', '最近删除'], ['data', '数据'], ['keys', '快捷键']]
const KEYS = [['N', '写一段话记账'], ['Ctrl ↵', '识别 / 确认入账'], ['Ctrl K 或 /', '搜索和命令'], ['1 到 6', '切换页面'], ['← →', '前后一天或一个月'], ['T', '回到今天'], ['S', '切换下一套风格'], ['?', '打开这张表'], ['Esc', '关闭弹层']]

function LookCard() {
  const { look, setLook } = useApp()
  const night = resolveSkin(look.skin) === 'night'
  return <div className="card" id="set-look"><h2>外观</h2><p className="mu">风格、颜色和疏密随时可以换，不影响数据。</p>
    <div className="skg">{SKINS.map((item) => <button key={item.id} type="button" className="sk" aria-pressed={look.skin === item.id} onClick={() => setLook({ skin: item.id })}><span className="pv" data-look={resolveSkin(item.id)}><b>12月20日</b><i /><i /></span><span>{item.name}<small>{item.hint}</small></span></button>)}</div>
    <div className="row"><span className="lb2">强调色</span><div className="sws">{ACCENTS.map((item, index) => <button key={item.name} type="button" title={item.name} aria-label={`强调色：${item.name}`} aria-pressed={look.accent === index} style={cssVars({ '--c': (night ? item.dark : item.light) || 'linear-gradient(135deg, var(--ink) 50%, var(--sf2) 50%)' })} onClick={() => setLook({ accent: index })} />)}</div></div>
    <div className="row"><label className="lb2" htmlFor="rs">圆角</label><input id="rs" type="range" min="0" max="1.6" step="0.1" value={look.rs} onChange={(event) => setLook({ rs: Number(event.target.value) })} /></div>
    <div className="row"><label className="lb2" htmlFor="fs">字号</label><input id="fs" type="range" min="0.9" max="1.15" step="0.05" value={look.fs} onChange={(event) => setLook({ fs: Number(event.target.value) })} /></div>
    <div className="row"><span className="lb2">密度</span><Seg label="密度" value={look.gap < 1 ? 'tight' : 'loose'} options={[['loose', '舒展'], ['tight', '紧凑']]} onChange={(value) => setLook({ gap: value === 'tight' ? 0.8 : 1 })} /></div>
  </div>
}

function DeletedCard() {
  const { snapshot, refresh, toast } = useApp()
  const { saving, run } = useSaveLock()
  const rows = [...snapshot.transactions, ...snapshot.journalEntries]
    .filter((item) => recentlyDeleted(item))
    .sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
  const restore = (items: typeof rows) => run(async () => {
    await repository.restoreDeleted({
      transactions: items.filter((item) => 'amountCents' in item).map((item) => item.id),
      journals: items.filter((item) => 'title' in item).map((item) => item.id)
    })
    await refresh()
    toast('已找回', true)
  })
  return <div className="card" id="set-deleted">
    <div className="ch"><h2>最近删除</h2>{rows.length > 0 && <button type="button" className="btn small" disabled={saving} onClick={() => { if (window.confirm(`确定找回全部 ${rows.length} 条账目和记事吗？`)) void restore(rows) }}>全部找回</button>}</div>
    <p className="mu">最近 30 天删除的账目和记事，共 {rows.length} 条。照片只能从保存过原图的设备找回。</p>
    {rows.map((item) => <div className="li" key={item.id}>
      <div>{'amountCents' in item ? `${item.note} · ${yuan(item.amountCents)}` : item.title}
        <small>{item.date} · {new Date(item.deletedAt!).toLocaleDateString()} 删除</small>
        <PhotoStrip ids={item.assetIds ?? []} />
      </div>
      <button type="button" className="btn small" disabled={saving} onClick={() => void restore([item])}>找回</button>
    </div>)}
  </div>
}

export function SettingsPage() {
  return <div className="view">
    <PageHead sub="外观、预算、账户和数据都在这里" title="设置" />
    <div className="jump" aria-label="跳到">{SECTIONS.map(([id, name]) => <button key={id} type="button" onClick={() => document.getElementById(`set-${id}`)?.scrollIntoView({ behavior: 'smooth' })}>{name}</button>)}</div>
    <div className="set">
      <div className="stack"><LookCard /><BudgetCard /><AccountsCard /><RecurringCard /></div>
      <div className="stack"><ImportCard /><CloudSyncCard /><BackupCard /><AiCard /><PinCard /><DeletedCard /><DataCard />
      <div className="card" id="set-keys"><h2>快捷键</h2><p className="mu">按问号随时打开这张表。打字时单键不会触发。</p><div className="krow">{KEYS.map(([key, text]) => <div key={key}><span>{text}</span><kbd>{key}</kbd></div>)}</div></div></div>
    </div>
  </div>
}
