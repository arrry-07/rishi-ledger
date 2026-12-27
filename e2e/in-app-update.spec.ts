import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

const RELEASE_API = 'https://api.github.com/repos/arrry-07/rishi-ledger/releases/latest'
const FAKE_SHA256 = 'a'.repeat(64)
const PKG_VERSION = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version
const [CUR_MAJOR, CUR_MINOR, CUR_PATCH] = PKG_VERSION.split('.').map((part) => Number.parseInt(part, 10) || 0)
const NEXT_PATCH_VERSION = `${CUR_MAJOR}.${CUR_MINOR}.${CUR_PATCH + 1}`
const NEXT_MILESTONE_VERSION = CUR_MAJOR === 0 ? `0.${CUR_MINOR + 1}.0` : `${CUR_MAJOR + 1}.0.0`
const NEXT_MAJOR_VERSION = `${CUR_MAJOR + 1}.0.0`
const NEXT_CANCEL_VERSION = `${CUR_MAJOR + 1}.1.0`

function makeReleasePayload(version: string, body: string) {
  const apkName = `rishi-android-v${version}.apk`
  return {
    tag_name: `v${version}`,
    name: `日拾 v${version}`,
    body,
    html_url: `https://github.com/arrry-07/rishi-ledger/releases/tag/v${version}`,
    published_at: '2026-12-26T00:00:00Z',
    draft: false,
    prerelease: false,
    assets: [
      {
        name: apkName,
        browser_download_url: `https://github.com/arrry-07/rishi-ledger/releases/download/v${version}/${apkName}`,
        size: 14 * 1024 * 1024
      },
      {
        name: 'SHA256SUMS.txt',
        browser_download_url: `https://github.com/arrry-07/rishi-ledger/releases/download/v${version}/SHA256SUMS.txt`,
        size: 128
      }
    ]
  }
}

async function setupUpdateRoutes(
  page: Page,
  payload: ReturnType<typeof makeReleasePayload>,
  apkBody = Buffer.from('PK\x03\x04fake-apk-binary')
) {
  const problems: string[] = []
  const openedPopups: string[] = []
  page.on('pageerror', (error) => problems.push(`页面异常：${error}`))
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.location().url.includes('/api/account')) {
      problems.push(`控制台报错：${message.text()}`)
    }
  })
  page.on('popup', (popup) => openedPopups.push(popup.url()))

  await page.addInitScript(() => {
    const calls: string[] = []
    ;(window as unknown as { __WINDOW_OPEN_CALLS__: string[] }).__WINDOW_OPEN_CALLS__ = calls
    window.open = ((url?: string | URL) => {
      calls.push(String(url ?? ''))
      return null
    }) as typeof window.open
  })

  await page.route('**/api/account', (route) => route.fulfill({ status: 404, json: { error: 'not_found' } }))
  await page.route(RELEASE_API, (route) => route.fulfill({ status: 200, json: payload }))
  await page.route('**/SHA256SUMS.txt', (route) => route.fulfill({
    status: 200,
    contentType: 'text/plain; charset=utf-8',
    body: `${FAKE_SHA256}  ${payload.assets[0].name}\n`
  }))
  await page.route('**/*.apk', (route) => route.fulfill({
    status: 200,
    contentType: 'application/vnd.android.package-archive',
    headers: { 'content-length': String(apkBody.byteLength) },
    body: apkBody
  }))

  return { problems, openedPopups }
}

