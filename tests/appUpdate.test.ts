import { afterEach, describe, expect, it, vi } from 'vitest'

const mockIsNativeAndroid = vi.fn(() => false)
const mockGetInfo = vi.fn(async () => ({ version: '0.1.0', build: '100', id: 'dev.rishi.ledger', name: '日拾' }))
const mockOpenExternal = vi.fn(async () => undefined)

vi.mock('@capacitor/app', () => ({
  App: { getInfo: () => mockGetInfo() }
}))
vi.mock('@capacitor/core', () => ({
  registerPlugin: () => ({ open: (...args: unknown[]) => mockOpenExternal(...args) })
}))
vi.mock('../src/lib/nativeAndroid', () => ({
  isNativeAndroid: () => mockIsNativeAndroid()
}))

import {
  AUTO_CHECK_INTERVAL_MS,
  checkForAppUpdate,
  compareVersions,
  dismissUpdateVersion,
  formatBytes,
  getDismissedUpdateVersion,
  getInstalledAppVersion,
  isNewerVersion,
  openExternalUrl,
  parseGitHubRelease,
  pickApkAsset,
  recordUpdateCheck,
  shouldAutoCheckUpdate
} from '../src/lib/appUpdate'
import { computeVersionCode, resolveReleaseMeta } from '../scripts/release-meta.mjs'

function makeStorage() {
  const store = new Map<string, string>()
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value) },
    removeItem: (key: string) => { store.delete(key) }
  }
}

afterEach(() => {
  mockIsNativeAndroid.mockReturnValue(false)
  mockGetInfo.mockClear()
  mockOpenExternal.mockClear()
  vi.unstubAllGlobals()
})

describe('语义化版本比较与发布元信息', () => {
  it('正确比较主/次/修订号与预发布标签', () => {
    expect(compareVersions('v0.2.0', '0.1.0')).toBe(1)
    expect(compareVersions('0.2.0', 'v0.2.0')).toBe(0)
    expect(compareVersions('0.2.0', '0.2.0-rc.1')).toBe(1)
    expect(compareVersions('0.2.0-rc.2', '0.2.0-rc.1')).toBe(1)
    expect(compareVersions('0.1.9', '0.2.0')).toBe(-1)
    expect(isNewerVersion('v0.2.1', '0.2.0')).toBe(true)
    expect(isNewerVersion('0.2.0', '0.2.0')).toBe(false)
  })

  it('release-meta 正确计算 versionCode 并校验 tag 与 package.json 一致', () => {
    expect(computeVersionCode('0.1.0')).toBe(100)
    expect(computeVersionCode('0.2.0')).toBe(200)
    expect(computeVersionCode('1.2.3')).toBe(10203)
    expect(resolveReleaseMeta({ packageVersion: '0.2.0', tag: 'v0.2.0' })).toEqual({
      version: '0.2.0',
      tag: 'v0.2.0',
      versionCode: 200,
      prerelease: false,
      apkFilename: 'rishi-android-v0.2.0.apk'
    })
    expect(resolveReleaseMeta({ packageVersion: '0.2.0-rc.1', tag: 'v0.2.0-rc.1' }).prerelease).toBe(true)
    expect(() => resolveReleaseMeta({ packageVersion: '0.2.0', tag: '0.2.0' })).toThrow(/以 v 开头/)
    expect(() => resolveReleaseMeta({ packageVersion: '0.2.0', tag: 'v0.3.0' })).toThrow(/不一致/)
  })
})

