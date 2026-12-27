import { App } from '@capacitor/app'
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { isNativeAndroid } from './nativeAndroid'

interface ExternalBrowserPlugin {
  open(options: { url: string }): Promise<void>
}

export interface DownloadProgressEvent {
  receivedBytes: number
  totalBytes: number
  percent: number | null
}

export interface AppUpdateNativePlugin {
  downloadApk(options: { url: string; fileName?: string; sha256?: string }): Promise<{ filePath: string; size: number; sha256: string }>
  cancelDownload(): Promise<void>
  canInstallPackages(): Promise<{ granted: boolean }>
  openInstallPermissionSettings(): Promise<void>
  installApk(options: { filePath: string }): Promise<{ status: 'installer-launched' | 'permission-required' }>
  addListener(event: 'downloadProgress', listener: (event: DownloadProgressEvent) => void): Promise<PluginListenerHandle>
}

const ExternalBrowser = registerPlugin<ExternalBrowserPlugin>('ExternalBrowser')
const AppUpdateNative = registerPlugin<AppUpdateNativePlugin>('AppUpdate')

const STORAGE_KEY = 'rishi-app-update'
export const AUTO_CHECK_INTERVAL_MS = 12 * 60 * 60 * 1000
const FETCH_TIMEOUT_MS = 10_000

export const DEFAULT_GITHUB_REPO =
  (typeof __GITHUB_REPO__ !== 'undefined' && __GITHUB_REPO__.trim()) || 'arrry-07/rishi-ledger'
export const BUILD_APP_VERSION =
  (typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__.trim()) || '0.0.0'

export type UpdateImportance = 'major' | 'minor' | 'patch'

export interface ParsedVersion {
  major: number
  minor: number
  patch: number
  prerelease: string[]
  normalized: string
}

export interface ReleaseAsset {
  name: string
  downloadUrl: string
  size: number
}

export interface ReleaseInfo {
  tagName: string
  version: string
  name: string
  body: string
  htmlUrl: string
  publishedAt: string | null
  prerelease: boolean
  apk: ReleaseAsset | null
  checksumAsset: ReleaseAsset | null
}

export type InAppInstallOutcome =
  | { status: 'installer-launched'; filePath: string }
  | { status: 'permission-required'; filePath: string }
  | { status: 'web-downloaded'; fileName: string }
  | { status: 'cancelled' }

export type UpdateCheckResult =
  | {
      status: 'update-available'
      currentVersion: string
      currentBuild: string | null
      latest: ReleaseInfo
      releasesUrl: string
      checkedAt: number
      importance: UpdateImportance
      isMajor: boolean
    }
  | {
      status: 'up-to-date'
      currentVersion: string
      currentBuild: string | null
      latest: ReleaseInfo
      releasesUrl: string
      checkedAt: number
    }
  | {
      status: 'no-release'
      currentVersion: string
      currentBuild: string | null
      releasesUrl: string
      checkedAt: number
    }
  | {
      status: 'error'
      currentVersion: string
      currentBuild: string | null
      message: string
      releasesUrl: string
      checkedAt: number
    }

export interface StoredUpdateState {
  lastCheckedAt?: number
  dismissedVersion?: string
  pushedMajorVersion?: string
  /** 上次用户已确认看到的当前应用版本；用于检测「刚完成更新后首次打开首页」的 What's New 提醒。 */
  lastSeenVersion?: string
  /** 12 小时节流期内缓存的最近一次 Release 信息，避免重启/刷新后丢失提醒。 */
  cachedLatest?: ReleaseInfo | null
  cachedReleasesUrl?: string
}

export interface PostUpdateNotice {
  previousVersion: string
  currentVersion: string
  release: ReleaseInfo | null
}

interface GitHubAssetPayload {
  name?: unknown
  browser_download_url?: unknown
  size?: unknown
}

interface GitHubReleasePayload {
  tag_name?: unknown
  name?: unknown
  body?: unknown
  html_url?: unknown
  published_at?: unknown
  draft?: unknown
  prerelease?: unknown
  assets?: unknown
}

interface AppUpdateGlobals {
  __RISHI_APP_UPDATE_NATIVE__?: AppUpdateNativePlugin
}

function injectedNativePlugin(): AppUpdateNativePlugin | undefined {
  return (globalThis as AppUpdateGlobals).__RISHI_APP_UPDATE_NATIVE__
}