test('大版本更新自动推送至主页且每版本仅推一次，全程应用内下载进度、权限引导并唤起系统安装，零外部跳转', async ({ page }) => {
  const payload = makeReleasePayload(NEXT_MAJOR_VERSION, '【重大更新】\n1. 全新应用内更新体验\n2. 全面优化多端同步')
  const { problems, openedPopups } = await setupUpdateRoutes(page, payload)

  await page.addInitScript((majorVersion) => {
    let listener: ((event: { receivedBytes: number; totalBytes: number; percent: number | null }) => void) | null = null
    let permissionGranted = false
    const log = {
      downloadArgs: [] as Array<{ url: string; fileName?: string; sha256?: string }>,
      installPaths: [] as string[],
      openedPermissionSettings: 0,
      cancelled: 0
    }
    ;(window as unknown as { __UPDATE_PLUGIN_LOG__: typeof log }).__UPDATE_PLUGIN_LOG__ = log
    ;(window as unknown as { __RISHI_APP_UPDATE_NATIVE__: unknown }).__RISHI_APP_UPDATE_NATIVE__ = {
      async addListener(_event: string, cb: (event: { receivedBytes: number; totalBytes: number; percent: number | null }) => void) {
        listener = cb
        return { async remove() { listener = null } }
      },
      async downloadApk(options: { url: string; fileName?: string; sha256?: string }) {
        log.downloadArgs.push(options)
        listener?.({ receivedBytes: 5_000_000, totalBytes: 14_680_064, percent: 34 })
        await new Promise((resolve) => setTimeout(resolve, 180))
        listener?.({ receivedBytes: 14_680_064, totalBytes: 14_680_064, percent: 100 })
        return { filePath: `/data/user/0/dev.rishi.ledger/cache/updates/rishi-android-v${majorVersion}.apk`, size: 14_680_064, sha256: options.sha256 ?? '' }
      },
      async cancelDownload() {
        log.cancelled += 1
      },
      async canInstallPackages() {
        return { granted: permissionGranted }
      },
      async openInstallPermissionSettings() {
        log.openedPermissionSettings += 1
        permissionGranted = true
      },
      async installApk(options: { filePath: string }) {
        log.installPaths.push(options.filePath)
        return { status: permissionGranted ? 'installer-launched' : 'permission-required' }
      }
    }
  }, NEXT_MAJOR_VERSION)

  await page.goto('/')
  await expect(page.locator('#cin')).toBeVisible()

  // 一进入主页即自动推送重大更新抽屉
  const drawer = page.locator('.upd-drawer')
  await expect(drawer).toBeVisible()
  await expect(drawer).toHaveAttribute('data-update-major', 'true')
  await expect(drawer).toHaveAttribute('data-update-pushed', 'true')
  await expect(page.getByRole('dialog')).toContainText(`重大更新 v${NEXT_MAJOR_VERSION}`)
  await expect(drawer.locator('a[target="_blank"]')).toHaveCount(0)

  // 点击立即更新：先看到下载进度，再进入安装权限引导
  await drawer.getByRole('button', { name: '立即更新（下载并安装）' }).click()
  await expect(drawer.locator('.upd-progress')).toContainText('正在应用内下载安装包')
  await expect(drawer.locator('.upd-perm')).toContainText('安装包已下载完成，需开启安装权限')

  // 点击去开启权限 → 点击继续安装 → 无需重下直接唤起系统安装器
  await drawer.getByRole('button', { name: '去开启安装权限' }).click()
  await drawer.getByRole('button', { name: '已授权，继续安装' }).click()
  await expect(drawer).toContainText('已唤起系统安装界面')

  // 核验原生桥接参数与零外部浏览器跳转（在 reload 重置内存日志之前校验）
  const pluginLog = await page.evaluate(() => (window as unknown as { __UPDATE_PLUGIN_LOG__: { downloadArgs: Array<{ sha256?: string }>; installPaths: string[]; openedPermissionSettings: number } }).__UPDATE_PLUGIN_LOG__)
  expect(pluginLog.downloadArgs).toHaveLength(1)
  expect(pluginLog.downloadArgs[0].sha256).toBe(FAKE_SHA256)
  expect(pluginLog.installPaths).toEqual([
    `/data/user/0/dev.rishi.ledger/cache/updates/rishi-android-v${NEXT_MAJOR_VERSION}.apk`,
    `/data/user/0/dev.rishi.ledger/cache/updates/rishi-android-v${NEXT_MAJOR_VERSION}.apk`
  ])
  expect(pluginLog.openedPermissionSettings).toBe(1)

  const windowOpenCallsBeforeReload = await page.evaluate(() => (window as unknown as { __WINDOW_OPEN_CALLS__: string[] }).__WINDOW_OPEN_CALLS__)
  expect(windowOpenCallsBeforeReload).toEqual([])

  // 关闭抽屉，切页回来与刷新页面均不再重复推送该大版本
  await drawer.getByRole('button', { name: '稍后再说' }).click()
  await expect(drawer).toHaveCount(0)
  await page.evaluate(() => { location.hash = '#calendar' })
  await expect(page.locator('.cal')).toBeVisible()
  await page.evaluate(() => { location.hash = '#today' })
  await expect(page.locator('#cin')).toBeVisible()
  await page.waitForTimeout(300)
  await expect(page.locator('.upd-drawer')).toHaveCount(0)

  await page.reload()
  await expect(page.locator('#cin')).toBeVisible()
  await page.waitForTimeout(300)
  await expect(page.locator('.upd-drawer')).toHaveCount(0)

  const windowOpenCallsAfterReload = await page.evaluate(() => (window as unknown as { __WINDOW_OPEN_CALLS__: string[] }).__WINDOW_OPEN_CALLS__)
  expect(windowOpenCallsAfterReload).toEqual([])
  expect(openedPopups).toEqual([])
  expect(problems).toEqual([])
})

