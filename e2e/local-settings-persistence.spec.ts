import { expect, go, test } from './app'

test.describe('本地设置与 API Key 持久化及自动恢复', () => {
  test('保存 API Key 与外观/反馈/拾宝/自动记账设置后，刷新与关闭重开窗口均自动加载', async ({ emptyApp: app, context }) => {
    // 1) 保存智谱 Key 与自定义接口配置
    await go(app, 'settings', 'read')
    const readCard = app.locator('#set-read')
    await readCard.locator('#ai-zhipu-key').fill('zhipu-local-persist-001')
    await readCard.getByRole('button', { name: '保存' }).click()
    await expect(readCard.getByRole('status')).toContainText('已保存')

    await readCard.getByRole('button', { name: '新增' }).click()
    await readCard.locator('#ai-new-name').fill('备用自定义')
    await readCard.getByRole('button', { name: '确认新增' }).click()
    await readCard.locator('#ai-url').fill('https://relay.example.com/v1')
    await readCard.locator('#ai-model').fill('gpt-test-model')
    await readCard.locator('#ai-key').fill('custom-local-persist-002')
    await readCard.getByRole('button', { name: '保存' }).click()
    await expect(readCard.getByRole('status')).toContainText('已保存')

    // 2) 修改外观、反馈、拾宝设置
    await go(app, 'settings', 'look')
    const lookCard = app.locator('#set-look')
    await lookCard.locator('label', { hasText: '暖炭、朱砂' }).click()
    await lookCard.locator('label[title="柿"]').click()
    await lookCard.getByRole('button', { name: '紧凑' }).click()
    await lookCard.getByRole('switch', { name: '声音反馈' }).click()
    await lookCard.getByRole('switch', { name: '拾宝安静模式' }).click()

    // 3) 修改自动记账开关（等待异步写入数据库与本机镜像落盘后再刷新）
    await go(app, 'settings', 'autobook')
    const autoCard = app.locator('#set-autobook')
    await autoCard.getByRole('switch', { name: '启用自动记账' }).click()
    await expect(autoCard.getByRole('switch', { name: '启用自动记账' })).toHaveAttribute('aria-checked', 'true')
    await expect(autoCard.getByRole('status')).toContainText('已启用自动记账')

    // 刷新页面验证全部持久化恢复
    await app.reload()
    await expect(app.locator('html')).toHaveAttribute('data-look', 'night')
    await expect(app.locator('html')).toHaveAttribute('data-accent', '3')

    await go(app, 'settings', 'read')
    await expect(app.locator('#set-read #ai-key')).toHaveValue('custom-local-persist-002')
    await app.locator('#set-read').getByRole('radio', { name: '智谱', exact: true }).check()
    await expect(app.locator('#set-read #ai-zhipu-key')).toHaveValue('zhipu-local-persist-001')
    await expect(app.locator('#set-read').getByRole('status')).toContainText('已改用智谱')

    // 4) 模拟应用关闭重开（关闭原标签页，在同一浏览器上下文打开全新页面）
    const originUrl = app.url().split('#')[0]
    await app.close()
    const reopened = await context.newPage()
    await reopened.goto(originUrl, { waitUntil: 'networkidle' })
    await expect(reopened.locator('html')).toHaveAttribute('data-look', 'night')
    await expect(reopened.locator('html')).toHaveAttribute('data-accent', '3')

    await go(reopened, 'settings', 'read')
    await expect(reopened.locator('#set-read #ai-zhipu-key')).toHaveValue('zhipu-local-persist-001')
    await reopened.locator('#set-read #ai-profile-select').selectOption({ label: '备用自定义 · 自定义接口 · gpt-test-model · 已填 Key' })
    await expect(reopened.locator('#set-read #ai-key')).toHaveValue('custom-local-persist-002')

    await go(reopened, 'settings', 'look')
    await expect(reopened.locator('#set-look').getByRole('switch', { name: '拾宝安静模式' })).toHaveAttribute('aria-checked', 'true')

    await go(reopened, 'settings', 'autobook')
    await expect(reopened.locator('#set-autobook').getByRole('switch', { name: '启用自动记账' })).toHaveAttribute('aria-checked', 'true')
  })

  test('IndexedDB 被清空时从本地镜像自动恢复 API Key 与设置；localStorage 被清空时从数据库自动恢复', async ({ emptyApp: app }) => {
    await go(app, 'settings', 'read')
    await app.locator('#set-read #ai-zhipu-key').fill('zhipu-recover-key-888')
    await app.locator('#set-read').getByRole('button', { name: '保存' }).click()
    await expect(app.locator('#set-read').getByRole('status')).toContainText('已保存')

    await go(app, 'settings', 'look')
    await app.locator('#set-look label', { hasText: '暖炭、朱砂' }).click()
    await expect(app.locator('html')).toHaveAttribute('data-look', 'night')
    // 等待异步写入 IndexedDB 的 pref:look 落库
    await app.waitForFunction(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('folio-db')
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      try {
        const row = await new Promise<unknown>((resolve, reject) => {
          const req = db.transaction('meta', 'readonly').objectStore('meta').get('pref:look')
          req.onsuccess = () => resolve(req.result)
          req.onerror = () => reject(req.error)
        })
        return Boolean(row)
      } finally {
        db.close()
      }
    })

    // 1) 模拟 WebView 回收 IndexedDB：删除整个 folio-db 数据库，仅保留 localStorage 本地镜像
    await app.evaluate(async () => {
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.deleteDatabase('folio-db')
        req.onsuccess = () => resolve()
        req.onerror = () => reject(req.error)
        req.onblocked = () => resolve()
      })
    })
    await app.reload()
    await go(app, 'settings', 'read')
    await expect(app.locator('#set-read #ai-zhipu-key')).toHaveValue('zhipu-recover-key-888')
    await expect(app.locator('html')).toHaveAttribute('data-look', 'night')

    // 2) 模拟 localStorage 被清空：清空全部 localStorage，仅保留 IndexedDB
    await app.evaluate(() => localStorage.clear())
    await app.reload()
    await expect(app.locator('html')).toHaveAttribute('data-look', 'night')
    await go(app, 'settings', 'read')
    await expect(app.locator('#set-read #ai-zhipu-key')).toHaveValue('zhipu-recover-key-888')
  })

  test('填写 API Key 后「测试连接」通过即自动持久化，刷新后依然生效', async ({ emptyApp: app }) => {
    await app.route('**/api/ai/chat', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ choices: [{ message: { content: '好' } }] })
      })
    })
    await go(app, 'settings', 'read')
    const card = app.locator('#set-read')
    await card.locator('#ai-zhipu-key').fill('zhipu-autosave-on-test')
    await card.getByRole('button', { name: '测试连接' }).click()
    await expect(card.getByRole('status')).toContainText('已自动保存到本机')

    // 不点「保存」直接刷新页面，Key 仍保留
    await app.reload()
    await go(app, 'settings', 'read')
    await expect(app.locator('#set-read #ai-zhipu-key')).toHaveValue('zhipu-autosave-on-test')
  })

  test('显式「清空这台」后同步清空本地设置镜像，刷新不会复活旧 Key', async ({ emptyApp: app }) => {
    await go(app, 'settings', 'read')
    await app.locator('#set-read #ai-zhipu-key').fill('zhipu-should-wipe-000')
    await app.locator('#set-read').getByRole('button', { name: '保存' }).click()
    await expect(app.locator('#set-read').getByRole('status')).toContainText('已保存')

    await go(app, 'settings', 'reset')
    await app.locator('#set-reset').getByRole('button', { name: '清空这台…' }).click()
    await app.getByRole('dialog').getByRole('button', { name: '清空这台' }).click()
    await expect(app.locator('.toast')).toContainText('已经清空')

    await app.reload()
    await go(app, 'settings', 'read')
    await expect(app.locator('#set-read #ai-zhipu-key')).toHaveValue('')
  })
})
