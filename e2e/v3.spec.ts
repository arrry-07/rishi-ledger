import { confirm, expect, go, record, test } from './app'

const entry = JSON.stringify({ kind: 'entry', transactions: [{ type: 'expense', amount: 22, category: '交通', account: '微信', note: '打车' }], journals: [] })
const SECTIONS = ['budget', 'accounts', 'repeat', 'read', 'backup', 'bin', 'sync', 'move', 'import', 'look', 'lock', 'keys', 'reset']

test.describe('记下', () => {
  test('本地规则边写边列，点一次入账，不发请求', async ({ app }) => {
    const sent: string[] = []
    app.on('request', (request) => { if (request.method() === 'POST') sent.push(request.url()) })
    await app.locator('#cin').pressSequentially('咖啡 18 元，地铁 4 元')
    await expect(app.locator('.review .line')).toHaveCount(2)
    await expect(app.locator('#cin')).toBeFocused()
    await expect(app.locator('.day .tx', { hasText: '咖啡' })).toHaveCount(0)
    await app.locator('.say .btn.pri').click()
    await expect(app.locator('.day .tx.fresh')).toHaveCount(2)
    await expect(app.locator('#cin')).toHaveValue('')
    expect(sent).toEqual([])
  })

  test('改过分类再接着打字，改的还在；去掉的行不回来', async ({ app }) => {
    await app.fill('#cin', '咖啡 18 元')
    await app.locator('.review').getByLabel('分类').selectOption('社交聚餐')
    await app.locator('#cin').press('End')
    await app.keyboard.type('，地铁 4 元')
    const line = app.locator('.review .line')
    await expect(line).toHaveCount(2)
    await expect(line.first().getByLabel('分类')).toHaveValue('社交聚餐')
    await line.nth(1).getByRole('button', { name: '去掉这笔' }).click()
    await app.locator('#cin').press('End')
    await app.keyboard.type('，水果 9 元')
    await expect(line).toHaveCount(2)
    await expect(app.locator('.review').getByLabel('备注').nth(1)).toHaveValue('水果')
  })

  test('有「请核对」没处理时，按钮和快捷键都不能记下', async ({ app }) => {
    await app.fill('#cin', '和室友吃火锅 AA 了 120 我出一半')
    const review = app.locator('.review')
    await expect(review).toContainText('请核对')
    await expect(confirm(app)).toBeDisabled()
    await app.locator('#cin').press('Control+Enter')
    await expect(review).toContainText('先核对标红的金额')
    await expect(app.locator('.day .tx', { hasText: '火锅' })).toHaveCount(0)
    await review.getByRole('button', { name: '没问题' }).click()
    await app.locator('#cin').press('Control+Enter')
    await expect(app.locator('.day .tx', { hasText: '火锅' })).toHaveCount(1)
  })

  test('改掉标红的金额也算核对过', async ({ app }) => {
    await app.fill('#cin', '和室友吃火锅 AA 了 120 我出一半')
    await app.locator('.review').getByLabel('金额').fill('60')
    await confirm(app).click()
    await expect(app.locator('.day .tx', { hasText: '火锅' })).toContainText('60.00')
  })

  test('会外发的方式：点第一次才发、只列出来，点第二次才入账', async ({ app }) => {
    let sent = 0
    await app.route('**/api/ai/chat', (route) => { sent++; return route.fulfill({ json: { choices: [{ message: { content: entry } }] } }) })
    await go(app, 'settings', 'read')
    await app.locator('#set-read').getByLabel('智谱 Key').fill('test-key')
    await app.locator('#set-read').getByRole('button', { name: '保存' }).click()
    await expect(app.locator('#row-read')).toHaveText('识别方式智谱')
    await go(app, 'today')
    await app.locator('#cin').pressSequentially('打车 22 元')
    await expect(app.locator('.say')).toContainText('会把这段话发给智谱')
    await expect(app.locator('.review')).toHaveCount(0)
    expect(sent).toBe(0)
    await app.locator('.say .btn.pri').click()
    await expect(app.locator('.review')).toContainText('这次用大模型识别')
    expect(sent).toBe(1)
    await expect(app.locator('.day .tx', { hasText: '打车' })).toHaveCount(0)
    await app.locator('.say .btn.pri').click()
    await expect(app.locator('.day .tx', { hasText: '打车' })).toHaveCount(1)
    expect(sent).toBe(1)
  })
})

