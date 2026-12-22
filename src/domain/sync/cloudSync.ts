import { repository as defaultRepository, type LedgerRepository } from '../../db/repository'
import type { LedgerSnapshot, SavingsDeposit, SavingsGoal } from '../types'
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

export const CLOUD_SYNC_META_KEY = 'cloudSync'
export const CLOCK_SKEW_WARN_MS = 5 * 60 * 1000
export const MAX_CONFLICT_RETRIES = 3
export const DEFAULT_DEBOUNCE_MS = 5_000

export type CloudSyncPhase = 'disabled' | 'idle' | 'syncing' | 'offline' | 'error'

export interface CloudSyncConfig {
  enabled: boolean
  syncCode: string
  revision: number | null
  lastSyncedAt: number | null
  pendingUpload: boolean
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
}

export interface CloudSyncClientOptions {
  repository?: LedgerRepository
  fetch?: typeof globalThis.fetch
  endpoint?: string
  now?: () => number
  isOnline?: () => boolean
  debounceMs?: number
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
  if (status === 403) return '初始化口令不正确，无法创建云端账本'
  if (status === 404) return context === 'fetch' ? '云端没有找到这份同步码对应的账本' : '云端账本不存在'
  if (status === 412) return context === 'create' ? '这个同步码已被使用，请改用「接入已有账本」或重新生成' : '云端数据刚刚有更新，重试 3 次后仍冲突，稍后再试'
  if (status === 413) return '账本加密后超过 1.8 MB 上限，无法上传同步，请先导出备份'
  if (status === 428) return '同步请求缺少版本校验头'
  if (status === 503) return '服务器还没配置 SETUP_CODE 密钥'
  return `同步失败（服务器返回 ${status}）`
}

class SyncHttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
    this.name = 'SyncHttpError'
  }
}

export class CloudSyncClient {
  private readonly repo: LedgerRepository
  private readonly fetchFn: typeof globalThis.fetch
  private readonly endpoint: string
  private readonly now: () => number
  private readonly isOnline: () => boolean
  private readonly debounceMs: number

  private config: CloudSyncConfig | null = null
  private credentials: SyncCredentials | null = null
  private inFlight: Promise<CloudSyncState> | null = null
  private rerunNeeded = false
  private suppressChange = false
  private debounceTimer: ReturnType<typeof setTimeout> | null = null
  private unsubRepo: (() => void) | null = null
  private listeners = new Set<(state: CloudSyncState) => void>()

  private state: CloudSyncState = {
    enabled: false,
    phase: 'disabled',
    statusText: '未开启同步',
    syncCode: null,
    revision: null,
    lastSyncedAt: null,
    pendingChanges: false,
    clockSkewMs: null,
    clockSkewWarning: null,
    error: null
  }

