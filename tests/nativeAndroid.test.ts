import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'

const mockIsNativePlatform = vi.fn(() => false)
const mockGetPlatform = vi.fn(() => 'web')
const mockWriteFile = vi.fn(async () => ({ uri: 'file:///data/user/0/dev.rishi.ledger/cache/exports/test.json' }))
const mockShare = vi.fn(async () => ({ activityType: 'com.android.documentsui' }))
const mockMinimizeApp = vi.fn(async () => undefined)
const mockAddListener = vi.fn(async () => ({ remove: vi.fn(async () => undefined) }))
const mockSystemBarApply = vi.fn(async () => undefined)
const mockSetGestureExclusionRects = vi.fn(async () => undefined)

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => mockIsNativePlatform(),
    getPlatform: () => mockGetPlatform()
  },
  registerPlugin: () => ({
    apply: (...args: unknown[]) => mockSystemBarApply(...args),
    setGestureExclusionRects: (...args: unknown[]) => mockSetGestureExclusionRects(...args)
  })
}))
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Cache: 'CACHE' },
  Filesystem: { writeFile: (...args: unknown[]) => mockWriteFile(...args) }
}))
vi.mock('@capacitor/share', () => ({
  Share: { share: (...args: unknown[]) => mockShare(...args) }
}))
vi.mock('@capacitor/app', () => ({
  App: {
    minimizeApp: () => mockMinimizeApp(),
    addListener: (...args: unknown[]) => mockAddListener(...args)
  }
}))

import { createDemoLedger } from '../src/db/demoSeed'
import { backupAlert } from '../src/lib/backup'
import { downloadBlob } from '../src/lib/format'
import {
  blobToBase64,
  handleAndroidBackButton,
  isNativeAndroid,
  resolveAndroidSystemBarTheme,
  sanitizeExportFilename,
  syncAndroidGestureExclusionRects,
  syncAndroidSystemBars
} from '../src/lib/nativeAndroid'

afterEach(() => {
  mockIsNativePlatform.mockReturnValue(false)
  mockGetPlatform.mockReturnValue('web')
  mockWriteFile.mockClear()
  mockShare.mockClear()
  mockMinimizeApp.mockClear()
  mockAddListener.mockClear()
  mockSystemBarApply.mockClear()
  mockSetGestureExclusionRects.mockClear()
  vi.unstubAllGlobals()
})

