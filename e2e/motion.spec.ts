import { confirm, expect, go, picture, record, shadows, test, undo } from './app'
import type { Page } from '@playwright/test'

/** 从现在起记下播过的每一段动画：脚本播的按名字，样式里的按关键帧名，过渡按属性。rate 把脚本动画放慢。 */
async function watch(app: Page, rate = 1) {
  await app.evaluate((speed) => {
    const played: string[] = []
    Object.assign(window, { played })
    const animate = Element.prototype.animate
    Element.prototype.animate = function (...args) {
      const run = animate.apply(this, args)
      played.push((args[1] as KeyframeAnimationOptions).id ?? '收起')
      run.playbackRate = speed
      return run
    }
    document.addEventListener('animationstart', (event) => played.push(event.animationName))
    document.addEventListener('transitionrun', (event) => played.push(event.propertyName))
  }, rate)
  return () => app.evaluate(() => (window as unknown as { played: string[] }).played.splice(0))
}
const frames = (app: Page, count = 3) => app.evaluate((left) => new Promise<void>((done) => { const next = (rest: number) => rest ? requestAnimationFrame(() => next(rest - 1)) : done(); next(left) }), count)
const lunch = (app: Page) => app.locator('.day .tx', { hasText: '测试午饭' })

/** 删掉「测试午饭」。 */
async function removeLunch(app: Page) {
  await lunch(app).click()
  await app.locator('.drw').getByRole('button', { name: '删除' }).click()
  await expect(app.locator('.drw')).toHaveCount(0)
}

test.describe('减少动态效果', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } })
  test('记账、删除、撤销、翻页、换风格、进设置，一段动画都没有', async ({ app }) => {
    await expect(app.locator('.ink')).toHaveCount(0)
    const played = await watch(app)
    await app.locator('#cin').pressSequentially('测试午饭 26 元，地铁 4 元')
    await confirm(app).click()
    await expect(app.locator('.day .tx.fresh')).toHaveCount(2)
    await removeLunch(app)
    await undo(app)
    await expect(lunch(app)).toHaveCount(1)
    await app.getByLabel('前一天').click()
    await app.locator('.moods button').last().click()
    await app.getByRole('button', { name: '夜读' }).click()
    await app.locator('.nav a', { hasText: '月历' }).click()
    await app.locator('.nav a', { hasText: '今日' }).click()
    await expect(app.locator('.ink')).toHaveCount(0)
    await app.locator('.nav a', { hasText: '设置' }).click()
    await app.locator('#row-look').click()
    await app.locator('#row-read').click()
    await frames(app)
    const names = await played()
    expect(names.filter((name) => name !== 'fresh')).toEqual([])
    expect(names).toContain('fresh')
    await expect(app.locator('exit-shadow, [data-leaving]')).toHaveCount(0)
  })
})

test('快捷键触发的切换不加动画，之后动鼠标也不会补播', async ({ app }) => {
  await expect(app.locator('.ink')).toHaveCount(0)
  const played = await watch(app)
  const running = () => app.evaluate(() => document.getAnimations().filter((item) => item.playState === 'running').length)
  await app.locator('#cin').blur()
  for (const [key, ready] of [['ArrowLeft', '.today'], ['2', '.cal'], ['4', '.tl'], ['1', '#cin'], ['6', '.set'], ['?', '#set-keys']] as const) {
    await app.keyboard.press(key)
    await expect(app.locator(ready)).toBeVisible()
    await frames(app)
    expect(await running(), key).toBe(0)
  }
  // 落墨、滑块、推进都是脚本决定播不播的，一次都不该有
  expect((await played()).filter((name) => ['ink', 'slip', 'glide', 'push', 'grow'].includes(name))).toEqual([])
  await app.waitForTimeout(300)
  await app.mouse.click(5, 5)
  await frames(app)
  expect(await running()).toBe(0)
})

