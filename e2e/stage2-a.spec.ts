import type { Page } from '@playwright/test'
import { confirm, expect, go, mockCloudLedger, openSyncCode, record, test, undo } from './app'

/** 直接读库，核对写进去的到底是什么。 */
const rows = <T>(page: Page, store: string) => page.evaluate(async (name) => {
  const db = await new Promise<IDBDatabase>((resolve) => { const open = indexedDB.open('folio-db'); open.onsuccess = () => resolve(open.result) })
  const all = db.transaction(name).objectStore(name).getAll()
  await new Promise((resolve) => { all.onsuccess = resolve })
  db.close()
  return all.result
}, store) as Promise<T[]>

interface Tx { note: string; type: string; categoryId: string; accountId: string; targetAccountId?: string; worthy: boolean; date: string; amountCents: number; deletedAt: number | null }
const bills = async (page: Page, note: string) => (await rows<Tx>(page, 'transactions')).filter((item) => !item.deletedAt && item.note === note)

const manualMode = async (page: Page) => {
  await page.getByRole('button', { name: '逐项填' }).click()
  await page.locator('.manual').getByLabel('类型').selectOption('transfer')
}
const save = (page: Page) => page.locator('.composer .bar .btn.pri').click()

test.describe('A3 逐项填转账', () => {
  test('两个账户默认不同，没有分类和值得；入账不算支出，能撤销', async ({ app }) => {
    const spent = await app.locator('.day .spent').innerText()
    await manualMode(app)
    const form = app.locator('.manual')
    await expect(form.getByLabel('分类')).toHaveCount(0)
    await expect(form.getByText('值得的花费')).toHaveCount(0)
    const from = form.getByLabel('转出账户')
    const to = form.getByLabel('转入账户')
    await expect(from).toHaveValue('微信')
    await expect(to).not.toHaveValue('微信')
    // 转入列表里没有转出的那个，选不出两头相同
    await expect(to.locator('option', { hasText: '微信' })).toHaveCount(0)
    const first = await to.inputValue()
    await from.selectOption(first)
    await expect(to).not.toHaveValue(first)

    await from.selectOption('微信')
    await to.selectOption('支付宝')
    await form.getByLabel('金额').fill('88.5')
    await form.getByLabel('备注').fill('挪点生活费')
    await save(app)
    await expect(app.locator('.toast')).toContainText('记下了 1 笔账')
    await expect(app.locator('.day .tx', { hasText: '挪点生活费' })).toContainText('88.5')
    await expect(app.locator('.day .spent')).toHaveText(spent)
    const accounts = await rows<{ id: string; name: string }>(app, 'accounts')
    const id = (name: string) => accounts.find((item) => item.name === name)!.id
    const categories = await rows<{ id: string; name: string }>(app, 'categories')
    expect(await bills(app, '挪点生活费')).toEqual([expect.objectContaining({ type: 'transfer', amountCents: 8850, accountId: id('微信'), targetAccountId: id('支付宝'), categoryId: categories.find((item) => item.name === '内部转账')!.id, worthy: false })])
    await undo(app)
    await expect(app.locator('.day .tx', { hasText: '挪点生活费' })).toHaveCount(0)
  })

  test('草稿刷新后还在；翻到前一天补记，记到那一天', async ({ app }) => {
    await app.getByRole('button', { name: '前一天' }).click()
    await manualMode(app)
    await app.locator('.manual').getByLabel('金额').fill('12')
    await app.locator('.manual').getByLabel('转入账户').selectOption('现金')
    await app.reload()
    await app.getByRole('button', { name: '前一天' }).click()
    const form = app.locator('.manual')
    await expect(form.getByLabel('类型')).toHaveValue('transfer')
    await expect(form.getByLabel('金额')).toHaveValue('12')
    await expect(form.getByLabel('转入账户')).toHaveValue('现金')
    await save(app)
    await expect(app.locator('.toast')).toContainText('记下了 1 笔账')
    expect(await bills(app, '账户间转账')).toEqual([expect.objectContaining({ date: '2026-12-19', type: 'transfer', amountCents: 1200 })])
  })

  test('旧版本存下的草稿没有转入账户，照样打开和转账', async ({ app }) => {
    await app.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve) => { const open = indexedDB.open('folio-db'); open.onsuccess = () => resolve(open.result) })
      const tx = db.transaction('drafts', 'readwrite')
      tx.objectStore('drafts').put({ key: 'today:2026-12-20', value: { date: '2026-12-20', mode: 'manual', input: '', draft: null, photos: [], manual: { type: 'expense', amount: '7', category: '', account: '', note: '旧草稿', worthy: true } } })
      await new Promise((resolve) => { tx.oncomplete = resolve })
      db.close()
    })
    await app.reload()
    const form = app.locator('.manual')
    await expect(form.getByLabel('备注')).toHaveValue('旧草稿')
    await form.getByLabel('类型').selectOption('transfer')
    await expect(form.getByLabel('转入账户')).not.toHaveValue('')
    await save(app)
    await expect(app.locator('.toast')).toContainText('记下了 1 笔账')
    expect(await bills(app, '旧草稿')).toEqual([expect.objectContaining({ type: 'transfer', worthy: false })])
  })

  test('只有一个账户时说明要先加账户，不会记下', async ({ app }) => {
    await app.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve) => { const open = indexedDB.open('folio-db'); open.onsuccess = () => resolve(open.result) })
      const tx = db.transaction('accounts', 'readwrite')
      const store = tx.objectStore('accounts')
      const all = store.getAll()
      all.onsuccess = () => { for (const item of all.result) if (item.name !== '微信') store.put({ ...item, deletedAt: Date.now() }) }
      await new Promise((resolve) => { tx.oncomplete = resolve })
      db.close()
    })
    await app.reload()
    await manualMode(app)
    const form = app.locator('.manual')
    await expect(form).toContainText('先去加账户')
    await expect(form.getByLabel('转入账户')).toHaveCount(0)
    await form.getByLabel('金额').fill('5')
    await save(app)
    await expect(app.locator('.toast')).toContainText('先去加账户')
    expect((await rows<Tx>(app, 'transactions')).filter((item) => !item.deletedAt && item.amountCents === 500)).toEqual([])
    await form.getByRole('button', { name: '去加账户' }).click()
    await expect(app.locator('#set-accounts')).toBeVisible()
  })
})

