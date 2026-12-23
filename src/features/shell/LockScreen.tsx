import { useRef, useState } from 'react'
import { Logo } from '../../components/icons'
import { useExit } from '../../components/kit'
import { LedgerRuleError, repository } from '../../db/repository'
import { lockChannel, verifyPin, type PinRecord } from '../../domain/security/pinLock'
import { cloudSync } from '../../domain/sync/cloudSync'

export function LockScreen({ epoch, readFailed, refresh, onUnlock, onBeforeWipe, onWiped, onCheckWipe }: {
  epoch: string
  readFailed: boolean
  refresh: () => Promise<void>
  onUnlock: () => void
  onBeforeWipe: () => void
  onWiped: () => Promise<void>
  onCheckWipe: () => Promise<boolean>
}) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [step, setStep] = useState<'closed' | 'explain' | 'confirm'>('closed')
  const [confirmEpoch, setConfirmEpoch] = useState<string | null>(null)
  const [clearing, setClearing] = useState(false)
  const screen = useRef<HTMLDivElement>(null)
  const submit = async () => {
    try {
      const record = await repository.getMeta<PinRecord | null>('pinAuth')
      // 没有记录是隐私锁已经在别处关掉了，这一页没收到信号；若是忘 PIN 清本机则走整页重置
      if (!record) {
        if (await onCheckWipe()) return
        await refresh()
        if (screen.current) onUnlock()
        return
      }
      if (await verifyPin(pin, record) && (await repository.getMeta<PinRecord | null>('pinAuth'))?.hash === record.hash) {
        if (readFailed) await refresh()
        // 再次收到上锁信号时旧锁屏已卸载，丢弃过期的验证结果。
        if (screen.current) onUnlock()
        return
      }
      setError('PIN 不对，再试一次。')
    } catch {
      setError('本机读取失败，请重试。')
    }
    setPin('')
  }
  const wipe = async () => {
    if (clearing) return
    setClearing(true)
    setError('')
    const targetEpoch = confirmEpoch ?? epoch
    try {
      // 先核对本机账本归属，避免旧锁屏确认把另一页已换上的新账本清掉
      if (await repository.localEpoch() !== targetEpoch) {
        window.location.reload()
        return
      }
      // 先卸载后台挂载树并清理内存态，避免清空期间或清空后旧组件写回本机
      onBeforeWipe()
      // 不碰云端：统一清空本机、推进代次、清 PIN 与撤销栈，并仅清理本页同步内存态
      await repository.resetLocalForForgottenPin({
        expectedEpoch: targetEpoch,
        disconnectSync: () => { cloudSync.forgetLocalConnection() }
      })
      lockChannel?.postMessage('wipe')
      await refresh()
      if (screen.current) await onWiped()
    } catch (error) {
      if (error instanceof LedgerRuleError && error.code === 'stale_epoch') {
        window.location.reload()
        return
      }
      setError('清空没有完成，请重试。')
      setClearing(false)
    }
  }
  useExit(screen)
  return <div ref={screen} className="lock"><div>
    <Logo /><h1>日拾已锁上</h1><p className="mu">输入 PIN，回到你的账本。</p>
    <form onSubmit={(event) => { event.preventDefault(); void submit() }} style={{ display: 'grid', gap: 12, width: '100%' }}>
      <input autoFocus type="password" inputMode="numeric" maxLength={6} aria-label="PIN" value={pin} onChange={(event) => { setPin(event.target.value.replace(/\D/g, '')); setError('') }} />
      {(error || readFailed) && <p className="bad" role="alert">{error || '账本读取失败，输入 PIN 重试。'}</p>}
      <button type="submit" className="btn pri" disabled={clearing}>解锁</button>
    </form>
    {step === 'closed' && <button type="button" className="link sm" style={{ minHeight: 44 }} onClick={() => { setConfirmEpoch(epoch); setStep('explain') }}>忘了 PIN</button>}
    {step !== 'closed' && <div className="msg" style={{ width: '100%', textAlign: 'left', display: 'grid', gap: 10 }}>
      <p>PIN 没法找回。账本登录过账号，或者导出过备份，可以清掉这台再接回来；两样都没有，就先别清。</p>
      {step === 'explain' ? <button type="button" className="btn danger" onClick={() => setStep('confirm')}>清掉这台的账本</button>
        : <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <button type="button" className="btn" disabled={clearing} onClick={() => { setConfirmEpoch(null); setStep('closed') }}>取消</button>
          <button type="button" className="btn danger" disabled={clearing} onClick={() => void wipe()}>确认清掉</button>
        </div>}
    </div>}
  </div></div>
}
