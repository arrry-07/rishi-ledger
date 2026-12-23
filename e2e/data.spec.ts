import { strToU8, zipSync } from 'fflate'
import { expect, go, picture, record, test, undo } from './app'

test('清空后撤销和不带图合并后，原图当次仍可读取', async ({ app }) => {
  await app.locator('.composer input[type=file]').setInputFiles(await picture(app, 'teal'))
  await expect(app.locator('.composer .ph img')).toHaveCount(1)
  await record(app, '午饭 13 元')
  const readable = async () => {
    await go(app, 'review')
    const photo = app.locator('.tl .ph img').first()
    await expect(photo).toBeVisible()
    await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  }
  await go(app, 'settings', 'reset')
  await app.getByRole('button', { name: '清空这台…' }).click()
  await app.getByRole('dialog').getByRole('button', { name: '清空这台' }).click()
  await expect(app.locator('.toast')).toContainText('已经清空')
  await undo(app)
  await readable()
  await go(app, 'settings', 'backup')
  await app.locator('#set-backup input[type=file]').setInputFiles({ name: 'old.json', mimeType: 'application/json', buffer: Buffer.from('{"transactions":[]}') })
  await expect(app.locator('.toast')).toContainText('备份已合并')
  await readable()
})

test('另一标签设置或更换 PIN 后，本页立即锁定并使用最新 PIN', async ({ app }) => {
  const other = await app.context().newPage()
  await other.goto('/')
  await go(other, 'settings', 'lock')
  for (const code of ['1357', '2468']) {
    if (code === '2468') await other.locator('#pin-now').fill('1357')
    await other.locator('#pin').fill(code)
    await other.locator('#pin-again').fill(code)
    await other.getByRole('button', { name: '保存 PIN' }).click()
    await expect(other.locator('.toast')).toContainText('隐私锁已设好')
    await expect(app.locator('.lock')).toBeVisible()
    await app.locator('.lock input').fill(code)
    await app.getByRole('button', { name: '解锁' }).click()
    await expect(app.locator('#cin')).toBeVisible()
  }
  await other.getByRole('button', { name: '立即上锁' }).click()
  await expect(app.locator('.lock')).toBeVisible()
  await other.close()
})

for (const action of ['补图', '星标']) {
  test(`记事快捷${action}不会覆盖另一标签刚改的标题`, async ({ app }) => {
    await record(app, '去海边看日出')
    const row = app.locator('.day .jr.fresh')
    await expect(row).toHaveCount(1)
    await app.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const open = indexedDB.open('folio-db')
        open.onsuccess = () => resolve(open.result)
      })
      const tx = db.transaction('journalEntries', 'readwrite')
      const store = tx.objectStore('journalEntries')
      const all = store.getAll()
      all.onsuccess = () => {
        const journal = all.result.find((item) => !item.id.startsWith('demo-'))
        store.put({ ...journal, title: '后来改的标题', updatedAt: Date.now() + 10000 })
      }
      await new Promise<void>((resolve) => { tx.oncomplete = () => resolve() })
      db.close()
    })
    if (action === '补图') {
      await row.locator('input[type=file]').setInputFiles(await picture(app, 'pink'))
      await expect(row.locator('img')).toHaveCount(1)
    } else await row.getByRole('button', { name: /有意义/ }).click()
    await expect(row.locator('.ttl')).toHaveText('后来改的标题')
  })
}

