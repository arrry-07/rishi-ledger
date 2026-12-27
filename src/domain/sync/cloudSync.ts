import Dexie from 'dexie'
import { apiUrl } from '../../lib/apiBase'
import { sha256Hex } from './accountProtocol'
import { AccountError, htmlResponseError, type LoginChoice } from './accountTypes'
import { withoutUnchangedDemo } from '../../db/demoSeed'
import { repository as defaultRepository, type ClearLedgerOptions, type LedgerRepository } from '../../db/repository'
import type { AppMetaRecord, LedgerSnapshot, SavingsDeposit, SavingsGoal } from '../types'
import {
  decryptLedgerSnapshot,
  deriveSyncCredentials,
  encryptLedgerSnapshot,
  generateSyncCode,
  normalizeSyncCode,
  prepareCloudSnapshot,
  SyncCryptoError,
  type SyncCredentials
} from './cloudCrypto'
import { mergeLedgers } from './mergeEngine'
import { LedgerRuleError } from '../ledgerRules'
import { API_KEYS_VAULT_KEY, SYNC_OPTIONS_KEY, type SyncOptions } from './ledgerInput'
import { getSyncApiKeysOption, prepareLocalSettingsForCloud } from './settingsSync'

export const CLOUD_SYNC_META_KEY = 'cloudSync'
export const CLOCK_SKEW_WARN_MS = 5 * 60 * 1000
export const MAX_CONFLICT_RETRIES = 3
export const DEFAULT_DEBOUNCE_MS = 1_500
export const SYNC_REQUEST_TIMEOUT_MS = 25_000
const SYNC_CHANNEL_NAME = 'rishi-cloud-sync'
const ACCOUNT_HINT_KEY = 'rishi-account-hint-v1'