test('动画放慢二十倍，连点切换和连着入账照样马上生效', async ({ app }) => {
  await expect(app.locator('.ink')).toHaveCount(0)
  await watch(app, .05)
  // 每一下都落在上一段动画中间
  await app.evaluate(async () => {
    const click = (selector: string) => document.querySelector<HTMLElement>(selector)!.click()
    const frame = () => new Promise(requestAnimationFrame)
    for (let i = 0; i < 6; i++) { click('[aria-label="前一天"]'); await frame() }
    for (const at of [2, 3, 1, 2]) { click(`.rail .seg button:nth-child(${at})`); await frame() }
  })
  await expect(app.locator('.bigday')).toHaveText('14')
  await expect(app.locator('.rail .seg [aria-pressed=true]')).toHaveText('瑞士')
  await app.getByRole('button', { name: '回到今天' }).click()
  for (const [index, text] of ['测试午饭 26 元', '测试晚饭 30 元', '测试夜宵 12 元'].entries()) {
    await app.fill('#cin', text)
    // 确认卡还在展开，点了就记
    await app.evaluate(() => [...document.querySelectorAll<HTMLElement>('.review .btn.pri')].at(-1)!.click())
    await expect(app.locator('.day .tx', { hasText: '测试' })).toHaveCount(index + 1)
  }
  await expect(app.locator('#cin')).toHaveValue('')
  await expect(app.locator('.day .spent')).toHaveText('¥94.00')
})

test('日期逐字落墨只在打开时播一次，切页和切日期不重播', async ({ app }) => {
  await app.addInitScript(() => {
    const played: string[] = []
    Object.assign(window, { played })
    document.addEventListener('animationstart', (event) => played.push(event.animationName))
  })
  await app.reload()
  await expect(app.locator('#cin')).toBeVisible()
  await expect(app.locator('h1')).toHaveAccessibleName('12月20日，星期日')
  await expect(app.locator('.ink')).toHaveCount(0)
  const initial = await app.evaluate(() => (window as unknown as { played: string[] }).played.splice(0))
  // 「20」加「星期日」，一共五个字
  expect(initial.filter((name) => name === 'ink')).toHaveLength(5)
  const played = await watch(app)
  await app.locator('.nav a', { hasText: '月历' }).click()
  await expect(app.locator('.cal')).toBeVisible()
  await app.locator('.nav a', { hasText: '今日' }).click()
  await expect(app.locator('#cin')).toBeVisible()
  await app.getByLabel('前一天').click()
  await app.getByLabel('前一天').click()
  await app.getByLabel('后一天').click()
  await app.getByRole('button', { name: '回到今天' }).click()
  await expect(app.locator('.bigday')).toHaveText('20')
  await frames(app)
  const later = await played()
  expect(later.filter((name) => name === 'ink')).toEqual([])
  expect(later.filter((name) => name === 'slip').length).toBeGreaterThan(0)
})

test('还没落完墨就切日期，马上换成新日期，也不再播', async ({ app }) => {
  await app.addInitScript(() => {
    const played: string[] = []
    Object.assign(window, { played })
    document.addEventListener('animationstart', (event) => played.push(event.animationName))
    const observer = new MutationObserver(() => {
      const button = document.querySelector<HTMLElement>('[aria-label="前一天"]')
      if (!document.querySelector('.ink') || !button) return
      observer.disconnect()
      requestAnimationFrame(() => button.click())
    })
    observer.observe(document, { childList: true, subtree: true })
  })
  await app.reload()
  await expect(app.locator('.bigday')).toHaveText('19')
  await expect(app.locator('.ink')).toHaveCount(0)
  await app.evaluate(() => { (window as unknown as { played: string[] }).played.length = 0 })
  await app.getByLabel('后一天').click()
  await expect(app.locator('.bigday')).toHaveText('20')
  await frames(app)
  const later = await app.evaluate(() => (window as unknown as { played: string[] }).played.splice(0))
  expect(later).not.toContain('ink')
})