test.describe('翻日期', () => {
  test('焦点留在箭头上，连按能一直翻；前几天点了能补记', async ({ app }) => {
    await app.getByLabel('前一天').focus()
    await app.keyboard.press('Enter')
    await app.keyboard.press('Enter')
    await expect(app.getByLabel('前一天')).toBeFocused()
    await expect(app.locator('h1')).toHaveAccessibleName(/^12月18日/)
    await app.locator('.past .tx').first().click()
    await expect(app.locator('h1')).toHaveAccessibleName(/^12月17日/)
    await expect(app.getByLabel('前一天')).toBeFocused()
    await app.getByRole('button', { name: '回到今天' }).click()
    await expect(app.locator('h1')).toHaveAccessibleName(/^12月20日/)
  })

  test('标出农历和节气', async ({ app }) => {
    await expect(app.locator('.head')).toContainText('农历十一月十二')
    await app.keyboard.press('ArrowRight')
    await app.keyboard.press('ArrowRight')
    await expect(app.locator('.head')).toContainText('农历十一月十四冬至')
  })
})

test.describe('设置的二级地址', () => {
  test.describe('手机', () => {
    test.use({ viewport: { width: 390, height: 640 } })

    test('进详情焦点到标题，返回时回到原来的位置和那一行', async ({ app }) => {
      await go(app, 'settings')
      const row = app.locator('#row-keys')
      await row.scrollIntoViewIfNeeded()
      const top = await app.evaluate(() => window.scrollY)
      expect(top).toBeGreaterThan(100)
      for (const back of ['系统返回', '页内返回']) {
        await row.click()
        await expect(app).toHaveURL(/#settings\/keys$/)
        await expect(app.locator('.idx')).toHaveCount(0)
        await expect(app.locator('#set-keys h2').first()).toBeFocused()
        expect(await app.evaluate(() => window.scrollY)).toBe(0)
        if (back === '系统返回') await app.goBack()
        else await app.locator('.up').click()
        await expect(app).toHaveURL(/#settings$/)
        await expect(row).toBeFocused()
        await app.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
        expect(await app.evaluate(() => window.scrollY)).toBe(top)
      }
      await app.goBack()
      await expect(app.locator('#cin')).toBeVisible()
    })

    test('从今日页直接进详情，系统返回先回目录，再回今日', async ({ app }) => {
      await record(app, '午餐 9 元')
      await app.getByRole('button', { name: '去备份' }).click()
      await expect(app.locator('#set-backup h2').first()).toBeFocused()
      await app.goBack()
      await expect(app.locator('.idx')).toBeVisible()
      await app.goBack()
      await expect(app.locator('#cin')).toBeVisible()
    })

    test('命令面板跳进详情，返回先回目录；刷新后也一样', async ({ app }) => {
      await go(app, 'calendar')
      await app.keyboard.press('Control+k')
      await app.getByText('快捷键', { exact: true }).click()
      await expect(app.locator('#set-keys h2').first()).toBeFocused()
      await app.reload()
      await expect(app.locator('#set-keys')).toBeVisible()
      await app.goBack()
      await expect(app.locator('.idx')).toBeVisible()
      await app.goBack()
      await expect(app.locator('.cal')).toBeVisible()
    })

    test('详情里开了弹层，返回键先关弹层再回目录', async ({ app }) => {
      await go(app, 'settings')
      await app.locator('#row-sync').click()
      await app.keyboard.press('Control+k')
      await expect(app.locator('.pal')).toBeVisible()
      await app.goBack()
      await expect(app.locator('.pal')).toHaveCount(0)
      await expect(app.locator('#set-sync')).toBeVisible()
      await app.goBack()
      await expect(app.locator('.idx')).toBeVisible()
    })
  })

  test('电脑上目录和详情并排，换一项时目录不跳走', async ({ app }) => {
    await app.setViewportSize({ width: 1280, height: 500 })
    await go(app, 'settings')
    await expect(app.locator('#set-budget')).toBeVisible()
    await app.evaluate(() => window.scrollTo(0, 200))
    await app.locator('#row-look').click()
    await expect(app.locator('#set-look h2').first()).toBeFocused()
    await expect(app.locator('.idx')).toBeVisible()
    expect(await app.evaluate(() => window.scrollY)).toBeGreaterThan(100)
    await app.goBack()
    await expect(app.locator('#set-budget')).toBeVisible()
  })

  test('不认识的地址当成目录，不会空白', async ({ app }) => {
    await app.evaluate(() => { location.hash = 'settings/nothing' })
    await expect(app.locator('.idx')).toBeVisible()
    await expect(app.locator('#set-budget')).toBeVisible()
  })

  for (const width of [360, 390, 861, 1181, 1440, 1920]) test(`${width} 宽，十三项都不横向溢出`, async ({ app }) => {
    await app.setViewportSize({ width, height: 844 })
    for (const section of SECTIONS) {
      await go(app, 'settings', section)
      const wide = await app.evaluate(() => [...document.querySelectorAll('main *, .top *')].filter((item) => { const box = item.getBoundingClientRect(); return box.width && (box.right > document.documentElement.clientWidth + 1 || box.left < -1) }).map((item) => `${item.tagName}.${item.getAttribute('class')}`))
      expect(wide, section).toEqual([])
    }
  })
})

test('打开弹层时，排队的「已自动入账」留下来，关掉后还看得到', async ({ app }) => {
  await go(app, 'settings', 'backup')
  const rule = { id: 'auto', title: '自动支出', type: 'expense', amountCents: 100, categoryId: 'cat-food', accountId: 'account-wechat', cadence: 'daily', dayOfPeriod: 1, autoPost: true, enabled: true, lastTriggeredDate: null, updatedAt: Date.now(), deletedAt: null }
  const data = { transactions: [], recurringRules: [rule, { ...rule, id: 'auto-2', title: '自动支出二' }] }
  await app.locator('#set-backup input[type=file]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) })
  await expect(app.locator('#row-reset')).toContainText('19 笔账')
  await expect(app.locator('.toast')).toContainText('备份已合并')
  await app.keyboard.press('Control+k')
  await expect(app.locator('.pal')).toBeVisible()
  await expect(app.locator('.toast')).not.toContainText('备份已合并')
  await app.clock.fastForward(8000)
  await app.keyboard.press('Escape')
  await expect(app.locator('.toast')).toBeVisible()
  await expect(app.locator('.toast')).toContainText('2 条固定收支已自动入账')
  await app.clock.runFor(5600)
  await expect(app.locator('.toast')).toHaveCount(0)
})

test('旧的强调色「靛」按默认蓝显示，设置里不再列出', async ({ app }) => {
  await app.evaluate(() => localStorage.setItem('rishi-look', JSON.stringify({ skin: 'paper', accent: 1 })))
  await app.reload()
  await go(app, 'settings', 'look')
  await expect(app.getByRole('radio', { name: '强调色：默认' })).toBeChecked()
  await expect(app.getByRole('radio', { name: /强调色/ })).toHaveCount(5)
  expect(await app.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ac').trim())).toBe('#2d62ba')
  await app.getByRole('radio', { name: '强调色：柿' }).check()
  await app.reload()
  await expect(app.getByRole('radio', { name: '强调色：柿' })).toBeChecked()
})
