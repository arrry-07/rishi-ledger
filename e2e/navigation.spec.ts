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
  await app.locator('.pal').getByText('备份', { exact: true }).click()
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

test('跨两格后退再前进保留浏览器落点，快捷键可继续使用', async ({ app }) => {
  await go(app, 'calendar')
  await app.click('.cc.tdy')
  await expect(app.locator('.drw')).toBeVisible()
  await app.evaluate(() => history.go(-2))
  await expect(app.locator('#cin')).toBeVisible()
  await expect(app.locator('.drw')).toHaveCount(0)
  await app.evaluate(() => history.go(2))
  await expect(app.locator('.cal')).toBeVisible()
  await expect(app.locator('.drw')).toHaveCount(0)
  await app.evaluate(() => (document.activeElement as HTMLElement)?.blur())
  await app.keyboard.press('5')
  await expect(app.locator('.pots')).toBeVisible()
})

test('跨格后退后新导航可用，丢失回退事件也能恢复', async ({ app }) => {
  await go(app, 'calendar')
  await app.click('.vh .pri')
  await expect(app.locator('#cin-drawer')).toBeVisible()
  await app.evaluate(() => history.go(-2))
  await expect(app.locator('#cin')).toBeVisible()
  await app.keyboard.press('5')
  await expect(app.locator('.pots')).toBeVisible()
  await app.keyboard.press('Control+k')
  await app.evaluate(() => { history.go = () => {} })
  await app.getByText('去设置', { exact: true }).click()
  await expect(app.locator('.set')).toBeVisible()
  await app.keyboard.press('1')
  await expect(app.locator('#cin')).toBeVisible()
})

test('设置页内命令跳转在退栈恢复滚动后仍可见', async ({ app }) => {
  await app.setViewportSize({ width: 1280, height: 500 })
  for (let i = 0; i < 4; i++) {
    await go(app, 'settings', 'budget')
    // 打开后下一帧会把标题对齐一次，等它对齐完再滚
    await expect(app.locator('#set-budget h2').first()).toBeFocused()
    await app.evaluate(() => window.scrollTo(0, 9999))
    await expect.poll(() => app.evaluate(() => window.scrollY)).toBeGreaterThan(100)
    await app.keyboard.press('Control+k')
    await app.locator('.pal').getByText('备份', { exact: true }).click()
    await expect(app.locator('.pal')).toHaveCount(0)
    await app.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    await expect(app.locator('#set-backup h2').first()).toBeFocused()
    await expect(app.locator('#set-backup h2').first()).toBeInViewport({ ratio: 1 })
  }
})

test('抽屉打开时刷新，首次后退直接回到上一页', async ({ app }) => {
  await go(app, 'calendar')
  await app.click('.cc.tdy')
  await expect(app.locator('.drw')).toBeVisible()
  await app.reload()
  await expect(app.locator('.cal')).toBeVisible()
  await app.goBack()
  await expect(app.locator('#cin')).toBeVisible()
})

test('退栈超时后补上等待期间新开弹层的历史项', async ({ app }) => {
  await go(app, 'calendar')
  await app.click('.cc.tdy')
  await app.locator('.drw .dh button').evaluate((button: HTMLButtonElement) => {
    history.go = () => {}
    button.click()
  })
  await expect(app.locator('.drw')).toHaveCount(0)
  await app.keyboard.press('Control+k')
  await expect(app.locator('.pal')).toBeVisible()
  await app.clock.fastForward(1000)
  await expect.poll(() => app.evaluate(() => history.state?.folioDepth)).toBe(1)
  await app.goBack()
  await expect(app.locator('.pal')).toHaveCount(0)
  await expect(app.locator('.cal')).toBeVisible()
  await expect(app.locator('.drw')).toHaveCount(0)
})

test('页面刚画出来就跳转，不会停在旧页', async ({ app }) => {
  // 赶在监听挂上之前改地址，并吞掉这一次事件，等同于事件来得太早
  await app.addInitScript(() => {
    addEventListener('hashchange', (event) => event.stopImmediatePropagation(), { once: true })
    new MutationObserver((_, observer) => {
      if (!document.querySelector('#root > *')) return
      observer.disconnect()
      location.hash = 'calendar'
    }).observe(document, { childList: true, subtree: true })
  })
  await app.reload()
  await expect(app).toHaveURL(/#calendar$/)
  await expect(app.locator('.cal')).toBeVisible()
})
