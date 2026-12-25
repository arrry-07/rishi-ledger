import { readFileSync } from 'node:fs'
import type { Browser, Locator, Page } from '@playwright/test'
import { confirm, expect, go, mockAccounts, mockCloudLedger, NOW, openSyncCode, record, test } from './app'

const PASSWORD = 'correct-horse-battery'
const NEW_PASSWORD = 'another-long-password'

type Ledgers = Awaited<ReturnType<typeof mockCloudLedger>>['store']
type Accounts = Awaited<ReturnType<typeof mockAccounts>>['accounts']

async function cloud(page: Page, ledgers?: Ledgers, accounts?: Accounts) {
  const ledger = await mockCloudLedger(page, ledgers)
  // 模拟接口默认报真实时间，页面时钟停在 NOW，不对齐会多出时钟偏差提醒
  ledger.state.skewMs = NOW.getTime() - Date.now()
  const account = await mockAccounts(page, ledger.store, accounts)
  return { ledger, account }
}

async function panel(page: Page) {
  await go(page, 'settings', 'sync')
  return page.locator('#set-sync')
}

async function fillRegister(card: Locator, name: string, password = PASSWORD) {
  await card.getByRole('radio', { name: '注册' }).check()
  await card.locator('#account-name').fill(name)
  await card.locator('#account-password').fill(password)
  await card.locator('#account-again').fill(password)
  await card.locator('#account-setup').fill('demo-setup')
}

/** 注册并停在恢复码这一步，返回恢复码。 */
async function register(card: Locator, name: string) {
  await fillRegister(card, name)
  await card.getByRole('button', { name: '注册', exact: true }).click()
  await expect(card.getByRole('button', { name: '我已经存好' })).toBeVisible()
  return (await card.locator('.code').innerText()).trim()
}

async function login(card: Locator, name: string, password = PASSWORD) {
  await card.locator('#account-name').fill(name)
  await card.locator('#account-password').fill(password)
  await card.getByRole('button', { name: '登录', exact: true }).click()
}

