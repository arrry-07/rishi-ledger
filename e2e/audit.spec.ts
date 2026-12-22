import { expect, go, record, test } from './app'

for (const route of ['today', 'calendar', 'insights'] as const) test(route + ' 连点前进后退箭头位置不变', async ({ app }) => {
  await go(app, route)
  await app.evaluate(() => document.fonts.ready)
  const button = app.getByLabel(route === 'today' ? '前一天' : '前一月')
  await app.evaluate(() => Promise.all(document.getAnimations().map((item) => item.finished.catch(() => {}))))
  const before = (await button.boundingBox())!
  await app.mouse.click(before.x + before.width / 2, before.y + before.height / 2)
  const reset = app.getByRole('button', { name: route === 'today' ? '回到今天' : '本月' })
  await expect(reset).toBeVisible()
  const after = (await button.boundingBox())!
  expect(after.x).toBeCloseTo(before.x, 0)
  expect(after.y).toBeCloseTo(before.y, 0)
  await app.mouse.click(before.x + before.width / 2, before.y + before.height / 2)
  await expect(reset).toBeVisible()
  if (route === 'today') await expect(app.locator('h1')).toHaveAccessibleName(/12月18日/)
  else await expect(app.locator('.vh')).toContainText('10月')
})

for (const width of [390, 360]) test(width + ' 宽今日和月历四位数带小数金额不换行不挤压', async ({ app }) => {
  await app.setViewportSize({ width, height: 844 })
  await app.emulateMedia({ reducedMotion: 'reduce' })
  await app.click('.demo button')
  await expect(app.locator('.demo')).toHaveCount(0)
  await record(app, '工资收入 2345.67 元。午餐 6789.12 元')
  await expect(app.locator('.day .spent')).toHaveText('¥6,789.12')
  await expect(app.locator('.day .sum')).toContainText('+2,345.67')
  for (const selector of ['.day .spent, .day .sum b', '.board > div:nth-child(-n+3) b', '.trio b']) {
    if (selector.startsWith('.board')) await go(app, 'calendar')
    if (selector.startsWith('.trio')) await app.click('.cc.tdy')
    const values = app.locator(selector)
    await expect(values).toHaveCount(3)
    await app.evaluate(() => document.fonts.ready)
    const fits = await values.evaluateAll((nodes) => nodes.map((element) => {
      const range = document.createRange()
      range.selectNodeContents(element)
      const rect = range.getBoundingClientRect()
      const box = element.parentElement!.getBoundingClientRect()
      return rect.height < parseFloat(getComputedStyle(element).fontSize) * 1.6 && rect.right <= box.right + 1 && rect.left >= box.left - 1
    }))
    expect(fits).toEqual([true, true, true])
  }
})

test('月历收支分别定深浅，空日有浅底', async ({ app }) => {
  await app.click('.demo button')
  await expect(app.locator('.demo')).toHaveCount(0)
  await record(app, '工资收入 8000 元')
  await record(app, '昨天午餐 20 元')
  await go(app, 'calendar')
  const heat = (day: number) => app.locator('.cc:not(.off)').nth(day - 1).evaluate((cell) => Number(getComputedStyle(cell).getPropertyValue('--p')))
  expect(await heat(19)).toBe(await heat(20))
  expect(await heat(18)).toBeGreaterThan(0)
  expect(await heat(18)).toBeLessThan(await heat(19))
})

test('导入预览列明交易和分类，错文件说明原因并撤下确认', async ({ app }) => {
  await go(app, 'settings', 'import')
  const card = app.locator('#set-import')
  const choose = (body: string) => card.locator('input[type=file]').setInputFiles({ name: 'test.csv', mimeType: 'text/csv', buffer: Buffer.from(body) })
  await choose('交易时间,商品,收/支,金额(元)\n2026-12-18 11:00,午饭,支出,15.25\n2026-12-19 12:00,地铁,支出,2')
  await expect(card).toContainText('新增 2 笔')
  for (const part of ['午饭', '餐饮', '15.25', '地铁', '交通出行']) await expect(card).toContainText(part)
  await choose('名字,数量\n测试,20')
  await expect(card.getByRole('alert')).toContainText('表头')
  await expect(card.getByText('确认导入')).toHaveCount(0)
})

test('本月至今只比上月同期，大幅变化改报差额', async ({ app }) => {
  await app.click('.demo button')
  await expect(app.locator('.demo')).toHaveCount(0)
  for (const [date, amount] of [['2026-11-20', '10'], ['2026-11-21', '200'], ['2026-12-20', '40'], ['2026-12-21', '80']]) {
    await app.fill('#cin', '午饭 ' + amount + ' 元')
    await app.fill('.review input[type=date]', date)
    await app.click('.review .pri')
    await expect(app.locator('.review')).toHaveCount(0)
  }
  await go(app, 'insights')
  await expect(app.locator('.sfig .card').nth(1).locator('b')).toHaveText('¥120')
  await expect(app.locator('.sfig b').last()).toHaveText('¥2')
  await expect(app.locator('.vh h1')).toContainText('日均花了 ¥2，')
  const where = app.locator('section.card').filter({ hasText: '钱花在哪里' })
  await expect(where.locator('.hb .v').first()).toContainText('¥40')
  await expect(where.locator('.foot-note')).toContainText('¥80')
  const expense = app.locator('.sfig .delta').nth(1)
  await expect(expense).toContainText('上月同期 ¥10')
  await expect(expense).toContainText('多 ¥30')
  await expect(expense).not.toContainText('%')
  await expect(app.locator('.sfig .delta').last()).toContainText('多 ¥1.50')
})