test('ZIP 少图会报告数量，文字账照常恢复，坏账本不写入', async ({ app }) => {
  await go(app, 'settings', 'backup')
  const restore = async (content: string) => {
    const zip = zipSync({ 'ledger.json': strToU8(content) })
    await app.locator('#set-backup input[type=file]').setInputFiles({ name: 'restore.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) })
  }
  const tx = { id: 'legacy', date: '2025-02-29', time: '', note: '旧账', type: 'expense', amountCents: 0, accountId: 'a', categoryId: 'c', updatedAt: 1 }
  const assets = ['one', 'two'].map((id) => ({ id, sha256: id, updatedAt: 1, sizeBytes: 3 }))
  await restore(JSON.stringify({ transactions: [tx], assets }))
  await expect(app.locator('.toast')).toContainText('2 张图片未恢复')
  await expect(app.locator('#row-reset')).toContainText('18 笔账')
  await restore('{')
  await expect(app.locator('.toast')).toContainText('账本没有改动')
  await expect(app.locator('#row-reset')).toContainText('18 笔账')
  // 错误应立即可见，也不能挤掉上一份成功恢复的撤销入口。
  await app.locator('.toast').getByRole('button', { name: '撤销' }).click()
  await expect(app.locator('#row-reset')).toContainText('17 笔账')
})

test('同一 CSV 撤销和撤销整批后均可重导，活动流水仍去重', async ({ app }) => {
  await go(app, 'settings', 'import')
  const card = app.locator('#set-import')
  const pick = () => card.locator('input[type=file]').setInputFiles({
    name: 'wechat.csv', mimeType: 'text/csv', buffer: Buffer.from('交易时间,收/支,金额,交易单号\n2026-12-01,支出,5,A')
  })
  const save = async () => {
    await pick()
    await expect(card).toContainText('新增 1 笔')
    await card.getByRole('button', { name: '确认导入' }).click()
    await expect(app.locator('.toast')).toContainText('导入了 1 笔')
    await expect(card.getByRole('button', { name: '撤销这一批' })).toHaveCount(1)
  }
  await save()
  await undo(app)
  await expect(app.locator('#row-reset')).toContainText('17 笔账')
  await save()
  await card.getByRole('button', { name: '撤销这一批' }).click()
  await expect(app.locator('#row-reset')).toContainText('17 笔账')
  await save()
  await pick()
  await expect(card).toContainText('新增 0 笔，重复 1 笔')
})

test('另一标签首次设锁时即使账本刷新失败也保持锁屏，重试可解锁', async ({ app }) => {
  const other = await app.context().newPage()
  await other.goto('/')
  await go(other, 'settings', 'lock')
  await app.evaluate(() => {
    const read = IDBObjectStore.prototype.getAll
    IDBObjectStore.prototype.getAll = function (...args) {
      if (this.name === 'transactions') {
        IDBObjectStore.prototype.getAll = read
        throw new DOMException('模拟账本读取失败', 'UnknownError')
      }
      return read.apply(this, args)
    }
  })
  await other.locator('#pin').fill('1357')
  await other.locator('#pin-again').fill('1357')
  await other.getByRole('button', { name: '保存 PIN' }).click()
  await expect(other.locator('.toast')).toContainText('隐私锁已设好')
  await expect(app.locator('.lock')).toBeVisible()
  await expect(app.locator('#cin')).toBeHidden()
  await expect(app.locator('.lock')).toContainText('读取失败')
  await app.locator('.lock input').fill('1357')
  await app.getByRole('button', { name: '解锁' }).click()
  await expect(app.locator('#cin')).toBeVisible()
  await other.close()
})

test('解锁校验途中另一标签再次上锁，旧校验结果不能解锁', async ({ app }) => {
  const other = await app.context().newPage()
  await other.goto('/')
  await go(other, 'settings', 'lock')
  await other.locator('#pin').fill('1357')
  await other.locator('#pin-again').fill('1357')
  await other.getByRole('button', { name: '保存 PIN' }).click()
  await expect(app.locator('.lock')).toBeVisible()
  await app.evaluate(() => {
    const derive = crypto.subtle.deriveBits.bind(crypto.subtle)
    crypto.subtle.deriveBits = async (...args) => {
      await new Promise<void>((resume) => Object.assign(window, { finishCheck: resume }))
      return derive(...args)
    }
  })
  await app.locator('.lock input').fill('1357')
  await app.getByRole('button', { name: '解锁' }).click()
  await app.waitForFunction(() => 'finishCheck' in window)
  await other.getByRole('button', { name: '立即上锁' }).click()
  await expect(app.locator('.lock input')).toHaveValue('')
  await app.evaluate(() => (window as unknown as { finishCheck: () => void }).finishCheck())
  await app.waitForTimeout(300)
  await expect(app.locator('.lock')).toBeVisible()
  await other.close()
})

test('PIN 还没验完就切到后台，回来仍要解锁', async ({ app }) => {
  await go(app, 'settings', 'lock')
  await app.locator('#pin').fill('1357')
  await app.locator('#pin-again').fill('1357')
  await app.getByRole('button', { name: '保存 PIN' }).click()
  await expect(app.locator('.toast')).toContainText('隐私锁已设好')
  await app.getByRole('button', { name: '立即上锁' }).click()
  await app.evaluate(() => {
    const derive = crypto.subtle.deriveBits.bind(crypto.subtle)
    crypto.subtle.deriveBits = async (...args) => {
      await new Promise<void>((resume) => Object.assign(window, { finishCheck: resume }))
      return derive(...args)
    }
  })
  await app.locator('.lock input').fill('1357')
  await app.getByRole('button', { name: '解锁' }).click()
  await app.waitForFunction(() => 'finishCheck' in window)
  await app.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
    Reflect.deleteProperty(document, 'visibilityState')
  })
  await app.evaluate(() => (window as unknown as { finishCheck: () => void }).finishCheck())
  await app.waitForTimeout(300)
  await expect(app.locator('.lock')).toBeVisible()
})
