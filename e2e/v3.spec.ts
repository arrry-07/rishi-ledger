import { confirm, expect, go, picture, record, shadows, test } from './app'
import type { Page } from '@playwright/test'

const entry = JSON.stringify({ kind: 'entry', transactions: [{ type: 'expense', amount: 22, category: '交通', account: '微信', note: '打车' }], journals: [] })
const SECTIONS = ['budget', 'accounts', 'repeat', 'read', 'backup', 'bin', 'sync', 'move', 'import', 'look', 'lock', 'keys', 'reset']

/** 填上智谱 Key，转发换成假的：每次都认成同一笔打车。返回发出去的内容。 */
async function useZhipu(app: Page) {
  const sent: string[] = []
  await app.route('**/api/ai/chat', (route) => { sent.push(route.request().postData() ?? ''); return route.fulfill({ json: { choices: [{ message: { content: entry } }] } }) })
  await go(app, 'settings', 'read')
  await app.locator('#set-read').getByLabel('智谱 Key').fill('test-key')
  await app.locator('#set-read').getByRole('button', { name: '保存' }).click()
  await expect(app.locator('#row-read')).toHaveText('识别方式智谱')
  await go(app, 'today')
  return sent
}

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

  test('有「请核对」没处理时，按钮跳到金额且快捷键不能记下', async ({ app }) => {
    await app.fill('#cin', '和室友吃火锅 AA 了 120 我出一半')
    const review = app.locator('.review')
    const reviewBtn = review.locator('footer .btn.pri')
    await expect(review).toContainText('请核对')
    await expect(reviewBtn).toHaveText('还有 1 处要核对')
    await reviewBtn.click()
    await expect(review.getByLabel('金额')).toBeFocused()
    await expect(app.locator('.day .tx', { hasText: '火锅' })).toHaveCount(0)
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
    const sent = await useZhipu(app)
    await app.locator('#cin').pressSequentially('打车 22 元')
    await expect(app.locator('.say')).toContainText('会把这段话发给智谱')
    await expect(app.locator('.review')).toHaveCount(0)
    expect(sent).toHaveLength(0)
    await app.locator('.say .btn.pri').click()
    await expect(app.locator('.review')).toContainText('这次用大模型识别')
    expect(sent).toHaveLength(1)
    await expect(app.locator('.day .tx', { hasText: '打车' })).toHaveCount(0)
    await app.locator('.say .btn.pri').click()
    await expect(app.locator('.day .tx', { hasText: '打车' })).toHaveCount(1)
    expect(sent).toHaveLength(1)
  })

  test('本地列好清单再开智谱：接着写的字有提示，点了才发，不会悄悄丢掉', async ({ app }) => {
    await app.fill('#cin', '午餐 26 元')
    await expect(app.locator('.review .line')).toHaveCount(1)
    const sent = await useZhipu(app)
    await expect(app.locator('.review .line')).toHaveCount(1)
    await expect(app.locator('.review')).not.toContainText('文字后来改过')
    await app.locator('#cin').press('End')
    await app.locator('#cin').pressSequentially('，打车 22 元')
    await expect(app.locator('.review')).toContainText('文字后来改过，下面还是按原来那段列的。点「重新识别」会发给智谱。')
    expect(sent).toHaveLength(0)
    await app.getByRole('button', { name: '重新识别' }).click()
    await expect(app.locator('.review').getByLabel('备注')).toHaveValue('打车')
    expect(sent).toHaveLength(1)
    expect(sent[0]).toContain('午餐 26 元，打车 22 元')
  })

  test('开着智谱只附图列出清单，再写的字也能识别', async ({ app }) => {
    const sent = await useZhipu(app)
    await app.locator('.composer input[type=file]').setInputFiles(await picture(app, 'teal'))
    await expect(app.locator('.composer .ph img')).toHaveCount(1)
    await app.locator('.say .btn.pri').click()
    await expect(app.locator('.review').getByLabel('记事标题')).toHaveValue('12月20日的照片')
    await app.fill('#cin', '打车 22 元')
    await app.getByRole('button', { name: '重新识别' }).click()
    await expect(app.locator('.review').getByLabel('备注')).toHaveValue('打车')
    await expect(app.locator('.review')).toContainText('1 张图片会挂在第一笔账上')
    expect(sent).toHaveLength(1)
    await confirm(app).click()
    await expect(app.locator('.day .tx', { hasText: '打车' })).toHaveCount(1)
    await expect(app.locator('.day .ph img')).toHaveCount(1)
  })

  test('只附图时改过的标题，旁边加一条记事再刷新，两条都在', async ({ app }) => {
    await app.locator('.composer input[type=file]').setInputFiles(await picture(app, 'teal'))
    const titles = app.locator('.review').getByLabel('记事标题')
    await titles.fill('周末爬山')
    await app.getByRole('button', { name: '加记事' }).click()
    await titles.last().fill('排队很久')
    await app.reload()
    await expect(confirm(app)).toHaveText('记下这 2 条')
    await confirm(app).click()
    await expect(app.locator('.day')).toContainText('周末爬山')
    await expect(app.locator('.day')).toContainText('排队很久')
    // 从草稿恢复的图片入账后要真的显示得出来，Safari 曾经是坏图
    await expect.poll(() => app.locator('.day .ph img').first().evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(320)
  })

  test('大模型列好清单后问一句账，清单和改过的内容还在', async ({ app }) => {
    await useZhipu(app)
    await app.fill('#cin', '打车 22 元')
    await app.locator('.say .btn.pri').click()
    await app.locator('.review').getByLabel('金额').fill('25')
    await app.route('**/api/ai/chat', (route) => route.fulfill({ json: { choices: [{ message: { content: JSON.stringify({ kind: 'query', query: { flow: 'expense', aggregation: 'sum', categoryNames: ['餐饮'], dateRange: { from: '2026-12-01', to: '2026-12-31' } } }) } }] } }))
    await app.fill('#cin', '本月餐饮花了多少')
    await app.getByRole('button', { name: '查账', exact: true }).click()
    await expect(app.locator('.answer')).toBeVisible()
    await expect(app.locator('.review').getByLabel('金额')).toHaveValue('25')
    // 文字是问账的句子，Ctrl+回车也是问，不会把上面那笔入账
    await app.locator('#cin').press('Control+Enter')
    await expect(app.locator('.answer')).toBeVisible()
    await expect(app.locator('.review').getByLabel('金额')).toHaveValue('25')
    await expect(app.locator('.day .tx', { hasText: '打车' })).toHaveCount(0)
    // 关掉结果还能再问
    await app.getByRole('button', { name: '关闭查账结果' }).click()
    await expect(app.getByRole('button', { name: '查账', exact: true })).toBeVisible()
  })

  test('只打了标签，会说还缺什么', async ({ app }) => {
    await app.fill('#cin', '#旅行')
    await app.locator('.say .btn.pri').click()
    await expect(app.locator('.composer, .toast').filter({ hasText: '只有标签' }).first()).toBeVisible()
  })

  test('手动加过一笔再改成查账：那一笔还在，也能查', async ({ app }) => {
    await app.fill('#cin', '午餐 26 元')
    await app.getByRole('button', { name: '加一笔' }).click()
    await app.locator('.review .line').last().getByLabel('备注').fill('键盘')
    await app.locator('.review .line').last().getByLabel('金额').fill('50')
    await app.fill('#cin', '本月餐饮花了多少')
    await expect(app.locator('.review .line')).toHaveCount(1)
    await app.getByRole('button', { name: '查账', exact: true }).click()
    await expect(app.locator('.answer')).toContainText('餐饮支出')
    await expect(confirm(app)).toHaveText('记下这 1 条')
    await confirm(app).click()
    await expect(app.locator('.day .tx', { hasText: '键盘' })).toContainText('50.00')
  })

  test('清单里每一项都能改，改的都入账', async ({ app }) => {
    await app.fill('#cin', '午餐 26 元。和同学聊得很开心 #朋友')
    const bill = app.locator('.review .line').filter({ has: app.getByLabel('金额') }).first()
    const note = app.locator('.review .line').filter({ has: app.getByLabel('记事标题') }).first()
    await expect(app.locator('.review')).toContainText('标签：#')
    await expect(app.locator('.review .belong')).toContainText('#朋友')
    await bill.getByLabel('备注').fill('和同学吃饭')
    await bill.getByLabel('分类').selectOption('社交聚餐')
    await bill.getByLabel('账户').selectOption('支付宝')
    if (await bill.getByLabel('值得的花费').getAttribute('aria-pressed') !== 'true') await bill.getByLabel('值得的花费').click()
    await note.getByLabel('记事标题').fill('聊到很晚')
    if (await note.getByLabel('有意义的事').getAttribute('aria-pressed') !== 'true') await note.getByLabel('有意义的事').click()
    await app.getByRole('button', { name: '加一笔' }).click()
    const added = app.locator('.review .line').filter({ has: app.getByLabel('金额') }).last()
    await added.getByTitle('切换收入 / 支出').click()
    await expect(added.getByTitle('切换收入 / 支出')).toHaveText('收入')
    await added.getByLabel('备注').fill('卖旧书')
    await added.getByLabel('金额').fill('45')
    await app.getByRole('button', { name: '加记事' }).click()
    await app.locator('.review').getByLabel('记事标题').last().fill('加的一条')
    await app.locator('.review').getByLabel('记到哪一天').fill('2026-12-18')
    await expect(confirm(app)).toHaveText('记下这 4 条')
    await confirm(app).click()
    await expect(app.locator('.bigday')).toHaveText('18')
    const day = app.locator('.day')
    const mealRow = day.locator('.tx', { hasText: '和同学吃饭' })
    await expect(mealRow.locator('.tx-chip.cat')).toHaveText('社交聚餐')
    await expect(mealRow.locator('.tx-acct')).toHaveText('支付宝')
    await expect(mealRow.locator('.star, [data-icon=star], .icon').first()).toBeVisible()
    await expect(day.locator('.tx', { hasText: '卖旧书' })).toContainText('+45.00')
    await expect(day).toContainText('聊到很晚')
    await expect(day).toContainText('加的一条')
  })

  test('逐项填能选分类、标值得', async ({ app }) => {
    await app.getByRole('button', { name: '逐项填' }).click()
    await app.getByLabel('金额（元）').fill('12.5')
    await app.locator('.manual').getByLabel('分类').selectOption('交通出行')
    await app.locator('.manual').getByLabel('备注').fill('公交')
    await app.getByLabel('值得的花费').check()
    await app.locator('.say .btn.pri').click()
    const saved = await app.evaluate(async () => {
      const open = indexedDB.open('folio-db')
      const db = await new Promise<IDBDatabase>((resolve) => { open.onsuccess = () => resolve(open.result) })
      const read = db.transaction('transactions').objectStore('transactions').getAll()
      const rows = await new Promise<Array<{ note: string; amountCents: number; categoryId: string; worthy: boolean }>>((resolve) => { read.onsuccess = () => resolve(read.result) })
      db.close()
      return rows.find((item) => item.note === '公交')
    })
    expect(saved).toMatchObject({ amountCents: 1250, categoryId: 'cat-transport', worthy: true })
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
      await app.fill('#cin', '午餐 9 元')
      await app.fill('.review input[type=date]', '2026-12-13')
      await app.click('.review .pri')
      await expect(app.locator('.review')).toHaveCount(0)
      await app.getByRole('button', { name: '回到今天' }).click()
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
      await app.locator('.pal input').fill('快捷键')
      await app.locator('.pall button', { hasText: '快捷键' }).click()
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

  test('键盘进详情时，标题上看得见焦点框', async ({ app }) => {
    await go(app, 'settings')
    await app.locator('#row-accounts').focus()
    await app.keyboard.press('Enter')
    const title = app.locator('#set-accounts h2').first()
    await expect(title).toBeFocused()
    expect(await title.evaluate((node) => getComputedStyle(node).outlineStyle)).toBe('solid')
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
  await expect(app.locator('.toast')).toContainText('备份已合并')
  await app.clock.fastForward(8000)
  await app.keyboard.press('Escape')
  await expect(app.locator('.pal')).toHaveCount(0)
  await expect(app.locator('.toast')).toContainText('备份已合并')
  await app.clock.runFor(15500)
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
  expect(await app.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ac').trim())).toBe('#b83825')
  await app.getByRole('radio', { name: '强调色：柿' }).check()
  await app.reload()
  await expect(app.getByRole('radio', { name: '强调色：柿' })).toBeChecked()
})

test('花了上百万、字号调大，手机上六页也不横向滚动', async ({ app }) => {
  await app.setViewportSize({ width: 360, height: 780 })
  await record(app, '买设备 1234567.89 元')
  await app.evaluate(() => localStorage.setItem('rishi-look', JSON.stringify({ skin: 'paper', fs: 1.15 })))
  await app.reload()
  for (const route of ['today', 'calendar', 'insights', 'review', 'savings', 'settings'] as const) {
    await go(app, route)
    if (route === 'insights') await expect(app.locator('.board')).toContainText('¥1,23')
    await expect.poll(() => app.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), route).toBe(0)
  }
})

test('点过风格单选后，单键快捷键照常用', async ({ app }) => {
  await go(app, 'settings', 'look')
  // 换主题等过渡开始才生效，点完要等一下才显示选中
  await app.getByRole('radio', { name: '夜读' }).click()
  await expect(app.getByRole('radio', { name: '夜读' })).toBeChecked()
  await expect(app.locator('html')).toHaveAttribute('data-look', 'night')
  await app.keyboard.press('2')
  await expect(app.locator('.cal')).toBeVisible()
})

test('总预算超了有文字，不只变红', async ({ app }) => {
  await go(app, 'settings', 'budget')
  const total = app.getByLabel('每月总预算')
  await expect(total).toHaveValue('3,650')
  // 按 Tab 进来直接打字是替换，不是接在 3650 后面
  await app.locator('#set-budget h2').first().focus()
  await app.keyboard.press('Tab')
  await expect(total).toBeFocused()
  await app.keyboard.type('100')
  await app.keyboard.press('Enter')
  await expect(app.locator('#row-budget')).toContainText('每月 ¥100')
  await expect(app.locator('.total')).toContainText('已花 ¥666，超了 ¥566')
})

test('超了不到一块钱写到分；焦点还回预算框时直接打字也是替换', async ({ app }) => {
  await record(app, '午餐 0.3 元')
  await go(app, 'settings', 'budget')
  const total = app.getByLabel('每月总预算')
  await total.click()
  await app.keyboard.press('Control+k')
  await expect(app.getByRole('dialog')).toBeVisible()
  await app.keyboard.press('Escape')
  await expect(total).toBeFocused()
  await app.keyboard.type('666')
  await app.keyboard.press('Enter')
  await expect(app.locator('#row-budget')).toContainText('每月 ¥666')
  await expect(app.locator('.total')).toContainText('超了 ¥0.30')
})

test('总预算填了认不出的字，保留原文并报错，不悄悄改成不限', async ({ app }) => {
  await go(app, 'settings', 'budget')
  const total = app.getByLabel('每月总预算')
  await total.fill('3650左右')
  await total.blur()
  await expect(total).toHaveValue('3650左右')
  await expect(total).toHaveAttribute('aria-invalid', 'true')
  await expect(app.locator('.total')).toContainText('只能填数字，例如 3650')
  await expect(app.locator('#row-budget')).toContainText('每月 ¥3,650')
})

test('恢复默认模型：展开给人看，提示要保存', async ({ app }) => {
  await go(app, 'settings', 'read')
  const card = app.locator('#set-read')
  await card.getByText('换模型').click()
  await card.getByLabel('文字模型').fill('other')
  await card.getByText('换模型').click()
  await card.getByRole('button', { name: '恢复默认模型' }).click()
  await expect(card.getByLabel('文字模型')).toBeVisible()
  await expect(card.getByLabel('文字模型')).toHaveValue('glm-4.7-flash')
  await expect(card.getByRole('status')).toContainText('点「保存」生效')
})

test('字体下载不到时海报照样导出，界面上的数字字体不变', async ({ app }) => {
  await go(app, 'insights')
  const digits = () => app.evaluate(() => { const probe = document.createElement('span'); probe.style.cssText = 'font:500 200px "Newsreader Variable";position:absolute'; probe.textContent = '0123456789'; document.body.append(probe); const { width } = probe.getBoundingClientRect(); probe.remove(); return width })
  await app.evaluate(() => document.fonts.load('500 20px "Newsreader Variable"', '0123456789'))
  const before = await digits()
  await app.route(/noto-sans-sc.*woff2/, (route) => route.fulfill({ status: 200, contentType: 'font/woff2', body: '' }))
  const download = app.waitForEvent('download')
  await app.getByRole('button', { name: '导出图片' }).click()
  expect((await download).suggestedFilename()).toMatch(/\.png$/)
  await expect(app.locator('.toast')).toContainText('用了系统字体')
  expect(await digits()).toBe(before)
})

test('断网导出过一次，联网后再导出能拿到数字字体', async ({ app }) => {
  await go(app, 'insights')
  await app.route(/newsreader-latin-opsz.*woff2/, (route) => route.fulfill({ status: 200, contentType: 'font/woff2', body: '' }))
  const face = () => app.evaluate(() => [...document.fonts].filter((font) => font.family.includes('Newsreader Poster')).map((font) => font.status))
  await app.getByRole('button', { name: '导出图片' }).click()
  await expect(app.locator('.toast')).toContainText('用了系统字体')
  expect(await face()).toEqual(['error'])
  await app.unroute(/newsreader-latin-opsz.*woff2/)
  await app.getByRole('button', { name: '导出图片' }).click()
  await expect.poll(face).toEqual(['loaded'])
})

test('大图关掉时淡出的是画面本身，不重新加载已经释放的图片', async ({ app }) => {
  await app.locator('.composer input[type=file]').setInputFiles(await picture(app, 'teal'))
  await expect(app.locator('.composer .ph img')).toHaveCount(1)
  await record(app, '傍晚沿着江边走了很久')
  await app.locator('.day .ph').getByRole('button', { name: '看大图' }).click()
  await expect(app.locator('.lb img')).toBeVisible()
  await expect.poll(() => app.locator('.lb img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(320)
  const seen = await shadows(app, '.lb-out', (host) => {
    const canvas = host.querySelector('canvas')
    const middle = canvas?.getContext('2d')?.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data
    return { images: host.querySelectorAll('img').length, middle: middle && [...middle] }
  })
  await app.keyboard.press('Escape')
  await expect(app.locator('.lb')).toHaveCount(0)
  const [shadow] = await seen() as Array<{ images: number; middle?: number[] }>
  expect(shadow.images).toBe(0)
  // teal，图片存的时候压缩过，颜色允许差一点
  expect(shadow.middle?.[0]).toBeLessThan(12)
  expect(Math.abs((shadow.middle?.[1] ?? 0) - 128)).toBeLessThan(12)
  await app.clock.runFor(200)
  await expect(app.locator('exit-shadow')).toHaveCount(0)
})

test('手机上攒钱卡的「全部」，上下偏一点也点得中', async ({ app }) => {
  await app.setViewportSize({ width: 390, height: 844 })
  const link = app.locator('#today-savings .link')
  await link.scrollIntoViewIfNeeded()
  const box = (await link.boundingBox())!
  await app.mouse.click(box.x + box.width / 2, box.y - 9)
  await expect(app.locator('.pots')).toBeVisible()
})

test('第二批：搜索 PIN 与 Tab 回车按焦点项执行', async ({ app }) => {
  await app.keyboard.press('Control+k')
  await app.locator('.pal input').fill('PIN')
  await expect(app.locator('.pall button', { hasText: '隐私锁' })).toBeVisible()
  await app.keyboard.press('Enter')
  await expect(app.locator('#set-lock')).toBeVisible()

  await app.keyboard.press('Control+k')
  await app.locator('.pall button').filter({ hasText: '去洞察' }).focus()
  await app.keyboard.press('Enter')
  await expect(app.locator('.board')).toBeVisible()
  await expect(app).toHaveURL(/#insights$/)
})

test('第二批：攒钱一键存入与回车不触发、回顾心情图例', async ({ app }) => {
  await go(app, 'savings')
  const pot = app.locator('.pot').first()
  const btn = pot.locator('.in-pot')
  await expect(btn).toContainText(/存入 ¥\d+/)
  const before = await pot.locator('.saved').innerText()
  await pot.getByLabel(/的金额$/).focus()
  await app.keyboard.press('Enter')
  await expect(pot.locator('.saved')).toHaveText(before)
  await btn.click()
  await expect(pot.locator('.saved')).not.toHaveText(before)

  await go(app, 'review')
  await expect(app.locator('.mlegend')).toContainText('很糟')
  await expect(app.locator('.mlegend')).toContainText('很好')
})

test('第二批：跟随系统换风格提示、导入表格引导', async ({ app }) => {
  await app.evaluate(() => localStorage.setItem('rishi-look', JSON.stringify({ skin: 'auto' })))
  await app.reload()
  await app.keyboard.press('s')
  await expect(app.locator('.toast')).toContainText('不再跟随系统')

  await go(app, 'settings', 'import')
  await expect(app.locator('.import-help')).toHaveAttribute('open', '')
  await app.locator('#set-import input[type=file]').setInputFiles({ name: 'bill.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from('x') })
  await expect(app.locator('#set-import').getByRole('alert')).toContainText('另存为 CSV')
})
