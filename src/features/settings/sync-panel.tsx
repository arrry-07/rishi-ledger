import { useEffect, useState } from 'react'
import { useApp } from '../../app-context'
import { Button, Card, Pick, Row } from '../../components/kit'
import { cloudSync } from '../../domain/sync/cloudSync'
import { qrDataUrl } from '../../domain/sync/qrTransfer'
import { dayLabel, toISO } from '../../lib/date'
import { Camera, reason } from './shared'

function formatSyncTime(timestamp: number): string {
  const date = new Date(timestamp)
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  const ss = String(date.getSeconds()).padStart(2, '0')
  return `${dayLabel(toISO(date))} ${hh}:${mm}:${ss}`
}

export function SyncPanel() {
  const { syncState, refresh, toast } = useApp()
  const [tab, setTab] = useState<'new' | 'join'>('new')
  const [setupCode, setSetupCode] = useState('')
  const [joinCode, setJoinCode] = useState('')
  const [reveal, setReveal] = useState(false)
  const [qrUrl, setQrUrl] = useState('')
  const [scanOpen, setScanOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [manualSync, setManualSync] = useState(false)
  const [syncNotice, setSyncNotice] = useState('')
  const syncing = manualSync || syncState.phase === 'syncing'

  // 「离线/连不上」的提示只针对刚才那次点击，状态一变就收起
  useEffect(() => {
    if (syncState.phase !== 'offline') setSyncNotice('')
  }, [syncState.phase])

  useEffect(() => {
    if (!syncState.enabled) {
      setReveal(false)
      setQrUrl('')
    }
  }, [syncState.enabled])

  const enableNew = async () => {
    setBusy(true)
    setMessage('')
    try {
      const next = await cloudSync.enableNew(setupCode)
      if (next.enabled) {
        setSetupCode('')
        await refresh()
        toast('云同步已开启，请妥善保存同步码')
      }
    } finally {
      setBusy(false)
    }
  }

  const connectExisting = async () => {
    setBusy(true)
    setMessage('')
    try {
      const next = await cloudSync.connectExisting(joinCode)
      if (next.enabled) {
        setJoinCode('')
        await refresh()
        toast('已接入云端账本并完成同步')
      }
    } finally {
      setBusy(false)
    }
  }

  const syncNow = async () => {
    setManualSync(true)
    setMessage('')
    setSyncNotice('')
    try {
      const next = await cloudSync.syncNow()
      await refresh()
      if (next.phase === 'idle') toast('已同步')
      else if (next.phase === 'offline') setSyncNotice(navigator.onLine === false ? '当前离线，账已记在本机，联网后会自动同步。' : '连不上服务器，账已记在本机，请稍后再试。')
    } catch (error) {
      setMessage(reason(error, '同步失败，请稍后再试'))
    } finally {
      setManualSync(false)
    }
  }

  const disconnect = async () => {
    setBusy(true)
    setMessage('')
    try {
      await cloudSync.disconnect()
      toast('已断开同步，本地和云端数据都保留')
    } finally {
      setBusy(false)
    }
  }

  const deleteCloud = async () => {
    if (!window.confirm('会删除云端加密账本并断开这台设备的同步，本地数据会保留，继续吗？')) return
    setBusy(true)
    setMessage('')
    try {
      const next = await cloudSync.deleteCloudAndDisconnect()
      if (!next.enabled) toast('云端账本已删除，已断开同步')
    } finally {
      setBusy(false)
    }
  }

  const copySyncCode = async () => {
    if (!syncState.syncCode) return
    try {
      await navigator.clipboard.writeText(syncState.syncCode)
      toast('同步码已复制')
    } catch {
      setReveal(true)
      setMessage('浏览器不让复制，已为你显示同步码，请手动复制。')
    }
  }

  const toggleQr = async () => {
    if (qrUrl) {
      setQrUrl('')
      return
    }
    if (!syncState.syncCode) return
    try {
      setQrUrl(await qrDataUrl({ index: 0, total: 1, payload: syncState.syncCode }))
    } catch {
      setMessage('二维码没有生成出来，请改用复制同步码。')
    }
  }

  const notes = <>
    {syncState.error && <p className="msg" role="alert">{syncState.error}</p>}
    {syncNotice && <p className="msg" role="status">{syncNotice}</p>}
    {message && <p className="msg" role="status">{message}</p>}
  </>
  if (!syncState.enabled) return <>
    <Card><Pick name="sync-way" label="开启方式" value={tab} options={[['new', '这是第一台设备', '会生成一串同步码，记得抄下来。丢了就解不开云端那份，只能从还有数据的设备重新建立。'], ['join', '另一台已经开了', '把那边的同步码填进来。']]} onChange={(value) => { setTab(value); setMessage('') }} /></Card>
    {tab === 'new' ? <Card>
      <Row wide title="开启口令" hint="防止别人占用你的额度" htmlFor="cloud-setup"><input id="cloud-setup" type="password" autoComplete="off" placeholder="部署网站时设的口令" value={setupCode} onChange={(event) => setSetupCode(event.target.value)} /></Row>
      <div className="do-row"><Button kind="pri" disabled={busy || !setupCode.trim()} onClick={() => void enableNew()}>生成同步码并开启</Button></div>
      {notes}
    </Card> : <Card>
      <Row wide title="同步码" htmlFor="cloud-code-in"><input id="cloud-code-in" type="password" autoComplete="off" placeholder="粘贴另一台的同步码" value={joinCode} onChange={(event) => setJoinCode(event.target.value)} /><Button onClick={() => setScanOpen(true)}>相机扫码</Button></Row>
      <div className="do-row"><Button kind="pri" disabled={busy || !joinCode.trim()} onClick={() => void connectExisting()}>连接并同步</Button></div>
      {notes}
    </Card>}
    <p className="aside">没改过的演示内容不会上传，开启成功后才从这台清掉。</p>
    {scanOpen && <Camera onClose={() => setScanOpen(false)} onFail={(text) => { setMessage(text); setScanOpen(false) }} onFound={(value) => { setJoinCode(value.trim()); setMessage('已读取同步码，点「连接并同步」继续。'); setScanOpen(false) }} />}
  </>
  const fine = syncState.phase === 'idle' || syncState.phase === 'syncing'
  return <>
    <Card>
      <Row badge={{ icon: 'sync', color: fine ? 'var(--i-green)' : 'var(--bad)' }} title={syncState.statusText} hint={[syncState.revision && `版本 #${syncState.revision}`, syncState.lastSyncedAt && `上次同步 ${formatSyncTime(syncState.lastSyncedAt)}`].filter(Boolean).join('，')}><Button kind="pri" disabled={busy || syncing} aria-busy={syncing} onClick={() => void syncNow()}>{syncing ? '同步中…' : '立即同步'}</Button></Row>
      {syncState.clockSkewWarning && <p className="msg" role="alert">{syncState.clockSkewWarning}</p>}
      {notes}
    </Card>
    <Card title="同步码">
      <Row wide title="在另一台设备填这串码" hint="丢了就解不开云端那份，记得抄下来"><Button onClick={() => setReveal((value) => !value)}>{reveal ? '隐藏' : '显示'}</Button><Button onClick={() => void copySyncCode()}>复制</Button><Button onClick={() => void toggleQr()}>{qrUrl ? '收起二维码' : '二维码'}</Button></Row>
      {reveal && syncState.syncCode && <p className="code">{syncState.syncCode}</p>}
      {qrUrl && <div className="qr"><img src={qrUrl} alt="云同步码二维码" width="220" height="220" /><span className="mu sm">在第二台设备选「另一台已经开了」，扫码或粘贴。</span></div>}
    </Card>
    <Card>
      <Row title="断开同步" hint="这台和云端的数据都保留"><Button disabled={busy || manualSync} onClick={() => void disconnect()}>断开</Button></Row>
      <Row title="删除云端账本" hint="云端的删掉并断开，这台的数据保留"><Button kind="danger" disabled={busy || manualSync} onClick={() => void deleteCloud()}>删除…</Button></Row>
    </Card>
  </>
}
