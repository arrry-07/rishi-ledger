import type { Page } from '@playwright/test'
import { expect, go, mockCloudLedger, openSyncCode, test, undo } from './app'

/** 现在是 2026-12-20，每月 15 号的规则上次处理到 11 月，12 月 15 日那期漏了。 */
const rule = { id: 'phone', title: '测试话费', type: 'expense', amountCents: 3000, categoryId: 'cat-food', accountId: 'account-wechat', cadence: 'monthly', dayOfPeriod: 15, autoPost: false, enabled: true, startDate: '2026-10-01', lastTriggeredDate: '2026-11-15', updatedAt: Date.parse('2026-11-15T09:00:00+08:00'), deletedAt: null }

async function restore(app: Page, patch: object) {
  await go(app, 'settings', 'backup')
  await app.locator('#set-backup input[type=file]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ transactions: [], recurringRules: [{ ...rule, ...patch }] })) })
  await expect(app.locator('.toast')).toContainText('备份已合并')
}

/** 这条规则记出来的、没删掉的流水日期。 */
const posted = (app: Page) => app.evaluate(() => new Promise<string[]>((resolve, reject) => {
  const open = indexedDB.open('folio-db')
  open.onerror = () => reject(open.error)
  open.onsuccess = () => {
    const rows = open.result.transaction('transactions').objectStore('transactions').getAll()
    rows.onsuccess = () => { open.result.close(); resolve(rows.result.filter((row) => row.note === '测试话费' && !row.deletedAt).map((row) => row.date).sort()) }
  }
}))

const notice = (app: Page) => app.locator('.notice').filter({ hasText: '测试话费' })

test('到期那天没打开，之后还会提醒，入账记在原到期日，撤销后提醒还在', async ({ app }) => {
  await restore(app, {})
  await go(app, 'today')
  await expect(notice(app)).toContainText('12月15日的还没记')
  await notice(app).getByRole('button', { name: '入账' }).click()
  await expect(app.locator('.toast')).toContainText('测试话费已入账')
  await expect(notice(app)).toHaveCount(0)
  expect(await posted(app)).toEqual(['2026-12-15'])
  await undo(app)
  await expect(notice(app)).toContainText('12月15日的还没记')
  expect(await posted(app)).toEqual([])
})

test('漏了几期一起问，都跳过后不再提醒', async ({ app }) => {
  await restore(app, { cadence: 'weekly', dayOfPeriod: 7, lastTriggeredDate: '2026-11-29' })
  await go(app, 'today')
  await expect(notice(app)).toContainText('12月6日到12月20日有 3 期没记')
  await notice(app).getByRole('button', { name: '都跳过' }).click()
  await expect(notice(app)).toHaveCount(0)
  await app.reload()
  await expect(app.locator('#cin')).toBeVisible()
  await expect(notice(app)).toHaveCount(0)
  expect(await posted(app)).toEqual([])
})

test('自动入账漏掉的按原日期补齐，刷新不重复', async ({ app }) => {
  await restore(app, { autoPost: true, lastTriggeredDate: '2026-10-15' })
  await expect.poll(() => posted(app)).toEqual(['2026-11-15', '2026-12-15'])
  await go(app, 'today')
  await app.reload()
  await expect(app.locator('#cin')).toBeVisible()
  await expect(notice(app)).toHaveCount(0)
  expect(await posted(app)).toEqual(['2026-11-15', '2026-12-15'])
})

test('撤销自动入账后，重新打开不会又补回来', async ({ app }) => {
  // 到期日在明天，跨到明天再打开，提示条就只有这一条
  await restore(app, { autoPost: true, dayOfPeriod: 21, lastTriggeredDate: '2026-11-21' })
  await app.clock.setSystemTime(new Date('2026-12-22T09:00:00+08:00'))
  await app.goto('/')
  await expect(app.locator('.toast')).toContainText('1 条固定收支已自动入账')
  expect(await posted(app)).toEqual(['2026-12-21'])
  await undo(app)
  await expect.poll(() => posted(app)).toEqual([])
  await app.reload()
  await expect(app.locator('#cin')).toBeVisible()
  await expect(notice(app)).toHaveCount(0)
  expect(await posted(app)).toEqual([])
})

test('旧的自动规则漏掉的先问一次，不直接补', async ({ app }) => {
  await restore(app, { autoPost: true, startDate: undefined })
  await go(app, 'today')
  await expect(notice(app)).toContainText('12月15日的还没记')
  expect(await posted(app)).toEqual([])
})

test('新建的规则不追补以前的日子', async ({ app }) => {
  await go(app, 'settings', 'repeat')
  const form = app.locator('#set-repeat form')
  await form.getByLabel('名称').fill('测试话费')
  await form.getByLabel('金额').fill('30')
  await form.getByLabel('几号').fill('15')
  await form.getByRole('button', { name: '添加' }).click()
  await expect(app.locator('.toast')).toContainText('固定收支已添加')
  await go(app, 'today')
  await expect(notice(app)).toHaveCount(0)
  await app.clock.setSystemTime(new Date('2027-01-16T09:00:00+08:00'))
  await app.reload()
  await expect(notice(app)).toContainText('1月15日的还没记')
})

test('另一台已处理过的那期：没对完账不补，连不上时改为询问，对完账不重复', async ({ app, browser, baseURL, browserName }) => {
  test.skip(browserName !== 'chromium', '两台设备的先后只和同步有关，一种浏览器够了')
  const { store } = await mockCloudLedger(app)
  await restore(app, { autoPost: true, dayOfPeriod: 22, lastTriggeredDate: '2026-11-22' })
  await go(app, 'settings', 'sync')
  const card = app.locator('#set-sync')
  await openSyncCode(card)
  await card.getByLabel('开启口令').fill('demo-setup')
  await card.getByRole('button', { name: '生成同步码并开启' }).click()
  await expect(card).toContainText(/已开启云同步|已同步/)
  const code = await app.evaluate(() => new Promise<string>((resolve) => {
    const open = indexedDB.open('folio-db')
    open.onsuccess = () => { const row = open.result.transaction('meta').objectStore('meta').get('cloudSync'); row.onsuccess = () => { open.result.close(); resolve(row.result.value.syncCode) } }
  }))

  const context = await browser.newContext({ baseURL, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', serviceWorkers: 'block' })
  const other = await context.newPage()
  const { state } = await mockCloudLedger(other, store)
  await other.clock.install({ time: new Date('2026-12-20T12:00:00+08:00') })
  await other.goto('/#settings/sync')
  const second = other.locator('#set-sync')
  await openSyncCode(second)
  await second.getByRole('radio', { name: '另一台已经开了' }).click()
  await second.locator('#cloud-code-in').fill(code)
  await second.getByRole('button', { name: '连接并同步' }).click()
  await expect(second).toContainText(/已连接并同步|已同步/)

  // 第一台 22 号自动记了，用户又把它撤掉
  await app.clock.setSystemTime(new Date('2026-12-22T09:00:00+08:00'))
  await app.goto('/')
  await expect(app.locator('.toast')).toContainText('1 条固定收支已自动入账')
  await undo(app)
  await expect.poll(() => posted(app)).toEqual([])
  await go(app, 'settings', 'sync')
  await card.getByRole('button', { name: '立即同步' }).click()
  await expect(card).toContainText('已同步')

  // 第二台 23 号打开，先连不上
  await other.clock.setSystemTime(new Date('2026-12-23T09:00:00+08:00'))
  state.offline = true
  await other.goto('/')
  await expect(notice(other)).toContainText('12月22日的还没记')
  expect(await posted(other)).toEqual([])

  // 连上但还没读完：不补也不问
  let release = () => {}
  state.offline = false
  state.hold = new Promise<void>((resolve) => { release = resolve })
  const reads = state.reads
  await other.reload()
  await expect(other.locator('#cin')).toBeVisible()
  await expect.poll(() => state.reads).toBeGreaterThan(reads)
  await expect(notice(other)).toHaveCount(0)
  expect(await posted(other)).toEqual([])
  release()
  await go(other, 'settings', 'sync')
  await expect(second).toContainText('已同步')
  await go(other, 'today')
  await expect(notice(other)).toHaveCount(0)
  expect(await posted(other)).toEqual([])

  // 第二台的页面一直开着。下个月第一台又记了再撤掉，第二台切回来时先对账
  await app.clock.setSystemTime(new Date('2027-01-22T09:00:00+08:00'))
  await app.goto('/')
  await expect(app.locator('.toast')).toContainText('1 条固定收支已自动入账')
  await undo(app)
  await expect.poll(() => posted(app)).toEqual([])
  await go(app, 'settings', 'sync')
  await card.getByRole('button', { name: '立即同步' }).click()
  await expect(card).toContainText('已同步')
  state.hold = new Promise<void>((resolve) => { release = resolve })
  await other.clock.setSystemTime(new Date('2027-01-23T09:00:00+08:00'))
  const before = state.reads
  await other.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')) })
  await expect.poll(() => state.reads).toBeGreaterThan(before)
  await go(other, 'calendar')
  await go(other, 'today')
  expect(await posted(other)).toEqual([])
  release()
  await go(other, 'settings', 'sync')
  await expect(second).toContainText('已同步')
  expect(await posted(other)).toEqual([])

  // 连不上时断开同步，漏掉的照常补，不会一直等对账
  await other.clock.setSystemTime(new Date('2027-02-23T09:00:00+08:00'))
  state.offline = true
  await other.goto('/')
  await expect(notice(other)).toContainText('2月22日的还没记')
  await go(other, 'settings', 'sync')
  await second.getByRole('button', { name: '断开' }).click()
  await other.getByRole('dialog', { name: '断开同步？' }).getByRole('button', { name: '仅断开（保留本机）' }).click()
  await expect.poll(() => posted(other)).toEqual(['2027-02-22'])
  await context.close()
})
