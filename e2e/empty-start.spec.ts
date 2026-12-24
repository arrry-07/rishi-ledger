import { expect, go, record, test } from './app'

test('首次打开展示真实空状态，不混入任何演示数据，可直接记账且支持按需手动载入演示', async ({ emptyApp }) => {
  // 今日页：无演示横幅、无演示流水/记事、无固定收支提醒、无预算、默认账户余额为 0
  await expect(emptyApp.locator('.demo')).toHaveCount(0)
  await expect(emptyApp.locator('.day .tx')).toHaveCount(0)
  await expect(emptyApp.locator('.day .jr')).toHaveCount(0)
  await expect(emptyApp.locator('.day')).toContainText('没有记账')
  await expect(emptyApp.locator('#today-savings')).toHaveCount(0)

  // 洞察、回顾、攒钱均为真实空状态
  await emptyApp.evaluate(() => { location.hash = '#insights' })
  await expect(emptyApp.locator('.empty')).toContainText('记几笔之后')

  await emptyApp.evaluate(() => { location.hash = '#review' })
  await expect(emptyApp.locator('.empty')).toContainText('还没有可以回顾的事')

  await emptyApp.evaluate(() => { location.hash = '#savings' })
  await expect(emptyApp.locator('.empty')).toBeVisible()

  // 设置 → 账户：默认账户齐备且初始余额为 ¥0
  await go(emptyApp, 'settings', 'accounts')
  await expect(emptyApp.locator('#set-accounts')).toContainText('微信')
  await expect(emptyApp.locator('#set-accounts')).toContainText('支付宝')
  await expect(emptyApp.locator('#set-accounts')).not.toContainText('3,200')

  // 刷新后依然保持真实空状态，绝不会补写假数据
  await emptyApp.goto('/')
  await expect(emptyApp.locator('#cin')).toBeVisible()
  await expect(emptyApp.locator('.demo')).toHaveCount(0)
  await expect(emptyApp.locator('.day .tx')).toHaveCount(0)

  // 直接记第一笔真实账目可用
  await record(emptyApp, '早饭豆浆 8 元微信')
  await expect(emptyApp.locator('.day .tx')).toHaveCount(1)
  await expect(emptyApp.locator('.day')).toContainText('早饭豆浆')
  await expect(emptyApp.locator('.demo')).toHaveCount(0)

  // 仍可在「设置 → 重新开始」按需手动载入演示账本
  await go(emptyApp, 'settings', 'reset')
  await emptyApp.locator('#set-reset').getByRole('button', { name: '载入' }).click()
  await emptyApp.getByRole('dialog').getByRole('button', { name: '载入演示' }).click()
  await expect(emptyApp.locator('.toast')).toContainText('演示账本已载入')
  await go(emptyApp, 'today')
  await expect(emptyApp.locator('.demo')).toBeVisible()
})
