import { confirm, expect, fakeModel, go, picture, record, test, undo } from './app'

test.describe('记账', () => {
  test('一段话拆成多笔，确认后入账，刷新还在', async ({ app }) => {
    await app.fill('#cin', '午餐 26.37 元，用支付宝付的。晚上和朋友吃砂锅 68.41 元，聊到很开心。下午收到助教工资 203.19 元')
    await expect(app.locator('.review .line').filter({ has: app.getByLabel('金额') })).toHaveCount(3)
    await confirm(app).click()
    const rows = app.locator('.day .tx')
    const all = [['午餐', '26.37'], ['砂锅', '68.41'], ['助教工资', '203.19']] as const
    for (const [note, amount] of all) await expect(rows.filter({ hasText: note }).filter({ hasText: amount })).toHaveCount(1)
    await app.reload()
    for (const [note, amount] of all) await expect(rows.filter({ hasText: note }).filter({ hasText: amount })).toHaveCount(1)
  })

  test('手动记一笔', async ({ app }) => {
    await app.getByRole('button', { name: '逐项填' }).click()
    await app.fill('.manual input.num', '18.8')
    await app.getByLabel('备注').fill('手动测试')
    await app.click('.bar .btn.pri')
    await expect(app.locator('.day .tx', { hasText: '手动测试' })).toContainText('18.8')
  })

  test('编辑和删除都能撤销，撤销删除不影响后来选的心情', async ({ app }) => {
    await record(app, '午餐 31 元，用现金付')
    const day = app.locator('.day')
    const rows = day.locator('.tx')
    await rows.filter({ hasText: '31' }).click()
    await app.fill('.drw input.num', '33.5')
    await app.click('.drw button[type=submit]')
    await expect(day).toContainText('33.5')
    await undo(app)
    await expect(day).not.toContainText('33.5')

    const before = await rows.count()
    await rows.filter({ hasText: '31' }).click()
    await app.locator('.drw').getByRole('button', { name: '删除' }).click()
    await expect(rows).toHaveCount(before - 1)
    const mood = app.locator('.moods button').nth(1)
    await mood.click()
    await expect(mood).toHaveAttribute('aria-pressed', 'true')
    await undo(app)
    await expect(rows).toHaveCount(before)
    await expect(mood).toHaveAttribute('aria-pressed', 'true')
  })

  test('账户间转账不算收支', async ({ app }) => {
    const balance = app.locator('.day .net')
    const spent = app.locator('.day .spent')
    // 有收入的日子才显示结余，先记一笔收入
    await record(app, '收到红包 100 元')
    await expect(balance).toHaveText('74.00')
    await record(app, '午餐 31 元')
    await app.clock.runFor(2000)
    // 确认卡会在刷新快照完成前消失，先确认午餐已计入，再取转账前的基准值。
    await expect(balance).toHaveText('43.00')
    await expect(spent).toHaveText('¥57.00')
    const before = await balance.innerText()
    await app.fill('#cin', '银行卡转到支付宝 300 元')
    await expect(app.locator('.review').getByLabel('转出账户')).toHaveValue('银行卡')
    await expect(app.locator('.review').getByLabel('转入账户')).toHaveValue('支付宝')
    await confirm(app).click()
    await expect(app.locator('.day')).toContainText('300')
    await app.clock.runFor(2000)
    await expect(balance).toHaveText(before)
    await expect(spent).toHaveText('¥57.00')
  })

  test('直接用话查账', async ({ app }) => {
    const ask = async () => {
      await app.fill('#cin', '今天餐饮花了多少')
      await expect(app.locator('.bar .btn.pri')).toHaveText('查账')
      await app.click('.bar .btn.pri')
      await expect(app.locator('.answer h2')).toContainText('餐饮')
      return Number((await app.locator('.answer .big').innerText()).replace(/[^\d.]/g, ''))
    }
    const before = await ask()
    await app.getByRole('button', { name: '关闭查账结果' }).click()
    await record(app, '午餐 26.5 元')
    expect(await ask() - before).toBeCloseTo(26.5)
  })

  test('固定收支到期提醒，点一下入账', async ({ app }) => {
    await go(app, 'settings', 'repeat')
    const form = app.locator('#set-repeat')
    await form.getByLabel('名称').fill('话费')
    await form.getByLabel('金额').fill('29')
    await form.getByLabel('周期').selectOption('daily')
    await form.getByRole('button', { name: '添加', exact: true }).click()
    await go(app, 'today')
    await app.locator('.notice', { hasText: '话费' }).getByRole('button', { name: '入账' }).click()
    await expect(app.locator('.day')).toContainText('话费')
  })
})

