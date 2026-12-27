import { useRef, useState } from 'react'
import { useApp } from '../../app-context'
import { Button, Card, Grow, Row, Rows } from '../../components/kit'
import { PhotoStrip } from '../../components/photos'
import { Select } from '../../components/Select'
import { useSaveLock } from '../../components/useLocalDraft'
import { Seg, ConfirmDrawer } from '../../components/ui'
import { LedgerRuleError, recentlyDeleted, repository, snapshotEpoch, snapshotSyncCode } from '../../db/repository'
import { parseAlipayCsv } from '../../domain/csv/alipayParser'
import { deduplicateTransactions, type ImportedTransaction } from '../../domain/csv/deduplicator'
import { decodeLedgerFile, parseCsvRows } from '../../domain/csv/encoding'
import { detectStandardBillPlatform } from '../../domain/csv/sharedParser'
import { parseWechatCsv } from '../../domain/csv/wechatParser'
import { exportTransactionsCsv } from '../../domain/export/csvExporter'
import { cloudSync } from '../../domain/sync/cloudSync'
import { bindDirectoryAndSync, supportsDirectorySync } from '../../domain/sync/fileSystemSync'
import { decodeQrChunksWithPassword, encodeQrChunksWithPassword, parseQrPayloads, qrDataUrl, type QrChunk } from '../../domain/sync/qrTransfer'
import type { LedgerSnapshot, Transaction } from '../../domain/types'
import { checkBackupSize } from '../../lib/backup'
import { dayLabel, todayISO, toISO } from '../../lib/date'
import { downloadBlob, listAmount, qty, uid, yuan } from '../../lib/format'
import { accountFor, categoryFor, pickable } from '../../lib/ledger'
import { isNativeAndroid } from '../../lib/nativeAndroid'
import { Camera, FileButton, reason, saveZip } from './shared'

const archive = () => import('../../domain/sync/archiveZip')
/** 同步文件和二维码都不带图片内容、API Key 和 PIN。 */
const light = async (snapshot: LedgerSnapshot) => ({ ...(await archive()).withoutSecrets(snapshot), assets: [] })

