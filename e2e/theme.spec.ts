import type { Page } from '@playwright/test'
import { expect, go, test } from './app'

// only light 的计算值，三个引擎都序列化成 light only
const PAPER = { look: 'paper', meta: 'only light', theme: '#f4f0e8', scheme: 'light only', bg: 'rgb(244, 240, 232)', ink: 'rgb(27, 24, 19)' }
const SWISS = { look: 'swiss', meta: 'only light', theme: '#ffffff', scheme: 'light only', bg: 'rgb(255, 255, 255)', ink: 'rgb(0, 0, 0)' }
const NIGHT = { look: 'night', meta: 'dark', theme: '#171510', scheme: 'dark', bg: 'rgb(23, 21, 16)', ink: 'rgb(243, 237, 223)' }

const shown = (page: Page) => page.evaluate(() => {
  const meta = (name: string) => document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content
  const body = getComputedStyle(document.body)
  return { look: document.documentElement.dataset.look, meta: meta('color-scheme'), theme: meta('theme-color'), scheme: getComputedStyle(document.documentElement).colorScheme, bg: body.backgroundColor, ink: body.color }
})
const expectShown = (page: Page, value: typeof PAPER) => expect.poll(() => shown(page)).toEqual(value)

async function choose(page: Page, name: string, skin: string) {
  // 点整个选项：跟随系统的小样盖在单选框上面
  await page.locator('.looks label').filter({ has: page.getByRole('radio', { name }) }).click()
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('rishi-look') ?? '{}').skin)).toBe(skin)
}

for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  test(`系统深色、${width} 宽：浅色主题仍是浅色，切换和刷新后都对`, async ({ app }) => {
    await app.setViewportSize({ width, height })
    await app.emulateMedia({ colorScheme: 'dark' })
    await go(app, 'settings', 'look')
    for (const [name, skin, value] of [['夜读', 'night', NIGHT], ['纸本', 'paper', PAPER], ['瑞士', 'swiss', SWISS], ['跟随系统', 'auto', NIGHT]] as const) {
      await choose(app, name, skin)
      await expectShown(app, value)
      await app.reload()
      await expect(app.getByRole('radio', { name })).toBeChecked()
      await expectShown(app, value)
    }
    await app.emulateMedia({ colorScheme: 'light' })
    await expectShown(app, PAPER)
    await app.emulateMedia({ colorScheme: 'dark' })
    await expectShown(app, NIGHT)
    // 跟随系统正处在夜里，导出图片默认也用深色底
    await go(app, 'insights')
    await expect(app.getByRole('button', { name: '深色' })).toHaveAttribute('aria-pressed', 'true')
  })
}

// 手机 Chrome 的强制深色只改画出来的颜色，getComputedStyle 看不出来，只能量屏幕像素
test('浏览器强制深色时，纸本和瑞士画出来的颜色不变', async ({ app, browserName }) => {
  test.skip(browserName !== 'chromium', '只有 Chromium 能模拟强制深色')
  await app.setViewportSize({ width: 390, height: 844 })
  await app.emulateMedia({ colorScheme: 'dark' })
  const devtools = await app.context().newCDPSession(app)
  const pixel = async () => {
    const shot = (await app.screenshot({ clip: { x: 2, y: 500, width: 1, height: 1 } })).toString('base64')
    return app.evaluate(async (data) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob())
      const pen = new OffscreenCanvas(1, 1).getContext('2d')!
      pen.drawImage(image, 0, 0)
      return `rgb(${[...pen.getImageData(0, 0, 1, 1).data].slice(0, 3).join(', ')})`
    }, shot)
  }
  await go(app, 'settings', 'look')
  await devtools.send('Emulation.setAutoDarkModeOverride', { enabled: true })
  for (const [name, skin, value] of [['瑞士', 'swiss', SWISS], ['纸本', 'paper', PAPER]] as const) {
    await choose(app, name, skin)
    await app.reload()
    await expect(app.locator('html')).toHaveAttribute('data-look', value.look)
    await go(app, 'today')
    await expect.poll(pixel).toBe(value.bg)
    await go(app, 'settings', 'look')
  }
})
