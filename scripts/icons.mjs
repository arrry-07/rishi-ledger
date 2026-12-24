import { readFile, writeFile } from 'node:fs/promises'
import { chromium } from '@playwright/test'

const res = 'android/app/src/main/res'
const source = await readFile('public/icons/rishi.svg', 'utf8')
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  await page.setContent('<style>body{margin:0;display:grid;place-items:center;height:100vh}svg{display:block}</style>' + source)
  const background = await page.locator('svg > rect').getAttribute('fill')
  if (!/^#[0-9a-f]{6}$/i.test(background)) throw new Error('图标需要纯色背景')
  await writeFile(`${res}/values/ic_launcher_background.xml`, `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">${background}</color>
</resources>
`)

  async function render(path, width, radius = 0, { height = width, size = width, foreground = false } = {}) {
    await page.setViewportSize({ width, height })
    await page.evaluate(({ size, radius, foreground }) => {
      const svg = document.querySelector('svg')
      svg.setAttribute('width', size)
      svg.setAttribute('height', size)
      const rect = svg.querySelector('rect')
      rect.setAttribute('rx', radius * 512)
      rect.style.display = foreground ? 'none' : ''
    }, { size, radius, foreground })
    await page.screenshot({ path, omitBackground: width === height })
  }

  for (const size of [192, 512]) await render(`public/icons/icon-${size}.png`, size, .22)
  await render('public/icons/icon-maskable-512.png', 512)
  await render('public/icons/apple-touch-icon.png', 180)

  // 旧版启动图 48dp。自适应画布 108dp，标志按中心可见的 72dp 排版。
  const densities = [
    ['mdpi', 1, 480, 320], ['hdpi', 1.5, 800, 480], ['xhdpi', 2, 1280, 720],
    ['xxhdpi', 3, 1600, 960], ['xxxhdpi', 4, 1920, 1280]
  ]
  for (const [dpi, scale, long, short] of densities) {
    const prefix = `${res}/mipmap-${dpi}/ic_launcher`
    await render(`${prefix}.png`, 48 * scale, .22)
    await render(`${prefix}_round.png`, 48 * scale, .5)
    await render(`${prefix}_foreground.png`, 108 * scale, 0, { size: 72 * scale, foreground: true })
    await render(`${res}/drawable-land-${dpi}/splash.png`, long, .22, { height: short, size: 80 * scale })
    await render(`${res}/drawable-port-${dpi}/splash.png`, short, .22, { height: long, size: 80 * scale })
  }
  await render(`${res}/drawable/splash.png`, 480, .22, { height: 320, size: 80 })
} finally {
  await browser.close()
}
