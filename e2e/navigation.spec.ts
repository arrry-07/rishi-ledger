import { expect, go, test } from './app'

for (const method of ['hash', 'link', 'shortcut', 'last']) test('关闭抽屉后立即导航只保留最后目标 ' + method, async ({ app }) => {
  await go(app, 'calendar')
  await app.click('.cc.tdy')
  await app.locator('.drw .dh button').evaluate((button: HTMLButtonElement, action) => {
    const go = history.go.bind(history)
    history.go = (delta) => {
      history.go = go
      go(delta)
      if (action === 'shortcut' || action === 'last') window.dispatchEvent(new KeyboardEvent('keydown', { key: '3' }))
      if (action === 'link') document.querySelector<HTMLAnchorElement>('.nav a[href="#review"]')!.click()
      if (action === 'hash' || action === 'last') location.hash = 'review'
    }
    button.click()
  }, method)
  await expect(app.locator(method === 'shortcut' ? '.rpt' : '.tl')).toBeVisible()
  await app.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await expect(app).toHaveURL(method === 'shortcut' ? /#insights$/ : /#review$/)
  await app.goBack()
  await expect(app.locator('.cal')).toBeVisible()
  await app.goBack()
  await expect(app.locator('#cin')).toBeVisible()
})

test('补一条读取草稿后自动聚焦', async ({ app }) => {
  await go(app, 'calendar')
  await app.click('.vh .pri')
  await expect(app.locator('#cin-drawer')).toBeFocused()
})

test('命令面板等目标挂载后聚焦和滚动', async ({ app }) => {
  await go(app, 'calendar')
  await app.evaluate(() => {
    const original = window.setTimeout
    window.setTimeout = ((handler: TimerHandler, ms?: number, ...args: unknown[]) =>
      original(handler, ms === 60 ? 60000 : ms, ...args)) as typeof window.setTimeout
  })
  await app.keyboard.press('Control+k')
  await app.getByText('写一段话记账', { exact: true }).click()
  await expect(app.locator('#cin')).toBeFocused()
  await app.keyboard.press('Control+k')
  await app.getByText('备份和导出', { exact: true }).click()
  await expect(app.locator('#set-backup')).toBeInViewport()
})

test('关闭抽屉后零到一毫秒改 hash，连续八次不丢导航', async ({ app }) => {
  test.setTimeout(60000)
  await go(app, 'calendar')
  for (let i = 0; i < 8; i++) {
    await app.click('.cc.tdy')
    await app.locator('.drw .dh button').evaluate((button: HTMLButtonElement, delay) => {
      button.click()
      setTimeout(() => { location.hash = 'review' }, delay)
    }, i % 2)
    await expect(app.locator('.tl')).toBeVisible()
    await app.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    await expect(app).toHaveURL(/#review$/)
    await app.goBack()
    await expect(app.locator('.cal')).toBeVisible()
  }
  await app.goBack()
  await expect(app.locator('#cin')).toBeVisible()
})
