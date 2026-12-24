import type { Page } from '@playwright/test'
import { clearDemo, expect, go, picture, record, test } from './app'

/** 月历、洞察、回顾、攒钱四页 v3 版面的行为。 */

/** 页面里正在跑的脚本动画（换月横移这类），不算样式表里的进场。 */
const moving = (app: Page, selector: string) => app.evaluate((target) => document.querySelector(target)!.getAnimations().filter((item) => !(item instanceof CSSAnimation) && !(item instanceof CSSTransition)).length, selector)

test.describe('月历', () => {
  test('花钱的日子铺蓝色，收入只点绿点，空日子留格子', async ({ app }) => {
    await clearDemo(app)
    await record(app, '工资收入 8000 元')
    await record(app, '昨天午餐 20 元')
    await go(app, 'calendar')
    const cell = (day: number) => app.locator(`.cc[aria-label^="12月${day}日"]`)
    await expect(cell(19)).toHaveClass(/out/)
    await expect(cell(19).locator('.got')).toHaveCount(0)
    await expect(cell(20)).not.toHaveClass(/out/)
    await expect(cell(20).locator('.got')).toHaveCount(1)
    await expect(cell(20).locator('.n')).toContainText('+8,000')
    const paint = (day: number) => cell(day).evaluate((node) => getComputedStyle(node).backgroundColor)
    expect(await paint(20)).toBe(await paint(18))
    expect(await paint(19)).not.toBe(await paint(18))
  })

  test('点某天，抽屉里是和今日页一样的账目列表', async ({ app }) => {
    await go(app, 'calendar')
    await app.click('.cc[aria-label^="12月15日"]')
    const lists = app.locator('.drw .card.list')
    await expect(lists).toHaveCount(2)
    await expect(lists.first()).toContainText('讨论毕业设计的晚上')
    await expect(lists.last()).toContainText('这天的账')
    await expect(lists.last().locator('.tx')).toContainText('打印和装订')
  })

  test('点箭头换月时整块横移，方向键翻月和减少动态效果时不动', async ({ app }) => {
    await go(app, 'calendar')
    await app.getByRole('button', { name: '前一月' }).click()
    expect(await moving(app, '.month')).toBe(1)
    await app.locator('.month').evaluate((node) => Promise.all(node.getAnimations().map((item) => item.finished)))
    await app.keyboard.press('ArrowRight')
    await expect(app.locator('.vh h1')).toHaveText('2026年12月')
    expect(await moving(app, '.month')).toBe(0)
    await app.emulateMedia({ reducedMotion: 'reduce' })
    await app.getByRole('button', { name: '前一月' }).click()
    await expect(app.locator('.vh h1')).toHaveText('2026年11月')
    expect(await moving(app, '.month')).toBe(0)
  })
})

