import { useEffect, useState } from 'react'
import { useApp } from '../../app-context'
import { Icon } from '../../components/icons'
import { Button, Card, FootBar, Pick, Row, submit } from '../../components/kit'
import { ConfirmDrawer, Drawer } from '../../components/ui'
import { invalidateLocalDrafts } from '../../components/useLocalDraft'
import { LedgerRuleError, snapshotEpoch, undoStack } from '../../db/repository'
import { lockChannel } from '../../domain/security/pinLock'
import { account as accountClient } from '../../domain/sync/account'
import { cloudSync } from '../../domain/sync/cloudSync'
import { getSyncApiKeysOption, setSyncApiKeysOption } from '../../domain/sync/settingsSync'
import { AutoBookkeeping } from '../../lib/autoBookkeepingNative'
import { dayLabel, toISO } from '../../lib/date'
import { triggerFeedback } from '../../lib/feedback'
import { AccountEntry, AccountSetup, ChoiceCard, CodeShare, exclusive, RecoveryStep, resetAccountFlow, useAccount, type AccountFlow } from './account-panel'
import { Camera, reason, saveZip } from './shared'

function formatSyncTime(timestamp: number): string {
  const date = new Date(timestamp)
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  const ss = String(date.getSeconds()).padStart(2, '0')
  return `${dayLabel(toISO(date))} ${hh}:${mm}:${ss}`
}

/** 设置 → 账号和同步。没连接、已同步没账号、已登录、需要选择，一次只显示一种。 */
export function SyncPanel() {
  const account = useAccount()
  const { syncState } = useApp()
  if (account.recovery) return <RecoveryStep flow={account} />
  if (account.choice) return <ChoiceCard flow={account} />
  if (!syncState.enabled || account.connecting) return <>
    <AccountEntry flow={account} />
    <CodeWay busy={Boolean(account.busy)} onStart={account.clear} />
    <p className="aside">没改过的演示内容不会上传，连上以后才从这台清掉。</p>
  </>
  return <Synced flow={account} />
}

/** 不用账号，直接拿同步码开启或接入。默认收着。 */
function CodeWay({ busy, onStart }: { busy: boolean; onStart: () => void }) {
  const { syncState, refresh, toast } = useApp()
  // 上次出过错的话摊开，不把原因藏起来
  const [open, setOpen] = useState(() => Boolean(syncState.error))
  const [tab, setTab] = useState<'new' | 'join'>('new')
  const [setupCode, setSetupCode] = useState('')
  const [joinCode, setJoinCode] = useState('')
  const [scanOpen, setScanOpen] = useState(false)
  const [message, setMessage] = useState('')
  const [submitting, setSubmitting] = useState<'' | 'new' | 'join'>('')
  const [resetting, setResetting] = useState(false)

  const enableNew = () => exclusive('code', async () => {
    setSubmitting('new')
    setMessage('')
    onStart()
    try {
      const next = await cloudSync.enableNew(setupCode)
      if (next.enabled) {
        setSetupCode('')
        await refresh()
        toast('云同步已开启，请妥善保存同步码')
      }
    } finally {
      setSubmitting('')
    }
  })

  const connectExisting = () => exclusive('code', async () => {
    setSubmitting('join')
    setMessage('')
    onStart()
    try {
      const next = await cloudSync.connectExisting(joinCode)
      if (next.enabled) {
        setJoinCode('')
        await refresh()
        toast('已接入云端账本并完成同步')
      }
    } finally {
      setSubmitting('')
    }
  })

  const resetCorrupt = async () => {
    setResetting(true)
    try {
      await cloudSync.resetCorruptConnection()
      resetAccountFlow()
      await refresh()
      toast('已重置本机异常同步配置，可重新登录')
    } finally {
      setResetting(false)
    }
  }

  const corruptStored = !syncState.enabled && syncState.phase === 'error' && !syncState.syncCode && Boolean(syncState.error)
  const notes = <>
    {syncState.error && <p className="msg bad" role="alert">{syncState.error}</p>}
    {corruptStored && <div className="do-row"><Button disabled={busy || resetting} onClick={() => void resetCorrupt()}>{resetting ? '重置中…' : '重置本机同步配置'}</Button></div>}
    {message && <p className="msg" role="status">{message}</p>}
  </>
  return <>
    <details className="codeway" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary><span>用同步码</span><Icon name="down" small /></summary>
      <Card><Pick name="sync-way" label="开启方式" value={tab} options={[['new', '这是第一台设备', '会生成一串同步码，记得抄下来。丢了就解不开云端那份，只能从还有数据的设备重新建立。'], ['join', '另一台已经开了', '把那边的同步码填进来。']]} onChange={(value) => { if (busy) return; setTab(value); setMessage('') }} /></Card>
      {tab === 'new' ? <Card>
        <form onSubmit={submit(enableNew)}>
          <Row wide title="开启口令" hint="防止别人占用你的额度" htmlFor="cloud-setup"><input id="cloud-setup" type="password" autoComplete="off" disabled={busy} placeholder="部署网站时设的口令" value={setupCode} onChange={(event) => setSetupCode(event.target.value)} /></Row>
          <div className="do-row"><Button kind="pri" type="submit" disabled={busy || !setupCode.trim()} aria-busy={submitting === 'new'}>{submitting === 'new' ? '开启中…' : '生成同步码并开启'}</Button></div>
          {notes}
        </form>
      </Card> : <Card>
        <form onSubmit={submit(connectExisting)}>
          <Row wide title="同步码" htmlFor="cloud-code-in"><input id="cloud-code-in" type="password" autoComplete="off" disabled={busy} placeholder="粘贴另一台的同步码" value={joinCode} onChange={(event) => setJoinCode(event.target.value)} /><Button disabled={busy} onClick={() => setScanOpen(true)}>相机扫码</Button></Row>
          <div className="do-row"><Button kind="pri" type="submit" disabled={busy || !joinCode.trim()} aria-busy={submitting === 'join'}>{submitting === 'join' ? '连接中…' : '连接并同步'}</Button></div>
          {notes}
        </form>
      </Card>}
    </details>
    {/* 放在折叠外面：折叠内容自带裁剪，弹层放里面会被关在框里 */}
    {scanOpen && <Camera onClose={() => setScanOpen(false)} onFail={(text) => { setMessage(text); setScanOpen(false) }} onFound={(value) => { setJoinCode(value.trim()); setMessage('已读取同步码，点「连接并同步」继续。'); setScanOpen(false) }} />}
  </>
}

