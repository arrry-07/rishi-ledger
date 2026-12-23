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
  await expect(app.locator('.toast')).toContainText('草稿已清空')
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

test('目录同步和备份恢复等待期间另一页清空账本，迟到回调不得复活旧数据', async ({ app }) => {
  await record(app, '迟到旧账 88 元')
  await go(app, 'settings', 'backup')
  const jsonDownload = app.waitForEvent('download')
  await app.getByRole('button', { name: '下载 JSON' }).click()
  const backupText = readFileSync(await (await jsonDownload).path(), 'utf8')

  await app.evaluate((content) => {
    const win = window as unknown as Record<string, unknown>
    win.__dirWritten = false
    win.__dirGate = new Promise<void>((resolve) => { win.__releaseDir = resolve })
    win.showDirectoryPicker = async () => {
      await (win.__dirGate as Promise<void>)
      return {
        async getFileHandle() {
          return {
            async getFile() { return new File([content], 'ledger.json', { type: 'application/json' }) },
            async createWritable() {
              win.__dirWritten = true
              return { async write() {}, async close() {} }
            }
          }
        }
      }
    }
  }, backupText)
  await go(app, 'settings', 'reset')
  await go(app, 'settings', 'backup')
  await app.getByRole('button', { name: '选择文件夹' }).click()

  const other = await app.context().newPage()
  await other.clock.install({ time: NOW })
  await other.goto('/')
  await go(other, 'settings', 'reset')
  await other.getByRole('button', { name: '清空这台…' }).click()
  await other.getByRole('dialog').getByRole('button', { name: '清空这台' }).click()
  await expect(other.locator('.toast')).toContainText('已经清空')

  await app.evaluate(() => { ((window as unknown as Record<string, () => void>).__releaseDir)() })
  await expect(app.locator('#set-backup .msg')).toContainText('账本已在别处更换')
  expect(await app.evaluate(() => (window as unknown as Record<string, boolean>).__dirWritten)).toBe(false)
  await other.reload()
  await go(other, 'today')
  await expect(other.locator('.day .tx')).toHaveCount(0)

  // 再测备份恢复在读取期间另一页清空：
  await go(app, 'settings', 'backup')
  await app.evaluate(() => {
    const win = window as unknown as Record<string, unknown>
    const origText = File.prototype.text
    win.__fileGate = new Promise<void>((resolve) => { win.__releaseFile = resolve })
    File.prototype.text = async function () {
      await (win.__fileGate as Promise<void>)
      File.prototype.text = origText
      return origText.call(this)
    }
  })
  const input = app.locator('#set-backup input[type="file"]')
  await input.setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(backupText, 'utf8') })
  await go(other, 'settings', 'reset')
  await other.getByRole('button', { name: '清空这台…' }).click()
  await other.getByRole('dialog').getByRole('button', { name: '清空这台' }).click()
  await expect(other.locator('.toast')).toContainText('已经清空')
  await app.evaluate(() => { ((window as unknown as Record<string, () => void>).__releaseFile)() })
  await expect(app.locator('.toast')).toContainText('账本已在别处更换')
  await other.reload()
  await go(other, 'today')
  await expect(other.locator('.day .tx')).toHaveCount(0)
  await other.close()
})

test('离开今日页后在途图片压缩回调到达，不得销毁设置页的整本清空撤销', async ({ app }) => {
  await record(app, '保留这笔 42 元')
  await app.evaluate(() => {
    const win = window as unknown as Record<string, unknown>
    const orig = window.createImageBitmap.bind(window)
    win.__imgGate = new Promise<void>((resolve) => { win.__releaseImg = resolve })
    window.createImageBitmap = async (...args: Parameters<typeof createImageBitmap>) => {
      await (win.__imgGate as Promise<void>)
      window.createImageBitmap = orig
      return orig(...args)
    }
  })
  const png1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=', 'base64')
  await app.locator('.composer input[type="file"]').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: png1x1 })
  await go(app, 'settings', 'reset')
  await app.getByRole('button', { name: '清空这台…' }).click()
  await app.getByRole('dialog').getByRole('button', { name: '清空这台' }).click()
  await expect(app.locator('.toast')).toContainText('已经清空')
  await app.evaluate(() => { ((window as unknown as Record<string, () => void>).__releaseImg)() })
  await app.waitForTimeout(150)
  await app.locator('.toast').getByRole('button', { name: '撤销', exact: true }).click()
  await expect(app.locator('.toast')).toContainText('已撤销')
  await go(app, 'today')
  await expect(app.locator('.day')).toContainText('保留这笔')
})

test('另一页重建演示账本后，旧列表打开同 ID 编辑器与旧 CSV 预览导入均不得修改新账本', async ({ app }) => {
  const stale = await app.context().newPage()
  await stale.clock.install({ time: NOW })
  await stale.goto('/')
  await expect(stale.locator('.day .tx').first()).toBeVisible()

  // 另一页载入全新演示账本（保留相同 demo-* ID，但推进了账本代次）。
  await go(app, 'settings', 'reset')
  await app.getByRole('button', { name: '载入' }).click()
  await app.getByRole('dialog').getByRole('button', { name: '载入演示' }).click()
  await expect(app.locator('.toast')).toContainText('演示账本已载入')
  await go(app, 'today')
  const countBefore = await app.locator('.day .tx').count()

  // 旧页点击列表第一笔同 ID 演示记录：应直接判定换代、关闭抽屉并刷新，不能删掉新账本记录。
  await stale.locator('.day .tx').first().click()
  await expect(stale.locator('.toast')).toContainText('账本已在别处更换')
  await expect(stale.getByRole('dialog')).toHaveCount(0)
  await app.reload()
  await expect(app.locator('.day .tx')).toHaveCount(countBefore)

  // 再测旧页 CSV 导入预览在另一页清空账本后确认导入被拒：
  await go(stale, 'settings', 'import')
  const csv = [
    '微信支付账单明细',
    '交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号,商户单号,备注',
    '2026-12-20 12:30:00,商户消费,测试餐馆,盖浇饭,支出,¥28.00,零钱,支付成功,wx-stale-001,m-001,'
  ].join('\n')
  await stale.locator('#set-import input[type="file"]').setInputFiles({ name: 'wechat.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') })
  await expect(stale.getByRole('button', { name: '确认导入' })).toBeVisible()

  await go(app, 'settings', 'reset')
  await app.getByRole('button', { name: '清空这台…' }).click()
  await app.getByRole('dialog').getByRole('button', { name: '清空这台' }).click()
  await expect(app.locator('.toast')).toContainText('已经清空')

  await stale.getByRole('button', { name: '确认导入' }).click()
  await expect(stale.locator('.toast')).toContainText('账本已在别处更换')
  await go(app, 'today')
  await expect(app.locator('.day .tx')).toHaveCount(0)
  await stale.close()
})
