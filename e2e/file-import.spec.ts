import { strToU8, zipSync } from 'fflate'
import { expect, go, test } from './app'
import type { Page } from '@playwright/test'

function buildWechatXlsx(rows: string[][]) {
  const xml = rows
    .map((row) => '<row>' + row.map((cell) => `<c t="inlineStr"><is><t>${cell}</t></is></c>`).join('') + '</row>')
    .join('')
  return Buffer.from(zipSync({ 'xl/worksheets/sheet1.xml': strToU8(`<worksheet>${xml}</worksheet>`) }))
}

function makePdf(text: string) {
  const content = `BT /F1 12 Tf 12 100 Td (${text}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [5 0 R] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 260 200] /Resources << /Font << /F1 3 0 R >> >> /Contents 4 0 R >>'
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = objects.map((object, index) => {
    const offset = pdf.length
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
    return String(offset).padStart(10, '0') + ' 00000 n \n'
  })
  const startXref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.join('')}`
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${startXref}\n%%EOF\n`
  return Buffer.from(pdf)
}

async function seedZhipu(page: Page) {
  await go(page, 'settings', 'read')
  const card = page.locator('#set-read')
  await card.getByLabel('智谱 Key').fill('test-zhipu-key')
  await card.getByRole('button', { name: '保存' }).click()
  await expect(card.getByRole('status')).toContainText('已保存。之后先问智谱')
  await go(page, 'today')
}

test('从记账栏导入微信 XLSX：零联网进多日审核台，批量改分类与账户、硬去重及整批撤销', async ({ emptyApp: app }) => {
  const aiCalls: string[] = []
  await app.route('**/api/ai/chat', (route) => {
    aiCalls.push(route.request().url())
    return route.abort()
  })

  const xlsx = buildWechatXlsx([
    ['微信支付账单明细'],
    ['交易时间', '交易类型', '交易对方', '商品', '收/支', '金额(元)', '当前状态', '交易单号'],
    ['2026-12-18 12:05:10', '商户消费', '食堂', '午饭套餐', '支出', '15.50', '支付成功', 'WX2026121801'],
    ['2026-12-19 18:10:22', '商户消费', '食堂', '晚饭面条', '支出', '18.00', '支付成功', 'WX2026121901']
  ])

  await app.locator('.composer').getByLabel('导入文件').click()
  const drawer = app.getByRole('dialog', { name: '导入文件' })
  await expect(drawer).toBeVisible()
  await drawer.locator('#import-file-input').setInputFiles({
    name: 'wechat-bill.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: xlsx
  })

  await expect(drawer.locator('.fimp-row')).toHaveCount(2)
  expect(aiCalls).toEqual([])

  await drawer.getByLabel('整批指定账户').selectOption({ label: '支付宝' })
  await drawer.locator('.fimp-row').first().getByLabel('分类').selectOption({ label: '学习成长' })
  await drawer.getByRole('button', { name: '同名的 1 笔一起改' }).click()
  await expect(drawer.locator('.fimp-row').nth(1).getByLabel('分类')).toHaveValue(
    await drawer.locator('.fimp-row').first().getByLabel('分类').inputValue()
  )

  await drawer.getByRole('button', { name: '确认入库 2 笔' }).click()
  await expect(app.locator('.toast')).toContainText('导入了 2 笔')

  // 再次导入同一文件应全部硬去重，不允许提交
  await app.locator('.composer').getByLabel('导入文件').click()
  const reopened = app.getByRole('dialog', { name: '导入文件' })
  await reopened.locator('#import-file-input').setInputFiles({
    name: 'wechat-bill.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: xlsx
  })
  await expect(reopened.locator('.fimp-pill', { hasText: '已存在 · 自动跳过' })).toHaveCount(2)
  await expect(reopened.getByRole('button', { name: '确认入库 0 笔' })).toBeDisabled()
  await reopened.getByRole('button', { name: '取消' }).click()

  // 设置页「写入记录」可一键撤销整批
  await go(app, 'settings', 'import')
  await app.locator('#set-import').getByRole('button', { name: '撤销这一批' }).click()
  await expect(app.locator('.toast')).toContainText('这一批已撤销')
})

test('非标表格外发前确认、自动脱敏敏感列，且支持软重复默认跳过与手动恢复', async ({ emptyApp: app }) => {
  await seedZhipu(app)
  const sentBodies: string[] = []
  await app.route('**/api/ai/chat', async (route) => {
    const body = route.request().postData() ?? ''
    sentBodies.push(body)
    const parsed = JSON.parse(body) as { messages: Array<{ content: string }> }
    const sample = JSON.parse(parsed.messages[1].content) as Array<Record<string, string>>
    expect(sample).toHaveLength(sentBodies.length === 1 ? 6 : 2)
    expect(parsed.messages[1].content).not.toMatch(/secret|cardno|13800138000|订单号|银行卡号|手机号/)
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ headerRow: 0, date: 0, amount: 1, type: 2, counterparty: 3, note: 4 }) } }]
      })
    })
  })

  const csv = [
    '日期,订单号,发生额,银行卡号,收支,商户,备注,手机号',
    '2026-12-20 09:00:00,secret1,25.00,cardno1,支出,瑞幸咖啡,拿铁,13800138000',
    '2026-12-20 12:30:00,secret2,30.00,cardno2,支出,沙县小吃,套餐,13800138001',
    '2026-12-20 15:00:00,secret3,12.00,cardno3,支出,罗森,饭团,13800138002',
    '2026-12-20 18:00:00,secret4,45.00,cardno4,支出,火锅店,聚餐,13800138003',
    '2026-12-20 20:00:00,secret5,8.00,cardno5,支出,地铁,通勤,13800138004'
  ].join('\n')

  await app.locator('.composer').getByLabel('导入文件').click()
  const drawer = app.getByRole('dialog', { name: '导入文件' })
  await drawer.locator('#import-file-input').setInputFiles({ name: 'bank.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await expect(drawer.getByText('已完成本地预检，等你确认')).toBeVisible()
  expect(sentBodies).toHaveLength(0)

  await drawer.getByRole('button', { name: '开始 AI 识别' }).click()
  await expect(drawer.locator('.fimp-row')).toHaveCount(5)
  expect(sentBodies).toHaveLength(1)
  await drawer.getByRole('button', { name: '确认入库 5 笔' }).click()
  await expect(app.locator('.toast')).toContainText('导入了 5 笔')

  // 无单号相似交易触发软重复：默认不勾选，手动恢复后可再次入库
  const similarCsv = [
    '日期,发生额,收支,商户,备注',
    '2026-12-20 09:05:00,25.00,支出,瑞幸咖啡,早间拿铁'
  ].join('\n')
  await app.locator('.composer').getByLabel('导入文件').click()
  const reopened = app.getByRole('dialog', { name: '导入文件' })
  await reopened.locator('#import-file-input').setInputFiles({ name: 'bank2.csv', mimeType: 'text/csv', buffer: Buffer.from(similarCsv) })
  await reopened.getByRole('button', { name: '开始 AI 识别' }).click()
  await expect(reopened.locator('.fimp-pill.warn')).toContainText('疑似重复 · 默认跳过')
  await expect(reopened.getByRole('button', { name: '确认入库 0 笔' })).toBeDisabled()
  await reopened.locator('.fimp-check input[type=checkbox]').check()
  await expect(reopened.locator('.fimp-pill.warn')).toContainText('疑似重复 · 已恢复')
  await reopened.getByRole('button', { name: '确认入库 1 笔' }).click()
  await expect(app.locator('.toast')).toContainText('导入了 1 笔')
})

test('PDF 按需加载抽取文本，红标待核对硬阻断入库，核对修正后放行', async ({ emptyApp: app }) => {
  await seedZhipu(app)
  const vendorHits: string[] = []
  app.on('request', (req) => {
    if (req.url().includes('/vendor/pdf-engine/')) vendorHits.push(req.url())
  })
  await app.route('**/api/ai/chat', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        choices: [{ message: { content: JSON.stringify({
          transactions: [{ date: '2026-12-20', time: '14:00', amount: null, type: 'expense', account: '微信', note: 'Invoice', counterparty: 'Shop', sourceSnippet: 'Receipt total pending.' }]
        }) } }]
      })
    })
  })

  await app.locator('.composer').getByLabel('导入文件').click()
  const drawer = app.getByRole('dialog', { name: '导入文件' })
  await drawer.locator('#import-file-input').setInputFiles({
    name: 'invoice.pdf',
    mimeType: 'application/pdf',
    buffer: makePdf('Receipt total pending. Thank you for buying at Shop.')
  })
  await expect(drawer.getByText('已完成本地预检，等你确认')).toBeVisible()
  expect(vendorHits.some((url) => url.includes('pdf-reader.mjs'))).toBe(true)

  await drawer.getByRole('button', { name: '开始 AI 识别' }).click()
  await expect(drawer.getByText('待核对 1')).toBeVisible()
  await expect(drawer.getByText('原文：Receipt total pending.')).toBeVisible()
  await expect(drawer.getByRole('button', { name: '还有 1 处待核对' })).toBeVisible()
  await expect(drawer.getByRole('button', { name: '核对无误' })).toBeDisabled()

  await drawer.getByLabel('金额（元）').fill('18.50')
  await drawer.getByRole('button', { name: '核对无误' }).click()
  await drawer.getByRole('button', { name: '确认入库 1 笔' }).click()
  await expect(app.locator('.toast')).toContainText('导入了 1 笔')
})

test('360 宽手机视口下多日审核台无横向溢出且支持 Escape 关闭', async ({ emptyApp: app }) => {
  await app.setViewportSize({ width: 360, height: 844 })
  const xlsx = buildWechatXlsx([
    ['微信支付账单明细'],
    ['交易时间', '交易类型', '交易对方', '商品', '收/支', '金额(元)', '当前状态', '交易单号'],
    ['2026-12-20 12:00:00', '商户消费', '一家名字很长很长很长的食堂窗口', '超级丰盛套餐加饮料', '支出', '28.50', '支付成功', 'WX36001']
  ])
  await app.locator('.composer').getByLabel('导入文件').click()
  const drawer = app.getByRole('dialog', { name: '导入文件' })
  await drawer.locator('#import-file-input').setInputFiles({
    name: 'mobile.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: xlsx
  })
  await expect(drawer.locator('.fimp-row')).toHaveCount(1)
  const overflow = await drawer.evaluate((el) => el.scrollWidth > el.clientWidth + 1)
  expect(overflow).toBe(false)
  await app.keyboard.press('Escape')
  await expect(drawer).toHaveCount(0)
})

test('Cashbook 非标 CSV：AI 映射、503 自动离线兜底、401 真实报错保留与一键离线解析', async ({ emptyApp: app }) => {
  await seedZhipu(app)

  const cashbookCsv = [
    '日期,类型,金额,分类,支付方式,名称,备注',
    '2026-12-25 12:10:00,支出,26.50,餐饮,银行卡,校内食堂,手机下单午餐',
    '2026-12-25 18:20:00,支出,12.00,交通,微信,地铁出行,普通订单通勤'
  ].join('\n')

  // 1) AI 正常返回列映射，且正文含「银行卡/手机/订单」不被误删列；下拉框不再重复显示「智谱 · 智谱」
  await app.route('**/api/ai/chat', async (route) => {
    const body = route.request().postData() ?? ''
    const parsed = JSON.parse(body) as { messages: Array<{ content: string }> }
    const sample = JSON.parse(parsed.messages[1].content) as Array<Record<string, string>>
    expect(sample[0]).toEqual({ '0': '日期', '1': '类型', '2': '金额', '3': '分类', '4': '支付方式', '5': '名称', '6': '备注' })
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ headerRow: 0, date: 0, type: 1, amount: 2, category: 3, account: 4, counterparty: 5, note: 6 }) } }]
      })
    })
  })

  await app.locator('.composer').getByLabel('导入文件').click()
  const drawer = app.getByRole('dialog', { name: '导入文件' })
  await expect(drawer.getByLabel('导入抽屉 API 配置').locator('option:checked')).toContainText('智谱 · glm-4.7-flash · 已填 Key')
  await expect(drawer.getByLabel('导入抽屉 API 配置').locator('option:checked')).not.toContainText('智谱 · 智谱')

  await drawer.locator('#import-file-input').setInputFiles({
    name: 'cashbook_record_20261225_160236.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(cashbookCsv)
  })
  await expect(drawer.getByText('仅发脱敏前 12 行做列映射')).toBeVisible()
  await drawer.getByRole('button', { name: '开始 AI 识别' }).click()
  await expect(drawer.locator('.fimp-row')).toHaveCount(2)
  await drawer.getByRole('button', { name: '确认入库 2 笔' }).click()
  await expect(app.locator('.toast')).toContainText('导入了 2 笔')

  // 2) AI 返回 503 时自动降级离线解析 Cashbook CSV，并展示真实 AI 失败提示
  await app.unroute('**/api/ai/chat')
  await app.route('**/api/ai/chat', async (route) => {
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ error: { message: '服务暂不可用' } })
    })
  })
  const fallbackCsv = [
    '日期,类型,金额,分类,支付方式,名称,备注',
    '2026-12-25 19:30:00,支出,35.00,餐饮,支付宝,面馆,晚餐'
  ].join('\n')
  await app.locator('.composer').getByLabel('导入文件').click()
  const drawerFallback = app.getByRole('dialog', { name: '导入文件' })
  await drawerFallback.locator('#import-file-input').setInputFiles({
    name: 'cashbook_fallback.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(fallbackCsv)
  })
  await drawerFallback.getByRole('button', { name: '开始 AI 识别' }).click()
  await expect(drawerFallback.locator('.fimp-row')).toHaveCount(1)
  await expect(drawerFallback.getByRole('status').first()).toContainText('503')
  await drawerFallback.getByRole('button', { name: '取消' }).click()

  // 3) AI 返回 401 且表格表头离线无法识别：必须保留真实 401 报错，不能被离线报错覆盖
  await app.unroute('**/api/ai/chat')
  await app.route('**/api/ai/chat', async (route) => {
    await route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({ error: { message: '身份验证失败' } })
    })
  })
  const unknownCsv = ['甲,乙,丙', '2026-12-25,午饭,15.00'].join('\n')
  await app.locator('.composer').getByLabel('导入文件').click()
  const drawer2 = app.getByRole('dialog', { name: '导入文件' })
  await drawer2.locator('#import-file-input').setInputFiles({
    name: 'weird.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(unknownCsv)
  })
  await drawer2.getByRole('button', { name: '开始 AI 识别' }).click()
  await expect(drawer2.getByRole('alert')).toContainText('401')
  await expect(drawer2.getByRole('alert')).toContainText('API Key')

  // 3) 一键「直接离线解析」零联网直接识别 Cashbook CSV
  let offlineHits = 0
  await app.unroute('**/api/ai/chat')
  await app.route('**/api/ai/chat', (route) => {
    offlineHits += 1
    return route.abort()
  })
  const cashbookCsv2 = [
    'date,flowType,money,category,payType,name,description',
    '2026-12-26 08:30:00,expense,9.50,餐饮,支付宝,豆浆油条,早餐'
  ].join('\n')
  await drawer2.getByRole('button', { name: '重新导入' }).click()
  await drawer2.locator('#import-file-input').setInputFiles({
    name: 'cashbook_record_20261226.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(cashbookCsv2)
  })
  await drawer2.getByRole('button', { name: '直接离线解析' }).click()
  await expect(drawer2.locator('.fimp-row')).toHaveCount(1)
  expect(offlineHits).toBe(0)
  await drawer2.getByRole('button', { name: '确认入库 1 笔' }).click()
  await expect(app.locator('.toast')).toContainText('导入了 1 笔')
})

test('今日页心情记录持久化与每日一句向上语录切换', async ({ emptyApp: app }) => {
  await app.setViewportSize({ width: 360, height: 844 })
  const moodBtn = app.locator('.moods button').nth(2)
  await moodBtn.click()
  await expect(moodBtn).toHaveAttribute('aria-pressed', 'true')

  const quoteCard = app.locator('.sidecol .quote')
  await expect(quoteCard).toBeVisible()
  const firstQuote = (await quoteCard.locator('.quote-text').textContent())?.trim() ?? ''
  expect(firstQuote.length).toBeGreaterThanOrEqual(10)

  await quoteCard.getByRole('button', { name: '换一句' }).click()
  const secondQuote = (await quoteCard.locator('.quote-text').textContent())?.trim() ?? ''
  expect(secondQuote).not.toBe(firstQuote)

  const overflow = await app.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)
  expect(overflow).toBe(false)

  await app.reload()
  await expect(app.locator('.moods button').nth(2)).toHaveAttribute('aria-pressed', 'true')
  await expect(app.locator('.sidecol .quote .quote-text')).toHaveText(firstQuote)
})

test('支付宝记账本明细（9 行前置说明 + 记录时间）：零联网直进审核台、银行卡不串微信且源分类正确映射', async ({ emptyApp: app }) => {
  const aiHits: string[] = []
  await app.route('**/api/ai/chat', (route) => {
    aiHits.push(route.request().url())
    return route.abort()
  })

  const alipayCashbookCsv = [
    '特别提示：',
    '1.本记账单内容可表明支付宝受理了相应记账明细申请。',
    '2.请勿将本记账单作为收款方发货的凭据使用。',
    '3.支付宝快捷支付等非余额支付方式可能同步产生银行交易。',
    '4.本记账单如经任何涂改即无效。',
    '5.部分记账如充值提现计为不计收支。',
    '6.禁止用于非法用途。',
    '7.本明细仅展示当前记账记录。',
    '8.本明细仅供个人记账使用。',
    '记录时间,分类,收支类型,金额,备注,账户,来源,标签,',
    '2026-12-25 12:15:00,餐饮,支出,22.50,校内午餐,余额宝,账单同步,,',
    '2026-12-25 14:30:00,学习,支出,48.00,专业教材,中国农业银行,账单同步,,',
    '2026-12-25 16:00:00,转账,不计收支,200.00,余额宝转入,余额|余额宝,账单同步,,',
    '2026-12-25 18:10:00,工资,收入,500.00,助教津贴,,账单同步,,'
  ].join('\n')

  await app.locator('.composer').getByLabel('导入文件').click()
  const drawer = app.getByRole('dialog', { name: '导入文件' })
  await drawer.locator('#import-file-input').setInputFiles({
    name: 'cashbook_record_20261225_sample.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(alipayCashbookCsv)
  })

  await expect(drawer.locator('.fimp-row')).toHaveCount(3)
  expect(aiHits).toEqual([])

  // 第 2 条「学习 / 中国农业银行」必须映射到「学习成长」和「银行卡」，不能错分到微信
  const secondRow = drawer.locator('.fimp-row').nth(1)
  await expect(secondRow.getByLabel('分类').locator('option:checked')).toHaveText('学习成长')
  await expect(secondRow.getByLabel('账户').locator('option:checked')).toHaveText('银行卡')

  // 第 3 条空账户收入默认归到「支付宝」
  const thirdRow = drawer.locator('.fimp-row').nth(2)
  await expect(thirdRow.getByLabel('账户').locator('option:checked')).toHaveText('支付宝')

  await drawer.getByRole('button', { name: '确认入库 3 笔' }).click()
  await expect(app.locator('.toast')).toContainText('导入了 3 笔')
})
