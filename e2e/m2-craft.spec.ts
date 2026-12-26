import { expect, go, record, test, undo } from './app'
import type { Locator, Page } from '@playwright/test'

async function drag(page: Page, fromX: number, fromY: number, toX: number, toY: number, steps = 10) {
  await page.mouse.move(fromX, fromY)
  await page.mouse.down()
  await page.mouse.move(toX, toY, { steps })
  await page.mouse.up()
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox()
  expect(box).not.toBeNull()
  return box!
}

test.describe('M2 Wave 2 交互、声震、拾宝与手势验收', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('声音与震动独立开关在顶栏与设置同步，刷新后持久化', async ({ app }) => {
    const topSound = app.locator('.top').getByRole('button', { name: '声音反馈' })
    const topHaptics = app.locator('.top').getByRole('button', { name: '震动反馈' })
    await expect(topSound).toHaveAttribute('aria-pressed', 'true')
    await expect(topHaptics).toHaveAttribute('aria-pressed', 'true')

    await topSound.click()
    await expect(topSound).toHaveAttribute('aria-pressed', 'false')
    await expect(topHaptics).toHaveAttribute('aria-pressed', 'true')

    await go(app, 'settings', 'look')
    const soundSwitch = app.getByRole('switch', { name: '声音反馈' })
    const hapticsSwitch = app.getByRole('switch', { name: '震动反馈' })
    await expect(soundSwitch).toHaveAttribute('aria-checked', 'false')
    await expect(hapticsSwitch).toHaveAttribute('aria-checked', 'true')

    await hapticsSwitch.click()
    await expect(hapticsSwitch).toHaveAttribute('aria-checked', 'false')
    await expect(topHaptics).toHaveAttribute('aria-pressed', 'false')

    await app.reload()
    await expect(app.locator('#set-look')).toBeVisible()
    await expect(app.getByRole('switch', { name: '声音反馈' })).toHaveAttribute('aria-checked', 'false')
    await expect(app.getByRole('switch', { name: '震动反馈' })).toHaveAttribute('aria-checked', 'false')
    await expect(app.locator('.top').getByRole('button', { name: '声音反馈' })).toHaveAttribute('aria-pressed', 'false')
    await expect(app.locator('.top').getByRole('button', { name: '震动反馈' })).toHaveAttribute('aria-pressed', 'false')

    const saved = await app.evaluate(() => JSON.parse(localStorage.getItem('rishi-feedback') ?? 'null'))
    expect(saved).toEqual({ soundEnabled: false, hapticsEnabled: false })
  })

  test('拾宝显示、点击连击气泡、气泡动作以及设置安静/隐藏持久化', async ({ app }) => {
    const stage = app.locator('[data-shibao="stage"]')
    const avatar = app.locator('[data-shibao="avatar"]')
    const bubble = app.locator('[data-shibao="bubble"]')
    const closeBtn = app.locator('[data-shibao="bubble-close"]')
    await expect(stage).toBeVisible()
    await expect(avatar).toBeVisible()
    // 首屏默认不常驻展开宽气泡，避免遮挡内容区金额与图表
    await expect(bubble).toHaveCount(0)
    await expect(avatar).toHaveAttribute('aria-expanded', 'false')

    // 轻点展开，连点 2 次触发 combo2，第 3 次触发 combo3
    await avatar.click()
    await expect(bubble).toBeVisible()
    await expect(avatar).toHaveAttribute('aria-expanded', 'true')
    await avatar.click()
    await expect(stage).toHaveAttribute('data-pose', 'combo2')
    await expect(bubble).toContainText(/两枚小印|笃笃/)
    await avatar.click()
    await expect(stage).toHaveAttribute('data-pose', 'combo3')
    await expect(bubble).toContainText(/第三枚印|鼻尖/)

    // 手动点击气泡关闭按钮可立即收起
    await closeBtn.click()
    await expect(bubble).toHaveCount(0)

    // 再次轻点展开，超过连击窗口后再次轻点可收起
    await avatar.click()
    await expect(bubble).toBeVisible()
    await app.waitForTimeout(1300)
    await avatar.click()
    await expect(bubble).toHaveCount(0)

    // 主动展开后约 4.5s 自动收起
    await avatar.click()
    await expect(bubble).toBeVisible()
    await expect(bubble).toHaveCount(0, { timeout: 6000 })

    // 点气泡里的「安静」按钮切到安静模式（连击 2 次保证 bubble action 为 quiet）
    await avatar.click()
    await avatar.click()
    await expect(bubble).toBeVisible()
    await bubble.locator('[data-shibao-action="quiet"]').click()
    await expect(app.locator('.toast')).toContainText('拾宝已切到安静模式')
    await expect(bubble).toHaveCount(0)
    await expect(avatar).toBeVisible()

    // 去设置 → 外观核对安静模式已同步并关闭，气泡仍默认收起，轻点后展开动作跳转
    await go(app, 'settings', 'look')
    const quietSwitch = app.getByRole('switch', { name: '拾宝安静模式' })
    const visibleSwitch = app.getByRole('switch', { name: '显示拾宝' })
    await expect(quietSwitch).toHaveAttribute('aria-checked', 'true')
    await expect(visibleSwitch).toHaveAttribute('aria-checked', 'true')

    await quietSwitch.click()
    await expect(quietSwitch).toHaveAttribute('aria-checked', 'false')
    await expect(bubble).toHaveCount(0)
    await avatar.click()
    await expect(bubble).toBeVisible()

    const actionBtn = bubble.locator('[data-shibao-action]')
    const actionKind = await actionBtn.getAttribute('data-shibao-action')
    expect(['openImport', 'openBudget', 'openSavings', 'quiet']).toContain(actionKind)
    await actionBtn.click()
    if (actionKind === 'openImport') await expect(app.getByRole('dialog', { name: '导入文件' })).toBeVisible()
    else if (actionKind === 'openBudget') await expect(app.locator('#set-budget')).toBeVisible()
    else if (actionKind === 'openSavings') await expect(app.locator('.pots')).toBeVisible()

    // 隐藏拾宝并刷新验证持久化
    await go(app, 'settings', 'look')
    await app.getByRole('switch', { name: '显示拾宝' }).click()
    await expect(stage).toHaveCount(0)
    await app.reload()
    await expect(app.locator('#set-look')).toBeVisible()
    await expect(app.getByRole('switch', { name: '显示拾宝' })).toHaveAttribute('aria-checked', 'false')
    await expect(stage).toHaveCount(0)
  })

  test('移动端抽屉显示抓手，支持下滑关闭且不破坏内容滚动与取消按钮', async ({ app }) => {
    await app.locator('.day .tx').first().click()
    const drawer = app.locator('.drw')
    const handle = drawer.locator('.drw-handle')
    await expect(drawer).toBeVisible()
    await expect(handle).toBeVisible()
    const handleEl = await handle.elementHandle()
    await handleEl!.waitForElementState('stable')
    await handleEl!.dispose()

    // 轻拉未过阈值时回弹保持打开
    const hBox = await boxOf(handle)
    await drag(app, hBox.x + hBox.width / 2, hBox.y + hBox.height / 2, hBox.x + hBox.width / 2, hBox.y + hBox.height / 2 + 28, 6)
    await expect(drawer).toBeVisible()
    const handleEl2 = await handle.elementHandle()
    await handleEl2!.waitForElementState('stable')
    await handleEl2!.dispose()

    // 表单区域可以正常滚动且不会误触关闭
    const scrollable = await drawer.evaluate((el) => {
      el.scrollTop = 60
      return el.scrollHeight > el.clientHeight ? el.scrollTop : -1
    })
    if (scrollable !== -1) expect(scrollable).toBeGreaterThan(0)
    await drawer.evaluate((el) => { el.scrollTop = 0 })

    // 边缘 32px 系统返回区内（含边界 32 / 358）下拉不关闭抽屉
    for (const edgeX of [20, 32, 358, 370]) {
      const edgeBox = await boxOf(handle)
      await drag(app, edgeX, edgeBox.y + edgeBox.height / 2, edgeX, edgeBox.y + edgeBox.height / 2 + 150, 10)
      await expect(drawer).toBeVisible()
    }

    // 从抓手下拉超过阈值关闭抽屉
    const hBox2 = await boxOf(handle)
    await drag(app, hBox2.x + hBox2.width / 2, hBox2.y + hBox2.height / 2, hBox2.x + hBox2.width / 2, hBox2.y + hBox2.height / 2 + 150, 10)
    await expect(drawer).toHaveCount(0)

    // 再次打开后取消按钮依然可用
    await app.locator('.day .tx').first().click()
    await expect(drawer).toBeVisible()
    await drawer.getByRole('button', { name: '取消' }).click()
    await expect(drawer).toHaveCount(0)
  })

  test('SwipeRow 右滑标值得、左滑删除并撤销，Today/Calendar 横向轻扫切页不劫持纵向滚动', async ({ app }) => {
    await record(app, '手工咖啡 32 元')
    const row = app.locator('.day .swipe-row', { hasText: '手工咖啡' })
    await expect(row).toHaveCount(1)
    await row.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))

    // 在行上做纵向滑动：不触发左右动作也不误开抽屉
    const rowBox = await boxOf(row)
    await drag(app, rowBox.x + rowBox.width / 2, rowBox.y + rowBox.height / 2, rowBox.x + rowBox.width / 2 + 6, rowBox.y + rowBox.height / 2 - 90, 8)
    await expect(app.locator('.drw')).toHaveCount(0)
    await expect(row).toHaveCount(1)

    // 右滑标为「值得」
    await row.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    const box1 = await boxOf(row)
    await drag(app, box1.x + 80, box1.y + box1.height / 2, box1.x + 210, box1.y + box1.height / 2, 10)
    await expect(app.locator('.toast')).toContainText('已标为值得的花费')
    await expect(app.locator('.drw')).toHaveCount(0)
    await expect(row.locator('.tx .meta .icon')).toHaveCount(1)

    // 左滑 44px 以上但未达阈值，停顿 >=200ms 后松手绝不触发误删
    await row.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    const boxPause = await boxOf(row)
    const py = boxPause.y + boxPause.height / 2
    const startX = boxPause.x + boxPause.width - 60
    await app.mouse.move(startX, py)
    await app.mouse.down()
    await app.mouse.move(startX - 12, py, { steps: 1 })
    await app.mouse.move(startX - 12 - 48, py, { steps: 2 })
    const heldOffset = await row.locator('.swipe-fg').evaluate((el) => {
      const m = /translate3d\((-?\d+(?:\.\d+)?)px/.exec((el as HTMLElement).style.transform)
      return m ? Number(m[1]) : 0
    })
    expect(heldOffset).toBeLessThanOrEqual(-42)
    expect(heldOffset).toBeGreaterThan(-68)
    await app.waitForTimeout(300)
    await app.mouse.up()
    await expect(row).toHaveCount(1)
    await expect(app.locator('.toast')).not.toContainText('删掉了一笔')

    // 左滑删除并撤销恢复
    await row.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    const box2 = await boxOf(row)
    await drag(app, box2.x + box2.width - 60, box2.y + box2.height / 2, box2.x + box2.width - 190, box2.y + box2.height / 2, 10)
    await expect(app.locator('.toast')).toContainText('删掉了一笔')
    await expect(row).toHaveCount(0)
    await undo(app)
    await expect(row).toHaveCount(1)

    // Today 横向轻扫切日（模拟真实触控，从避让边缘的位置发起）
    const touchSwipe = async (selector: string, fromX: number, fromY: number, toX: number, toY: number) => {
      await app.locator(selector).evaluate((el, [sx, sy, ex, ey]) => {
        const fire = (type: string, x: number, y: number) =>
          el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, isPrimary: true, pointerId: 21, pointerType: 'touch', clientX: x, clientY: y }))
        fire('pointerdown', sx, sy)
        fire('pointermove', (sx + ex) / 2, (sy + ey) / 2)
        fire('pointermove', ex, ey)
        fire('pointerup', ex, ey)
      }, [fromX, fromY, toX, toY] as const)
    }
    await app.evaluate(() => window.scrollTo(0, 0))
    await expect(app.locator('.bigday')).toHaveText('20')
    const headBox = await boxOf(app.locator('.today .head'))
    await touchSwipe('.today', 280, headBox.y + 30, 120, headBox.y + 34)
    await expect(app.locator('.bigday')).toHaveText('21')
    await touchSwipe('.today', 120, headBox.y + 30, 280, headBox.y + 32)
    await expect(app.locator('.bigday')).toHaveText('20')

    // 纵向轻扫 Today 不切日
    await touchSwipe('.today', 195, headBox.y + 40, 205, headBox.y + 180)
    await expect(app.locator('.bigday')).toHaveText('20')

    // Calendar 横向轻扫切月
    await go(app, 'calendar')
    await expect(app.locator('.vh h1')).toContainText('2026年12月')
    const calBox = await boxOf(app.locator('.cal'))
    await touchSwipe('.view', 280, calBox.y + 60, 120, calBox.y + 64)
    await expect(app.locator('.vh h1')).toContainText('2027年1月')
    await touchSwipe('.view', 120, calBox.y + 60, 280, calBox.y + 62)
    await expect(app.locator('.vh h1')).toContainText('2026年12月')
  })

  test('360px 手机视口零横向溢出，顶栏、悬浮底栏与拾宝互不遮挡', async ({ app }) => {
    await app.setViewportSize({ width: 360, height: 800 })
    for (const [route, section] of [['today', undefined], ['calendar', undefined], ['savings', undefined], ['settings', 'look']] as const) {
      await go(app, route, section)
      const overflow = await app.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth
      }))
      expect(overflow.scrollWidth, `${route}/${section ?? ''}`).toBeLessThanOrEqual(overflow.innerWidth)
    }

    await go(app, 'today')
    const topBox = await boxOf(app.locator('.top'))
    const brandBox = await boxOf(app.locator('.top .brand'))
    const actsBox = await boxOf(app.locator('.top .acts'))
    const tabBox = await boxOf(app.locator('.tab'))
    const recBox = await boxOf(app.locator('.tab .rec'))
    const stage = app.locator('[data-shibao="stage"]')
    const avatar = app.locator('[data-shibao="avatar"]')
    const bubble = app.locator('[data-shibao="bubble"]')
    const stageBox = await boxOf(stage)
    const avatarBox = await boxOf(avatar)

    // 顶栏品牌与右侧操作组互不重叠且不超出 360px
    expect(brandBox.x + brandBox.width).toBeLessThanOrEqual(actsBox.x + 1)
    expect(actsBox.x + actsBox.width).toBeLessThanOrEqual(360)

    // 首屏气泡默认收起，拾宝与悬浮底栏之间保持 10px 以上呼吸间隙
    await expect(bubble).toHaveCount(0)
    expect(stageBox.x).toBeGreaterThanOrEqual(0)
    expect(stageBox.x + stageBox.width).toBeLessThanOrEqual(360)
    expect(avatarBox.y).toBeGreaterThanOrEqual(topBox.y + topBox.height)
    expect(tabBox.y - (avatarBox.y + avatarBox.height)).toBeGreaterThanOrEqual(10)
    expect(avatarBox.y + avatarBox.height).toBeLessThanOrEqual(recBox.y)

    // 在右侧 32px 系统返回边缘区内起手横滑或回摆（x340→316→338）后在头像上释放，绝不触发 petting 或展开气泡
    await drag(app, 340, avatarBox.y + avatarBox.height / 2, 290, avatarBox.y + avatarBox.height / 2, 6)
    await expect(bubble).toHaveCount(0)
    await expect(stage).not.toHaveAttribute('data-pose', 'petting')
    const avatarY = avatarBox.y + avatarBox.height / 2
    await app.mouse.move(340, avatarY)
    await app.mouse.down()
    await app.mouse.move(316, avatarY, { steps: 4 })
    await app.mouse.move(338, avatarY, { steps: 4 })
    await app.mouse.up()
    await expect(bubble).toHaveCount(0)
    await expect(stage).not.toHaveAttribute('data-pose', 'petting')

    // 原地轻点拾宝（即使在边缘区内）仍正常展开气泡且在 360px 视口内不遮挡悬浮底栏
    await app.mouse.click(340, avatarBox.y + avatarBox.height / 2)
    await expect(bubble).toBeVisible()
    const expandedStageBox = await boxOf(stage)
    const bubbleBox = await boxOf(bubble)
    expect(expandedStageBox.x).toBeGreaterThanOrEqual(0)
    expect(expandedStageBox.x + expandedStageBox.width).toBeLessThanOrEqual(360)
    expect(tabBox.y - (bubbleBox.y + bubbleBox.height)).toBeGreaterThanOrEqual(10)
  })

  test('移动端禁用双指与系统字号二次缩放、软键盘避让悬浮底栏与拾宝、边缘区支持竖向拖动', async ({ app }) => {
    const metaViewport = await app.locator('meta[name="viewport"]').getAttribute('content')
    expect(metaViewport).toContain('minimum-scale=1.0')
    expect(metaViewport).toContain('maximum-scale=1.0')
    expect(metaViewport).toContain('user-scalable=no')
    expect(metaViewport).toContain('viewport-fit=cover')

    const htmlStyles = await app.evaluate(() => {
      const style = getComputedStyle(document.documentElement)
      return {
        touchAction: style.touchAction,
        overscrollBehaviorY: style.overscrollBehaviorY,
        supportsOverscroll: CSS.supports('overscroll-behavior-y', 'none'),
        overflowX: style.overflowX
      }
    })
    expect(htmlStyles.touchAction).toBe('manipulation')
    expect(htmlStyles.overflowX).toBe('clip')
    if (htmlStyles.supportsOverscroll) expect(htmlStyles.overscrollBehaviorY).toBe('none')

    // 模拟软键盘弹出：聚焦输入框并将 visualViewport.height 降到 420
    const tab = app.locator('.tab')
    const fade = app.locator('.tab-fade')
    const stage = app.locator('[data-shibao="stage"]')
    await expect(tab).toBeVisible()
    await expect(stage).toBeVisible()

    await app.locator('#cin').focus()
    await app.evaluate(() => {
      const vv = window.visualViewport!
      Object.defineProperty(vv, 'height', { configurable: true, get: () => 420 })
      vv.dispatchEvent(new Event('resize'))
    })
    await expect(app.locator('html')).toHaveAttribute('data-kb-open', '')
    await expect(tab).toBeHidden()
    await expect(fade).toBeHidden()
    await expect(stage).toBeHidden()

    await app.evaluate(() => {
      const vv = window.visualViewport!
      Reflect.deleteProperty(vv, 'height')
      vv.dispatchEvent(new Event('resize'))
      ;(document.activeElement as HTMLElement | null)?.blur()
    })
    await expect(app.locator('html')).not.toHaveAttribute('data-kb-open')
    await expect(tab).toBeVisible()
    await expect(stage).toBeVisible()

    // 安卓原生 WindowInsets IME 事件通道也能直接隐藏/恢复悬浮底栏与拾宝
    await app.evaluate(() => {
      window.dispatchEvent(new CustomEvent('rishi-native-ime', { detail: { open: true } }))
    })
    await expect(app.locator('html')).toHaveAttribute('data-kb-open', '')
    await expect(tab).toBeHidden()
    await expect(stage).toBeHidden()
    await app.evaluate(() => {
      window.dispatchEvent(new CustomEvent('rishi-native-ime', { detail: { open: false } }))
    })
    await expect(app.locator('html')).not.toHaveAttribute('data-kb-open')
    await expect(tab).toBeVisible()
    await expect(stage).toBeVisible()

    // 把「最近七天」图表滚入右下角默认停靠区间时，未拖动的拾宝自动避让到图表卡片上方，不压柱体与横轴标签
    const wk = app.locator('.wk')
    const avatar = app.locator('[data-shibao="avatar"]')
    await wk.evaluate((el) => {
      const rect = el.getBoundingClientRect()
      const targetBottom = window.innerHeight - 90
      window.scrollBy(0, rect.bottom - targetBottom)
    })
    await expect.poll(async () => {
      const a = await boxOf(avatar)
      const w = await boxOf(wk)
      return a.y + a.height <= w.y || a.y >= w.y + w.height
    }).toBe(true)

    // 拾宝外侧边缘区（x = 390 - 20 = 370，位于 32px 边缘保护内）带轻微水平抖动竖向拖动可挪动位置
    const before = await boxOf(avatar)
    await drag(app, 370, before.y + before.height / 2, 362, before.y + before.height / 2 - 140, 8)
    await expect.poll(async () => (await boxOf(avatar)).y).toBeLessThan(before.y - 60)
  })
})
