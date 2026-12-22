import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test as base, expect, type Page } from '@playwright/test'

/** 所有用例都从这一刻开始，「今天」「12 月 10 日」才有固定答案。 */
export const NOW = new Date('2026-12-20T12:00:00+08:00')

/**
 * 每个用例一个全新的浏览器环境，打开时带演示账本。
 * 页面报错，或者向本站以外的地址发请求，用例都算失败。
 * 模拟接口故意返回的错误除外，浏览器会把它记进控制台。
 */
export const test = base.extend<{ app: Page }>({
  // WebKit 的隐私环境不让 IndexedDB 存图片，换成用完就删的临时磁盘环境，和真实 Safari 一样
  context: async ({ context, playwright, browserName, baseURL, viewport, locale, timezoneId, serviceWorkers, hasTouch, isMobile, contextOptions }, use) => {
    if (browserName !== 'webkit') return use(context)
    const disk = await playwright.webkit.launchPersistentContext('', { ...contextOptions, baseURL, viewport, locale, timezoneId, serviceWorkers, hasTouch, isMobile })
    await use(disk)
    await disk.close()
  },
  app: async ({ page, baseURL, browserName }, use) => {
    const problems: string[] = []
    // 用例故意给坏字体时，Firefox 会往控制台报字体错误，别的浏览器不报
    const badFont = (text: string) => browserName === 'firefox' && text.includes('downloadable font: rejected by sanitizer')
    page.on('pageerror', (error) => problems.push(`页面异常：${error}`))
    page.on('console', (message) => { if (message.type() === 'error' && !badFont(message.text()) && !message.location().url.includes('/local-api/') && !message.location().url.includes('/api/ai/chat') && !message.location().url.includes('/api/ledger')) problems.push(`控制台报错：${message.text()} ${message.location().url}`) })
    page.on('dialog', (dialog) => void dialog.accept())
    await page.route((url) => url.protocol.startsWith('http') && url.origin !== baseURL, (route) => { problems.push(`访问了外部地址：${route.request().url()}`); return route.abort() })
    await page.clock.install({ time: NOW })
    await page.goto('/')
    await expect(page.locator('#cin')).toBeVisible()
    await use(page)
    expect(problems).toEqual([])
  }
})
export { expect }

const READY = { today: '#cin', calendar: '.cal', insights: '.rpt', review: '.tl', savings: '.pots', settings: '.set' }
/** 设置每项有自己的地址，第三个参数就是 #settings/ 后面那段。 */
export async function go(page: Page, route: keyof typeof READY, section?: string) {
  await page.evaluate((hash) => { location.hash = hash }, section ? `${route}/${section}` : route)
  await expect(page.locator(section ? `#set-${section}` : READY[route])).toBeVisible()
}

/** 清单底下的「记下这 N 条」。 */
export const confirm = (page: Page) => page.locator('.review').getByRole('button', { name: /^记下/ })

/** 只用本地规则：写一段话，边写边列，点一次「记下」入账。 */
export async function record(page: Page, text: string) {
  await page.fill('#cin', text)
  await confirm(page).click()
  await expect(page.locator('.review')).toHaveCount(0)
  // 清单先收起，账本随后才刷新；存完之前输入框是停用的
  await expect(page.locator('.composer[inert]')).toHaveCount(0)
}

export const undo = (page: Page) => page.locator('.toast button').click()

/** 影子一放上页面就量下来，量的是它第一眼的样子。 */
export async function shadows(page: Page, selector: string, measure: (node: HTMLElement) => unknown) {
  await page.evaluate(([target, code]) => {
    const seen: unknown[] = []
    const counted = new Set<Node>()
    Object.assign(window, { seen })
    const look = new Function(`return (${code})`)() as (node: HTMLElement) => unknown
    new MutationObserver((changes) => {
      for (const node of changes.flatMap((change) => [...change.addedNodes])) if (node instanceof HTMLElement) {
        const hit = node.matches(target) ? node : node.querySelector<HTMLElement>(target)
        if (hit && !counted.has(hit)) { counted.add(hit); seen.push(look(hit)) }
      }
    }).observe(document.body, { childList: true, subtree: true })
  }, [selector, measure.toString()] as const)
  return () => page.evaluate(() => (window as unknown as { seen: unknown[] }).seen)
}

/** 现画一张纯色 PNG，仓库里不用放测试图片。 */
export async function picture(page: Page, color: string) {
  const data = await page.evaluate((fill) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 320, height: 240 })
    const pen = canvas.getContext('2d')!
    pen.fillStyle = fill
    pen.fillRect(0, 0, 320, 240)
    return canvas.toDataURL('image/png').split(',')[1]!
  }, color)
  return { name: `${color}.png`, mimeType: 'image/png', buffer: Buffer.from(data, 'base64') }
}

/** 假的大模型接口：只在本机临时端口上应答，用来代替 Magpie 和本地模型。 */
export async function fakeModel(reply: () => { status?: number; content?: string }) {
  const requests: Array<{ path?: string; body: { model?: string } }> = []
  const server: Server = createServer((request, response) => {
    let body = ''
    request.on('data', (chunk) => { body += chunk })
    request.on('end', () => {
      requests.push({ path: request.url, body: JSON.parse(body) })
      const { status = 200, content } = reply()
      response.writeHead(status, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify(status === 200 ? { choices: [{ message: { content } }] } : { error: { message: '模拟故障' } }))
    })
  })
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, requests, close: () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections() }) }
}
