import type { Page } from '@playwright/test'
import { confirm, expect, go, mockCloudLedger, openSyncCode, record, test, undo } from './app'

/** 阶段 2 界面二：账户、分类、固定收支、账目和记事的关联。现在是 2026-12-20，演示账本（自带固定收支「校园网」，用微信和居住）。 */

type Row = Record<string, any>
const table = (app: Page, name: string) => app.evaluate((store) => new Promise<Row[]>((resolve, reject) => {
  const open = indexedDB.open('folio-db')
  open.onerror = () => reject(open.error)
  open.onsuccess = () => {
    const rows = open.result.transaction(store).objectStore(store).getAll()
    rows.onsuccess = () => { open.result.close(); resolve(rows.result) }
  }
}), name)
const find = async (app: Page, store: string, match: (row: Row) => boolean) => (await table(app, store)).find(match)

/** 模拟另一台设备改过之后同步进来的样子：直接改库里的行，再刷新页面。 */
async function patch(app: Page, store: string, ids: string[], changes: Row) {
  await app.evaluate(([name, keys, next]) => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('folio-db')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const tx = open.result.transaction(name, 'readwrite')
      const objects = tx.objectStore(name)
      for (const key of keys) {
        const row = objects.get(key)
        row.onsuccess = () => { objects.put({ ...row.result, ...next }) }
      }
      tx.oncomplete = () => { open.result.close(); resolve() }
    }
  }), [store, ids, changes] as const)
  await app.reload()
}

const toast = (app: Page) => app.locator('.toast')
const account = (app: Page, name: string) => app.locator('#set-accounts').getByRole('button', { name, exact: true })
const accountRow = (app: Page, name: string) => app.locator('#set-accounts .srow', { hasText: name })
const dialog = (app: Page, name: string) => app.getByRole('dialog', { name })
const save = (app: Page, name: string) => dialog(app, name).getByRole('button', { name: '保存' }).click()

async function addRule(app: Page, title: string, more: { account?: string; category?: string; day?: string } = {}) {
  await go(app, 'settings', 'repeat')
  const form = app.locator('#set-repeat form')
  await form.getByLabel('名称').fill(title)
  await form.getByLabel('金额').fill('30')
  if (more.account) await form.getByLabel('账户').selectOption(more.account)
  if (more.category) await form.getByLabel('分类').selectOption(more.category)
  if (more.day) await form.getByLabel('几号').fill(more.day)
  await form.getByRole('button', { name: '添加' }).click()
  await expect(toast(app)).toContainText('固定收支已添加')
}

