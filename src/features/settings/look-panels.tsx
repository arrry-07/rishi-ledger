import { useState } from 'react'
import { useApp } from '../../app-context'
import { Button, Card, Row, submit } from '../../components/kit'
import { Seg } from '../../components/ui'
import { useSaveLock } from '../../components/useLocalDraft'
import { repository } from '../../db/repository'
import { hashPin, lockChannel, verifyPin, type PinRecord } from '../../domain/security/pinLock'
import { cssVars } from '../../lib/css'
import { todayISO } from '../../lib/date'
import { triggerFeedback } from '../../lib/feedback'
import { ACCENTS, resolveSkin, SKINS, type Skin } from '../../lib/look'
import { KEYS } from './sections'

function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (next: boolean) => void }) {
  return <button type="button" role="switch" aria-label={label} aria-checked={checked} className={`sw ${checked ? 'on' : ''}`} onClick={() => onChange(!checked)}><i aria-hidden="true" /></button>
}

/** 主题小样：直接套 data-look，颜色跟着 looks.css 走。跟随系统是两套各占一半。 */
function Sample({ skin }: { skin: Skin }) {
  const day = Number(todayISO().slice(8))
  return <span className="sample" aria-hidden="true">{(skin === 'auto' ? ['paper', 'night'] : [skin]).map((name) => <span key={name} data-look={name}><b>{day}</b></span>)}</span>
}

export function LookPanel() {
  const { look, setLook, feedbackPrefs, setFeedbackPrefs, shibaoPrefs, setShibaoPrefs } = useApp()
  const night = resolveSkin(look.skin) === 'night'
  const toggleSound = (soundEnabled: boolean) => {
    setFeedbackPrefs({ soundEnabled })
    void triggerFeedback('tap', { preview: true })
  }
  const toggleHaptics = (hapticsEnabled: boolean) => {
    setFeedbackPrefs({ hapticsEnabled })
    void triggerFeedback('tap', { preview: true })
  }
  return <>
    <Card title="风格"><div className="looks" role="radiogroup" aria-label="风格">{SKINS.map((item) => <label key={item.id}><input type="radio" name="skin" aria-label={item.name} checked={look.skin === item.id} onChange={() => setLook({ skin: item.id })} /><Sample skin={item.id} />{item.name}<small>{item.hint}</small></label>)}</div></Card>
    <Card>
      <Row wide title="强调色" hint="按钮和选中跟着变，图表不变"><span className="dots" role="radiogroup" aria-label="强调色">{ACCENTS.map((item, index) => item.retired ? null : <label key={item.name} title={item.name} style={cssVars({ '--c': (night ? item.dark : item.light) || 'var(--ac0)' })}><input type="radio" name="accent" aria-label={`强调色：${item.name}`} checked={look.accent === index} onChange={() => setLook({ accent: index })} /><i /></label>)}</span></Row>
      <Row title="圆角" htmlFor="rs"><input id="rs" type="range" min="0" max="1.6" step="0.1" value={look.rs} onChange={(event) => setLook({ rs: Number(event.target.value) })} /></Row>
      <Row title="字号" htmlFor="fs"><input id="fs" type="range" min="0.9" max="1.15" step="0.05" value={look.fs} onChange={(event) => setLook({ fs: Number(event.target.value) })} /></Row>
      <Row title="疏密"><Seg label="疏密" value={look.gap < 1 ? 'tight' : 'loose'} options={[['loose', '舒展'], ['tight', '紧凑']]} onChange={(value) => setLook({ gap: value === 'tight' ? 0.8 : 1 })} /></Row>
    </Card>
    <Card title="交互与拾宝">
      <div className="sw-grid">
        <div className="sw-item"><div><b>声音反馈</b><small>记账、星标、存入与同步轻声提示</small></div><Switch label="声音反馈" checked={feedbackPrefs.soundEnabled} onChange={toggleSound} /></div>
        <div className="sw-item"><div><b>震动反馈</b><small>滑动过阈值与交互时的轻触震动</small></div><Switch label="震动反馈" checked={feedbackPrefs.hapticsEnabled} onChange={toggleHaptics} /></div>
        <div className="sw-item"><div><b>显示拾宝</b><small>角落放置像素印章小兽，提醒预算与导入</small></div><Switch label="显示拾宝" checked={shibaoPrefs.visible} onChange={(visible) => setShibaoPrefs({ visible })} /></div>
        <div className="sw-item"><div><b>拾宝安静模式</b><small>保留拾宝身影，收起气泡与互动动效</small></div><Switch label="拾宝安静模式" checked={shibaoPrefs.quiet} onChange={(quiet) => setShibaoPrefs({ quiet })} /></div>
      </div>
    </Card>
  </>
}

export function LockPanel() {
  const { refresh, toast, lock, hasPin } = useApp()
  const { saving, run } = useSaveLock()
  const [now, setNow] = useState('')
  const [pin, setPin] = useState('')
  const [again, setAgain] = useState('')
  const clear = () => { setNow(''); setPin(''); setAgain('') }
  /** 换和关之前先认现在的 PIN；以本机数据库为准，别的标签页可能刚改过。 */
  const allowed = async () => {
    const record = await repository.getMeta<PinRecord | null>('pinAuth')
    if (!record || await verifyPin(now, record)) return true
    setNow(''); toast('现在的 PIN 不对'); return false
  }
  const save = () => run(async () => {
    if (!/^\d{4,6}$/.test(pin) || pin !== again) { toast('PIN 要是两次一致的 4 到 6 位数字'); return }
    if (!await allowed()) return
    await repository.setMeta('pinAuth', await hashPin(pin), { recordUndo: false })
    lockChannel?.postMessage('lock')
    await refresh(); clear(); toast('隐私锁已设好，离开页面会自动锁上')
  }, '没有保存成功，刚填的还在，再试一次；一直不行就看看手机空间')
  const turnOff = () => run(async () => {
    if (!await allowed()) return
    // 写一条空记录而不是删掉：撤销清空、合并这类整本操作时，现在没有的记录会被旧快照带回来
    await repository.setMeta('pinAuth', null, { recordUndo: false })
    lockChannel?.postMessage('off')
    await refresh(); clear(); toast('隐私锁已关掉')
  })
  const field = (id: string, title: string, value: string, set: (value: string) => void, placeholder: string, autoComplete = 'new-password') =>
    <Row wide title={title} htmlFor={id}><input id={id} type="password" autoComplete={autoComplete} inputMode="numeric" maxLength={6} placeholder={placeholder} value={value} onChange={(event) => set(event.target.value.replace(/\D/g, ''))} /></Row>
  return <Card><form onSubmit={submit(save)}>
    {hasPin && field('pin-now', '现在的 PIN', now, setNow, '换掉或关闭都要先输对', 'current-password')}
    {field('pin', hasPin ? '换一个 PIN' : 'PIN', pin, setPin, '4 到 6 位数字')}
    {field('pin-again', '再输一次 PIN', again, setAgain, '和上面一样')}
    <div className="do-row"><Button type="submit" kind="pri" disabled={saving}>保存 PIN</Button><Button disabled={!hasPin || saving} title={hasPin ? undefined : '设好 PIN 后可用'} onClick={lock}>立即上锁</Button>{hasPin && <Button disabled={saving} onClick={() => void turnOff()}>关闭隐私锁</Button>}</div>
  </form></Card>
}

export function KeysPanel() {
  return <Card>{KEYS.map(([text, key]) => <Row key={key} title={text}><kbd>{key}</kbd></Row>)}</Card>
}