test('入账撑开新行并盖章，删除收起，撤销原位撑开，影子不留下', async ({ app }) => {
  const played = await watch(app)
  await record(app, '测试午饭 26 元')
  await expect(lunch(app)).toHaveCount(1)
  // 入账确认已取消逐条延迟。轮询时保留此前帧的事件，避免分批触发时漏掉盖章。
  const recorded: string[] = []
  await expect.poll(async () => {
    recorded.push(...await played())
    return recorded
  }).toEqual(expect.arrayContaining(['grow', 'stamp']))
  expect(recorded).not.toContain('stagger')
  const order = () => app.locator('.day .tx .nt').allInnerTexts()
  const before = await order()
  await removeLunch(app)
  await expect(app.locator('[data-leaving]')).toHaveCount(0)
  await expect(lunch(app)).toHaveCount(0)
  expect(await played()).toContain('收起')
  await undo(app)
  await expect(lunch(app)).toHaveCount(1)
  expect(await played()).toContain('grow')
  await expect(app.locator('.grow.moving, exit-shadow')).toHaveCount(0)
  expect(await order()).toEqual(before)
})

test('选中块滑过去：分段切换、侧栏和手机底栏', async ({ app }) => {
  const played = await watch(app)
  await app.locator('.nav a', { hasText: '洞察' }).click()
  await expect(app.locator('.rpt')).toBeVisible()
  expect((await played()).filter((name) => name === 'glide')).toHaveLength(1)
  await app.locator('.rail .seg').getByText('夜读').click()
  await expect.poll(played).toContain('glide')
  await app.setViewportSize({ width: 390, height: 844 })
  await app.locator('.tab a', { hasText: '回顾' }).click()
  await expect(app.locator('.tl')).toBeVisible()
  expect((await played()).filter((name) => name === 'glide')).toHaveLength(1)
})

test('设置：手机上左右推进，电脑上目录不动、详情淡入', async ({ app }) => {
  await go(app, 'settings')
  await app.evaluate(() => {
    const moves: string[] = []
    Object.assign(window, { moves })
    const animate = Element.prototype.animate
    Element.prototype.animate = function (...args) { if ((args[1] as KeyframeAnimationOptions).id === 'push') moves.push(`${this.className} ${(args[0] as Keyframe[])[0].transform}`); return animate.apply(this, args) }
  })
  const moves = () => app.evaluate(() => (window as unknown as { moves: string[] }).moves.splice(0))
  await app.locator('#row-look').click()
  await expect(app.locator('#set-look')).toBeVisible()
  expect(await moves()).toEqual(['det translateX(0)'])
  await app.setViewportSize({ width: 390, height: 844 })
  await app.locator('.up').click()
  await expect(app.locator('.idx')).toBeVisible()
  expect(await moves()).toEqual(['idx translateX(-30%)'])
  await app.locator('#row-lock').click()
  await expect(app.locator('#set-lock')).toBeVisible()
  expect(await moves()).toEqual(['det translateX(30%)'])
})

test('提示条还在淡出时又关掉大图：影子收在同一个容器里，各自淡完就清掉', async ({ app }) => {
  await app.locator('.composer input[type=file]').setInputFiles(await picture(app, 'teal'))
  await expect(app.locator('.composer .ph img')).toHaveCount(1)
  await record(app, '傍晚沿着江边走了很久')
  await expect(app.locator('.toast')).toBeVisible()
  const hosts = await app.evaluate(async () => {
    document.querySelector<HTMLElement>('.day .ph .im')!.click()
    while (!document.querySelector('.lb')) await new Promise(requestAnimationFrame)
    document.querySelector<HTMLElement>('.lb [aria-label="关闭大图"]')!.click()
    await new Promise(requestAnimationFrame)
    return [...document.querySelectorAll('exit-shadow')].map((host) => [...host.children].map((item) => item.classList[0]))
  })
  expect(hosts).toEqual([['toast-out', 'lb-out']])
  await expect(app.locator('exit-shadow')).toHaveCount(0)
})