/** 商品、交易对方拼成备注。 */
const csv = (lines: Array<[string, string, string]>) => ({
  name: 'wechat.csv', mimeType: 'text/csv',
  buffer: Buffer.from(['交易时间,收/支,金额,商品,交易单号', ...lines.map(([note, type, amount], index) => `2026-12-01 ${String(index % 24).padStart(2, '0')}:${String(index % 60).padStart(2, '0')},${type},${amount},${note},N${index}-${note}`)].join('\n'))
})
const CUPS: Array<[string, string, string]> = [['楼下小店', '支出', '11'], ['楼下小店', '支出', '12'], ['楼下小店', '支出', '13'], ['独一份', '支出', '14'], ['零钱提现', '支出', '15']]

test.describe('A4 导入预览改分类', () => {
  const open = async (app: Page) => {
    await go(app, 'settings', 'import')
    const card = app.locator('#set-import')
    return { card, pick: (file: ReturnType<typeof csv>) => card.locator('input[type=file]').setInputFiles(file), selects: card.locator('.preview select'), namesakes: card.getByRole('button', { name: /^同名的/ }) }
  }
  const categoryId = async (app: Page, name: string) => (await rows<{ id: string; name: string }>(app, 'categories')).find((item) => item.name === name)!.id

  test('改一笔、同名一起改，写进去的就是改后的分类', async ({ app }) => {
    const { card, pick, selects, namesakes } = await open(app)
    await pick(csv(CUPS))
    await expect(card).toContainText('新增 5 笔')
    // 转账那一笔没有分类可选
    await expect(selects).toHaveCount(4)
    await expect(namesakes).toHaveCount(0)
    await card.getByLabel('独一份的分类').selectOption({ label: '学习成长' })
    await expect(namesakes).toHaveCount(0)
    await card.getByLabel('楼下小店的分类').first().selectOption({ label: '餐饮' })
    await expect(namesakes).toHaveText('同名的 2 笔一起改')
    await namesakes.click()
    await expect(namesakes).toHaveCount(0)
    for (let index = 0; index < 3; index += 1) await expect(card.getByLabel('楼下小店的分类').nth(index)).toHaveValue(await categoryId(app, '餐饮'))
    await card.getByRole('button', { name: '确认导入' }).click()
    await expect(app.locator('.toast')).toContainText('导入了 5 笔')
    const food = await categoryId(app, '餐饮')
    expect((await bills(app, '楼下小店')).map((item) => item.categoryId)).toEqual([food, food, food])
    expect((await bills(app, '独一份'))[0].categoryId).toBe(await categoryId(app, '学习成长'))
  })

  test('取消或换文件后，改过的分类清掉', async ({ app }) => {
    const { card, pick, selects, namesakes } = await open(app)
    await pick(csv(CUPS))
    const original = await selects.first().inputValue()
    await selects.first().selectOption({ label: '学习成长' })
    await expect(namesakes).toHaveCount(1)
    await card.getByRole('button', { name: '取消' }).click()
    await pick(csv(CUPS))
    await expect(selects.first()).toHaveValue(original)
    await expect(namesakes).toHaveCount(0)
    await selects.first().selectOption({ label: '学习成长' })
    await pick(csv(CUPS.slice(0, 2)))
    await expect(card).toContainText('新增 2 笔')
    await expect(selects.first()).toHaveValue(original)
    await expect(namesakes).toHaveCount(0)
  })

  test('超过 200 笔可以接着往下列，后面的也改得到', async ({ app, browserName }) => {
    test.slow(browserName === 'webkit')
    const { card, pick, selects } = await open(app)
    await pick(csv(Array.from({ length: 230 }, (_, index) => [`第${index + 1}单`, '支出', '3'])))
    await expect(selects).toHaveCount(200)
    await expect(card).toContainText('还有 30 笔没有列出')
    await card.getByRole('button', { name: '再列 30 笔' }).click()
    await expect(selects).toHaveCount(230)
    await expect(card.getByRole('button', { name: /^再列/ })).toHaveCount(0)
    await card.getByLabel('第230单的分类').selectOption({ label: '学习成长' })
    await card.getByRole('button', { name: '确认导入' }).click()
    // Playwright 的 WebKit 在 Windows 上每次读写数据库约 16 毫秒，230 笔要七八秒
    await expect(app.locator('.toast')).toContainText('导入了 230 笔', { timeout: 20_000 })
    expect((await bills(app, '第230单'))[0].categoryId).toBe(await categoryId(app, '学习成长'))
  })
})