export function BackupPanel() {
  const { snapshot, refresh, toast } = useApp()
  const [message, setMessage] = useState('')
  const last = snapshot.meta.find((item) => item.key === 'lastBackupAt')?.value
  const backedUp = async (expectedEpoch: string): Promise<boolean> => {
    const saved = await repository.setMeta('lastBackupAt', Date.now(), { expectedEpoch, recordUndo: false })
    if (saved) await refresh()
    return saved
  }
  const exportJson = async () => {
    const expectedEpoch = snapshotEpoch(snapshot)
    const fresh = await repository.snapshot()
    if (snapshotEpoch(fresh) !== expectedEpoch) {
      await refresh()
      toast('账本已在别处更换，请刷新后重新导出')
      return
    }
    try {
      await downloadBlob((await archive()).exportLedgerJson(fresh), `日拾备份-${todayISO()}.json`)
    } catch (error) {
      toast(reason(error, 'JSON 没有导出来'))
      return
    }
    if (!await backedUp(expectedEpoch)) {
      await refresh()
      toast('账本已在别处更换，请刷新后重新导出')
      return
    }
    toast('JSON 已导出，不含图片')
  }
  const exportCsv = async () => {
    try {
      const expectedEpoch = snapshotEpoch(snapshot)
      const fresh = await repository.snapshot()
      if (snapshotEpoch(fresh) !== expectedEpoch) {
        await refresh()
        toast('账本已在别处更换，请刷新后重新导出')
        return
      }
      const blob = exportTransactionsCsv(fresh.transactions, { categories: fresh.categories, accounts: fresh.accounts })
      await downloadBlob(blob, `日拾账目-${todayISO()}.csv`)
      toast('CSV 已导出，可用 Excel 或 WPS 打开')
    } catch (error) {
      toast(reason(error, 'CSV 没有导出来'))
    }
  }
  const exportZip = async () => {
    const expectedEpoch = snapshotEpoch(snapshot)
    try {
      const saved = await saveZip({ expectedEpoch })
      if (!saved) { await refresh(); toast('账本已在别处更换，请刷新后重新导出'); return }
      await refresh()
      toast('ZIP 已导出，图片在里面')
    } catch (error) {
      if (error instanceof LedgerRuleError && error.code === 'stale_epoch') {
        await refresh()
        toast('账本已在别处更换，请刷新后重新导出')
        return
      }
      toast(reason(error, 'ZIP 没有导出来'))
    }
  }
  const restore = async (file: File) => {
    const expectedEpoch = snapshotEpoch(snapshot)
    try {
      const zipped = file.name.toLowerCase().endsWith('.zip')
      checkBackupSize(file.size, zipped)
      const zip = zipped ? await (await archive()).importLedgerZip(await file.arrayBuffer()) : null
      const data = zip ?? JSON.parse(await file.text()) as Partial<LedgerSnapshot>
      if (!Array.isArray(data?.transactions)) throw new Error('这不是日拾导出的备份，账本没有改动')
      const merged = await repository.mergeSnapshot(data, { expectedEpoch })
      if (!merged) {
        await refresh()
        toast('账本已在别处更换，本次恢复已取消')
        return
      }
      await refresh()
      toast(zip?.skippedImages ? `备份已合并进来，${qty(zip.skippedImages, '张图片')}未恢复` : '备份已合并进来', true)
    } catch (error) { toast(error instanceof SyntaxError ? '这不是日拾导出的备份，账本没有改动' : reason(error, '备份文件读不出来')) }
  }
  const sync = async () => {
    const expectedEpoch = snapshotEpoch(snapshot)
    try {
      const fresh = await repository.snapshot()
      if (snapshotEpoch(fresh) !== expectedEpoch) {
        await refresh()
        setMessage('账本已在别处更换，本次目录同步已取消')
        return
      }
      const result = await bindDirectoryAndSync(await light(fresh), {
        assertCurrent: async () => (await repository.localEpoch()) === expectedEpoch
      })
      const merged = await repository.mergeSnapshot(result.snapshot, { expectedEpoch })
      if (!merged) {
        await refresh()
        setMessage('账本已在别处更换，本次目录同步已取消')
        return
      }
      toast('同步文件夹已合并', true)
      setMessage(`${result.message}。图片请用 ZIP 搬。`)
      await backedUp(expectedEpoch)
    } catch (error) {
      if (error instanceof LedgerRuleError && error.code === 'stale_epoch') {
        await refresh()
        setMessage('账本已在别处更换，本次目录同步已取消')
        return
      }
      if (!(error instanceof DOMException && error.name === 'AbortError')) setMessage(reason(error, '目录同步没有完成'))
    }
  }
  const nativeAndroid = isNativeAndroid()
  const canDirectorySync = !nativeAndroid && supportsDirectorySync()
  return <>
    <Card>
      <Row title="存一份完整的" hint={`账目、记事和照片都在里面。${typeof last === 'number' ? `上次备份：${dayLabel(toISO(new Date(last)))}` : '还没有备份过'}`}><Button kind="pri" onClick={() => void exportZip()}>下载 ZIP</Button></Row>
      <Row title="只要文字" hint="不含照片，文件小"><Button onClick={() => void exportJson()}>下载 JSON</Button></Row>
      <Row title="导出 CSV 表格" hint="全部有效账目，带 UTF-8 BOM，Excel / WPS 直接打开"><Button onClick={() => void exportCsv()}>导出 CSV</Button></Row>
      <Row title="从备份恢复" hint="ZIP 或 JSON，按更新时间和现在的账本合并，删掉的不会回来"><FileButton accept=".json,.zip,application/json,application/zip" onFile={(file) => void restore(file)}>选择文件</FileButton></Row>
      <Row title="同步文件夹" hint={nativeAndroid ? '安卓应用不支持直接绑定系统文件夹，请改用「账号和同步」或上方「下载 ZIP」备份。' : '选一个网盘文件夹，两台电脑都指向它'}><Button disabled={!canDirectorySync} onClick={() => void sync()}>{canDirectorySync ? '选择文件夹' : nativeAndroid ? '安卓应用不支持' : '这个浏览器不支持'}</Button></Row>
      {message && <p className="msg" role="status">{message}</p>}
    </Card>
  </>
}