describe('nativeAndroid', () => {
  it('仅在 Capacitor Android 原生环境返回 true', () => {
    expect(isNativeAndroid()).toBe(false)
    mockIsNativePlatform.mockReturnValue(true)
    mockGetPlatform.mockReturnValue('ios')
    expect(isNativeAndroid()).toBe(false)
    mockGetPlatform.mockReturnValue('android')
    expect(isNativeAndroid()).toBe(true)
  })

  it('清理导出文件名并保留中文和扩展名', () => {
    expect(sanitizeExportFilename('日拾备份-2026-12-24.zip')).toBe('日拾备份-2026-12-24.zip')
    expect(sanitizeExportFilename('../a:b/c*?.json')).toBe('_a_b_c_.json')
  })

  it('blobToBase64 能正确编码二进制与 UTF-8 文本', async () => {
    const b64 = await blobToBase64(new Blob(['日拾-123'], { type: 'text/plain' }))
    expect(Buffer.from(b64, 'base64').toString('utf8')).toBe('日拾-123')
  })

  it('安卓壳下 downloadBlob 走 Filesystem.writeFile + Share.share', async () => {
    mockIsNativePlatform.mockReturnValue(true)
    mockGetPlatform.mockReturnValue('android')
    await downloadBlob(new Blob(['{"ok":true}'], { type: 'application/json' }), '日拾备份-2026-12-24.json')
    expect(mockWriteFile).toHaveBeenCalledWith(expect.objectContaining({
      path: 'exports/日拾备份-2026-12-24.json',
      directory: 'CACHE',
      recursive: true
    }))
    expect(mockShare).toHaveBeenCalledWith(expect.objectContaining({
      title: '日拾备份-2026-12-24.json',
      files: ['file:///data/user/0/dev.rishi.ledger/cache/exports/test.json']
    }))
  })

  it('安卓壳下用户取消分享面板时抛出友好提示', async () => {
    mockIsNativePlatform.mockReturnValue(true)
    mockGetPlatform.mockReturnValue('android')
    mockShare.mockRejectedValueOnce(new Error('Share canceled'))
    await expect(downloadBlob(new Blob(['x']), 'test.zip')).rejects.toThrow('已取消分享')
  })

  it('网页端 downloadBlob 维持原有 a[download] 行为不变', () => {
    const click = vi.fn()
    const revoke = vi.fn()
    const create = vi.fn(() => 'blob:test')
    const anchor = { href: '', download: '', click }
    vi.stubGlobal('URL', { createObjectURL: create, revokeObjectURL: revoke })
    vi.stubGlobal('document', { createElement: vi.fn(() => anchor) })
    vi.stubGlobal('window', { setTimeout: vi.fn((fn: () => void) => { fn(); return 0 }) })

    downloadBlob(new Blob(['web']), 'report.png')
    expect(mockWriteFile).not.toHaveBeenCalled()
    expect(anchor.href).toBe('blob:test')
    expect(anchor.download).toBe('report.png')
    expect(click).toHaveBeenCalledOnce()
    expect(revoke).toHaveBeenCalledWith('blob:test')
  })

  it('硬件返回键优先关闭弹层，其次回退历史，首页或锁屏时最小化', () => {
    const goBack = vi.fn()
    const navigateFallback = vi.fn()
    const minimizeApp = vi.fn(async () => undefined)

    // 1. 有弹层时优先关闭弹层
    handleAndroidBackButton(true, {
      closeTopLayer: () => true,
      isLocked: () => false,
      getHash: () => '#calendar',
      goBack,
      navigateFallback,
      minimizeApp
    })
    expect(goBack).not.toHaveBeenCalled()
    expect(minimizeApp).not.toHaveBeenCalled()

    // 2. 锁屏时直接最小化，不回退后台页面
    handleAndroidBackButton(true, {
      closeTopLayer: () => false,
      isLocked: () => true,
      getHash: () => '#settings/sync',
      goBack,
      navigateFallback,
      minimizeApp
    })
    expect(minimizeApp).toHaveBeenCalledTimes(1)
    expect(goBack).not.toHaveBeenCalled()

    // 3. 首页直接最小化
    handleAndroidBackButton(true, {
      closeTopLayer: () => false,
      isLocked: () => false,
      getHash: () => '#today',
      goBack,
      navigateFallback,
      minimizeApp
    })
    expect(minimizeApp).toHaveBeenCalledTimes(2)
    expect(goBack).not.toHaveBeenCalled()

    // 4. 非首页有历史时回退页面历史
    handleAndroidBackButton(true, {
      closeTopLayer: () => false,
      isLocked: () => false,
      getHash: () => '#settings/sync',
      goBack,
      navigateFallback,
      minimizeApp
    })
    expect(goBack).toHaveBeenCalledTimes(1)

    // 5. 非首页无历史时回兜底路由（设置子页回设置目录，其余回首页）
    handleAndroidBackButton(false, {
      closeTopLayer: () => false,
      isLocked: () => false,
      getHash: () => '#settings/sync',
      goBack,
      navigateFallback,
      minimizeApp
    })
    expect(navigateFallback).toHaveBeenCalledWith('#settings')

    handleAndroidBackButton(false, {
      closeTopLayer: () => false,
      isLocked: () => false,
      getHash: () => '#insights',
      goBack,
      navigateFallback,
      minimizeApp
    })
    expect(navigateFallback).toHaveBeenCalledWith('#today')
  })

  it('三套皮肤正确解析状态栏与导航条配色及暗色标记', () => {
    expect(resolveAndroidSystemBarTheme('paper')).toEqual({
      statusBarColor: '#faf7f2',
      navigationBarColor: '#faf7f2',
      dark: false
    })
    expect(resolveAndroidSystemBarTheme('swiss')).toEqual({
      statusBarColor: '#ffffff',
      navigationBarColor: '#ffffff',
      dark: false
    })
    expect(resolveAndroidSystemBarTheme('night')).toEqual({
      statusBarColor: '#181715',
      navigationBarColor: '#181715',
      dark: true
    })
    expect(resolveAndroidSystemBarTheme('swiss', '#FFF', 'invalid')).toEqual({
      statusBarColor: '#ffffff',
      navigationBarColor: '#ffffff',
      dark: false
    })
  })

  it('仅在安卓原生壳内调用 SystemBarTheme.apply 联动状态栏与导航条', async () => {
    await syncAndroidSystemBars('night', '#181715', '#181715')
    expect(mockSystemBarApply).not.toHaveBeenCalled()

    mockIsNativePlatform.mockReturnValue(true)
    mockGetPlatform.mockReturnValue('android')
    await syncAndroidSystemBars('night', '#181715', '#181715')
    expect(mockSystemBarApply).toHaveBeenCalledWith({
      statusBarColor: '#181715',
      navigationBarColor: '#181715',
      dark: true
    })
  })

  it('未备份提醒在网页端保留浏览器文案，在安卓原生壳改称这台设备', () => {
    const base = createDemoLedger()
    const snapshot = {
      ...base,
      meta: [],
      transactions: [{ ...base.transactions[0], id: 'own-1', date: '2026-12-01' }],
      journalEntries: []
    }
    const now = Date.parse('2026-12-24T12:00:00+08:00')
    expect(backupAlert(snapshot, now, false).message).toBe('还没有备份过，数据只在这个浏览器里。')
    mockIsNativePlatform.mockReturnValue(true)
    mockGetPlatform.mockReturnValue('android')
    expect(backupAlert(snapshot, now, false).message).toBe('还没有备份过，数据只在这台设备上。')
  })

  it('弹层初始聚焦：网页端聚焦 [data-autofocus]，安卓原生壳只聚焦容器防吞首次返回键', async () => {
    vi.stubGlobal('document', { documentElement: { dataset: {} } })
    vi.stubGlobal('window', { addEventListener: vi.fn(), clearTimeout: vi.fn(), setTimeout: vi.fn() })
    vi.stubGlobal('history', { state: null })
    const { resolveLayerFocusTarget } = await import('../src/components/ui')
    const input = { tagName: 'INPUT' } as unknown as HTMLElement
    const container = { querySelector: vi.fn(() => input) } as unknown as HTMLElement

    expect(resolveLayerFocusTarget(container)).toBe(input)
    mockIsNativePlatform.mockReturnValue(true)
    mockGetPlatform.mockReturnValue('android')
    expect(resolveLayerFocusTarget(container)).toBe(container)
  })

  it('移动端与 Android 原生壳锁定禁用缩放、固定 textZoom 与 fontScale 配置', () => {
    const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8')
    const html = read('index.html')
    expect(html).toContain('maximum-scale=1.0')
    expect(html).toContain('minimum-scale=1.0')
    expect(html).toContain('user-scalable=no')
    expect(html).toContain('viewport-fit=cover')

    const cap = read('capacitor.config.ts')
    expect(cap).toContain('zoomEnabled: false')
    expect(cap).toContain("initialViewportFitValueHint: 'cover'")

    const mainActivity = read('android/app/src/main/java/dev/rishi/ledger/MainActivity.java')
    expect(mainActivity).toContain('setSupportZoom(false)')
    expect(mainActivity).toContain('setBuiltInZoomControls(false)')
    expect(mainActivity).toContain('setDisplayZoomControls(false)')
    expect(mainActivity).toContain('setTextZoom(100)')
    expect(mainActivity).toContain('View.OVER_SCROLL_NEVER')
    expect(mainActivity).toContain('Color.parseColor("#faf7f2")')
    expect(mainActivity).toContain('purgeLegacyServiceWorkerCache')
    expect(mainActivity).toContain('WindowInsetsCompat.Type.ime()')
    expect(mainActivity).toContain('setSystemGestureExclusionRects')
    expect(mainActivity).toContain('scheduleSystemBarsReapply')

    const manifest = read('android/app/src/main/AndroidManifest.xml')
    expect(manifest).toMatch(/android:configChanges="[^"]*\bfontScale\b/)

    const viteConfig = read('vite.config.ts')
    expect(viteConfig).toContain('injectRegister: false')
    const mainEntry = read('src/main.tsx')
    expect(mainEntry).toContain('isNativeAndroid()')
    expect(mainEntry).toContain("navigator.serviceWorker.register('/sw.js'")
  })

  it('抽屉遮罩压暗状态栏且不持久化临时暗色，关闭后恢复，局部手势排除区仅原生生效', async () => {
    await syncAndroidGestureExclusionRects([{ left: 330, top: 680, right: 382, bottom: 732 }])
    expect(mockSetGestureExclusionRects).not.toHaveBeenCalled()

    mockIsNativePlatform.mockReturnValue(true)
    mockGetPlatform.mockReturnValue('android')
    await syncAndroidGestureExclusionRects([{ left: 330, top: 680, right: 382, bottom: 732 }])
    expect(mockSetGestureExclusionRects).toHaveBeenCalledWith({
      rects: [{ left: 330, top: 680, right: 382, bottom: 732 }]
    })

    const root = { dataset: {} as Record<string, string>, style: { setProperty: vi.fn(), removeProperty: vi.fn() } }
    const metas = new Map<string, { setAttribute: ReturnType<typeof vi.fn> }>([
      ['meta[name="color-scheme"]', { setAttribute: vi.fn() }],
      ['meta[name="theme-color"]', { setAttribute: vi.fn() }]
    ])
    vi.stubGlobal('document', {
      documentElement: root,
      querySelector: (sel: string) => metas.get(sel) ?? null
    })
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: (name: string) => name === '--bg' ? '#faf7f2' : '' }))
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))

    const { applySavedLook, pushAndroidBarScrim } = await import('../src/lib/look')
    applySavedLook()
    expect(mockSystemBarApply).toHaveBeenLastCalledWith({
      statusBarColor: '#faf7f2',
      navigationBarColor: '#faf7f2',
      dark: false
    })

    const releaseDrawer = pushAndroidBarScrim(0.34, false)
    expect(mockSystemBarApply).toHaveBeenLastCalledWith({
      statusBarColor: '#a5a3a0',
      navigationBarColor: '#faf7f2',
      dark: false,
      persist: false
    })

    const releaseLightbox = pushAndroidBarScrim(0.9, true)
    expect(mockSystemBarApply).toHaveBeenLastCalledWith({
      statusBarColor: '#191918',
      navigationBarColor: '#191918',
      dark: true,
      persist: false
    })

    releaseLightbox()
    expect(mockSystemBarApply).toHaveBeenLastCalledWith({
      statusBarColor: '#a5a3a0',
      navigationBarColor: '#faf7f2',
      dark: false,
      persist: false
    })

    releaseDrawer()
    expect(mockSystemBarApply).toHaveBeenLastCalledWith({
      statusBarColor: '#faf7f2',
      navigationBarColor: '#faf7f2',
      dark: false,
      persist: false
    })
  })
})
