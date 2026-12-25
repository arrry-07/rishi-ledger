import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../../app-context'
import { Button, Card, Row } from '../../components/kit'
import { TxRow } from '../../components/records'
import { Seg } from '../../components/ui'
import { LedgerRuleError, repository, snapshotEpoch } from '../../db/repository'
import {
  AUTO_BOOK_PREFS_KEY,
  autoBookkeepingProcessor,
  normalizeAutoBookPrefs,
  parsePaymentNotification,
  PAYMENT_PLATFORMS,
  type AutoBookPrefs,
  type ParsedPaymentNotification,
  type PaymentNotification
} from '../../domain/autoBookkeeping'
import { cloudSync } from '../../domain/sync/cloudSync'
import { dayLabel, toISO } from '../../lib/date'
import { qty, yuan } from '../../lib/format'
import { AutoBookkeeping, type AutoBookkeepingStatus } from '../../lib/autoBookkeepingNative'

const PLATFORM_ENTRIES = Object.entries(PAYMENT_PLATFORMS) as Array<[keyof typeof PAYMENT_PLATFORMS, { id: string; name: string }]>
const WECHAT_PKG = 'com.tencent.mm' as const
const ALIPAY_PKG = 'com.eg.android.AlipayGphone' as const
const BANK_ENTRIES = PLATFORM_ENTRIES.filter(([pkg]) => pkg !== WECHAT_PKG && pkg !== ALIPAY_PKG)
const BANK_PACKAGES = BANK_ENTRIES.map(([pkg]) => pkg)

const BANK_PATTERNS: Array<[keyof typeof PAYMENT_PLATFORMS, RegExp]> = [
  ['com.unionpay', /云闪付|银联/],
  ['cmb.pb', /招商银行|招行|CMB(?![A-Z])/i],
  ['com.icbc', /工商银行|工行|ICBC(?![A-Z])/i],
  ['com.chinamworld.bocmbci', /中国银行|中行|BOC(?![A-Z])/i],
  ['com.chinamworld.main', /建设银行|建行|CCB(?![A-Z])/i],
  ['com.android.bankabc', /农业银行|农行|ABC(?![A-Z])/i],
  ['com.bankcomm.Bankcomm', /交通银行|交行|BOCOM(?![A-Z])/i],
  ['com.pingan.paces.ccms', /平安银行|平安信用卡/],
  ['com.ecitic.bank.mobile', /中信银行|中信信用卡/]
]

const SIM_SOURCE_OPTIONS = [
  ['auto', '自动识别（按通知内容）'],
  [WECHAT_PKG, '微信'],
  [ALIPAY_PKG, '支付宝'],
  ['bank', '银行（自动识别具体银行）']
] as const

const DEFAULT_TITLES: Partial<Record<string, string>> = {
  [WECHAT_PKG]: '微信支付',
  [ALIPAY_PKG]: '支付宝'
}

const MODE_OPTIONS = [
  ['auto', '直接自动入账'],
  ['review', '先放待确认']
] as const

function parseKeywords(raw: string): string[] {
  return [...new Set(raw.split(/[,\n，]+/).map((word) => word.trim()).filter(Boolean))]
}

function platformLabel(platformId: string): string {
  return PLATFORM_ENTRIES.find(([, info]) => info.id === platformId)?.[1].name ?? platformId
}

function inferSimPackage(selected: string, title: string, text: string, enabledPackages: readonly string[]): keyof typeof PAYMENT_PLATFORMS {
  if (selected === WECHAT_PKG || selected === ALIPAY_PKG) return selected
  const combined = `${title}\n${text}`
  if (selected === 'auto') {
    if (/微信|零钱(?:通)?/.test(combined)) return WECHAT_PKG
    if (/支付宝|花呗|余额宝|余利宝|小荷包/.test(combined)) return ALIPAY_PKG
  }
  const matchedBank = BANK_PATTERNS.find(([, pattern]) => pattern.test(combined))?.[0]
  if (matchedBank) return matchedBank
  const enabledBank = BANK_PACKAGES.find((pkg) => enabledPackages.includes(pkg)) ?? 'com.unionpay'
  if (selected === 'bank' || /银行|储蓄卡|信用卡|借记卡|尾号|刷卡|银联/.test(combined)) return enabledBank
  return WECHAT_PKG
}