test.describe('大模型（模拟接口）', () => {
  const entry = JSON.stringify({ kind: 'entry', date: '2026-12-20', transactions: [{ type: 'expense', amount: 60, category: '餐饮', account: '微信', targetAccount: null, note: '火锅', worthy: false }], journals: [] })

  test('经本机转发拿到识别结果', async ({ app }) => {
    const model = await fakeModel(() => ({ content: entry }))
    try {
      await go(app, 'settings', 'read')
      const card = app.locator('#set-read')
      await card.getByRole('radio', { name: '本机接口' }).check()
      await card.getByRole('button', { name: '本地模型' }).click()
      await card.getByLabel('接口地址').fill(model.url)
      await card.getByLabel('模型名', { exact: true }).fill('fake-model')
      await card.getByRole('button', { name: '测试连接' }).click()
      await expect(card.getByRole('status')).toContainText('连接正常')
      await card.getByRole('button', { name: '保存' }).click()
      await expect(card.getByRole('status')).toContainText('已保存')

      await go(app, 'today')
      await app.fill('#cin', '和室友吃火锅 AA 了 120 我出一半')
      await app.click('.bar .btn.pri')
      await expect(app.locator('.review')).toContainText('这次用大模型识别')
      await expect(app.locator('.review').getByLabel('金额')).toHaveValue(/^60(\.00)?$/)
      expect(model.requests.map((item) => [item.path, item.body.model])).toEqual([['/v1/chat/completions', 'fake-model'], ['/v1/chat/completions', 'fake-model']])
    } finally { await model.close() }
  })

  test('接口报错时退回本地规则，照样能记', async ({ app }) => {
    const model = await fakeModel(() => ({ status: 500 }))
    try {
      await go(app, 'settings', 'read')
      const card = app.locator('#set-read')
      await card.getByRole('radio', { name: '本机接口' }).check()
      await card.getByRole('button', { name: '本地模型' }).click()
      await card.getByLabel('接口地址').fill(model.url)
      await card.getByLabel('模型名', { exact: true }).fill('fake-model')
      await card.getByRole('button', { name: '保存' }).click()
      await expect(card.getByRole('status')).toContainText('已保存')
      await go(app, 'today')
      await app.fill('#cin', '打车 22 元')
      await app.click('.bar .btn.pri')
      await expect(confirm(app)).toHaveText('记下这 1 条')
      await expect(app.locator('.review')).not.toContainText('这次用大模型识别')
      expect(model.requests).toHaveLength(1)
    } finally { await model.close() }
  })
})

