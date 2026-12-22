import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'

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

test('升级等待编辑页关闭，激活时清理旧预缓存', async ({ page, context }) => {
  await page.goto('/')
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await page.fill('#cin', '未写完的日记')
  await page.evaluate(async () => {
    const name = (await caches.keys()).find(key => key.includes('precache'))!
    await (await caches.open(name)).put('/assets/obsolete.js', new Response('old'))
    const registration = await navigator.serviceWorker.register('/sw.js?upgrade', { scope: '/' })
    if (registration.installing) {
      const worker = registration.installing
      await new Promise<void>(resolve => worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' || worker.state === 'activated') resolve()
      }))
    }
  })
  await expect.poll(() => page.evaluate(async () => Boolean((await navigator.serviceWorker.ready).waiting))).toBe(true)
  await expect(page.locator('#cin')).toHaveValue('未写完的日记')
  await page.close()
  const next = await context.newPage()
  await next.goto('/')
  await expect.poll(() => next.evaluate(async () => Boolean(await caches.match('/assets/obsolete.js')))).toBe(false)
})
