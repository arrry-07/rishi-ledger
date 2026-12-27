import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../app-context'
import { repository, snapshotEpoch, LedgerRuleError } from '../db/repository'
import { stagePendingAIConfig } from '../lib/localSettingsStore'
import {
  applyAIDuplicateResults,
  canCommitSession,
  classifyMerchants,
  confirmReviewRow,
  createReviewSession,
  editReviewRow,
  extractFile,
  groupReviewRows,
  recategorizeSameName,
  resolveFlowReview,
  reviewBucket,
  reviewErrors,
  runAIImport,
  screenDuplicatesWithAI,
  sessionToCommitPayload,
  setBatchAccount,
  type Extraction,
  type FlowReviewAction,
  type ReviewBucket,
  type ReviewRow,
  type ReviewSession
} from '../domain/import'
import { inputCents, toCents } from '../domain/money'
import { isReady, normalizeAIConfig, setActiveAIProfile, type AIConfig } from '../domain/nlp/aiAdapter'
import type { FlowType } from '../domain/types'
import { triggerFeedback } from '../lib/feedback'
import { listAmount, qty, yuan } from '../lib/format'
import { accountFor, pickable } from '../lib/ledger'
import { AIProfileSelect } from './composer'
import { Icon, Tile } from './icons'
import { Button, FootBar } from './kit'
import { Select } from './Select'
import { Drawer, Seg } from './ui'
import { useSaveLock } from './useLocalDraft'

type Filter = 'all' | ReviewBucket
const PAGE_SIZE = 100
const ACCEPT = '.xlsx,.xls,.csv,.tsv,.zip,.pdf,.docx,.txt,.md,.json,image/*'
const FLOW_NAMES: Record<FlowType, string> = { expense: '支出', income: '收入', transfer: '转账' }
const BUCKET_NAMES: Record<Filter, string> = {
  all: '全部',
  needs_check: '待核对',
  ready: '待入库',
  duplicate: '疑似重复',
  ignored: '已忽略'
}

const merchantKey = (row: ReviewRow) => (row.candidate.counterparty || row.note).trim()
const needsAiCategory = (row: ReviewRow, categoryName: string) =>
  row.type !== 'transfer' && (!categoryName || categoryName === '其他' || categoryName === '其他收入')

function mergeExtraction(target: Extraction, next: Extraction): Extraction {
  return {
    candidates: [...target.candidates, ...next.candidates],
    tables: [...target.tables, ...next.tables],
    texts: [...target.texts, ...next.texts],
    images: [...target.images, ...next.images],
    warnings: [...target.warnings, ...next.warnings]
  }
}

