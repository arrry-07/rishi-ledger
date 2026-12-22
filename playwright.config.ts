import { defineConfig } from '@playwright/test'

// 用机器上已有的 Chrome，不另外下载浏览器；GitHub 的 ubuntu 镜像自带。
// 几个工作树同时跑时用 E2E_PORT 错开端口
const PORT = Number(process.env.E2E_PORT) || 4187

/** 平时用 Chrome；E2E_BROWSER=firefox 或 webkit 时换 Playwright 自带的浏览器，要先 npx playwright install。 */
const BROWSER = process.env.E2E_BROWSER as 'firefox' | 'webkit' | undefined

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  // 不自动重试：偶发失败要看得见，不能被重试盖过去
  retries: 0,
  // 本地也限制并发：32 逻辑核默认会开 16 个真实 Chrome，易挤爆 16 GB 内存
  workers: 2,
  reporter: process.env.CI ? [['list'], ['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    ...(BROWSER ? { browserName: BROWSER } : { channel: 'chrome' }),
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    serviceWorkers: 'block',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure'
  },
  webServer: {
    command: `npm run preview -- --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false
  }
})
