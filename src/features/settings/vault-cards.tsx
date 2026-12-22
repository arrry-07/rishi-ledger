import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useApp } from '../../app-context'
import { useSaveLock } from '../../components/useLocalDraft'
import { Drawer, Seg } from '../../components/ui'
import { repository } from '../../db/repository'
import { parseAlipayCsv } from '../../domain/csv/alipayParser'
import { deduplicateTransactions, type ImportedTransaction } from '../../domain/csv/deduplicator'
import { parseWechatCsv } from '../../domain/csv/wechatParser'
import { DEEPSEEK_EFFORTS, EMPTY_CONFIG, localPoint, MAGPIE, modeOf, OFFLINE, OFFLINE_EFFORTS, testAIConnection, ZHIPU, zhipuPoint, type AIConfig, type Endpoint, type LocalPreset, type ParseMode } from '../../domain/nlp/aiAdapter'
import { hashPin } from '../../domain/security/pinLock'
import { cloudSync } from '../../domain/sync/cloudSync'
import { bindDirectoryAndSync, supportsDirectorySync } from '../../domain/sync/fileSystemSync'
import { startQrCamera } from '../../domain/sync/qrCamera'
import { decodeQrChunksWithPassword, encodeQrChunksWithPassword, parseQrPayloads, qrDataUrl, type QrChunk } from '../../domain/sync/qrTransfer'
import type { LedgerSnapshot, Transaction } from '../../domain/types'
import { dayLabel, todayISO, toISO } from '../../lib/date'
import { downloadBlob, uid, yuan } from '../../lib/format'
import { accountFor, categoryFor } from '../../lib/ledger'

const reason = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback

function FileButton({ accept, onFile, children }: { accept: string; onFile: (file: File) => void; children: ReactNode }) {
  const ref = useRef<HTMLInputElement>(null)
  return <><button type="button" className="btn" onClick={() => ref.current?.click()}>{children}</button><input ref={ref} type="file" accept={accept} hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) onFile(file) }} /></>
}

type Platform = 'wechat' | 'alipay'
interface Preview { platform: Platform; encoding: string; added: ImportedTransaction[]; duplicates: ImportedTransaction[] }
interface Batch { createdAt?: number; transactionIds?: string[]; journalIds?: string[] }