function nativePlugin(): AppUpdateNativePlugin {
  return injectedNativePlugin() ?? AppUpdateNative
}

export function canUseInAppNativeInstaller(): boolean {
  return isNativeAndroid() || Boolean(injectedNativePlugin())
}

export function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^v/i, '')
}

export function parseVersion(raw: string): ParsedVersion | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(raw.trim())
  if (!match) return null
  const major = Number(match[1])
  const minor = Number(match[2])
  const patch = Number(match[3])
  const prerelease = match[4] ? match[4].split('.') : []
  return {
    major,
    minor,
    patch,
    prerelease,
    normalized: `${major}.${minor}.${patch}${prerelease.length ? `-${prerelease.join('.')}` : ''}`
  }
}

/** 比较两个语义化版本：a > b 返回 1，a < b 返回 -1，相等返回 0。 */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a)
  const pb = parseVersion(b)
  if (!pa || !pb) return normalizeVersion(a).localeCompare(normalizeVersion(b))
  for (const field of ['major', 'minor', 'patch'] as const) {
    if (pa[field] !== pb[field]) return pa[field] > pb[field] ? 1 : -1
  }
  if (pa.prerelease.length === 0 && pb.prerelease.length === 0) return 0
  if (pa.prerelease.length === 0) return 1
  if (pb.prerelease.length === 0) return -1
  const len = Math.max(pa.prerelease.length, pb.prerelease.length)
  for (let i = 0; i < len; i += 1) {
    const segA = pa.prerelease[i]
    const segB = pb.prerelease[i]
    if (segA === undefined) return -1
    if (segB === undefined) return 1
    if (segA === segB) continue
    const numA = /^\d+$/.test(segA) ? Number(segA) : null
    const numB = /^\d+$/.test(segB) ? Number(segB) : null
    if (numA !== null && numB !== null) return numA > numB ? 1 : -1
    if (numA !== null) return -1
    if (numB !== null) return 1
    return segA > segB ? 1 : -1
  }
  return 0
}

export function isNewerVersion(candidate: string, current: string): boolean {
  return compareVersions(candidate, current) > 0
}

export function classifyUpdateImportance(candidate: string, current: string, releaseBody = ''): UpdateImportance {
  if (/【重大更新】|\[重大更新\]|\[MAJOR\]|重大更新/i.test(releaseBody)) return 'major'
  const candidateVersion = parseVersion(candidate)
  const currentVersion = parseVersion(current)
  if (!candidateVersion || !currentVersion) return 'patch'
  if (candidateVersion.major > currentVersion.major) return 'major'
  if (currentVersion.major === 0 && candidateVersion.major === 0 && candidateVersion.minor > currentVersion.minor) return 'major'
  if (candidateVersion.minor > currentVersion.minor) return 'minor'
  return 'patch'
}

export function isMajorUpdate(candidate: string, current: string, releaseBody = ''): boolean {
  return isNewerVersion(candidate, current) && classifyUpdateImportance(candidate, current, releaseBody) === 'major'
}

