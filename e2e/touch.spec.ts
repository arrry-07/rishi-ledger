import { expect, go, picture, record, test } from './app'
import type { Locator, Page } from '@playwright/test'

/** 手机上点图标不许冒出方框；键盘的焦点框和原有动效照旧。 */
test.use({ hasTouch: true, viewport: { width: 390, height: 844 }, isMobile: async ({ browserName }, use) => use(browserName === 'chromium') })

const style = (node: Locator, property: string) => node.evaluate((element, name) => getComputedStyle(element).getPropertyValue(name), property)
const outline = (node: Locator) => style(node, 'outline-style')
/** 页面上现在画着焦点框的东西。 */
const ringed = (page: Page) => page.evaluate(() => [...document.querySelectorAll(':focus-visible')].filter((node) => !node.matches('input, textarea') && getComputedStyle(node).outlineStyle !== 'none').map((node) => node.outerHTML.slice(0, 80)))

test('每一页能点的东西，点按高亮都是透明的', async ({ app }) => {
  // 只有手机浏览器和 Chrome 认这个属性，桌面版 WebKit、Firefox 没有
  test.skip(!await app.evaluate(() => CSS.supports('-webkit-tap-highlight-color', 'transparent')))
  for (const route of ['today', 'calendar', 'insights', 'review', 'savings', 'settings'] as const) {
    await go(app, route)
    const shown = await app.evaluate(() => [...document.querySelectorAll('button, a, summary, label')].filter((node) => getComputedStyle(node).getPropertyValue('-webkit-tap-highlight-color') !== 'rgba(0, 0, 0, 0)').map((node) => node.outerHTML.slice(0, 80)))
    expect(shown, route).toEqual([])
  }
})

test('点图标换页、翻日期、开关弹层，都不留下焦点框', async ({ app }) => {
  const settled = async (step: string) => expect(await ringed(app), step).toEqual([])
  await app.locator('.moods button').nth(2).tap()
  await settled('心情')
  await app.getByLabel('前一天').tap()
  await settled('前一天')
  await app.getByRole('button', { name: '回到今天' }).tap()
  await settled('回到今天')
  await app.locator('.day .tx').first().tap()
  await app.locator('.drw').getByRole('button', { name: '关闭' }).tap()
  await expect(app.locator('.drw')).toHaveCount(0)
  await settled('开关账目')
  for (const name of ['月历', '洞察', '回顾', '今日']) {
    await app.locator('.tab a', { hasText: name }).tap()
    await expect(app.locator('.tab a[aria-current]')).toContainText(name)
    await settled(`底栏${name}`)
  }
  await app.locator('.top').getByLabel('设置').tap()
  for (const id of ['budget', 'backup']) {
    await app.locator(`#row-${id}`).tap()
    const title = app.locator(`#set-${id} h2`).first()
    await expect(title).toBeFocused()
    expect(await outline(title), id).toBe('none')
    await app.locator('.set .up').tap()
    await expect(app.locator(`#row-${id}`)).toBeFocused()
    await settled(`从 ${id} 回目录`)
  }
})

test('打开就点设置项，标题上不画框', async ({ app }) => {
  // Safari 只在此前什么都没聚焦过时，才把脚本挪过去的焦点当键盘焦点来画
  await go(app, 'settings')
  await app.locator('#row-budget').tap()
  const title = app.locator('#set-budget h2').first()
  await expect(title).toBeFocused()
  expect(await outline(title)).toBe('none')
})

test('先点按过再用键盘，焦点框照样看得见', async ({ app }) => {
  await go(app, 'settings')
  await app.locator('.top .brand').tap()
  await go(app, 'settings')
  await app.locator('#row-accounts').focus()
  await app.keyboard.press('Enter')
  const title = app.locator('#set-accounts h2').first()
  await expect(title).toBeFocused()
  expect(await outline(title)).toBe('solid')
  await go(app, 'today')
  await app.locator('.moods button').first().focus()
  await app.keyboard.press('Tab')
  const next = app.locator('.moods button').nth(1)
  await expect(next).toBeFocused()
  expect(await outline(next)).toBe('solid')
  // 框跟着按钮本身的圆形走
  expect(await style(next, 'border-top-left-radius')).toBe('50%')
})

test('顶栏当前页的底是圆的', async ({ app }) => {
  for (const name of ['攒钱', '设置']) {
    const link = app.locator('.top').getByLabel(name)
    await link.tap()
    await expect(link).toHaveAttribute('aria-current', 'page')
    expect(parseFloat(await style(link, 'border-top-left-radius'))).toBeGreaterThanOrEqual((await link.boundingBox())!.height / 2)
  }
})