export function ImportCard() {
  const { snapshot, ix, refresh, toast } = useApp()
  const [platform, setPlatform] = useState<Platform>('wechat')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [problem, setProblem] = useState('')
  const request = useRef(0)
  const { saving, run } = useSaveLock()
  const category = (item: ImportedTransaction) => categoryFor(snapshot.categories, item.category, item.type === 'income' ? 'income' : 'expense')
  const read = async (file: File) => {
    const id = ++request.current
    setProblem('')
    setPreview(null)
    try {
      if (!/\.csv$/i.test(file.name)) throw new Error('请选择 CSV 文件，压缩包需要先解压。')
      const buffer = await file.arrayBuffer()
      const parsed = platform === 'wechat' ? await parseWechatCsv(buffer) : await parseAlipayCsv(buffer)
      const { added, duplicates } = deduplicateTransactions(parsed.rows, snapshot.transactions.map((item) => item.fingerprint).filter((item): item is string => Boolean(item)))
      if (request.current === id) setPreview({ platform, encoding: parsed.encoding, added, duplicates })
    } catch (error) { if (request.current === id) setProblem(reason(error, '这个文件读不出账单')) }
  }
  const confirm = async () => {
    if (!preview) return
    const importBatchId = uid('import')
    const rows = preview.added.map((item, index): Transaction => ({
      id: item.id, date: item.date, time: item.time, type: item.type, amountCents: item.amountCents, categoryId: category(item).id, accountId: accountFor(snapshot.accounts, item.account).id,
      targetAccountId: item.targetAccount ? accountFor(snapshot.accounts, item.targetAccount).id : undefined, note: item.note, tags: ['账单导入'], worthy: false, source: item.source, fingerprint: item.fingerprint, importBatchId, updatedAt: Date.now() + index, deletedAt: null
    }))
    await repository.putBatch(rows, [], importBatchId)
    await refresh(); setPreview(null); toast(`导入了 ${rows.length} 笔，重复的已跳过`, true)
  }
  const liveIds = new Set([...ix.tx, ...ix.journals].map((item) => item.id))
  const batches = snapshot.meta.filter((item) => item.key.startsWith('batch:')).map((item) => ({ key: item.key, value: item.value as Batch }))
    .filter(({ value }) => [...value.transactionIds ?? [], ...value.journalIds ?? []].some((id) => liveIds.has(id))).sort((a, b) => (b.value.createdAt ?? 0) - (a.value.createdAt ?? 0)).slice(0, 5)
  const revert = async (key: string) => { await repository.revertImportBatch(key.slice('batch:'.length)); await refresh(); toast('这一批已撤销', true) }
  return <div className="card" id="set-import"><h2>账单导入</h2><p className="mu">支持微信和支付宝导出的 CSV，编码自动识别。先看预览，确认后才写入。</p>
    <div className="row"><span className="lb2">账单来源</span><Seg label="账单来源" value={platform} options={[['wechat', '微信'], ['alipay', '支付宝']]} onChange={(value) => { request.current++; setPlatform(value); setPreview(null); setProblem('') }} /><FileButton accept=".csv,text/csv" onFile={(file) => void read(file)}>选择 CSV 文件</FileButton></div>
    {problem && <p className="msg" role="alert">{problem}</p>}
    {preview?.added.slice(0, 5).map((item) => <div className="li" key={item.id}>
      <div>{item.note}<small>{item.date} {item.time} · {category(item).name}</small></div>
      <span className="num">{{ expense: '支出', income: '收入', transfer: '转账' }[item.type]} {yuan(item.amountCents)}</span>
    </div>)}
    {preview && <div className="row"><span style={{ flex: '1 1 240px' }}>{preview.platform === 'wechat' ? '微信' : '支付宝'}账单（{preview.encoding}）：新增 {preview.added.length} 笔，其中内部转账 {preview.added.filter((item) => item.type === 'transfer').length} 笔；重复 {preview.duplicates.length} 笔会跳过。</span><button type="button" className="btn" onClick={() => setPreview(null)}>取消</button><button type="button" className="btn pri" disabled={saving || !preview.added.length} onClick={() => void run(confirm)}>确认导入</button></div>}
    {batches.map(({ key, value }) => <div className="li" key={key}><div>{key.startsWith('batch:import-') ? '账单导入' : '记账'}<small>{dayLabel(toISO(new Date(value.createdAt ?? 0)))}写入，{value.transactionIds?.length ?? 0} 笔账，{value.journalIds?.length ?? 0} 条记事</small></div><button type="button" className="btn small ghost" onClick={() => void revert(key)}>撤销这一批</button></div>)}
  </div>
}

