import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import QRCode from 'qrcode'

test.use({ serviceWorkers: 'allow' })

test('部署页限制脚本来源，仍能启动并加载字体和离线服务', async ({ page }) => {
  const headers = readFileSync('public/_headers', 'utf8')
  const policy = headers.match(/Content-Security-Policy: (.+)/)?.[1]
  expect(policy).toContain("script-src 'self'")
  const violations: string[] = []
  page.on('console', message => {
    if (message.text().includes('Content Security Policy')) violations.push(message.text())
  })
  await page.route('/', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': policy! } })
  })
  await page.goto('/')
  await expect(page.locator('#cin')).toBeVisible()
  await page.evaluate(async () => { await document.fonts.ready; await navigator.serviceWorker.ready })
  expect(violations).toEqual([])
})

test('预览服务按完整路径分派，未知 API 不回落到页面或模型转发', async ({ request }) => {
  for (const path of ['/api?x=1', '/api/unknown', '/api/ai/chat/extra', '/local-api/chat/completions/extra']) {
    const response = await request.get(path, { headers: { Accept: 'text/html' } })
    expect.soft(response.status(), path).toBe(404)
    expect.soft(response.headers()['cache-control'], path).toBe('no-store')
  }
})

test('首次加载的字体片进入运行时缓存，断网仍能开账本，API 不返回页面', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.locator('#cin')).toBeVisible()
  await page.evaluate(async () => { await document.fonts.ready; await navigator.serviceWorker.ready })
  const fonts = await page.evaluate(() => performance.getEntriesByType('resource')
    .map(entry => entry.name).filter(name => name.endsWith('.woff2')))
  expect(fonts.length).toBeGreaterThan(0)
  await expect.poll(() => page.evaluate(async urls => {
    const cache = await caches.open('fonts')
    return (await Promise.all(urls.map(url => cache.match(url)))).every(Boolean)
  }, fonts)).toBe(true)
  expect(await page.evaluate(async () => (await (await caches.open('fonts')).keys()).length)).toBeLessThanOrEqual(fonts.length)
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('#cin')).toBeVisible()
  expect(await page.evaluate(() => fetch('/api/ledger').then(() => true, () => false))).toBe(false)
})

test('受控页面打开 API 根路径也不会拿到离线首页', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  const response = await page.goto('/api?test=1')
  expect(response?.status()).toBe(404)
  expect(response?.fromServiceWorker()).toBe(false)
})

test('升级接管保留编辑内容，旧页仍能首次扫码，刷新进入新版', async ({ page, baseURL, browserName }) => {
  // 独立源模拟两次发布，第二版换掉 JS 路径，并且不再提供第一版文件。
  let version = 1
  const missing: string[] = []
  const server = createServer(async (request, response) => {
    const path = new URL(request.url!, baseURL).pathname
    if (version === 2 && /^\/assets\/(?!v2-).*\.js$/.test(path)) {
      missing.push(path)
      response.writeHead(404).end()
      return
    }
    const asset = await fetch(baseURL + path.replace('/assets/v2-', '/assets/'))
    response.writeHead(asset.status, { 'Content-Type': asset.headers.get('content-type')!, 'Cache-Control': 'no-cache' })
    if (path === '/' || path === '/index.html' || path === '/sw.js') {
      let text = (await asset.text()).replace('<head>', '<head><meta name="version" content="' + version + '">')
      if (version === 2) {
        text = text.replaceAll(/assets\/([\w-]+\.js)/g, 'assets/v2-$1')
          .replace(/(url:"index.html",revision:")/, '$1new-')
      }
      response.end(text)
    } else response.end(new Uint8Array(await asset.arrayBuffer()))
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    await page.goto('http://127.0.0.1:' + (server.address() as AddressInfo).port)
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
    await page.fill('#cin', '未写完的日记')
    const marker = page.locator('meta[name=version]')
    await expect(marker).toHaveAttribute('content', '1')
    const oldScript = await page.locator('script[type=module]').getAttribute('src')
    expect(await page.evaluate(async url => Boolean(await caches.match(url!)), oldScript)).toBe(true)
    version = 2
    const old = await page.evaluateHandle(() => navigator.serviceWorker.controller)
    await page.evaluate(async () => { await (await navigator.serviceWorker.ready).update() })
    await page.waitForFunction(previous => navigator.serviceWorker.controller !== previous &&
      navigator.serviceWorker.controller?.state === 'activated', old, { timeout: 5000 })
    await expect(marker).toHaveAttribute('content', '1')
    await expect(page.locator('#cin')).toHaveValue('未写完的日记')
    expect(await page.evaluate(async url => Boolean(await caches.match(url!)), oldScript)).toBe(false)

    await page.evaluate(() => { location.hash = 'settings/move' })
    await expect(page.locator('#set-move')).toBeVisible()
    // Playwright WebKit 没有 navigator.mediaDevices，不能用画布模拟相机。其余升级断言照常执行。
    if (browserName !== 'webkit') {
      // 模拟无原生识别的浏览器，用合成的二维码作为相机画面。
      await page.evaluate(async source => {
        Reflect.deleteProperty(window, 'BarcodeDetector')
        const image = new Image()
        image.src = source
        await image.decode()
        navigator.mediaDevices.getUserMedia = async () => {
          const canvas = Object.assign(document.createElement('canvas'), { width: 480, height: 480 })
          const stream = canvas.captureStream(10)
          canvas.getContext('2d')!.drawImage(image, 0, 0)
          return stream
        }
      }, await QRCode.toDataURL('offline-test', { width: 480 }))
      await page.getByRole('button', { name: '相机扫码' }).click()
      await expect(page.locator('#qr-paste')).toHaveValue('offline-test')
    }
    expect(missing).toEqual([])
    const refreshed = await page.reload()
    expect(refreshed?.fromServiceWorker()).toBe(true)
    await expect(marker).toHaveAttribute('content', '2')
    await expect(page.locator('#set-move')).toBeVisible()
  } finally {
    server.close()
    server.closeAllConnections()
  }
})
