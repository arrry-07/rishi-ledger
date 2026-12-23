import { readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import { expect, go, NOW, record, test } from './app'

test('忘记 PIN 清空本机时，当前页和其他标签页都不能再显示之前的草稿', async ({ app }) => {
  await go(app, 'settings', 'lock')
  await app.locator('#pin').fill('2468')
  await app.getByLabel('再输一次 PIN').fill('2468')
  await app.getByRole('button', { name: '保存 PIN' }).click()
  await expect(app.locator('.toast')).toContainText('隐私锁已设好')
  await go(app, 'today')
  await app.fill('#cin', '仅限本人阅读的日记')

  const other = await app.context().newPage()
  await other.clock.install({ time: NOW })
  await other.goto('/')
  await other.locator('.lock input').fill('2468')
  await other.getByRole('button', { name: '解锁' }).click()
  await expect(other.locator('#cin')).toHaveValue('仅限本人阅读的日记')
  await app.getByRole('button', { name: '锁住日拾' }).click()
  await expect(other.locator('.lock')).toBeVisible()
  const lock = app.locator('.lock')
  await lock.getByRole('button', { name: '忘了 PIN' }).click()
  await lock.getByRole('button', { name: '清掉这台的账本' }).click()
  await lock.getByRole('button', { name: '确认清掉' }).click()
  for (const page of [app, other]) {
    await expect(page.locator('#cin')).toBeEditable()
    await expect(page.locator('#cin')).toHaveValue('')
    await expect(page.locator('.day .tx')).toHaveCount(0)
  }
})

test('撤销前已输入新草稿时，不覆盖新内容', async ({ app }) => {
  await app.fill('#cin', '第一份长日记')
  await app.locator('.composer').getByText('清空草稿').first().click()
  await expect(app.locator('#cin')).toHaveValue('')
  await app.fill('#cin', '刚写的新日记')
  await app.locator('.toast').getByRole('button', { name: '撤销' }).click()
  await expect(app.locator('.toast')).not.toContainText('草稿已清空')
  await expect(app.locator('#cin')).toHaveValue('刚写的新日记')
  await app.reload()
  await expect(app.locator('#cin')).toHaveValue('刚写的新日记')
})

test('清空演示账本前提示草稿风险，取消后保留输入', async ({ app }) => {
  await app.fill('#cin', '这是我未入账的日记')
  await app.getByRole('button', { name: '清空，从零开始' }).click()
  const dialog = app.getByRole('dialog')
  await expect(dialog).toContainText('草稿')
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(app.locator('#cin')).toHaveValue('这是我未入账的日记')
})

test('清空前的 ZIP 也包含确认框打开后另一页保存的流水', async ({ app }) => {
  await go(app, 'settings', 'reset')
  await app.getByRole('button', { name: '清空这台…' }).click()
  const dialog = app.getByRole('dialog')
  await expect(dialog).toBeVisible()
  const other = await app.context().newPage()
  await other.clock.install({ time: NOW })
  await other.goto('/')
  await record(other, '临时午餐 37 元')
  await expect(other.locator('.day')).toContainText('临时午餐')
  const download = app.waitForEvent('download')
  await dialog.getByRole('button', { name: '先导出 ZIP' }).click()
  const files = unzipSync(readFileSync(await (await download).path()))
  const book = JSON.parse(strFromU8(files['ledger.json']))
  expect(book.transactions).toContainEqual(expect.objectContaining({ note: expect.stringContaining('临时午餐'), amountCents: 3700 }))
})

test('切换风格不会提前撤掉整本清空的撤销入口', async ({ app }) => {
  await go(app, 'settings', 'reset')
  await app.getByRole('button', { name: '清空这台…' }).click()
  await app.getByRole('dialog').getByRole('button', { name: '清空这台' }).click()
  await expect(app.locator('.toast')).toContainText('已经清空')
  await app.keyboard.press('s')
  await app.clock.fastForward(8000)
  await app.getByRole('button', { name: '撤销', exact: true }).click({ timeout: 3000 })
  await expect(app.locator('.toast')).toContainText('已撤销')
})

test('预算拒绝只有标点、货币符号和非法千分位的金额', async ({ app }) => {
  await go(app, 'settings', 'budget')
  const total = app.getByLabel('每月总预算')
  for (const text of ['.', '￥', ',', '12,34']) {
    await total.fill(text)
    await total.blur()
    await expect(total).toHaveAttribute('aria-invalid', 'true')
    await expect(app.locator('#row-budget')).toContainText('每月 ¥3,650')
  }
})
