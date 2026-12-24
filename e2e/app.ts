import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test as base, expect, type Locator, type Page } from '@playwright/test'

/** 所有用例都从这一刻开始，「今天」「12 月 10 日」才有固定答案。 */
export const NOW = new Date('2026-12-20T12:00:00+08:00')

/**
 * 每个用例一个全新的浏览器环境，打开时带演示账本。
 * 页面报错，或者向本站以外的地址发请求，用例都算失败。
 * 模拟接口故意返回的错误除外，浏览器会把它记进控制台。
 */
async function setupFreshPage(page: Page, baseURL: string | undefined, browserName: string): Promise<string[]> {
  const problems: string[] = []
  // 用例故意给坏字体时，Firefox 会往控制台报字体错误，别的浏览器不报
  const badFont = (text: string) => browserName === 'firefox' && text.includes('downloadable font: rejected by sanitizer')
  page.on('pageerror', (error) => problems.push(`页面异常：${error}`))
  page.on('console', (message) => { if (message.type() === 'error' && !badFont(message.text()) && !message.location().url.includes('/local-api/') && !message.location().url.includes('/api/ai/chat') && !message.location().url.includes('/api/ledger') && !message.location().url.includes('/api/account')) problems.push(`控制台报错：${message.text()} ${message.location().url}`) })
  page.on('dialog', (dialog) => void dialog.accept())
  await mockNoAccount(page)
  await page.route((url) => url.protocol.startsWith('http') && url.origin !== baseURL, (route) => { problems.push(`访问了外部地址：${route.request().url()}`); return route.abort() })
  await page.clock.install({ time: NOW })
  await page.goto('/')
  await expect(page.locator('#cin')).toBeVisible()
  return problems
}