test.describe('账户', () => {
  test('改名、改类型、校准成负数不多出一笔账，撤销退回', async ({ app }) => {
    await go(app, 'settings', 'accounts')
    const before = await table(app, 'transactions')
    const balance = await accountRow(app, '现金').locator('.num').textContent()
    await account(app, '现金').click()
    const drawer = dialog(app, '编辑账户')
    await expect(drawer).toContainText('不会多出一笔账')
    await drawer.getByLabel('名字').fill('花呗')
    await drawer.getByLabel('类型').selectOption('支付宝')
    await drawer.getByLabel('现在实际余额').fill('200.5')
    await drawer.getByLabel('这是欠的钱').check()
    await expect(drawer.getByLabel('现在实际余额')).toHaveValue('-200.5')
    await save(app, '编辑账户')
    await expect(toast(app)).toContainText('账户已更新')
    await expect(drawer).toHaveCount(0)
    await expect(accountRow(app, '花呗').locator('.num')).toHaveText('−200.50')
    expect(await table(app, 'transactions')).toEqual(before)
    await undo(app)
    await expect(accountRow(app, '现金').locator('.num')).toHaveText(balance!)
    await expect(account(app, '花呗')).toHaveCount(0)
  })

  test('空名、重名、余额不是数字都存不进去，只改名字不动期初', async ({ app }) => {
    await go(app, 'settings', 'accounts')
    await account(app, '现金').click()
    const drawer = dialog(app, '编辑账户')
    await drawer.getByLabel('名字').fill('  ')
    await save(app, '编辑账户')
    await expect(drawer.getByText('先给账户起个名字')).toBeInViewport()
    await drawer.getByLabel('名字').fill(' 微信 ')
    await save(app, '编辑账户')
    await expect(drawer).toContainText('已经有同名账户')
    await drawer.getByLabel('名字').fill('零钱')
    await drawer.getByLabel('现在实际余额').fill('一百')
    await save(app, '编辑账户')
    await expect(drawer).toContainText('余额只填数字')
    expect((await find(app, 'accounts', (row) => row.id === 'account-cash'))?.name).toBe('现金')
    const initial = (await find(app, 'accounts', (row) => row.id === 'account-cash'))?.initialBalanceCents
    await drawer.getByLabel('现在实际余额').fill('')
    await save(app, '编辑账户')
    await expect(account(app, '零钱')).toBeVisible()
    expect((await find(app, 'accounts', (row) => row.id === 'account-cash'))?.initialBalanceCents).toBe(initial)
  })

  test('停用前说清钱数，停用后收在下面，撤销和恢复都能回来', async ({ app }) => {
    await go(app, 'settings', 'accounts')
    const balance = await accountRow(app, '支付宝').locator('.num').textContent()
    await account(app, '支付宝').click()
    const drawer = dialog(app, '编辑账户')
    await expect(drawer).toContainText(`现在的 ¥${balance!.replace(/\.00$/, '')} 会从总额里拿掉`)
    await drawer.getByRole('button', { name: '停用账户' }).click()
    await expect(toast(app)).toContainText('「支付宝」已停用')
    await expect(account(app, '支付宝')).toHaveCount(0)
    await expect(app.locator('#row-accounts')).toContainText('3 个')
    await undo(app)
    await expect(account(app, '支付宝')).toBeVisible()
    await account(app, '支付宝').click()
    await drawer.getByRole('button', { name: '停用账户' }).click()
    await app.locator('#set-accounts').getByText('已停用 1 个账户').click()
    await app.locator('#set-accounts').getByRole('button', { name: '恢复支付宝' }).click()
    await expect(toast(app)).toContainText('「支付宝」已恢复')
    await expect(accountRow(app, '支付宝').locator('.num')).toHaveText(balance!)
    await undo(app)
    await expect(account(app, '支付宝')).toHaveCount(0)
  })

  test('固定收支正用着的账户停不了，列出是哪几条', async ({ app }) => {
    await addRule(app, '话费', { account: '微信' })
    await addRule(app, '会员', { account: '微信' })
    await go(app, 'settings', 'accounts')
    await account(app, '微信').click()
    const drawer = dialog(app, '编辑账户')
    await expect(drawer).toContainText('还不能停用：固定收支')
    for (const name of ['「校园网」', '「话费」', '「会员」']) await expect(drawer).toContainText(name)
    await expect(drawer.getByRole('button', { name: '停用账户' })).toBeDisabled()
    await drawer.getByRole('button', { name: '去固定收支' }).click()
    await expect(app.locator('#set-repeat')).toBeVisible()
    await expect(app.getByRole('dialog')).toHaveCount(0)
    expect((await find(app, 'accounts', (row) => row.id === 'account-wechat'))?.deletedAt).toBeNull()
  })

  test('新增和停用过的同名就恢复原来那个，并说一声', async ({ app }) => {
    await go(app, 'settings', 'accounts')
    await account(app, '现金').click()
    await dialog(app, '编辑账户').getByRole('button', { name: '停用账户' }).click()
    await expect(toast(app)).toContainText('已停用')
    const card = app.locator('#set-accounts')
    await card.getByLabel('名字').fill('微信')
    await card.getByRole('button', { name: '添加账户' }).click()
    await expect(toast(app)).toContainText('已经有同名账户')
    await card.getByLabel('名字').fill(' 现金 ')
    await card.getByRole('button', { name: '添加账户' }).click()
    await expect(toast(app)).toContainText('恢复了停用过的「现金」，旧账目接上了，类型还是现金')
    expect((await table(app, 'accounts')).filter((row) => row.name === '现金')).toHaveLength(1)
    await undo(app)
    await expect(account(app, '现金')).toHaveCount(0)
  })

  test('一个在用账户都没有时不报错，引导恢复；账目编辑里补上原名', async ({ app }) => {
    await record(app, '午饭 25 元 微信')
    await patch(app, 'accounts', ['account-wechat', 'account-alipay', 'account-bank', 'account-cash'], { deletedAt: Date.now(), updatedAt: Date.now() + 1 })
    await expect(app.locator('#cin')).toBeVisible()
    await app.locator('.day .tx', { hasText: '午饭' }).click()
    const editor = dialog(app, '编辑账目')
    await expect(editor.getByLabel('账户').locator('option:checked')).toHaveText('微信（已停用）')
    await editor.getByLabel('备注').fill('午饭面条')
    await save(app, '编辑账目')
    await expect(toast(app)).toContainText('改好了')
    expect((await find(app, 'transactions', (row) => row.note === '午饭面条'))?.accountId).toBe('account-wechat')

    await go(app, 'settings', 'repeat')
    const form = app.locator('#set-repeat form')
    await form.getByLabel('名称').fill('话费')
    await form.getByLabel('金额').fill('30')
    await form.getByRole('button', { name: '添加' }).click()
    await expect(toast(app)).toContainText('没有在用的账户')

    await go(app, 'settings', 'accounts')
    const card = app.locator('#set-accounts')
    await expect(card).toContainText('一个在用的账户都没有')
    await card.getByRole('button', { name: '恢复支付宝' }).click()
    await expect(account(app, '支付宝')).toBeVisible()
    await expect(card.getByText('已停用 3 个账户')).toBeVisible()
    await account(app, '支付宝').click()
    await expect(dialog(app, '编辑账户')).toContainText('这是最后一个在用账户')
    await expect(dialog(app, '编辑账户').getByRole('button', { name: '停用账户' })).toBeDisabled()
  })
})