test.describe('洞察', () => {
  const chart = (app: Page) => app.locator('.chart').first()
  /** 把指针移到某天那一列。 */
  const point = async (app: Page, day: number) => {
    const svg = chart(app).locator('svg')
    await svg.scrollIntoViewIfNeeded()
    const box = (await svg.boundingBox())!
    await app.mouse.move(box.x + box.width * (day - .5) / 31, box.y + box.height / 2)
  }

  test('每天的柱子按分类堆叠，指到哪天显示哪天明细', async ({ app }) => {
    await clearDemo(app)
    await record(app, '午餐 32 元。地铁 4 元。买书 45 元')
    await go(app, 'insights')
    const column = chart(app).locator('g.day').nth(19)
    await expect(column.locator('rect:not([rx]), path')).toHaveCount(3)
    const fills = await column.locator('rect:not([rx]), path').evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).fill))
    expect(new Set(fills).size).toBe(3)
    const tip = chart(app).locator('.chart-tip')
    await expect(tip).toBeEmpty()
    await point(app, 20)
    await expect(tip).toContainText('12月20日')
    await expect(tip).toContainText('支出 ¥81')
    await expect(tip.locator('li')).toHaveCount(3)
    await expect(tip.locator('li').first()).toContainText('¥45')
    const right = (await tip.boundingBox())!.x
    await point(app, 2)
    await expect(tip).toContainText('12月2日')
    expect((await tip.boundingBox())!.x).toBeLessThan(right)
    await app.mouse.move(0, 0)
    await expect(tip).toBeEmpty()
  })

  test('余额曲线的读数跟着指针', async ({ app }) => {
    await go(app, 'insights')
    await app.getByRole('button', { name: '账户余额' }).click()
    const tip = chart(app).locator('.chart-tip')
    await point(app, 5)
    await expect(tip).toContainText('12月5日')
    await expect(tip).toContainText('账户共 ¥')
    const early = (await tip.boundingBox())!.x
    await point(app, 14)
    await expect(tip).toContainText('12月14日')
    expect((await tip.boundingBox())!.x).toBeGreaterThan(early)
    await point(app, 25)
    await expect(tip).toContainText('还没到')
  })

  test.describe('触屏', () => {
    test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })
    test('点一下看明细，抬手还在，点别处收起', async ({ app }) => {
      await go(app, 'insights')
      const svg = chart(app).locator('svg')
      await svg.scrollIntoViewIfNeeded()
      const box = (await svg.boundingBox())!
      await app.touchscreen.tap(box.x + box.width * 4.5 / 31, box.y + box.height / 2)
      const tip = chart(app).locator('.chart-tip')
      await expect(tip).toContainText('12月5日')
      await app.locator('.vh h1').tap()
      await expect(tip).toBeEmpty()
    })
  })

  test('柱子进页时长出一次，切换图和翻月不重播；减少动态效果时不动', async ({ app }) => {
    await go(app, 'insights')
    const bars = chart(app).locator('g.day').first()
    await expect(bars).toHaveCSS('animation-name', 'sprout')
    await expect(chart(app).locator('.sprout')).toHaveCount(0)
    await app.getByRole('button', { name: '账户余额' }).click()
    await app.getByRole('button', { name: '每天支出' }).click()
    await app.getByRole('button', { name: '前一月' }).click()
    await expect(chart(app).locator('.sprout')).toHaveCount(0)
    await app.emulateMedia({ reducedMotion: 'reduce' })
    await go(app, 'today')
    await go(app, 'insights')
    await expect(chart(app).locator('g.day').first()).toHaveCSS('animation-name', 'none')
  })

  test('分类排行和预算带图标，超支有文字', async ({ app }) => {
    await clearDemo(app)
    await record(app, '晚餐 1000 元')
    await go(app, 'settings', 'budget')
    await app.locator('#set-budget').getByLabel('餐饮预算').fill('900')
    await app.keyboard.press('Enter')
    await go(app, 'insights')
    const where = app.locator('section.card').filter({ hasText: '钱花在哪里' })
    await expect(where.locator('.hb .duo')).toHaveCount(1)
    await app.getByRole('button', { name: '渠道' }).click()
    await expect(where.locator('.hb .icon')).toHaveCount(4)
    await expect(where).toContainText('余额')
    const budget = app.locator('section.card').filter({ hasText: '分类预算' })
    const beyond = budget.locator('.hb').filter({ hasText: '餐饮' }).locator('.x')
    await expect(beyond).toHaveText('超了 ¥100')
    // 和旁边变红的进度条同一个颜色
    expect(await beyond.evaluate((node) => getComputedStyle(node).color === getComputedStyle(node.parentElement!.querySelector('.run i, .t i')!).backgroundColor)).toBe(true)
  })

  test('最大的几笔是账目行，点开可以编辑', async ({ app }) => {
    await go(app, 'insights')
    const top = app.locator('section.card').filter({ hasText: '最大的五笔' })
    await expect(top.locator('.tx')).toHaveCount(5)
    await top.locator('.tx').first().click()
    await expect(app.getByRole('dialog', { name: '编辑账目' })).toBeVisible()
  })
})

test.describe('回顾', () => {
  const echoCard = (app: Page) => app.locator('.rg > aside .card').nth(1)
  const write = async (app: Page, date: string, text: string) => {
    await app.fill('#cin', text)
    await app.fill('.review input[type=date]', date)
    await app.click('.review .pri')
    await expect(app.locator('.review')).toHaveCount(0)
  }

  test('时间线每天一张卡片，没记心情的格子是空心的', async ({ app }) => {
    await go(app, 'review')
    await expect(app.locator('.tday .bdy.card')).toHaveCount(await app.locator('.tday').count())
    const paint = (selector: string) => app.locator(selector).first().evaluate((node) => getComputedStyle(node).backgroundColor)
    await expect(app.locator('.mg button')).toHaveCount(84)
    expect(await paint('.mg button.blank:not(:disabled)')).toBe('rgba(0, 0, 0, 0)')
    expect(await paint('.mg button:not(.blank)')).not.toBe('rgba(0, 0, 0, 0)')
  })

  test('不满一个月不翻往日回响；满了才翻，能回到那天', async ({ app }) => {
    await go(app, 'review')
    await expect(echoCard(app)).toContainText('记满一个月后')
    await go(app, 'today')
    await write(app, '2026-11-21', '第一次爬上了南山')
    await go(app, 'review')
    await expect(echoCard(app)).toContainText('记满一个月后')
    await go(app, 'today')
    await write(app, '2026-11-20', '在操场看了很久的晚霞')
    await go(app, 'review')
    await expect(echoCard(app)).toContainText('30 天前你写过')
    await expect(echoCard(app)).toContainText('晚霞')
    await echoCard(app).getByRole('button', { name: '看看那天' }).click()
    await expect(app.locator('h1')).toHaveAccessibleName(/^11月20日/)
  })

  test('时间线首屏淡入不隐藏内容；减少动态效果时什么都不藏', async ({ app }) => {
    await app.setViewportSize({ width: 390, height: 640 })
    await go(app, 'review')
    const first = app.locator('.tl [data-day]').first()
    const last = app.locator('.tl [data-day]').last()
    await expect(app.locator('.tl .wait')).toHaveCount(0)
    await expect(first).toBeVisible()
    await expect(last).toBeVisible()
    await last.scrollIntoViewIfNeeded()
    await app.locator('.tags').getByRole('button', { name: '#成长' }).click()
    await app.locator('.tags').getByRole('button', { name: '全部' }).click()
    await app.evaluate(() => window.scrollTo(0, 0))
    await expect(app.locator('.tl .wait')).toHaveCount(0)
    await app.emulateMedia({ reducedMotion: 'reduce' })
    await go(app, 'today')
    await go(app, 'review')
    await expect(first).toBeVisible()
    await expect(last).toBeVisible()
    await expect(app.locator('.tl .wait')).toHaveCount(0)
    expect(await app.locator('.tl').evaluate((node) => node.getAnimations({ subtree: true }).length)).toBe(0)
  })
})