const setPin = async (page: Page, pin: string, current?: string) => {
  if (current) await page.locator('#pin-now').fill(current)
  await page.locator('#pin').fill(pin)
  await page.getByLabel('再输一次 PIN').fill(pin)
  await page.getByRole('button', { name: '保存 PIN' }).click()
}
const hide = (page: Page) => page.evaluate(() => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
  document.dispatchEvent(new Event('visibilitychange'))
  Reflect.deleteProperty(document, 'visibilityState')
})
const close = async (page: Page, pin: string) => {
  await page.locator('#pin-now').fill(pin)
  await page.getByRole('button', { name: '关闭隐私锁' }).click()
}

test.describe('A5 关闭隐私锁', () => {
  test('更换和关闭都要先输对现在的 PIN，错了不清空新 PIN', async ({ app }) => {
    await go(app, 'settings', 'lock')
    await expect(app.locator('#pin-now')).toHaveCount(0)
    await expect(app.getByRole('button', { name: '关闭隐私锁' })).toHaveCount(0)
    await setPin(app, '1234')
    await expect(app.locator('.toast')).toContainText('隐私锁已设好')

    await setPin(app, '5678', '0000')
    await expect(app.locator('.toast')).toContainText('现在的 PIN 不对')
    await expect(app.locator('#pin')).toHaveValue('5678')
    await expect(app.locator('#pin-again')).toHaveValue('5678')
    await close(app, '0000')
    // 上一次的错误提示可能仍在，等这次校验清空旧 PIN。
    await expect(app.locator('#pin-now')).toHaveValue('')
    await expect(app.locator('.toast')).toContainText('现在的 PIN 不对')
    await expect(app.locator('#pin')).toHaveValue('5678')
    await expect(app.locator('#row-lock')).toContainText('开着')

    // 只补上对的旧 PIN 就能存下刚才填好的新 PIN
    await app.locator('#pin-now').fill('1234')
    await app.getByRole('button', { name: '保存 PIN' }).click()
    await expect(app.locator('.toast')).toContainText('隐私锁已设好')
    await close(app, '1234')
    await expect(app.locator('.toast')).toContainText('现在的 PIN 不对')
    await close(app, '5678')
    await expect(app.locator('.toast')).toContainText('隐私锁已关掉')
    await expect(app.locator('.toast button')).toHaveCount(0)
    await expect(app.locator('#row-lock')).toContainText('没开')
    await expect(app.locator('#pin-now')).toHaveCount(0)
    await expect(app.getByRole('button', { name: '立即上锁' })).toBeDisabled()
    await app.reload()
    await expect(app.locator('#set-lock')).toBeVisible()
    await expect(app.locator('.lock')).toHaveCount(0)
  })

  test('关掉后别的标签页不再上锁，正锁着的那页也放开', async ({ app }) => {
    const other = await app.context().newPage()
    await other.goto('/')
    await go(other, 'settings', 'lock')
    await setPin(other, '1357')
    await expect(app.locator('.lock')).toBeVisible()
    await close(other, '1357')
    await expect(other.locator('.toast')).toContainText('隐私锁已关掉')
    await expect(app.locator('.lock')).toHaveCount(0)
    await expect(app.locator('#cin')).toBeVisible()
    await hide(app)
    await expect(app.locator('.lock')).toHaveCount(0)
    await app.reload()
    await expect(app.locator('#cin')).toBeVisible()
    await expect(app.locator('.lock')).toHaveCount(0)
    await other.close()
  })

  test('清空后再关锁，点提示条撤销找回账本，旧 PIN 不回来', async ({ app }) => {
    await record(app, '原账单午饭 56 元')
    await go(app, 'settings', 'lock')
    await setPin(app, '1357')
    await expect(app.locator('.toast')).toContainText('隐私锁已设好')
    const other = await app.context().newPage()
    await other.goto('/')
    await other.locator('.lock input').fill('1357')
    await other.getByRole('button', { name: '解锁' }).click()
    await go(other, 'settings', 'lock')
    await go(app, 'settings', 'reset')
    await app.getByRole('button', { name: '清空这台…' }).click()
    await app.getByRole('dialog').getByRole('button', { name: '清空这台' }).click()
    await expect(app.locator('.toast')).toContainText('已经清空')
    await close(other, '1357')
    await expect(other.locator('.toast')).toContainText('隐私锁已关掉')
    await undo(app)
    await expect(app.locator('.toast')).toContainText('已撤销')
    await app.reload()
    await expect(app.locator('#set-reset')).toBeVisible()
    await expect(app.locator('.lock')).toHaveCount(0)
    await go(app, 'today')
    await expect(app.locator('.day')).toContainText('原账单')
    await other.close()
  })
})

