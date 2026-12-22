import { useState } from 'react'
import { useApp } from '../../app-context'
import { Button, Card, Row, submit } from '../../components/kit'
import { Seg } from '../../components/ui'
import { useSaveLock } from '../../components/useLocalDraft'
import { repository } from '../../db/repository'
import { hashPin, lockChannel } from '../../domain/security/pinLock'
import { cssVars } from '../../lib/css'
import { todayISO } from '../../lib/date'
import { ACCENTS, resolveSkin, SKINS, type Skin } from '../../lib/look'
import { KEYS } from './sections'

/** 主题小样：直接套 data-look，颜色跟着 looks.css 走。跟随系统是两套各占一半。 */
function Sample({ skin }: { skin: Skin }) {
  const day = Number(todayISO().slice(8))
  return <span className="sample" aria-hidden="true">{(skin === 'auto' ? ['paper', 'night'] : [skin]).map((name) => <span key={name} data-look={name}><b>{day}</b></span>)}</span>
}

export function LookPanel() {
  const { look, setLook } = useApp()
  const night = resolveSkin(look.skin) === 'night'
  return <>
    <Card title="风格"><div className="looks" role="radiogroup" aria-label="风格">{SKINS.map((item) => <label key={item.id}><input type="radio" name="skin" aria-label={item.name} checked={look.skin === item.id} onChange={() => setLook({ skin: item.id })} /><Sample skin={item.id} />{item.name}<small>{item.hint}</small></label>)}</div></Card>
    <Card>
      <Row wide title="强调色" hint="按钮和选中跟着变，图表不变"><span className="dots" role="radiogroup" aria-label="强调色">{ACCENTS.map((item, index) => item.retired ? null : <label key={item.name} title={item.name} style={cssVars({ '--c': (night ? item.dark : item.light) || 'var(--ac0)' })}><input type="radio" name="accent" aria-label={`强调色：${item.name}`} checked={look.accent === index} onChange={() => setLook({ accent: index })} /><i /></label>)}</span></Row>
      <Row title="圆角" htmlFor="rs"><input id="rs" type="range" min="0" max="1.6" step="0.1" value={look.rs} onChange={(event) => setLook({ rs: Number(event.target.value) })} /></Row>
      <Row title="字号" htmlFor="fs"><input id="fs" type="range" min="0.9" max="1.15" step="0.05" value={look.fs} onChange={(event) => setLook({ fs: Number(event.target.value) })} /></Row>
      <Row title="疏密"><Seg label="疏密" value={look.gap < 1 ? 'tight' : 'loose'} options={[['loose', '舒展'], ['tight', '紧凑']]} onChange={(value) => setLook({ gap: value === 'tight' ? 0.8 : 1 })} /></Row>
    </Card>
  </>
}

export function LockPanel() {
  const { refresh, toast, lock, hasPin } = useApp()
  const { saving, run } = useSaveLock()
  const [pin, setPin] = useState('')
  const [again, setAgain] = useState('')
  const save = () => run(async () => {
    if (!/^\d{4,6}$/.test(pin) || pin !== again) { toast('PIN 要是两次一致的 4 到 6 位数字'); return }
    await repository.setMeta('pinAuth', await hashPin(pin), { recordUndo: false })
    lockChannel?.postMessage('lock')
    await refresh(); setPin(''); setAgain(''); toast('隐私锁已设好，离开页面会自动锁上')
  })
  return <Card><form onSubmit={submit(save)}>
    <Row wide title={hasPin ? '换一个 PIN' : 'PIN'} htmlFor="pin"><input id="pin" type="password" autoComplete="new-password" inputMode="numeric" maxLength={6} placeholder="4 到 6 位数字" value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, ''))} /></Row>
    <Row wide title="再输一次 PIN" htmlFor="pin-again"><input id="pin-again" type="password" autoComplete="new-password" inputMode="numeric" maxLength={6} placeholder="和上面一样" value={again} onChange={(event) => setAgain(event.target.value.replace(/\D/g, ''))} /></Row>
    <div className="do-row"><Button type="submit" kind="pri" disabled={saving}>保存 PIN</Button><Button disabled={!hasPin || saving} title={hasPin ? undefined : '设好 PIN 后可用'} onClick={lock}>立即上锁</Button></div>
  </form></Card>
}

export function KeysPanel() {
  return <Card>{KEYS.map(([text, key]) => <Row key={key} title={text}><kbd>{key}</kbd></Row>)}</Card>
}