test.describe('攒钱', () => {
  const sinking = (app: Page) => app.locator('.jar').first().evaluate((node) => node.getAnimations().length)
  const deposit = async (app: Page, amount: string, button = '存入') => {
    const pot = app.locator('.pot').first()
    await pot.getByLabel(/的金额$/).fill(amount)
    await pot.getByRole('button', { name: button }).click()
  }

  test('只有一个目标时占满整行，再加一个就并排', async ({ app }) => {
    await go(app, 'savings')
    const width = async (selector: string) => (await app.locator(selector).first().boundingBox())!.width
    expect(await width('.pot')).toBeCloseTo(await width('.pots'), 0)
    await app.getByRole('button', { name: '新目标' }).click()
    await app.getByLabel('名称').fill('键盘')
    await app.getByLabel('要多少钱（元）').fill('300')
    await app.getByRole('button', { name: '开始攒' }).click()
    await expect(app.locator('.pot')).toHaveCount(2)
    expect(await width('.pot')).toBeLessThan(await width('.pots') / 2)
  })

  test('存入是主按钮，攒够才突出「买到了」', async ({ app }) => {
    await go(app, 'savings')
    const pot = app.locator('.pot').first()
    const kind = (name: string) => expect(pot.getByRole('button', { name }))
    await kind('存入').toHaveClass(/pri/)
    await kind('取出').not.toHaveClass(/pri|ghost/)
    await kind('买到了').toHaveClass(/ghost/)
    await deposit(app, '1720')
    await kind('买到了').toHaveClass(/pri/)
    await kind('存入').not.toHaveClass(/pri/)
  })

  test('存钱时进度增长、陶罐一沉；取出和减少动态效果时不沉', async ({ app }) => {
    await go(app, 'savings')
    const bar = app.locator('.pot [role=progressbar]')
    await expect(bar).toHaveAttribute('aria-valuenow', '43')
    expect(await sinking(app)).toBe(0)
    await deposit(app, '300')
    await expect(bar).toHaveAttribute('aria-valuenow', '53')
    expect(await sinking(app)).toBe(1)
    await app.locator('.jar').evaluate((node) => Promise.all(node.getAnimations().map((item) => item.finished)))
    await deposit(app, '100', '取出')
    await expect(bar).toHaveAttribute('aria-valuenow', '49')
    expect(await sinking(app)).toBe(0)
    await app.emulateMedia({ reducedMotion: 'reduce' })
    await deposit(app, '100')
    await expect(bar).toHaveAttribute('aria-valuenow', '53')
    expect(await sinking(app)).toBe(0)
  })
})

const FOUR = ['calendar', 'insights', 'review', 'savings'] as const

