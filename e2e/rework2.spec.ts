import { expect, go, picture, record, test, undo } from './app'

test('编辑图片压缩中禁保存，连选两批并移除旧图不互相覆盖', async ({ app }) => {
  await record(app, '今天去看日出')
  await app.click('.jr.fresh .ttl')
  const form = app.locator('.drw')
  const files = form.locator('input[type=file]')
  await files.setInputFiles(await picture(app, 'teal'))
  await expect(form.locator('.ph img')).toHaveCount(1)
  await app.evaluate(() => {
    const bitmap = window.createImageBitmap
    const queue: (() => void)[] = []
    Object.assign(window, { release: () => queue.splice(0).forEach((run) => run()) })
    window.createImageBitmap = async (file: ImageBitmapSource) => {
      await new Promise<void>((done) => queue.push(done))
      return bitmap(file)
    }
  })
  await files.setInputFiles(await picture(app, 'pink'))
  await files.setInputFiles(await picture(app, 'orange'))
  await form.getByLabel('去掉这张').click()
  await expect(form.locator('button[type=submit]')).toBeDisabled()
  await app.evaluate(() => (window as Window & { release?: () => void }).release?.())
  await expect(form.locator('.ph img')).toHaveCount(2)
  await form.locator('button[type=submit]').click()
  await expect(app.locator('.jr.fresh img')).toHaveCount(2)
})

test('只有未来支出时总额保留，日均和分类为零且脚注解释', async ({ app }) => {
  await app.click('.demo button')
  await expect(app.locator('.demo')).toHaveCount(0)
  await app.fill('#cin', '午餐 80 元')
  await app.fill('.review input[type=date]', '2026-12-21')
  await app.click('.review .pri')
  await expect(app.locator('.review')).toHaveCount(0)
  await go(app, 'insights')
  await expect(app.locator('.board > div b').nth(1)).toHaveText('¥80')
  await expect(app.locator('.vh h1')).toContainText('截至今天还没有支出')
  const card = app.locator('.card').filter({ hasText: '钱花在哪里' }).first()
  await expect(card.locator('.hb')).toHaveCount(0)
  await expect(card.locator('.foot-note')).toContainText('¥80')
})

async function restoreWithRule(app: import('@playwright/test').Page) {
  await go(app, 'settings', 'backup')
  const data = { transactions: [], recurringRules: [{ id: 'auto', title: '恢复自动支出', type: 'expense', amountCents: 100, categoryId: 'cat-food', accountId: 'account-wechat', cadence: 'daily', dayOfPeriod: 1, autoPost: true, enabled: true, lastTriggeredDate: null, updatedAt: Date.now(), deletedAt: null }] }
  await app.locator('#set-backup input[type=file]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) })
  await expect(app.locator('#row-reset')).toContainText('18 笔账')
  await expect(app.locator('.toast')).toContainText('备份已合并')
}

test('恢复备份后自动入账不覆盖整本撤销提示', async ({ app }) => {
  await restoreWithRule(app)
  await undo(app)
  await expect(app.locator('#row-reset')).toContainText('17 笔账')
  await go(app, 'settings', 'repeat')
  await expect(app.locator('#set-repeat')).toContainText('校园网')
  await expect(app.locator('#set-repeat')).not.toContainText('恢复自动支出')
  await app.keyboard.press('Control+k')
  await expect(app.locator('.pall')).toBeVisible()
  await expect(app.locator('.pall')).not.toContainText('撤销上一步')
})

test('整本提示到期后显示自动入账通知', async ({ app }) => {
  await restoreWithRule(app)
  await app.clock.fastForward(5300)
  await expect(app.locator('.toast')).toContainText('备份已合并')
  await app.clock.fastForward(10000)
  await expect(app.locator('.toast')).toContainText('固定收支已自动入账')
})

test('清空后立即记账只撤销新记的一笔', async ({ app }) => {
  await app.click('.demo button')
  await expect(app.locator('.toast')).toContainText('已经清空')
  await record(app, '午餐 33 元')
  await expect(app.locator('.toast')).toContainText('记下了')
  await undo(app)
  await expect(app.locator('.toast')).toContainText('已撤销')
  await expect(app.locator('.day .tx, .demo')).toHaveCount(0)
})

test('正常备份后立刻恢复坏备份会显示错误', async ({ app }) => {
  await go(app, 'settings', 'backup')
  const pick = (body: string) => app.locator('#set-backup input[type=file]').setInputFiles({ name: 'test.json', mimeType: 'application/json', buffer: Buffer.from(body) })
  await pick('{"transactions":[]}')
  await expect(app.locator('.toast')).toContainText('备份已合并')
  await pick('broken')
  await expect(app.locator('.toast')).toContainText('这不是日拾导出的备份')
})