export const test = base.extend<{ app: Page; emptyApp: Page }>({
  // WebKit 的隐私环境不让 IndexedDB 存图片，换成用完就删的临时磁盘环境，和真实 Safari 一样
  context: async ({ context, playwright, browserName, baseURL, viewport, locale, timezoneId, serviceWorkers, hasTouch, isMobile, contextOptions }, use) => {
    if (browserName !== 'webkit') return use(context)
    const disk = await playwright.webkit.launchPersistentContext('', { ...contextOptions, baseURL, viewport, locale, timezoneId, serviceWorkers, hasTouch, isMobile })
    await use(disk)
    await disk.close()
  },
  emptyApp: async ({ page, baseURL, browserName }, use) => {
    const problems = await setupFreshPage(page, baseURL, browserName)
    await use(page)
    expect(problems).toEqual([])
  },
  app: async ({ page, baseURL, browserName }, use) => {
    const problems = await setupFreshPage(page, baseURL, browserName)
    // 真实启动默认空账本；需要预置数据的存量用例通过真实「载入演示」入口准备数据，再刷新清掉本次撤销与提示条。
    await page.evaluate(() => { location.hash = '#settings/reset' })
    await expect(page.locator('#set-reset')).toBeVisible()
    await page.locator('#set-reset').getByRole('button', { name: '载入' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '载入演示' }).click()
    await expect(page.locator('.toast')).toContainText('演示账本已载入')
    await page.goto('/')
    await expect(page.locator('#cin')).toBeVisible()
    await expect(page.locator('.demo')).toBeVisible()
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

export async function clearDemo(app: Page) {
  await app.click('.demo button')
  await app.getByRole('dialog').getByRole('button', { name: '清空这台' }).click()
  await expect(app.locator('.demo')).toHaveCount(0)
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
  // 退出时的清单影子仍占位置，移除后等下面的账本停止位移
  await page.locator('.composer [data-leaving="review"]').waitFor({ state: 'detached' })
  const day = await page.locator('.today .day').elementHandle()
  try {
    await day.waitForElementState('stable')
  } finally {
    await day.dispose()
  }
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

/** 查账号时回「这本账还没有账号」，和 Worker 一样。 */
const mockNoAccount = (page: Page) => page.route('**/api/account', (route) => route.fulfill({ status: 404, json: { error: 'not_found' } }))

/** 「账号和同步」里直接用同步码的那部分默认收着。 */
export const openSyncCode = (card: Locator) => card.getByText('用同步码', { exact: true }).click()

/**
 * 模拟 /api/account，规则照 worker/account.ts。ledgers 传 mockCloudLedger 的那个 store；
 * 两台设备传同一个 accounts 和 ledgers 就是同一个云端。
 */
export async function mockAccounts(page: Page, ledgers: Map<string, unknown>, accounts = new Map<string, { ledger: string; authKey: string; wrappedCode: string }>()) {
  const state = { offline: false, lockedSeconds: 0, registers: 0, hold: null as Promise<void> | null }
  await page.route((url) => url.pathname === '/api/account' || url.pathname.startsWith('/api/account/'), async (route) => {
    if (state.offline) return route.abort('failed')
    const req = route.request()
    const action = new URL(req.url()).pathname.slice('/api/account'.length)
    const ledger = req.headers()['authorization'] ?? ''
    const reply = (status: number, json: object, headers: Record<string, string> = {}) => route.fulfill({ status, json, headers })
    const owned = [...accounts].find(([, item]) => item.ledger === ledger)
    if (!action) return owned && ledgers.has(ledger) ? reply(200, { username: owned[0] }) : reply(404, { error: 'not_found' })
    const { username, authKey, wrappedCode } = req.postDataJSON() as { username: string; authKey: string; wrappedCode: string }
    const found = accounts.get(username)
    if (action === '/login') {
      if (state.lockedSeconds) return reply(429, { error: 'locked' }, { 'Retry-After': String(state.lockedSeconds) })
      return found && ledgers.has(found.ledger) && found.authKey === authKey ? reply(200, { wrappedCode: found.wrappedCode }) : reply(401, { error: 'invalid_credentials' })
    }
    if (action === '/register') {
      state.registers += 1
      await state.hold
      if (!ledgers.has(ledger)) return reply(403, { error: 'forbidden' })
      if (found && ledgers.has(found.ledger) && found.ledger !== ledger) return reply(409, { error: 'username_taken' })
      if (owned && owned[0] !== username) return reply(409, { error: 'ledger_has_account' })
      accounts.set(username, { ledger, authKey, wrappedCode })
      return reply(201, { username })
    }
    if (!found || found.ledger !== ledger) return reply(403, { error: 'forbidden' })
    accounts.set(username, { ledger, authKey, wrappedCode })
    return reply(200, { username })
  })
  return { accounts, state }
}

/** 模拟 /api/ledger。两台设备传同一个 store 就是同一个云端。账号默认没有，要账号的用例之后再挂 mockAccounts。 */
export async function mockCloudLedger(page: Page, store = new Map<string, { revision: number; body: Buffer }>(), setupCode = 'demo-setup') {
  const state = { offline: false, skewMs: 0, revisions: [] as number[], reads: 0, hold: null as Promise<void> | null }
  await mockNoAccount(page)
  await page.route('**/api/ledger', async (route) => {
    if (state.offline) return route.abort('failed')
    const req = route.request()
    const auth = req.headers()['authorization'] ?? ''
    const headers = { 'Cache-Control': 'no-store', 'X-Server-Time': String(Date.now() + state.skewMs) }
    if (!auth.startsWith('Bearer ')) return route.fulfill({ status: 401, headers, contentType: 'application/json', body: JSON.stringify({ error: 'unauthorized' }) })
    if (req.method() === 'GET') {
      state.reads += 1
      await state.hold
      const entry = store.get(auth)
      if (!entry) return route.fulfill({ status: 404, headers, contentType: 'application/json', body: JSON.stringify({ error: 'not_found' }) })
      return route.fulfill({ status: 200, headers: { ...headers, ETag: `"${entry.revision}"` }, contentType: 'application/octet-stream', body: entry.body })
    }
    if (req.method() === 'PUT') {
      const body = req.postDataBuffer() ?? Buffer.alloc(0)
      const ifNoneMatch = req.headers()['if-none-match']
      const ifMatch = req.headers()['if-match']
      if (ifNoneMatch === '*') {
        if (req.headers()['x-setup-code'] !== setupCode) return route.fulfill({ status: 403, headers, contentType: 'application/json', body: JSON.stringify({ error: 'forbidden' }) })
        if (store.has(auth)) return route.fulfill({ status: 412, headers, contentType: 'application/json', body: JSON.stringify({ error: 'precondition_failed' }) })
        store.set(auth, { revision: 1, body })
        state.revisions.push(1)
        return route.fulfill({ status: 201, headers: { ...headers, ETag: '"1"' }, contentType: 'application/json', body: JSON.stringify({ revision: 1, updatedAt: Date.now() }) })
      }
      const entry = store.get(auth)
      if (!entry || ifMatch !== `"${entry.revision}"`) return route.fulfill({ status: 412, headers, contentType: 'application/json', body: JSON.stringify({ error: 'precondition_failed' }) })
      const next = entry.revision + 1
      store.set(auth, { revision: next, body })
      state.revisions.push(next)
      return route.fulfill({ status: 200, headers: { ...headers, ETag: `"${next}"` }, contentType: 'application/json', body: JSON.stringify({ revision: next, updatedAt: Date.now() }) })
    }
    if (req.method() === 'DELETE') {
      store.delete(auth)
      return route.fulfill({ status: 204, headers })
    }
    return route.fulfill({ status: 405, headers })
  })
  return { store, state }
}