export function AutoBookPanel() {
  const { snapshot, refresh, toast } = useApp()
  const epoch = snapshotEpoch(snapshot)
  const epochRef = useRef(epoch)
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const known = snapshot.meta.find((item) => item.key === AUTO_BOOK_PREFS_KEY)?.value as Partial<AutoBookPrefs> | undefined
  const knownKey = JSON.stringify(known ?? null)

  const [prefs, setPrefs] = useState<AutoBookPrefs>(() => normalizeAutoBookPrefs(known))
  const [keywordsText, setKeywordsText] = useState(() => normalizeAutoBookPrefs(known).ignoreKeywords.join(', '))
  const [keywordsDirty, setKeywordsDirty] = useState(false)
  const [status, setStatus] = useState<AutoBookkeepingStatus>({ supported: false, granted: false, enabled: false, pendingCount: 0 })
  const [saving, setSaving] = useState(false)
  const [saveMessage, setSaveMessage] = useState('')
  const seqRef = useRef(0)
  const preserveMsgOnEpochRef = useRef(false)

  // 模拟测试 state
  const [simPackage, setSimPackage] = useState<string>('auto')
  const [simTitle, setSimTitle] = useState<string>('')
  const [simText, setSimText] = useState<string>('')
  const [simPreview, setSimPreview] = useState<ParsedPaymentNotification | null | undefined>(undefined)
  const [simMessage, setSimMessage] = useState('')
  const [simBusy, setSimBusy] = useState(false)

  // 同步外部偏好更新（如云同步到达或账本被替换）
  useEffect(() => {
    const next = normalizeAutoBookPrefs(known)
    if (epochRef.current !== epoch) {
      epochRef.current = epoch
      seqRef.current += 1
      setPrefs(next)
      setKeywordsText(next.ignoreKeywords.join(', '))
      setKeywordsDirty(false)
      setSimPreview(undefined)
      if (preserveMsgOnEpochRef.current) {
        preserveMsgOnEpochRef.current = false
      } else {
        setSaveMessage('')
        setSimMessage('')
      }
      return
    }
    setPrefs(next)
    if (!keywordsDirty) {
      setKeywordsText(next.ignoreKeywords.join(', '))
    }
  }, [epoch, knownKey, keywordsDirty])

  // 读取 Android 通知监听授权状态（切回前台时重读）
  useEffect(() => {
    let alive = true
    const loadStatus = () => {
      void AutoBookkeeping.getStatus().then((next) => {
        if (alive) setStatus(next)
      }).catch(() => {})
    }
    loadStatus()
    const onVisible = () => {
      if (document.visibilityState === 'visible') loadStatus()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  const persist = async (patch: Partial<AutoBookPrefs>, tip?: string): Promise<AutoBookPrefs | null> => {
    const seq = ++seqRef.current
    const prev = prefs
    setPrefs((current) => normalizeAutoBookPrefs({ ...current, ...patch }))
    setSaving(true)
    setSaveMessage('')
    try {
      const latest = normalizeAutoBookPrefs(await repository.getMeta<AutoBookPrefs>(AUTO_BOOK_PREFS_KEY))
      const next = normalizeAutoBookPrefs({ ...latest, ...patch, updatedAt: Date.now() })
      const ok = await repository.setMeta(AUTO_BOOK_PREFS_KEY, next, { expectedEpoch: epochRef.current, recordUndo: false })
      if (!ok) {
        const freshRaw = await repository.getMeta<AutoBookPrefs>(AUTO_BOOK_PREFS_KEY)
        const fresh = normalizeAutoBookPrefs(freshRaw)
        if (mountedRef.current) {
          setPrefs(fresh)
          setKeywordsText(fresh.ignoreKeywords.join(', '))
          setKeywordsDirty(false)
          setSimPreview(undefined)
          setSimMessage('')
          const msg = '账本已在别处更换，请重新确认自动记账设置'
          setSaveMessage(msg)
          toast(msg)
        }
        preserveMsgOnEpochRef.current = true
        await refresh()
        return null
      }
      await AutoBookkeeping.configure({
        enabled: next.enabled,
        packages: next.packages,
        ignoreKeywords: next.ignoreKeywords
      }).catch(() => {})
      if (mountedRef.current && seqRef.current === seq) {
        setPrefs(next)
        if (patch.ignoreKeywords !== undefined) {
          setKeywordsText(next.ignoreKeywords.join(', '))
          setKeywordsDirty(false)
        }
        if (tip) {
          setSaveMessage(tip)
          toast(tip)
        }
      }
      await refresh()
      const nextStatus = await AutoBookkeeping.getStatus().catch(() => null)
      if (mountedRef.current && nextStatus) setStatus(nextStatus)
      return next
    } catch (error) {
      if (mountedRef.current && seqRef.current === seq) {
        setPrefs(prev)
        setSaveMessage(error instanceof Error ? error.message : '保存失败，请重试')
      }
      return null
    } finally {
      if (mountedRef.current) setSaving(false)
    }
  }

  const togglePlatform = (pkg: string) => {
    const exists = prefs.packages.includes(pkg)
    const packages = exists ? prefs.packages.filter((item) => item !== pkg) : [...prefs.packages, pkg]
    void persist({ packages }, `已${exists ? '取消' : '勾选'}监听${PAYMENT_PLATFORMS[pkg as keyof typeof PAYMENT_PLATFORMS].name}`)
  }

  const enabledBankCount = BANK_PACKAGES.filter((pkg) => prefs.packages.includes(pkg)).length
  const anyBankEnabled = enabledBankCount > 0
  const toggleAllBanks = () => {
    const packages = anyBankEnabled
      ? prefs.packages.filter((pkg) => !BANK_PACKAGES.includes(pkg as typeof BANK_PACKAGES[number]))
      : [...new Set([...prefs.packages, ...BANK_PACKAGES])]
    void persist({ packages }, anyBankEnabled ? '已取消监听银行与银联通知' : '已开启监听银行与银联通知')
  }

  const saveKeywords = () => {
    const ignoreKeywords = parseKeywords(keywordsText)
    void persist({ ignoreKeywords }, ignoreKeywords.length ? `已保存 ${qty(ignoreKeywords.length, '个')}忽略关键词` : '已清空忽略关键词')
  }

  const buildSimulatedItem = (): PaymentNotification => {
    const resolvedPackage = inferSimPackage(simPackage, simTitle.trim(), simText.trim(), prefs.packages)
    const fallbackTitle = DEFAULT_TITLES[resolvedPackage] ?? PAYMENT_PLATFORMS[resolvedPackage]?.name ?? ''
    return {
      key: `sim-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      packageName: resolvedPackage,
      title: simTitle.trim() || fallbackTitle,
      text: simText.trim(),
      postedAt: Date.now()
    }
  }

  const previewSimulation = () => {
    setSimMessage('')
    if (!simText.trim()) {
      setSimPreview(undefined)
      setSimMessage('请先粘贴或输入消费通知文本')
      return
    }
    const item = buildSimulatedItem()
    const parsed = parsePaymentNotification(item, snapshot.categories, prefs.ignoreKeywords)
    setSimPreview(parsed)
    if (!parsed) {
      setSimMessage('未能识别为有效消费通知（可能被忽略关键词过滤、缺少金额，或标题/正文格式不匹配）')
    } else {
      setSimMessage('')
    }
  }

  const runSimulation = async () => {
    if (simBusy) return
    setSimMessage('')
    if (!simText.trim()) {
      setSimMessage('请先粘贴或输入消费通知文本')
      return
    }
    if (!prefs.enabled) {
      setSimMessage('请先打开上方「启用自动记账」开关，再进行模拟入账')
      return
    }
    setSimBusy(true)
    const expectedEpoch = epochRef.current
    try {
      const item = buildSimulatedItem()
      const parsed = parsePaymentNotification(item, snapshot.categories, prefs.ignoreKeywords)
      setSimPreview(parsed)
      const result = await autoBookkeepingProcessor.processNotifications([item], expectedEpoch)
      await refresh()
      if (result.posted > 0) {
        setSimMessage(`已自动入账 ${qty(result.posted, '笔')}${result.pending > 0 ? `，另有 ${qty(result.pending, '条')}进入待确认` : ''}`)
        toast(`自动记账已入账 ${qty(result.posted, '笔')}`, true)
      } else if (result.pending > 0) {
        setSimMessage(`已放入今日页「待确认自动记账」（${qty(result.pending, '条')}）`)
        toast('已放入今日页待确认队列')
      } else {
        setSimMessage(parsed ? '已跳过（可能已存在相同账目或该平台未勾选监听）' : '未识别为有效消费通知，已跳过')
      }
      void result.enrichment.then(async () => {
        if (!mountedRef.current) return
        if (await repository.localEpoch() !== expectedEpoch) return
        await refresh()
        if (!mountedRef.current) return
        if (await repository.localEpoch() !== expectedEpoch) return
        if (result.posted > 0) await cloudSync.schedule(expectedEpoch)
      }).catch((error: unknown) => {
        console.warn('[auto-bookkeeping] 模拟入账后台补分类失败', error)
      })
    } catch (error) {
      if (error instanceof LedgerRuleError && error.code === 'stale_epoch') {
        setKeywordsDirty(false)
        setSimPreview(undefined)
        setSimMessage('账本已在别处更换，本次模拟已取消')
        toast('账本已在别处更换，本次模拟已取消')
        preserveMsgOnEpochRef.current = true
        await refresh()
        return
      }
      setSimMessage(error instanceof Error ? error.message : '模拟入账失败，请重试')
    } finally {
      if (mountedRef.current) setSimBusy(false)
    }
  }

  const recentAutoTx = useMemo(() => {
    return snapshot.transactions
      .filter((tx) => !tx.deletedAt && tx.source === 'auto_notify')
      .sort((a, b) => b.date.localeCompare(a.date) || b.time.localeCompare(a.time) || b.updatedAt - a.updatedAt)
      .slice(0, 10)
  }, [snapshot.transactions])

  const recentBatches = useMemo(() => {
    const liveById = new Map(snapshot.transactions.filter((tx) => !tx.deletedAt).map((tx) => [tx.id, tx]))
    return snapshot.meta
      .filter((row) => row.key.startsWith('batch:auto-notify-'))
      .map((row) => {
        const batchId = row.key.slice('batch:'.length)
        const value = row.value as { transactionIds?: string[]; createdAt?: number } | undefined
        const txIds = (value?.transactionIds ?? []).filter((id) => {
          const tx = liveById.get(id)
          return Boolean(tx && tx.importBatchId === batchId)
        })
        return { batchId, count: txIds.length, createdAt: value?.createdAt ?? row.updatedAt }
      })
      .filter((item) => item.count > 0)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 5)
  }, [snapshot.meta, snapshot.transactions])

  const revertBatch = async (batchId: string) => {
    const reverted = await repository.revertImportBatch(batchId, { expectedEpoch: epochRef.current })
    if (!reverted) {
      setKeywordsDirty(false)
      setSimPreview(undefined)
      setSimMessage('')
      await refresh()
      toast('账本已在别处更换，未撤销')
      return
    }
    await refresh()
    toast('已撤销这一批自动入账', true)
  }

  return <>
    <Card title="监听权限">
      {!status.supported ? (
        <Row
          title="Web 端预览模式"
          hint="Web 端可配置与模拟测试，自动监听仅限 Android App"
        />
      ) : status.granted ? (
        <Row
          title="已授权通知监听"
          hint={status.pendingCount > 0 ? `系统暂存 ${qty(status.pendingCount, '条')}待处理通知` : '会在启动、回到前台及收到支付通知时自动解析'}
        >
          <Button onClick={() => void AutoBookkeeping.openPermissionSettings()}>系统设置</Button>
        </Row>
      ) : (
        <Row
          wide
          title={<span className="bad">未开启通知监听权限</span>}
          hint="需要 Android 系统授权后，才能读取微信、支付宝与银行支付通知"
        >
          <Button kind="pri" onClick={() => void AutoBookkeeping.openPermissionSettings()}>去系统开启通知权限</Button>
        </Row>
      )}
    </Card>

    <Card title="基本设置">
      <Row
        title="启用自动记账"
        hint="默认关闭。开启后按所选平台与模式处理支付通知"
      >
        <button
          type="button"
          role="switch"
          aria-label="启用自动记账"
          aria-checked={prefs.enabled}
          className={`sw ${prefs.enabled ? 'on' : ''}`}
          disabled={saving}
          onClick={() => void persist({ enabled: !prefs.enabled }, !prefs.enabled ? '已启用自动记账' : '已关闭自动记账')}
        >
          <i aria-hidden="true" />
        </button>
      </Row>
      <Row
        wide
        title="入账模式"
        hint={prefs.mode === 'auto' ? '识别到明确消费/收款直接入账，可从提示条一键撤销' : '先放进今日页待确认队列，由你逐条确认或忽略'}
      >
        <Seg
          label="自动记账模式"
          value={prefs.mode}
          options={MODE_OPTIONS}
          onChange={(mode) => void persist({ mode }, mode === 'auto' ? '已切为直接自动入账' : '已切为先放待确认')}
        />
      </Row>
      <Row
        title="启用当前 API 异步补分类"
        hint="只发商户摘要与分类名，不发金额、日期或原文"
      >
        <button
          type="button"
          role="switch"
          aria-label="启用当前 API 异步补分类"
          aria-checked={prefs.useAiEnrich}
          className={`sw ${prefs.useAiEnrich ? 'on' : ''}`}
          disabled={saving}
          onClick={() => void persist({ useAiEnrich: !prefs.useAiEnrich }, !prefs.useAiEnrich ? '已开启异步补分类' : '已关闭异步补分类')}
        >
          <i aria-hidden="true" />
        </button>
      </Row>
      {saveMessage && <p className="msg" role="status">{saveMessage}</p>}
    </Card>

    <Card title="监听平台" extra={<span className="mu sm">已选 {[prefs.packages.includes(WECHAT_PKG), prefs.packages.includes(ALIPAY_PKG), anyBankEnabled].filter(Boolean).length} / 3 类</span>}>
      <div className="ab-platforms" role="group" aria-label="监听平台">
        <label className={`ab-plat ${prefs.packages.includes(WECHAT_PKG) ? 'on' : ''}`}>
          <input
            type="checkbox"
            checked={prefs.packages.includes(WECHAT_PKG)}
            disabled={saving}
            onChange={() => togglePlatform(WECHAT_PKG)}
          />
          <span>微信</span>
        </label>
        <label className={`ab-plat ${prefs.packages.includes(ALIPAY_PKG) ? 'on' : ''}`}>
          <input
            type="checkbox"
            checked={prefs.packages.includes(ALIPAY_PKG)}
            disabled={saving}
            onChange={() => togglePlatform(ALIPAY_PKG)}
          />
          <span>支付宝</span>
        </label>
        <label className={`ab-plat ${anyBankEnabled ? 'on' : ''}`}>
          <input
            type="checkbox"
            checked={anyBankEnabled}
            disabled={saving}
            onChange={toggleAllBanks}
          />
          <span>{enabledBankCount > 0 && enabledBankCount < BANK_PACKAGES.length ? `银行（${enabledBankCount}/${BANK_PACKAGES.length}）` : '银行（自动识别）'}</span>
        </label>
      </div>
      <details className="ab-bank-more">
        <summary>按具体银行微调（默认自动识别主流银行与云闪付）</summary>
        <div className="ab-platforms" role="group" aria-label="具体银行监听">
          {BANK_ENTRIES.map(([pkg, info]) => {
            const checked = prefs.packages.includes(pkg)
            return (
              <label key={pkg} className={`ab-plat ${checked ? 'on' : ''}`}>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={saving}
                  onChange={() => togglePlatform(pkg)}
                />
                <span>{info.name}</span>
              </label>
            )
          })}
        </div>
      </details>
    </Card>

    <Card title="忽略关键词">
      <div className="ab-field">
        <label htmlFor="ab-keywords" className="mu sm">包含这些词的通知会被跳过（逗号或换行分隔）</label>
        <textarea
          id="ab-keywords"
          rows={3}
          placeholder="例如：广告, 余额宝收益, 会员到期"
          value={keywordsText}
          onChange={(event) => {
            setKeywordsText(event.target.value)
            setKeywordsDirty(true)
          }}
          onBlur={() => { if (keywordsDirty) saveKeywords() }}
        />
      </div>
      <div className="do-row">
        {keywordsDirty && <span className="mu sm unsaved">有改动还没保存</span>}
        <Button kind="pri" disabled={saving || !keywordsDirty} onClick={saveKeywords}>保存关键词</Button>
      </div>
    </Card>

    <Card title="模拟测试">
      <Row wide title="通知来源" htmlFor="ab-sim-platform">
        <span className="ai-sel-wrap">
          <select
            id="ab-sim-platform"
            className="ai-sel"
            aria-label="模拟测试平台"
            value={simPackage}
            onChange={(event) => { setSimPackage(event.target.value); setSimPreview(undefined); setSimMessage('') }}
          >
            {SIM_SOURCE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <span className="ai-sel-arrow" aria-hidden="true">
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 6l4 4 4-4" /></svg>
          </span>
        </span>
      </Row>
      <Row wide title="通知标题（选填）" htmlFor="ab-sim-title">
        <input
          id="ab-sim-title"
          type="text"
          placeholder={simPackage === 'auto' ? '留空则按通知内容自动识别来源' : simPackage === 'bank' ? '留空则按通知内容自动识别银行' : (DEFAULT_TITLES[simPackage] ?? '')}
          value={simTitle}
          onChange={(event) => { setSimTitle(event.target.value); setSimPreview(undefined) }}
        />
      </Row>
      <div className="ab-field">
        <label htmlFor="ab-sim-text" className="mu sm">消费通知文本</label>
        <textarea
          id="ab-sim-text"
          rows={3}
          placeholder="例如：微信支付已支付¥28.50，收款方：瑞幸咖啡"
          value={simText}
          onChange={(event) => { setSimText(event.target.value); setSimPreview(undefined); setSimMessage('') }}
        />
      </div>
      <div className="do-row">
        <Button disabled={simBusy} onClick={previewSimulation}>预览解析</Button>
        <Button kind="pri" disabled={simBusy} onClick={() => void runSimulation()}>{simBusy ? '处理中…' : '模拟入账'}</Button>
      </div>
      {simMessage && <p className="msg" role="status">{simMessage}</p>}
      {simPreview && (
        <div className="ab-preview" aria-label="解析预览">
          <div className="ab-preview-head">
            <b>{simPreview.merchant || simPreview.rawSummary}</b>
            <span className={`num ${simPreview.type === 'income' ? 'in' : ''}`}>
              {simPreview.type === 'income' ? '+' : '-'}{yuan(simPreview.amountCents)}
            </span>
          </div>
          <p className="mu sm">
            {platformLabel(simPreview.platform)} · {simPreview.accountName} · {simPreview.categoryName || '未匹配分类'} · {simPreview.date} {simPreview.time} · 置信度{simPreview.confidence === 'high' ? '高' : '中'}
          </p>
        </div>
      )}
    </Card>

    <Card title="最近自动入账">
      {recentBatches.length > 0 && (
        <div className="ab-batches">
          {recentBatches.map((batch) => (
            <Row
              key={batch.batchId}
              title={`自动入账批次 · ${qty(batch.count, '笔')}`}
              hint={dayLabel(toISO(new Date(batch.createdAt)))}
            >
              <Button small onClick={() => void revertBatch(batch.batchId)}>撤销批次</Button>
            </Row>
          ))}
        </div>
      )}
      {recentAutoTx.length > 0 ? (
        <div className="rows ab-recent-rows">
          {recentAutoTx.map((item) => <TxRow key={item.id} item={item} dated />)}
        </div>
      ) : (
        <p className="mu ab-empty">还没有自动入账的记录</p>
      )}
    </Card>
  </>
}