test('小版本更新不自动弹出主页抽屉，应用内检查与下载全程不跳转外部页面', async ({ page }) => {
  const payload = makeReleasePayload(NEXT_PATCH_VERSION, '修复若干细节问题')
  const { problems, openedPopups } = await setupUpdateRoutes(page, payload)

  await page.goto('/#settings/about')
  await expect(page.locator('#set-about')).toBeVisible()
  await page.locator('#set-about').getByRole('button', { name: '检查更新' }).click()

  await expect(page.locator('#set-about')).toContainText(`发现新版本 v${NEXT_PATCH_VERSION}`)
  await expect(page.locator('#set-about')).not.toContainText('查看发布页')
  await expect(page.locator('#set-about a[target="_blank"]')).toHaveCount(0)

  // 网页模式下通过 fetch Blob 在应用内直接下载 APK，无新标签页跳转
  const downloadPromise = page.waitForEvent('download')
  await page.locator('#set-about').getByRole('button', { name: '应用内下载安装包' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe(`rishi-android-v${NEXT_PATCH_VERSION}.apk`)
  await expect(page.locator('#set-about')).toContainText('已下载到本机')

  // 回到主页：小版本不强制弹抽屉，仅显示温和提示，点击「立即更新」打开应用内更新抽屉
  await page.evaluate(() => { location.hash = '#today' })
  await expect(page.locator('#cin')).toBeVisible()
  await page.waitForTimeout(200)
  await expect(page.locator('.upd-drawer')).toHaveCount(0)
  await expect(page.locator('.notice')).toContainText(`发现新版本 v${NEXT_PATCH_VERSION}`)
  await page.locator('.notice').getByRole('button', { name: '立即更新' }).click()
  await expect(page.locator('.upd-drawer')).toBeVisible()
  await expect(page.locator('.upd-drawer')).toHaveAttribute('data-update-major', 'false')

  const windowOpenCalls = await page.evaluate(() => (window as unknown as { __WINDOW_OPEN_CALLS__: string[] }).__WINDOW_OPEN_CALLS__)
  expect(windowOpenCalls).toEqual([])
  expect(openedPopups).toEqual([])
  expect(problems).toEqual([])
})

test('在设置页检查到重大更新时不打断当前页，切回主页立即推送一次', async ({ page }) => {
  const payload = makeReleasePayload(NEXT_MILESTONE_VERSION, '里程碑升级：全新统计与同步')
  const { problems, openedPopups } = await setupUpdateRoutes(page, payload)

  await page.goto('/#settings/about')
  await expect(page.locator('#set-about')).toBeVisible()
  await page.locator('#set-about').getByRole('button', { name: '检查更新' }).click()

  await expect(page.locator('#set-about')).toContainText(`发现重大更新 v${NEXT_MILESTONE_VERSION}`)
  await expect(page.locator('.upd-drawer')).toHaveCount(0)

  // 切到主页后立即自动推送一次
  await page.evaluate(() => { location.hash = '#today' })
  await expect(page.locator('.upd-drawer')).toBeVisible()
  await expect(page.locator('.upd-drawer')).toHaveAttribute('data-update-major', 'true')
  await expect(page.locator('.upd-drawer')).toHaveAttribute('data-update-pushed', 'true')

  // 关闭后再次进入主页不再重复弹出
  await page.locator('.upd-drawer').getByRole('button', { name: '稍后再说' }).click()
  await expect(page.locator('.upd-drawer')).toHaveCount(0)
  await page.evaluate(() => { location.hash = '#calendar' })
  await expect(page.locator('.cal')).toBeVisible()
  await page.evaluate(() => { location.hash = '#today' })
  await expect(page.locator('#cin')).toBeVisible()
  await page.waitForTimeout(200)
  await expect(page.locator('.upd-drawer')).toHaveCount(0)

  expect(openedPopups).toEqual([])
  expect(problems).toEqual([])
})

test('应用内下载支持中途取消且干净回到可重试状态', async ({ page }) => {
  const payload = makeReleasePayload(NEXT_CANCEL_VERSION, '【重大更新】测试取消下载')
  const { problems } = await setupUpdateRoutes(page, payload)

  await page.addInitScript(() => {
    let rejectDownload: ((err: { code: string; message: string }) => void) | null = null
    let cancelledCount = 0
    ;(window as unknown as { __CANCEL_COUNT__: () => number }).__CANCEL_COUNT__ = () => cancelledCount
    ;(window as unknown as { __RISHI_APP_UPDATE_NATIVE__: unknown }).__RISHI_APP_UPDATE_NATIVE__ = {
      async addListener() {
        return { async remove() {} }
      },
      downloadApk() {
        return new Promise((_resolve, reject) => {
          rejectDownload = reject
        })
      },
      async cancelDownload() {
        cancelledCount += 1
        rejectDownload?.({ code: 'CANCELLED', message: '已取消下载' })
        rejectDownload = null
      },
      async canInstallPackages() { return { granted: true } },
      async openInstallPermissionSettings() {},
      async installApk() { return { status: 'installer-launched' } }
    }
  })

  await page.goto('/')
  const drawer = page.locator('.upd-drawer')
  await expect(drawer).toBeVisible()

  await drawer.getByRole('button', { name: '立即更新（下载并安装）' }).click()
  await expect(drawer.locator('.upd-progress')).toBeVisible()
  await drawer.getByRole('button', { name: '取消下载' }).click()

  await expect(drawer.locator('.upd-progress')).toHaveCount(0)
  await expect(drawer.getByRole('button', { name: '立即更新（下载并安装）' })).toBeVisible()
  await expect(drawer.locator('.msg.bad')).toHaveCount(0)
  const cancelCount = await page.evaluate(() => (window as unknown as { __CANCEL_COUNT__: () => number }).__CANCEL_COUNT__())
  expect(cancelCount).toBeGreaterThanOrEqual(1)
  expect(problems).toEqual([])
})

test('版本升级后首次进入首页自动弹出可读更新说明（无裸露 Markdown），关闭后与无更新时均不误弹', async ({ page }) => {
  const mdBody = [
    '## ✨ 本次更新亮点',
    '- **首页体验升级**：界面更有纸本层次感，输入区一目了然',
    '- 修复 `登录中` 与 `同步中` 偶发卡住的问题 (#99)',
    '> 升级后本机账目和图片会自动保留。',
    '**Full Changelog**: https://github.com/arrry-07/rishi-ledger/compare/v0.2.7...v0.2.8'
  ].join('\n')
  const payload = makeReleasePayload(PKG_VERSION, mdBody)
  const { problems } = await setupUpdateRoutes(page, payload)
  await page.route(`https://api.github.com/repos/arrry-07/rishi-ledger/releases/tags/v${PKG_VERSION}`, (route) =>
    route.fulfill({ status: 200, json: payload })
  )

  // 模拟用户从上一版本 0.0.1 升级到当前版本
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('__seeded_old_ver__')) {
      sessionStorage.setItem('__seeded_old_ver__', '1')
      localStorage.setItem('rishi-app-update', JSON.stringify({ lastSeenVersion: '0.0.1' }))
    }
  })

  await page.goto('/')
  await expect(page.locator('#cin')).toBeVisible()

  const drawer = page.locator('.upd-whats-new')
  await expect(drawer).toBeVisible()
  await expect(page.getByRole('dialog')).toContainText(`已更新至 v${PKG_VERSION}`)
  await expect(drawer.locator('.rn-h')).toContainText('本次更新亮点')
  await expect(drawer.locator('.rn-list li')).toHaveCount(2)
  await expect(drawer.locator('.rn-list strong')).toContainText('首页体验升级')
  await expect(drawer.locator('.rn-code')).toHaveText(['登录中', '同步中'])

  const renderedText = await drawer.locator('.release-notes').innerText()
  expect(renderedText).not.toContain('##')
  expect(renderedText).not.toContain('**')
  expect(renderedText).not.toContain('`')
  expect(renderedText).not.toContain('Full Changelog')
  expect(renderedText).not.toContain('(#99)')

  // 点击「知道了，开始使用」后关闭，刷新与重新进入首页均不再误弹
  await drawer.getByRole('button', { name: '知道了，开始使用' }).click()
  await expect(drawer).toHaveCount(0)
  await page.reload()
  await expect(page.locator('#cin')).toBeVisible()
  await page.waitForTimeout(300)
  await expect(page.locator('.upd-whats-new')).toHaveCount(0)
  await expect(page.locator('.upd-drawer')).toHaveCount(0)
  expect(problems).toEqual([])
})
