import type { Locator, Page } from '@playwright/test'
import { expect, go, mockAccounts, mockCloudLedger, NOW, record, test } from './app'

const PASSWORD = 'correct-horse-battery'

async function cloud(page: Page) {
  const ledger = await mockCloudLedger(page)
  ledger.state.skewMs = NOW.getTime() - Date.now()
  const account = await mockAccounts(page, ledger.store)
  return { ledger, account }
}

async function registerAccount(card: Locator, name: string) {
  await card.getByRole('radio', { name: '注册' }).check()
  await card.locator('#account-name').fill(name)
  await card.locator('#account-password').fill(PASSWORD)
  await card.locator('#account-again').fill(PASSWORD)
  await card.locator('#account-setup').fill('demo-setup')
  await card.getByRole('button', { name: '注册', exact: true }).click()
  await expect(card.getByRole('button', { name: '我已经存好' })).toBeVisible()
  await card.getByRole('button', { name: '我已经存好' }).click()
}

test.describe('Stage 2B 多 API 配置与同步增强', () => {
  test('多 API 新增、复制、下拉切换、删除并自动回退', async ({ emptyApp: app }) => {
    await go(app, 'settings', 'read')
    const card = app.locator('#set-read')
    const select = card.locator('#ai-profile-select')
    await expect(select).toBeVisible()

    // 新增自定义接口
    await card.getByRole('button', { name: '新增' }).click()
    await card.locator('#ai-new-name').fill('公司网关')
    await card.locator('#ai-new-kind').selectOption('openai_compatible')
    await card.getByRole('button', { name: '确认新增' }).click()
    await expect(card.locator('#ai-profile-name')).toHaveValue('公司网关')
    await card.locator('#ai-url').fill('https://corp.example.com/v1')
    await card.locator('#ai-model').fill('gpt-4o-mini')
    await card.locator('#ai-key').fill('corp-secret-key')
    await card.getByRole('button', { name: '保存' }).click()
    await expect(card.getByRole('status')).toContainText('已保存')
    await expect(select.locator('option:checked')).toContainText('公司网关 · 自定义接口 · gpt-4o-mini · 已填Key')

    // 复制配置
    await card.getByRole('button', { name: '复制' }).click()
    await expect(card.locator('#ai-profile-name')).toHaveValue('公司网关 副本')
    await expect(card.locator('#ai-url')).toHaveValue('https://corp.example.com/v1')
    await expect(card.locator('#ai-model')).toHaveValue('gpt-4o-mini')
    await expect(card.locator('#ai-key')).toHaveValue('corp-secret-key')

    // 删除当前复制项：自动切到剩余第一项
    await card.getByRole('button', { name: '删除' }).click()
    await expect(card.getByRole('status')).toContainText('已删除「公司网关 副本」')
    const afterDeleteValue = await select.inputValue()
    expect(afterDeleteValue).toBeTruthy()
    expect(afterDeleteValue).not.toBe('')

    // 删除全部直到无剩余：等待每次异步删完再点下一项，避免与按钮禁用竞态
    for (let i = 0; i < 10; i++) {
      const currentValue = await select.inputValue()
      if (!currentValue) break
      await card.getByRole('button', { name: '删除' }).click()
      await expect(select).not.toHaveValue(currentValue)
    }
    await expect(select).toHaveValue('')
    await expect(card).toContainText('当前没有可用配置')
    await expect(card.getByRole('status')).toContainText('当前使用本地规则')
  })

  test('同会话内往返切换并保存 Magpie ↔ Ollama 与智谱 ↔ 自定义，前一次参数绝不丢失', async ({ emptyApp: app }) => {
    await go(app, 'settings', 'read')
    const card = app.locator('#set-read')

    // 1. 智谱填写并保存
    await card.getByRole('radio', { name: '智谱', exact: true }).check()
    await card.locator('#ai-zhipu-key').fill('zhipu-persist-key')
    await card.getByText('换模型').click()
    await card.locator('#ai-zhipu-model').fill('glm-4.7-custom')
    await card.getByRole('button', { name: '保存' }).click()
    await expect(card.getByRole('status')).toContainText('已保存')

    // 2. 切到自定义接口并保存
    await card.getByRole('radio', { name: '自己的 Key', exact: true }).check()
    await card.locator('#ai-url').fill('https://api.custom.example/v1')
    await card.locator('#ai-model').fill('custom-model-v1')
    await card.locator('#ai-key').fill('custom-key-v1')
    await card.getByRole('button', { name: '保存' }).click()
    await expect(card.getByRole('status')).toContainText('已保存')

    // 3. 切到本机接口 Magpie 并保存
    await card.getByRole('radio', { name: '本机接口', exact: true }).check()
    await card.locator('#ai-url').fill('http://127.0.0.1:3425/v1')
    await card.locator('#ai-model').fill('magpie-deepseek-saved')
    await card.locator('#ai-key').fill('magpie-key-1')
    await card.getByRole('button', { name: '保存' }).click()
    await expect(card.getByRole('status')).toContainText('已保存')

    // 4. 切到本机预设 Ollama 并保存
    await card.getByRole('button', { name: '本地模型', exact: true }).click()
    await card.locator('#ai-url').fill('http://127.0.0.1:11434/v1')
    await card.locator('#ai-model').fill('qwen2.5:7b')
    await card.locator('#ai-key').fill('ollama-local-key')
    await card.getByRole('button', { name: '保存' }).click()
    await expect(card.getByRole('status')).toContainText('已保存')

    // 5. 同会话内再次切回 Magpie 改模型并保存
    await card.getByRole('button', { name: 'Magpie DeepSeek', exact: true }).click()
    await expect(card.locator('#ai-model')).toHaveValue('magpie-deepseek-saved')
    await card.locator('#ai-model').fill('magpie-deepseek-v2')
    await card.getByRole('button', { name: '保存' }).click()
    await expect(card.getByRole('status')).toContainText('已保存')

    // 6. 往返核对全部四条通道（刷新后再核对持久化）
    await card.getByRole('button', { name: '本地模型', exact: true }).click()
    await expect(card.locator('#ai-url')).toHaveValue('http://127.0.0.1:11434/v1')
    await expect(card.locator('#ai-model')).toHaveValue('qwen2.5:7b')
    await expect(card.locator('#ai-key')).toHaveValue('ollama-local-key')

    await card.getByRole('radio', { name: '智谱', exact: true }).check()
    await expect(card.locator('#ai-zhipu-key')).toHaveValue('zhipu-persist-key')
    await expect(card.locator('#ai-zhipu-model')).toHaveValue('glm-4.7-custom')

    await card.getByRole('radio', { name: '自己的 Key', exact: true }).check()
    await expect(card.locator('#ai-url')).toHaveValue('https://api.custom.example/v1')
    await expect(card.locator('#ai-model')).toHaveValue('custom-model-v1')
    await expect(card.locator('#ai-key')).toHaveValue('custom-key-v1')

    await app.reload()
    await go(app, 'settings', 'read')
    await expect(card.locator('#ai-url')).toHaveValue('https://api.custom.example/v1')
    await expect(card.locator('#ai-model')).toHaveValue('custom-model-v1')
    await expect(card.locator('#ai-key')).toHaveValue('custom-key-v1')
    await card.getByRole('radio', { name: '本机接口', exact: true }).check()
    await expect(card.locator('#ai-model')).toHaveValue('qwen2.5:7b')
    await card.getByRole('button', { name: 'Magpie DeepSeek', exact: true }).click()
    await expect(card.locator('#ai-model')).toHaveValue('magpie-deepseek-v2')
  })

  test('记账栏与导入抽屉下拉快捷切换，且无 API 离线文本导入可进入多日审核台', async ({ emptyApp: app }) => {
    const aiCalls: string[] = []
    await app.route('**/api/ai/chat', (route) => {
      aiCalls.push(route.request().url())
      return route.abort()
    })

    // 记账栏下拉切换为本地规则
    const composerSelect = app.getByLabel('记账栏 API 配置')
    await expect(composerSelect).toBeVisible()
    await composerSelect.selectOption('rules')
    await expect(composerSelect).toHaveValue('rules')
    await expect(app.locator('.toast')).toContainText('已切换到本地规则')

    // 打开导入抽屉，下拉也同步显示 rules，并切回 zhipu（仍无 Key）
    await app.locator('.composer').getByLabel('导入文件').click()
    const drawer = app.getByRole('dialog', { name: '导入文件' })
    const drawerSelect = drawer.getByLabel('导入抽屉 API 配置')
    await expect(drawerSelect).toHaveValue('rules')
    await drawerSelect.selectOption('zhipu')
    await expect(drawerSelect).toHaveValue('zhipu')

    // 无 API Key 时粘贴多日文本走离线解析进入审核台
    await drawer.getByLabel('粘贴账单或聊天文本').fill([
      '2026-12-18 食堂午饭 15.50 微信',
      '2026-12-19 地铁 4 元 支付宝'
    ].join('\n'))
    await drawer.getByRole('button', { name: '预检文本' }).click()
    await expect(drawer.getByText('已完成本地预检，等你确认')).toBeVisible()
    await expect(drawer.getByRole('button', { name: '离线解析并核对' })).toBeVisible()
    await drawer.getByRole('button', { name: '离线解析并核对' }).click()

    await expect(drawer.locator('.fimp-row')).toHaveCount(2)
    expect(aiCalls).toEqual([])
    await drawer.getByRole('button', { name: '取消' }).click()
    await expect(composerSelect).toHaveValue('zhipu')
  })

  test('API Key 独立加密同步开关默认关闭、开启上传、关闭可选清除云端密文，退出支持保留与清除本机', async ({ app }) => {
    await cloud(app)
    await record(app, '午饭 22 元')
    await go(app, 'settings', 'read')
    await app.locator('#set-read').locator('#ai-zhipu-key').fill('sync-vault-secret')
    await app.locator('#set-read').getByRole('button', { name: '保存' }).click()
    await expect(app.locator('#set-read').getByRole('status')).toContainText('已保存')

    await go(app, 'settings', 'sync')
    const card = app.locator('#set-sync')
    await registerAccount(card, 'vaultuser')

    // 账号级设置提示可见，加密开关默认关闭
    await expect(card).toContainText('已随云同步自动同步')
    const keySwitch = card.getByRole('switch', { name: '单独加密同步 API Key' })
    await expect(keySwitch).toHaveAttribute('aria-checked', 'false')

    // 开启加密同步
    await keySwitch.click()
    await expect(keySwitch).toHaveAttribute('aria-checked', 'true')
    await expect(app.locator('.toast')).toContainText('已开启 API Key 独立加密同步')

    // 关闭并清除云端密文：先模拟云端 PUT 503，绝不误报已清除
    const failPut503 = async (route: import('@playwright/test').Route) => {
      if (route.request().method() === 'PUT') {
        return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'unavailable' }) })
      }
      return route.fallback()
    }
    await app.route('**/api/ledger', failPut503)
    await keySwitch.click()
    const disableDrawer503 = app.getByRole('dialog', { name: '关闭 API Key 加密同步？' })
    await disableDrawer503.getByRole('button', { name: '关闭并清除云端密文' }).click()
    await expect(keySwitch).toHaveAttribute('aria-checked', 'false')
    await expect(card.getByRole('status')).toContainText('暂未连上云端，联网同步后将自动清除')
    await expect(app.locator('.toast')).not.toContainText('已关闭并清除云端 API Key 密文')

    // 恢复云端 200，重新开启再关闭并清除云端密文，确认实际 PUT 成功后提示已清除
    await app.unroute('**/api/ledger', failPut503)
    await keySwitch.click()
    await expect(keySwitch).toHaveAttribute('aria-checked', 'true')
    await keySwitch.click()
    const disableDrawer = app.getByRole('dialog', { name: '关闭 API Key 加密同步？' })
    await disableDrawer.getByRole('button', { name: '关闭并清除云端密文' }).click()
    await expect(keySwitch).toHaveAttribute('aria-checked', 'false')
    await expect(app.locator('.toast')).toContainText('已关闭并清除云端 API Key 密文')

    // 退出选择抽屉：先测仅退出（保留本机）
    await go(app, 'today')
    await app.fill('#cin', '待清除草稿 12 元')
    await go(app, 'settings', 'sync')
    await card.getByRole('button', { name: '退出' }).click()
    const logoutKeep = app.getByRole('dialog', { name: '退出账号？' })
    await logoutKeep.getByRole('button', { name: '仅退出（保留本机）' }).click()
    await expect(card.getByRole('radio', { name: '登录' })).toBeChecked()
    await expect(app.locator('#row-reset')).not.toContainText('0 笔账')
    await go(app, 'settings', 'read')
    await expect(app.locator('#set-read').locator('#ai-zhipu-key')).toHaveValue('sync-vault-secret')
    await go(app, 'settings', 'sync')

    // 重新登录后测「退出并清除本机全部数据」
    await card.locator('#account-name').fill('vaultuser')
    await card.locator('#account-password').fill(PASSWORD)
    await card.getByRole('button', { name: '登录', exact: true }).click()
    await expect(card.locator('.who')).toHaveText('vaultuser')

    await card.getByRole('button', { name: '退出' }).click()
    const logoutClear = app.getByRole('dialog', { name: '退出账号？' })
    await logoutClear.getByRole('button', { name: '退出并清除本机全部数据' }).click()
    await expect(card.getByRole('radio', { name: '登录' })).toBeChecked()
    await expect(app.locator('#row-reset')).toContainText('0 笔账')

    // 验证草稿与 API Key 均已清空
    await go(app, 'settings', 'read')
    await expect(app.locator('#set-read').locator('#ai-zhipu-key')).toHaveValue('')
    await go(app, 'today')
    await expect(app.locator('#cin')).toHaveValue('')
  })

  test('别处清本机推进 localEpoch 后，原 ReadPanel 保存拒绝回写旧 Key 并提示', async ({ emptyApp: app }) => {
    await go(app, 'settings', 'read')
    const card = app.locator('#set-read')
    await card.locator('#ai-zhipu-key').fill('stale-old-key')

    // 模拟另一标签页清本机并推进 localEpoch
    await app.evaluate(() => new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('folio-db')
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        const db = req.result
        const tx = db.transaction('meta', 'readwrite')
        const meta = tx.objectStore('meta')
        meta.put({ key: 'localEpoch', value: 'epoch-wiped-elsewhere', updatedAt: Date.now() })
        meta.delete('aiConfig')
        tx.oncomplete = () => { db.close(); resolve() }
        tx.onerror = () => { db.close(); reject(tx.error) }
      }
    }))

    await card.getByRole('button', { name: '保存' }).click()
    await expect(card.getByRole('status')).toContainText('账本已在别处更换或清除，旧草稿未写入，请重新确认')
    await expect(card.locator('#ai-zhipu-key')).toHaveValue('')

    const storedKey = await app.evaluate(() => new Promise<string>((resolve, reject) => {
      const req = indexedDB.open('folio-db')
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        const db = req.result
        const tx = db.transaction('meta', 'readonly')
        const get = tx.objectStore('meta').get('aiConfig')
        get.onsuccess = () => {
          const val = get.result?.value as { zhipu?: { apiKey?: string } } | undefined
          resolve(val?.zhipu?.apiKey ?? '')
          db.close()
        }
        get.onerror = () => { db.close(); reject(get.error) }
      }
    }))
    expect(storedKey).toBe('')
  })

  test('360px 移动端热区 >=44px、无拾宝遮挡且零横向溢出', async ({ app }) => {
    await app.setViewportSize({ width: 360, height: 844 })
    await cloud(app)

    // 记账栏
    const homeOverflow = await app.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
    expect(homeOverflow).toBe(false)
    const composerBox = await app.getByLabel('记账栏 API 配置').boundingBox()
    expect(composerBox!.height).toBeGreaterThanOrEqual(44)

    // 设置 → 外观：拾宝保留预览
    await go(app, 'settings', 'look')
    await expect(app.locator('[data-shibao="stage"]')).toHaveCount(1)

    // 设置 → 识别方式：无拾宝遮挡，按钮、下拉与本机预设 seg 热区 >=44px
    await go(app, 'settings', 'read')
    await expect(app.locator('[data-shibao="stage"]')).toHaveCount(0)
    await app.locator('#set-read').getByRole('radio', { name: '本机接口', exact: true }).check()
    const readCheck = await app.evaluate(() => {
      const overflow = document.documentElement.scrollWidth > window.innerWidth + 1
      const heights = ['#ai-profile-select', '#set-read .ai-profile-actions button', '#set-read .do-row button', '#set-read .seg button'].flatMap((sel) =>
        [...document.querySelectorAll(sel)].map((el) => {
          const rect = el.getBoundingClientRect()
          return { sel, h: rect.height, w: rect.width }
        })
      )
      return { overflow, heights }
    })
    expect(readCheck.overflow).toBe(false)
    expect(readCheck.heights.some((item) => item.sel === '#set-read .seg button')).toBe(true)
    for (const item of readCheck.heights) {
      expect(item.h, item.sel).toBeGreaterThanOrEqual(44)
    }

    // 设置 → 账号和同步（已登录态检查无拾宝遮挡、开关热区与零溢出）
    await go(app, 'settings', 'sync')
    await expect(app.locator('[data-shibao="stage"]')).toHaveCount(0)
    await registerAccount(app.locator('#set-sync'), 'mobileuser')
    const syncCheck = await app.evaluate(() => {
      const overflow = document.documentElement.scrollWidth > window.innerWidth + 1
      const sw = document.querySelector('#set-sync button[role="switch"]')!
      const rect = sw.getBoundingClientRect()
      const after = getComputedStyle(sw, '::after')
      const topInset = parseFloat(after.top) || 0
      const bottomInset = parseFloat(after.bottom) || 0
      const effectiveHeight = rect.height - topInset - bottomInset
      return { overflow, effectiveHeight }
    })
    expect(syncCheck.overflow).toBe(false)
    expect(syncCheck.effectiveHeight).toBeGreaterThanOrEqual(44)
  })
})
