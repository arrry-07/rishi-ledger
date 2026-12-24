import { App } from '@capacitor/app'
import { registerPlugin } from '@capacitor/core'
import { isNativeAndroid } from './nativeAndroid'

interface ExternalBrowserPlugin {
  open(options: { url: string }): Promise<void>
}

const ExternalBrowser = registerPlugin<ExternalBrowserPlugin>('ExternalBrowser')

const STORAGE_KEY = 'rishi-app-update'
export const AUTO_CHECK_INTERVAL_MS = 12 * 60 * 60 * 1000
const FETCH_TIMEOUT_MS = 10_000

export const DEFAULT_GITHUB_REPO =
  (typeof __GITHUB_REPO__ !== 'undefined' && __GITHUB_REPO__.trim()) || 'arrry-07/rishi-ledger'
export const BUILD_APP_VERSION =
  (typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__.trim()) || '0.0.0'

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
}

export interface InstalledAppVersion {
  version: string
  build: string | null
}

export type UpdateCheckResult =
  | {
      status: 'update-available'
      currentVersion: string
      currentBuild: string | null
      latest: ReleaseInfo
      releasesUrl: string
      checkedAt: number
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

interface StoredUpdateState {
  lastCheckedAt?: number
  dismissedVersion?: string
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

export function releasesPageUrl(repo = DEFAULT_GITHUB_REPO): string {
  return `https://github.com/${repo}/releases`
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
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

export function pickApkAsset(assets: unknown): ReleaseAsset | null {
  if (!Array.isArray(assets)) return null
  const valid = assets
    .map((item): ReleaseAsset | null => {
      if (!item || typeof item !== 'object') return null
      const entry = item as GitHubAssetPayload
      const name = typeof entry.name === 'string' ? entry.name.trim() : ''
      const downloadUrl = typeof entry.browser_download_url === 'string' ? entry.browser_download_url.trim() : ''
      const size = typeof entry.size === 'number' && Number.isFinite(entry.size) ? entry.size : 0
      if (!name || !/^https:\/\//i.test(downloadUrl)) return null
      return { name, downloadUrl, size }
    })
    .filter((item): item is ReleaseAsset => item !== null && /\.apk$/i.test(item.name))
  if (!valid.length) return null
  return valid.find((item) => /rishi/i.test(item.name) && !/debug/i.test(item.name)) ?? valid[0]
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
    apk: pickApkAsset(data.assets)
  }
}

export async function getInstalledAppVersion(): Promise<InstalledAppVersion> {
  if (isNativeAndroid()) {
    try {
      const info = await App.getInfo()
      const version = info.version?.trim()
      if (version) {
        return { version: normalizeVersion(version), build: info.build?.trim() || null }
      }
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

export function recordUpdateCheck(now = Date.now()): void {
  writeStoredState({ lastCheckedAt: now })
}

export function getDismissedUpdateVersion(): string | null {
  const value = readStoredState().dismissedVersion
  return typeof value === 'string' && value.trim() ? normalizeVersion(value) : null
}

export function dismissUpdateVersion(version: string): void {
  writeStoredState({ dismissedVersion: normalizeVersion(version) })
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
        message: 'GitHub 接口请求过于频繁，请稍后再试，或直接打开版本发布页查看。',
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
    const status = isNewerVersion(latest.version, installed.version) ? 'update-available' : 'up-to-date'
    return { status, currentVersion: installed.version, currentBuild: installed.build, latest, releasesUrl, checkedAt }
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

/** 打开外部发布页或 APK 下载链接：安卓壳调用系统 Intent 打开浏览器/下载器，网页端新标签打开。 */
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