test.describe('回看', () => {
  test('记事配图：加图、看大图、移除、撤销', async ({ app }) => {
    await app.locator('.composer input[type=file]').setInputFiles([await picture(app, 'teal'), await picture(app, 'orange')])
    await expect(app.locator('.composer .ph img')).toHaveCount(2)
    await record(app, '傍晚沿着江边走了很久，风很舒服')
    await go(app, 'review')
    const photos = app.locator('.tl .jr', { hasText: '江边' }).first().locator('.ph img')
    await expect(photos).toHaveCount(2)
    await photos.first().click()
    await expect(app.locator('.lb img')).toBeVisible()
    await app.getByRole('button', { name: '移除这张图片' }).click()
    await app.keyboard.press('Escape')
    await expect(photos).toHaveCount(1)
    await undo(app)
    await expect(photos).toHaveCount(2)
  })

  test('搜索只留下匹配的日子', async ({ app }) => {
    await record(app, '晚上看了流星雨，特别难忘')
    await go(app, 'review')
    await app.fill('.searchbox input', '流星雨')
    await expect(app.locator('.tday')).toHaveCount(1)
  })

  test('月历上补记过去的日子', async ({ app }) => {
    await go(app, 'calendar')
    await app.click('.vh .btn.pri')
    const drawer = app.locator('.drw')
    await app.fill('#compose-date', '2026-12-10')
    await app.fill('#cin-drawer', '和室友去山顶看日出，特别难忘')
    await confirm(app).click()
    await expect(app.locator('.toast')).toBeVisible()
    if (await drawer.count()) await app.keyboard.press('Escape')
    await app.click('.cc[aria-label^="12月10日"]')
    await expect(drawer).toContainText('日出')
  })

  test('洞察页导出报告图片', async ({ app }) => {
    await go(app, 'insights')
    const download = app.waitForEvent('download')
    await app.getByRole('button', { name: '导出图片' }).click()
    expect((await download).suggestedFilename()).toMatch(/\.png$/)
  })

  test('命令面板搜索跳转，T 回到今天', async ({ app }) => {
    await go(app, 'calendar')
    await app.click('.vh .btn.pri')
    await app.fill('#compose-date', '2026-12-10')
    await app.fill('#cin-drawer', '打车去天文馆 22 元')
    await confirm(app).click()
    await expect(app.locator('.toast')).toBeVisible()
    if (await app.locator('.drw').count()) await app.keyboard.press('Escape')
    await go(app, 'today')
    await app.keyboard.press('Control+k')
    await app.keyboard.type('天文馆')
    await expect(app.getByRole('dialog')).toContainText('天文馆')
    await app.keyboard.press('Enter')
    await expect(app.locator('h1')).toHaveAccessibleName(/^12月10日/)
    await expect(app.locator('.bigday')).toHaveText('10')
    await app.keyboard.press('t')
    await expect(app.locator('h1')).toHaveAccessibleName(/^12月20日/)
    await expect(app.locator('.bigday')).toHaveText('20')
  })
})

test.describe('攒钱', () => {
  test('定目标、今日页一键存、再取出', async ({ app }) => {
    await go(app, 'savings')
    await app.getByRole('button', { name: '新目标' }).click()
    await app.getByLabel('名称').fill('降噪耳机')
    await app.getByLabel('要多少钱（元）').fill('1000')
    await app.getByLabel('哪天前攒够').fill('2026-12-29')
    await expect(app.locator('.drw').getByRole('status')).toContainText('每天存 ¥100，一共 10 天')
    await app.getByRole('button', { name: '开始攒' }).click()
    const pot = app.getByRole('article', { name: '降噪耳机' })
    await expect(pot).toContainText('¥1,000')

    await go(app, 'today')
    const spent = await app.locator('.day .spent').innerText()
    const bills = await app.locator('.day .tx').count()
    const row = app.locator('#today-savings > div', { hasText: '降噪耳机' })
    await row.getByRole('button', { name: '存 ¥100' }).click()
    await expect(row).toContainText('今天已存够')
    await expect(app.locator('.day .spent')).toHaveText(spent)
    await expect(app.locator('.day .tx')).toHaveCount(bills)

    await go(app, 'savings')
    await expect(pot).toContainText('¥900')
    await expect(pot).toContainText('比计划晚')
    await pot.getByLabel('降噪耳机的金额').fill('200')
    await pot.getByRole('button', { name: '取出' }).click()
    await expect(app.locator('.toast')).toContainText('只有 ¥100')
    await pot.getByLabel('降噪耳机的金额').fill('40')
    await pot.getByRole('button', { name: '取出' }).click()
    await expect(pot).toContainText('¥940')
    await undo(app)
    await expect(pot).toContainText('¥900')
  })

  test('按每天存多少推算日期，买到后记一笔支出，可以撤销', async ({ app }) => {
    await go(app, 'savings')
    await app.getByRole('button', { name: '新目标' }).click()
    await app.getByLabel('名称').fill('键盘')
    await app.getByLabel('要多少钱（元）').fill('300')
    await app.getByRole('button', { name: '定好每天存多少' }).click()
    await app.getByLabel('每天存（元）').fill('50')
    await expect(app.locator('.drw').getByRole('status')).toContainText('12月25日前攒够')
    await app.getByRole('button', { name: '开始攒' }).click()
    const pot = app.getByRole('article', { name: '键盘' })
    await pot.getByLabel('键盘的金额').fill('300')
    await pot.getByRole('button', { name: '存入' }).click()
    await expect(pot).toContainText('已经攒够了')
    await pot.getByRole('button', { name: '买到了' }).click()
    await app.getByLabel('实际花了（元）').fill('279.5')
    await app.getByRole('button', { name: '记下来' }).click()
    await expect(pot).toHaveCount(0)
    await expect(app.getByText('已经买到', { exact: true })).toBeVisible()
    await undo(app)
    await expect(pot).toBeVisible()
    await go(app, 'today')
    await expect(app.locator('.day .tx', { hasText: '键盘' })).toHaveCount(0)
    await go(app, 'savings')
    await pot.getByRole('button', { name: '买到了' }).click()
    await app.getByRole('button', { name: '记下来' }).click()
    await go(app, 'today')
    await expect(app.locator('.day .tx', { hasText: '键盘' })).toContainText('300')
  })
})

