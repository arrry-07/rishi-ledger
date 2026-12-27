import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { localApiProxy } from './vite.local-api'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version?: string }
const appVersion = (process.env.VITE_APP_VERSION || pkg.version || '0.0.0').trim()
const githubRepo = (process.env.VITE_GITHUB_REPO || 'arrry-07/rishi-ledger').trim()
const devApiProxy = process.env.VITE_DEV_API_PROXY?.trim()
const devApiChangeOrigin = (() => {
  if (!devApiProxy) return false
  try {
    const host = new URL(devApiProxy).hostname
    return !['127.0.0.1', 'localhost', '[::1]'].includes(host)
  } catch {
    return false
  }
})()

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
    __GITHUB_REPO__: JSON.stringify(githubRepo)
  },
  // 新版接管时会清理旧预缓存。让仍在编辑的旧页面无需再下载上一版的 JS。
  build: { rollupOptions: { output: { inlineDynamicImports: true } } },
  plugins: [
    react(),
    tailwindcss(),
    localApiProxy({ passthroughApiProxy: Boolean(devApiProxy) }),
    {
      name: 'cache-first-page-fonts',
      apply: 'build',
      // 交给 Vite 打进外部模块，页面无需允许内联脚本。首次接管前的字体请求由 Workbox 补存。
      transformIndexHtml: {
        order: 'pre',
        handler: () => [{
          tag: 'script', attrs: { type: 'module' },
          children: `
            if (!window.Capacitor?.isNativePlatform?.() && 'serviceWorker' in navigator && !navigator.serviceWorker.controller) {
              navigator.serviceWorker.ready.then(registration => {
                // 初始加载页的 fonts.ready 可能早于账本渲染。补发已经完成和后续完成的字体请求。
                const observer = new PerformanceObserver(list => {
                  const urlsToCache = list.getEntries()
                    .map(entry => new URL(entry.name))
                    .filter(url => url.origin === location.origin && url.pathname.startsWith('/assets/') && url.pathname.endsWith('.woff2'))
                    .map(url => [url.href, { cache: 'force-cache' }])
                  if (urlsToCache.length) registration.active.postMessage({ type: 'CACHE_URLS', payload: { urlsToCache } })
                })
                observer.observe({ type: 'resource', buffered: true })
              })
            }
          `
        }]
      }
    },
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      includeAssets: ['icons/rishi.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: '日拾',
        short_name: '日拾',
        description: '把日子记下来，也把花费想明白。',
        theme_color: '#f4f0e8',
        background_color: '#f4f0e8',
        display: 'standalone',
        lang: 'zh-CN',
        // PNG 都由 rishi.svg 导出。maskable 那张四角铺满底色，主体本来就在中间 80% 的安全区内
        icons: [
          { src: '/icons/rishi.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        globIgnores: ['vendor/pdf-engine/**'],
        navigateFallbackDenylist: [/^\/(?:api|local-api)(?:[/?]|$)/],
        runtimeCaching: [{
          urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/vendor/pdf-engine/'),
          handler: 'CacheFirst', options: { cacheName: `pdf-engine-${appVersion}` }
        }, {
          // 中文字体按字切成很多小片，用到哪片缓存哪片，不整包预载
          urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/assets/') && url.pathname.endsWith('.woff2'),
          handler: 'CacheFirst', options: { cacheName: 'fonts', expiration: { maxEntries: 400 } }
        }]
      }
    })
  ],
  server: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: false,
    proxy: devApiProxy ? {
      '/api/account': { target: devApiProxy, changeOrigin: devApiChangeOrigin },
      '/api/ledger': { target: devApiProxy, changeOrigin: devApiChangeOrigin }
    } : undefined
  }
})