export function MovePanel() {
  const { snapshot, refresh, toast } = useApp()
  const [sent, setSent] = useState('')
  const [received, setReceived] = useState('')
  const [password, setPassword] = useState('')
  const [chunks, setChunks] = useState<QrChunk[]>([])
  const [shown, setShown] = useState<{ chunk: QrChunk; url: string } | null>(null)
  const [paste, setPaste] = useState('')
  const [openPassword, setOpenPassword] = useState('')
  const [camera, setCamera] = useState(false)
  const show = async (list: QrChunk[], index: number) => { const chunk = list[index]; if (chunk) setShown({ chunk, url: await qrDataUrl(chunk) }) }
  const makeQr = async () => { try { const list = await encodeQrChunksWithPassword(await light(snapshot), password); setChunks(list); await show(list, 0); setSent(password ? '已加密，另一台设备要输入同一个口令。' : '没有加密，建议先设一个口令。') } catch (error) { setSent(reason(error, '二维码没有生成')) } }
  const merge = async () => {
    const expectedEpoch = snapshotEpoch(snapshot)
    try {
      const decoded = await decodeQrChunksWithPassword(parseQrPayloads(paste), openPassword)
      const merged = await repository.mergeSnapshot(decoded, { expectedEpoch })
      if (!merged) {
        await refresh()
        setReceived('账本已在别处更换，本次合并已取消')
        return
      }
      await refresh(); setPaste(''); setReceived(''); toast('另一台设备的账本已合并', true)
    } catch (error) { setReceived(reason(error, '二维码内容没有读出来')) }
  }
  return <>
    <Card title="发给另一台">
      <Row wide title="设个口令" hint="账本大时会分成几张，一张一张扫" htmlFor="qr-pass"><input id="qr-pass" type="password" autoComplete="new-password" placeholder="建议设置" value={password} onChange={(event) => setPassword(event.target.value)} /><Button kind="pri" onClick={() => void makeQr()}>生成二维码</Button></Row>
      {shown && <div className="qr"><img src={shown.url} alt="日拾同步二维码" width="220" height="220" /><span className="mu sm">第 {shown.chunk.index + 1} / {shown.chunk.total} 张</span><div className="acts"><Button small disabled={shown.chunk.index === 0} onClick={() => void show(chunks, shown.chunk.index - 1)}>上一张</Button><Button small disabled={shown.chunk.index >= shown.chunk.total - 1} onClick={() => void show(chunks, shown.chunk.index + 1)}>下一张</Button><Button small onClick={() => void navigator.clipboard.writeText(chunks.map((item) => item.payload).join('\n')).then(() => toast('全部内容已复制'), () => toast('浏览器不让复制'))}>复制全部内容</Button></div></div>}
      {sent && <p className="msg" role="status">{sent}</p>}
    </Card>
    <Card title="从另一台接收">
      <textarea id="qr-paste" className="box" rows={3} aria-label="粘贴内容" placeholder="粘贴对方的内容，多张用换行分开" value={paste} onChange={(event) => setPaste(event.target.value)} />
      <Row wide title="对方设的口令" htmlFor="qr-open"><input id="qr-open" type="password" autoComplete="off" placeholder="没设就不填" value={openPassword} onChange={(event) => setOpenPassword(event.target.value)} /></Row>
      <div className="do-row"><Button kind="pri" disabled={!paste.trim()} onClick={() => void merge()}>合并进来</Button><Button onClick={() => setCamera(true)}>相机扫码</Button></div>
      {received && <p className="msg" role="status">{received}</p>}
    </Card>
    {camera && <Camera onClose={() => setCamera(false)} onFail={(text) => { setReceived(text); setCamera(false) }} onFound={(value) => { setPaste((current) => current ? `${current}\n${value}` : value); setReceived('读到一张，可以继续扫下一张。'); setCamera(false) }} />}
  </>
}