test.describe('分类和预算', () => {
  const panel = (app: Page) => app.locator('#set-budget')
  const card = (app: Page, title: string) => panel(app).locator('section.card').filter({ has: app.getByRole('heading', { name: title, exact: true }) })

  test('地址不变、名字改了，支出收入分开，兜底分类没有删除', async ({ app }) => {
    await go(app, 'settings', 'budget')
    await expect(app).toHaveURL(/#settings\/budget$/)
    await expect(app.locator('#row-budget')).toContainText('分类和预算')
    await expect(card(app, '支出分类和预算').locator('.srow', { hasText: '餐饮' })).toBeVisible()
    await expect(card(app, '收入分类').locator('.srow', { hasText: '工资' })).toBeVisible()
    await expect(card(app, '收入分类')).not.toContainText('餐饮')
    await expect(panel(app)).not.toContainText('内部转账')
    for (const name of ['其他', '其他收入']) await expect(panel(app).getByRole('button', { name: `删除${name}`, exact: true })).toHaveCount(0)
    await expect(panel(app).getByRole('button', { name: '删除餐饮' })).toBeVisible()
  })

  test('不挑图标颜色直接添加，撤销消失；挑了就照着存', async ({ app }) => {
    await go(app, 'settings', 'budget')
    await panel(app).getByLabel('分类名').fill('宠物')
    await panel(app).getByRole('button', { name: '添加分类' }).click()
    await expect(toast(app)).toContainText('支出分类「宠物」已添加')
    await expect(card(app, '支出分类和预算').locator('.srow', { hasText: '宠物' })).toBeVisible()
    expect(await find(app, 'categories', (row) => row.name === '宠物')).toMatchObject({ flow: 'expense', icon: 'wallet', colorToken: 'food', deletedAt: null })
    await undo(app)
    await expect(card(app, '支出分类和预算')).not.toContainText('宠物')

    await panel(app).getByLabel('收支').selectOption('收入')
    await panel(app).getByLabel('分类名').fill('稿费')
    await panel(app).getByText('换图标和颜色').click()
    await panel(app).getByRole('radio', { name: '笔尖' }).check()
    await panel(app).getByRole('radio', { name: '玫红' }).check()
    await panel(app).getByRole('button', { name: '添加分类' }).click()
    await expect(card(app, '收入分类').locator('.srow', { hasText: '稿费' })).toBeVisible()
    expect(await find(app, 'categories', (row) => row.name === '稿费')).toMatchObject({ flow: 'income', icon: 'read', colorToken: 'social' })
  })

  test('空名和重名不添加', async ({ app }) => {
    await go(app, 'settings', 'budget')
    const count = (await table(app, 'categories')).length
    await panel(app).getByRole('button', { name: '添加分类' }).click()
    await expect(toast(app)).toContainText('先给分类起个名字')
    await panel(app).getByLabel('收支').selectOption('收入')
    await panel(app).getByLabel('分类名').fill(' 餐饮 ')
    await panel(app).getByRole('button', { name: '添加分类' }).click()
    await expect(toast(app)).toContainText('已经有叫「餐饮」的分类')
    expect(await table(app, 'categories')).toHaveLength(count)
  })

  test('删掉后旧账目还显示原名，撤销和恢复都能回来，同名新增恢复原来那个', async ({ app }) => {
    await go(app, 'settings', 'budget')
    await panel(app).getByRole('button', { name: '删除餐饮' }).click()
    await expect(toast(app)).toContainText('「餐饮」已删除')
    await expect(panel(app).getByLabel('餐饮预算')).toHaveCount(0)
    await go(app, 'today')
    await app.getByLabel('前一天').click()
    await app.getByLabel('前一天').click()
    await app.getByLabel('前一天').click()
    await go(app, 'settings', 'budget')
    await panel(app).getByText('已删除 1 个分类').click()
    await panel(app).getByRole('button', { name: '恢复餐饮' }).click()
    await expect(toast(app)).toContainText('「餐饮」已恢复')
    await expect(panel(app).getByLabel('餐饮预算')).toHaveValue('900')
    await undo(app)
    await expect(panel(app).getByLabel('餐饮预算')).toHaveCount(0)
    await panel(app).getByLabel('分类名').fill('餐饮')
    await panel(app).getByRole('button', { name: '添加分类' }).click()
    await expect(toast(app)).toContainText('恢复了删掉过的「餐饮」')
    await expect(panel(app).getByLabel('餐饮预算')).toHaveValue('900')
    expect((await table(app, 'categories')).filter((row) => row.name === '餐饮')).toHaveLength(1)
  })

  test('固定收支用着的分类删不掉，说出是哪一条', async ({ app }) => {
    await addRule(app, '房租', { category: '居住' })
    await go(app, 'settings', 'budget')
    await panel(app).getByRole('button', { name: '删除居住' }).click()
    await expect(toast(app)).toContainText('「房租」')
    await expect(toast(app)).toContainText('还在用，先改它们或暂停')
    expect((await find(app, 'categories', (row) => row.id === 'cat-housing'))?.deletedAt).toBeNull()
    await expect(panel(app).getByLabel('居住预算')).toBeVisible()
  })
})

test.describe('固定收支修改', () => {
  const rule = { id: 'phone', title: '测试话费', type: 'expense', amountCents: 3000, categoryId: 'cat-food', accountId: 'account-wechat', cadence: 'monthly', dayOfPeriod: 15, autoPost: false, enabled: true, startDate: '2026-10-01', lastTriggeredDate: '2026-11-15', updatedAt: Date.parse('2026-11-15T09:00:00+08:00'), deletedAt: null }
  const notice = (app: Page) => app.locator('.notice').filter({ hasText: '话费' })
  const stored = (app: Page) => find(app, 'recurringRules', (row) => row.id === 'phone')
  async function restore(app: Page, more: object = {}) {
    await go(app, 'settings', 'backup')
    await app.locator('#set-backup input[type=file]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ transactions: [], recurringRules: [{ ...rule, ...more }] })) })
    await expect(toast(app)).toContainText('备份已合并')
    await go(app, 'settings', 'repeat')
  }
  const edit = async (app: Page) => {
    await app.locator('#set-repeat .srow', { hasText: '话费' }).getByRole('button', { name: '修改' }).click()
    return dialog(app, '修改固定收支')
  }

  test('只改名称金额，漏掉的那期照旧；撤销退回', async ({ app }) => {
    await restore(app)
    const drawer = await edit(app)
    await expect(drawer.getByLabel('名称')).toHaveValue('测试话费')
    await expect(drawer.getByLabel('金额')).toHaveValue('30')
    await drawer.getByLabel('名称').fill('手机话费')
    await drawer.getByLabel('金额').fill('50')
    await expect(drawer).not.toContainText('不再提醒')
    await save(app, '修改固定收支')
    await expect(toast(app)).toContainText('固定收支已更新')
    expect(await stored(app)).toMatchObject({ title: '手机话费', amountCents: 5000, startDate: '2026-10-01', lastTriggeredDate: '2026-11-15', dayOfPeriod: 15 })
    await go(app, 'today')
    await expect(notice(app)).toContainText('12月15日的还没记')
    await go(app, 'settings', 'repeat')
    await edit(app).then((again) => again.getByLabel('名称').fill('又改了'))
    await save(app, '修改固定收支')
    await undo(app)
    await expect(app.locator('#set-repeat')).toContainText('手机话费')
    await expect(app.locator('#set-repeat')).not.toContainText('又改了')
  })

  test('改日期先提示，以前没处理的不再提醒，撤销后提醒回来', async ({ app }) => {
    await restore(app)
    const drawer = await edit(app)
    await drawer.getByLabel('几号').fill('16')
    await expect(drawer).toContainText('以前没处理的几期不再提醒，已经入账的不变')
    await save(app, '修改固定收支')
    await expect(toast(app)).toContainText('固定收支已更新')
    expect(await stored(app)).toMatchObject({ dayOfPeriod: 16, startDate: '2026-12-20' })
    await go(app, 'today')
    await expect(notice(app)).toHaveCount(0)
    await go(app, 'settings', 'repeat')
    await edit(app).then((again) => again.getByLabel('周期').selectOption('每天'))
    await save(app, '修改固定收支')
    expect(await stored(app)).toMatchObject({ cadence: 'daily', dayOfPeriod: 1 })
    await undo(app)
    await expect(app.locator('#set-repeat')).toContainText('每月 16 日')
  })

  test('金额和日期填错存不进去', async ({ app }) => {
    await restore(app)
    const before = await stored(app)
    const drawer = await edit(app)
    await drawer.getByLabel('金额').fill('0')
    await save(app, '修改固定收支')
    await expect(drawer).toContainText('名称和金额都要填')
    await drawer.getByLabel('金额').fill('30')
    await drawer.getByLabel('几号').fill('40')
    await save(app, '修改固定收支')
    await expect(drawer).toContainText('每月填 1 到 31')
    expect(await stored(app)).toEqual(before)
  })

  test('账户停用、分类删掉的规则，启用时先引导改', async ({ app }) => {
    await restore(app, { enabled: false })
    await patch(app, 'accounts', ['account-wechat'], { deletedAt: Date.now(), updatedAt: Date.now() + 1 })
    await patch(app, 'categories', ['cat-food'], { deletedAt: Date.now(), updatedAt: Date.now() + 1 })
    await go(app, 'settings', 'repeat')
    const row = app.locator('#set-repeat .srow', { hasText: '测试话费' })
    await expect(row).toContainText('微信（已停用）')
    await row.getByRole('button', { name: '启用' }).click()
    const drawer = dialog(app, '修改固定收支')
    await expect(drawer).toContainText('账户「微信」已停用，分类「餐饮」已删除')
    expect((await stored(app))?.enabled).toBe(false)
    await save(app, '修改固定收支')
    await expect(drawer).toContainText('已停用，换一个在用的账户')
    await drawer.getByLabel('账户').selectOption('支付宝')
    await drawer.getByLabel('分类').selectOption('交通出行')
    await save(app, '修改固定收支')
    await expect(toast(app)).toContainText('固定收支已更新')
    await row.getByRole('button', { name: '启用' }).click()
    await expect(toast(app)).toContainText('测试话费已启用')
    expect(await stored(app)).toMatchObject({ enabled: true, accountId: 'account-alipay', categoryId: 'cat-transport' })
  })
})

test.describe('账目和记事关联', () => {
  async function seed(app: Page) {
    await record(app, '去江边看了日落，很开心')
    await record(app, '读完了那本小说，很充实')
    await record(app, '买书 35 元')
    const journals = await table(app, 'journalEntries')
    const one = journals.find((row) => row.title.includes('日落'))!
    const two = journals.find((row) => row.title.includes('小说'))!
    return { one, two }
  }
  const bill = (app: Page) => find(app, 'transactions', (row) => row.note.includes('买书') && !row.deletedAt)
  const openBill = async (app: Page) => {
    await app.locator('.day .tx', { hasText: '买书' }).click()
    return dialog(app, '编辑账目')
  }
  const openJournal = async (app: Page, body: string) => {
    await app.locator('.day .jr', { hasText: body }).locator('.ttl').click()
    return dialog(app, '编辑记事')
  }

  test('账目里选当天记事和解除，撤销退回', async ({ app }) => {
    const { one } = await seed(app)
    let drawer = await openBill(app)
    await expect(drawer.getByLabel('关联记事').locator('option')).toHaveCount(3)
    await drawer.getByLabel('关联记事').selectOption(one.id)
    await save(app, '编辑账目')
    await expect(toast(app)).toContainText('改好了')
    expect((await bill(app))?.linkedJournalId).toBe(one.id)
    await undo(app)
    await expect(toast(app)).toContainText('已撤销')
    await expect.poll(async () => (await bill(app))?.linkedJournalId).toBeUndefined()

    drawer = await openBill(app)
    await expect(drawer.getByLabel('关联记事')).toHaveValue('')
    await drawer.getByLabel('关联记事').selectOption(one.id)
    await save(app, '编辑账目')
    await expect(drawer).toHaveCount(0)
    drawer = await openBill(app)
    await drawer.getByLabel('备注').fill('买书两本')
    await save(app, '编辑账目')
    await expect.poll(async () => (await bill(app))?.note).toBe('买书两本')
    expect((await bill(app))?.linkedJournalId).toBe(one.id)
    drawer = await openBill(app)
    await drawer.getByLabel('关联记事').selectOption('')
    await save(app, '编辑账目')
    await expect.poll(async () => (await bill(app))?.linkedJournalId).toBeUndefined()
  })

  test('改到别的日子仍保留并显示日期；刚选的记事换了日期就取消', async ({ app }) => {
    const { one } = await seed(app)
    let drawer = await openBill(app)
    await drawer.getByLabel('关联记事').selectOption(one.id)
    await drawer.getByLabel('日期').fill('2026-12-19')
    await expect(drawer.getByLabel('关联记事')).toHaveValue('')
    await drawer.getByLabel('日期').fill('2026-12-20')
    await drawer.getByLabel('关联记事').selectOption(one.id)
    await save(app, '编辑账目')
    drawer = await openBill(app)
    await drawer.getByLabel('日期').fill('2026-12-19')
    await expect(drawer.getByLabel('关联记事').locator('option:checked')).toContainText('12月20日')
    await save(app, '编辑账目')
    await expect.poll(async () => (await bill(app))?.date).toBe('2026-12-19')
    expect((await bill(app))?.linkedJournalId).toBe(one.id)

    const journal = await openJournal(app, '日落')
    const box = journal.getByRole('group', { name: '关联账目' }).getByRole('checkbox', { name: /买书/ })
    await expect(box).toBeChecked()
    await expect(journal.getByRole('group', { name: '关联账目' })).toContainText('12月19日')
    await journal.getByLabel('标题').fill('江边')
    await save(app, '编辑记事')
    await expect(toast(app)).toContainText('改好了')
    expect((await bill(app))?.linkedJournalId).toBe(one.id)
  })

  test('记事里勾账目，移过来时说明，一次撤销两边都回去', async ({ app }) => {
    const { one, two } = await seed(app)
    let drawer = await openJournal(app, '日落')
    const group = () => dialog(app, '编辑记事').getByRole('group', { name: '关联账目' })
    await group().getByRole('checkbox', { name: /买书/ }).check()
    await save(app, '编辑记事')
    await expect(toast(app)).toContainText('改好了')
    expect((await bill(app))?.linkedJournalId).toBe(one.id)

    drawer = await openJournal(app, '小说')
    await expect(group()).toContainText('现在记在')
    await group().getByRole('checkbox', { name: /买书/ }).check()
    await expect(group()).toContainText('移过来')
    await drawer.getByLabel('标题').fill('小说读完了')
    await save(app, '编辑记事')
    await expect(toast(app)).toContainText('改好了')
    expect((await bill(app))?.linkedJournalId).toBe(two.id)
    await undo(app)
    await expect.poll(async () => (await bill(app))?.linkedJournalId).toBe(one.id)
    expect((await find(app, 'journalEntries', (row) => row.id === two.id))?.title).toBe(two.title)

    drawer = await openJournal(app, '日落')
    await group().getByRole('checkbox', { name: /买书/ }).uncheck()
    await save(app, '编辑记事')
    await expect.poll(async () => (await bill(app))?.linkedJournalId).toBeUndefined()
  })

  test('记事删了账目照常，不动它就保留关联；勾的账目没了会拒绝并说明', async ({ app }) => {
    const { one, two } = await seed(app)
    let drawer = await openBill(app)
    await drawer.getByLabel('关联记事').selectOption(one.id)
    await save(app, '编辑账目')
    await (await openJournal(app, '日落')).getByRole('button', { name: '删除' }).click()
    await expect(toast(app)).toContainText('删掉了一条记事')
    drawer = await openBill(app)
    await expect(drawer.getByLabel('关联记事').locator('option:checked')).toContainText('原记事已删除')
    await drawer.getByLabel('备注').fill('买书两本')
    await save(app, '编辑账目')
    await expect.poll(async () => (await bill(app))?.note).toBe('买书两本')
    expect((await bill(app))?.linkedJournalId).toBe(one.id)

    // 打开编辑框之后，要选的记事被别处删掉了
    drawer = await openBill(app)
    await drawer.getByLabel('关联记事').selectOption(two.id)
    await app.evaluate((id) => new Promise<void>((resolve) => {
      const open = indexedDB.open('folio-db')
      open.onsuccess = () => {
        const tx = open.result.transaction('journalEntries', 'readwrite')
        const rows = tx.objectStore('journalEntries')
        const row = rows.get(id)
        row.onsuccess = () => { rows.put({ ...row.result, deletedAt: Date.now() }) }
        tx.oncomplete = () => { open.result.close(); resolve() }
      }
    }), two.id)
    await save(app, '编辑账目')
    await expect(drawer).toContainText('重新选一下再保存')
    expect((await bill(app))?.linkedJournalId).toBe(one.id)
  })
})

test.describe('接线：解析、回顾、备份说明', () => {
  const addCategory = async (app: Page, name: string) => {
    await go(app, 'settings', 'budget')
    await app.locator('#set-budget').getByLabel('分类名').fill(name)
    await app.locator('#set-budget').getByRole('button', { name: '添加分类' }).click()
    await expect(toast(app)).toContainText(`「${name}」已添加`)
    await go(app, 'today')
  }
  const ask = async (app: Page, question: string) => {
    await app.fill('#cin', question)
    await app.locator('.composer').getByRole('button', { name: '查账' }).click()
    return app.locator('.answer')
  }

  test('自定义分类：边写边列认得出，入账用它，删掉后查账还认，新账不再用', async ({ app }) => {
    await addCategory(app, '宠物')
    await app.fill('#cin', '给宠物买粮 50 元')
    await expect(app.locator('.review .line').getByLabel('分类')).toHaveValue('宠物')
    await confirm(app).click()
    await expect(app.locator('.composer[inert]')).toHaveCount(0)
    const id = (await find(app, 'categories', (row) => row.name === '宠物'))!.id
    expect((await find(app, 'transactions', (row) => row.amountCents === 5000 && row.categoryId === id))).toBeTruthy()
    await expect(await ask(app, '本月宠物花了多少')).toContainText('50')
    await go(app, 'settings', 'budget')
    await app.locator('#set-budget').getByRole('button', { name: '删除宠物' }).click()
    await go(app, 'today')
    await expect(await ask(app, '本月宠物花了多少钱')).toContainText('¥50')
    await app.fill('#cin', '宠物零食 8 元')
    await expect(app.locator('.review .line').getByLabel('分类')).not.toHaveValue('宠物')
  })

  test('回顾：跨日关联的账并到记事上一次，带日期；搜不到记事时账单独列出', async ({ app }) => {
    await record(app, '去江边看了日落，很开心')
    await record(app, '昨天买了纪念明信片 35 元，很值得')
    const bill = (await find(app, 'transactions', (row) => row.note.includes('明信片') && !row.deletedAt))!
    expect(bill.date).toBe('2026-12-19')
    const journal = (await find(app, 'journalEntries', (row) => row.title.includes('日落')))!
    await patch(app, 'transactions', [bill.id], { linkedJournalId: journal.id, worthy: true, updatedAt: Date.now() + 1 })
    await go(app, 'review')
    const card = app.locator('.tday', { has: app.locator('.jr', { hasText: '日落' }) })
    await expect(card.locator('.mini', { hasText: '35' })).toContainText('12月19日')
    await expect(app.locator('.tl .tx', { hasText: '明信片' })).toHaveCount(0)
    await expect(app.locator('.tl .mini', { hasText: '35.00' })).toHaveCount(1)
    await app.getByLabel('搜索记事和账目').fill('明信片')
    await expect(app.locator('.tl .tx', { hasText: '明信片' })).toHaveCount(1)
    await expect(app.locator('.tl .mini', { hasText: '35.00' })).toHaveCount(0)
  })

  test('备份说明跟着同步状态变', async ({ app }) => {
    await mockCloudLedger(app)
    await go(app, 'settings', 'backup')
    await expect(app.locator('#set-backup .title p')).toHaveText('账本只在这个浏览器里，清除网站数据会一起删掉。')
    await go(app, 'settings', 'sync')
    const card = app.locator('#set-sync')
    await openSyncCode(card)
    await card.getByLabel('开启口令').fill('demo-setup')
    await card.getByRole('button', { name: '生成同步码并开启' }).click()
    await expect(card).toContainText(/已开启云同步|已同步/)
    await go(app, 'settings', 'backup')
    await expect(app.locator('#set-backup .title p')).toContainText('云同步不带照片，照片只在这台设备上')
  })
})

test.describe('手机', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('新控件点按区够大，键盘弹起时保存还露在外面', async ({ app }) => {
    const tall = async (selector: string) => {
      const sizes = await app.locator(selector).evaluateAll((nodes) => nodes.filter((node) => (node as HTMLElement).offsetParent).map((node) => {
        const visual = Math.round(node.getBoundingClientRect().height)
        const after = getComputedStyle(node, '::after')
        const afterHeight = after.content && after.content !== 'none' ? Math.round(parseFloat(after.height) || 0) : 0
        const label = node.tagName === 'INPUT' || node.tagName === 'SELECT' ? node.closest('label') : null
        const labelHeight = label ? Math.round(label.getBoundingClientRect().height) : 0
        return { visual, hit: Math.max(visual, afterHeight, labelHeight) }
      }))
      expect(sizes.length).toBeGreaterThan(0)
      expect(Math.min(...sizes.map((item) => item.visual)), `${selector} visual`).toBeGreaterThanOrEqual(36)
      expect(Math.min(...sizes.map((item) => item.hit)), `${selector} hit`).toBeGreaterThanOrEqual(44)
    }
    const fits = () => app.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)

    await go(app, 'settings', 'budget')
    await app.getByText('换图标和颜色').click()
    await tall('#set-budget .tool')
    await tall('#set-budget .picks label')
    await tall('#set-budget .dots label')
    expect(await fits()).toBe(true)

    await addRule(app, '话费')
    await tall('#set-repeat .srow .btn')
    expect(await fits()).toBe(true)

    await go(app, 'settings', 'accounts')
    await tall('#set-accounts .srow:has(.rowopen)')
    await account(app, '微信').click()
    const drawer = dialog(app, '编辑账户')
    await tall('.drw .btn, .drw .check, .drw input[type=text], .drw select')
    // 用可见区域变矮代替键盘弹起
    await drawer.getByLabel('名字').focus()
    await app.evaluate(() => {
      Object.defineProperty(window.visualViewport!, 'height', { configurable: true, get: () => 420 })
      window.visualViewport!.dispatchEvent(new Event('resize'))
    })
    const button = drawer.getByRole('button', { name: '保存' })
    await expect.poll(async () => { const box = await button.boundingBox(); return box!.y + box!.height }).toBeLessThanOrEqual(420)
    const field = await drawer.getByLabel('名字').boundingBox()
    expect(field!.y).toBeGreaterThanOrEqual(0)
    expect(field!.y + field!.height).toBeLessThanOrEqual(420)
    expect(await fits()).toBe(true)
  })
})