function Camera({ onFound, onClose, onFail }: { onFound: (value: string) => void; onClose: () => void; onFail: (message: string) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const handlers = useRef({ onFound, onFail })
  handlers.current = { onFound, onFail }
  useEffect(() => video.current ? startQrCamera(video.current, (value) => handlers.current.onFound(value), (message) => handlers.current.onFail(message)) : undefined, [])
  return <Drawer title="扫描二维码" onClose={onClose}><div className="cam"><video ref={video} muted playsInline /><p className="mu" style={{ margin: '12px 0' }}>把二维码放进画面，认出后会自动填进口令框。一片一片地扫。</p><button type="button" className="btn" onClick={onClose}>结束扫描</button></div></Drawer>
}

function formatSyncTime(timestamp: number): string {
  const date = new Date(timestamp)
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  const ss = String(date.getSeconds()).padStart(2, '0')
  return `${dayLabel(toISO(date))} ${hh}:${mm}:${ss}`
}

export function CloudSyncCard() {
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

  return <div className="card" id="set-cloud"><h2>云同步</h2><p className="mu">账目在浏览器里加密后再传到云端，服务器看不到内容，不同步照片。同步码丢了云端那份就解不开，只能从还有数据的设备重新建立。</p>
    {!syncState.enabled ? <>
      <div className="row"><span className="lb2">开启方式</span><Seg label="开启方式" value={tab} options={[['new', '首次开启'], ['join', '接入已有同步码']]} onChange={(value) => { setTab(value); setMessage('') }} /></div>
      {tab === 'new' ? <>
        <div className="row"><label className="lb2" htmlFor="cloud-setup">初始化口令</label><input id="cloud-setup" type="password" autoComplete="off" placeholder="部署时填写的 SETUP_CODE" value={setupCode} onChange={(event) => setSetupCode(event.target.value)} /></div>
        <div className="row"><span className="lb2" /><button type="button" className="btn pri" disabled={busy || !setupCode.trim()} onClick={() => void enableNew()}>生成同步码并开启</button><span className="mu sm">若当前是演示账本，开启前会自动清掉演示数据，不会上传。</span></div>
      </> : <>
        <div className="row"><label className="lb2" htmlFor="cloud-code-in">同步码</label><input id="cloud-code-in" type="password" autoComplete="off" placeholder="粘贴另一台设备的同步码" value={joinCode} onChange={(event) => setJoinCode(event.target.value)} /></div>
        <div className="row"><span className="lb2" /><button type="button" className="btn pri" disabled={busy || !joinCode.trim()} onClick={() => void connectExisting()}>连接并同步</button><button type="button" className="btn" onClick={() => setScanOpen(true)}>相机扫码</button></div>
      </>}
    </> : <>
      <div className="row"><span className="lb2">同步状态</span><span style={{ flex: '1 1 180px' }}>{syncState.statusText}{syncState.revision ? `（版本 #${syncState.revision}）` : ''}{syncState.lastSyncedAt ? ` · 上次同步 ${formatSyncTime(syncState.lastSyncedAt)}` : ''}</span></div>
      <div className="row"><span className="lb2">同步码</span><button type="button" className="btn small" onClick={() => setReveal((value) => !value)}>{reveal ? '隐藏同步码' : '显示同步码'}</button><button type="button" className="btn small" onClick={() => void copySyncCode()}>复制同步码</button><button type="button" className="btn small" onClick={() => void toggleQr()}>{qrUrl ? '收起二维码' : '显示二维码'}</button></div>
      {reveal && syncState.syncCode && <p className="msg" style={{ fontFamily: 'monospace', overflowWrap: 'anywhere' }}>{syncState.syncCode}</p>}
      {qrUrl && <div className="qr"><img src={qrUrl} alt="云同步码二维码" width="220" height="220" /><span className="mu sm">在第二台设备点「接入已有同步码」扫码或粘贴。</span></div>}
      <div className="row"><span className="lb2">操作</span><button type="button" className="btn pri" disabled={busy || syncing} aria-busy={syncing} onClick={() => void syncNow()}>{syncing ? '同步中…' : '立即同步'}</button><button type="button" className="btn" disabled={busy || manualSync} onClick={() => void disconnect()}>断开同步</button><button type="button" className="btn ghost" disabled={busy || manualSync} onClick={() => void deleteCloud()}>删除云端数据</button></div>
      {syncState.clockSkewWarning && <p className="msg" role="alert">{syncState.clockSkewWarning}</p>}
    </>}
    {syncState.error && <p className="msg" role="alert">{syncState.error}</p>}
    {syncNotice && <p className="msg" role="status">{syncNotice}</p>}
    {message && <p className="msg" role="status">{message}</p>}
    {scanOpen && <Camera onClose={() => setScanOpen(false)} onFail={(text) => { setMessage(text); setScanOpen(false) }} onFound={(value) => { setJoinCode(value.trim()); setMessage('已读取同步码，点「连接并同步」继续。'); setScanOpen(false) }} />}
  </div>
}

export function BackupCard() {
  const { snapshot, refresh, toast } = useApp()
  const [message, setMessage] = useState('')
  const [password, setPassword] = useState('')
  const [chunks, setChunks] = useState<QrChunk[]>([])
  const [shown, setShown] = useState<{ chunk: QrChunk; url: string } | null>(null)
  const [paste, setPaste] = useState('')
  const [openPassword, setOpenPassword] = useState('')
  const [camera, setCamera] = useState(false)
  const last = snapshot.meta.find((item) => item.key === 'lastBackupAt')?.value
  const archive = () => import('../../domain/sync/archiveZip')
  const backedUp = async () => { await repository.setMeta('lastBackupAt', Date.now()); await refresh() }
  const exportJson = async () => { downloadBlob((await archive()).exportLedgerJson(snapshot), `日拾备份-${todayISO()}.json`); await backedUp(); toast('JSON 已导出，不含图片') }
  const exportZip = async () => { try { downloadBlob(await (await archive()).exportLedgerZip(snapshot), `日拾备份-${todayISO()}.zip`); await backedUp(); toast('ZIP 已导出，图片在里面') } catch (error) { toast(reason(error, 'ZIP 没有导出来')) } }
  const restore = async (file: File) => {
    try {
      const data = file.name.toLowerCase().endsWith('.zip') ? await (await archive()).importLedgerZip(await file.arrayBuffer()) : JSON.parse(await file.text()) as Partial<LedgerSnapshot>
      if (!Array.isArray(data.transactions)) throw new Error('这不是日拾导出的备份，没有恢复')
      await repository.mergeSnapshot(data); await refresh(); toast('备份已合并进来', true)
    } catch (error) { toast(error instanceof SyntaxError ? '这不是日拾导出的备份，没有恢复' : reason(error, '备份文件读不出来')) }
  }
  // 同步文件和二维码都不带图片内容、API Key 和 PIN
  const light = async () => ({ ...(await archive()).withoutSecrets(snapshot), assets: [] })
  const sync = async () => { try { const result = await bindDirectoryAndSync(await light()); await repository.mergeSnapshot(result.snapshot); setMessage(`${result.message}。图片请用 ZIP 搬。`); await backedUp() } catch (error) { if (!(error instanceof DOMException && error.name === 'AbortError')) setMessage(reason(error, '目录同步没有完成')) } }
  const show = async (list: QrChunk[], index: number) => { const chunk = list[index]; if (chunk) setShown({ chunk, url: await qrDataUrl(chunk) }) }
  const makeQr = async () => { try { const list = await encodeQrChunksWithPassword(await light(), password); setChunks(list); await show(list, 0); setMessage(password ? '已加密，另一台设备要输入同一个口令。' : '没有加密，建议先设一个口令。') } catch (error) { setMessage(reason(error, '二维码没有生成')) } }
  const merge = async () => { try { await repository.mergeSnapshot(await decodeQrChunksWithPassword(parseQrPayloads(paste), openPassword)); await refresh(); setPaste(''); setMessage(''); toast('另一台设备的账本已合并', true) } catch (error) { setMessage(reason(error, '口令没有读出来')) } }
  return <div className="card" id="set-backup"><h2>备份与同步</h2><p className="mu">数据只在这个浏览器里。{typeof last === 'number' ? `上次备份：${dayLabel(toISO(new Date(last)))}。` : '还没有备份过。'}恢复时按更新时间合并，不会让删掉的记录复活。</p>
    <div className="row"><span className="lb2">备份到文件</span><button type="button" className="btn pri" onClick={() => void exportZip()}>导出 ZIP（含图片）</button><button type="button" className="btn" onClick={() => void exportJson()}>导出 JSON</button></div>
    <div className="row"><span className="lb2">恢复</span><FileButton accept=".json,.zip,application/json,application/zip" onFile={(file) => void restore(file)}>选择 JSON 或 ZIP</FileButton></div>
    <div className="row"><span className="lb2">同步文件夹</span><button type="button" className="btn" disabled={!supportsDirectorySync()} onClick={() => void sync()}>{supportsDirectorySync() ? '选择文件夹并合并' : '这个浏览器不支持'}</button><span className="mu sm">选一个网盘文件夹，两台电脑都指向它。</span></div>
    <div className="row"><label className="lb2" htmlFor="qr-pass">发给另一台</label><input id="qr-pass" type="password" autoComplete="new-password" placeholder="口令（建议设置）" value={password} onChange={(event) => setPassword(event.target.value)} /><button type="button" className="btn" onClick={() => void makeQr()}>生成二维码</button></div>
    {shown && <div className="qr"><img src={shown.url} alt="日拾同步二维码" width="220" height="220" /><span className="mu sm">第 {shown.chunk.index + 1} / {shown.chunk.total} 片</span><div className="acts"><button type="button" className="btn small" disabled={shown.chunk.index === 0} onClick={() => void show(chunks, shown.chunk.index - 1)}>上一片</button><button type="button" className="btn small" disabled={shown.chunk.index >= shown.chunk.total - 1} onClick={() => void show(chunks, shown.chunk.index + 1)}>下一片</button><button type="button" className="btn small" onClick={() => void navigator.clipboard.writeText(chunks.map((item) => item.payload).join('\n')).then(() => toast('全部口令已复制'), () => toast('浏览器不让复制'))}>复制全部口令</button></div></div>}
    <div className="row"><label className="lb2" htmlFor="qr-paste">从另一台接收</label><textarea id="qr-paste" className="box" rows={3} style={{ flex: '1 1 260px' }} placeholder="粘贴口令，多片用换行分开" value={paste} onChange={(event) => setPaste(event.target.value)} /></div>
    <div className="row" style={{ borderTop: 0, paddingTop: 0 }}><span className="lb2" /><input type="password" autoComplete="off" aria-label="接收口令" placeholder="对方设的口令" value={openPassword} onChange={(event) => setOpenPassword(event.target.value)} /><button type="button" className="btn" onClick={() => setCamera(true)}>相机扫码</button><button type="button" className="btn" disabled={!paste.trim()} onClick={() => void merge()}>合并</button></div>
    {message && <p className="msg" role="status">{message}</p>}
    {camera && <Camera onClose={() => setCamera(false)} onFail={(text) => { setMessage(text); setCamera(false) }} onFound={(value) => { setPaste((current) => current ? `${current}\n${value}` : value); setMessage('读到一片，可以继续扫下一片。'); setCamera(false) }} />}
  </div>
}

const ZHIPU_KEYS_URL = 'https://bigmodel.cn/usercenter/proj-mgmt/apikeys'
const MODE_NOTE: Record<Exclude<ParseMode, 'local'> | LocalPreset, string> = {
  zhipu: '用智谱的免费模型。点「识别」时那段话、点「读取图片」时图片和文字会发给智谱，由本站转发，不保存。没填 Key 就一直用本地规则。Key 存在这台设备的浏览器里，其他设备要各填一次。',
  rules: '不联网，写完立刻出结果。绕一点的说法（AA 了 120 我出一半）会请你核对。',
  magpie: '用这台电脑上 Magpie 里的 DeepSeek，不用填 Key。DeepSeek 在云端运行，识别时那段话会由 Magpie 发出去。',
  model: '用在这台电脑上运行的模型，装好 Ollama、LM Studio 这类工具后填地址和模型名，那段话不出这台电脑。应用不会替你安装或下载模型。',
  custom: '填任意兼容 OpenAI 格式、允许浏览器直连的接口。识别时那段话会发给你填的接口。'
}
const PRESETS = [['magpie', 'Magpie DeepSeek'], ['model', '本地模型']] as const

export function AiCard() {
  const [config, setConfig] = useState<AIConfig>(EMPTY_CONFIG)
  const [message, setMessage] = useState('')
  useEffect(() => { void repository.getMeta<AIConfig>('aiConfig').then((value) => { if (value) setConfig({ ...EMPTY_CONFIG, ...value, mode: modeOf(value), zhipu: zhipuPoint(value) }) }) }, [])
  const mode = modeOf(config)
  const preset = config.preset ?? 'magpie'
  const offline = mode === 'local' && preset === 'model'
  const point = mode === 'local' ? localPoint(config) : config
  const zhipu = { ...ZHIPU, ...config.zhipu }
  const put = (patch: Partial<AIConfig>) => { setConfig((current) => ({ ...current, ...patch })); setMessage('') }
  const set = (patch: Partial<Endpoint>) => put(mode !== 'local' ? patch : { [offline ? 'offline' : 'local']: { ...point, ...patch } })
  const setZhipu = (patch: Partial<typeof ZHIPU>) => put({ zhipu: { ...zhipu, ...patch } })
  const save = async () => {
    if (mode !== 'rules' && mode !== 'zhipu' && (!point.baseUrl.trim() || !point.model.trim())) { setMessage('请先填写接口地址和模型名'); return }
    await repository.setMeta('aiConfig', { ...config, mode, enabled: mode !== 'rules', zhipu: { ...zhipu, apiKey: zhipu.apiKey.trim() } })
    setMessage({ zhipu: zhipu.apiKey.trim() ? '已保存。之后先问智谱，没回应就用本地规则。' : '已保存。还没填智谱 API Key，先用本地规则。', rules: '已保存，只用本地规则。', local: '已保存。之后先问本机接口，没回应就用本地规则。', custom: '已保存。之后先问你填的接口，没回应就用本地规则。' }[mode])
  }
  const test = async () => { setMessage(offline ? '正在测试，第一次要等模型载入' : '正在测试'); setMessage((await testAIConnection(config, mode)).message) }
  return <div className="card" id="set-ai"><h2>解析方式</h2><p className="mu">一段话怎么变成账目。不管选哪种，接口出问题都会自动退回本地规则；结果都要你确认才入账。Key 只存在这个浏览器里，不进备份和同步。</p>
    <div className="row"><span className="lb2">用什么识别</span><Seg label="解析方式" value={mode} options={[['zhipu', '智谱'], ['rules', '本地规则'], ['local', '本机 API'], ['custom', '自带 Key']]} onChange={(value) => put({ mode: value })} /></div>
    {mode === 'local' && <div className="row"><span className="lb2">预设</span><Seg label="本机 API 预设" value={preset} options={PRESETS} onChange={(value) => put({ preset: value })} /></div>}
    <p className="mu sm" style={{ paddingBottom: 12 }}>{MODE_NOTE[mode === 'local' ? preset : mode]}{mode === 'local' && '要用 npm run dev 或 npm run preview 打开页面才能转发。'}</p>
    {mode === 'zhipu' && <>
      <div className="row"><label className="lb2" htmlFor="ai-zhipu-key">API Key</label><input id="ai-zhipu-key" type="password" autoComplete="off" placeholder="粘贴智谱的 API Key" value={zhipu.apiKey} onChange={(event) => setZhipu({ apiKey: event.target.value })} /><a className="mu sm" href={ZHIPU_KEYS_URL} target="_blank" rel="noreferrer">去智谱申请 Key</a></div>
      <div className="row"><label className="lb2" htmlFor="ai-zhipu-model">文字模型</label><input id="ai-zhipu-model" type="text" placeholder={ZHIPU.model} value={zhipu.model} onChange={(event) => setZhipu({ model: event.target.value })} /></div>
      <div className="row"><label className="lb2" htmlFor="ai-zhipu-image">图片模型</label><input id="ai-zhipu-image" type="text" placeholder={ZHIPU.imageModel} value={zhipu.imageModel} onChange={(event) => setZhipu({ imageModel: event.target.value })} /></div>
    </>}
    {mode !== 'rules' && mode !== 'zhipu' && <>
      <div className="row"><label className="lb2" htmlFor="ai-url">接口地址</label><input id="ai-url" type="url" placeholder={offline ? 'http://127.0.0.1:11434/v1' : mode === 'local' ? MAGPIE.baseUrl : 'https://api.example.com'} value={point.baseUrl} onChange={(event) => set({ baseUrl: event.target.value })} /></div>
      <div className="row"><label className="lb2" htmlFor="ai-model">模型</label><input id="ai-model" type="text" placeholder={offline ? '工具里显示的模型名' : mode === 'local' ? MAGPIE.model : '模型名称'} value={point.model} onChange={(event) => set({ model: event.target.value })} /></div>
      <div className="row"><label className="lb2" htmlFor="ai-key">API Key</label><input id="ai-key" type="password" autoComplete="off" placeholder={mode === 'local' ? '可以不填' : ''} value={point.apiKey} onChange={(event) => set({ apiKey: event.target.value })} /></div>
      {mode === 'local' && <div className="row"><span className="lb2">思考强度</span><Seg label="思考强度" value={point.effort ?? ''} options={offline ? OFFLINE_EFFORTS : DEEPSEEK_EFFORTS} onChange={(effort) => set({ effort })} /><span className="mu sm">{offline ? '模型不支持就选「不指定」。' : '越高越慢，默认「中」。'}</span></div>}
    </>}
    <div className="row"><span className="lb2" /><button type="button" className="btn pri" onClick={() => void save()}>保存</button>{mode !== 'rules' && <button type="button" className="btn" onClick={() => void test()}>测试连接</button>}{mode === 'zhipu' && <button type="button" className="btn ghost" onClick={() => setZhipu({ model: ZHIPU.model, imageModel: ZHIPU.imageModel })}>恢复默认模型</button>}{mode === 'local' && <button type="button" className="btn ghost" onClick={() => put(offline ? { offline: OFFLINE } : { local: MAGPIE })}>{offline ? '清空' : '恢复默认'}</button>}</div>
    {message && <p className="msg" role="status">{message}</p>}
  </div>
}

export function PinCard() {
  const { refresh, toast, lock, hasPin } = useApp()
  const [pin, setPin] = useState('')
  const [again, setAgain] = useState('')
  const save = async () => {
    if (!/^\d{4,6}$/.test(pin) || pin !== again) { toast('PIN 要是两次一致的 4 到 6 位数字'); return }
    await repository.setMeta('pinAuth', await hashPin(pin)); await refresh(); setPin(''); setAgain(''); toast('隐私锁已设好，离开页面会自动锁上')
  }
  return <form className="card" id="set-pin" onSubmit={(event) => { event.preventDefault(); void save() }}><h2>隐私锁</h2><p className="mu">离开或重新打开页面时要输入 PIN。PIN 只存加盐哈希，忘了没法找回。</p>
    <div className="row"><label className="lb2" htmlFor="pin">{hasPin ? '换一个 PIN' : '设置 PIN'}</label><input id="pin" type="password" autoComplete="new-password" inputMode="numeric" maxLength={6} placeholder="4 到 6 位数字" value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, ''))} /><input type="password" autoComplete="new-password" aria-label="再输一次 PIN" inputMode="numeric" maxLength={6} placeholder="再输一次" value={again} onChange={(event) => setAgain(event.target.value.replace(/\D/g, ''))} /></div>
    <div className="row"><span className="lb2" /><button type="submit" className="btn pri">保存 PIN</button><button type="button" className="btn" disabled={!hasPin} onClick={lock}>立即上锁</button></div>
  </form>
}

