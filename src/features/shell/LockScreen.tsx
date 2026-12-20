import { useState } from 'react'
import { Logo } from '../../components/icons'
import { verifyPin, type PinRecord } from '../../domain/security/pinLock'

export function LockScreen({ record, onUnlock }: { record: PinRecord; onUnlock: () => void }) {
  const [pin, setPin] = useState('')
  const [wrong, setWrong] = useState(false)
  const submit = async () => { if (await verifyPin(pin, record)) onUnlock(); else { setWrong(true); setPin('') } }
  return <div className="lock"><div>
    <Logo /><h1>日拾已锁上</h1><p className="mu">输入 PIN，回到你的账本。</p>
    <form onSubmit={(event) => { event.preventDefault(); void submit() }} style={{ display: 'grid', gap: 12, width: '100%' }}>
      <input autoFocus type="password" inputMode="numeric" maxLength={6} aria-label="PIN" value={pin} onChange={(event) => { setPin(event.target.value.replace(/\D/g, '')); setWrong(false) }} />
      {wrong && <p className="out" role="alert">PIN 不对，再试一次。</p>}
      <button type="submit" className="btn pri">解锁</button>
    </form>
  </div></div>
}
