import type { Page, Route } from '@playwright/test'
import { confirm, expect, fakeModel, go, picture, test } from './app'

const bill = JSON.stringify({ kind: 'entry', transactions: [{ type: 'expense', amount: 87.5, category: '购物', account: '支付宝', note: '测试超市小票' }], journals: [] })

/** 在设置页选本机接口 · 本地模型，指向模拟接口。不会碰到这台电脑上真的模型服务。 */
async function useModel(page: Page, url: string) {
  await go(page, 'settings', 'read')
  const card = page.locator('#set-read')
  await card.getByRole('radio', { name: '本机接口' }).check()
  await card.getByRole('button', { name: '本地模型' }).click()
  await card.getByLabel('接口地址').fill(url)
  await card.getByLabel('模型名', { exact: true }).fill('fake-vision')
  await card.getByRole('button', { name: '保存' }).click()
  await expect(card.getByRole('status')).toContainText('已保存')
  await go(page, 'today')
}

const attach = async (page: Page, ...colors: string[]) => {
  await page.locator('.composer input[type=file]').setInputFiles(await Promise.all(colors.map((color) => picture(page, color))))
  await expect(page.locator('.composer .ph > div')).toHaveCount(colors.length)
}

test.describe('读取图片', () => {
  test('点了按钮才发图，确认后才入账并带上图片', async ({ app }) => {
    const model = await fakeModel(() => ({ content: bill }))
    const sent = () => model.requests.map((item) => (item.body as { messages: Array<{ content: unknown }> }).messages[1]!.content)
    try {
      await useModel(app, model.url)
      const day = app.locator('.day')
      await app.fill('#cin', '周末采购')
      await attach(app, 'teal')
      const button = app.getByRole('button', { name: '读取图片' })
      await expect(button).toBeVisible()
      expect(model.requests).toHaveLength(0)

      // 文字识别只发文字
      await app.click('.bar .btn.pri')
      await expect(app.locator('.review')).toBeVisible()
      expect(sent()).toEqual(['周末采购'])
      await app.locator('.review').getByRole('button', { name: '取消' }).click()

      await button.click()
      const review = app.locator('.review')
      await expect(review.getByLabel('金额')).toHaveValue('87.50')
      await expect(review).toContainText('请对照图片核对')
      await review.getByText('看原图，对照金额').click()
      await expect(review.getByRole('img', { name: '附上的原图' })).toBeVisible()
      expect(sent()[1]).toEqual([{ type: 'text', text: '补充说明：周末采购' }, { type: 'image_url', image_url: { url: expect.stringMatching(/^data:image\/(webp|jpeg);base64,/) } }])
      await expect(day).not.toContainText('测试超市小票')

      // 读图的金额都标「请核对」，按钮可点并跳到要核对的金额
      const reviewBtn = review.locator('footer .btn.pri')
      await expect(reviewBtn).toHaveText('还有 1 处要核对')
      await reviewBtn.click()
      await expect(review.getByLabel('金额')).toBeFocused()
      await expect(day).not.toContainText('测试超市小票')
      await review.getByRole('button', { name: '没问题' }).click()
      await confirm(app).click()
      await expect(review).toHaveCount(0)
      const row = day.locator('.rows > *', { hasText: '测试超市小票' })
      await expect(row).toContainText('87.5')
      await expect(row.locator('.ph img')).toHaveCount(1)
    } finally { await model.close() }
  })

  test('接口报错时图片和文字都还在，不用本地规则顶替', async ({ app }) => {
    const model = await fakeModel(() => ({ status: 400 }))
    try {
      await useModel(app, model.url)
      await app.fill('#cin', '午餐 26 元')
      await attach(app, 'teal')
      await app.getByRole('button', { name: '读取图片' }).click()
      await expect(app.locator('.composer [role=alert]')).toContainText('可能不支持图片')
      // 报错是红字，不能和普通说明一样灰
      expect(await app.evaluate(() => { const probe = document.createElement('i'); probe.style.color = 'var(--bad)'; document.body.append(probe); const red = getComputedStyle(probe).color; probe.remove(); return getComputedStyle(document.querySelector('.composer [role=alert]')!).color === red })).toBe(true)
      await expect(app.locator('.review')).toHaveCount(0)
      await expect(app.locator('#cin')).toHaveValue('午餐 26 元')
      await expect(app.locator('.composer .ph > div')).toHaveCount(1)
      await expect(app.getByRole('button', { name: '读取图片' })).toBeEnabled()
    } finally { await model.close() }
  })

  test('读取途中删图或改字，晚到的结果丢掉', async ({ app }) => {
    const held: Route[] = []
    await app.route('**/local-api/chat/completions', (route) => { held.push(route) })
    const answer = () => held.at(-1)!.fulfill({ json: { choices: [{ message: { content: bill } }] } })
    await useModel(app, 'http://127.0.0.1:9/v1')
    await attach(app, 'teal', 'orange')
    const dropped = app.getByText('刚才那次读取的结果不会使用')

    await app.getByRole('button', { name: '读取图片' }).click()
    await expect(app.getByRole('button', { name: '读取中' })).toBeDisabled()
    await expect.poll(() => held.length).toBe(1)
    await app.getByRole('button', { name: '去掉这张' }).first().click()
    await expect(dropped).toBeVisible()
    await answer()
    await expect(dropped).toBeHidden()
    await expect(app.locator('.review')).toHaveCount(0)

    await app.getByRole('button', { name: '读取图片' }).click()
    await expect.poll(() => held.length).toBe(2)
    await app.fill('#cin', '改了主意')
    await expect(dropped).toBeVisible()
    await answer()
    await expect(dropped).toBeHidden()
    await expect(app.locator('.review')).toHaveCount(0)
    await expect(app.locator('.composer .ph > div')).toHaveCount(1)
  })

  test('没填智谱 Key 时只提示去设置，附图也不发任何请求', async ({ app }) => {
    const requests: string[] = []
    app.on('request', (request) => { if (request.method() === 'POST') requests.push(request.url()) })
    await attach(app, 'teal')
    await expect(app.locator('.composer')).toContainText('设置 → 识别方式')
    await expect(app.locator('.composer')).toContainText('智谱 API Key')
    await expect(app.getByRole('button', { name: '读取图片' })).toHaveCount(0)
    await expect(app.locator('.review')).toBeVisible()
    await expect(app.locator('.review')).toContainText('1 张图片会挂在第一条记事上')
    expect(requests).toEqual([])
  })
})

test('取消或先用本地结果后丢弃晚到的识别', async ({ app }) => {
  await useModel(app, 'http://127.0.0.1:11434/v1')
  // 模拟无法中止的传输，确保旧响应真的送达浏览器。
  await app.evaluate(() => {
    const send = window.fetch
    window.fetch = (url, options) => send(url, { ...options, signal: undefined })
  })
  const held: Route[] = []
  await app.route('**/local-api/chat/completions', (route) => { held.push(route) })
  await app.fill('#cin', '午餐 26 元')
  for (const [index, name] of ['取消识别', '先用本地结果'].entries()) {
    await app.click('.bar .btn.pri')
    await expect.poll(() => held.length).toBe(index + 1)
    await app.getByRole('button', { name }).click({ timeout: 2000 })
  }
  const amount = app.locator('.review').getByLabel('金额')
  await expect(amount).toHaveValue('26')
  await amount.fill('29')
  for (const route of held.reverse()) {
    const response = app.waitForResponse('**/local-api/chat/completions')
    await route.fulfill({ json: { choices: [{ message: { content: bill } }] } })
    await (await response).finished()
  }
  await app.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await expect(amount).toHaveValue('29')
})
