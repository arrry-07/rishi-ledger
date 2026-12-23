import type { Page } from '@playwright/test'
import { confirm, expect, go, picture, test } from './app'

const entry = JSON.stringify({ kind: 'entry', transactions: [{ type: 'expense', amount: 22, category: '交通', account: '微信', note: '打车' }], journals: [] })
const bill = JSON.stringify({ kind: 'entry', transactions: [{ type: 'expense', amount: 87.5, category: '购物', account: '支付宝', note: '测试超市小票' }], journals: [] })

interface Seen { auth?: string; body: { model?: string; thinking?: unknown; messages: Array<{ content: unknown }> } }

/** 拦住同源的智谱转发，不会发到智谱。reply 拿到这是第几次请求。 */
async function relay(page: Page, reply: (count: number, seen: Seen) => { status?: number; content?: string }) {
  const seen: Seen[] = []
  await page.route('**/api/ai/chat', async (route) => {
    const request = route.request()
    const item: Seen = { auth: request.headers().authorization, body: request.postDataJSON() }
    seen.push(item)
    const { status = 200, content } = reply(seen.length, item)
    await route.fulfill(status === 200 ? { json: { choices: [{ message: { content } }] } } : { status, json: { error: { message: '模拟故障' } } })
  })
  return seen
}

const isImage = (item: Seen) => item.body.messages.some((message) => Array.isArray(message.content))
const card = (page: Page) => page.locator('#set-read')

async function saveKey(page: Page, key: string) {
  await go(page, 'settings', 'read')
  await card(page).getByLabel('智谱 Key').fill(key)
  await card(page).getByRole('button', { name: '保存' }).click()
  await expect(card(page).getByRole('status')).toContainText('已保存。之后先问智谱')
}

const attach = async (page: Page) => {
  await page.locator('.composer input[type=file]').setInputFiles([await picture(page, 'teal')])
  await expect(page.locator('.composer .ph > div')).toHaveCount(1)
}