test('入账时正在收起的确认卡，下拉框还是刚才选的分类和账户', async ({ app }) => {
  await app.fill('#cin', '打车 20 元 支付宝')
  const picks = app.locator('.review select')
  await expect(picks).not.toHaveCount(0)
  const chosen = await picks.evaluateAll((nodes) => nodes.map((node) => (node as HTMLSelectElement).selectedIndex))
  expect(chosen.some((index) => index > 0)).toBe(true)
  const seen = await shadows(app, '[data-leaving="review"]', (node) => [...node.querySelectorAll('select')].map((pick) => pick.selectedIndex))
  await confirm(app).click()
  await expect(app.locator('.review')).toHaveCount(0)
  expect(await seen()).toEqual([chosen])
})

/** 快进到提示条自己消失。提示条出现后才开始计时，快进得太早不算数，要再来一次。 */
const expire = (app: Page) => expect(async () => {
  await app.clock.runFor(6000)
  await expect(app.locator('.toast')).toHaveCount(0, { timeout: 500 })
}).toPass()

test('弹层开着时藏起来的提示条，到时间直接撤掉，不在底部闪一下', async ({ app }) => {
  await record(app, '测试午饭 26 元')
  await expire(app)
  await lunch(app).click()
  await app.locator('.drw .money input, .drw input[inputmode=decimal]').first().fill('0')
  await app.locator('.drw').getByRole('button', { name: '保存' }).click()
  await expect(app.locator('.toast')).toBeHidden()
  await expect(app.locator('.toast')).toHaveCount(1)
  const seen = await shadows(app, '.toast-out', () => 'toast')
  await expire(app)
  expect(await seen()).toEqual([])
})

test('解锁时淡出的锁屏，内容还在原来的位置', async ({ app }) => {
  await go(app, 'settings', 'lock')
  await app.locator('#pin').fill('2468')
  await app.getByLabel('再输一次 PIN').fill('2468')
  await app.getByRole('button', { name: '保存 PIN' }).click()
  await app.getByRole('button', { name: '立即上锁' }).click()
  const place = (node: Element) => { const box = node.getBoundingClientRect(); return [box.left, box.top, box.width, box.height].map(Math.round) }
  const before = await app.locator('.lock h1').evaluate(place)
  const seen = await shadows(app, '.lock-out h1', place)
  await app.locator('.lock input').fill('2468')
  await app.keyboard.press('Enter')
  await expect(app.locator('.lock')).toHaveCount(0)
  expect(await seen()).toEqual([before])
})

test('最近删除一次找回很多条，只收起最上面几行', async ({ app }) => {
  await record(app, Array.from({ length: 30 }, (_, index) => `测试第${index + 1}笔 ${index + 1} 元`).join('\n'))
  await app.evaluate(async () => {
    const open = indexedDB.open('folio-db')
    const db = await new Promise<IDBDatabase>((done) => { open.onsuccess = () => done(open.result) })
    const work = db.transaction('transactions', 'readwrite')
    const all = work.objectStore('transactions')
    all.getAll().onsuccess = (event) => { for (const item of (event.target as IDBRequest).result) if (item.note.includes('测试第')) all.put({ ...item, deletedAt: Date.now() }) }
    await new Promise((done) => { work.oncomplete = done })
    db.close()
  })
  await app.reload()
  await go(app, 'settings', 'bin')
  await expect(app.locator('#set-bin .grow')).toHaveCount(30)
  const seen = await shadows(app, '[data-leaving]', () => 'row')
  await app.getByRole('button', { name: /全部找回/ }).click()
  await expect(app.locator('#set-bin .grow')).toHaveCount(0)
  expect(await seen()).toHaveLength(12)
})

test('确认卡还在展开时跳到里面的按钮，内容不会先滚上去再滑走', async ({ app }) => {
  await watch(app, .05)
  await app.fill('#cin', '午餐 31 元')
  await expect(app.locator('.grow.moving')).toHaveCount(1)
  const moved = await app.evaluate(() => {
    const button = [...document.querySelectorAll<HTMLElement>('.review .btn.pri')].at(-1)!
    const review = button.closest('.review')!
    const gap = () => Math.round(review.getBoundingClientRect().top - document.querySelector('.composer')!.getBoundingClientRect().top)
    const before = gap()
    button.focus()
    button.scrollIntoView()
    return gap() - before
  })
  expect(moved).toBe(0)
})