test.describe('数据', () => {
  test('导出、清空、再恢复，账目、心情和图片都回来', async ({ app }, info) => {
    await app.locator('.composer input[type=file]').setInputFiles(await picture(app, 'teal'))
    await expect(app.locator('.composer .ph img')).toHaveCount(1)
    await record(app, '看了流星雨，门票 45 元')
    const mood = app.locator('.moods button').nth(1)
    await mood.click()
    await expect(mood).toHaveAttribute('aria-pressed', 'true')

    await go(app, 'settings', 'backup')
    const save = async (button: string, file: string) => {
      const download = app.waitForEvent('download')
      await app.getByRole('button', { name: button }).click()
      await (await download).saveAs(info.outputPath(file))
      return info.outputPath(file)
    }
    const zip = await save('下载 ZIP', 'backup.zip')
    const json = await save('下载 JSON', 'backup.json')
    await go(app, 'settings', 'reset')
    await app.getByRole('button', { name: '清空这台…' }).click()
    await expect(app.locator('#set-reset')).toContainText('有 0 笔账')

    await go(app, 'settings', 'backup')
    const restore = app.locator('#set-backup input[type=file]')
    await restore.setInputFiles(json)
    await expect(app.locator('#row-reset')).not.toContainText('重新开始0 笔账')
    await restore.setInputFiles(zip)
    await go(app, 'settings', 'reset')
    await expect(app.locator('#set-reset')).toContainText('1 张图片')
    await go(app, 'today')
    await expect(app.locator('.day')).toContainText('45')
    await expect(mood).toHaveAttribute('aria-pressed', 'true')
    await go(app, 'review')
    await expect(app.locator('.tl .ph img')).toHaveCount(1)
  })

  test('清空后还能正常记账归类', async ({ app }) => {
    await go(app, 'settings', 'reset')
    await app.getByRole('button', { name: '清空这台…' }).click()
    await expect(app.locator('#set-reset')).toContainText('有 0 笔账')
    await go(app, 'today')
    await record(app, '打车 22 元')
    await expect(app.locator('.day')).toContainText('交通出行')
  })

  test('微信账单导入，再导一次全部去重', async ({ app }) => {
    await go(app, 'settings', 'import')
    const card = app.locator('#set-import')
    const bill = { name: 'wx.csv', mimeType: 'text/csv', buffer: Buffer.from('\ufeff微信支付账单明细\n交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号,商户单号,备注\n2026-12-18 12:01:02,商户消费,食堂,午饭,支出,¥15.50,零钱,支付成功,1000001,2001,/\n2026-12-18 18:01:02,商户消费,食堂,晚饭,支出,¥17.00,零钱,支付成功,1000002,2002,/\n') }
    await card.locator('input[type=file]').setInputFiles(bill)
    await expect(card).toContainText('新增 2 笔')
    await card.getByRole('button', { name: '确认导入' }).click()
    await expect(app.locator('.toast')).toBeVisible()
    await card.locator('input[type=file]').setInputFiles(bill)
    await expect(card).toContainText('重复 2 笔')
  })

  test('生成同步二维码', async ({ app }) => {
    await go(app, 'settings', 'move')
    await app.fill('#qr-pass', 'abc')
    await app.getByRole('button', { name: '生成二维码' }).click()
    await expect(app.locator('.qr img')).toBeVisible()
    await expect(app.locator('#set-move')).toContainText('已加密')
  })

  test('PIN 锁：刷新后要解锁，输错进不去', async ({ app }) => {
    await go(app, 'settings', 'lock')
    await app.fill('#pin', '2468')
    await app.getByLabel('再输一次 PIN').fill('2468')
    await app.getByRole('button', { name: '保存 PIN' }).click()
    await expect(app.locator('.toast')).toContainText('隐私锁已设好')
    await app.reload()
    const lock = app.locator('.lock')
    await lock.locator('input').fill('1111')
    await app.keyboard.press('Enter')
    await expect(lock).toContainText('不对')
    await lock.locator('input').fill('2468')
    await app.keyboard.press('Enter')
    await expect(lock).toHaveCount(0)
  })
})

