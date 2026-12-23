import { useRef, useState } from 'react'
import { Logo } from '../../components/icons'
import { useExit } from '../../components/kit'
import { repository } from '../../db/repository'
import { verifyPin, type PinRecord } from '../../domain/security/pinLock'

export function LockScreen({ readFailed, refresh, onUnlock }: { readFailed: boolean; refresh: () => Promise<void>; onUnlock: () => void }) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const screen = useRef<HTMLDivElement>(null)
  const submit = async () => {
    try {
      const record = await repository.getMeta<PinRecord | null>('pinAuth')
      // 没有记录是隐私锁已经在别处关掉了，这一页没收到信号
      if (!record || await verifyPin(pin, record) && (await repository.getMeta<PinRecord | null>('pinAuth'))?.hash === record.hash) {
        if (readFailed || !record) await refresh()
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
  useExit(screen)
  return <div ref={screen} className="lock"><div>
    <Logo /><h1>日拾已锁上</h1><p className="mu">输入 PIN，回到你的账本。</p>
    <form onSubmit={(event) => { event.preventDefault(); void submit() }} style={{ display: 'grid', gap: 12, width: '100%' }}>
      <input autoFocus type="password" inputMode="numeric" maxLength={6} aria-label="PIN" value={pin} onChange={(event) => { setPin(event.target.value.replace(/\D/g, '')); setError('') }} />
      {(error || readFailed) && <p className="bad" role="alert">{error || '账本读取失败，输入 PIN 重试。'}</p>}
      <button type="submit" className="btn pri">解锁</button>
    </form>
  </div></div>
}