export function BinPanel() {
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
  const { ix } = useApp()
  return <Card>
    <Row title={rows.length ? `一共 ${qty(rows.length, '条')}` : '这里还没有东西'} hint={rows.length ? undefined : '删掉一笔账后会出现在这里'}><Button disabled={saving || !rows.length} onClick={() => void restore(rows)}>全部找回</Button></Row>
    <Rows>{rows.map((item) => {
      const bill = 'amountCents' in item
      const when = new Date(item.deletedAt!)
      return <Grow key={item.id} id={item.id}><Row badge={bill ? ix.badge(item.categoryId, item.type === 'transfer' ? 'transfer' : undefined) : { icon: 'review', color: 'var(--ac)' }} title={bill ? `${item.note}　${listAmount(item.amountCents, item.type === 'income')}` : item.title} hint={`${dayLabel(item.date)}的${bill ? '账' : '记事'}，${dayLabel(toISO(when))}删除`} below={item.assetIds?.length ? <PhotoStrip ids={item.assetIds} /> : undefined}>
        <Button small disabled={saving} onClick={() => void restore([item])}>找回</Button>
      </Row></Grow>
    })}</Rows>
  </Card>
}

/** 预览一次多列这么多笔，全列出来页面会卡。 */
const LISTED = 200
type Platform = 'wechat' | 'alipay'
/** changed 是用户在预览里改过的分类（账目 id → 分类 id），只管这一次导入：换文件或取消就跟着预览一起丢掉。 */
interface Preview { platform: Platform; encoding: string; added: ImportedTransaction[]; duplicates: ImportedTransaction[]; changed: Record<string, string>; listed: number; epoch: string }
interface Batch { createdAt?: number; transactionIds?: string[]; journalIds?: string[] }

