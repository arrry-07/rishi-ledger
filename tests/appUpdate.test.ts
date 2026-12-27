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
  classifyUpdateImportance,
  compareVersions,
  detectPostUpdateNotice,
  downloadAndInstallUpdate,
  dismissUpdateVersion,
  fetchExpectedApkSha256,
  formatBytes,
  getCachedUpdateResult,
  getDismissedUpdateVersion,
  getLastSeenAppVersion,
  getPushedMajorUpdateVersion,
  getInstalledAppVersion,
  hasMajorUpdateBeenPushed,
  installDownloadedApk,
  isNewerVersion,
  isMajorUpdate,
  markAppVersionSeen,
  markMajorUpdatePushed,
  openInstallPermissionSettings,
  openExternalUrl,
  parseSha256Sums,
  parseGitHubRelease,
  pickApkAsset,
  recordUpdateCheck,
  shouldAutoCheckUpdate,
  shouldPushMajorUpdateOnHome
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

  it('更新后首次进入触发升级提醒、全新安装与无更新时不误弹，且冷却期内保留缓存结果', () => {
    vi.stubGlobal('localStorage', makeStorage())
    // 1. 全新安装：静默记录当前版本，不误弹
    expect(detectPostUpdateNotice('0.2.8')).toBeNull()
    expect(getLastSeenAppVersion()).toBe('0.2.8')

    // 2. 同版本再次进入：不误弹
    expect(detectPostUpdateNotice('0.2.8')).toBeNull()

    // 3. 缓存一个远端新版本 0.2.9，冷却期内重开仍可恢复 update-available
    const cachedRelease = makeRelease({ version: '0.2.9', tagName: 'v0.2.9', body: '## 亮点\n- 修复同步' })
    recordUpdateCheck(5_000, {
      status: 'update-available',
      currentVersion: '0.2.8',
      currentBuild: null,
      latest: cachedRelease,
      releasesUrl: 'https://github.com/arrry-07/rishi-ledger/releases',
      checkedAt: 5_000,
      importance: 'patch',
      isMajor: false
    })
    const hydrated = getCachedUpdateResult('0.2.8', null)
    expect(hydrated?.status).toBe('update-available')
    if (hydrated?.status === 'update-available') expect(hydrated.latest.version).toBe('0.2.9')

    // 4. 升级至 0.2.9 后首次进入：立即触发升级提醒并附带已缓存说明
    const upgraded = detectPostUpdateNotice('0.2.9')
    expect(upgraded).toMatchObject({ previousVersion: '0.2.8', currentVersion: '0.2.9' })
    expect(upgraded?.release?.body).toContain('修复同步')

    // 5. 确认关闭后记录 0.2.9，再次进入不再误弹，且缓存重新评估为 up-to-date
    markAppVersionSeen('0.2.9')
    expect(detectPostUpdateNotice('0.2.9')).toBeNull()
    expect(getCachedUpdateResult('0.2.9', null)?.status).toBe('up-to-date')
  })
})

function makeRelease(overrides: Partial<import('../src/lib/appUpdate').ReleaseInfo> = {}) {
  return {
    tagName: 'v0.3.0',
    version: '0.3.0',
    name: '日拾 v0.3.0',
    body: '',
    htmlUrl: 'https://github.com/arrry-07/rishi-ledger/releases/tag/v0.3.0',
    publishedAt: null,
    prerelease: false,
    apk: { name: 'rishi-android-v0.3.0.apk', downloadUrl: 'https://github.com/arrry-07/rishi-ledger/releases/download/v0.3.0/rishi-android-v0.3.0.apk', size: 4 },
    checksumAsset: null,
    ...overrides
  }
}

describe('更新分级、主页推送记录与校验和', () => {
  it('按语义版本和发布说明识别重大更新', () => {
    expect(classifyUpdateImportance('1.0.0', '0.2.3')).toBe('major')
    expect(classifyUpdateImportance('0.3.0', '0.2.3')).toBe('major')
    expect(classifyUpdateImportance('0.2.4', '0.2.3')).toBe('patch')
    expect(classifyUpdateImportance('1.1.0', '1.0.0')).toBe('minor')
    expect(classifyUpdateImportance('2.0.0', '1.0.0')).toBe('major')
    expect(classifyUpdateImportance('0.2.4', '0.2.3', '【重大更新】迁移数据格式')).toBe('major')
    expect(isMajorUpdate('0.3.0', '0.2.3')).toBe(true)
    expect(isMajorUpdate('0.2.3', '0.2.3', '【重大更新】')).toBe(false)
  })

  it('同一大版本只记录一次主页推送', () => {
    vi.stubGlobal('localStorage', makeStorage())
    const result = {
      status: 'update-available' as const,
      currentVersion: '0.2.3',
      currentBuild: null,
      latest: makeRelease(),
      releasesUrl: 'https://github.com/arrry-07/rishi-ledger/releases',
      checkedAt: 1,
      importance: 'major' as const,
      isMajor: true
    }
    expect(getPushedMajorUpdateVersion()).toBeNull()
    expect(shouldPushMajorUpdateOnHome(result, null)).toBe(true)
    markMajorUpdatePushed('v0.3.0')
    expect(hasMajorUpdateBeenPushed('0.3.0')).toBe(true)
    expect(shouldPushMajorUpdateOnHome(result, null)).toBe(false)
    expect(shouldPushMajorUpdateOnHome({ ...result, latest: makeRelease({ version: '0.4.0' }) }, null)).toBe(true)
    expect(shouldPushMajorUpdateOnHome({ ...result, isMajor: false, importance: 'minor' }, null)).toBe(false)
    expect(shouldPushMajorUpdateOnHome(result, '0.3.0')).toBe(false)
  })

  it('解析标准和 OpenSSL 格式的 SHA-256 清单并安全处理拉取失败', async () => {
    const hash = 'a'.repeat(64)
    expect(parseSha256Sums(`${hash}  *rishi-android-v0.3.0.apk`, 'rishi-android-v0.3.0.apk')).toBe(hash)
    expect(parseSha256Sums(`SHA256 (rishi-android-v0.3.0.apk) = ${hash}`, 'rishi-android-v0.3.0.apk')).toBe(hash)
    const release = makeRelease({
      checksumAsset: { name: 'SHA256SUMS.txt', downloadUrl: 'https://github.com/arrry-07/rishi-ledger/releases/download/v0.3.0/SHA256SUMS.txt', size: 70 }
    })
    const fetchImpl = vi.fn(async () => new Response(`${hash}  *${release.apk!.name}\n`, { status: 200 }))
    expect(await fetchExpectedApkSha256(release, fetchImpl)).toBe(hash)
    expect(await fetchExpectedApkSha256(release, vi.fn(async () => { throw new TypeError('offline') }))).toBeUndefined()
  })
})

