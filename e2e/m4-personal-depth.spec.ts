import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { expect, go, record, test } from './app'

const ARTIFACT_DIR = path.resolve('.artifacts-m4-ui')

async function readDownload(download: Awaited<ReturnType<Page['waitForEvent']>>) {
  const filePath = await (download as { path: () => Promise<string | null> }).path()
  if (!filePath) throw new Error('下载文件没有落盘')
  return readFileSync(filePath)
}

async function checkNoOverflow(page: Page, label: string) {
  const overflowing = await page.evaluate(() => {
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
  expect(overflowing, label).toEqual([])
}

test('备份页导出 CSV 带 UTF-8 BOM 且字段完整', async ({ app }) => {
  await go(app, 'settings', 'backup')
  const wait = app.waitForEvent('download')
  await app.locator('#set-backup').getByRole('button', { name: '导出 CSV' }).click()
  const download = await wait
  expect(download.suggestedFilename()).toBe('日拾账目-2026-12-20.csv')
  const buf = await readDownload(download)
  expect(buf[0]).toBe(0xef)
  expect(buf[1]).toBe(0xbb)
  expect(buf[2]).toBe(0xbf)
  const text = buf.subarray(3).toString('utf8')
  const lines = text.trim().split(/\r?\n/)
  expect(lines[0]).toBe('日期,时间,类型,金额（元）,分类,账户,转入账户,备注,标签,值得的花费,来源,单号指纹')
  expect(lines.length).toBeGreaterThan(10)
  await expect(app.locator('.toast')).toContainText('CSV 已导出')
})

test('洞察页年度视图展示汇总、12 个月趋势，支持 Markdown 复制和年度海报导出', async ({ app }) => {
  await app.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await go(app, 'insights')
  await app.locator('.rpt').getByRole('button', { name: '年度' }).click()
  await expect(app.locator('.rpt h2')).toContainText('2026 年')
  await expect(app.locator('.annual-kpis')).toContainText('全年收入')
  await expect(app.locator('.annual-kpis')).toContainText('全年支出')
  await expect(app.locator('.annual-kpis')).toContainText('净结余')
  await expect(app.locator('.annual-kpis')).toContainText('储蓄率')
  await expect(app.locator('.annual-facts')).toContainText('消费最高月')
  await expect(app.locator('.annual-bars .annual-col')).toHaveCount(12)
  await expect(app.locator('.annual-tbl tbody tr')).toHaveCount(12)

  await app.locator('.rpt').getByRole('button', { name: '复制 Markdown' }).click()
  await expect(app.locator('.toast')).toContainText('年度 Markdown 已复制')
  const copied = await app.evaluate(() => navigator.clipboard.readText())
  expect(copied).toContain('# 日拾 2026 年度报告')
  expect(copied).toContain('## 月度趋势')
  expect(copied).toContain('## 支出分类')
  expect(copied).toContain('## 无消费天数')

  await app.locator('.rpt').getByRole('button', { name: '深色' }).click()
  const wait = app.waitForEvent('download')
  await app.locator('.rpt').getByRole('button', { name: '导出年度海报' }).click()
  const download = await wait
  expect(download.suggestedFilename()).toBe('日拾-2026年度报告.png')
  const png = await readDownload(download)
  expect(png.subarray(0, 4).toString('hex')).toBe('89504e47')

  // 切换到无收支月份（2026-11? 演示账本 11 月有记录，切到 2026-10 及 2025-12）仍保留年度视角
  await app.getByRole('button', { name: '前一月' }).click()
  await app.getByRole('button', { name: '前一月' }).click()
  await expect(app.locator('.rpt h2')).toContainText('2026 年')
  for (let i = 0; i < 10; i++) await app.getByRole('button', { name: '前一月' }).click()
  await expect(app.locator('.vh .sub')).toContainText('2025年')
  await expect(app.locator('.rpt h2')).toContainText('2025 年')
})

test('回顾页多条件高级筛选实时汇总、排序并导出筛选结果 CSV', async ({ app }) => {
  await record(app, '今天手冲耶加 28 元 微信 很值得')
  await record(app, '今天打车去车站 62 元 支付宝')
  await go(app, 'review')
  await app.getByRole('button', { name: '高级筛选' }).click()
  const panel = app.locator('#review-adv-panel')
  await expect(panel).toBeVisible()
  await expect(app.locator('.adv-sum')).toContainText('共筛选')

  const totalText = await app.locator('.adv-sum-head b').textContent()
  const totalCount = Number(totalText?.match(/\d+/)?.[0] ?? 0)
  expect(totalCount).toBeGreaterThan(5)

  await panel.getByRole('group', { name: '收支类型' }).getByRole('button', { name: '支出' }).click()
  await panel.getByLabel('排序方式').selectOption('amount_desc')
  const firstDesc = await app.locator('.adv-results .tx .amt').first().textContent()
  const lastDesc = await app.locator('.adv-results .tx .amt').last().textContent()
  const parseAmt = (text: string | null) => Number((text ?? '0').replace(/[^\d.]/g, ''))
  expect(parseAmt(firstDesc)).toBeGreaterThanOrEqual(parseAmt(lastDesc))

  await panel.getByRole('group', { name: '账户筛选' }).getByRole('button', { name: '微信' }).click()
  await panel.getByLabel('最低金额').fill('20')
  await panel.getByLabel('最高金额').fill('100')
  await panel.getByLabel('账目关键词').fill('手冲耶加')
  await panel.getByLabel('仅看值得的花费').check()

  await expect(app.locator('.adv-results .tx')).toHaveCount(1)
  await expect(app.locator('.adv-results .tx').first()).toContainText('手冲耶加')
  await expect(app.locator('.adv-sum-head b')).toContainText('1')
  await expect(app.locator('.adv-kpis')).toContainText('¥28')

  const wait = app.waitForEvent('download')
  await app.getByRole('button', { name: '导出筛选结果 CSV' }).click()
  const download = await wait
  expect(download.suggestedFilename()).toBe('日拾筛选账目-2026-12-20.csv')
  const buf = await readDownload(download)
  expect(buf[0]).toBe(0xef)
  const lines = buf.subarray(3).toString('utf8').trim().split(/\r?\n/)
  expect(lines).toHaveLength(2)
  expect(lines[1]).toContain('手冲耶加')

  await panel.getByRole('button', { name: '重置条件' }).click()
  await panel.getByRole('button', { name: '收起面板' }).click()
  await expect(app.locator('.tl')).toBeVisible()
})

test('金额筛选脏输入与超安全整数时阻断导出并支持重置', async ({ app }) => {
  await record(app, '今天小额基准 10.30 元 微信')
  await record(app, '今天小额越界 10.31 元 微信')
  await go(app, 'review')
  await app.getByRole('button', { name: '高级筛选' }).click()
  const panel = app.locator('#review-adv-panel')
  const exportBtn = app.getByRole('button', { name: '导出筛选结果 CSV' })
  const resetBtn = panel.getByRole('button', { name: '重置条件' })

  await panel.getByLabel('账目关键词').fill('小额')
  await panel.getByLabel('最高金额').fill('10.30')
  await expect(app.locator('.adv-results .tx')).toHaveCount(1)
  await expect(app.locator('.adv-results .tx').first()).toContainText('小额基准')
  await expect(exportBtn).toBeEnabled()

  // 改为表达式脏输入：必须报错、禁用导出、不放宽上下界误展示 10.31
  await panel.getByLabel('最高金额').fill('10.1+0.2')
  await expect(panel).toContainText('请填合法的非负金额')
  await expect(app.locator('.adv-sum')).toContainText('金额条件无效')
  await expect(app.locator('.adv-results')).toHaveCount(0)
  await expect(exportBtn).toBeDisabled()
  await expect(resetBtn).toBeEnabled()

  // 超安全整数溢出：同样报错并阻断导出
  await panel.getByLabel('最高金额').fill('99999999999999999')
  await expect(panel).toContainText('请填合法的非负金额')
  await expect(exportBtn).toBeDisabled()
  await expect(resetBtn).toBeEnabled()

  await resetBtn.click()
  await expect(panel.getByLabel('最高金额')).toHaveValue('')
  await expect(app.locator('.adv-sum')).toContainText('共筛选')
  await expect(exportBtn).toBeEnabled()
})

test('360px 下年度报告和高级筛选无横向溢出，热区 >=44px 且大额 KPI 不越界', async ({ app }) => {
  await app.setViewportSize({ width: 360, height: 844 })
  await record(app, '今天大额入账 1234569.09 元')
  await go(app, 'insights')
  await app.locator('.rpt').getByRole('button', { name: '年度' }).click()
  await expect(app.locator('.annual-tbl')).toBeVisible()
  await checkNoOverflow(app, 'insights-annual-360')

  const segHeights = await app.locator('.rpt .seg button').evaluateAll((nodes) =>
    nodes.map((node) => Math.round(node.getBoundingClientRect().height))
  )
  expect(segHeights.length).toBeGreaterThanOrEqual(5)
  expect(Math.min(...segHeights), 'rpt seg button heights').toBeGreaterThanOrEqual(44)

  await go(app, 'review')
  await app.getByRole('button', { name: '高级筛选' }).click()
  await expect(app.locator('#review-adv-panel')).toBeVisible()
  await checkNoOverflow(app, 'review-adv-360')

  const chipHeights = await app.locator('#review-adv-panel .adv-chips button').evaluateAll((nodes) =>
    nodes.map((node) => Math.round(node.getBoundingClientRect().height))
  )
  expect(chipHeights.length).toBeGreaterThan(0)
  expect(Math.min(...chipHeights), 'adv chip heights').toBeGreaterThanOrEqual(44)

  // 检查大额 ¥1,234,569.09 完全落在所在 KPI 卡片内
  await app.locator('#review-adv-panel').getByLabel('账目关键词').fill('大额入账')
  await expect(app.locator('.adv-kpis')).toContainText('1,234,569.09')
  const kpiOverflow = await app.locator('.adv-kpis > div').evaluateAll((cards) =>
    cards.filter((card) => {
      const box = card.getBoundingClientRect()
      const value = card.querySelector('b')?.getBoundingClientRect()
      return !value || value.right > box.right - 0.5 || value.left < box.left + 0.5
    }).map((card) => card.textContent)
  )
  expect(kpiOverflow, 'adv-kpis value bounds').toEqual([])
})

test.describe('M4 双主题原图（390x844）', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('截取纸本年度报告与夜读高级筛选', async ({ app }) => {
    await go(app, 'insights')
    await app.locator('.rpt').getByRole('button', { name: '年度' }).click()
    await expect(app.locator('.annual-bars .annual-col')).toHaveCount(12)
    await app.evaluate(() => Promise.all(document.getAnimations().map((item) => item.finished.catch(() => undefined))))
    await app.evaluate(() => {
      const card = document.querySelector('.rpt')
      if (!card) return
      const top = card.getBoundingClientRect().top + window.scrollY - 56
      window.scrollTo({ top: Math.max(0, top), behavior: 'instant' })
    })
    await checkNoOverflow(app, 'insights-annual-390')
    await app.screenshot({ path: path.join(ARTIFACT_DIR, 'insights-annual-paper-390x844.png') })

    await go(app, 'settings', 'look')
    await app.evaluate(() => Promise.all(document.getAnimations().map((item) => item.finished.catch(() => undefined))))
    const nightRadio = app.locator('#set-look').getByRole('radio', { name: /夜读/ })
    await nightRadio.click()
    await expect(nightRadio).toBeChecked()
    await expect(app.locator('html')).toHaveAttribute('data-look', 'night')
    await app.reload()
    await expect(app.locator('html')).toHaveAttribute('data-look', 'night')
    await go(app, 'review')
    await app.getByRole('button', { name: '高级筛选' }).click()
    await app.locator('#review-adv-panel').getByRole('group', { name: '收支类型' }).getByRole('button', { name: '支出' }).click()
    await expect(app.locator('.adv-results .tx').first()).toBeVisible()
    await app.evaluate(() => Promise.all(document.getAnimations().map((item) => item.finished.catch(() => undefined))))
    await checkNoOverflow(app, 'review-adv-390')
    await app.screenshot({ path: path.join(ARTIFACT_DIR, 'review-filter-night-390x844.png') })
  })
})