test.describe('智谱', () => {
  test('全新浏览器默认选中智谱，没填 Key 时用本地规则且不发请求', async ({ app }) => {
    const requests: string[] = []
    app.on('request', (request) => { if (request.url().includes('/api/ai/')) requests.push(request.url()) })
    await go(app, 'settings', 'read')
    await expect(card(app).getByRole('radio', { name: '智谱', exact: true })).toBeChecked()
    await expect(card(app).getByLabel('文字模型')).toHaveValue('glm-4.7-flash')
    await expect(card(app).getByLabel('图片模型')).toHaveValue('glm-4.6v-flash')
    await expect(card(app).getByRole('button', { name: '保存' })).toBeDisabled()
    await expect(card(app).getByRole('status')).toContainText('还没填智谱 API Key，先用本地规则')

    await go(app, 'today')
    await app.fill('#cin', '打车 22 元')
    await expect(app.locator('.review .line')).toHaveCount(1)
    await expect(confirm(app)).toHaveText('记下这 1 条')
    await expect(app.locator('.review')).not.toContainText('这次用大模型识别')
    expect(requests).toEqual([])
  })

  test('填了 Key：文字用 glm-4.7-flash，读图用 glm-4.6v-flash 并转成 JPEG', async ({ app }) => {
    const seen = await relay(app, (_count, item) => ({ content: isImage(item) ? bill : entry }))
    await saveKey(app, 'test-key')
    await go(app, 'today')
    await app.fill('#cin', '打车 22 元')
    await app.click('.bar .btn.pri')
    await expect(app.locator('.review')).toContainText('这次用大模型识别')
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.map((item) => item.body.model)).toEqual(seen.map(() => 'glm-4.7-flash'))
    expect(seen[0]!.auth).toBe('Bearer test-key')
    expect(seen[0]!.body.thinking).toEqual({ type: 'disabled' })
    await app.locator('.review').getByRole('button', { name: '取消' }).click()

    await attach(app)
    await expect(app.locator('.composer')).toContainText('发给智谱')
    const before = seen.length
    await app.getByRole('button', { name: '读取图片' }).click()
    await expect(app.locator('.review').getByLabel('金额')).toHaveValue('87.50')
    const image = seen.slice(before).filter(isImage)
    expect(image.length).toBeGreaterThan(0)
    for (const item of image) {
      expect(item.body.model).toBe('glm-4.6v-flash')
      const parts = item.body.messages.flatMap((message) => Array.isArray(message.content) ? message.content as Array<{ type: string; image_url?: { url: string } }> : [])
      const urls = parts.filter((part) => part.type === 'image_url').map((part) => part.image_url!.url)
      expect(urls.length).toBeGreaterThan(0)
      for (const url of urls) expect(url).toMatch(/^data:image\/jpeg;base64,/)
    }
  })

  test('429 两次后文字识别退回本地规则并提示', async ({ app }) => {
    const seen = await relay(app, () => ({ status: 429 }))
    await saveKey(app, 'test-key')
    await go(app, 'today')
    await app.fill('#cin', '打车 22 元')
    await app.click('.bar .btn.pri')
    await expect(confirm(app)).toHaveText('记下这 1 条', { timeout: 15_000 })
    await expect(app.locator('.review')).not.toContainText('这次用大模型识别')
    await expect(app.locator('.toast')).toContainText('这次用了本地规则')
    await expect(app.locator('.toast')).toContainText('429')
    expect(seen).toHaveLength(2)
  })

  test('切到别的方式再切回来，Key 和模型还在，两种 Key 不串', async ({ app }) => {
    await go(app, 'settings', 'read')
    await card(app).getByLabel('智谱 Key').fill('zhipu-key')
    await card(app).getByText('换模型').click()
    await card(app).getByLabel('文字模型').fill('glm-text-x')
    await card(app).getByRole('radio', { name: '自己的 Key' }).check()
    await expect(card(app).getByLabel(/^Key/)).toHaveValue('')
    await card(app).getByLabel(/^Key/).fill('own-key')
    await card(app).getByRole('radio', { name: '智谱', exact: true }).check()
    await expect(card(app).getByLabel('智谱 Key')).toHaveValue('zhipu-key')
    await expect(card(app).getByLabel('文字模型')).toHaveValue('glm-text-x')
    await card(app).getByRole('radio', { name: '自己的 Key' }).check()
    await expect(card(app).getByLabel(/^Key/)).toHaveValue('own-key')

    await card(app).getByRole('radio', { name: '智谱', exact: true }).check()
    await card(app).getByRole('button', { name: '恢复默认模型' }).click()
    await expect(card(app).getByLabel('文字模型')).toHaveValue('glm-4.7-flash')
    await expect(card(app).getByLabel('图片模型')).toHaveValue('glm-4.6v-flash')
    await expect(card(app).getByLabel('智谱 Key')).toHaveValue('zhipu-key')
  })

  test('选本地规则：附图不发送，只提示换方式', async ({ app }) => {
    const requests: string[] = []
    app.on('request', (request) => { if (request.method() === 'POST') requests.push(request.url()) })
    await go(app, 'settings', 'read')
    await card(app).getByRole('radio', { name: '本地规则' }).check()
    await expect(card(app).getByRole('status')).toContainText('已改用本地规则')
    await expect(card(app).getByRole('button', { name: '保存' })).toBeDisabled()
    await go(app, 'today')
    await attach(app)
    await expect(app.locator('.composer')).toContainText('选智谱或其他能读图的接口')
    await expect(app.getByRole('button', { name: '读取图片' })).toHaveCount(0)
    expect(requests).toEqual([])
  })

  test('375px 宽时设置页这张卡不横向溢出', async ({ app }) => {
    await app.setViewportSize({ width: 375, height: 812 })
    await go(app, 'settings', 'read')
    await card(app).scrollIntoViewIfNeeded()
    for (const name of ['智谱', '本地规则', '本机接口', '自己的 Key']) {
      if (name !== '智谱') await card(app).getByRole('radio', { name, exact: true }).check()
      const wide = await app.evaluate(() => {
        const box = document.querySelector('#set-read')!.getBoundingClientRect()
        const outside = [...document.querySelectorAll('#set-read *')].filter((el) => el.getBoundingClientRect().right > box.right + 1)
        return { page: document.documentElement.scrollWidth > window.innerWidth, outside: outside.map((el) => el.tagName + '.' + el.className) }
      })
      expect(wide, name).toEqual({ page: false, outside: [] })
    }
  })
})