test('底栏滑块滑动时一直是胶囊，心情轻弹还在', async ({ app }) => {
  // 记下播过的动画；底栏滑块停住，一帧一帧量
  await app.evaluate(() => {
    const animate = Element.prototype.animate
    const played: string[] = []
    const glides: Animation[] = []
    Object.assign(window, { played, glides })
    Element.prototype.animate = function (...args) {
      const run = animate.apply(this, args)
      const id = (args[1] as KeyframeAnimationOptions).id ?? ''
      played.push(id)
      if (id === 'glide' && this.closest('.tab')) { run.pause(); glides.push(run) }
      return run
    }
  })
  const glides = () => app.evaluate(() => (window as unknown as { glides: Animation[] }).glides.length)
  for (const [index, name] of ['回顾', '月历', '今日'].entries()) {
    await app.locator('.tab a', { hasText: name }).tap()
    await expect.poll(glides, name).toBe(index + 1)
    const frames = await app.locator('.tab a[aria-current]').evaluate((link) => {
      const run = (window as unknown as { glides: Animation[] }).glides.at(-1)!
      const seen = [0, 40, 110, 200].map((time) => {
        run.currentTime = time
        const pill = getComputedStyle(link, '::before')
        const move = new DOMMatrix(pill.transform === 'none' ? undefined : pill.transform)
        return { width: parseFloat(pill.width) * move.a, height: parseFloat(pill.height) * move.d, rise: move.f, radius: pill.borderTopLeftRadius }
      })
      run.finish()
      return seen
    })
    for (const frame of frames) {
      expect(Math.abs(frame.width - 48), name).toBeLessThan(2)
      expect(Math.abs(frame.height - 27), name).toBeLessThan(2)
      expect(Math.abs(frame.rise), name).toBeLessThan(2)
      expect(frame.radius).toBe('99px')
    }
  }
  await app.locator('.moods button').nth(3).tap()
  await expect.poll(() => app.evaluate(() => (window as unknown as { played: string[] }).played)).toContain('pop')
})

test('看大图时点过的箭头不留方底', async ({ app }) => {
  await app.locator('.composer input[type=file]').setInputFiles([await picture(app, 'red'), await picture(app, 'blue')])
  await expect(app.locator('.composer .ph img')).toHaveCount(2)
  await record(app, '和同学去看日落，很开心')
  await go(app, 'review')
  await app.locator('.wall').getByRole('button').first().tap()
  const remove = app.locator('.lb').getByLabel('移除这张图片')
  await expect(remove).toBeVisible()
  // 只有模拟成没有悬停的手机才验得出来；Firefox 和 WebKit 模拟触屏时仍报告有悬停
  test.skip(await app.evaluate(() => matchMedia('(hover: hover)').matches), '这个浏览器仍报告支持悬停')
  // 手机点完以后 :hover 会一直挂着，窄屏顶上的图标本来没有底
  await remove.hover()
  expect(await style(remove, 'background-color')).toBe('rgba(0, 0, 0, 0)')
})

test('手机横移时底栏不掉出屏幕，页面不被撑宽', async ({ app }) => {
  await app.evaluate(() => {
    const animate = Element.prototype.animate
    Object.assign(window, { paused: [] })
    Element.prototype.animate = function (...args) {
      const run = animate.apply(this, args)
      const id = (args[1] as KeyframeAnimationOptions).id ?? ''
      if (id === 'push' || id === 'slip' || this.classList.contains('month')) { run.pause(); run.currentTime = 0; (window as unknown as { paused: Animation[] }).paused.push(run) }
      return run
    }
  })
  const baseTop = await app.locator('.tab').evaluate((el) => Math.round(el.getBoundingClientRect().top))
  const check = async (step: string) => {
    const got = await app.evaluate(() => ({ top: Math.round(document.querySelector('.tab')!.getBoundingClientRect().top), width: document.documentElement.scrollWidth, inner: window.innerWidth }))
    expect(got, step).toEqual({ top: baseTop, width: 390, inner: 390 })
    await app.evaluate(() => { for (const run of (window as unknown as { paused: Animation[] }).paused.splice(0)) run.finish() })
  }
  await go(app, 'settings')
  await app.locator('#row-accounts').tap()
  await expect(app.locator('#set-accounts')).toBeVisible()
  await check('设置进详情')
  await go(app, 'calendar')
  await app.getByLabel('后一月').tap()
  await expect.poll(() => app.evaluate(() => (window as unknown as { paused: Animation[] }).paused.length)).toBeGreaterThan(0)
  await check('月历后一月')
})