  constructor(options: CloudSyncClientOptions = {}) {
    this.repo = options.repository ?? defaultRepository
    this.fetchFn = options.fetch ?? ((input, init) => globalThis.fetch(input, init))
    this.endpoint = options.endpoint ?? '/api/ledger'
    this.now = options.now ?? (() => Date.now())
    this.isOnline = options.isOnline ?? (() => (typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean' ? true : navigator.onLine))
    this.debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS
    this.unsubRepo = this.repo.onChange(() => this.markLocalChange())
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

  private async persistConfig(config: CloudSyncConfig): Promise<void> {
    this.config = config
    await this.repo.setMeta(CLOUD_SYNC_META_KEY, config, { recordUndo: false })
  }

  private clearDebounce(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer)
      this.debounceTimer = null
    }
  }

  private markLocalChange(): void {
    if (this.suppressChange || !this.config?.enabled) return
    const nextConfig: CloudSyncConfig = { ...this.config, pendingUpload: true }
    this.config = nextConfig
    void this.repo.setMeta(CLOUD_SYNC_META_KEY, nextConfig, { recordUndo: false })
    this.setState({ pendingChanges: true, statusText: this.state.phase === 'offline' ? '还没同步（离线）' : '有改动待同步' })
    if (this.inFlight) {
      this.rerunNeeded = true
      return
    }
    this.clearDebounce()
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null
      void this.syncNow()
    }, this.debounceMs)
  }

  private async clearDemoIfLoaded(preserveConfig?: CloudSyncConfig): Promise<void> {
    const demoMode = await this.repo.getMeta<string>('demoMode')
    if (demoMode !== 'loaded') return
    this.suppressChange = true
    try {
      await this.repo.clearLedger({ mode: 'local', automaticDemoCleanup: true })
      if (preserveConfig) await this.persistConfig(preserveConfig)
    } finally {
      this.suppressChange = false
    }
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
    const saved = await this.repo.getMeta<CloudSyncConfig>(CLOUD_SYNC_META_KEY)
    if (!saved?.enabled || !saved.syncCode) {
      this.config = null
      this.credentials = null
      return this.setState({
        enabled: false,
        phase: 'disabled',
        statusText: '未开启同步',
        syncCode: null,
        revision: null,
        lastSyncedAt: null,
        pendingChanges: false,
        error: null
      })
    }
    try {
      this.credentials = await deriveSyncCredentials(saved.syncCode)
      this.config = saved
      this.setState({
        enabled: true,
        phase: saved.pendingUpload ? 'offline' : 'idle',
        statusText: saved.pendingUpload ? '还没同步' : '已连接云同步',
        syncCode: saved.syncCode,
        revision: saved.revision,
        lastSyncedAt: saved.lastSyncedAt,
        pendingChanges: saved.pendingUpload,
        error: null
      })
      return this.syncNow()
    } catch (error) {
      const message = error instanceof Error ? error.message : '同步配置无效'
      return this.setState({ enabled: false, phase: 'error', statusText: message, error: message })
    }
  }

  /** 生成新的 32 字节随机同步码，清理演示数据并首次创建云端账本。 */
  async enableNew(setupCode: string): Promise<CloudSyncState> {
    const trimmedSetup = setupCode.trim()
    if (!trimmedSetup) {
      return this.setState({ phase: 'error', statusText: '请先填写初始化口令', error: '请先填写初始化口令' })
    }
    if (!this.isOnline()) {
      return this.setState({ phase: 'offline', statusText: '还没同步（当前离线）', error: '当前离线，无法创建云端账本' })
    }
    this.clearDebounce()
    try {
      const syncCode = generateSyncCode()
      const credentials = await deriveSyncCredentials(syncCode)
      this.setState({ phase: 'syncing', statusText: '正在开启云同步', error: null })

      await this.clearDemoIfLoaded()
      const local = await this.repo.snapshot()
      const body = await encryptLedgerSnapshot(local, credentials.encryptionKey)
      const response = await this.fetchFn(this.endpoint, {
        method: 'PUT',
        headers: this.authHeaders(credentials.accessToken, {
          'If-None-Match': '*',
          'X-Setup-Code': trimmedSetup,
          'Content-Type': 'application/octet-stream'
        }),
        body: body as BodyInit
      })
      this.updateClockSkew(response)
      if (!response.ok) {
        throw new SyncHttpError(response.status, errorMessageForStatus(response.status, 'create'))
      }
      const revision = parseRevisionEtag(response.headers.get('ETag')) ?? 1
      const now = this.now()
      this.credentials = credentials
      await this.persistConfig({
        enabled: true,
        syncCode,
        revision,
        lastSyncedAt: now,
        pendingUpload: false
      })
      return this.setState({
        enabled: true,
        phase: 'idle',
        statusText: '已开启云同步',
        syncCode,
        revision,
        lastSyncedAt: now,
        pendingChanges: false,
        error: null
      })
    } catch (error) {
      if (error instanceof TypeError) {
        return this.setState({ phase: 'offline', statusText: '还没同步（网络不可用）', error: '连不上服务器，请稍后再试' })
      }
      const message = error instanceof Error ? error.message : '开启云同步失败'
      return this.setState({ phase: 'error', statusText: message, error: message })
    }
  }

  /** 输入已有同步码接入云端账本：先拉取并校验解密，确认无误后再清演示数据并合并。 */
  async connectExisting(rawSyncCode: string): Promise<CloudSyncState> {
    if (!this.isOnline()) {
      return this.setState({ phase: 'offline', statusText: '还没同步（当前离线）', error: '当前离线，无法连接云端账本' })
    }
    this.clearDebounce()
    try {
      const syncCode = normalizeSyncCode(rawSyncCode)
      const credentials = await deriveSyncCredentials(syncCode)
      this.setState({ phase: 'syncing', statusText: '正在连接云端账本', error: null })

      const response = await this.fetchFn(this.endpoint, {
        method: 'GET',
        headers: this.authHeaders(credentials.accessToken)
      })
      this.updateClockSkew(response)
      if (!response.ok) {
        throw new SyncHttpError(response.status, errorMessageForStatus(response.status, 'fetch'))
      }
      const revision = parseRevisionEtag(response.headers.get('ETag'))
      const remoteBytes = new Uint8Array(await response.arrayBuffer())
      const remoteSnapshot = await decryptLedgerSnapshot(remoteBytes, credentials.encryptionKey)

      const newConfig: CloudSyncConfig = {
        enabled: true,
        syncCode,
        revision,
        lastSyncedAt: this.now(),
        pendingUpload: false
      }
      // 远端校验解密成功后才清掉演示数据，避免输错同步码误删本地内容
      await this.clearDemoIfLoaded(newConfig)
      await this.repo.mergeSnapshot(remoteSnapshot, { recordUndo: false })
      this.credentials = credentials
      await this.persistConfig(newConfig)
      this.setState({
        enabled: true,
        phase: 'idle',
        statusText: '已连接并同步',
        syncCode,
        revision,
        lastSyncedAt: newConfig.lastSyncedAt,
        pendingChanges: false,
        error: null
      })

      const localCloud = prepareCloudSnapshot(await this.repo.snapshot())
      if (hasUploadableDiff(remoteSnapshot, localCloud)) {
        return this.syncNow()
      }
      return this.getState()
    } catch (error) {
      if (error instanceof TypeError) {
        return this.setState({ phase: 'offline', statusText: '还没同步（网络不可用）', error: '连不上服务器，请稍后再试' })
      }
      const message = error instanceof Error ? error.message : '连接云端账本失败'
      return this.setState({ phase: 'error', statusText: message, error: message })
    }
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
      result = await this.doSync()
    }
    this.rerunNeeded = false
    return result
  }

  private async doSync(): Promise<CloudSyncState> {
    const config = this.config
    if (!config?.enabled) return this.getState()
    if (!this.isOnline()) {
      return this.setState({ phase: 'offline', statusText: '还没同步（当前离线）', pendingChanges: true, error: null })
    }
    this.setState({ phase: 'syncing', statusText: '正在同步', error: null })

    try {
      const credentials = await this.getCredentials(config.syncCode)
      this.credentials = credentials

      for (let attempt = 1; attempt <= MAX_CONFLICT_RETRIES; attempt += 1) {
        const getRes = await this.fetchFn(this.endpoint, {
          method: 'GET',
          headers: this.authHeaders(credentials.accessToken)
        })
        this.updateClockSkew(getRes)
        if (!getRes.ok) {
          throw new SyncHttpError(getRes.status, errorMessageForStatus(getRes.status, 'fetch'))
        }
        const remoteRevision = parseRevisionEtag(getRes.headers.get('ETag'))
        if (remoteRevision === null) {
          throw new SyncHttpError(500, '服务器缺少版本号，请稍后重试')
        }
        const remoteSnapshot = await decryptLedgerSnapshot(new Uint8Array(await getRes.arrayBuffer()), credentials.encryptionKey)

        // 先将远端合并进本地（单一读写事务，跳过撤销栈且不触发 onChange）
        await this.repo.mergeSnapshot(remoteSnapshot, { recordUndo: false })
        const localAfterMerge = await this.repo.snapshot()
        const localCloud = prepareCloudSnapshot(localAfterMerge)

        if (!hasUploadableDiff(remoteSnapshot, localCloud)) {
          const syncedAt = this.now()
          await this.persistConfig({
            ...this.config!,
            revision: remoteRevision,
            lastSyncedAt: syncedAt,
            pendingUpload: false
          })
          return this.setState({
            phase: 'idle',
            statusText: '已同步',
            revision: remoteRevision,
            lastSyncedAt: syncedAt,
            pendingChanges: false,
            error: null
          })
        }

        const encrypted = await encryptLedgerSnapshot(localAfterMerge, credentials.encryptionKey)
        const putRes = await this.fetchFn(this.endpoint, {
          method: 'PUT',
          headers: this.authHeaders(credentials.accessToken, {
            'If-Match': `"${remoteRevision}"`,
            'Content-Type': 'application/octet-stream'
          }),
          body: encrypted as BodyInit
        })
        this.updateClockSkew(putRes)
        if (putRes.status === 412) {
          if (attempt < MAX_CONFLICT_RETRIES) continue
          throw new SyncHttpError(412, errorMessageForStatus(412, 'update'))
        }
        if (!putRes.ok) {
          throw new SyncHttpError(putRes.status, errorMessageForStatus(putRes.status, 'update'))
        }
        const nextRevision = parseRevisionEtag(putRes.headers.get('ETag')) ?? (remoteRevision + 1)
        const syncedAt = this.now()
        await this.persistConfig({
          ...this.config!,
          revision: nextRevision,
          lastSyncedAt: syncedAt,
          pendingUpload: this.rerunNeeded
        })
        return this.setState({
          phase: 'idle',
          statusText: this.rerunNeeded ? '有改动待同步' : '已同步',
          revision: nextRevision,
          lastSyncedAt: syncedAt,
          pendingChanges: this.rerunNeeded,
          error: null
        })
      }
      throw new SyncHttpError(412, errorMessageForStatus(412, 'update'))
    } catch (error) {
      if (this.config?.enabled) {
        await this.persistConfig({ ...this.config, pendingUpload: true })
      }
      if (error instanceof TypeError) {
        return this.setState({ phase: 'offline', statusText: '还没同步（网络不可用）', pendingChanges: true, error: null })
      }
      if (error instanceof SyncCryptoError) {
        return this.setState({ phase: 'error', statusText: error.message, pendingChanges: true, error: error.message })
      }
      const message = error instanceof Error ? error.message : '同步失败'
      return this.setState({ phase: 'error', statusText: message, pendingChanges: true, error: message })
    }
  }

  async disconnect(): Promise<CloudSyncState> {
    this.clearDebounce()
    this.rerunNeeded = false
    this.config = null
    this.credentials = null
    await this.repo.deleteMeta(CLOUD_SYNC_META_KEY)
    return this.setState({
      enabled: false,
      phase: 'disabled',
      statusText: '未开启同步',
      syncCode: null,
      revision: null,
      lastSyncedAt: null,
      pendingChanges: false,
      clockSkewMs: null,
      clockSkewWarning: null,
      error: null
    })
  }

  /** 「只清这台」：断开云同步并清空本地表（不影响云端）。 */
  async clearLocalAndDisconnect(): Promise<void> {
    this.suppressChange = true
    try {
      await this.repo.clearLedger({
        mode: 'local',
        disconnectSync: async () => { await this.disconnect() }
      })
    } finally {
      this.suppressChange = false
    }
  }

  /** 「云端也清」：保留墓碑清空本地并立刻推送到云端，防止其他设备旧数据复活。 */
  async clearLocalAndCloud(): Promise<CloudSyncState> {
    this.suppressChange = true
    try {
      await this.repo.clearLedger({ mode: 'tombstone' })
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
      const response = await this.fetchFn(this.endpoint, {
        method: 'DELETE',
        headers: this.authHeaders(credentials.accessToken)
      })
      this.updateClockSkew(response)
      if (!response.ok && response.status !== 404) {
        throw new SyncHttpError(response.status, errorMessageForStatus(response.status, 'delete'))
      }
      return this.disconnect()
    } catch (error) {
      if (error instanceof TypeError) {
        return this.setState({ phase: 'offline', statusText: '还没同步（网络不可用）', error: '连不上服务器，请稍后再试' })
      }
      const message = error instanceof Error ? error.message : '删除云端数据失败'
      return this.setState({ phase: 'error', statusText: message, error: message })
    }
  }

  attachLifecycleListeners(): () => void {
    if (typeof window === 'undefined' || typeof document === 'undefined') return () => {}
    const onVisible = () => {
      if (document.visibilityState === 'visible') void this.syncNow()
    }
    const onOnline = () => {
      void this.syncNow()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onOnline)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onOnline)
    }
  }

  dispose(): void {
    this.clearDebounce()
    this.unsubRepo?.()
    this.unsubRepo = null
    this.listeners.clear()
  }
}

export const cloudSync = new CloudSyncClient({ repository: defaultRepository })