test('A7 标签超过 14 个时能展开全部，选中的收起后还在', async ({ app }) => {
  await go(app, 'review')
  const chips = app.locator('.tags button[aria-pressed]')
  await expect(app.locator('.tags button[aria-expanded]')).toHaveCount(0)
  await go(app, 'today')
  await record(app, `和同学去看日落，很开心 ${Array.from({ length: 18 }, (_, index) => `#远方${index + 1}`).join(' ')}`)
  await go(app, 'review')
  // 全部、有意义、有照片，加 14 个标签
  await expect(chips).toHaveCount(17)
  const more = app.locator('.tags button[aria-expanded]')
  const total = Number((await more.innerText()).match(/\d+/)![0])
  expect(total).toBeGreaterThan(14)
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await more.click()
  await expect(chips).toHaveCount(3 + total)
  await expect(more).toHaveText('收起标签')
  await app.locator('.tags').getByRole('button', { name: '#远方18', exact: true }).click()
  await expect(app.locator('.tday')).toHaveCount(1)
  await more.click()
  await expect(chips).toHaveCount(18)
  await expect(app.locator('.tags').getByRole('button', { name: '#远方18', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

test('JSON 备份超过 32 MiB 不恢复，账本不变', async ({ app }) => {
  await go(app, 'settings', 'backup')
  const before = (await app.locator('#row-reset').textContent())!
  const tx = { id: 'big', date: '2026-12-01', time: '', note: '大文件里的账', type: 'expense', amountCents: 100, accountId: 'a', categoryId: 'c', updatedAt: 1 }
  const body = Buffer.from(JSON.stringify({ transactions: [tx] }))
  const sized = (bytes: number) => Buffer.concat([body, Buffer.alloc(bytes - body.length, ' ')])
  const restore = (buffer: Buffer) => app.locator('#set-backup input[type=file]').setInputFiles({ name: 'big.json', mimeType: 'application/json', buffer })
  await restore(sized(32 * 1024 * 1024 + 1))
  await expect(app.locator('.toast')).toContainText('超过解压上限')
  await expect(app.locator('#row-reset')).toHaveText(before)
  await restore(sized(32 * 1024 * 1024))
  await expect(app.locator('.toast')).toContainText('备份已合并')
  expect(await bills(app, '大文件里的账')).toHaveLength(1)
})

test('开着云同步时，备份提醒说清照片只在本机', async ({ app }) => {
  await mockCloudLedger(app)
  await go(app, 'settings', 'sync')
  const card = app.locator('#set-sync')
  await openSyncCode(card)
  await card.getByLabel('开启口令').fill('demo-setup')
  await card.getByRole('button', { name: '生成同步码并开启' }).click()
  await expect(card).toContainText(/已开启云同步|已同步/)
  await go(app, 'today')
  await app.fill('#cin', '午饭 13 元')
  await app.fill('.review input[type=date]', '2026-12-13')
  await app.click('.review .pri')
  await expect(app.locator('.review')).toHaveCount(0)
  await app.getByRole('button', { name: '回到今天' }).click()
  const notice = app.getByLabel('备份提醒')
  await expect(notice).toContainText('照片只在这台设备上')
  await expect(notice).not.toContainText('数据只在这个浏览器里')
})

test('主屏图标：清单和页面都指到 PNG，尺寸对，maskable 主体在安全区内', async ({ app }) => {
  const brand = app.locator('.brand .logo:visible')
  await expect(brand).toHaveAttribute('src', '/icons/rishi.svg')
  await expect(brand).toHaveJSProperty('naturalWidth', 512)
  const manifest = await app.evaluate(async () => (await fetch('/manifest.webmanifest')).json()) as { icons: Array<{ src: string; sizes: string; purpose: string }> }
  const png = manifest.icons.filter((item) => item.src.endsWith('.png'))
  expect(png.map((item) => `${item.sizes} ${item.purpose}`)).toEqual(['192x192 any', '512x512 any', '512x512 maskable'])
  const touch = await app.locator('link[rel="apple-touch-icon"]').getAttribute('href')
  /** 量尺寸、角上的透明度，以及和底色不同的像素离中心最远多少（按边长算）。 */
  const measure = (src: string) => app.evaluate(async (url) => {
    const image = new Image()
    image.src = url
    await image.decode()
    const size = image.naturalWidth
    const pen = Object.assign(document.createElement('canvas'), { width: size, height: image.naturalHeight }).getContext('2d')!
    pen.drawImage(image, 0, 0)
    const { data } = pen.getImageData(0, 0, size, size)
    const bgAt = (Math.floor(size / 2) + 2 * size) * 4
    const bgR = data[bgAt], bgG = data[bgAt + 1], bgB = data[bgAt + 2]
    let reach = 0
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
      const at = (y * size + x) * 4
      const dist = Math.hypot(data[at] - bgR, data[at + 1] - bgG, data[at + 2] - bgB)
      if (data[at + 3] > 128 && dist > 40) reach = Math.max(reach, Math.hypot(x + .5 - size / 2, y + .5 - size / 2) / size)
    }
    return { width: size, height: image.naturalHeight, corner: data[3], reach }
  }, src)
  for (const item of png) {
    const got = await measure(item.src)
    expect(`${got.width}x${got.height}`).toBe(item.sizes)
    expect(got.corner).toBe(item.purpose === 'maskable' ? 255 : 0)
    expect(got.reach).toBeGreaterThan(.2)
    expect(got.reach).toBeLessThan(.4)
  }
  expect(await measure(touch!)).toMatchObject({ width: 180, height: 180, corner: 255 })
})
