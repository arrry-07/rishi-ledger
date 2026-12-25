import { strToU8, zipSync } from 'fflate'
import { expect, go, test } from './app'
import type { Page } from '@playwright/test'

function buildWechatXlsx(rows: string[][]) {
  const xml = rows
    .map((row) => '<row>' + row.map((cell) => `<c t="inlineStr"><is><t>${cell}</t></is></c>`).join('') + '</row>')
    .join('')
  return Buffer.from(zipSync({ 'xl/worksheets/sheet1.xml': strToU8(`<worksheet>${xml}</worksheet>`) }))
}

async function seedZhipu(page: Page) {
  await go(page, 'settings', 'read')
  const card = page.locator('#set-read')
  await card.getByLabel('智谱 Key').fill('test-zhipu-key')
  await card.getByRole('button', { name: '保存' }).click()
  await expect(card.getByRole('status')).toContainText('已保存')
  await go(page, 'today')
}

const ALIPAY_CASHBOOK = [
  '特别提示：',
  '1.本记账单内容可表明支付宝受理了相应记账明细申请。',
  '2.请勿作为发货凭据。',
  '3.注意避免重复记账。',
  '4.涂改无效。',
  '5.部分计为不计收支。',
  '6.禁止非法用途。',
  '7.仅展示当前记录。',
  '8.仅供个人记账。',
  '记录时间,分类,收支类型,金额,备注,账户,来源,标签,',
  '2026-12-20 12:05:00,餐饮,支出,26.50,美团外卖午餐,余额宝,账单同步,,',
  '2026-12-19 18:10:00,生活日用,支出,40.00,校园超市日用品,中国农业银行,账单同步,,',
  '2026-12-19 09:00:00,工资,收入,500.00,实验助教补贴,余额,账单同步,,',
  '2026-12-20 13:00:00,转账,支出,10.00,支付宝小荷包-自动攒,余额宝,账单同步,,',
  '2026-12-20 14:00:00,转账,支出,100.00,支付宝小荷包转入,余额宝,账单同步,,',
  '2026-12-20 14:30:00,转账,支出,100.00,支付宝小荷包转入,余额宝,账单同步,,',
  '2026-12-20 15:00:00,转账,支出,60.00,情侣共同支付宝小荷包转入,余额宝,账单同步,,'
].join('\n')

const WECHAT_ROWS = [
  ['微信支付账单明细'],
  ['交易时间', '交易类型', '交易对方', '商品', '收/支', '金额(元)', '当前状态', '交易单号'],
  ['2026-12-20 08:15:00', '商户消费', '早餐铺', '豆浆油条', '支出', '8.50', '支付成功', 'WX2026122001'],
  ['2026-12-19 20:00:00', '商户消费', '地铁出行', '晚间通勤', '支出', '5.00', '支付成功', 'WX2026121901']
]