export function FileImportDrawer({ initialImages, onClose }: { initialImages?: Blob[]; onClose: () => void }) {
  const { snapshot, ix, refresh, toast, go, setBusyActivity } = useApp()
  const config = snapshot.meta.find((item) => item.key === 'aiConfig')?.value as AIConfig | undefined
  const aiReady = isReady(config)
  const fileInput = useRef<HTMLInputElement>(null)
  const request = useRef<AbortController | null>(null)
  const { saving, run } = useSaveLock()

  const [fileNames, setFileNames] = useState<string[]>(() => initialImages?.length ? [`已选 ${qty(initialImages.length, '张')}多日图片`] : [])
  const [extraction, setExtraction] = useState<Extraction | null>(() => initialImages?.length
    ? { candidates: [], tables: [], texts: [], images: initialImages, warnings: [] }
    : null)
  const [expectedEpoch, setExpectedEpoch] = useState<string>(() => snapshotEpoch(snapshot))
  const [extracting, setExtracting] = useState(false)
  const [aiBusy, setAiBusy] = useState(false)
  const [busyMode, setBusyMode] = useState<'ai' | 'offline'>('ai')
  const [classifying, setClassifying] = useState(false)
  const [screeningDups, setScreeningDups] = useState(false)
  const [messyPrompt, setMessyPrompt] = useState(false)
  const [error, setError] = useState('')
  const [warnings, setWarnings] = useState<string[]>([])
  const [session, setSession] = useState<ReviewSession | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [listed, setListed] = useState(PAGE_SIZE)
  const [amountTexts, setAmountTexts] = useState<Record<string, string>>({})
  const [changedCategoryIds, setChangedCategoryIds] = useState<Record<string, true>>({})
  const [pastedText, setPastedText] = useState('')

  const switchProfile = async (profileId: string) => {
    const epoch = snapshotEpoch(snapshot)
    const latest = normalizeAIConfig(await repository.getMeta<AIConfig>('aiConfig'))
    const next = setActiveAIProfile(latest, profileId)
    stagePendingAIConfig(next, epoch)
    await repository.setMeta('aiConfig', next)
    await refresh()
    const active = next.profiles.find((item) => item.id === next.activeProfileId)
    if (active) toast(`已切换到${active.name}`)
  }

  const submitPastedText = () => {
    const text = pastedText.trim()
    if (!text) return
    cancelRequest()
    setError('')
    setWarnings([])
    setMessyPrompt(false)
    setSession(null)
    setExpectedEpoch(snapshotEpoch(snapshot))
    setFileNames(['粘贴文本'])
    setExtraction({ candidates: [], tables: [], texts: [text], images: [], warnings: [] })
  }

  useEffect(() => {
    setBusyActivity({ importing: extracting || aiBusy || classifying || screeningDups || saving })
    return () => setBusyActivity({ importing: false })
  }, [extracting, aiBusy, classifying, screeningDups, saving, setBusyActivity])

  const nlpContext = useMemo(() => ({
    accounts: ix.accounts.map((item) => item.name),
    categories: ix.categories.map((item) => item.name),
    categoryRows: snapshot.categories
  }), [ix.accounts, ix.categories, snapshot.categories])

  const cancelRequest = () => {
    request.current?.abort()
    request.current = null
    setAiBusy(false)
    setClassifying(false)
    setScreeningDups(false)
  }

  const handleClose = () => {
    if (saving) return
    cancelRequest()
    onClose()
  }

  const resetAll = () => {
    cancelRequest()
    setFileNames([])
    setExtraction(null)
    setSession(null)
    setError('')
    setWarnings([])
    setMessyPrompt(false)
    setFilter('all')
    setListed(PAGE_SIZE)
    setAmountTexts({})
    setChangedCategoryIds({})
    setPastedText('')
  }

  const enterReview = (candidates: Extraction['candidates'], extraWarnings: string[]) => {
    const defaultAccountId = accountFor(ix.accounts, '')?.id
    const next = createReviewSession(candidates, {
      transactions: snapshot.transactions,
      accounts: snapshot.accounts,
      categories: snapshot.categories
    }, defaultAccountId)
    const grouped = groupReviewRows(next)
    setSession(next)
    setWarnings(extraWarnings)
    setFilter(grouped.needs_check.length ? 'needs_check' : 'all')
    setListed(PAGE_SIZE)
    setAmountTexts({})
    setChangedCategoryIds({})
    setPastedText('')
  }

  const onFiles = async (files: File[]) => {
    if (!files.length) return
    cancelRequest()
    setExtracting(true)
    setError('')
    setWarnings([])
    setMessyPrompt(false)
    setSession(null)
    const epoch = snapshotEpoch(snapshot)
    setExpectedEpoch(epoch)
    try {
      let merged: Extraction = { candidates: [], tables: [], texts: [], images: [], warnings: [] }
      for (const file of files) {
        const bytes = new Uint8Array(await file.arrayBuffer())
        merged = mergeExtraction(merged, await extractFile({ name: file.name, bytes, type: file.type }))
      }
      setFileNames(files.map((item) => item.name))
      setExtraction(merged)
      const hasAiInput = merged.tables.length > 0 || merged.texts.length > 0 || merged.images.length > 0
      if (!hasAiInput) enterReview(merged.candidates, merged.warnings)
    } catch (caught) {
      setExtraction(null)
      setFileNames([])
      setError(caught instanceof Error ? caught.message : '文件读取失败，请检查文件格式。')
    } finally {
      setExtracting(false)
    }
  }

  const startAiImport = async (allowMessyTableText = false, forceOffline = false) => {
    if (!extraction || aiBusy) return
    cancelRequest()
    const controller = new AbortController()
    request.current = controller
    const runOffline = forceOffline || !aiReady
    setBusyMode(runOffline ? 'offline' : 'ai')
    setAiBusy(true)
    setError('')
    setMessyPrompt(false)
    try {
      const result = await runAIImport(extraction, {
        config: runOffline ? undefined : config,
        context: nlpContext,
        allowMessyTableText: runOffline ? false : allowMessyTableText,
        signal: controller.signal
      })
      if (controller.signal.aborted) return
      enterReview(result.candidates, result.warnings)
    } catch (caught) {
      if (controller.signal.aborted) return
      const message = caught instanceof Error ? caught.message : (runOffline ? '离线解析失败，请核对文件格式。' : 'AI 识别失败，请稍后重试。')
      setError(message)
      if (!runOffline && message.includes('表格全文')) setMessyPrompt(true)
    } finally {
      if (request.current === controller) {
        request.current = null
        setAiBusy(false)
      }
    }
  }

  const runClassify = async () => {
    if (!session || classifying) return
    const categoryNameById = new Map(snapshot.categories.map((item) => [item.id, item.name]))
    const eligible = session.rows.filter((row) =>
      row.selected && row.duplicateKind !== 'hard' && !changedCategoryIds[row.id]
      && needsAiCategory(row, categoryNameById.get(row.categoryId) ?? '')
    )
    if (!eligible.length) {
      toast('没有需要 AI 细化分类的商户')
      return
    }
    cancelRequest()
    const controller = new AbortController()
    request.current = controller
    setClassifying(true)
    setError('')
    try {
      const result = await classifyMerchants(eligible.map((row) => row.candidate), {
        config,
        context: nlpContext,
        signal: controller.signal
      })
      if (controller.signal.aborted) return
      const chosenByCandidate = new Map(eligible.map((row, index) => [row.candidate, result.candidates[index]?.category]))
      let updatedCount = 0
      setSession((current) => {
        if (!current) return current
        const rows = current.rows.map((row) => {
          if (changedCategoryIds[row.id] || row.type === 'transfer' || row.duplicateKind === 'hard') return row
          const pickedName = chosenByCandidate.get(row.candidate)
          if (!pickedName) return row
          const target = pickable(ix.categories, row.type).find((item) => item.name === pickedName)
          if (!target || target.id === row.categoryId) return row
          updatedCount += 1
          return { ...row, categoryId: target.id }
        })
        return { ...current, rows }
      })
      if (result.warnings.length) setWarnings((current) => [...current, ...result.warnings])
      toast(updatedCount > 0 ? `AI 细化了 ${qty(updatedCount, '笔')}分类` : '没有可更新的分类')
    } catch (caught) {
      if (controller.signal.aborted) return
      setError(caught instanceof Error ? caught.message : '商户分类失败，已保留当前明细。')
    } finally {
      if (request.current === controller) {
        request.current = null
        setClassifying(false)
      }
    }
  }

  const runDuplicateScreen = async () => {
    if (!session || screeningDups) return
    const candidates = session.rows.filter((row) => row.duplicateKind === 'soft' && row.duplicateOf)
    if (!candidates.length) {
      toast('当前没有需要 AI 筛查的疑似重复项')
      return
    }
    cancelRequest()
    const controller = new AbortController()
    request.current = controller
    setScreeningDups(true)
    setError('')
    try {
      const { results, warnings: dupWarnings } = await screenDuplicatesWithAI(session.rows, {
        config,
        context: nlpContext,
        signal: controller.signal
      })
      if (controller.signal.aborted) return
      if (results.length) {
        setSession((current) => current && applyAIDuplicateResults(current, results))
      }
      if (dupWarnings.length) setWarnings((current) => [...current, ...dupWarnings])
      const dupCount = results.filter((r) => r.verdict === 'duplicate').length
      const distinctCount = results.filter((r) => r.verdict === 'distinct').length
      const uncertainCount = results.filter((r) => r.verdict === 'uncertain').length
      if (uncertainCount > 0) setFilter('needs_check')
      toast(results.length
        ? `AI 筛查完成：${qty(dupCount, '笔')}建议跳过、${qty(distinctCount, '笔')}非重复、${qty(uncertainCount, '笔')}待你确认`
        : 'AI 未返回新的重复结论，请按下方依据手动核对')
    } catch (caught) {
      if (controller.signal.aborted) return
      setError(caught instanceof Error ? caught.message : 'AI 重复筛查失败，已保留原疑似列表。')
    } finally {
      if (request.current === controller) {
        request.current = null
        setScreeningDups(false)
      }
    }
  }

  const handleFlowResolve = (row: ReviewRow, action: FlowReviewAction, applySameName = false) => {
    setSession((current) => current && resolveFlowReview(current, row.id, action, applySameName))
    const label = action === 'skip_internal' ? '按内部划转不计收支' : action === 'confirm_expense' ? '按真实支出确认' : action === 'confirm_income' ? '按真实收入确认' : '按内部转账确认'
    toast(applySameName ? `已将同名记录批量${label}` : `已${label}`)
  }

  const commit = () => run(async () => {
    if (!session || !canCommitSession(session)) return
    if (await repository.localEpoch() !== expectedEpoch) {
      await refresh()
      setError('账本已在别处更换，请重新选择文件导入。')
      return
    }
    const payload = sessionToCommitPayload(session)
    try {
      const count = await repository.putBatch(payload.transactions, [], payload.importBatchId, [], undefined, { expectedEpoch })
      await refresh()
      if (count > 0) void triggerFeedback('stamp')
      onClose()
      toast(`导入了 ${qty(count, '笔')}，重复的已跳过`, count > 0)
    } catch (caught) {
      if (caught instanceof LedgerRuleError && caught.code === 'stale_epoch') {
        await refresh()
        setError('账本已在别处更换，本次导入已取消。')
        return
      }
      throw caught
    }
  }, '导入没有保存成功，当前审核结果仍在，再试一次。')

  const grouped = session ? groupReviewRows(session) : null
  const activeRows = session
    ? (filter === 'all' ? session.rows : grouped![filter])
    : []
  const shownRows = activeRows.slice(0, listed)
  const selectedRows = session ? session.rows.filter((row) => row.selected) : []
  const selectedExpense = selectedRows.filter((row) => row.type === 'expense').reduce((sum, row) => sum + row.amountCents, 0)
  const selectedIncome = selectedRows.filter((row) => row.type === 'income').reduce((sum, row) => sum + row.amountCents, 0)
  const blockingCount = grouped?.needs_check.length ?? 0
  const canCommit = session ? canCommitSession(session) : false
  const cloudWarning = useMemo(() => {
    if (!session || !canCommit) return false
    try { return sessionToCommitPayload(session).cloudWarning } catch { return false }
  }, [session, canCommit])

  const editableAccountIds = session
    ? new Set(session.rows.filter((row) => row.duplicateKind !== 'hard').map((row) => row.accountId).filter(Boolean))
    : null
  const batchAccountId = editableAccountIds && editableAccountIds.size === 1 ? [...editableAccountIds][0] : ''

  const categoryNameById = new Map(snapshot.categories.map((item) => [item.id, item.name]))
  const canClassify = Boolean(session && aiReady && session.rows.some((row) =>
    row.selected && row.duplicateKind !== 'hard' && !changedCategoryIds[row.id]
    && needsAiCategory(row, categoryNameById.get(row.categoryId) ?? '')
  ))
  const softDupCount = session ? session.rows.filter((row) => row.duplicateKind === 'soft' && row.duplicateOf).length : 0
  const canScreenDups = Boolean(session && aiReady && softDupCount > 0)
  const normFlowKey = (row: ReviewRow) => row.note.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
  const sameFlowPeers = (row: ReviewRow) => {
    if (!session || !row.flowReviewKind) return 0
    const key = normFlowKey(row)
    if (!key) return 0
    return session.rows.filter((other) => other.id !== row.id && other.duplicateKind !== 'hard' && other.flowReviewKind && normFlowKey(other) === key).length
  }

  const updateRow = (id: string, changes: Parameters<typeof editReviewRow>[2]) => {
    setSession((current) => current && editReviewRow(current, id, changes))
  }

  const updateFlow = (row: ReviewRow, type: FlowType) => {
    const nextCategory = type === 'transfer'
      ? snapshot.categories.find((item) => !item.deletedAt && (item.id === 'cat-transfer' || item.name === '内部转账'))
      : pickable(ix.categories, type)[0]
    const otherAccount = type === 'transfer'
      ? ix.accounts.find((item) => item.id !== row.accountId)
      : undefined
    updateRow(row.id, {
      type,
      categoryId: nextCategory?.id ?? '',
      targetAccountId: type === 'transfer' ? (row.targetAccountId && row.targetAccountId !== row.accountId ? row.targetAccountId : otherAccount?.id) : undefined
    })
  }

  const namesakeCount = (row: ReviewRow) => {
    if (!session || !changedCategoryIds[row.id] || row.type === 'transfer') return 0
    const name = merchantKey(row)
    if (!name) return 0
    return session.rows.filter((other) =>
      other.id !== row.id && other.duplicateKind !== 'hard' && other.type === row.type
      && merchantKey(other) === name && other.categoryId !== row.categoryId
    ).length
  }

  const hasAiInput = Boolean(extraction && (extraction.tables.length > 0 || extraction.texts.length > 0 || extraction.images.length > 0))
  const hasOfflineInput = Boolean(extraction && (extraction.tables.length > 0 || extraction.texts.length > 0))
  const jumpToNeedsCheck = () => {
    setFilter('needs_check')
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.fimp-row.needs')?.scrollIntoView({ block: 'center' }))
  }

  return <Drawer wide inlineFeedback={false} title="导入文件" sub={fileNames.length ? fileNames.join('、') : '支持账单、票据、文档和图片'} onClose={handleClose}>
    <div className="fimp-api-bar">
      <span className="mu sm">识别接口</span>
      <AIProfileSelect config={config} label="导入抽屉 API 配置" disabled={aiBusy || classifying || saving} onChange={(id) => void switchProfile(id)} />
    </div>
    <input ref={fileInput} id="import-file-input" type="file" multiple accept={ACCEPT} hidden onChange={(event) => {
      const picked = [...event.target.files ?? []]
      event.target.value = ''
      void onFiles(picked)
    }} />

    {!session && <div className="fimp-stage">
      {!extraction && <>
        <div className="fimp-drop">
          <Tile name="bill" color="var(--ac)" />
          <h3>选择账单、票据或文档</h3>
          <p className="mu sm">支持 XLSX、XLS、CSV、TSV、未加密 ZIP、PDF、DOCX、TXT、MD、JSON 与图片。所有文件先在本机预检，不会自动外发。</p>
          <Button kind="pri" disabled={extracting} onClick={() => fileInput.current?.click()}>{extracting ? '正在本机预检…' : '选择文件'}</Button>
        </div>
        <div className="card fimp-paste">
          <h3>或粘贴账单 / 聊天文本</h3>
          <p className="mu sm">无 API 时也可离线解析多日文本，进入审核台逐笔核对后再入库。</p>
          <textarea
            className="box"
            aria-label="粘贴账单或聊天文本"
            rows={4}
            placeholder={'例如：\n2026-12-18 食堂午饭 15.50 微信\n2026-12-19 地铁 4 元 支付宝'}
            value={pastedText}
            onChange={(event) => setPastedText(event.target.value)}
          />
          <div className="fimp-actions">
            <Button disabled={!pastedText.trim() || extracting} onClick={submitPastedText}>预检文本</Button>
          </div>
        </div>
      </>}

      {extraction && hasAiInput && <div className="card fimp-confirm">
        <h3>已完成本地预检，等你确认</h3>
        <ul className="fimp-stats">
          {extraction.candidates.length > 0 && <li>本地确定性已解析 <b>{qty(extraction.candidates.length, '笔')}</b></li>}
          {extraction.tables.length > 0 && <li>非标表格 <b>{extraction.tables.length} 张</b>（仅发脱敏前 12 行做列映射）</li>}
          {extraction.texts.length > 0 && <li>文档 / 文本 <b>{extraction.texts.length} 段</b>（按 4000 字切片提取并带原文对照）</li>}
          {extraction.images.length > 0 && <li>图片 / 扫描页 <b>{extraction.images.length} 张</b>（调用视觉模型读实付金额）</li>}
        </ul>
        <p className="mu sm">自动剔除订单号、卡号、身份证和手机号等敏感列。{aiReady ? '只有点击下方按钮才会发送到你在「设置 → 识别方式」配置的接口。' : '当前未配置可用 AI 接口，文本和表格将在本机离线解析。'}</p>
        {extraction.warnings.map((text, index) => <p className="msg" key={index} role="status">{text}</p>)}
        {!aiReady && <div className="fimp-warn" role="status">
          <p>{hasOfflineInput ? '当前未配置可用的 AI 接口；纯文本与通用表格仍可离线解析并进入多日审核台核对，图片仍需支持视觉的接口。' : '当前未配置可用的 AI 接口，图片无法离线识别。标准微信 / 支付宝 XLSX、CSV 或粘贴文本可离线直接导入。'}</p>
          <Button small onClick={() => { handleClose(); go('settings', 'read') }}>去设置识别方式</Button>
        </div>}
        {aiBusy && <div className="fimp-warn ai-busy" role="status"><span className="ai-track" aria-hidden="true"><i /></span><span>{busyMode === 'ai' ? '正在通过 AI 识别，请稍候…' : '正在本机离线解析，请稍候…'}</span><Button small onClick={cancelRequest}>取消识别</Button></div>}
        <div className="fimp-actions">
          <Button disabled={aiBusy || extracting} onClick={() => { resetAll() }}>重新导入</Button>
          {extraction.candidates.length > 0 && <Button disabled={aiBusy} onClick={() => enterReview(extraction.candidates, extraction.warnings)}>仅审核本地已解析的 {qty(extraction.candidates.length, '笔')}</Button>}
          {aiReady && hasOfflineInput && !messyPrompt && <Button disabled={aiBusy} onClick={() => void startAiImport(false, true)}>直接离线解析</Button>}
          {messyPrompt && aiReady && <Button kind="pri" disabled={aiBusy} onClick={() => void startAiImport(true)}>允许发送脱敏表格全文并识别</Button>}
          {aiReady && !messyPrompt && <Button kind="pri" disabled={aiBusy} onClick={() => void startAiImport(false)}>{aiBusy && busyMode === 'ai' ? '识别中…' : '开始 AI 识别'}</Button>}
          {!aiReady && hasOfflineInput && <Button kind="pri" disabled={aiBusy} onClick={() => void startAiImport(false, true)}>{aiBusy ? '解析中…' : '离线解析并核对'}</Button>}
        </div>
      </div>}

      {error && <p className="msg bad" role="alert">{error}</p>}
    </div>}

    {session && grouped && <div className="fimp-review">
      <div className="fimp-summary">
        <Seg<Filter>
          label="审核状态筛选"
          value={filter}
          options={(['all', 'needs_check', 'ready', 'duplicate', 'ignored'] as const).map((key) => [
            key,
            `${BUCKET_NAMES[key]} ${key === 'all' ? session.rows.length : grouped[key].length}`
          ] as const)}
          onChange={(next) => { setFilter(next); setListed(PAGE_SIZE) }}
        />
      </div>

      <div className="fimp-toolbar">
        <label className="fimp-batch-acct">
          <span className="mu sm">整批账户</span>
          <Select aria-label="整批指定账户" value={batchAccountId} onChange={(event) => {
            const nextId = event.target.value
            if (nextId) setSession((current) => current && setBatchAccount(current, nextId))
          }}>
            <option value="">按各笔识别（混合）</option>
            {ix.accounts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </Select>
        </label>
        {canScreenDups && <Button small disabled={screeningDups || classifying} onClick={() => void runDuplicateScreen()} title="仅发送脱敏后的疑似重复对（日期、时间、金额、账户、备注），不确定项绝不擅自删除">{screeningDups ? '筛查中…' : `AI 筛查重复 (${softDupCount})`}</Button>}
        {canClassify && <Button small disabled={classifying || screeningDups} onClick={() => void runClassify()} title="仅发送去重后的商户名，不附带日期、金额或备注">{classifying ? '分类中…' : 'AI 细化分类'}</Button>}
        {(classifying || screeningDups) && <Button small onClick={cancelRequest}>取消</Button>}
        <Button small onClick={resetAll}>换个文件</Button>
      </div>

      {warnings.map((text, index) => <p className="msg" key={index} role="status">{text}</p>)}
      {cloudWarning && <p className="msg bad" role="status">本批入库后预计接近或超过云同步 1.8 MB 压缩上限（原始文件不会上传云端），请留意同步提示。</p>}
      {error && <p className="msg bad" role="alert">{error}</p>}

      {!shownRows.length ? <p className="empty"><b>这个分组暂时没有记录</b>切换上方筛选查看其他条目。</p> : <div className="fimp-list">
        {shownRows.map((row) => {
          const bucket = reviewBucket(row, session.ledger)
          const errors = reviewErrors(row, session.ledger)
          const hard = row.duplicateKind === 'hard'
          const soft = row.duplicateKind === 'soft'
          const isNeeds = bucket === 'needs_check'
          const sameCount = namesakeCount(row)
          const amountText = amountTexts[row.id] ?? (row.amountCents > 0 ? inputCents(row.amountCents) : '')
          const badge = ix.badge(row.categoryId, row.type)
          return <article key={row.id} className={`fimp-row ${isNeeds ? 'needs' : ''} ${hard ? 'hard' : ''}`}>
            <div className="fimp-row-head">
              <label className="fimp-check">
                <input type="checkbox" aria-label={`选中 ${row.note || '这笔账目'}`} checked={row.selected} disabled={hard} onChange={(event) => updateRow(row.id, { selected: event.target.checked })} />
              </label>
              <Tile name={badge.icon} color={badge.color} />
              <div className="fimp-note-wrap">
                <input type="text" aria-label="备注" placeholder="备注或商户" value={row.note} disabled={hard} onChange={(event) => updateRow(row.id, { note: event.target.value })} />
                <div className="fimp-tags">
                  {hard && <span className="fimp-pill">已存在 · 自动跳过（明确重复）</span>}
                  {soft && <span className="fimp-pill warn">{row.selected ? '疑似重复 · 已恢复' : '疑似重复 · 默认跳过'}</span>}
                  {row.aiDupVerdict === 'duplicate' && <span className="fimp-pill warn">AI 判定重复</span>}
                  {row.aiDupVerdict === 'distinct' && <span className="fimp-pill">AI 判定非重复</span>}
                  {row.aiDupVerdict === 'uncertain' && <span className="fimp-pill bad">AI 不确定 · 请人工确认</span>}
                  {row.flowReviewKind === 'internal_transfer' && <span className="fimp-pill">{row.selected ? '内部划转 · 已保留' : '内部划转 · 不计收支'}</span>}
                  {row.flowReviewKind === 'shared_wallet' && <span className="fimp-pill warn">共同小荷包 · 待确认</span>}
                  {row.flowReviewKind === 'uncertain_transfer' && <span className="fimp-pill bad">小荷包归属 · 待确认</span>}
                  {isNeeds && <span className="fimp-pill bad">待核对</span>}
                  {row.candidate.source === 'file_ai' && <span className="fimp-pill">AI 识别</span>}
                </div>
              </div>
              <input
                type="text"
                className="num fimp-amt"
                inputMode="decimal"
                aria-label="金额（元）"
                placeholder="0.00"
                disabled={hard}
                value={amountText}
                onChange={(event) => {
                  const raw = event.target.value
                  setAmountTexts((current) => ({ ...current, [row.id]: raw }))
                  updateRow(row.id, { amountCents: Math.max(0, toCents(raw)) })
                }}
              />
            </div>

            <div className="fimp-fields">
              <input type="date" aria-label="日期" disabled={hard} value={row.date} onChange={(event) => updateRow(row.id, { date: event.target.value })} />
              <input type="time" aria-label="时间" disabled={hard} value={row.time} onChange={(event) => updateRow(row.id, { time: event.target.value })} />
              <Select aria-label="收支方向" disabled={hard} value={row.type} onChange={(event) => updateFlow(row, event.target.value as FlowType)}>
                {(['expense', 'income', 'transfer'] as const).map((item) => <option key={item} value={item}>{FLOW_NAMES[item]}</option>)}
              </Select>
              {row.type !== 'transfer' && <Select aria-label="分类" disabled={hard} value={row.categoryId} onChange={(event) => {
                const nextId = event.target.value
                setChangedCategoryIds((current) => ({ ...current, [row.id]: true }))
                updateRow(row.id, { categoryId: nextId })
              }}>
                {pickable(ix.categories, row.type).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </Select>}
              <Select aria-label={row.type === 'transfer' ? '转出账户' : '账户'} disabled={hard} value={row.accountId} onChange={(event) => updateRow(row.id, { accountId: event.target.value })}>
                {ix.accounts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </Select>
              {row.type === 'transfer' && <Select aria-label="转入账户" disabled={hard} value={row.targetAccountId ?? ''} onChange={(event) => updateRow(row.id, { targetAccountId: event.target.value })}>
                <option value="">选转入账户</option>
                {ix.accounts.filter((item) => item.id !== row.accountId).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </Select>}
            </div>

            {row.duplicateOf && <div className={`fimp-evidence ${row.aiDupVerdict === 'uncertain' ? 'bad' : 'warn'}`}>
              <div><b>对应{row.duplicateOf.source === 'existing' ? '已有账目' : '本批记录'}：</b>{row.duplicateOf.date} {row.duplicateOf.time} · {row.duplicateOf.note}{row.duplicateOf.accountName ? ` · ${row.duplicateOf.accountName}` : ''} · {yuan(row.duplicateOf.amountCents)}</div>
              {row.duplicateReason && <div className="mu">判断依据：{row.duplicateReason}</div>}
              {row.aiDupReason && <div className="mu">AI 复核：{row.aiDupReason}</div>}
              {!hard && <div className="fimp-evidence-acts">
                <Button small kind={row.selected ? undefined : 'pri'} onClick={() => updateRow(row.id, { selected: true })}>保留入账（不是重复）</Button>
                <Button small onClick={() => updateRow(row.id, { selected: false })}>跳过（确认重复）</Button>
              </div>}
            </div>}

            {row.flowReviewKind && !hard && <div className={`fimp-evidence ${row.flowReviewKind === 'uncertain_transfer' ? 'bad' : 'warn'}`}>
              <div><b>收支归类说明：</b>{row.flowReviewReason ?? '请确认是内部划转还是真实收支'}</div>
              <div className="fimp-evidence-acts">
                <Button small onClick={() => handleFlowResolve(row, 'skip_internal', false)}>按内部划转不计收支</Button>
                <Button small onClick={() => handleFlowResolve(row, row.type === 'income' ? 'confirm_income' : 'confirm_expense', false)}>{row.type === 'income' ? '按真实收入' : '按真实支出'}</Button>
                {sameFlowPeers(row) > 0 && <>
                  <Button small onClick={() => handleFlowResolve(row, 'skip_internal', true)}>同名 {qty(sameFlowPeers(row) + 1, '笔')}全按内部划转</Button>
                  <Button small onClick={() => handleFlowResolve(row, row.type === 'income' ? 'confirm_income' : 'confirm_expense', true)}>同名 {qty(sameFlowPeers(row) + 1, '笔')}全按真实{row.type === 'income' ? '收入' : '支出'}</Button>
                </>}
              </div>
            </div>}

            {row.candidate.sourceSnippet && <p className="fimp-snippet">原文：{row.candidate.sourceSnippet}</p>}

            {(errors.length > 0 || (isNeeds && row.candidate.check) || sameCount > 0 || (row.selected && !row.confirmed && !hard)) && <div className="fimp-foot">
              {(errors.length > 0 || (isNeeds && row.candidate.check)) && <p className="bad sm"><Icon name="warn" small /> {errors.length ? errors.join('；') : row.candidate.check}</p>}
              <div className="fimp-foot-btns">
                {sameCount > 0 && <Button small onClick={() => {
                  setSession((current) => current && recategorizeSameName(current, row.id, row.categoryId))
                  toast(`已将同名的 ${qty(sameCount, '笔')}改为相同分类`)
                }}>同名的 {qty(sameCount, '笔')}一起改</Button>}
                {row.selected && !row.confirmed && !hard && <Button small kind="pri" disabled={errors.length > 0} onClick={() => setSession((current) => current && confirmReviewRow(current, row.id))}>核对无误</Button>}
              </div>
            </div>}
          </article>
        })}
        {activeRows.length > shownRows.length && <div className="do-row">
          <Button small onClick={() => setListed((current) => current + PAGE_SIZE)}>再列 {qty(Math.min(PAGE_SIZE, activeRows.length - shownRows.length), '笔')}</Button>
        </div>}
      </div>}
    </div>}

    {session && <FootBar summary={
      <div className="fimp-bar-sum sm mu">
        已选 <b>{qty(selectedRows.length, '笔')}</b>
        {selectedExpense > 0 && <> · 支出 <span className="num">{listAmount(selectedExpense)}</span></>}
        {selectedIncome > 0 && <> · 收入 <span className="num in">{yuan(selectedIncome)}</span></>}
      </div>
    }>
      <Button disabled={saving} onClick={handleClose}>取消</Button>
      {blockingCount > 0
        ? <Button kind="pri" onClick={jumpToNeedsCheck}>还有 {qty(blockingCount, '处')}待核对</Button>
        : <Button kind="pri" disabled={saving || !canCommit} onClick={() => void commit()}>{saving ? '入库中…' : `确认入库 ${qty(selectedRows.length, '笔')}`}</Button>}
    </FootBar>}
  </Drawer>
}