export function DataCard() {
  const { ix, refresh, toast, syncState } = useApp()
  const [clearOpen, setClearOpen] = useState(false)
  const [clearing, setClearing] = useState(false)
  const demo = async () => {
    const prompt = syncState.enabled
      ? '载入演示账本会先断开云同步并替换本机记录，不会影响云端数据，继续吗？'
      : '载入演示账本会替换这个浏览器里的全部记录，继续吗？'
    if (!window.confirm(prompt)) return
    if (syncState.enabled) await cloudSync.disconnect()
    const before = await repository.snapshot()
    await repository.clearLedger(); await repository.seedDemo(true); await repository.ensureBasics()
    repository.rememberUndo('演示账本已载入', before)
    await refresh(); toast('演示账本已载入', true)
  }
  const clear = async () => {
    if (syncState.enabled) { setClearOpen(true); return }
    if (!window.confirm('会清空这个浏览器里的全部记录和图片，继续吗？')) return
    await repository.clearLedger(); await refresh(); toast('已经清空', true)
  }
  const clearLocalOnly = async () => {
    setClearing(true)
    try {
      await cloudSync.clearLocalAndDisconnect()
      await refresh()
      setClearOpen(false)
      toast('已清空这台设备并断开同步', true)
    } finally {
      setClearing(false)
    }
  }
  const clearBoth = async () => {
    setClearing(true)
    try {
      const next = await cloudSync.clearLocalAndCloud()
      await refresh()
      setClearOpen(false)
      toast(next.phase === 'idle' ? '本地和云端都已清空' : '本地已清空，联网后会自动同步到云端', true)
    } finally {
      setClearing(false)
    }
  }
  return <div className="card" id="set-data"><h2>数据</h2><p className="mu">现在有 {ix.tx.length} 笔账、{ix.journals.length} 条记事、{ix.assets.length} 张图片。</p>
    <div className="row"><button type="button" className="btn" onClick={() => void demo()}>载入 30 天演示账本</button><button type="button" className="btn ghost" onClick={() => void clear()}>清空全部</button></div>
    {clearOpen && <Drawer title="清空全部数据" sub="当前已开启云同步，请选择清空方式" onClose={() => setClearOpen(false)}>
      <div className="li"><div>只清这台并断开同步<small>只清空这个浏览器里的记录并断开同步，云端和其他设备的数据不受影响。</small></div><button type="button" className="btn" disabled={clearing} onClick={() => void clearLocalOnly()}>只清这台并断开同步</button></div>
      <div className="li"><div>本地和云端一起清空<small>清空本机并同步清空云端，其他设备同步后也会一起清空，旧数据不会复活。</small></div><button type="button" className="btn pri" disabled={clearing} onClick={() => void clearBoth()}>本地和云端一起清空</button></div>
      <div className="rva"><span className="sp" /><button type="button" className="btn ghost" disabled={clearing} onClick={() => setClearOpen(false)}>取消</button></div>
    </Drawer>}
  </div>
}