describe('应用内下载安装桥接', () => {
  it('原生分支回传进度并在下载完成后启动安装器', async () => {
    const progress = vi.fn()
    const remove = vi.fn(async () => undefined)
    let listener: ((event: { receivedBytes: number; totalBytes: number; percent: number | null }) => void) | undefined
    const native = {
      addListener: vi.fn(async (_event: string, callback: typeof listener) => {
        listener = callback
        return { remove }
      }),
      downloadApk: vi.fn(async () => {
        listener?.({ receivedBytes: 4, totalBytes: 4, percent: 100 })
        return { filePath: '/cache/updates/update.apk', size: 4, sha256: 'a'.repeat(64) }
      }),
      installApk: vi.fn(async () => ({ status: 'installer-launched' as const })),
      cancelDownload: vi.fn(async () => undefined),
      canInstallPackages: vi.fn(async () => ({ granted: true })),
      openInstallPermissionSettings: vi.fn(async () => undefined)
    }
    vi.stubGlobal('__RISHI_APP_UPDATE_NATIVE__', native)
    const result = await downloadAndInstallUpdate(makeRelease(), { onProgress: progress })
    expect(result).toEqual({ status: 'installer-launched', filePath: '/cache/updates/update.apk' })
    expect(native.downloadApk).toHaveBeenCalledWith(expect.objectContaining({ url: expect.stringContaining('github.com') }))
    expect(native.installApk).toHaveBeenCalledWith({ filePath: '/cache/updates/update.apk' })
    expect(progress).toHaveBeenCalledWith({ receivedBytes: 4, totalBytes: 4, percent: 100 })
    expect(remove).toHaveBeenCalled()
  })

  it('权限未开启时返回 permission-required，授权后可直接安装已下载文件', async () => {
    const native = {
      addListener: vi.fn(async () => ({ remove: vi.fn(async () => undefined) })),
      downloadApk: vi.fn(async () => ({ filePath: '/cache/updates/update.apk', size: 4, sha256: 'a'.repeat(64) })),
      installApk: vi.fn()
        .mockResolvedValueOnce({ status: 'permission-required' as const })
        .mockResolvedValueOnce({ status: 'installer-launched' as const }),
      cancelDownload: vi.fn(async () => undefined),
      canInstallPackages: vi.fn(async () => ({ granted: false })),
      openInstallPermissionSettings: vi.fn(async () => undefined)
    }
    vi.stubGlobal('__RISHI_APP_UPDATE_NATIVE__', native)
    await expect(downloadAndInstallUpdate(makeRelease())).resolves.toEqual({ status: 'permission-required', filePath: '/cache/updates/update.apk' })
    await openInstallPermissionSettings()
    await expect(installDownloadedApk('/cache/updates/update.apk')).resolves.toEqual({ status: 'installer-launched' })
    expect(native.openInstallPermissionSettings).toHaveBeenCalledTimes(1)
  })

  it('原生取消错误返回 cancelled，网页端用流式 Blob 保存且不打开新窗口', async () => {
    const native = {
      addListener: vi.fn(async () => ({ remove: vi.fn(async () => undefined) })),
      downloadApk: vi.fn(async () => { throw { code: 'CANCELLED', message: '已取消下载' } }),
      installApk: vi.fn(),
      cancelDownload: vi.fn(async () => undefined),
      canInstallPackages: vi.fn(async () => ({ granted: true })),
      openInstallPermissionSettings: vi.fn(async () => undefined)
    }
    vi.stubGlobal('__RISHI_APP_UPDATE_NATIVE__', native)
    await expect(downloadAndInstallUpdate(makeRelease())).resolves.toEqual({ status: 'cancelled' })

    vi.stubGlobal('__RISHI_APP_UPDATE_NATIVE__', undefined)
    const open = vi.fn()
    const click = vi.fn()
    vi.stubGlobal('window', { open })
    vi.stubGlobal('document', { createElement: vi.fn(() => ({ click })) })
    vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:test'), revokeObjectURL: vi.fn() })
    const fetchImpl = vi.fn(async () => new Response(new Uint8Array([1, 2, 3, 4]), {
      status: 200,
      headers: { 'content-length': '4' }
    }))
    const progress = vi.fn()
    await expect(downloadAndInstallUpdate(makeRelease(), { fetchImpl, onProgress: progress })).resolves.toEqual({ status: 'web-downloaded', fileName: 'rishi-android-v0.3.0.apk' })
    expect(click).toHaveBeenCalledTimes(1)
    expect(open).not.toHaveBeenCalled()
    expect(progress).toHaveBeenCalledWith(expect.objectContaining({ receivedBytes: 4, totalBytes: 4, percent: 100 }))
  })
})