function readAccountHint(ledgerId: string): string | null {
  try {
    const raw = globalThis.localStorage?.getItem(ACCOUNT_HINT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { ledgerId?: unknown; username?: unknown }
    return parsed?.ledgerId === ledgerId && typeof parsed.username === 'string' ? parsed.username : null
  } catch {
    return null
  }
}

function writeAccountHint(ledgerId: string, username: string | null): void {
  try {
    if (!username) globalThis.localStorage?.removeItem(ACCOUNT_HINT_KEY)
    else globalThis.localStorage?.setItem(ACCOUNT_HINT_KEY, JSON.stringify({ ledgerId, username }))
  } catch { /* ignore */ }
}

function clearAccountHint(): void {
  try { globalThis.localStorage?.removeItem(ACCOUNT_HINT_KEY) } catch { /* ignore */ }
}

export type CloudSyncPhase = 'disabled' | 'idle' | 'syncing' | 'offline' | 'error'

type ClearConfirmation = Pick<ClearLedgerOptions, 'expectedEpoch' | 'expectedSyncCode'>

export interface CloudSyncConfig {
  enabled: boolean
  syncCode: string
  revision: number | null
  lastSyncedAt: number | null
  pendingUpload: boolean
}

export interface CloudSyncSummary {
  remoteTxCount: number
  remoteJournalCount: number
  pulledCount: number
  uploaded: boolean
  cloudEmpty: boolean
  revision: number
}

export interface CloudSyncState {
  enabled: boolean
  phase: CloudSyncPhase
  statusText: string
  syncCode: string | null
  revision: number | null
  lastSyncedAt: number | null
  pendingChanges: boolean
  clockSkewMs: number | null
  clockSkewWarning: string | null
  error: string | null
  cachedUsername?: string | null
  lastSyncSummary?: CloudSyncSummary | null
}

export interface CloudSyncClientOptions {
  repository?: LedgerRepository
  fetch?: typeof globalThis.fetch
  endpoint?: string
  now?: () => number
  isOnline?: () => boolean
  debounceMs?: number
  timeoutMs?: number
}

function normalizePartial(remote: Partial<LedgerSnapshot>): LedgerSnapshot {
  return {
    accounts: remote.accounts ?? [],
    categories: remote.categories ?? [],
    transactions: remote.transactions ?? [],
    journalEntries: remote.journalEntries ?? [],
    assets: [],
    recurringRules: remote.recurringRules ?? [],
    savingsGoals: remote.savingsGoals ?? [],
    meta: remote.meta ?? []
  }
}

function sortByKey<T>(items: T[], keyOf: (item: T) => string): T[] {
  return [...items].sort((a, b) => keyOf(a).localeCompare(keyOf(b)))
}

function canonicalDeposit(item: SavingsDeposit): SavingsDeposit {
  return { ...item, updatedAt: item.updatedAt ?? 0, deletedAt: item.deletedAt ?? null }
}

function canonicalGoal(goal: SavingsGoal): SavingsGoal {
  return { ...goal, deposits: sortByKey(goal.deposits.map(canonicalDeposit), (item) => item.id) }
}

function canonicalSnapshot(snapshot: LedgerSnapshot): LedgerSnapshot {
  return {
    accounts: sortByKey(snapshot.accounts, (item) => item.id),
    categories: sortByKey(snapshot.categories, (item) => item.id),
    transactions: sortByKey(snapshot.transactions, (item) => item.id),
    journalEntries: sortByKey(snapshot.journalEntries, (item) => item.id),
    assets: [],
    recurringRules: sortByKey(snapshot.recurringRules, (item) => item.id),
    savingsGoals: sortByKey(snapshot.savingsGoals.map(canonicalGoal), (item) => item.id),
    meta: sortByKey(snapshot.meta, (item) => item.key)
  }
}

function hasUploadableDiff(remote: Partial<LedgerSnapshot>, localCloud: LedgerSnapshot): boolean {
  const remoteCloud = prepareCloudSnapshot(normalizePartial(remote))
  const mergedOnRemote = mergeLedgers(remoteCloud, localCloud).snapshot
  return JSON.stringify(canonicalSnapshot(remoteCloud)) !== JSON.stringify(canonicalSnapshot(mergedOnRemote))
}

/** 兼容弱 ETag（W/"3"）：中间的代理压缩响应时可能把强 ETag 改成弱的。发 If-Match 时仍用强格式。 */
export function parseRevisionEtag(etag: string | null): number | null {
  if (!etag) return null
  const match = /^(?:W\/)?"([1-9]\d*)"$/.exec(etag.trim())
  return match ? Number(match[1]) : null
}

function readServerTime(response: Response): number | null {
  const header = response.headers.get('X-Server-Time')
  if (header) {
    const ms = Number(header)
    if (Number.isFinite(ms) && ms > 0) return ms
  }
  const dateHeader = response.headers.get('Date')
  if (dateHeader) {
    const ms = Date.parse(dateHeader)
    if (Number.isFinite(ms) && ms > 0) return ms
  }
  return null
}

function formatClockSkewWarning(skewMs: number): string | null {
  if (Math.abs(skewMs) <= CLOCK_SKEW_WARN_MS) return null
  const minutes = Math.round(Math.abs(skewMs) / 60_000)
  const direction = skewMs > 0 ? '快' : '慢'
  return `本机时间比服务器${direction}约 ${minutes} 分钟（超过 5 分钟可能影响多设备合并），请校准系统时间`
}

function errorMessageForStatus(status: number, context: 'create' | 'fetch' | 'update' | 'delete'): string {
  if (status === 401) return '同步令牌无效'
  if (status === 403) return '开启口令不正确，无法创建云端账本'
  if (status === 404) return context === 'fetch' ? '云端没有找到这份同步码对应的账本' : '云端账本不存在'
  if (status === 412) return context === 'create' ? '这个同步码已被使用，请改选「另一台已经开了」或重新生成' : '云端数据刚刚有更新，重试 3 次后仍冲突，稍后再试'
  if (status === 413) return '账本加密后超过 1.8 MB 上限，无法上传同步，请先导出备份'
  if (status === 428) return '同步请求缺少版本校验头'
  if (status === 503) return '服务器还没配置 SETUP_CODE 密钥'
  return `同步失败（服务器返回 ${status}）`
}

class SyncHttpError extends Error {
  constructor(readonly status: number, message: string, readonly accountError?: AccountError) {
    super(message)
    this.name = 'SyncHttpError'
  }
}

class SyncTimeoutError extends Error {
  constructor() {
    super('连接服务器超时，请检查网络或代理后再试')
    this.name = 'SyncTimeoutError'
  }
}

class SyncNetworkError extends Error {
  constructor() {
    super('连不上服务器，请稍后再试')
    this.name = 'SyncNetworkError'
  }
}

function countActive(items: readonly { deletedAt?: number | null }[] | undefined): number {
  if (!items) return 0
  let count = 0
  for (const item of items) if (!item.deletedAt) count += 1
  return count
}

function activeVersions(items: readonly { id: string; updatedAt?: number; deletedAt?: number | null }[] | undefined): Map<string, number> {
  const map = new Map<string, number>()
  if (items) for (const item of items) if (!item.deletedAt) map.set(item.id, item.updatedAt ?? 0)
  return map
}

function countPulled(
  before: Map<string, number>,
  after: readonly { id: string; updatedAt?: number; deletedAt?: number | null }[] | undefined
): number {
  if (!after) return 0
  let pulled = 0
  for (const item of after) {
    if (item.deletedAt) continue
    const prev = before.get(item.id)
    if (prev === undefined || (item.updatedAt ?? 0) > prev) pulled += 1
  }
  return pulled
}

function buildSummary(
  snapshot: Partial<LedgerSnapshot>,
  revision: number,
  pulledCount: number,
  uploaded: boolean
): CloudSyncSummary {
  const remoteTxCount = countActive(snapshot.transactions)
  const remoteJournalCount = countActive(snapshot.journalEntries)
  return {
    remoteTxCount,
    remoteJournalCount,
    pulledCount,
    uploaded,
    cloudEmpty: remoteTxCount === 0 && remoteJournalCount === 0,
    revision
  }
}

const DISABLED_STATE: CloudSyncState = {
  enabled: false,
  phase: 'disabled',
  statusText: '未开启同步',
  syncCode: null,
  revision: null,
  lastSyncedAt: null,
  pendingChanges: false,
  clockSkewMs: null,
  clockSkewWarning: null,
  error: null,
  cachedUsername: null,
  lastSyncSummary: null
}

export class CloudSyncClient {
  private readonly repo: LedgerRepository
  private readonly fetchFn: typeof globalThis.fetch
  private readonly endpoint: string
  private readonly now: () => number
  private readonly isOnline: () => boolean
  private readonly debounceMs: number
  private readonly timeoutMs: number

  private config: CloudSyncConfig | null = null
  private credentials: SyncCredentials | null = null
  private inFlight: Promise<CloudSyncState> | null = null
  private initPromise: Promise<CloudSyncState> | null = null
  private localInitPromise: Promise<CloudSyncState> | null = null
  private rerunNeeded = false
  private suppressChange = false
  private debounceTimer: ReturnType<typeof setTimeout> | null = null
  private unsubRepo: (() => void) | null = null
  private unsubReset: (() => void) | null = null
  private channel: BroadcastChannel | null = null
  private listeners = new Set<(state: CloudSyncState) => void>()

  private state = DISABLED_STATE

  constructor(options: CloudSyncClientOptions = {}) {
    this.repo = options.repository ?? defaultRepository
    this.fetchFn = options.fetch ?? ((input, init) => globalThis.fetch(input, init))
    this.endpoint = options.endpoint ?? apiUrl('/api/ledger')
    this.now = options.now ?? (() => Date.now())
    this.isOnline = options.isOnline ?? (() => (typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean' ? true : navigator.onLine))
    this.debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS
    this.timeoutMs = options.timeoutMs ?? SYNC_REQUEST_TIMEOUT_MS
    this.unsubRepo = this.repo.onChange(() => this.markLocalChange())
    this.unsubReset = this.repo.onReset(() => this.forgetLocalConnection())
  }

  private broadcastChange(): void {
    if (typeof BroadcastChannel === 'undefined') return
    try {
      const ch = this.channel ?? new BroadcastChannel(SYNC_CHANNEL_NAME)
      ch.postMessage('changed')
      if (!this.channel) ch.close()
    } catch { /* ignore */ }
  }

  private fetchLedger(init: RequestInit): Promise<Response>
  private fetchLedger<T>(init: RequestInit, consume: (response: Response, signal: AbortSignal) => Promise<T>): Promise<T>
  private async fetchLedger<T>(init: RequestInit, consume?: (response: Response, signal: AbortSignal) => Promise<T>): Promise<Response | T> {
    const controller = new AbortController()
    let timedOut = false
    let response: Response | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        timedOut = true
        reject(new SyncTimeoutError())
        controller.abort()
        void response?.body?.cancel().catch(() => undefined)
      }, this.timeoutMs)
    })
    const work = (async () => {
      response = await this.fetchFn(this.endpoint, {
        ...init,
        cache: 'no-store',
        redirect: 'error',
        signal: controller.signal
      })
      return consume ? await consume(response, controller.signal) : response
    })()
    try {
      return await Promise.race([work, timeout])
    } catch (error) {
      if (timedOut || error instanceof SyncTimeoutError || (error instanceof DOMException && error.name === 'AbortError')) throw new SyncTimeoutError()
      if (error instanceof TypeError) throw new SyncNetworkError()
      throw error
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
  }

  private async readResponseBytes(response: Response, signal: AbortSignal): Promise<Uint8Array> {
    const reader = response.body?.getReader()
    if (!reader) return new Uint8Array()
    const cancel = () => {
      void reader.cancel().catch(() => undefined)
    }
    signal.addEventListener('abort', cancel, { once: true })
    if (signal.aborted) cancel()
    const chunks: Uint8Array[] = []
    let total = 0
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (!value?.byteLength) continue
        chunks.push(value)
        total += value.byteLength
      }
    } finally {
      signal.removeEventListener('abort', cancel)
      reader.releaseLock()
    }
    const merged = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) {
      merged.set(chunk, offset)
      offset += chunk.byteLength
    }
    return merged
  }

  private async readResponseText(response: Response, signal: AbortSignal): Promise<string> {
    return new TextDecoder().decode(await this.readResponseBytes(response, signal))
  }

  private async checkApiResponse(
    response: Response,
    context: 'create' | 'fetch' | 'update' | 'delete',
    signal: AbortSignal
  ): Promise<void> {
    if (response.status === 404 && context === 'create') {
      throw new SyncHttpError(404, '当前地址没有可用的云同步接口', new AccountError('api_unavailable'))
    }
    const contentType = response.headers.get('Content-Type') ?? ''
    const maybeHtml = response.status === 200 || response.status === 404 || response.status === 405 || response.status >= 500
    if (/^text\/html\b/i.test(contentType)) {
      const pageError = htmlResponseError(response)
      if (pageError) {
        const message = pageError.code === 'api_unavailable' ? '当前地址没有可用的云同步接口' : `同步失败（${pageError.detail}）`
        throw new SyncHttpError(response.status, message, pageError)
      }
    }
    if (response.status === 404 && context !== 'delete' && /json/i.test(contentType)) {
      const text = await this.readResponseText(response.clone(), signal).catch(() => '')
      try {
        const body = JSON.parse(text) as { error?: unknown }
        if (body && body.error !== 'not_found') {
          throw new SyncHttpError(404, '当前地址没有可用的云同步接口，请使用线上地址或正式安装包', new AccountError('api_unavailable'))
        }
      } catch (err) {
        if (err instanceof SyncHttpError) throw err
      }
    } else if (maybeHtml && response.ok && context !== 'fetch') {
      const text = await this.readResponseText(response.clone(), signal).catch(() => '')
      const pageError = htmlResponseError(response, text)
      if (pageError) {
        const message = pageError.code === 'api_unavailable' ? '当前地址没有可用的云同步接口' : `同步失败（${pageError.detail}）`
        throw new SyncHttpError(response.status, message, pageError)
      }
    }
  }

  async whenReady(): Promise<void> {
    if (this.config) return
    await this.startLocalInit().catch(() => undefined)
  }

  async rememberUsername(syncCode: string, username: string | null): Promise<void> {
    if (!this.config || this.config.syncCode !== syncCode) return
    const creds = await this.getCredentials(syncCode)
    const ledgerId = await sha256Hex(creds.accessToken)
    writeAccountHint(ledgerId, username)
    if (this.state.cachedUsername !== username) {
      this.setState({ cachedUsername: username })
    }
  }

  async refreshConnectionFromStorage(): Promise<CloudSyncState> {
    if (this.inFlight) return this.getState()
    const saved = await this.repo.getMeta<CloudSyncConfig>(CLOUD_SYNC_META_KEY)
    if (!saved?.enabled || !saved.syncCode) {
      if (this.config) return this.forgetConnection(this.config.syncCode)
      return this.getState()
    }
    if (this.config?.syncCode === saved.syncCode) {
      this.config = saved
      return this.setState({
        enabled: true,
        revision: saved.revision,
        lastSyncedAt: saved.lastSyncedAt,
        pendingChanges: saved.pendingUpload
      })
    }
    try {
      const credentials = await deriveSyncCredentials(saved.syncCode)
      const ledgerId = await sha256Hex(credentials.accessToken)
      this.credentials = credentials
      this.config = saved
      return this.setState({
        enabled: true,
        phase: saved.pendingUpload ? 'offline' : 'idle',
        statusText: saved.pendingUpload ? '还没同步' : '已连接云同步',
        syncCode: saved.syncCode,
        revision: saved.revision,
        lastSyncedAt: saved.lastSyncedAt,
        pendingChanges: saved.pendingUpload,
        cachedUsername: readAccountHint(ledgerId),
        error: null
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : '同步配置无效'
      return this.setState({ enabled: false, phase: 'error', statusText: message, error: message })
    }
  }

  async resetCorruptConnection(): Promise<CloudSyncState> {
    const saved = await this.repo.getMeta<CloudSyncConfig>(CLOUD_SYNC_META_KEY)
    if (saved?.syncCode) {
      await this.repo.updateCloudConnection(saved.syncCode)
    }
    this.clearDebounce()
    this.rerunNeeded = false
    this.config = null
    this.credentials = null
    clearAccountHint()
    this.broadcastChange()
    return this.setState(DISABLED_STATE)
  }

  localEpoch(): Promise<string> {
    return this.repo.localEpoch()
  }

  async ensureEpoch(expectedEpoch: string): Promise<void> {
    if (await this.repo.localEpoch() === expectedEpoch) return
    const saved = await this.repo.getMeta<CloudSyncConfig>(CLOUD_SYNC_META_KEY)
    if (!saved && this.config) this.forgetConnection(this.config.syncCode)
    else if (!this.config) this.setState(DISABLED_STATE)
    throw new AccountError('connection_changed')
  }

  getState(): CloudSyncState {
    return { ...this.state }
  }

  subscribe(listener: (state: CloudSyncState) => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private setState(patch: Partial<CloudSyncState>): CloudSyncState {
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) listener(this.getState())
    return this.getState()
  }

  private updateClockSkew(response: Response): void {
    const serverMs = readServerTime(response)
    if (serverMs === null) return
    const skewMs = this.now() - serverMs
    this.setState({ clockSkewMs: skewMs, clockSkewWarning: formatClockSkewWarning(skewMs) })
  }

  private async isCurrent(code: string, expectedEpoch?: string): Promise<boolean> {
    const saved = await this.repo.getMeta<CloudSyncConfig>(CLOUD_SYNC_META_KEY)
    if (this.config?.syncCode !== code || saved?.syncCode !== code) return false
    if (expectedEpoch !== undefined && await this.repo.localEpoch() !== expectedEpoch) return false
    return true
  }

  private async abortStaleSync(code: string): Promise<CloudSyncState> {
    const saved = await this.repo.getMeta<CloudSyncConfig>(CLOUD_SYNC_META_KEY)
    if (this.config?.syncCode !== code || saved?.syncCode !== code) {
      return this.forgetConnection(code)
    }
    this.rerunNeeded = false
    this.config = saved
    return this.setState({
      enabled: true,
      phase: 'idle',
      statusText: saved.pendingUpload ? '有改动待同步' : '同步未完成，请重试',
      syncCode: saved.syncCode,
      revision: saved.revision,
      lastSyncedAt: saved.lastSyncedAt,
      pendingChanges: saved.pendingUpload,
      error: null
    })
  }

  private async resolveStaleSync(
    code: string,
    expectedEpoch: string
  ): Promise<{ action: 'retry'; epoch: string } | { action: 'stop'; state: CloudSyncState }> {
    const saved = await this.repo.getMeta<CloudSyncConfig>(CLOUD_SYNC_META_KEY)
    if (this.config?.syncCode !== code || saved?.syncCode !== code) {
      return { action: 'stop', state: this.forgetConnection(code) }
    }
    const currentEpoch = await this.repo.localEpoch()
    if (currentEpoch !== expectedEpoch) {
      this.config = saved
      return { action: 'retry', epoch: currentEpoch }
    }
    return { action: 'stop', state: await this.abortStaleSync(code) }
  }

  private abortEpochRetryExhausted(): CloudSyncState {
    this.rerunNeeded = false
    return this.setState({
      phase: 'error',
      statusText: '同步未完成，请重试',
      pendingChanges: true,
      error: '同步期间本机状态多次变化，请稍后重试'
    })
  }

  private async persistConfig(config: CloudSyncConfig, expectedEpoch?: string): Promise<boolean> {
    if (this.config?.syncCode !== config.syncCode) return false
    if (!await this.repo.updateCloudConnection(config.syncCode, config, expectedEpoch)) return false
    if (this.config?.syncCode !== config.syncCode) return false
    this.config = config
    return true
  }

  private clearDebounce(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer)
      this.debounceTimer = null
    }
  }

  private markLocalChange(): void {
    if (this.suppressChange) return
    if (!this.config) {
      void this.schedule()
      return
    }
    if (!this.config.enabled) return
    const nextConfig: CloudSyncConfig = { ...this.config, pendingUpload: true }
    this.config = nextConfig
    void this.repo.updateCloudConnection(nextConfig.syncCode, nextConfig).then((saved) => {
      if (!saved) this.forgetConnection(nextConfig.syncCode)
    })
    this.setState({ pendingChanges: true, statusText: this.state.phase === 'offline' ? '还没同步（离线）' : '有改动待同步' })
    if (this.inFlight) {
      this.rerunNeeded = true
      return
    }
    this.clearDebounce()
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null
      void this.syncNow().catch(() => undefined)
    }, this.debounceMs)
  }

  /** 在不触发仓库 onChange 的直写（如自动记账后台补分类）完成后，持久化 pendingUpload 并调度防抖同步。 */
  async schedule(expectedEpoch?: string): Promise<void> {
    if (this.suppressChange) return
    if (expectedEpoch !== undefined && await this.repo.localEpoch() !== expectedEpoch) return
    const known = this.config
    const active = known ?? await this.repo.getMeta<CloudSyncConfig>(CLOUD_SYNC_META_KEY)
    if (!active?.enabled || !active.syncCode) return
    if (expectedEpoch !== undefined && await this.repo.localEpoch() !== expectedEpoch) return
    const nextConfig: CloudSyncConfig = { ...active, pendingUpload: true }
    if (!await this.repo.updateCloudConnection(nextConfig.syncCode, nextConfig, expectedEpoch)) {
      if (known && !await this.repo.getMeta<CloudSyncConfig>(CLOUD_SYNC_META_KEY)) {
        this.forgetConnection(nextConfig.syncCode)
      }
      return
    }
    if (this.config && this.config.syncCode !== nextConfig.syncCode) return
    const mergedConfig: CloudSyncConfig = {
      ...nextConfig,
      revision: Math.max(this.config?.revision ?? 0, nextConfig.revision ?? 0) || null
    }
    this.config = mergedConfig
    this.setState({
      enabled: true,
      syncCode: mergedConfig.syncCode,
      revision: mergedConfig.revision,
      lastSyncedAt: mergedConfig.lastSyncedAt,
      pendingChanges: true,
      statusText: this.state.phase === 'offline' ? '还没同步（离线）' : '有改动待同步'
    })
    if (this.inFlight) {
      this.rerunNeeded = true
      return
    }
    this.clearDebounce()
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null
      void this.syncNow().catch(() => undefined)
    }, this.debounceMs)
  }

  private async commitConnection(
    config: CloudSyncConfig,
    credentials: SyncCredentials,
    remote?: Partial<LedgerSnapshot>,
    login?: 'check' | LoginChoice,
    expectedEpoch?: string,
    uploadedVault?: AppMetaRecord
  ) {
    const ledgerId = await sha256Hex(credentials.accessToken)
    const local = await this.repo.commitCloudConnection(
      { key: CLOUD_SYNC_META_KEY, value: config, updatedAt: this.now() },
      remote,
      { ledgerId, login, expectedEpoch, secretsVaultKey: credentials.secretsVaultKey, uploadedVault }
    )
    this.credentials = credentials
    this.config = config
    this.broadcastChange()
    return prepareCloudSnapshot(local)
  }

  private async getCredentials(syncCode: string): Promise<SyncCredentials> {
    if (this.credentials && this.config?.syncCode === syncCode) return this.credentials
    return deriveSyncCredentials(syncCode)
  }

  private authHeaders(accessToken: string, extra?: Record<string, string>): Headers {
    return new Headers({
      Authorization: `Bearer ${accessToken}`,
      ...extra
    })
  }

  async init(): Promise<CloudSyncState> {
    if (this.initPromise) return this.initPromise
    this.initPromise = (async () => {
      const local = await this.startLocalInit()
      if (!local.enabled) return local
      try {
        return await this.syncNow()
      } catch (error) {
        if (!this.config?.enabled) return this.getState()
        const message = error instanceof Error ? error.message : '同步配置初始化失败'
        return this.setState({ enabled: true, phase: 'error', statusText: message, error: message })
      }
    })().finally(() => {
      this.initPromise = null
    })
    return this.initPromise
  }

  private startLocalInit(): Promise<CloudSyncState> {
    if (!this.localInitPromise) {
      let promise: Promise<CloudSyncState>
      promise = this.runLocalInit().finally(() => {
        if (this.localInitPromise === promise) this.localInitPromise = null
      })
      this.localInitPromise = promise
    }
    return this.localInitPromise
  }

  private async runLocalInit(): Promise<CloudSyncState> {
    try {
      const expectedEpoch = await this.repo.localEpoch()
      const saved = await this.repo.getMeta<CloudSyncConfig>(CLOUD_SYNC_META_KEY)
      if (!saved?.enabled || !saved.syncCode) {
        const alreadyDisabled = !this.state.enabled
          && this.state.phase === 'disabled'
          && this.state.syncCode === null
          && this.state.error === null
          && this.state.statusText === DISABLED_STATE.statusText
        this.config = null
        this.credentials = null
        return alreadyDisabled ? this.getState() : this.setState(DISABLED_STATE)
      }
      const credentials = await deriveSyncCredentials(saved.syncCode)
      const ledgerId = await sha256Hex(credentials.accessToken)
      await this.repo.rememberLedger(saved.syncCode, ledgerId, expectedEpoch)
      const latest = await this.repo.getMeta<CloudSyncConfig>(CLOUD_SYNC_META_KEY)
      if (latest?.syncCode !== saved.syncCode || await this.repo.localEpoch() !== expectedEpoch) {
        return this.config ? this.getState() : this.setState(DISABLED_STATE)
      }
      this.credentials = credentials
      this.config = latest
      this.setState({
        enabled: true,
        phase: latest.pendingUpload ? 'offline' : 'idle',
        statusText: latest.pendingUpload ? '还没同步' : '已连接云同步',
        syncCode: latest.syncCode,
        revision: latest.revision,
        lastSyncedAt: latest.lastSyncedAt,
        pendingChanges: latest.pendingUpload,
        cachedUsername: readAccountHint(ledgerId),
        error: null
      })
      return this.getState()
    } catch (error) {
      const message = error instanceof Error ? error.message : '同步配置无效'
      return this.setState({ enabled: false, phase: 'error', statusText: message, error: message })
    }
  }

  /** 生成新的 32 字节随机同步码，清理演示数据并首次创建云端账本。 */
  async enableNew(setupCode: string, callerEpoch?: string): Promise<CloudSyncState & { httpStatus?: number; connectionChanged?: boolean; accountError?: AccountError }> {
    const trimmedSetup = setupCode.trim()
    if (!trimmedSetup) {
      return this.setState({ phase: 'error', statusText: '请先填写开启口令', error: '请先填写开启口令' })
    }
    if (!this.isOnline()) {
      return this.setState({ phase: 'offline', statusText: '还没同步（当前离线）', error: '当前离线，无法创建云端账本' })
    }
    this.clearDebounce()
    const expectedEpoch = callerEpoch ?? await this.repo.localEpoch()
    try {
      if (callerEpoch !== undefined && await this.repo.localEpoch() !== callerEpoch) {
        throw new AccountError('connection_changed')
      }
      const syncCode = generateSyncCode()
      const credentials = await deriveSyncCredentials(syncCode)
      this.setState({ phase: 'syncing', statusText: '正在开启云同步', error: null })

      const before = withoutUnchangedDemo(await this.repo.snapshot())
      let local = await prepareLocalSettingsForCloud(
        { ...before, meta: before.meta.filter(row => row.key !== API_KEYS_VAULT_KEY) },
        credentials.secretsVaultKey
      )
      if (await this.repo.localEpoch() !== expectedEpoch) {
        throw new AccountError('connection_changed')
      }
      let body = await encryptLedgerSnapshot(local, credentials.encryptionKey)
      if (getSyncApiKeysOption(local) && !(await this.repo.getMeta<SyncOptions>(SYNC_OPTIONS_KEY))?.syncApiKeys) {
        const newest = withoutUnchangedDemo(await this.repo.snapshot())
        local = { ...newest, meta: newest.meta.filter(row => row.key !== API_KEYS_VAULT_KEY) }
        body = await encryptLedgerSnapshot(local, credentials.encryptionKey)
      }
      await this.ensureEpoch(expectedEpoch)
      const revision = await this.fetchLedger({
        method: 'PUT',
        headers: this.authHeaders(credentials.accessToken, {
          'If-None-Match': '*',
          'X-Setup-Code': trimmedSetup,
          'Content-Type': 'application/octet-stream'
        }),
        body: body as BodyInit
      }, async (response, signal) => {
        this.updateClockSkew(response)
        // 注册第一步是建账本。静态站点可能把首页当作 PUT 成功返回，不能据此保存同步码。
        await this.checkApiResponse(response, 'create', signal)
        if (!response.ok) {
          throw new SyncHttpError(response.status, errorMessageForStatus(response.status, 'create'))
        }
        return parseRevisionEtag(response.headers.get('ETag')) ?? 1
      })
      const now = this.now()
      const committed = await this.commitConnection(
        { enabled: true, syncCode, revision, lastSyncedAt: now, pendingUpload: false },
        credentials,
        undefined,
        undefined,
        expectedEpoch,
        local.meta.find(row => row.key === API_KEYS_VAULT_KEY)
      )
      // 首次上传期间仍可记账，有差异立即走正常增量同步。
      if (hasUploadableDiff(local, committed)) {
        this.setState({ enabled: true, syncCode, revision, pendingChanges: true })
        return this.syncNow()
      }
      return this.setState({
        enabled: true,
        phase: 'idle',
        statusText: '已开启云同步',
        syncCode,
        revision,
        lastSyncedAt: now,
        pendingChanges: false,
        error: null,
        lastSyncSummary: buildSummary(local, revision, 0, true)
      })
    } catch (error) {
      if ((error instanceof AccountError && error.code === 'connection_changed') || await this.repo.localEpoch() !== expectedEpoch) {
        const state = this.config ? this.getState() : this.setState(DISABLED_STATE)
        return { ...state, connectionChanged: true }
      }
      if (error instanceof SyncTimeoutError) {
        return this.setState({ phase: 'offline', statusText: '还没同步（连接超时）', error: error.message })
      }
      if (error instanceof SyncNetworkError) {
        return this.setState({ phase: 'offline', statusText: '还没同步（网络不可用）', error: error.message })
      }
      const message = error instanceof Error ? error.message : '开启云同步失败'
      const state = this.setState({ phase: 'error', statusText: message, error: message })
      if (error instanceof SyncCryptoError && error.code === 'crypto_unavailable') {
        return { ...state, accountError: new AccountError('insecure_context') }
      }
      return error instanceof SyncHttpError ? { ...state, httpStatus: error.status, accountError: error.accountError } : state
    }
  }

  /** 输入已有同步码接入云端账本：先拉取并校验解密，确认无误后再清演示数据并合并。 */
  async connectExisting(rawSyncCode: string): Promise<CloudSyncState> {
    if (!this.isOnline()) {
      return this.setState({ phase: 'offline', statusText: '还没同步（当前离线）', error: '当前离线，无法连接云端账本' })
    }
    this.clearDebounce()
    const expectedEpoch = await this.repo.localEpoch()
    try {
      this.setState({ phase: 'syncing', statusText: '正在连接云端账本', error: null })
      return await this.join(rawSyncCode, undefined, expectedEpoch)
    } catch (error) {
      if ((error instanceof AccountError && error.code === 'connection_changed') || await this.repo.localEpoch() !== expectedEpoch) {
        return this.config ? this.getState() : this.setState(DISABLED_STATE)
      }
      if (error instanceof SyncTimeoutError) {
        return this.setState({ phase: 'offline', statusText: '还没同步（连接超时）', error: error.message })
      }
      if (error instanceof SyncNetworkError) {
        return this.setState({ phase: 'offline', statusText: '还没同步（网络不可用）', error: error.message })
      }
      const message = error instanceof Error ? error.message : '连接云端账本失败'
      return this.setState({ phase: 'error', statusText: message, error: message })
    }
  }

  async accountSyncCode(): Promise<string | null> {
    const saved = await this.repo.getMeta<CloudSyncConfig>(CLOUD_SYNC_META_KEY)
    if (saved?.syncCode !== this.config?.syncCode) {
      if (!saved && this.config) this.forgetConnection(this.config.syncCode)
      throw new AccountError(saved ? 'another_ledger' : 'connection_changed')
    }
    return saved?.syncCode ?? null
  }

  async connectAccount(code: string, choice: 'check' | LoginChoice = 'check', expectedEpoch?: string): Promise<CloudSyncState> {
    const epoch = expectedEpoch ?? await this.repo.localEpoch()
    if (expectedEpoch !== undefined) await this.ensureEpoch(expectedEpoch)
    const current = await this.accountSyncCode()
    if (current) {
      if (current !== code) throw new AccountError('another_ledger')
      return this.syncNow()
    }
    // 固定收支依靠 syncing 到 idle 的转换确认今天已拉取云端。
    this.setState({ phase: 'syncing', statusText: '正在连接云端账本', error: null })
    try {
      if (!this.isOnline()) throw new AccountError('offline')
      return await this.join(code, choice, epoch)
    } catch (error) {
      let failure = error
      if (error instanceof SyncTimeoutError) failure = new AccountError('timeout')
      else if (error instanceof SyncNetworkError) failure = new AccountError('offline')
      else if (error instanceof SyncHttpError) {
        if (error.accountError) failure = error.accountError
        else if (error.status === 404) failure = new AccountError('ledger_missing')
        else if (error.status >= 500) failure = new AccountError('server_error', undefined, 'HTTP ' + error.status)
        else failure = new AccountError('sync_failed')
      } else if (error instanceof SyncCryptoError) {
        if (error.code === 'crypto_unavailable') failure = new AccountError('insecure_context')
        else if (!error.code.startsWith('vault_')) failure = new AccountError('decrypt_failed')
      } else if (error instanceof DOMException || error instanceof Dexie.DexieError) {
        failure = new AccountError('storage_error')
      }
      if (!this.config) this.setState(DISABLED_STATE)
      else if (this.state.phase === 'syncing') {
        const code = failure instanceof AccountError ? failure.code : undefined
        const offline = code === 'offline' || code === 'timeout'
        const statusText = code === 'timeout'
          ? '还没同步（连接超时）'
          : code === 'offline' ? '还没同步（网络不可用）' : '连接云端账本失败'
        this.setState({ enabled: true, phase: offline ? 'offline' : 'error', statusText, error: offline ? null : statusText })
      }
      throw failure
    }
  }

  private async join(rawSyncCode: string, login?: 'check' | LoginChoice, expectedEpoch?: string): Promise<CloudSyncState> {
    const epoch = expectedEpoch ?? await this.repo.localEpoch()
    const syncCode = normalizeSyncCode(rawSyncCode)
    const credentials = await deriveSyncCredentials(syncCode)

    const { revision, remoteBytes } = await this.fetchLedger({
      method: 'GET',
      headers: this.authHeaders(credentials.accessToken)
    }, async (response, signal) => {
      this.updateClockSkew(response)
      await this.checkApiResponse(response, 'fetch', signal)
      if (!response.ok) {
        throw new SyncHttpError(response.status, errorMessageForStatus(response.status, 'fetch'))
      }
      return {
        revision: parseRevisionEtag(response.headers.get('ETag')),
        remoteBytes: await this.readResponseBytes(response, signal)
      }
    })
    const remoteSnapshot = await decryptLedgerSnapshot(remoteBytes, credentials.encryptionKey)

    const newConfig: CloudSyncConfig = {
      enabled: true,
      syncCode,
      revision,
      lastSyncedAt: this.now(),
      pendingUpload: false
    }
    const localBefore = await this.repo.snapshot()
    const beforeTx = activeVersions(localBefore.transactions)
    const beforeJournal = activeVersions(localBefore.journalEntries)
    const localCloud = await this.commitConnection(newConfig, credentials, remoteSnapshot, login, epoch)
    const pulledCount = countPulled(beforeTx, remoteSnapshot.transactions) + countPulled(beforeJournal, remoteSnapshot.journalEntries)
    this.setState({
      enabled: true,
      phase: 'idle',
      statusText: '已连接并同步',
      syncCode,
      revision,
      lastSyncedAt: newConfig.lastSyncedAt,
      pendingChanges: false,
      error: null,
      lastSyncSummary: buildSummary(remoteSnapshot, revision ?? 1, pulledCount, false)
    })

    if (hasUploadableDiff(remoteSnapshot, localCloud)) {
      return this.syncNow()
    }
    return this.getState()
  }

  async syncNow(): Promise<CloudSyncState> {
    if (!this.config?.enabled) return this.getState()
    this.clearDebounce()
    if (this.inFlight) {
      this.rerunNeeded = true
      return this.inFlight
    }
    this.inFlight = this.runWithRerun().finally(() => {
      this.inFlight = null
    })
    return this.inFlight
  }

  private async runWithRerun(): Promise<CloudSyncState> {
    let result = await this.doSync()
    while (this.rerunNeeded && this.config?.enabled && result.phase === 'idle') {
      this.rerunNeeded = false
      if (this.debounceMs > 0) {
        await new Promise(resolve => setTimeout(resolve, Math.min(this.debounceMs, 200)))
      }
      if (!this.config?.enabled) return this.getState()
      this.rerunNeeded = false
      result = await this.doSync()
    }
    this.rerunNeeded = false
    return result
  }

  private settleSyncFailure(
    config: CloudSyncConfig,
    error: unknown,
    keepPending: boolean,
    persistenceFailed = false
  ): CloudSyncState {
    if (this.config?.syncCode !== config.syncCode) return this.getState()
    if (persistenceFailed) {
      const message = '同步失败，且未能保存待同步状态，请检查本机存储空间后重试'
      return this.setState({
        enabled: true,
        phase: 'error',
        statusText: message,
        pendingChanges: true,
        error: message
      })
    }
    if (error instanceof SyncTimeoutError) {
      return this.setState({
        enabled: true,
        phase: 'offline',
        statusText: '还没同步（连接超时）',
        pendingChanges: keepPending,
        error: null
      })
    }
    if (error instanceof SyncNetworkError) {
      return this.setState({
        enabled: true,
        phase: 'offline',
        statusText: '还没同步（网络不可用）',
        pendingChanges: keepPending,
        error: null
      })
    }
    const message = error instanceof Error ? error.message : '同步失败'
    return this.setState({
      enabled: true,
      phase: 'error',
      statusText: message,
      pendingChanges: keepPending,
      error: message
    })
  }

  private async doSync(): Promise<CloudSyncState> {
    const config = this.config
    if (!config?.enabled) return this.getState()
    if (!this.isOnline()) {
      return this.setState({ phase: 'offline', statusText: '还没同步（当前离线）', pendingChanges: true, error: null })
    }
    this.setState({ phase: 'syncing', statusText: '正在同步', error: null })
    let expectedEpoch: string | undefined

    try {
      expectedEpoch = await this.repo.localEpoch()
      const credentials = await this.getCredentials(config.syncCode)
      if (!await this.isCurrent(config.syncCode, expectedEpoch)) {
        const res = await this.resolveStaleSync(config.syncCode, expectedEpoch)
        if (res.action === 'stop') return res.state
        expectedEpoch = res.epoch
      }
      this.credentials = credentials

      let conflictAttempts = 0
      let epochRetries = 0
      while (conflictAttempts < MAX_CONFLICT_RETRIES) {
        if (!await this.isCurrent(config.syncCode, expectedEpoch)) {
          const res = await this.resolveStaleSync(config.syncCode, expectedEpoch)
          if (res.action === 'stop') return res.state
          if (epochRetries >= MAX_CONFLICT_RETRIES) return this.abortEpochRetryExhausted()
          epochRetries += 1
          expectedEpoch = res.epoch
          continue
        }
        const { remoteRevision, remoteSnapshot } = await this.fetchLedger({
          method: 'GET',
          headers: this.authHeaders(credentials.accessToken)
        }, async (getRes, signal) => {
          this.updateClockSkew(getRes)
          await this.checkApiResponse(getRes, 'fetch', signal)
          if (!getRes.ok) {
            throw new SyncHttpError(getRes.status, errorMessageForStatus(getRes.status, 'fetch'))
          }
          const remoteRevision = parseRevisionEtag(getRes.headers.get('ETag'))
          if (remoteRevision === null) {
            throw new SyncHttpError(500, '服务器缺少版本号，请稍后重试')
          }
          return {
            remoteRevision,
            remoteSnapshot: await decryptLedgerSnapshot(await this.readResponseBytes(getRes, signal), credentials.encryptionKey)
          }
        })
        const localBefore = await this.repo.snapshot()
        const beforeTx = activeVersions(localBefore.transactions)
        const beforeJournal = activeVersions(localBefore.journalEntries)

        // 先将远端合并进本地（单一读写事务，跳过撤销栈且不触发 onChange）
        const localAfterMerge = await this.repo.mergeSnapshot(remoteSnapshot, {
          recordUndo: false,
          expectedSyncCode: config.syncCode,
          expectedEpoch,
          secretsVaultKey: credentials.secretsVaultKey
        })
        if (!localAfterMerge) {
          const res = await this.resolveStaleSync(config.syncCode, expectedEpoch)
          if (res.action === 'stop') return res.state
          if (epochRetries >= MAX_CONFLICT_RETRIES) return this.abortEpochRetryExhausted()
          epochRetries += 1
          expectedEpoch = res.epoch
          continue
        }
        const pulledCount = countPulled(beforeTx, remoteSnapshot.transactions) + countPulled(beforeJournal, remoteSnapshot.journalEntries)
        const localCloud = prepareCloudSnapshot(localAfterMerge)

        if (!hasUploadableDiff(remoteSnapshot, localCloud)) {
          const syncedAt = this.now()
          if (!await this.persistConfig({
            ...config,
            revision: remoteRevision,
            lastSyncedAt: syncedAt,
            pendingUpload: this.rerunNeeded
          }, expectedEpoch)) {
            const res = await this.resolveStaleSync(config.syncCode, expectedEpoch)
            if (res.action === 'stop') return res.state
            if (epochRetries >= MAX_CONFLICT_RETRIES) return this.abortEpochRetryExhausted()
            epochRetries += 1
            expectedEpoch = res.epoch
            continue
          }
          return this.setState({
            enabled: true,
            phase: 'idle',
            statusText: '已同步',
            revision: remoteRevision,
            lastSyncedAt: syncedAt,
            pendingChanges: false,
            error: null,
            lastSyncSummary: buildSummary(remoteSnapshot, remoteRevision, pulledCount, false)
          })
        }

        const encrypted = await encryptLedgerSnapshot(localAfterMerge, credentials.encryptionKey)
        if (!await this.isCurrent(config.syncCode, expectedEpoch)) {
          const res = await this.resolveStaleSync(config.syncCode, expectedEpoch)
          if (res.action === 'stop') return res.state
          if (epochRetries >= MAX_CONFLICT_RETRIES) return this.abortEpochRetryExhausted()
          epochRetries += 1
          expectedEpoch = res.epoch
          continue
        }
        if (getSyncApiKeysOption(localCloud)
            && !(await this.repo.getMeta<SyncOptions>(SYNC_OPTIONS_KEY))?.syncApiKeys) {
          this.rerunNeeded = true
          return this.setState({ phase: 'idle', statusText: '有改动待同步', pendingChanges: true })
        }
        const nextRevision = await this.fetchLedger({
          method: 'PUT',
          headers: this.authHeaders(credentials.accessToken, {
            'If-Match': `"${remoteRevision}"`,
            'Content-Type': 'application/octet-stream'
          }),
          body: encrypted as BodyInit
        }, async (putRes, signal) => {
          this.updateClockSkew(putRes)
          await this.checkApiResponse(putRes, 'update', signal)
          if (putRes.status === 412) return null
          if (!putRes.ok) {
            throw new SyncHttpError(putRes.status, errorMessageForStatus(putRes.status, 'update'))
          }
          const nextRevision = parseRevisionEtag(putRes.headers.get('ETag'))
          if (nextRevision === null) {
            throw new SyncHttpError(502, '服务器未返回有效版本号，请稍后重试')
          }
          return nextRevision
        })
        if (nextRevision === null) {
          conflictAttempts += 1
          if (conflictAttempts < MAX_CONFLICT_RETRIES) continue
          throw new SyncHttpError(412, errorMessageForStatus(412, 'update'))
        }
        const syncedAt = this.now()
        if (!await this.persistConfig({
          ...config,
          revision: nextRevision,
          lastSyncedAt: syncedAt,
          pendingUpload: this.rerunNeeded
        }, expectedEpoch)) {
          const res = await this.resolveStaleSync(config.syncCode, expectedEpoch)
          if (res.action === 'stop') return res.state
          if (epochRetries >= MAX_CONFLICT_RETRIES) return this.abortEpochRetryExhausted()
          epochRetries += 1
          expectedEpoch = res.epoch
          continue
        }
        return this.setState({
          enabled: true,
          phase: 'idle',
          statusText: this.rerunNeeded ? '有改动待同步' : '已同步',
          revision: nextRevision,
          lastSyncedAt: syncedAt,
          pendingChanges: this.rerunNeeded,
          error: null,
          lastSyncSummary: buildSummary(localCloud, nextRevision, pulledCount, true)
        })
      }
      throw new SyncHttpError(412, errorMessageForStatus(412, 'update'))
    } catch (error) {
      const keepPending = config.pendingUpload || this.rerunNeeded
      if (expectedEpoch !== undefined) {
        try {
          const persisted = await this.persistConfig({ ...config, pendingUpload: keepPending }, expectedEpoch)
          if (!persisted) {
            try {
              return await this.abortStaleSync(config.syncCode)
            } catch (reconcileError) {
              return this.settleSyncFailure(config, reconcileError, keepPending)
            }
          }
        } catch (persistError) {
          return this.settleSyncFailure(config, persistError, keepPending, true)
        }
      }
      return this.settleSyncFailure(config, error, keepPending)
    }
  }

  async disconnect(): Promise<CloudSyncState> {
    const code = this.config?.syncCode
    if (code) await this.repo.updateCloudConnection(code)
    clearAccountHint()
    const next = this.forgetConnection(code)
    this.broadcastChange()
    return next
  }

  async clearLocalOnLogout(): Promise<CloudSyncState> {
    const epoch = await this.repo.localEpoch()
    const code = await this.accountSyncCode()
    clearAccountHint()
    await this.repo.clearLocalForLogout(epoch, code)
    this.broadcastChange()
    return this.getState()
  }

  /** 重置已提交，仅清理本页，保留其他页刚建立的连接。 */
  forgetLocalConnection(): CloudSyncState {
    return this.forgetConnection(this.config?.syncCode)
  }

  private forgetConnection(code?: string): CloudSyncState {
    if (this.config?.syncCode !== code) return this.getState()
    this.clearDebounce()
    this.rerunNeeded = false
    this.config = null
    this.credentials = null
    return this.setState(DISABLED_STATE)
  }

  /** 「只清这台」：断开云同步并清空本地表（不影响云端）。 */
  clearLocalAndDisconnect(options: ClearConfirmation = {}): Promise<void> {
    return this.replaceLocalAndDisconnect('clear', options)
  }

  seedDemoAndDisconnect(options: ClearConfirmation = {}): Promise<void> {
    return this.replaceLocalAndDisconnect('demo', options)
  }

  private async replaceLocalAndDisconnect(action: 'clear' | 'demo', confirmation: ClearConfirmation): Promise<void> {
    const code = this.config?.syncCode
    const { expectedEpoch, expectedSyncCode = code ?? null } = confirmation
    const options = {
      expectedEpoch,
      expectedSyncCode,
      // 事务已经清掉连接，只重置本页内存，避免再次写库影响其他页的新连接。
      disconnectSync: () => { this.forgetConnection(code) }
    }
    this.suppressChange = true
    try {
      if (action === 'demo') await this.repo.seedDemo(true, options)
      else await this.repo.clearLedger({ mode: 'local', ...options })
    } finally {
      this.suppressChange = false
    }
  }

  /** 「云端也清」：保留墓碑清空本地并立刻推送到云端，防止其他设备旧数据复活。 */
  async clearLocalAndCloud({ expectedEpoch, expectedSyncCode }: ClearConfirmation = {}): Promise<CloudSyncState> {
    // 先拉取其他设备已上传的记录，清空时才能给它们也写入墓碑。
    const code = this.config?.syncCode
    const checkConnection = async () => {
      if (!code || (expectedSyncCode !== undefined && code !== expectedSyncCode) || !await this.isCurrent(code)) {
        this.forgetConnection(code)
        throw new LedgerRuleError('stale_epoch')
      }
    }
    const epoch = await this.repo.localEpoch()
    await checkConnection()
    if (expectedEpoch !== undefined && expectedEpoch !== epoch) throw new LedgerRuleError('stale_epoch')
    const pulled = this.isOnline() && (await this.syncNow()).phase === 'idle'
    await checkConnection()
    if (await this.repo.localEpoch() !== epoch) throw new LedgerRuleError('stale_epoch')
    this.suppressChange = true
    try {
      await this.repo.clearLedger({
        mode: 'tombstone', expectedEpoch: epoch, expectedSyncCode: code,
        pendingCloudClearAt: pulled ? undefined : this.now()
      })
    } finally {
      this.suppressChange = false
    }
    return this.syncNow()
  }

  /** 删除云端账本并断开本机同步。 */
  async deleteCloudAndDisconnect(): Promise<CloudSyncState> {
    const config = this.config
    if (!config?.enabled) return this.disconnect()
    if (!this.isOnline()) {
      return this.setState({ phase: 'offline', statusText: '还没同步（当前离线）', error: '当前离线，无法删除云端数据' })
    }
    try {
      const credentials = await this.getCredentials(config.syncCode)
      if (!await this.isCurrent(config.syncCode)) return this.forgetConnection(config.syncCode)
      const headers = this.authHeaders(credentials.accessToken)
      if (config.revision !== null) headers.set('If-Match', `"${config.revision}"`)
      await this.fetchLedger({
        method: 'DELETE',
        headers
      }, async (response, signal) => {
        this.updateClockSkew(response)
        await this.checkApiResponse(response, 'delete', signal)
        if (response.status === 412) {
          throw new SyncHttpError(412, '云端账本刚刚有其他设备更新，请先同步确认后再删除')
        }
        if (!response.ok && response.status !== 404) {
          throw new SyncHttpError(response.status, errorMessageForStatus(response.status, 'delete'))
        }
        return response.status
      })
      await this.repo.updateCloudConnection(config.syncCode)
      const next = this.forgetConnection(config.syncCode)
      this.broadcastChange()
      return next
    } catch (error) {
      if (error instanceof SyncTimeoutError) {
        return this.setState({ phase: 'offline', statusText: '还没同步（连接超时）', error: error.message })
      }
      if (error instanceof SyncNetworkError) {
        return this.setState({ phase: 'offline', statusText: '还没同步（网络不可用）', error: error.message })
      }
      const message = error instanceof Error ? error.message : '删除云端数据失败'
      return this.setState({ phase: 'error', statusText: message, error: message })
    }
  }

  attachLifecycleListeners(): () => void {
    if (typeof window === 'undefined' || typeof document === 'undefined') return () => {}
    const hasActiveFlow = () => Boolean(document.querySelector('[aria-modal="true"], .acct-step'))
    const flushPending = () => {
      if (this.config?.enabled && (this.debounceTimer !== null || this.config.pendingUpload)) {
        void this.syncNow().catch(() => undefined)
      }
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        if (hasActiveFlow()) void this.syncNow().catch(() => undefined)
        else void this.refreshConnectionFromStorage().then(() => this.syncNow()).catch(() => undefined)
      } else if (document.visibilityState === 'hidden') {
        flushPending()
      }
    }
    const onPageHide = () => {
      flushPending()
    }
    const onOnline = () => {
      if (hasActiveFlow()) void this.syncNow().catch(() => undefined)
      else void this.refreshConnectionFromStorage().then(() => this.syncNow()).catch(() => undefined)
    }
    const onChannel = () => {
      if (!hasActiveFlow()) void this.refreshConnectionFromStorage()
    }
    if (typeof BroadcastChannel !== 'undefined' && !this.channel) {
      try {
        this.channel = new BroadcastChannel(SYNC_CHANNEL_NAME)
        this.channel.addEventListener('message', onChannel)
      } catch {
        this.channel = null
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('online', onOnline)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('online', onOnline)
      if (this.channel) {
        this.channel.removeEventListener('message', onChannel)
        this.channel.close()
        this.channel = null
      }
    }
  }

  dispose(): void {
    this.clearDebounce()
    this.unsubRepo?.()
    this.unsubRepo = null
    this.unsubReset?.()
    this.unsubReset = null
    this.listeners.clear()
  }
}

export const cloudSync = new CloudSyncClient({ repository: defaultRepository })