export function releasesPageUrl(repo = DEFAULT_GITHUB_REPO): string {
  return `https://github.com/${repo}/releases`
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function parseReleaseAssets(assets: unknown): ReleaseAsset[] {
  if (!Array.isArray(assets)) return []
  return assets
    .map((item): ReleaseAsset | null => {
      if (!item || typeof item !== 'object') return null
      const entry = item as GitHubAssetPayload
      const name = typeof entry.name === 'string' ? entry.name.trim() : ''
      const downloadUrl = typeof entry.browser_download_url === 'string' ? entry.browser_download_url.trim() : ''
      const size = typeof entry.size === 'number' && Number.isFinite(entry.size) ? entry.size : 0
      if (!name || !/^https:\/\//i.test(downloadUrl)) return null
      return { name, downloadUrl, size }
    })
    .filter((item): item is ReleaseAsset => item !== null)
}

export function pickApkAsset(assets: unknown): ReleaseAsset | null {
  const valid = parseReleaseAssets(assets).filter((item) => /\.apk$/i.test(item.name))
  if (!valid.length) return null
  return valid.find((item) => /rishi/i.test(item.name) && !/debug/i.test(item.name)) ?? valid[0]
}

function pickChecksumAsset(assets: unknown): ReleaseAsset | null {
  return parseReleaseAssets(assets).find((item) => /sha256/i.test(item.name) && !/\.apk$/i.test(item.name)) ?? null
}

export function parseGitHubRelease(payload: unknown, repo = DEFAULT_GITHUB_REPO): ReleaseInfo | null {
  if (!payload || typeof payload !== 'object') return null
  const data = payload as GitHubReleasePayload
  if (data.draft === true) return null
  const tagName = typeof data.tag_name === 'string' ? data.tag_name.trim() : ''
  if (!tagName) return null
  const parsed = parseVersion(tagName)
  const version = parsed ? parsed.normalized : normalizeVersion(tagName)
  const htmlUrl = typeof data.html_url === 'string' && /^https:\/\//i.test(data.html_url)
    ? data.html_url
    : `${releasesPageUrl(repo)}/tag/${encodeURIComponent(tagName)}`
  const name = typeof data.name === 'string' && data.name.trim() ? data.name.trim() : tagName
  const body = typeof data.body === 'string' ? data.body.trim() : ''
  const publishedAt = typeof data.published_at === 'string' && data.published_at.trim() ? data.published_at.trim() : null
  return {
    tagName,
    version,
    name,
    body,
    htmlUrl,
    publishedAt,
    prerelease: Boolean(data.prerelease),
    apk: pickApkAsset(data.assets),
    checksumAsset: pickChecksumAsset(data.assets)
  }
}

export interface InstalledAppVersion {
  version: string
  build: string | null
}

export async function getInstalledAppVersion(): Promise<InstalledAppVersion> {
  if (isNativeAndroid()) {
    try {
      const info = await App.getInfo()
      const version = info.version?.trim()
      if (version) return { version: normalizeVersion(version), build: info.build?.trim() || null }
    } catch {
      /* 拿不到原生信息时回退到构建期版本号 */
    }
  }
  return { version: normalizeVersion(BUILD_APP_VERSION), build: null }
}

function readStoredState(): StoredUpdateState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as StoredUpdateState
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeStoredState(patch: Partial<StoredUpdateState>): void {
  try {
    const next = { ...readStoredState(), ...patch }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    /* 隐私模式或存储受限时忽略 */
  }
}

export function shouldAutoCheckUpdate(now = Date.now()): boolean {
  const { lastCheckedAt } = readStoredState()
  return typeof lastCheckedAt !== 'number' || now - lastCheckedAt >= AUTO_CHECK_INTERVAL_MS
}

export function recordUpdateCheck(now = Date.now(), result?: UpdateCheckResult): void {
  const patch: Partial<StoredUpdateState> = { lastCheckedAt: now }
  if (result) {
    if (result.status === 'update-available' || result.status === 'up-to-date') {
      patch.cachedLatest = result.latest
      patch.cachedReleasesUrl = result.releasesUrl
    } else if (result.status === 'no-release') {
      patch.cachedLatest = null
      patch.cachedReleasesUrl = result.releasesUrl
    }
  }
  writeStoredState(patch)
}

/** 读取冷却期内的缓存检查结果并按当前安装版本重新评估，避免刷新后丢失更新提醒。 */
export function getCachedUpdateResult(currentVersion: string, currentBuild: string | null = null): UpdateCheckResult | null {
  const stored = readStoredState()
  if (!stored.cachedLatest || typeof stored.lastCheckedAt !== 'number') return null
  const current = normalizeVersion(currentVersion)
  const latest = stored.cachedLatest
  const releasesUrl = stored.cachedReleasesUrl || releasesPageUrl()
  if (!isNewerVersion(latest.version, current)) {
    return { status: 'up-to-date', currentVersion: current, currentBuild, latest, releasesUrl, checkedAt: stored.lastCheckedAt }
  }
  const importance = classifyUpdateImportance(latest.version, current, latest.body)
  return {
    status: 'update-available',
    currentVersion: current,
    currentBuild,
    latest,
    releasesUrl,
    checkedAt: stored.lastCheckedAt,
    importance,
    isMajor: importance === 'major'
  }
}

export function getLastSeenAppVersion(): string | null {
  const value = readStoredState().lastSeenVersion
  return typeof value === 'string' && value.trim() ? normalizeVersion(value) : null
}

/** 记录当前版本为已确认版本（首次安装时静默落盘，不误弹；更新提醒关闭后调用，避免重复弹出）。 */
export function markAppVersionSeen(version: string): void {
  const normalized = normalizeVersion(version)
  if (!normalized) return
  writeStoredState({ lastSeenVersion: normalized })
}

/**
 * 检测应用是否刚刚从旧版本升级到当前版本：
 * - 全新安装（无 lastSeenVersion）：静默写入当前版本，返回 null（不误弹）；
 * - 版本未变或回退：返回 null（不误弹）；
 * - 真实升级（currentVersion > lastSeenVersion）：返回待展示的升级信息，并清理旧版节流缓存以便刷新最新说明。
 */
export function detectPostUpdateNotice(currentVersion: string): PostUpdateNotice | null {
  const current = normalizeVersion(currentVersion)
  if (!current || current === '0.0.0') return null
  const stored = readStoredState()
  const prev = typeof stored.lastSeenVersion === 'string' && stored.lastSeenVersion.trim()
    ? normalizeVersion(stored.lastSeenVersion)
    : null
  if (!prev) {
    writeStoredState({ lastSeenVersion: current })
    return null
  }
  if (!isNewerVersion(current, prev)) {
    return null
  }
  const matchedCached = stored.cachedLatest && compareVersions(stored.cachedLatest.version, current) === 0
    ? stored.cachedLatest
    : null
  return {
    previousVersion: prev,
    currentVersion: current,
    release: matchedCached
  }
}

export async function fetchReleaseForVersion(
  version: string,
  options: { repo?: string; fetchImpl?: typeof fetch } = {}
): Promise<ReleaseInfo | null> {
  const repo = (options.repo ?? DEFAULT_GITHUB_REPO).trim()
  const normalized = normalizeVersion(version)
  if (!normalized) return null
  const fetchFn = options.fetchImpl ?? fetch
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? globalThis.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : null
  try {
    const response = await fetchFn(`https://api.github.com/repos/${repo}/releases/tags/v${encodeURIComponent(normalized)}`, {
      method: 'GET',
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
      signal: controller?.signal
    })
    if (!response.ok) return null
    return parseGitHubRelease(await response.json(), repo)
  } catch {
    return null
  } finally {
    if (timer !== null) globalThis.clearTimeout(timer)
  }
}

export function getDismissedUpdateVersion(): string | null {
  const value = readStoredState().dismissedVersion
  return typeof value === 'string' && value.trim() ? normalizeVersion(value) : null
}

export function dismissUpdateVersion(version: string): void {
  writeStoredState({ dismissedVersion: normalizeVersion(version) })
}

export function getPushedMajorUpdateVersion(): string | null {
  const value = readStoredState().pushedMajorVersion
  return typeof value === 'string' && value.trim() ? normalizeVersion(value) : null
}

export function hasMajorUpdateBeenPushed(version: string): boolean {
  return getPushedMajorUpdateVersion() === normalizeVersion(version)
}

export function markMajorUpdatePushed(version: string): void {
  writeStoredState({ pushedMajorVersion: normalizeVersion(version) })
}

export function shouldPushMajorUpdateOnHome(result: UpdateCheckResult | null, dismissedVersion: string | null): boolean {
  return result?.status === 'update-available'
    && result.isMajor
    && normalizeVersion(dismissedVersion ?? '') !== normalizeVersion(result.latest.version)
    && !hasMajorUpdateBeenPushed(result.latest.version)
}

export interface CheckUpdateOptions {
  repo?: string
  currentVersion?: string
  currentBuild?: string | null
  fetchImpl?: typeof fetch
  now?: number
  apiUrlOverride?: string
}

export async function checkForAppUpdate(options: CheckUpdateOptions = {}): Promise<UpdateCheckResult> {
  const repo = (options.repo ?? DEFAULT_GITHUB_REPO).trim()
  const releasesUrl = releasesPageUrl(repo)
  const checkedAt = options.now ?? Date.now()
  const installed = options.currentVersion !== undefined
    ? { version: normalizeVersion(options.currentVersion), build: options.currentBuild ?? null }
    : await getInstalledAppVersion()
  const fetchFn = options.fetchImpl ?? fetch
  const endpoint = options.apiUrlOverride ?? `https://api.github.com/repos/${repo}/releases/latest`

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? globalThis.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : null
  try {
    const response = await fetchFn(endpoint, {
      method: 'GET',
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
      signal: controller?.signal
    })
    if (response.status === 404) {
      return { status: 'no-release', currentVersion: installed.version, currentBuild: installed.build, releasesUrl, checkedAt }
    }
    if (response.status === 403 || response.status === 429) {
      return {
        status: 'error',
        currentVersion: installed.version,
        currentBuild: installed.build,
        message: 'GitHub 接口请求过于频繁，请稍后重试。',
        releasesUrl,
        checkedAt
      }
    }
    if (!response.ok) {
      return {
        status: 'error',
        currentVersion: installed.version,
        currentBuild: installed.build,
        message: `检查更新失败（状态码 ${response.status}），请稍后重试。`,
        releasesUrl,
        checkedAt
      }
    }
    const payload: unknown = await response.json()
    const latest = parseGitHubRelease(payload, repo)
    if (!latest) {
      return { status: 'no-release', currentVersion: installed.version, currentBuild: installed.build, releasesUrl, checkedAt }
    }
    if (!isNewerVersion(latest.version, installed.version)) {
      return { status: 'up-to-date', currentVersion: installed.version, currentBuild: installed.build, latest, releasesUrl, checkedAt }
    }
    const importance = classifyUpdateImportance(latest.version, installed.version, latest.body)
    return {
      status: 'update-available',
      currentVersion: installed.version,
      currentBuild: installed.build,
      latest,
      releasesUrl,
      checkedAt,
      importance,
      isMajor: importance === 'major'
    }
  } catch (error) {
    const aborted = error instanceof Error && error.name === 'AbortError'
    return {
      status: 'error',
      currentVersion: installed.version,
      currentBuild: installed.build,
      message: aborted ? '连接 GitHub 超时，请检查网络或代理后重试。' : '无法连接到 GitHub，请检查网络后重试。',
      releasesUrl,
      checkedAt
    }
  } finally {
    if (timer !== null) globalThis.clearTimeout(timer)
  }
}

function normalizedChecksumFileName(fileName: string): string {
  return fileName.trim().replace(/^\*?\s*/, '').replace(/^\.\//, '').replace(/\\/g, '/')
}

export function parseSha256Sums(content: string, fileName: string): string | undefined {
  const target = normalizedChecksumFileName(fileName)
  const targetBase = target.split('/').pop() ?? target
  for (const line of content.split(/\r?\n/)) {
    const standard = /^\s*([a-f\d]{64})\s+[* ](.+?)\s*$/i.exec(line)
    const openssl = /^\s*SHA256\s*\((.+)\)\s*=\s*([a-f\d]{64})\s*$/i.exec(line)
    const hash = standard?.[1] ?? openssl?.[2]
    const listedName = standard?.[2] ?? openssl?.[1]
    if (!hash || !listedName) continue
    const normalizedListed = normalizedChecksumFileName(listedName)
    if (normalizedListed === target || normalizedListed.split('/').pop() === targetBase) return hash.toLowerCase()
  }
  return undefined
}

export async function fetchExpectedApkSha256(release: ReleaseInfo, fetchImpl: typeof fetch = fetch): Promise<string | undefined> {
  if (!release.apk || !release.checksumAsset) return undefined
  try {
    const response = await fetchImpl(release.checksumAsset.downloadUrl, { method: 'GET', cache: 'no-store' })
    if (!response.ok) return undefined
    return parseSha256Sums(await response.text(), release.apk.name)
  } catch {
    return undefined
  }
}

function isCancellationError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const value = error as { code?: unknown; message?: unknown; name?: unknown }
  return value.code === 'CANCELLED' || value.name === 'AbortError' || (typeof value.message === 'string' && /取消|cancel/i.test(value.message))
}

async function downloadForWeb(
  release: ReleaseInfo,
  onProgress: ((progress: DownloadProgressEvent) => void) | undefined,
  signal: AbortSignal | undefined,
  fetchImpl: typeof fetch
): Promise<InAppInstallOutcome> {
  const response = await fetchImpl(release.apk!.downloadUrl, { method: 'GET', cache: 'no-store', signal })
  if (!response.ok) throw new Error(`下载安装包失败（状态码 ${response.status}）`)
  const totalBytes = Number.parseInt(response.headers.get('content-length') ?? '', 10)
  const total = Number.isFinite(totalBytes) && totalBytes > 0 ? totalBytes : 0
  const chunks: BlobPart[] = []
  let receivedBytes = 0
  const report = () => onProgress?.({
    receivedBytes,
    totalBytes: total,
    percent: total > 0 ? Math.min(100, Math.round(receivedBytes * 100 / total)) : null
  })
  if (response.body) {
    const reader = response.body.getReader()
    while (true) {
      const next = await reader.read()
      if (next.done) break
      if (next.value) {
        chunks.push(next.value as unknown as BlobPart)
        receivedBytes += next.value.byteLength
        report()
      }
    }
  } else {
    const bytes = new Uint8Array(await response.arrayBuffer())
    chunks.push(bytes as unknown as BlobPart)
    receivedBytes = bytes.byteLength
    report()
  }
  if (signal?.aborted) return { status: 'cancelled' }
  const blob = new Blob(chunks, { type: 'application/vnd.android.package-archive' })
  const objectUrl = URL.createObjectURL(blob)
  try {
    const anchor = document.createElement('a')
    anchor.href = objectUrl
    anchor.download = release.apk!.name
    anchor.click()
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
  return { status: 'web-downloaded', fileName: release.apk!.name }
}

export async function downloadAndInstallUpdate(
  release: ReleaseInfo,
  options: {
    onProgress?: (progress: DownloadProgressEvent) => void
    signal?: AbortSignal
    fetchImpl?: typeof fetch
  } = {}
): Promise<InAppInstallOutcome> {
  if (!release.apk) throw new Error('当前版本暂未附带可直接下载的 APK 安装包')
  const fetchFn = options.fetchImpl ?? fetch
  if (!canUseInAppNativeInstaller()) {
    try {
      return await downloadForWeb(release, options.onProgress, options.signal, fetchFn)
    } catch (error) {
      if (isCancellationError(error) || options.signal?.aborted) return { status: 'cancelled' }
      throw error
    }
  }

  const plugin = nativePlugin()
  if (options.signal?.aborted) return { status: 'cancelled' }
  let progressHandle: PluginListenerHandle | null = null
  const abortHandler = () => { void plugin.cancelDownload().catch(() => undefined) }
  options.signal?.addEventListener('abort', abortHandler, { once: true })
  try {
    progressHandle = await plugin.addListener('downloadProgress', (progress) => options.onProgress?.(progress))
    const expectedSha256 = await fetchExpectedApkSha256(release, fetchFn)
    if (options.signal?.aborted) {
      await plugin.cancelDownload()
      return { status: 'cancelled' }
    }
    const downloaded = await plugin.downloadApk({
      url: release.apk.downloadUrl,
      fileName: release.apk.name,
      ...(expectedSha256 ? { sha256: expectedSha256 } : {})
    })
    if (options.signal?.aborted) return { status: 'cancelled' }
    const installed = await plugin.installApk({ filePath: downloaded.filePath })
    return { status: installed.status, filePath: downloaded.filePath }
  } catch (error) {
    if (isCancellationError(error) || options.signal?.aborted) return { status: 'cancelled' }
    throw error
  } finally {
    options.signal?.removeEventListener('abort', abortHandler)
    await progressHandle?.remove()
  }
}

export async function installDownloadedApk(filePath: string): Promise<{ status: 'installer-launched' | 'permission-required' }> {
  if (!canUseInAppNativeInstaller()) throw new Error('当前环境不支持应用内安装')
  return nativePlugin().installApk({ filePath })
}

export async function openInstallPermissionSettings(): Promise<void> {
  if (!canUseInAppNativeInstaller()) throw new Error('当前环境不支持应用内安装')
  await nativePlugin().openInstallPermissionSettings()
}

export async function cancelNativeUpdateDownload(): Promise<void> {
  if (!canUseInAppNativeInstaller()) return
  await nativePlugin().cancelDownload()
}

/** 打开外部发布页或 APK 下载链接，保留给已有外部引用。 */
export function openExternalUrl(url: string): void {
  if (!/^https:\/\//i.test(url)) return
  if (isNativeAndroid()) {
    void ExternalBrowser.open({ url }).catch(() => {
      window.open(url, '_blank', 'noopener,noreferrer')
    })
    return
  }
  const opened = window.open(url, '_blank', 'noopener,noreferrer')
  if (opened) return
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.target = '_blank'
  anchor.rel = 'noopener noreferrer'
  anchor.click()
}
