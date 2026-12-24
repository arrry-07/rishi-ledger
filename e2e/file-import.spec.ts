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
    const sample = JSON.parse(parsed.messages[1].content) as string[][]
    expect(sample).toHaveLength(sentBodies.length === 1 ? 5 : 2)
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