test.describe('云同步界面', () => {
  async function mockCloudLedger(page: import('@playwright/test').Page, setupCode = 'demo-setup') {
    const store = new Map<string, { revision: number; body: Buffer }>()
    const state = { offline: false, skewMs: 0, revisions: [] as number[], reads: 0, hold: null as Promise<void> | null }
    await page.route('**/api/ledger', async (route) => {
      if (state.offline) return route.abort('failed')
      const req = route.request()
      const auth = req.headers()['authorization'] ?? ''
      const headers = { 'Cache-Control': 'no-store', 'X-Server-Time': String(Date.now() + state.skewMs) }
      if (!auth.startsWith('Bearer ')) return route.fulfill({ status: 401, headers, contentType: 'application/json', body: JSON.stringify({ error: 'unauthorized' }) })
      if (req.method() === 'GET') {
        state.reads += 1
        await state.hold
        const entry = store.get(auth)
        if (!entry) return route.fulfill({ status: 404, headers, contentType: 'application/json', body: JSON.stringify({ error: 'not_found' }) })
        return route.fulfill({ status: 200, headers: { ...headers, ETag: `"${entry.revision}"` }, contentType: 'application/octet-stream', body: entry.body })
      }
      if (req.method() === 'PUT') {
        const body = req.postDataBuffer() ?? Buffer.alloc(0)
        const ifNoneMatch = req.headers()['if-none-match']
        const ifMatch = req.headers()['if-match']
        if (ifNoneMatch === '*') {
          if (req.headers()['x-setup-code'] !== setupCode) return route.fulfill({ status: 403, headers, contentType: 'application/json', body: JSON.stringify({ error: 'forbidden' }) })
          if (store.has(auth)) return route.fulfill({ status: 412, headers, contentType: 'application/json', body: JSON.stringify({ error: 'precondition_failed' }) })
          store.set(auth, { revision: 1, body })
          state.revisions.push(1)
          return route.fulfill({ status: 201, headers: { ...headers, ETag: '"1"' }, contentType: 'application/json', body: JSON.stringify({ revision: 1, updatedAt: Date.now() }) })
        }
        const entry = store.get(auth)
        if (!entry || ifMatch !== `"${entry.revision}"`) return route.fulfill({ status: 412, headers, contentType: 'application/json', body: JSON.stringify({ error: 'precondition_failed' }) })
        const next = entry.revision + 1
        store.set(auth, { revision: next, body })
        state.revisions.push(next)
        return route.fulfill({ status: 200, headers: { ...headers, ETag: `"${next}"` }, contentType: 'application/json', body: JSON.stringify({ revision: next, updatedAt: Date.now() }) })
      }
      if (req.method() === 'DELETE') {
        store.delete(auth)
        return route.fulfill({ status: 204, headers })
      }
      return route.fulfill({ status: 405, headers })
    })
    return { store, state }
  }

  test('首次开启云同步、展示同步码与二维码、时钟偏差提醒与断开同步', async ({ app }) => {
    const cloud = await mockCloudLedger(app)
    await go(app, 'settings', 'sync')
    const card = app.locator('#set-sync')
    await expect(card).toBeVisible()
    await card.getByLabel('开启口令').fill('demo-setup')
    await card.getByRole('button', { name: '生成同步码并开启' }).click()
    await expect(card).toContainText(/已开启云同步|已同步/)
    await expect(app.locator('#row-reset')).toContainText('重新开始0 笔账')

    await card.getByRole('button', { name: '显示' }).click()
    await expect(card).toContainText(/[A-Za-z0-9_-]{43}/)
    await card.getByRole('button', { name: '二维码' }).click()
    await expect(card.locator('.qr img')).toBeVisible()

    cloud.state.skewMs = -10 * 60_000
    await card.getByRole('button', { name: '立即同步' }).click()
    await expect(card.getByRole('alert')).toContainText('5 分钟')

    await card.getByRole('button', { name: '断开', exact: true }).click()
    await expect(card.getByRole('radio', { name: '这是第一台设备' })).toBeVisible()
  })

  test('开启云同步后，清空可以选「只清这台」或「云端也一起清」，都再问一次', async ({ app }) => {
    const cloud = await mockCloudLedger(app)
    await go(app, 'settings', 'sync')
    const card = app.locator('#set-sync')
    await card.getByLabel('开启口令').fill('demo-setup')
    await card.getByRole('button', { name: '生成同步码并开启' }).click()
    await expect(card).toContainText(/已开启云同步|已同步/)
    await card.getByRole('button', { name: '显示' }).click()
    const syncCode = (await card.locator('.code').innerText()).trim()

    await go(app, 'today')
    await record(app, '午餐 25 元')
    await go(app, 'settings', 'sync')
    await card.getByRole('button', { name: '立即同步' }).click()
    await expect(card).toContainText('版本 #2')

    const asked: string[] = []
    app.on('dialog', (dialog) => asked.push(dialog.message()))
    await go(app, 'settings', 'reset')
    const reset = app.locator('#set-reset')
    await expect(reset.getByRole('button', { name: '清空这台…' })).toBeEnabled()
    await expect(reset.getByRole('button', { name: '全部清空…' })).toBeEnabled()
    await reset.getByRole('button', { name: '清空这台…' }).click()
    await expect(reset).toContainText('有 0 笔账')
    expect(asked.at(-1)).toContain('云端和其他设备不受影响')
    await expect(reset.getByRole('button', { name: '全部清空…' })).toBeDisabled()
    await go(app, 'settings', 'sync')
    await expect(card.getByRole('radio', { name: '这是第一台设备' })).toBeVisible()
    expect(cloud.state.revisions.at(-1)).toBe(2)

    await card.getByRole('radio', { name: '另一台已经开了' }).check()
    await card.getByLabel('同步码', { exact: true }).fill(syncCode)
    await card.getByRole('button', { name: '连接并同步' }).click()
    await expect(app.locator('#row-reset')).toContainText('重新开始1 笔账')

    await go(app, 'settings', 'reset')
    await reset.getByRole('button', { name: '全部清空…' }).click()
    await expect(reset).toContainText('有 0 笔账')
    expect(asked.at(-1)).toContain('其他设备同步后也会一起清空')
    await go(app, 'settings', 'sync')
    await expect(card).toContainText('版本 #3')
  })

  test('断网时照常记账并显示「还没同步」，恢复联网后同步成功', async ({ app }) => {
    const cloud = await mockCloudLedger(app)
    await go(app, 'settings', 'sync')
    const card = app.locator('#set-sync')
    await card.getByLabel('开启口令').fill('demo-setup')
    await card.getByRole('button', { name: '生成同步码并开启' }).click()
    await expect(card).toContainText(/已开启云同步|已同步/)

    cloud.state.offline = true
    await card.getByRole('button', { name: '立即同步' }).click()
    await expect(card).toContainText('还没同步')
    await go(app, 'today')
    await record(app, '咖啡 18 元')
    await expect(app.locator('.day')).toContainText('18')
    await expect(app.locator('.notices')).toContainText('还没同步')

    cloud.state.offline = false
    await go(app, 'settings', 'sync')
    await card.getByRole('button', { name: '立即同步' }).click()
    await expect(card).toContainText('已同步')
    expect(cloud.state.revisions.at(-1)).toBe(2)
  })

  async function enableSync(page: import('@playwright/test').Page) {
    await go(page, 'settings', 'sync')
    const card = page.locator('#set-sync')
    await card.getByLabel('开启口令').fill('demo-setup')
    await card.getByRole('button', { name: '生成同步码并开启' }).click()
    await expect(card).toContainText(/已开启云同步|已同步/)
    return card
  }

  test('立即同步：进行中按钮禁用，完成后提示「已同步」并显示到秒', async ({ app }) => {
    const cloud = await mockCloudLedger(app)
    const card = await enableSync(app)
    const button = card.getByRole('button', { name: /立即同步|同步中/ })

    let release = () => {}
    cloud.state.hold = new Promise<void>((resolve) => { release = resolve })
    const reads = cloud.state.reads
    await button.click()
    await expect(button).toHaveText('同步中…')
    await expect(button).toBeDisabled()
    await expect(button).toHaveAttribute('aria-busy', 'true')
    await button.click({ force: true })
    release()

    await expect(button).toHaveText('立即同步')
    await expect(button).toBeEnabled()
    await expect(button).toHaveAttribute('aria-busy', 'false')
    await expect(app.locator('.toast')).toContainText('已同步')
    await expect(card).toContainText(/上次同步 .*\d{2}:\d{2}:\d{2}/)
    expect(cloud.state.reads).toBe(reads + 1)
  })

  test('自动同步进行中时，按钮同样显示「同步中」', async ({ app }) => {
    const cloud = await mockCloudLedger(app)
    const card = await enableSync(app)
    let release = () => {}
    cloud.state.hold = new Promise<void>((resolve) => { release = resolve })
    await app.evaluate(() => window.dispatchEvent(new Event('online')))
    await expect(card.getByRole('button', { name: '同步中…' })).toBeDisabled()
    release()
    await expect(card.getByRole('button', { name: '立即同步' })).toBeEnabled()
  })

  test('离线或连不上时手动同步，说明原因；恢复后提示收起', async ({ app }) => {
    const cloud = await mockCloudLedger(app)
    const card = await enableSync(app)
    const button = card.getByRole('button', { name: '立即同步' })

    await app.context().setOffline(true)
    await button.click()
    await expect(card.getByRole('status')).toHaveText('当前离线，账已记在本机，联网后会自动同步。')
    await app.context().setOffline(false)
    await expect(card).toContainText('已同步')
    await expect(card.getByRole('status')).toHaveCount(0)

    cloud.state.offline = true
    await button.click()
    await expect(card.getByRole('status')).toHaveText('连不上服务器，账已记在本机，请稍后再试。')
    cloud.state.offline = false
    await button.click()
    await expect(card).toContainText('已同步')
    await expect(card.getByRole('status')).toHaveCount(0)
  })

  test('没有原生识别时，两处扫码都能读出应用自己生成的二维码', async ({ app, browserName }) => {
    test.skip(browserName === 'webkit', 'Playwright 的 WebKit 没有 captureStream，没法用画布假装相机；扫码逻辑见 tests/qrCamera.test.ts')
    await mockCloudLedger(app)
    const card = await enableSync(app)
    await card.getByRole('button', { name: '显示' }).click()
    const syncCode = (await card.locator('.code').innerText()).trim()
    await card.getByRole('button', { name: '二维码' }).click()
    const codeImage = (await card.locator('.qr img').getAttribute('src'))!
    await card.getByRole('button', { name: '断开', exact: true }).click()

    // 用画布当相机：画面里是上面那张二维码；同时去掉原生识别，走解码库
    const fakeCamera = (source: string) => app.evaluate(async (url) => {
      Reflect.deleteProperty(window, 'BarcodeDetector')
      const image = new Image()
      image.src = url
      await image.decode()
      const canvas = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 })
      const pen = canvas.getContext('2d')!
      const paint = () => {
        pen.fillStyle = '#555'
        pen.fillRect(0, 0, 1280, 720)
        pen.imageSmoothingEnabled = false
        pen.drawImage(image, 340, 60, 600, 600)
      }
      const tracks: MediaStreamTrack[] = []
      Object.assign(window, { fakeCameraTracks: tracks })
      navigator.mediaDevices.getUserMedia = async () => {
        paint()
        window.setInterval(paint, 100)
        const stream = canvas.captureStream(10)
        tracks.push(...stream.getTracks())
        return stream
      }
    }, source)
    const released = () => app.evaluate(() => (window as unknown as { fakeCameraTracks: MediaStreamTrack[] }).fakeCameraTracks.map((track) => track.readyState))

    await fakeCamera(codeImage)
    await card.getByRole('radio', { name: '另一台已经开了' }).check()
    await card.getByRole('button', { name: '相机扫码' }).click()
    await expect(card.getByLabel('同步码', { exact: true })).toHaveValue(syncCode)
    await expect(app.locator('.cam')).toHaveCount(0)
    expect(await released()).toEqual(['ended'])

    await go(app, 'settings', 'move')
    const backup = app.locator('#set-move')
    await backup.getByRole('button', { name: '生成二维码' }).click()
    const chunkImage = (await backup.locator('.qr img').getAttribute('src'))!
    await fakeCamera(chunkImage)
    await backup.getByRole('button', { name: '相机扫码' }).click()
    await expect(backup.locator('#qr-paste')).toHaveValue(/^FOLIO2\.1\./)
    expect(await released()).toEqual(['ended'])
  })
})