/** 已经在同步：有账号、没账号、暂时查不到账号三种，同步操作都一样。 */
function Synced({ flow }: { flow: AccountFlow }) {
  const { snapshot, syncState, refresh, toast } = useApp()
  const [busy, setBusy] = useState(false)
  const [keyBusy, setKeyBusy] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [confirmDisableKeys, setConfirmDisableKeys] = useState(false)
  const [message, setMessage] = useState('')
  const [manualSync, setManualSync] = useState(false)
  const [syncNotice, setSyncNotice] = useState('')
  const syncing = manualSync || syncState.phase === 'syncing'
  const syncApiKeys = getSyncApiKeysOption(snapshot)
  const { username } = flow
  const none = username === null

  // 「离线/连不上」的提示只针对刚才那次点击，状态一变就收起
  useEffect(() => {
    if (syncState.phase !== 'offline') setSyncNotice('')
  }, [syncState.phase])

  const syncNow = async () => {
    setManualSync(true)
    setMessage('')
    setSyncNotice('')
    try {
      const next = await cloudSync.syncNow()
      await refresh()
      if (next.phase === 'idle') {
        const s = next.lastSyncSummary
        if (s?.cloudEmpty && !s.uploaded) {
          const tip = `已连上云端（版本 #${s.revision}），当前云端为 0 笔账目；若原设备刚记账或仅载入了未改动的演示数据，请先在原设备确认已联网同步`
          setSyncNotice(tip)
          toast(`已连上云端（版本 #${s.revision}），云端暂无账目`)
        } else if (s?.uploaded) {
          toast(`已同步并上传（版本 #${s.revision}）`)
        } else if (s && s.pulledCount > 0) {
          toast(`已同步，拉取 ${s.pulledCount} 条更新`)
        } else {
          toast('已同步')
        }
      } else if (next.phase === 'offline') setSyncNotice(navigator.onLine === false ? '当前离线，账已记在本机，联网后会自动同步。' : '连不上服务器，账已记在本机，请稍后再试。')
    } catch (error) {
      setMessage(reason(error, '同步失败，请稍后再试'))
    } finally {
      setManualSync(false)
    }
  }

  const toggleSyncApiKeys = async () => {
    if (locked || keyBusy) return
    if (syncApiKeys) {
      setConfirmDisableKeys(true)
      return
    }
    setKeyBusy(true)
    setMessage('')
    void triggerFeedback('tap')
    try {
      await setSyncApiKeysOption(true)
      await refresh()
      toast('已开启 API Key 独立加密同步')
    } catch (error) {
      setMessage(reason(error, '没能开启 API Key 加密同步'))
    } finally {
      setKeyBusy(false)
    }
  }

  const disableSyncApiKeys = async (clearRemote: boolean) => {
    if (locked || keyBusy) return
    setConfirmDisableKeys(false)
    setKeyBusy(true)
    setMessage('')
    try {
      await setSyncApiKeysOption(false, { clearRemote })
      if (clearRemote && syncState.enabled) {
        const synced = await cloudSync.syncNow()
        await refresh()
        if (synced.phase === 'idle' && !synced.pendingChanges && !synced.error) {
          toast('已关闭并清除云端 API Key 密文')
        } else {
          const tip = '已关闭并标记清除，但暂未连上云端，联网同步后将自动清除'
          setMessage(synced.error ? `${tip}（${synced.error}）` : tip)
          toast(tip)
        }
      } else {
        await refresh()
        toast(clearRemote ? '已关闭并标记清除，下次开启同步时生效' : '已关闭 API Key 加密同步，云端旧密文保留')
      }
    } catch (error) {
      setMessage(reason(error, '没能关闭 API Key 加密同步'))
    } finally {
      setKeyBusy(false)
    }
  }

  const disconnect = async (clearLocal: boolean) => {
    setConfirmLogout(false)
    setBusy(true)
    setMessage('')
    try {
      if (clearLocal) {
        await accountClient.logout({ clearLocal: true })
        resetAccountFlow()
        invalidateLocalDrafts()
        undoStack.clear()
        void AutoBookkeeping.drainPending().catch(() => {})
        lockChannel?.postMessage('wipe')
        window.dispatchEvent(new Event('rishi-local-wiped'))
        await refresh()
        toast(none ? '已断开并清除本机全部数据' : '已退出并清除本机全部数据')
      } else {
        await accountClient.logout()
        resetAccountFlow()
        flow.clear()
        await refresh()
        toast(none ? '已断开同步，本地和云端数据都保留' : '已退出，这台的账目保留')
      }
    } catch (error) {
      setMessage(reason(error, clearLocal ? '清除本机数据失败，请稍后再试' : '退出失败，请稍后再试'))
    } finally {
      setBusy(false)
    }
  }

  const what = none ? '云端加密账本' : username ? '云端加密账本和账号' : '云端加密账本（设过账号的话一起删）'
  const fine = syncState.phase === 'idle' || syncState.phase === 'syncing'
  const locked = busy || keyBusy || exporting || manualSync || Boolean(flow.busy)
  const exportZip = async () => {
    if (locked) return
    const expectedEpoch = confirmDelete ?? snapshotEpoch(snapshot)
    setExporting(true)
    try {
      const saved = await saveZip({ expectedEpoch })
      if (!saved) { setConfirmDelete(null); await refresh(); toast('账本已在别处更换，请刷新后重新操作'); return }
      await refresh()
      toast('ZIP 已导出，图片在里面')
    } catch (error) {
      if (error instanceof LedgerRuleError && error.code === 'stale_epoch') {
        setConfirmDelete(null)
        await refresh()
        toast('账本已在别处更换，请刷新后重新操作')
        return
      }
      toast(reason(error, 'ZIP 没有导出来'))
    } finally { setExporting(false) }
  }
  const deleteCloud = async () => {
    if (locked) return
    setConfirmDelete(null)
    setBusy(true)
    setMessage('')
    try {
      const next = await cloudSync.deleteCloudAndDisconnect()
      if (!next.enabled) { resetAccountFlow(); flow.clear(); toast(none ? '云端账本已删除，已断开同步' : '云端账本已删除，已退出') }
    } finally {
      setBusy(false)
    }
  }
  return <>
    {none && <AccountSetup flow={flow} />}
    <Card>
      {!none && <Row title="用户名" hint={username === undefined ? flow.lookupError || '正在查账号…' : undefined}>
        {username ? <b className="who">{username}</b> : flow.lookupError && <Button onClick={flow.lookUp}>重试</Button>}
      </Row>}
      <Row badge={{ icon: 'sync', color: fine ? 'var(--i-teal)' : 'var(--bad)' }} title={fine ? syncState.statusText : <span className="bad">{syncState.statusText}</span>} hint={[syncState.revision && `版本 #${syncState.revision}`, syncState.lastSyncSummary && `云端 ${syncState.lastSyncSummary.remoteTxCount} 笔账 · ${syncState.lastSyncSummary.remoteJournalCount} 条记事`, syncState.lastSyncedAt && `上次同步 ${formatSyncTime(syncState.lastSyncedAt)}`].filter(Boolean).join('，')}><Button kind={none ? undefined : 'pri'} disabled={busy || syncing} aria-busy={syncing} onClick={() => void syncNow()}>{syncing ? '同步中…' : '立即同步'}</Button></Row>
      {syncState.clockSkewWarning && <p className="msg bad" role="alert">{syncState.clockSkewWarning}</p>}
      {syncState.error && <p className="msg bad" role="alert">{syncState.error}</p>}
      {syncNotice && <p className="msg" role="status">{syncNotice}</p>}
      {message && <p className="msg" role="status">{message}</p>}
      {!none && flow.error && <p className="msg bad" role="alert">{flow.error}</p>}
    </Card>
    {syncState.syncCode && <Card title={username ? '恢复码' : '同步码'}>
      <CodeShare code={syncState.syncCode} noun={username ? '恢复码' : '同步码'}
        title={username ? '忘记密码时靠它重设' : '在另一台设备填这串码'}
        hint={username ? '密码和恢复码都丢了，云端那份就打不开' : username === undefined ? '丢了就解不开云端那份。设过账号的话，它也是恢复码' : '丢了就解不开云端那份，记得抄下来'} />
    </Card>}
    <Card title="账号级设置与 Key 同步">
      <Row title="已随云同步自动同步" hint="外观、声震、拾宝、API 配置元信息与自动记账偏好会自动加密同步到云端（不含照片与 API Key）。" />
      <Row
        title="单独加密同步 API Key"
        hint="默认关闭。开启后用独立 HKDF 派生 RSV1 加密同步，导出 ZIP、JSON 与二维码不含 Key。"
      >
        <button
          type="button"
          role="switch"
          aria-label="单独加密同步 API Key"
          aria-checked={syncApiKeys}
          className={`sw ${syncApiKeys ? 'on' : ''}`}
          disabled={locked}
          onClick={() => void toggleSyncApiKeys()}
        >
          <i aria-hidden="true" />
        </button>
      </Row>
    </Card>
    <Card>
      <Row title={none ? '断开同步' : '退出'} hint={none ? '可选仅断开或同时清除本机全部数据' : '可选仅退出或同时清除本机全部数据'}><Button disabled={locked} onClick={() => setConfirmLogout(true)}>{none ? '断开' : '退出'}</Button></Row>
      <Row title="删除云端账本" hint={none ? '云端的删掉并断开，这台的数据保留' : username ? '账号会一起删掉，这台的数据保留' : '设过账号的话会一起删掉，这台的数据保留'}><Button kind="danger" disabled={locked} onClick={() => setConfirmDelete(snapshotEpoch(snapshot))}>删除…</Button></Row>
    </Card>
    {confirmDisableKeys && <Drawer title="关闭 API Key 加密同步？" inlineFeedback={false} onClose={() => { if (!locked) setConfirmDisableKeys(false) }}>
      <div className="confirm-body">
        <p className="mu">关闭后不再随云上传 API Key。你也可以同时清除云端已保存的 API Key 密文，本机已填的 Key 会保留。</p>
      </div>
      <FootBar>
        <Button disabled={locked} onClick={() => setConfirmDisableKeys(false)}>取消</Button>
        <Button disabled={locked} onClick={() => void disableSyncApiKeys(false)}>仅关闭</Button>
        <Button kind="danger" disabled={locked} onClick={() => void disableSyncApiKeys(true)}>关闭并清除云端密文</Button>
      </FootBar>
    </Drawer>}
    {confirmLogout && <Drawer title={none ? '断开同步？' : '退出账号？'} inlineFeedback={false} onClose={() => { if (!locked) setConfirmLogout(false) }}>
      <div className="confirm-body">
        <p className="mu">云端账本会保留。请选择如何处理这台设备上的本机数据：</p>
        <p className="mu sm">「清除本机全部数据」会删掉这台的账本、草稿、API Key、PIN 与偏好设置。</p>
      </div>
      <FootBar>
        <Button disabled={locked} onClick={() => setConfirmLogout(false)}>取消</Button>
        <Button disabled={locked} onClick={() => void disconnect(false)}>{none ? '仅断开（保留本机）' : '仅退出（保留本机）'}</Button>
        <Button kind="danger" disabled={locked} onClick={() => void disconnect(true)}>{none ? '断开并清除本机全部数据' : '退出并清除本机全部数据'}</Button>
      </FootBar>
    </Drawer>}
    {confirmDelete && <ConfirmDrawer title={`删除${what}？`} body={<p className="mu">会删除{what}并断开这台设备的同步。这台设备上的账目和照片会保留，以后想再同步需要重新开启。</p>} confirmLabel="确认删除" busy={locked} onExport={() => void exportZip()} onConfirm={() => void deleteCloud()} onClose={() => { if (!locked) setConfirmDelete(null) }} />}
  </>
}