describe('GitHub Release 解析与检查更新', () => {
  it('优先挑选正式 APK 附件并忽略非 https 或非 apk 资产', () => {
    const asset = pickApkAsset([
      { name: 'SHA256SUMS.txt', browser_download_url: 'https://github.com/a/b/releases/download/v0.2.0/SHA256SUMS.txt', size: 120 },
      { name: 'rishi-android-debug.apk', browser_download_url: 'https://github.com/a/b/releases/download/v0.2.0/rishi-android-debug.apk', size: 900 },
      { name: 'rishi-android-v0.2.0.apk', browser_download_url: 'https://github.com/a/b/releases/download/v0.2.0/rishi-android-v0.2.0.apk', size: 14_300_000 }
    ])
    expect(asset).toEqual({
      name: 'rishi-android-v0.2.0.apk',
      downloadUrl: 'https://github.com/a/b/releases/download/v0.2.0/rishi-android-v0.2.0.apk',
      size: 14_300_000
    })
    expect(formatBytes(14_300_000)).toBe('13.6 MB')
    expect(parseGitHubRelease({ draft: true, tag_name: 'v0.2.0' })).toBeNull()
  })

  it('检测到更新版本时返回 update-available，版本相同或更旧返回 up-to-date', async () => {
    const mockFetch = vi.fn(async () => new Response(JSON.stringify({
      tag_name: 'v0.2.0',
      name: '日拾 v0.2.0',
      body: '修复 14 项问题并新增检查更新。',
      html_url: 'https://github.com/arrry-07/rishi-ledger/releases/tag/v0.2.0',
      published_at: '2026-12-24T10:00:00Z',
      prerelease: false,
      assets: [
        { name: 'rishi-android-v0.2.0.apk', browser_download_url: 'https://github.com/arrry-07/rishi-ledger/releases/download/v0.2.0/rishi-android-v0.2.0.apk', size: 14_000_000 }
      ]
    }), { status: 200, headers: { 'content-type': 'application/json' } }))

    const newer = await checkForAppUpdate({ currentVersion: '0.1.0', fetchImpl: mockFetch, now: 1000 })
    expect(newer.status).toBe('update-available')
    if (newer.status === 'update-available') {
      expect(newer.latest.version).toBe('0.2.0')
      expect(newer.latest.apk?.name).toBe('rishi-android-v0.2.0.apk')
    }

    const same = await checkForAppUpdate({ currentVersion: '0.2.0', fetchImpl: mockFetch, now: 2000 })
    expect(same.status).toBe('up-to-date')
  })

  it('正确处理 404 无发布、403 限流和网络异常', async () => {
    const notFound = await checkForAppUpdate({ currentVersion: '0.2.0', fetchImpl: vi.fn(async () => new Response('', { status: 404 })) })
    expect(notFound.status).toBe('no-release')

    const rateLimited = await checkForAppUpdate({ currentVersion: '0.2.0', fetchImpl: vi.fn(async () => new Response('', { status: 403 })) })
    expect(rateLimited.status).toBe('error')
    if (rateLimited.status === 'error') expect(rateLimited.message).toContain('频繁')

    const offline = await checkForAppUpdate({ currentVersion: '0.2.0', fetchImpl: vi.fn(async () => { throw new TypeError('Failed to fetch') }) })
    expect(offline.status).toBe('error')
    if (offline.status === 'error') expect(offline.message).toContain('无法连接')
  })

  it('安卓原生壳优先读取 App.getInfo() 版本号并走原生浏览器打开外链', async () => {
    expect(await getInstalledAppVersion()).toMatchObject({ build: null })

    mockIsNativeAndroid.mockReturnValue(true)
    expect(await getInstalledAppVersion()).toEqual({ version: '0.1.0', build: '100' })

    openExternalUrl('https://github.com/arrry-07/rishi-ledger/releases')
    expect(mockOpenExternal).toHaveBeenCalledWith({ url: 'https://github.com/arrry-07/rishi-ledger/releases' })

    openExternalUrl('javascript:alert(1)')
    expect(mockOpenExternal).toHaveBeenCalledTimes(1)
  })

  it('自动检查冷却期与忽略版本持久化生效', () => {
    vi.stubGlobal('localStorage', makeStorage())
    expect(shouldAutoCheckUpdate(1_000)).toBe(true)
    recordUpdateCheck(1_000)
    expect(shouldAutoCheckUpdate(1_000 + AUTO_CHECK_INTERVAL_MS - 1)).toBe(false)
    expect(shouldAutoCheckUpdate(1_000 + AUTO_CHECK_INTERVAL_MS)).toBe(true)

    expect(getDismissedUpdateVersion()).toBeNull()
    dismissUpdateVersion('v0.2.0')
    expect(getDismissedUpdateVersion()).toBe('0.2.0')
  })
})
