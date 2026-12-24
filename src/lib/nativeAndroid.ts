import { App } from '@capacitor/app'
import { Capacitor, type PluginListenerHandle } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { readPlace } from './route'

/** 仅在 Capacitor 安卓原生壳内为 true，网页版与测试环境均为 false。 */
export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'
}

export function sanitizeExportFilename(filename: string): string {
  const cleaned = filename
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
    .replace(/^\.+/, '')
    .trim()
  return cleaned || `rishi-export-${Date.now()}`
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const CHUNK = 0x8000
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + CHUNK))
  }
  return btoa(binary)
}

/** 安卓壳导出文件：写入应用缓存目录并调起系统分享/保存面板。 */
export async function shareBlobOnAndroid(blob: Blob, filename: string): Promise<void> {
  const safeName = sanitizeExportFilename(filename)
  const data = await blobToBase64(blob)
  const written = await Filesystem.writeFile({
    path: `exports/${safeName}`,
    data,
    directory: Directory.Cache,
    recursive: true
  })
  try {
    await Share.share({
      title: safeName,
      files: [written.uri],
      dialogTitle: `保存或分享 ${safeName}`
    })
  } catch (error) {
    if (error instanceof Error && /cancel/i.test(error.message)) {
      throw new Error('已取消分享')
    }
    throw error
  }
}

export interface BackButtonHandlers {
  /** 优先关闭最上层的弹层 / 命令面板 / 灯箱；已关闭返回 true。 */
  closeTopLayer: () => boolean
  /** 隐私锁开启时不允许回退页面，直接最小化。 */
  isLocked: () => boolean
  /** 当前地址 hash（默认 location.hash）。 */
  getHash?: () => string
  /** 回退页面历史（默认 window.history.back()）。 */
  goBack?: () => void
  /** 无历史可退但不在首页时回到兜底页。 */
  navigateFallback?: (hash: string) => void
  /** 最小化应用（默认 App.minimizeApp()）。 */
  minimizeApp?: () => Promise<void>
}

export function handleAndroidBackButton(canGoBack: boolean, handlers: BackButtonHandlers): void {
  if (handlers.closeTopLayer()) return
  const minimize = handlers.minimizeApp ?? (() => App.minimizeApp())
  if (handlers.isLocked()) {
    void minimize()
    return
  }
  const hash = handlers.getHash ? handlers.getHash() : (typeof location !== 'undefined' ? location.hash : '')
  const place = readPlace(hash)
  if (place.page === 'today') {
    void minimize()
    return
  }
  if (canGoBack) {
    if (handlers.goBack) handlers.goBack()
    else window.history.back()
    return
  }
  const fallback = place.page === 'settings' && place.section ? '#settings' : '#today'
  if (handlers.navigateFallback) handlers.navigateFallback(fallback)
  else if (typeof location !== 'undefined') location.hash = fallback
}

export function registerAndroidBackButton(handlers: BackButtonHandlers): () => void {
  if (!isNativeAndroid()) return () => {}
  let disposed = false
  let handle: PluginListenerHandle | null = null
  void App.addListener('backButton', ({ canGoBack }) => {
    handleAndroidBackButton(canGoBack, handlers)
  }).then((listener) => {
    if (disposed) void listener.remove()
    else handle = listener
  })
  return () => {
    disposed = true
    if (handle) {
      void handle.remove()
      handle = null
    }
  }
}
