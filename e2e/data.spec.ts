import { expect, go, picture, record, test, undo } from './app'

test('清空后撤销和不带图合并后，原图当次仍可读取', async ({ app }) => {
  await app.locator('.composer input[type=file]').setInputFiles(await picture(app, 'teal'))
  await expect(app.locator('.composer .ph img')).toHaveCount(1)
  await record(app, '午饭 13 元')
  const readable = async () => {
    await go(app, 'review')
    const photo = app.locator('.tl .ph img').first()
    await expect(photo).toBeVisible()
    await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  }
  await go(app, 'settings', 'reset')
  await app.getByRole('button', { name: '清空这台…' }).click()
  await expect(app.locator('.toast')).toContainText('已经清空')
  await undo(app)
  await readable()
  await go(app, 'settings', 'backup')
  await app.locator('#set-backup input[type=file]').setInputFiles({ name: 'old.json', mimeType: 'application/json', buffer: Buffer.from('{"transactions":[]}') })
  await expect(app.locator('.toast')).toContainText('备份已合并')
  await readable()
})

test('另一标签设置或更换 PIN 后，本页立即锁定并使用最新 PIN', async ({ app }) => {
  const other = await app.context().newPage()
  await other.goto('/')
  await go(other, 'settings', 'lock')
  for (const code of ['1357', '2468']) {
    await other.locator('#pin').fill(code)
    await other.locator('#pin-again').fill(code)
    await other.getByRole('button', { name: '保存 PIN' }).click()
    await expect(other.locator('.toast')).toContainText('隐私锁已设好')
    await expect(app.locator('.lock')).toBeVisible()
    await app.locator('.lock input').fill(code)
    await app.getByRole('button', { name: '解锁' }).click()
    await expect(app.locator('#cin')).toBeVisible()
  }
  await other.getByRole('button', { name: '立即上锁' }).click()
  await expect(app.locator('.lock')).toBeVisible()
  await other.close()
})