/** 另一台设备：自己的浏览器环境，和主页面连同一个云端。 */
async function otherDevice(browser: Browser, baseURL: string, ledgers: Ledgers, accounts: Accounts) {
  const context = await browser.newContext({ baseURL, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', serviceWorkers: 'block' })
  const page = await context.newPage()
  await cloud(page, ledgers, accounts)
  await page.clock.install({ time: NOW })
  await page.goto('/')
  await expect(page.locator('#cin')).toBeVisible()
  return { page, context }
}

/** 另一台设备先记一笔、注册好账号。 */
async function seedAccount(browser: Browser, baseURL: string, ledgers: Ledgers, accounts: Accounts, name: string) {
  const { page, context } = await otherDevice(browser, baseURL, ledgers, accounts)
  await record(page, '午餐 25 元')
  const card = await panel(page)
  const code = await register(card, name)
  await context.close()
  return code
}

test.describe('没连接', () => {
  test('登录和注册可以切换，输入框能被密码管理器认出，同步码默认收着', async ({ app }) => {
    await cloud(app)
    const card = await panel(app)
    await expect(app.locator('#row-sync')).toContainText('账号和同步')
    await expect(card.getByRole('heading', { name: '账号和同步' })).toBeVisible()

    await expect(card.getByRole('radio', { name: '登录' })).toBeChecked()
    await expect(card.locator('#account-name')).toHaveAttribute('autocomplete', 'username')
    await expect(card.locator('#account-password')).toHaveAttribute('autocomplete', 'current-password')
    await expect(card.locator('#account-setup')).toHaveCount(0)
    await expect(card.getByRole('radio', { name: '这是第一台设备' })).toBeHidden()

    await card.getByRole('radio', { name: '注册' }).check()
    await expect(card.locator('#account-password')).toHaveAttribute('autocomplete', 'new-password')
    await expect(card.locator('#account-again')).toHaveAttribute('autocomplete', 'new-password')
    await expect(card.locator('#account-setup')).toBeVisible()

    await openSyncCode(card)
    await expect(card.getByRole('radio', { name: '这是第一台设备' })).toBeVisible()
    await card.getByRole('radio', { name: '另一台已经开了' }).check()
    await expect(card.getByRole('button', { name: '相机扫码' })).toBeVisible()
  })
})

test.describe('注册', () => {
  test('进行中不能重复点，成功后停在恢复码这一步，存好了才离开', async ({ app }) => {
    const { account } = await cloud(app)
    const card = await panel(app)
    await fillRegister(card, 'xiaoming')
    await card.locator('#account-again').fill(PASSWORD + 'x')
    await card.getByRole('button', { name: '注册', exact: true }).click()
    await expect(card.getByRole('alert')).toContainText('两遍密码不一样')
    expect(account.state.registers).toBe(0)

    await card.locator('#account-again').fill(PASSWORD)
    let release = () => {}
    account.state.hold = new Promise<void>((resolve) => { release = resolve })
    const submit = card.getByRole('button', { name: /^注册(中…)?$/ })
    await submit.click()
    await expect(submit).toHaveText('注册中…')
    await expect(submit).toBeDisabled()
    await expect(submit).toHaveAttribute('aria-busy', 'true')
    await submit.click({ force: true })
    await card.locator('#account-again').press('Enter')
    release()

    await expect(card).toContainText('密码和恢复码都丢了，云端那份就打不开')
    expect(account.state.registers).toBe(1)
    const code = (await card.locator('.code').innerText()).trim()
    expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/)
    await card.getByRole('button', { name: '二维码' }).click()
    await expect(card.getByRole('img', { name: '恢复码二维码' })).toBeVisible()

    // 切到别的设置项再回来，没点「我已经存好」就还在这一步
    await go(app, 'settings', 'lock')
    await panel(app)
    await expect(card.locator('.code')).toHaveText(code)
    await card.getByRole('button', { name: '我已经存好' }).click()

    await expect(card.locator('.who')).toHaveText('xiaoming')
    await expect(card.getByRole('button', { name: '立即同步' })).toBeVisible()
    await expect(card.locator('.code')).toHaveCount(0)
    await card.getByRole('button', { name: '显示' }).click()
    await expect(card.locator('.code')).toHaveText(code)
    await expect(card).toContainText('账号会一起删掉')

    await card.getByRole('button', { name: '退出' }).click()
    await app.getByRole('dialog', { name: '退出账号？' }).getByRole('button', { name: '仅退出（保留本机）' }).click()
    await expect(card.getByRole('radio', { name: '登录' })).toBeChecked()
    await expect(card.locator('#account-password')).toHaveValue('')
  })

  test('账本建好、账号没建成：提示同步已开好，只改用户名重试', async ({ app }) => {
    const { account } = await cloud(app)
    account.accounts.set('xiaoming', { ledger: 'Bearer someone-else', authKey: '', wrappedCode: '' })
    // 名字归另一本还在的账本所有
    await app.route('**/api/account/register', async (route) => {
      const { username } = route.request().postDataJSON() as { username: string }
      return username === 'xiaoming' ? route.fulfill({ status: 409, json: { error: 'username_taken' } }) : route.fallback()
    })
    const card = await panel(app)
    await fillRegister(card, 'xiaoming')
    await card.getByRole('button', { name: '注册', exact: true }).click()

    await expect(card.getByRole('alert')).toContainText('同步已经开好，账号还没建成')
    await expect(card.getByRole('alert')).toContainText('这个用户名有人用了')
    await expect(card.getByRole('heading', { name: '给这本账设用户名和密码' })).toBeVisible()
    await expect(card.locator('#account-setup')).toHaveCount(0)
    await expect(card.locator('#account-password')).toHaveValue(PASSWORD)
    await expect(card.getByRole('button', { name: '立即同步' })).toBeVisible()

    await card.locator('#account-name').fill('xiaohong')
    await card.getByRole('button', { name: '设置账号' }).click()
    await expect(card.getByRole('button', { name: '我已经存好' })).toBeVisible()
    await expect(card).toContainText('xiaohong')
  })
})

test('已经在同步、还没账号：最上面请他设账号，原有操作都在', async ({ app }) => {
  const { account } = await cloud(app)
  const card = await panel(app)
  await openSyncCode(card)
  await card.getByLabel('开启口令').fill('demo-setup')
  await card.getByRole('button', { name: '生成同步码并开启' }).click()

  await expect(card.locator('.body .card').first()).toContainText('给这本账设用户名和密码')
  await expect(card.locator('#account-setup')).toHaveCount(0)
  await expect(card.getByRole('radio', { name: '登录' })).toHaveCount(0)
  for (const name of ['立即同步', '显示', '复制', '二维码', '断开', '删除…']) await expect(card.getByRole('button', { name, exact: true })).toBeVisible()

  await card.locator('#account-name').fill('owner')
  await card.locator('#account-password').fill(PASSWORD)
  await card.locator('#account-again').fill(PASSWORD)
  await card.getByRole('button', { name: '设置账号' }).click()
  await card.getByRole('button', { name: '我已经存好' }).click()
  await expect(card.locator('.who')).toHaveText('owner')
  await expect(card.getByRole('heading', { name: '给这本账设用户名和密码' })).toHaveCount(0)
  expect(account.accounts.has('owner')).toBe(true)
})

test.describe('登录', () => {
  test('本地预览没有接口时指明入口，内部错误只显示诊断码', async ({ app }) => {
    const card = await panel(app)
    await login(card, 'xiaoming')
    await expect(card.getByRole('alert')).toContainText('线上地址或正式安装包')
    await app.route('**/api/account/login', route => route.fulfill({
      status: 500, json: { error: 'internal_error', message: 'private' }
    }))
    await login(card, 'xiaoming')
    await expect(card.getByRole('alert')).toHaveText('服务器出错了，过几分钟再试。（HTTP 500 internal_error）')
  })

  test('新设备登录能看到账目；删除云端账本时账号一起删', async ({ app, browser, baseURL }) => {
    const { ledger, account } = await cloud(app)
    await seedAccount(browser, baseURL!, ledger.store, account.accounts, 'xiaoming')
    const card = await panel(app)

    await login(card, 'xiaoming', 'wrong-password-123')
    await expect(card.getByRole('alert')).toContainText('用户名或密码不对')
    await login(card, 'xiaoming')
    await expect(card.locator('.who')).toHaveText('xiaoming')
    await expect(app.locator('.toast')).toContainText('已登录')
    await expect(app.locator('#row-reset')).toContainText('1 笔账')

    await card.getByRole('button', { name: '删除…' }).click()
    const drawer = app.getByRole('dialog')
    await expect(drawer).toContainText('账号')
    await drawer.getByRole('button', { name: '确认删除' }).click()
    await expect(card.getByRole('radio', { name: '登录' })).toBeChecked()
    expect(ledger.store.size).toBe(0)
    await expect(app.locator('#row-reset')).toContainText('1 笔账')
    await login(card, 'xiaoming')
    await expect(card.getByRole('alert')).toContainText('用户名或密码不对')
  })

  test('忘记密码：恢复码不对会说明，对了就换密码并登录', async ({ app, browser, baseURL }) => {
    const { ledger, account } = await cloud(app)
    const code = await seedAccount(browser, baseURL!, ledger.store, account.accounts, 'xiaoming')
    const card = await panel(app)
    await card.getByRole('button', { name: '忘记密码' }).click()
    await expect(card.locator('#account-password')).toHaveAttribute('autocomplete', 'new-password')
    await card.locator('#account-name').fill('xiaoming')
    await card.locator('#account-password').fill(NEW_PASSWORD)
    await card.locator('#account-again').fill(NEW_PASSWORD)

    await card.locator('#account-recovery').fill('A'.repeat(43))
    await card.getByRole('button', { name: '重设并登录' }).click()
    await expect(card.getByRole('alert')).toContainText('用户名和恢复码对不上')

    await card.locator('#account-recovery').fill(code)
    await card.getByRole('button', { name: '重设并登录' }).click()
    await expect(card.locator('.who')).toHaveText('xiaoming')
    await expect(app.locator('#row-reset')).toContainText('1 笔账')

    await card.getByRole('button', { name: '退出' }).click()
    await app.getByRole('dialog', { name: '退出账号？' }).getByRole('button', { name: '仅退出（保留本机）' }).click()
    await login(card, 'xiaoming')
    await expect(card.getByRole('alert')).toContainText('用户名或密码不对')
    await login(card, 'xiaoming', NEW_PASSWORD)
    await expect(card.locator('.who')).toHaveText('xiaoming')
  })

  test('锁定时说清还要等几分钟', async ({ app }) => {
    const { account } = await cloud(app)
    account.state.lockedSeconds = 830
    const card = await panel(app)
    await login(card, 'xiaoming')
    await expect(card.getByRole('alert')).toContainText('还要等 14 分钟')
    await expect(card.getByRole('button', { name: '登录', exact: true })).toBeEnabled()
  })
})

test.describe('两份账', () => {
  test('没连过云端的账可以合并进账号', async ({ app, browser, baseURL }) => {
    const { ledger, account } = await cloud(app)
    await seedAccount(browser, baseURL!, ledger.store, account.accounts, 'xiaoming')
    await record(app, '咖啡 18 元')
    const card = await panel(app)
    await login(card, 'xiaoming')
    await expect(card.getByRole('heading', { name: '这台设备上有另一份账' })).toBeVisible()
    await expect(app.locator('#row-sync')).toContainText('没开')
    await card.getByRole('button', { name: '合并', exact: true }).click()
    await expect(card.locator('.who')).toHaveText('xiaoming')
    await expect(app.locator('#row-reset')).toContainText('2 笔账')
  })

  test('替换要再确认一次，先给导出 ZIP；取消什么都不改', async ({ app, browser, baseURL }) => {
    const { ledger, account } = await cloud(app)
    await seedAccount(browser, baseURL!, ledger.store, account.accounts, 'xiaoming')
    const uploaded = [...ledger.store.values()].map((entry) => entry.revision)
    await record(app, '咖啡 18 元')
    await app.fill('#cin', '还没记下的草稿 9 元')
    const card = await panel(app)
    const before = (await app.locator('#row-reset').textContent())!

    await login(card, 'xiaoming')
    await card.getByRole('button', { name: '用云端的替换这台' }).click()
    await expect(card).toContainText('只在这台的照片和还没记下的草稿会没掉')
    const [download] = await Promise.all([app.waitForEvent('download'), card.getByRole('button', { name: '导出 ZIP' }).click()])
    expect(download.suggestedFilename()).toMatch(/\.zip$/)
    expect(readFileSync(await download.path()).subarray(0, 2).toString()).toBe('PK')
    await card.getByRole('button', { name: '返回' }).click()
    await card.getByRole('button', { name: '取消' }).click()

    await expect(card.getByRole('radio', { name: '登录' })).toBeChecked()
    await expect(app.locator('#row-reset')).toHaveText(before)
    await expect(app.locator('#row-sync')).toContainText('没开')
    expect([...ledger.store.values()].map((entry) => entry.revision)).toEqual(uploaded)
    await go(app, 'today')
    await expect(app.locator('#cin')).toHaveValue('还没记下的草稿 9 元')
    await expect(app.locator('.day')).toContainText('咖啡')

    await panel(app)
    await login(card, 'xiaoming')
    await card.getByRole('button', { name: '用云端的替换这台' }).click()
    await card.getByRole('button', { name: '确认替换' }).click()
    await expect(card.locator('.who')).toHaveText('xiaoming')
    await expect(app.locator('#row-reset')).toContainText('1 笔账')
    await go(app, 'today')
    await expect(app.locator('#cin')).toHaveValue('')
    await expect(app.locator('.day')).toContainText('午餐')
    await expect(app.locator('.day')).not.toContainText('咖啡')
  })

  test('本机记的是另一本账时不给合并', async ({ app, browser, baseURL }) => {
    const { ledger, account } = await cloud(app)
    await seedAccount(browser, baseURL!, ledger.store, account.accounts, 'xiaoming')
    await record(app, '咖啡 18 元')
    const card = await panel(app)
    await register(card, 'second')
    await card.getByRole('button', { name: '我已经存好' }).click()
    await card.getByRole('button', { name: '退出' }).click()
    await app.getByRole('dialog', { name: '退出账号？' }).getByRole('button', { name: '仅退出（保留本机）' }).click()

    await login(card, 'xiaoming')
    await expect(card).toContainText('两本不能合并')
    await expect(card.getByRole('button', { name: '合并', exact: true })).toHaveCount(0)
    await expect(card.getByRole('button', { name: '用云端的替换这台' })).toBeVisible()
    await card.getByRole('button', { name: '取消' }).click()
    await expect(app.locator('#row-reset')).toContainText('1 笔账')
  })
})

for (const action of ['清空并撤销', '继续编辑', '入账'] as const) {
  test(`另一页替换账本后，旧页${action}不能污染新账本`, async ({ app, browser, baseURL }) => {
    const { ledger, account } = await cloud(app)
    await seedAccount(browser, baseURL!, ledger.store, account.accounts, 'xiaoming')
    await record(app, '咖啡 18 元')
    // 同一个浏览器的两个标签页共享 IndexedDB，旧页始终停在编辑界面。
    const stale = await app.context().newPage()
    await cloud(stale, ledger.store, account.accounts)
    await stale.clock.install({ time: NOW })
    await stale.goto('/')
    const oldText = action === '入账' ? '旧账本晚饭 78 元' : '旧账本的私人草稿'
    await stale.fill('#cin', oldText)
    const submit = confirm(stale)
    const clear = stale.locator('.composer').getByText('清空草稿', { exact: true })
    await expect(action === '入账' ? submit : clear).toBeVisible()

    const card = await panel(app)
    await login(card, 'xiaoming')
    await card.getByRole('button', { name: '用云端的替换这台' }).click()
    await card.getByRole('button', { name: '确认替换' }).click()
    await expect(card.getByRole('button', { name: '立即同步', exact: true })).toBeVisible()
    await go(app, 'today')
    await expect(app.locator('#cin')).toBeEditable()
    await expect(app.locator('#cin')).toHaveValue('')
    await app.fill('#cin', '新账本的私人草稿')
    await expect(app.locator('#cin')).toHaveValue('新账本的私人草稿')
    // WebKit 的 IndexedDB 落盘较慢，等草稿事务提交后再 reload，避免强刷中止写入。
    await expect.poll(() => app.evaluate(() => new Promise<string>((resolve) => {
      const req = indexedDB.open('folio-db')
      req.onsuccess = () => {
        const tx = req.result.transaction('drafts', 'readonly')
        const get = tx.objectStore('drafts').getAll()
        get.onsuccess = () => {
          const rows = (get.result ?? []) as Array<{ value?: { input?: string } }>
          resolve(rows.find((row) => row.value?.input)?.value?.input ?? '')
          req.result.close()
        }
        get.onerror = () => { resolve(''); req.result.close() }
      }
      req.onerror = () => resolve('')
    }))).toBe('新账本的私人草稿')
    await app.reload()
    await expect(app.locator('#cin')).toHaveValue('新账本的私人草稿')

    // 若旧页面已主动刷新，不要误操作新账本的按钮。
    if (await stale.locator('#cin').inputValue() === oldText) {
      if (action === '入账') {
        await submit.click()
      } else if (action === '继续编辑') {
        await stale.fill('#cin', '旧页继续输入的私人内容')
        await expect(stale.locator('#cin')).not.toHaveValue('旧页继续输入的私人内容')
      } else {
        await clear.click()
        const undo = stale.locator('.toast').getByRole('button', { name: '撤销' })
        if (await undo.isVisible()) await undo.click()
      }
    }
    await expect(stale.locator('#cin')).toHaveValue('新账本的私人草稿')
    await app.reload()
    await expect(app.locator('#cin')).toHaveValue('新账本的私人草稿')
    await expect(app.locator('.day')).not.toContainText('旧账本晚饭')
    await stale.close()
  })
}

test('换账本时本机只有草稿：也要选，且只能替换', async ({ app, browser, baseURL }) => {
  const { ledger, account } = await cloud(app)
  await seedAccount(browser, baseURL!, ledger.store, account.accounts, 'xiaoming')
  const card = await panel(app)
  await register(card, 'second')
  await card.getByRole('button', { name: '我已经存好' }).click()
  await card.getByRole('button', { name: '退出' }).click()
  await app.getByRole('dialog', { name: '退出账号？' }).getByRole('button', { name: '仅退出（保留本机）' }).click()
  await go(app, 'today')
  await app.fill('#cin', '还没记下的草稿 9 元')
  await panel(app)

  await login(card, 'xiaoming')
  await expect(card).toContainText('两本不能合并')
  await expect(card.getByRole('button', { name: '合并', exact: true })).toHaveCount(0)
  await card.getByRole('button', { name: '用云端的替换这台' }).click()
  await card.getByRole('button', { name: '确认替换' }).click()
  // 确认框也会显示用户名，等已连接的面板出现再切走。
  await expect(card.getByRole('button', { name: '立即同步', exact: true })).toBeVisible()
  await expect(card.locator('.who')).toHaveText('xiaoming')
  await go(app, 'today')
  await expect(app.locator('#cin')).toHaveValue('')
})

test('离线查不到用户名时照实说，不当成没登录；连上后补查', async ({ app }) => {
  const { ledger, account } = await cloud(app)
  const card = await panel(app)
  await register(card, 'xiaoming')
  await card.getByRole('button', { name: '我已经存好' }).click()
  await expect(card.locator('.who')).toHaveText('xiaoming')

  ledger.state.offline = true
  account.state.offline = true
  await app.reload()
  await panel(app)
  await expect(card).toContainText('连不上服务器，查不到用户名')
  await expect(card.getByRole('radio', { name: '登录' })).toHaveCount(0)
  await expect(card.getByRole('heading', { name: '给这本账设用户名和密码' })).toHaveCount(0)
  for (const name of ['重试', '立即同步', '退出', '删除…']) await expect(card.getByRole('button', { name, exact: true })).toBeVisible()

  ledger.state.offline = false
  account.state.offline = false
  await card.getByRole('button', { name: '立即同步' }).click()
  await expect(card.locator('.who')).toHaveText('xiaoming')
})

test('断开原同步后另一页生成新同步码，旧页草稿入账不能串入新账本', async ({ app }) => {
  const { ledger, account } = await cloud(app)
  const card = await panel(app)
  await register(card, 'first')
  await card.getByRole('button', { name: '我已经存好' }).click()
  await card.getByRole('button', { name: '退出' }).click()
  await app.getByRole('dialog', { name: '退出账号？' }).getByRole('button', { name: '仅退出（保留本机）' }).click()

  const stale = await app.context().newPage()
  await cloud(stale, ledger.store, account.accounts)
  await stale.clock.install({ time: NOW })
  await stale.goto('/')
  await stale.fill('#cin', '旧账本晚饭 55 元')
  await expect(confirm(stale)).toBeVisible()

  await openSyncCode(card)
  await card.locator('#cloud-setup').fill('demo-setup')
  await card.getByRole('button', { name: '生成同步码并开启' }).click()
  await expect(card.getByRole('button', { name: '立即同步', exact: true })).toBeVisible()
  await go(app, 'today')
  await app.fill('#cin', '新同步码草稿')

  await confirm(stale).click()
  await expect(stale.locator('#cin')).toHaveValue('新同步码草稿')
  await app.reload()
  await expect(app.locator('#cin')).toHaveValue('新同步码草稿')
  await expect(app.locator('.day')).not.toContainText('旧账本晚饭')
  await stale.close()
})

test('另一页替换账本后，旧页已打开的整本清空确认框不能清掉新账本', async ({ app, browser, baseURL }) => {
  const { ledger, account } = await cloud(app)
  await seedAccount(browser, baseURL!, ledger.store, account.accounts, 'xiaoming')

  const stale = await app.context().newPage()
  await cloud(stale, ledger.store, account.accounts)
  await stale.clock.install({ time: NOW })
  await stale.goto('/')
  await stale.getByRole('button', { name: '清空，从零开始' }).click()
  const dialog = stale.getByRole('dialog')
  await expect(dialog).toBeVisible()

  const card = await panel(app)
  await login(card, 'xiaoming')
  await expect(card.getByRole('button', { name: '立即同步', exact: true })).toBeVisible()
  await go(app, 'today')
  await app.fill('#cin', '新账本待写草稿')

  await dialog.getByRole('button', { name: '清空这台' }).click()
  await expect(stale.locator('.toast')).toContainText('账本已在别处更换')
  await app.reload()
  await expect(app.locator('.day')).toContainText('午餐')
  await expect(app.locator('#cin')).toHaveValue('新账本待写草稿')
  await panel(app)
  await expect(card.getByRole('button', { name: '立即同步', exact: true })).toBeVisible()
  await stale.close()
})

test('另一页替换账本后，旧锁屏停在忘 PIN 最终确认不得清掉新账本', async ({ app, browser, baseURL }) => {
  const { ledger, account } = await cloud(app)
  await seedAccount(browser, baseURL!, ledger.store, account.accounts, 'xiaoming')
  await go(app, 'settings', 'lock')
  await app.locator('#pin').fill('2468')
  await app.getByLabel('再输一次 PIN').fill('2468')
  await app.getByRole('button', { name: '保存 PIN' }).click()
  await expect(app.locator('.toast')).toContainText('隐私锁已设好')

  const stale = await app.context().newPage()
  await cloud(stale, ledger.store, account.accounts)
  await stale.clock.install({ time: NOW })
  await stale.goto('/')
  const lock = stale.locator('.lock')
  await expect(lock).toBeVisible()
  await lock.getByRole('button', { name: '忘了 PIN' }).click()
  await lock.getByRole('button', { name: '清掉这台的账本' }).click()
  await expect(lock.getByRole('button', { name: '确认清掉' })).toBeVisible()

  const card = await panel(app)
  await login(card, 'xiaoming')
  await expect(card.getByRole('button', { name: '立即同步', exact: true })).toBeVisible()
  await go(app, 'today')
  await app.fill('#cin', '新账本锁屏草稿')

  await lock.getByRole('button', { name: '确认清掉' }).click()
  await expect(stale.locator('.lock')).toBeVisible()
  await app.reload()
  await app.locator('.lock input').fill('2468')
  await app.getByRole('button', { name: '解锁' }).click()
  await expect(app.locator('.day')).toContainText('午餐')
  await expect(app.locator('#cin')).toHaveValue('新账本锁屏草稿')
  await panel(app)
  await expect(card.getByRole('button', { name: '立即同步', exact: true })).toBeVisible()
  await stale.close()
})

test('纯本机首开同步后旧清空框不能清掉新连接，断开后旧全清框不能假报成功', async ({ app }) => {
  const { ledger, account } = await cloud(app)
  await record(app, '首开前本机账 33 元')

  const stale = await app.context().newPage()
  await cloud(stale, ledger.store, account.accounts)
  await stale.clock.install({ time: NOW })
  await stale.goto('/')
  await go(stale, 'settings', 'reset')
  await stale.getByRole('button', { name: '清空这台…' }).click()
  await expect(stale.getByRole('dialog')).toBeVisible()

  const card = await panel(app)
  await openSyncCode(card)
  await card.locator('#cloud-setup').fill('demo-setup')
  await card.getByRole('button', { name: '生成同步码并开启' }).click()
  await expect(card.getByRole('button', { name: '立即同步', exact: true })).toBeVisible()

  await stale.getByRole('dialog').getByRole('button', { name: '清空这台' }).click()
  await expect(stale.locator('.toast')).toContainText('账本已在别处更换')
  await panel(app)
  await expect(card.getByRole('button', { name: '立即同步', exact: true })).toBeVisible()

  // 再测另一页断开后旧页点击「全部清空」确认框：
  await stale.reload()
  await go(stale, 'settings', 'reset')
  await stale.getByRole('button', { name: '全部清空…' }).click()
  await expect(stale.getByRole('dialog')).toBeVisible()

  await card.getByRole('button', { name: '断开', exact: true }).click()
  await app.getByRole('dialog', { name: '断开同步？' }).getByRole('button', { name: '仅断开（保留本机）' }).click()
  await expect(card.getByRole('button', { name: '立即同步', exact: true })).toHaveCount(0)

  await stale.getByRole('dialog').getByRole('button', { name: '全部清空' }).click()
  await expect(stale.locator('.toast')).toContainText('账本已在别处更换')
  await expect(stale.locator('.toast')).not.toContainText('本地已清空')
  await go(app, 'today')
  await expect(app.locator('.day')).toContainText('首开前本机账')
  await stale.close()
})

test('另一页替换账本后，旧清空确认框点击先导出 ZIP 必须拒绝而不下载新账本', async ({ app, browser, baseURL }) => {
  const { ledger, account } = await cloud(app)
  await seedAccount(browser, baseURL!, ledger.store, account.accounts, 'xiaoming')

  const stale = await app.context().newPage()
  await cloud(stale, ledger.store, account.accounts)
  await stale.clock.install({ time: NOW })
  await stale.goto('/')
  await stale.getByRole('button', { name: '清空，从零开始' }).click()
  const dialog = stale.getByRole('dialog')
  await expect(dialog).toBeVisible()

  const card = await panel(app)
  await login(card, 'xiaoming')
  await expect(card.getByRole('button', { name: '立即同步', exact: true })).toBeVisible()

  let downloaded = false
  stale.on('download', () => { downloaded = true })
  await dialog.getByRole('button', { name: '先导出 ZIP' }).click()
  await expect(stale.locator('.toast')).toContainText('账本已在别处更换')
  expect(downloaded).toBe(false)
  await stale.close()
})

test('账号选择导出被拒后清除旧 choice，切页回来不会沿用新代次导出', async ({ app, browser, baseURL }) => {
  const { ledger, account } = await cloud(app)
  await seedAccount(browser, baseURL!, ledger.store, account.accounts, 'xiaoming')
  await record(app, '原账本记账 19 元')

  const stale = await app.context().newPage()
  await cloud(stale, ledger.store, account.accounts)
  await stale.clock.install({ time: NOW })
  await stale.goto('/')
  const staleCard = await panel(stale)
  await login(staleCard, 'xiaoming')
  await staleCard.getByRole('button', { name: '用云端的替换这台' }).click()
  await expect(staleCard.getByRole('button', { name: '导出 ZIP' })).toBeVisible()

  const card = await panel(app)
  await login(card, 'xiaoming')
  await card.getByRole('button', { name: '用云端的替换这台' }).click()
  await card.getByRole('button', { name: '确认替换' }).click()
  await expect(card.getByRole('button', { name: '立即同步', exact: true })).toBeVisible()

  let downloaded = false
  stale.on('download', () => { downloaded = true })
  await staleCard.getByRole('button', { name: '导出 ZIP' }).click()
  await expect(stale.locator('.toast')).toContainText('账本已在别处更换')
  expect(downloaded).toBe(false)
  await go(stale, 'today')
  await panel(stale)
  await expect(staleCard.getByRole('button', { name: '用云端的替换这台' })).toHaveCount(0)
  await stale.close()
})

test('另一页换账本并关闭 PIN 刷新后，旧删除云端确认框点击先导出 ZIP 仍被拒绝', async ({ app, browser, baseURL }) => {
  const { ledger, account } = await cloud(app)
  await seedAccount(browser, baseURL!, ledger.store, account.accounts, 'xiaoming')
  await record(app, '原号流水 15 元')
  await go(app, 'settings', 'lock')
  await app.locator('#pin').fill('2468')
  await app.getByLabel('再输一次 PIN').fill('2468')
  await app.getByRole('button', { name: '保存 PIN' }).click()
  await expect(app.locator('.toast')).toContainText('隐私锁已设好')
  const card = await panel(app)
  await register(card, 'first')
  await card.getByRole('button', { name: '我已经存好' }).click()

  const stale = await app.context().newPage()
  await cloud(stale, ledger.store, account.accounts)
  await stale.clock.install({ time: NOW })
  await stale.goto('/')
  await stale.locator('.lock input').fill('2468')
  await stale.getByRole('button', { name: '解锁' }).click()
  const staleCard = await panel(stale)
  await staleCard.getByRole('button', { name: '删除…' }).click()
  const dialog = stale.getByRole('dialog')
  await expect(dialog).toBeVisible()

  // 另一页退出后替换成 xiaoming 并关闭 PIN（触发 off 广播让旧页刷新 snapshot 但保留原抽屉）。
  await card.getByRole('button', { name: '退出' }).click()
  await app.getByRole('dialog', { name: '退出账号？' }).getByRole('button', { name: '仅退出（保留本机）' }).click()
  await login(card, 'xiaoming')
  await card.getByRole('button', { name: '用云端的替换这台' }).click()
  await card.getByRole('button', { name: '确认替换' }).click()
  await expect(card.getByRole('button', { name: '立即同步', exact: true })).toBeVisible()
  await go(app, 'settings', 'lock')
  await app.getByLabel('现在的 PIN').fill('2468')
  await app.getByRole('button', { name: '关闭隐私锁' }).click()
  await expect(app.locator('.toast')).toContainText('隐私锁已关掉')

  let downloaded = false
  stale.on('download', () => { downloaded = true })
  await dialog.getByRole('button', { name: '先导出 ZIP' }).click()
  await expect(stale.locator('.toast')).toContainText('账本已在别处更换')
  expect(downloaded).toBe(false)
  await stale.close()
})