test.describe('核心数据正确性、多来源共存、AI 去重与首页排版', () => {
  test('小荷包内部划转默认不计收支、不确定项交用户批量确认，首页按日期清晰分组且支出收入同显', async ({ emptyApp: app }) => {
    await app.locator('.composer').getByLabel('导入文件').click()
    const drawer = app.getByRole('dialog', { name: '导入文件' })
    await drawer.locator('#import-file-input').setInputFiles({
      name: 'cashbook_record_test.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(ALIPAY_CASHBOOK)
    })

    // 自动攒进入已忽略（内部划转不计收支），2 笔普通小荷包转入 + 1 笔共同小荷包进入待核对
    await expect(drawer.getByText('待核对 3')).toBeVisible()
    await expect(drawer.getByText('已忽略 1')).toBeVisible()

    // 一键将同名 2 笔「支付宝小荷包转入」全部按内部划转不计收支处理
    const uncertainRow = drawer.locator('.fimp-row', { hasText: '小荷包归属 · 待确认' }).first()
    await uncertainRow.getByRole('button', { name: /同名 2\s*笔全按内部划转/ }).click()

    // 共同小荷包确认按真实支出入账
    const sharedRow = drawer.locator('.fimp-row', { hasText: '共同小荷包 · 待确认' })
    await sharedRow.getByRole('button', { name: '按真实支出', exact: true }).click()

    // 最终真实入库：12-25 午饭 26.5 + 共同小荷包 60 + 12-24 超市 40 + 12-24 工资 500 = 4 笔（3 笔内部划转不计收支）
    await drawer.getByRole('button', { name: /确认入库 4\s*笔/ }).click()
    await expect(app.locator('.toast')).toContainText('导入了 4')

    // 核对首页：具体日期标题 + 笔数 + 清晰排版（不含重复 #账单导入 噪音）+ 12/19 同时显示支出 40 和收入 +500
    await expect(app.locator('.day .list > h2')).toContainText('12月20日')
    await expect(app.locator('.day .tx').first().locator('.tx-meta')).not.toContainText('#账单导入')
    await expect(app.locator('.past')).toContainText('近期每日明细')
    await expect(app.locator('.past .past-month-head')).toContainText('2026年12月')
    const day19 = app.locator('.past .past-day', { hasText: '12/19' })
    await expect(day19).toContainText('2 笔')
    await expect(day19).toContainText('40.00')
    await expect(day19).toContainText('+500.00')
  })

  test('多来源双向导入（先支付宝再微信 & 先微信再支付宝）完整共存，跨来源备注不一致触发疑似重复并支持 AI 筛查不误删不确定项', async ({ emptyApp: app }) => {
    await seedZhipu(app)

    // 先导入支付宝（2 笔：12-20 午饭 26.50、12-19 超市 40.00）
    const alipaySimple = [
      '特别提示：',
      '1.支付宝记账单明细。',
      '记录时间,分类,收支类型,金额,备注,账户,来源,标签,',
      '2026-12-20 12:05:00,餐饮,支出,26.50,上海拉扎斯外卖,余额宝,账单同步,,',
      '2026-12-19 18:10:00,生活日用,支出,40.00,超市购物,中国农业银行,账单同步,,'
    ].join('\n')
    await app.locator('.composer').getByLabel('导入文件').click()
    const d1 = app.getByRole('dialog', { name: '导入文件' })
    await d1.locator('#import-file-input').setInputFiles({ name: 'alipay.csv', mimeType: 'text/csv', buffer: Buffer.from(alipaySimple) })
    await d1.getByRole('button', { name: /确认入库 2\s*笔/ }).click()
    await expect(app.locator('.toast')).toContainText('导入了 2')

    // 再导入微信（含 1 笔与支付宝 12:05 同金额但备注完全不同的 12:08「午饭外卖」，以及 2 笔独立新账目）
    const wechatWithCrossDup = buildWechatXlsx([
      ...WECHAT_ROWS,
      ['2026-12-20 12:08:00', '商户消费', '外卖平台', '午饭外卖', '支出', '26.50', '支付成功', 'WX2026122099']
    ])

    await app.route('**/api/ai/chat', async (route) => {
      const reqBody = JSON.parse(route.request().postData() ?? '{}') as { messages?: Array<{ content?: string }> }
      const rawPairs = reqBody.messages?.[1]?.content ?? '[]'
      expect(rawPairs).toContain('上海拉扎斯外卖')
      expect(rawPairs).toContain('午饭外卖')
      const pairs = JSON.parse(rawPairs) as Array<{ id: string }>
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          choices: [{
            message: {
              content: JSON.stringify({
                results: pairs.map((p) => ({
                  id: p.id,
                  verdict: 'uncertain',
                  reason: '金额同为26.50元且时间仅差3分钟，商户与备注写法不同，请人工确认是否同一笔外卖'
                }))
              })
            }
          }]
        })
      })
    })

    await app.locator('.composer').getByLabel('导入文件').click()
    const d2 = app.getByRole('dialog', { name: '导入文件' })
    await d2.locator('#import-file-input').setInputFiles({
      name: 'wechat.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: wechatWithCrossDup
    })

    // 跨来源备注不一致的 26.50 命中疑似重复，且展示对应已有账目与多维判断依据
    await expect(d2.getByText('疑似重复 1')).toBeVisible()
    await d2.getByRole('button', { name: /AI 筛查重复/ }).click()
    await expect(app.locator('.toast')).toContainText('1 笔待你确认')

    // AI 判为 uncertain 后自动升级到「待核对」，绝不擅自删除或默默跳过，展示跨来源依据供用户拍板
    await expect(d2.getByText('待核对 1')).toBeVisible()
    await expect(d2.locator('.fimp-evidence')).toContainText('上海拉扎斯外卖')
    await expect(d2.locator('.fimp-evidence')).toContainText('AI 复核')
    await expect(d2.locator('.fimp-pill.bad', { hasText: 'AI 不确定' })).toBeVisible()

    // 用户确认该笔确实重复后点击「跳过（确认重复）」，再入库 2 笔非重复微信账目
    await d2.locator('.fimp-evidence').getByRole('button', { name: '跳过（确认重复）' }).click()
    await d2.getByRole('button', { name: /确认入库 2\s*笔/ }).click()
    await expect(app.locator('.toast')).toContainText('导入了 2')

    // 核对共存与汇总金额：12-20 应同时有支付宝 26.50 + 微信 8.50 = 35.00；12-19 应同时有支付宝 40.00 + 微信 5.00 = 45.00
    await expect(app.locator('.day .tx')).toHaveCount(2)
    await expect(app.locator('.day .list > h2')).toContainText('35.00')
    const day19 = app.locator('.past .past-day', { hasText: '12/19' })
    await expect(day19).toContainText('2 笔')
    await expect(day19).toContainText('45.00')
  })

  test('反向顺序（先微信再支付宝）同样完整共存且金额汇总准确', async ({ emptyApp: app }) => {
    await app.locator('.composer').getByLabel('导入文件').click()
    const d1 = app.getByRole('dialog', { name: '导入文件' })
    await d1.locator('#import-file-input').setInputFiles({
      name: 'wechat-first.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: buildWechatXlsx(WECHAT_ROWS)
    })
    await d1.getByRole('button', { name: /确认入库 2\s*笔/ }).click()
    await expect(app.locator('.toast')).toContainText('导入了 2')

    const alipaySecond = [
      '特别提示：',
      '1.支付宝记账单明细。',
      '记录时间,分类,收支类型,金额,备注,账户,来源,标签,',
      '2026-12-20 12:30:00,餐饮,支出,20.00,校内午饭,余额宝,账单同步,,',
      '2026-12-19 18:10:00,学习,支出,30.00,专业书籍,中国农业银行,账单同步,,'
    ].join('\n')
    await app.locator('.composer').getByLabel('导入文件').click()
    const d2 = app.getByRole('dialog', { name: '导入文件' })
    await d2.locator('#import-file-input').setInputFiles({ name: 'alipay-second.csv', mimeType: 'text/csv', buffer: Buffer.from(alipaySecond) })
    await d2.getByRole('button', { name: /确认入库 2\s*笔/ }).click()
    await expect(app.locator('.toast')).toContainText('导入了 2')

    await expect(app.locator('.day .tx')).toHaveCount(2)
    await expect(app.locator('.day .list > h2')).toContainText('28.50')
    const day19 = app.locator('.past .past-day', { hasText: '12/19' })
    await expect(day19).toContainText('2 笔')
    await expect(day19).toContainText('35.00')
  })

  test('选中文字时不触发左右滑动切日，清除选区后正常滑动仍可切换上一天与下一天', async ({ emptyApp: app }) => {
    await app.setViewportSize({ width: 1280, height: 860 })
    const quoteText = app.locator('.quote .quote-text')
    await expect(quoteText).toBeVisible()
    await expect(app.locator('.bigday')).toHaveText('20')

    // 1. 从左到右拖选文字（dx > 0，原本会误触发切到上一天 19 号）
    const qBox = (await quoteText.boundingBox())!
    await app.mouse.move(qBox.x + 8, qBox.y + 12)
    await app.mouse.down()
    await app.mouse.move(qBox.x + Math.min(qBox.width - 8, 190), qBox.y + 12, { steps: 10 })
    await app.mouse.up()

    const selectedLtr = await app.evaluate(() => window.getSelection()?.toString() ?? '')
    expect(selectedLtr.length).toBeGreaterThan(0)
    await expect(app.locator('.bigday')).toHaveText('20')

    // 2. 清空选区后从右到左拖选空状态文案（dx < 0，原本会误触发切到下一天 21 号）
    await app.evaluate(() => window.getSelection()?.removeAllRanges())
    const noneText = app.locator('.day .none').first()
    await expect(noneText).toBeVisible()
    const nBox = (await noneText.boundingBox())!
    await app.mouse.move(nBox.x + Math.min(nBox.width - 8, 180), nBox.y + nBox.height / 2)
    await app.mouse.down()
    await app.mouse.move(nBox.x + 8, nBox.y + nBox.height / 2, { steps: 10 })
    await app.mouse.up()
    const selectedRtl = await app.evaluate(() => window.getSelection()?.toString() ?? '')
    expect(selectedRtl.length).toBeGreaterThan(0)
    await expect(app.locator('.bigday')).toHaveText('20')

    // 3. 保持文本选区存在时，即使触发横向触控滑动也绝不切日（防手机端长按选字时误切）
    await app.locator('.today').evaluate((el) => {
      const fire = (type: string, x: number, y: number) =>
        el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, isPrimary: true, pointerId: 11, pointerType: 'touch', clientX: x, clientY: y }))
      fire('pointerdown', 120, 260)
      fire('pointermove', 200, 262)
      fire('pointermove', 280, 264)
      fire('pointerup', 280, 264)
    })
    await expect(app.locator('.bigday')).toHaveText('20')

    // 4. 清空选区后，正常触控横向滑动仍可准确切换上一天（19）与下一天（20）
    await app.evaluate(() => window.getSelection()?.removeAllRanges())
    await app.setViewportSize({ width: 390, height: 844 })
    await app.evaluate(() => window.scrollTo(0, 0))
    const swipeTouch = async (fromX: number, toX: number) => {
      await app.locator('.today').evaluate((el, [sx, ex]) => {
        const fire = (type: string, x: number, y: number) =>
          el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, isPrimary: true, pointerId: 12, pointerType: 'touch', clientX: x, clientY: y }))
        fire('pointerdown', sx, 220)
        fire('pointermove', (sx + ex) / 2, 221)
        fire('pointermove', ex, 222)
        fire('pointerup', ex, 222)
      }, [fromX, toX] as const)
    }
    // 正常向右滑切换上一天（19）
    await swipeTouch(120, 280)
    await expect(app.locator('.bigday')).toHaveText('19')
    // 正常向左滑切回今天（20）
    await swipeTouch(280, 120)
    await expect(app.locator('.bigday')).toHaveText('20')
  })

  test('首页账单来源标识正确区分支付宝与微信，不全部误显为微信（全格式导入 + 快速 CSV 导入）', async ({ emptyApp: app }) => {
    // 1. 全格式导入：同时选入经典支付宝 CSV 与微信 XLSX，验证审核台不强行标为微信，且首页混显准确
    const classicAlipay = [
      '支付宝支付科技有限公司 电子客户回单',
      '交易号,商家订单号,交易创建时间,付款时间,交易对方,商品名称,金额（元）,收/支,交易状态',
      'ALI20261220A,M1,2026-12-20 11:20:00,2026-12-20 11:20:05,校园书店,算法导论笔记,48.00,支出,交易成功',
      'ALI20261219A,M2,2026-12-19 16:00:00,2026-12-19 16:00:05,电费充值,宿舍电费,30.00,支出,交易成功'
    ].join('\n')

    await app.locator('.composer').getByLabel('导入文件').click()
    const d1 = app.getByRole('dialog', { name: '导入文件' })
    await d1.locator('#import-file-input').setInputFiles([
      { name: 'alipay_classic.csv', mimeType: 'text/csv', buffer: Buffer.from(classicAlipay) },
      {
        name: 'wechat-mix.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer: buildWechatXlsx(WECHAT_ROWS)
      }
    ])
    // 混合多来源时「整批指定账户」应显示按各笔识别（混合），而非默认显示「微信」
    await expect(d1.getByLabel('整批指定账户')).toHaveValue('')
    await d1.getByRole('button', { name: /确认入库 4\s*笔/ }).click()
    await expect(app.locator('.toast')).toContainText('导入了 4')

    // 核对首页当天列表：支付宝账单显「支付宝」，微信账单显「微信」
    const alipayRow = app.locator('.day .tx', { hasText: '算法导论笔记' })
    const wechatRow = app.locator('.day .tx', { hasText: '豆浆油条' })
    await expect(alipayRow.locator('.tx-acct')).toHaveText('支付宝')
    await expect(wechatRow.locator('.tx-acct')).toHaveText('微信')

    // 核对近期每日明细 12/19：同时包含支付宝与微信来源标识
    const day19 = app.locator('.past .past-day', { hasText: '12/19' })
    await expect(day19).toContainText('支付宝')
    await expect(day19).toContainText('微信')

    // 2. 设置 → 快速 CSV 导入：默认停在「微信」开关时直接上传支付宝回单 CSV，应自动识别切到支付宝并正确入库
    await go(app, 'settings', 'import')
    const fastAlipay = [
      '支付宝支付科技有限公司 电子客户回单',
      '交易时间,交易分类,交易对方,对方账号,商品说明,收/支,金额,收/付款方式,交易状态,交易订单号',
      '2026-12-20 14:15:00,餐饮美食,校园咖啡厅,cafe@alipay.com,拿铁咖啡,支出,19.90,花呗,交易成功,ALI20261220FAST'
    ].join('\n')
    await app.locator('#set-import input[type="file"]').setInputFiles({
      name: 'alipay_fast.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(fastAlipay)
    })
    await expect(app.locator('#set-import')).toContainText('支付宝账单')
    await app.locator('#set-import').getByRole('button', { name: '确认导入' }).click()
    await expect(app.locator('.toast')).toContainText('导入了 1')

    await go(app, 'today')
    await expect(app.locator('.day .tx', { hasText: '拿铁咖啡' }).locator('.tx-acct')).toHaveText('支付宝')
  })

  test('收益与正结余展示醒目绿色加号，微信提现默认跳过不污染日常账单，转给他人银行卡进入待核对', async ({ emptyApp: app }) => {
    // 1. 导入含微信零钱提现（本人内部流通）、转账到银行卡（可能转给他人）、普通共享单车消费及纯收益记录的账单
    const mixedWechat = [
      ['微信支付账单明细'],
      ['交易时间', '交易类型', '交易对方', '商品', '收/支', '金额(元)', '当前状态', '交易单号'],
      ['2026-12-20 09:00:00', '提现', '', '零钱提现', '支出', '500.00', '支付成功', 'WX-WD-01'],
      ['2026-12-20 10:00:00', '转账', '张三', '转账到银行卡', '支出', '200.00', '支付成功', 'WX-EXT-01'],
      ['2026-12-20 11:00:00', '商户消费', '美团', '美团共享单车', '支出', '2.00', '支付成功', 'WX-BIKE-01'],
      ['2026-12-20 12:00:00', '收款', '教务处', '助研津贴收益', '收入', '196.58', '支付成功', 'WX-INC-01']
    ]

    await app.locator('.composer').getByLabel('导入文件').click()
    const drawer = app.getByRole('dialog', { name: '导入文件' })
    await drawer.locator('#import-file-input').setInputFiles({
      name: 'wechat-flow-check.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: buildWechatXlsx(mixedWechat)
    })

    // 零钱提现默认进入「已忽略 1」，转账到银行卡进入「待核对 1」，美团共享单车与助研津贴正常「待入库 2」
    await expect(drawer.getByText('已忽略 1')).toBeVisible()
    await expect(drawer.getByText('待核对 1')).toBeVisible()
    await expect(drawer.getByText('待入库 2')).toBeVisible()

    // 把「转账到银行卡」按内部划转不计收支跳过，仅入库美团共享单车（-2.00）和助研津贴（+196.58），净收益 +194.58
    await drawer.locator('.fimp-evidence').getByRole('button', { name: '按内部划转不计收支' }).click()
    await drawer.getByRole('button', { name: /确认入库 2\s*笔/ }).click()
    await expect(app.locator('.toast')).toContainText('导入了 2')

    // 首页今日卡片：不含零钱提现，右上角清晰显示绿色 +¥196.58，底部结余清晰显示绿色 +194.58
    await expect(app.locator('.day .tx')).toHaveCount(2)
    await expect(app.locator('.day')).not.toContainText('零钱提现')
    await expect(app.locator('.day .day-head-in')).toHaveText('+¥196.58')
    await expect(app.locator('.day .spent')).toHaveText('¥2.00')
    await expect(app.locator('.day .net')).toHaveText('+194.58')
    await expect(app.locator('.day .net')).toHaveClass(/in/)
  })
})