export function ImportPanel() {
  const { snapshot, ix, refresh, toast, open } = useApp()
  const [platform, setPlatform] = useState<Platform>('wechat')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [problem, setProblem] = useState('')
  const request = useRef(0)
  const { saving, run } = useSaveLock()
  const flowOf = (item: ImportedTransaction) => item.type === 'income' ? 'income' as const : 'expense' as const
  const category = (item: ImportedTransaction) => ix.categories.find((entry) => entry.id === preview?.changed[item.id]) ?? categoryFor(snapshot.categories, item.category, flowOf(item))
  const recategorize = (items: ImportedTransaction[], categoryId: string) => setPreview((current) => current && { ...current, changed: { ...current.changed, ...Object.fromEntries(items.map((item) => [item.id, categoryId])) } })
  /** 备注相同、收支相同而分类还不一样的其余几笔。 */
  const namesakes = (item: ImportedTransaction) => preview!.added.filter((other) => other.id !== item.id && other.type === item.type && other.note === item.note && category(other).id !== category(item).id)
  const read = async (file: File) => {
    const id = ++request.current
    const expectedEpoch = snapshotEpoch(snapshot)
    setProblem('')
    setPreview(null)
    try {
      if (/\.(xlsx|xls)$/i.test(file.name)) throw new Error('这是表格文件，请用 WPS 或 Excel 打开，另存为 CSV 再选。')
      if (!/\.csv$/i.test(file.name)) throw new Error('请选择 CSV 文件，压缩包需要先解压。')
      const buffer = await file.arrayBuffer()
      const decoded = decodeLedgerFile(buffer)
      const detectedPlatform = detectStandardBillPlatform(parseCsvRows(decoded.text), file.name)
      const effectivePlatform = detectedPlatform ?? platform
      if (effectivePlatform !== platform) setPlatform(effectivePlatform)
      const parsed = effectivePlatform === 'wechat' ? await parseWechatCsv(buffer) : await parseAlipayCsv(buffer)
      if (request.current !== id) return
      if (await repository.localEpoch() !== expectedEpoch) {
        await refresh()
        setProblem('账本已在别处更换，请重新选择文件')
        return
      }
      const { added, duplicates } = deduplicateTransactions(parsed.rows, snapshot.transactions)
      if (request.current === id) setPreview({ platform: effectivePlatform, encoding: parsed.encoding, added, duplicates, changed: {}, listed: LISTED, epoch: expectedEpoch })
    } catch (error) { if (request.current === id) setProblem(reason(error, '这个文件读不出账单')) }
  }
  const confirm = async () => {
    if (!preview) return
    const importBatchId = uid('import')
    const rows = preview.added.map((item, index): Transaction => ({
      id: item.id, date: item.date, time: item.time, type: item.type, amountCents: item.amountCents, categoryId: category(item).id, accountId: accountFor(snapshot.accounts, item.account).id,
      targetAccountId: item.targetAccount ? accountFor(snapshot.accounts, item.targetAccount).id : undefined, note: item.note, tags: ['账单导入'], worthy: false, source: item.source, fingerprint: item.fingerprint, importBatchId, updatedAt: Date.now() + index, deletedAt: null
    }))
    let count: number
    try {
      count = await repository.putBatch(rows, [], importBatchId, [], undefined, { expectedEpoch: preview.epoch })
    } catch (error) {
      if (error instanceof LedgerRuleError && error.code === 'stale_epoch') {
        setPreview(null)
        await refresh()
        toast('账本已在别处更换，本次导入已取消')
        return
      }
      throw error
    }
    await refresh(); setPreview(null); toast(`导入了 ${qty(count, '笔')}，重复的已跳过`, count > 0)
  }
  const liveTransactions = new Map(ix.tx.map((item) => [item.id, item]))
  const liveJournals = new Set(ix.journals.map((item) => item.id))
  const batches = snapshot.meta.filter((item) => item.key.startsWith('batch:')).map(({ key, value }) => {
    const batch = value as Batch
    const transactionIds = batch.transactionIds?.filter((id) => {
      const tx = liveTransactions.get(id)
      return tx && (!tx.importBatchId || key === `batch:${tx.importBatchId}`)
    })
    const journalIds = batch.journalIds?.filter((id) => liveJournals.has(id))
    return { key, value: { ...batch, transactionIds, journalIds } }
  }).filter(({ value }) => value.transactionIds?.length || value.journalIds?.length)
    .sort((a, b) => (b.value.createdAt ?? 0) - (a.value.createdAt ?? 0)).slice(0, 5)
  const revert = async (key: string) => { await repository.revertImportBatch(key.slice('batch:'.length)); await refresh(); toast('这一批已撤销', true) }
  const list = preview?.added.slice(0, preview.listed) ?? []
  return <>
    <Card title="全格式智能导入">
      <Row wide title="账单、票据、文档和图片" hint="支持 XLSX、XLS、CSV、TSV、未加密 ZIP、PDF、DOCX、TXT、MD、JSON 与图片。先在本机预检，再进多日审核台核对入库。"><Button kind="pri" onClick={() => open({ kind: 'import' })}>导入文件</Button></Row>
    </Card>
    <Card title="微信 / 支付宝 CSV 快速导入">
      <Row title="账单来源"><Seg label="账单来源" value={platform} options={[['wechat', '微信'], ['alipay', '支付宝']]} onChange={(value) => { request.current++; setPlatform(value); setPreview(null); setProblem('') }} /></Row>
      <Row title="CSV 文件" hint="压缩包要先解压"><FileButton kind={preview ? undefined : 'pri'} accept=".csv,text/csv" onFile={(file) => void read(file)}>选择文件</FileButton></Row>
      {problem && <p className="msg" role="alert">{problem}</p>}
      <details className="import-help" open={!batches.length}><summary>怎么拿到账单文件</summary><ol>{platform === 'wechat'
        ? <><li>打开微信 → 我 → 服务 → 钱包 → 账单</li><li>点右上角「常见问题」→ 下载账单 → 用于个人对账</li><li>邮箱收到后解压取出 CSV 文件</li><li>如果是 .xlsx / .xls 表格文件，请用 WPS 或 Excel 打开，另存为 CSV 再选</li></>
        : <><li>打开支付宝 → 我的 → 账单</li><li>点右上角「…」→ 开具交易流水证明 → 用于个人对账</li><li>邮箱收到后解压取出 CSV 文件</li><li>如果是 .xlsx / .xls 表格文件，请用 WPS 或 Excel 打开，另存为 CSV 再选</li></>}</ol></details>
    </Card>
    {preview && <Card title="会写入这些">
      <Row wide title={`新增 ${qty(preview.added.length, '笔')}，重复 ${qty(preview.duplicates.length, '笔')}会跳过`} hint={`${preview.platform === 'wechat' ? '微信' : '支付宝'}账单（${preview.encoding}），其中内部转账 ${qty(preview.added.filter((item) => item.type === 'transfer').length, '笔')}`}><Button onClick={() => setPreview(null)}>取消</Button><Button kind="pri" disabled={saving || !preview.added.length} onClick={() => void run(confirm)}>确认导入</Button></Row>
      {list.length > 0 && <div className="preview">
        {list.map((item) => {
          const chosen = category(item)
          const transfer = item.type === 'transfer'
          const same = preview.changed[item.id] ? namesakes(item) : []
          return <Row key={item.id} badge={ix.badge(chosen.id, item.type)} title={item.note} hint={`${item.date} ${item.time}${transfer ? '，转账' : ''}`} below={same.length > 0 && <Button small onClick={() => recategorize(same, chosen.id)}>同名的 {qty(same.length, '笔')}一起改</Button>}>
            {!transfer && <Select aria-label={`${item.note}的分类`} value={chosen.id} onChange={(event) => recategorize([item], event.target.value)}>{pickable(ix.categories, flowOf(item)).map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</Select>}
            <span className={`num ${item.type === 'income' ? 'in' : ''}`}>{listAmount(item.amountCents, item.type === 'income')}</span>
          </Row>
        })}
        {preview.added.length > list.length && <><p className="foot-note">还有 {qty(preview.added.length - list.length, '笔')}没有列出，会一起写入</p><div className="do-row"><Button small onClick={() => setPreview({ ...preview, listed: preview.listed + LISTED })}>再列 {qty(Math.min(LISTED, preview.added.length - list.length), '笔')}</Button></div></>}
      </div>}
    </Card>}
    {batches.length > 0 && <Card title="写入记录">{batches.map(({ key, value }) => <Row key={key} title={key.startsWith('batch:import-') ? '账单导入' : '记账'} hint={`${dayLabel(toISO(new Date(value.createdAt ?? 0)))}写入，${qty(value.transactionIds?.length ?? 0, '笔账')}，${qty(value.journalIds?.length ?? 0, '条记事')}`}><Button small onClick={() => void revert(key)}>撤销这一批</Button></Row>)}</Card>}
  </>
}

export function ResetPanel() {
  const { snapshot, ix, refresh, toast, syncState } = useApp()
  const { saving, run } = useSaveLock()
  const [confirming, setConfirming] = useState<{ kind: 'demo' | 'here' | 'both'; epoch: string; syncCode: string | null } | null>(null)
  const [exporting, setExporting] = useState(false)
  const busy = saving || exporting
  const isDemo = snapshot.meta.find((item) => item.key === 'demoMode')?.value === 'loaded'
  const openConfirm = (kind: 'demo' | 'here' | 'both') => setConfirming({ kind, epoch: snapshotEpoch(snapshot), syncCode: snapshotSyncCode(snapshot) })
  const handleStaleEpoch = async () => {
    setConfirming(null)
    await refresh()
    toast('账本已在别处更换，已刷新当前内容，请确认后再操作')
  }
  const exportZip = async () => {
    if (busy) return
    const expectedEpoch = confirming?.epoch ?? snapshotEpoch(snapshot)
    setExporting(true)
    try {
      const saved = await saveZip({ expectedEpoch })
      if (!saved) { await handleStaleEpoch(); return }
      await refresh()
      toast('ZIP 已导出，图片在里面')
    } catch (error) {
      if (error instanceof LedgerRuleError && error.code === 'stale_epoch') { await handleStaleEpoch(); return }
      toast(reason(error, 'ZIP 没有导出来'))
    } finally { setExporting(false) }
  }
  const demo = async (target: { epoch: string; syncCode: string | null }) => {
    if (exporting) return
    setConfirming(null)
    try {
      if (target.syncCode !== null) {
        await cloudSync.seedDemoAndDisconnect({ expectedEpoch: target.epoch, expectedSyncCode: target.syncCode })
      } else {
        await repository.seedDemo(true, { expectedEpoch: target.epoch, expectedSyncCode: null })
      }
    } catch (error) {
      if (error instanceof LedgerRuleError && error.code === 'stale_epoch') { await handleStaleEpoch(); return }
      throw error
    }
    await refresh(); toast('演示账本已载入', true)
  }
  const clearHere = async (target: { epoch: string; syncCode: string | null }) => {
    if (exporting) return
    setConfirming(null)
    try {
      if (target.syncCode !== null) {
        await cloudSync.clearLocalAndDisconnect({ expectedEpoch: target.epoch, expectedSyncCode: target.syncCode })
        await refresh()
        toast('已清空这台设备并断开同步', true)
        return
      }
      await repository.clearLedger({ expectedEpoch: target.epoch, expectedSyncCode: null })
    } catch (error) {
      if (error instanceof LedgerRuleError && error.code === 'stale_epoch') { await handleStaleEpoch(); return }
      throw error
    }
    await refresh(); toast('已经清空', true)
  }
  const clearBoth = async (target: { epoch: string; syncCode: string | null }) => {
    if (exporting) return
    setConfirming(null)
    try {
      const next = await cloudSync.clearLocalAndCloud({ expectedEpoch: target.epoch, expectedSyncCode: target.syncCode })
      if (!next.enabled) { await handleStaleEpoch(); return }
      await refresh()
      toast(next.phase === 'idle' ? '本地和云端都已清空' : '本地已清空，联网后会自动同步到云端', true)
    } catch (error) {
      if (error instanceof LedgerRuleError && error.code === 'stale_epoch') { await handleStaleEpoch(); return }
      throw error
    }
  }
  const nativeAndroid = isNativeAndroid()
  const summary = `${qty(ix.tx.length, '笔账')}、${qty(ix.journals.length, '条记事')}、${qty(ix.assets.length, '张图片')}`
  const modal = confirming?.kind === 'demo' ? {
    title: '载入演示账本？',
    body: <p className="mu">{syncState.enabled ? '会先断开云同步并换掉这台上的全部记录，云端数据不受影响。' : `会换掉这台上的 ${summary}。`}15 秒内可以撤销，想长期留着请先导出备份。</p>,
    confirmLabel: '载入演示',
    onConfirm: () => { if (!exporting) void run(() => demo(confirming)) }
  } : confirming?.kind === 'here' ? {
    title: `清空这台上的 ${qty(ix.tx.length, '笔账')}、${qty(ix.journals.length, '条记事')}？`,
    body: <p className="mu">{syncState.enabled ? `会清空这台上的 ${summary}，并断开云同步。云端和其他设备不受影响。` : `会清空${nativeAndroid ? '这台设备' : '这个浏览器'}里的 ${summary}。`}15 秒内可以撤销，建议先导出 ZIP；未入账草稿不在 ZIP 和撤销范围内。</p>,
    confirmLabel: '清空这台',
    onConfirm: () => { if (!exporting) void run(() => clearHere(confirming)) }
  } : confirming?.kind === 'both' ? {
    title: '清空本机和云端全部数据？',
    body: <p className="mu">会清空这台上的 {summary}，并同步清空云端；其他设备同步后也会一起清空。15 秒内可以撤销，建议先导出 ZIP；未入账草稿不在 ZIP 和撤销范围内。</p>,
    confirmLabel: '全部清空',
    onConfirm: () => { if (!exporting) void run(() => clearBoth(confirming)) }
  } : null
  return <>
    <p className="aside">{isDemo ? '账本里有演示数据，连同你自己记的，' : ''}一共有 {summary}。</p>
    <Card><Row title="看演示账本" hint={`载入 ${qty(30, '天')}的示例，会换掉现在的内容。15 秒内可以撤销，想留着就先备份`}><Button disabled={busy} onClick={() => openConfirm('demo')}>载入</Button></Row></Card>
    <Card title="清空全部">
      <Row title="只清这台" hint={nativeAndroid ? '这台设备上的都删掉。开着云同步时会先断开，云端和其他设备不受影响' : '这个浏览器里的都删掉。开着云同步时会先断开，云端和其他设备不受影响'}><Button kind="danger" disabled={busy} onClick={() => openConfirm('here')}>清空这台…</Button></Row>
      <Row title="云端也一起清" hint={syncState.enabled ? '其他设备同步后也会清空，旧数据不会复活' : '开了云同步才能选。其他设备同步后也会清空'}><Button kind="danger" disabled={busy || !syncState.enabled} onClick={() => openConfirm('both')}>全部清空…</Button></Row>
    </Card>
    <p className="aside">点了之后都会再问一次。</p>
    {modal && <ConfirmDrawer title={modal.title} body={modal.body} confirmLabel={modal.confirmLabel} busy={busy} onExport={() => void exportZip()} onConfirm={modal.onConfirm} onClose={() => { if (!busy) setConfirming(null) }} />}
  </>
}
