import type { Page } from '@playwright/test'
import { expect, go, record, test } from './app'

/** 月历、洞察、回顾、攒钱四页 v3 版面的行为。 */

const clearDemo = async (app: Page) => {
  await app.click('.demo button')
  await expect(app.locator('.demo')).toHaveCount(0)
}
/** 页面里正在跑的脚本动画（换月横移这类），不算样式表里的进场。 */
const moving = (app: Page, selector: string) => app.evaluate((target) => document.querySelector(target)!.getAnimations().filter((item) => !(item instanceof CSSAnimation) && !(item instanceof CSSTransition)).length, selector)

test.describe('月历', () => {
  test('花钱的日子铺蓝色，收入只点绿点，空日子留格子', async ({ app }) => {
    await clearDemo(app)
    await record(app, '工资收入 8000 元')
    await record(app, '昨天午餐 20 元')
    await go(app, 'calendar')
    const cell = (day: number) => app.locator(`.cc[aria-label^="12月${day}日"]`)
    await expect(cell(19)).toHaveClass(/out/)
    await expect(cell(19).locator('.got')).toHaveCount(0)
    await expect(cell(20)).not.toHaveClass(/out/)
    await expect(cell(20).locator('.got')).toHaveCount(1)
    await expect(cell(20).locator('.n')).toContainText('+8,000')
    const paint = (day: number) => cell(day).evaluate((node) => getComputedStyle(node).backgroundColor)
    expect(await paint(20)).toBe(await paint(18))
    expect(await paint(19)).not.toBe(await paint(18))
  })

  test('点某天，抽屉里是和今日页一样的账目列表', async ({ app }) => {
    await go(app, 'calendar')
    await app.click('.cc[aria-label^="12月15日"]')
    const lists = app.locator('.drw .card.list')
    await expect(lists).toHaveCount(2)
    await expect(lists.first()).toContainText('讨论毕业设计的晚上')
    await expect(lists.last()).toContainText('这天的账')
    await expect(lists.last().locator('.tx')).toContainText('打印和装订')
  })

  test('点箭头换月时整块横移，方向键翻月和减少动态效果时不动', async ({ app }) => {
    await go(app, 'calendar')
    await app.getByRole('button', { name: '前一月' }).click()
    expect(await moving(app, '.month')).toBe(1)
    await app.locator('.month').evaluate((node) => Promise.all(node.getAnimations().map((item) => item.finished)))
    await app.keyboard.press('ArrowRight')
    await expect(app.locator('.vh h1')).toHaveText('2026年12月')
    expect(await moving(app, '.month')).toBe(0)
    await app.emulateMedia({ reducedMotion: 'reduce' })
    await app.getByRole('button', { name: '前一月' }).click()
    await expect(app.locator('.vh h1')).toHaveText('2026年11月')
    expect(await moving(app, '.month')).toBe(0)
  })
})
