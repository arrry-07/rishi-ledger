import { readFile } from 'node:fs/promises'
import { expect, go, test } from './app'

test.describe('Stage 3B 自动记账 UI 与闭环', () => {
  test('设置页启用、模式切换、平台勾选、关键词保存且刷新保留', async ({ app }) => {
    await go(app, 'settings', 'autobook')
    const panel = app.locator('#set-autobook')

    // Web 端明确提示
    await expect(panel).toContainText('Web 端可配置与模拟测试，自动监听仅限 Android App')

    // 默认关闭，补分类默认开启
    const enableSwitch = panel.getByRole('switch', { name: '启用自动记账' })
    const enrichSwitch = panel.getByRole('switch', { name: '启用当前 API 异步补分类' })
    await expect(enableSwitch).toHaveAttribute('aria-checked', 'false')
    await expect(enrichSwitch).toHaveAttribute('aria-checked', 'true')
    await expect(panel).toContainText('只发商户摘要与分类名，不发金额、日期或原文')

    // 开启自动记账 & 切换模式
    await enableSwitch.click()
    await expect(enableSwitch).toHaveAttribute('aria-checked', 'true')
    await panel.getByRole('button', { name: '先放待确认' }).click()
    await expect(panel.getByRole('button', { name: '先放待确认' })).toHaveAttribute('aria-pressed', 'true')

    // 默认只展示收敛后的 3 大常见来源，不把具体银行堆在主界面；模拟测试下拉也只展示 4 项收敛来源
    await expect(panel.getByRole('group', { name: '监听平台' }).locator('.ab-plat')).toHaveCount(3)
    await expect(panel.locator('#ab-sim-platform option')).toHaveCount(4)

    // 展开按具体银行微调后可单独取消勾选（招商银行）
    await panel.locator('.ab-bank-more > summary').click()
    const cmbBox = panel.locator('.ab-bank-more .ab-plat', { hasText: '招商银行' }).locator('input[type="checkbox"]')
    await expect(cmbBox).toBeChecked()
    await cmbBox.uncheck()
    await expect(cmbBox).not.toBeChecked()

    // 编辑并保存忽略关键词
    await panel.locator('#ab-keywords').fill('广告, 余额宝收益\n会员到期')
    await panel.getByRole('button', { name: '保存关键词' }).click()
    await expect(panel.getByRole('status')).toContainText(/已保存 3\s+个忽略关键词/)

    // 刷新后持久化验证
    await app.reload()
    await go(app, 'settings', 'autobook')
    await expect(enableSwitch).toHaveAttribute('aria-checked', 'true')
    await expect(panel.getByRole('button', { name: '先放待确认' })).toHaveAttribute('aria-pressed', 'true')
    await panel.locator('.ab-bank-more > summary').click()
    await expect(panel.locator('.ab-bank-more .ab-plat', { hasText: '招商银行' }).locator('input[type="checkbox"]')).not.toBeChecked()
    await expect(panel.locator('#ab-keywords')).toHaveValue('广告, 余额宝收益, 会员到期')
    await expect(app.locator('#row-autobook')).toContainText('待确认')
  })

  test('模拟粘贴微信与支付宝通知自动入账并可从 Toast 撤销', async ({ app }) => {
    await go(app, 'settings', 'autobook')
    const panel = app.locator('#set-autobook')

    // 先启用（默认 auto 模式）
    await panel.getByRole('switch', { name: '启用自动记账' }).click()
    await expect(panel.getByRole('button', { name: '直接自动入账' })).toHaveAttribute('aria-pressed', 'true')

    // 自动识别模式：不手动选具体银行，粘贴平安银行通知文本即可自动识别来源并预览
    await panel.locator('#ab-sim-platform').selectOption('auto')
    await panel.locator('#ab-sim-text').fill('平安银行尾号1234刷卡消费 CNY 30.50，商户：校园书店')
    await panel.getByRole('button', { name: '预览解析' }).click()
    await expect(panel.locator('.ab-preview')).toContainText('校园书店')
    await expect(panel.locator('.ab-preview')).toContainText('平安银行')

    // 预览与入账：微信
    await panel.locator('#ab-sim-platform').selectOption('com.tencent.mm')
    await panel.locator('#ab-sim-text').fill('付款金额¥28.50，收款方：瑞幸咖啡，付款方式：零钱')
    await panel.getByRole('button', { name: '预览解析' }).click()
    await expect(panel.locator('.ab-preview')).toContainText('瑞幸咖啡')
    await expect(panel.locator('.ab-preview')).toContainText('28.50')

    await panel.getByRole('button', { name: '模拟入账' }).click()
    await expect(panel.locator('.ab-recent-rows')).toContainText('瑞幸咖啡')
    await expect(app.locator('.toast')).toContainText('自动记账已入账 1 笔')
    await app.locator('.toast button', { hasText: '撤销' }).click()
    await expect(app.locator('.toast')).toContainText('已撤销')
    await expect(panel.locator('.ab-recent-rows')).toHaveCount(0)

    // 支付宝模拟入账 + Toast 撤销
    await panel.locator('#ab-sim-platform').selectOption('com.eg.android.AlipayGphone')
    await panel.locator('#ab-sim-text').fill('交易成功，付款金额¥16.00，收款方：地铁出行，付款方式：花呗')
    await panel.getByRole('button', { name: '模拟入账' }).click()
    await expect(panel.locator('.ab-recent-rows')).toContainText('地铁出行')
    await expect(app.locator('.toast')).toContainText('自动记账已入账 1 笔')
    await app.locator('.toast button', { hasText: '撤销' }).click()
    await expect(app.locator('.toast')).toContainText('已撤销')
    await expect(panel.locator('.ab-recent-rows')).toHaveCount(0)
  })

  test('review 模式进入今日页待确认队列：确认、忽略、失败保留与导出排除 autoBookPending', async ({ app }) => {
    // 初始无待确认时不渲染卡片
    await expect(app.locator('.autobook-queue')).toHaveCount(0)

    await go(app, 'settings', 'autobook')
    const panel = app.locator('#set-autobook')
    await panel.getByRole('switch', { name: '启用自动记账' }).click()
    await panel.getByRole('button', { name: '先放待确认' }).click()

    // 模拟 2 条进入待确认队列（微信 + 支付宝）
    await panel.locator('#ab-sim-platform').selectOption('com.tencent.mm')
    await panel.locator('#ab-sim-text').fill('付款金额¥32.00，收款方：喜茶，付款方式：零钱')
    await panel.getByRole('button', { name: '模拟入账' }).click()
    await expect(panel.locator('.card', { hasText: '模拟测试' }).getByRole('status')).toContainText('已放入今日页')

    await panel.locator('#ab-sim-platform').selectOption('com.eg.android.AlipayGphone')
    await panel.locator('#ab-sim-text').fill('付款金额¥19.80，收款方：肯德基，付款方式：余额宝')
    await panel.getByRole('button', { name: '模拟入账' }).click()
    await expect(panel.locator('.card', { hasText: '模拟测试' }).getByRole('status')).toContainText('已放入今日页')

    // 验证导出的 JSON 不包含 autoBookPending（即使库里确实存在）
    const hasPendingInDb = await app.evaluate(() => new Promise<boolean>((resolve, reject) => {
      const req = indexedDB.open('folio-db')
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        const db = req.result
        const tx = db.transaction('meta', 'readonly')
        const get = tx.objectStore('meta').get('autoBookPending')
        get.onsuccess = () => {
          resolve(Array.isArray(get.result?.value) && get.result.value.length === 2)
          db.close()
        }
        get.onerror = () => { db.close(); reject(get.error) }
      }
    }))
    expect(hasPendingInDb).toBe(true)

    await go(app, 'settings', 'backup')
    const downloadPromise = app.waitForEvent('download')
    await app.locator('#set-backup').getByRole('button', { name: '下载 JSON' }).click()
    const download = await downloadPromise
    const downloadPath = await download.path()
    expect(downloadPath).toBeTruthy()
    const exportedText = await readFile(downloadPath!, 'utf8')
    expect(exportedText).not.toContain('autoBookPending')
    const exportedJson = JSON.parse(exportedText) as { meta?: Array<{ key: string }> }
    expect((exportedJson.meta ?? []).some((row) => row.key === 'autoBookPending')).toBe(false)

    // 回到今日页处理待确认队列
    await go(app, 'today')
    const queue = app.locator('.autobook-queue')
    await expect(queue).toBeVisible()
    await expect(queue.locator('.abq-item')).toHaveCount(2)

    // 确认喜茶入账
    const heytea = queue.locator('.abq-item', { hasText: '喜茶' })
    await heytea.getByRole('button', { name: '确认入账' }).click()
    await expect(queue.locator('.abq-item')).toHaveCount(1)
    await expect(app.locator('.today .day')).toContainText('喜茶')

    // 忽略肯德基
    const kfc = queue.locator('.abq-item', { hasText: '肯德基' })
    await kfc.getByRole('button', { name: '忽略' }).click()
    await expect(app.locator('.autobook-queue')).toHaveCount(0)

    // 缺账户/分类失败时提示并保留该项（真实移除演示银行卡账户，避免回退命中兜底账户）
    await app.evaluate(() => new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('folio-db')
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        const db = req.result
        const tx = db.transaction(['meta', 'accounts'], 'readwrite')
        const accStore = tx.objectStore('accounts')
        const getAll = accStore.getAll()
        getAll.onsuccess = () => {
          for (const acc of getAll.result as Array<{ id: string; kind: string; name: string }>) {
            if (acc.kind === 'bank' || acc.name === '银行卡') {
              accStore.put({ ...acc, deletedAt: Date.now(), updatedAt: Date.now() })
            }
          }
        }
        tx.objectStore('meta').put({
          key: 'autoBookPending',
          value: [{
            id: 'notify-missing-acc',
            type: 'expense',
            amountCents: 4500,
            platform: 'icbc',
            accountName: '工商银行',
            merchant: '测试商店',
            categoryName: '不存在的分类',
            date: '2026-12-20',
            time: '12:00',
            fingerprint: 'auto_notify|icbc|expense|4500|2026-12-20|12:00|deadbeef',
            rawSummary: '工商银行 · 付款 · 测试商店',
            confidence: 'high'
          }],
          updatedAt: Date.now()
        })
        tx.oncomplete = () => { db.close(); resolve() }
        tx.onerror = () => { db.close(); reject(tx.error) }
      }
    }))
    await app.reload()
    await go(app, 'today')
    const missingItem = app.locator('.autobook-queue .abq-item', { hasText: '测试商店' })
    await expect(missingItem).toBeVisible()
    await missingItem.getByRole('button', { name: '确认入账' }).click()
    await expect(missingItem.getByRole('alert')).toContainText('已保留该项')
    await expect(missingItem).toBeVisible()
  })

  test('360px 移动端热区 >=44px、无拾宝遮挡且零横向溢出', async ({ app }) => {
    await app.setViewportSize({ width: 360, height: 844 })
    await go(app, 'settings', 'autobook')
    await expect(app.locator('[data-shibao="stage"]')).toHaveCount(0)

    const panel = app.locator('#set-autobook')
    await panel.getByRole('switch', { name: '启用自动记账' }).click()
    await panel.getByRole('button', { name: '先放待确认' }).click()

    const settingsCheck = await app.evaluate(() => {
      const overflow = document.documentElement.scrollWidth > window.innerWidth + 1
      const heights: Array<{ sel: string; h: number }> = []
      for (const el of document.querySelectorAll('#set-autobook button[role="switch"]')) {
        const rect = el.getBoundingClientRect()
        const after = getComputedStyle(el, '::after')
        heights.push({ sel: 'switch', h: rect.height - (parseFloat(after.top) || 0) - (parseFloat(after.bottom) || 0) })
      }
      for (const sel of ['#set-autobook .seg button', '#set-autobook .ab-plat', '#set-autobook .ai-sel', '#set-autobook #ab-sim-title', '#set-autobook .do-row button']) {
        for (const el of document.querySelectorAll(sel)) {
          heights.push({ sel, h: Math.round(el.getBoundingClientRect().height) })
        }
      }
      const selFace = document.querySelector('#ab-sim-platform')?.closest('.sel-wrap')?.querySelector('.sel-face')
      const selArrow = selFace?.querySelector('.sel-arrow')
      const padRight = selFace && selArrow
        ? selFace.getBoundingClientRect().right - selArrow.getBoundingClientRect().left + (parseFloat(getComputedStyle(selFace).gap) || 0)
        : 0
      return { overflow, heights, padRight }
    })
    expect(settingsCheck.overflow).toBe(false)
    expect(settingsCheck.padRight).toBeGreaterThanOrEqual(32)
    for (const item of settingsCheck.heights) {
      expect(item.h, item.sel).toBeGreaterThanOrEqual(44)
    }

    // 放入一条待确认通知后切回今日页检查 360px 溢出与按钮热区
    await panel.locator('#ab-sim-text').fill('付款金额¥22.00，收款方：便利店，付款方式：零钱')
    await panel.getByRole('button', { name: '模拟入账' }).click()
    await go(app, 'today')
    await expect(app.locator('.autobook-queue')).toBeVisible()
    const todayCheck = await app.evaluate(() => {
      const overflow = document.documentElement.scrollWidth > window.innerWidth + 1
      const btns = [...document.querySelectorAll('.autobook-queue .btn')].map((el) => Math.round(el.getBoundingClientRect().height))
      return { overflow, btns }
    })
    expect(todayCheck.overflow).toBe(false)
    expect(todayCheck.btns.length).toBeGreaterThanOrEqual(2)
    for (const h of todayCheck.btns) {
      expect(h).toBeGreaterThanOrEqual(44)
    }
  })

  test('批次撤回后重入仅显示最新批次，且旧代次保存/模拟/待确认确认均拒绝写入新账本', async ({ app }) => {
    await go(app, 'settings', 'autobook')
    const panel = app.locator('#set-autobook')
    await panel.getByRole('switch', { name: '启用自动记账' }).click()
    await panel.locator('#ab-sim-text').fill('付款金额¥28.50，收款方：瑞幸咖啡，付款方式：零钱')
    await panel.getByRole('button', { name: '模拟入账' }).click()
    await expect(panel.locator('.ab-batches .srow')).toHaveCount(1)

    // 撤回第一批，再重入同一通知，仅最新批次出现
    await panel.locator('.ab-batches').getByRole('button', { name: '撤销批次' }).click()
    await expect(panel.locator('.ab-batches')).toHaveCount(0)
    await panel.getByRole('button', { name: '模拟入账' }).click()
    await expect(panel.locator('.ab-batches .srow')).toHaveCount(1)

    // 1. 模拟另一标签页换代（推进 localEpoch 并写入新账本偏好），旧面板保存关键词必须被拒绝
    await panel.locator('#ab-keywords').fill('旧账本词')
    await app.evaluate(() => new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('folio-db')
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        const db = req.result
        const tx = db.transaction('meta', 'readwrite')
        const meta = tx.objectStore('meta')
        meta.put({ key: 'localEpoch', value: 'epoch-new-save', updatedAt: Date.now() })
        meta.put({ key: 'pref:autoBook', value: { enabled: true, mode: 'auto', useAiEnrich: true, packages: ['com.tencent.mm'], ignoreKeywords: ['新账本词'], updatedAt: Date.now() }, updatedAt: Date.now() })
        tx.oncomplete = () => { db.close(); resolve() }
        tx.onerror = () => { db.close(); reject(tx.error) }
      }
    }))
    await panel.getByRole('button', { name: '保存关键词' }).click()
    await expect(panel.getByRole('status').first()).toContainText('账本已在别处更换')
    const savedKeywords = await app.evaluate(() => new Promise<string[]>((resolve, reject) => {
      const req = indexedDB.open('folio-db')
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        const db = req.result
        const get = db.transaction('meta', 'readonly').objectStore('meta').get('pref:autoBook')
        get.onsuccess = () => { resolve((get.result?.value as { ignoreKeywords?: string[] })?.ignoreKeywords ?? []); db.close() }
        get.onerror = () => { db.close(); reject(get.error) }
      }
    }))
    expect(savedKeywords).toEqual(['新账本词'])

    // 2. 再次换代后，旧面板模拟入账必须被拒绝且不写入新账本
    const txCountBeforeSim = await app.evaluate(() => new Promise<number>((resolve, reject) => {
      const req = indexedDB.open('folio-db')
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        const db = req.result
        const get = db.transaction('transactions', 'readonly').objectStore('transactions').count()
        get.onsuccess = () => { resolve(get.result); db.close() }
        get.onerror = () => { db.close(); reject(get.error) }
      }
    }))
    await app.evaluate(() => new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('folio-db')
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        const db = req.result
        const tx = db.transaction('meta', 'readwrite')
        tx.objectStore('meta').put({ key: 'localEpoch', value: 'epoch-new-sim', updatedAt: Date.now() })
        tx.oncomplete = () => { db.close(); resolve() }
        tx.onerror = () => { db.close(); reject(tx.error) }
      }
    }))
    await panel.locator('#ab-sim-text').fill('付款金额¥66.00，收款方：旧模拟商户，付款方式：零钱')
    await panel.getByRole('button', { name: '模拟入账' }).click()
    await expect(panel.locator('.card', { hasText: '模拟测试' }).getByRole('status')).toContainText('账本已在别处更换，本次模拟已取消')
    const txCountAfterSim = await app.evaluate(() => new Promise<number>((resolve, reject) => {
      const req = indexedDB.open('folio-db')
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        const db = req.result
        const get = db.transaction('transactions', 'readonly').objectStore('transactions').count()
        get.onsuccess = () => { resolve(get.result); db.close() }
        get.onerror = () => { db.close(); reject(get.error) }
      }
    }))
    expect(txCountAfterSim).toBe(txCountBeforeSim)

    // 3. 今日页待确认队列在另一标签页换代后，点击确认必须被拒绝且不写入新账本
    await app.evaluate(() => new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('folio-db')
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        const db = req.result
        const tx = db.transaction('meta', 'readwrite')
        tx.objectStore('meta').put({
          key: 'autoBookPending',
          value: [{
            id: 'notify-stale-pending',
            type: 'expense',
            amountCents: 3800,
            platform: 'wechat',
            accountName: '微信',
            merchant: '跨代待确认店',
            categoryName: '餐饮',
            date: '2026-12-20',
            time: '12:00',
            fingerprint: 'auto_notify|wechat|expense|3800|2026-12-20|12:00|cafebabe',
            rawSummary: '微信 · 付款 · 跨代待确认店',
            confidence: 'high'
          }],
          updatedAt: Date.now()
        })
        tx.oncomplete = () => { db.close(); resolve() }
        tx.onerror = () => { db.close(); reject(tx.error) }
      }
    }))
    await app.reload()
    await go(app, 'today')
    const staleItem = app.locator('.autobook-queue .abq-item', { hasText: '跨代待确认店' })
    await expect(staleItem).toBeVisible()
    await app.evaluate(() => new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('folio-db')
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        const db = req.result
        const tx = db.transaction('meta', 'readwrite')
        tx.objectStore('meta').put({ key: 'localEpoch', value: 'epoch-new-approve', updatedAt: Date.now() })
        tx.oncomplete = () => { db.close(); resolve() }
        tx.onerror = () => { db.close(); reject(tx.error) }
      }
    }))
    await staleItem.getByRole('button', { name: '确认入账' }).click()
    await expect(app.locator('.toast')).toContainText('账本已在别处更换，请刷新后重试')
    const txCountAfterApprove = await app.evaluate(() => new Promise<number>((resolve, reject) => {
      const req = indexedDB.open('folio-db')
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        const db = req.result
        const get = db.transaction('transactions', 'readonly').objectStore('transactions').count()
        get.onsuccess = () => { resolve(get.result); db.close() }
        get.onerror = () => { db.close(); reject(get.error) }
      }
    }))
    expect(txCountAfterApprove).toBe(txCountBeforeSim)
  })
})