// body 用了 overflow-x: clip，页面滚动宽度看不出溢出，只能逐个元素量
function overflowing() {
  const width = document.documentElement.clientWidth
  return [...document.querySelectorAll('main *, .top *, .tab *')].flatMap((element) => {
    const box = element.getBoundingClientRect()
    return box.width && (box.right > width + 1 || box.left < -1) ? [`${element.tagName}.${element.getAttribute('class')} ${Math.round(box.left)}~${Math.round(box.right)}`] : []
  })
}

test.describe('布局', () => {
  for (const skin of ['paper', 'swiss', 'night']) for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    test(`${skin} ${width} 宽，每个页面都不横向溢出`, async ({ app }) => {
      await app.setViewportSize({ width, height })
      await app.evaluate((value) => localStorage.setItem('rishi-look', JSON.stringify({ ...JSON.parse(localStorage.getItem('rishi-look') ?? '{}'), skin: value })), skin)
      await app.reload()
      await expect(app.locator('html')).toHaveAttribute('data-look', skin)
      for (const route of ['today', 'calendar', 'insights', 'review', 'savings', 'settings'] as const) {
        await go(app, route)
        await expect.poll(() => app.evaluate(overflowing), { message: `${route} 页横向溢出` }).toEqual([])
      }
    })
  }
})