for (const width of [360, 390, 1440]) test(`${width} 宽，四页在七位数金额下也不横向溢出`, async ({ app }) => {
  await app.setViewportSize({ width, height: 844 })
  await record(app, '工资收入 2345678.91 元')
  await record(app, '买设备 1234567.89 元')
  await go(app, 'savings')
  await app.getByRole('button', { name: '新目标' }).click()
  await app.getByLabel('名称').fill('一套很长很长名字的房子首付款和装修钱')
  await app.getByLabel('要多少钱（元）').fill('9876543.21')
  await app.getByRole('button', { name: '开始攒' }).click()
  await expect(app.locator('.pot')).toHaveCount(2)
  // body 用了 overflow-x: clip，页面滚动宽度看不出溢出，只能逐个元素量
  const overflowing = () => app.evaluate(() => {
    const limit = document.documentElement.clientWidth
    const insideHorizontalScroller = (node: Element) => {
      for (let parent = node.parentElement; parent && parent.tagName !== 'MAIN'; parent = parent.parentElement) {
        const ox = getComputedStyle(parent).overflowX
        if (ox === 'auto' || ox === 'scroll') return true
      }
      return false
    }
    return [...document.querySelectorAll('main *')].filter((node) => {
      if (insideHorizontalScroller(node)) return false
      const box = node.getBoundingClientRect()
      return box.width && (box.right > limit + 1 || box.left < -1)
    }).map((node) => `${node.tagName}.${node.getAttribute('class')}`)
  })
  for (const route of FOUR) {
    await go(app, route)
    await expect.poll(overflowing, { message: route }).toEqual([])
  }
  await go(app, 'insights')
  const svg = app.locator('.chart svg').first()
  await svg.scrollIntoViewIfNeeded()
  const box = (await svg.boundingBox())!
  await app.mouse.move(box.x + box.width * 19.5 / 31, box.y + box.height / 2)
  await expect(app.locator('.chart-tip').first()).toContainText('1,234,567.89')
  expect(await overflowing()).toEqual([])
})

test('减少动态效果时，四页没有任何动画和过渡在跑', async ({ app }) => {
  await app.emulateMedia({ reducedMotion: 'reduce' })
  const running = () => app.evaluate(() => document.getAnimations().length)
  for (const route of FOUR) {
    await go(app, route)
    expect(await running(), route).toBe(0)
  }
  await go(app, 'calendar')
  await app.getByRole('button', { name: '前一月' }).click()
  expect(await running()).toBe(0)
  await app.click('.cc[aria-label^="11月20日"]')
  expect(await running()).toBe(0)
  await app.keyboard.press('Escape')
  await go(app, 'insights')
  await app.getByRole('button', { name: '渠道' }).click()
  await app.getByRole('button', { name: '账户余额' }).click()
  expect(await running()).toBe(0)
  await go(app, 'savings')
  await app.locator('.pot').getByLabel(/的金额$/).fill('50')
  await app.locator('.pot').getByRole('button', { name: '存入' }).click()
  await expect(app.locator('.pot [role=progressbar]')).toHaveAttribute('aria-valuenow', '44')
  expect(await app.evaluate(() => document.querySelector('main')!.getAnimations({ subtree: true }).length)).toBe(0)
})

test.describe('功能清单里其他测试没点到的入口', () => {
  test('月历抽屉「打开这一天」翻到那天', async ({ app }) => {
    await go(app, 'calendar')
    await app.click('.cc[aria-label^="12月15日"]')
    await app.getByRole('button', { name: '打开这一天' }).click()
    await expect(app.locator('h1')).toHaveAccessibleName(/^12月15日/)
  })

  test('回顾「加照片」打开补记抽屉并带上图片', async ({ app }) => {
    await go(app, 'review')
    await app.locator('.vh input[type=file]').setInputFiles(await picture(app, 'teal'))
    await expect(app.getByRole('dialog', { name: '记一条' }).locator('.ph img')).toHaveCount(1)
  })

  test('回顾超过四十天时「再往前看」', async ({ app }) => {
    const entries = Array.from({ length: 45 }, (_, index) => {
      const date = new Date(Date.UTC(2026, 8, 1 + index)).toISOString().slice(0, 10)
      return { id: `old-${index}`, date, title: `第 ${index + 1} 天`, body: `第 ${index + 1} 天`, tags: [], assetIds: [], highlight: false, updatedAt: 1, deletedAt: null }
    })
    await go(app, 'settings', 'backup')
    await app.locator('#set-backup input[type=file]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ transactions: [], journalEntries: entries })) })
    await expect(app.locator('.toast')).toContainText('备份已合并')
    await go(app, 'review')
    await expect(app.locator('.tday')).toHaveCount(40)
    await app.getByRole('button', { name: '再往前看' }).click()
    await expect(app.getByRole('button', { name: '再往前看' })).toHaveCount(0)
    expect(await app.locator('.tday').count()).toBeGreaterThan(45)
  })

  test('洞察换成周报、深色图片，能导出；攒钱页能看存取记录', async ({ app }) => {
    await go(app, 'insights')
    await app.getByRole('button', { name: '近 7 天' }).click()
    await expect(app.locator('.rpt h2')).toContainText('这七天')
    await app.getByRole('button', { name: '深色' }).click()
    const download = app.waitForEvent('download')
    await app.getByRole('button', { name: '导出图片' }).click()
    expect((await download).suggestedFilename()).toBe('日拾-2026-12-14-2026-12-20.png')
    await go(app, 'savings')
    await app.locator('.pot summary').click()
    await expect(app.locator('.pot details .li')).toHaveCount(1)
    await expect(app.locator('.pot details .li')).toContainText('存入')
  })
})
