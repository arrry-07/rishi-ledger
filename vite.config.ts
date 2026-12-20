import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { localApiProxy } from './vite.local-api'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    localApiProxy(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/rishi.svg'],
      manifest: {
        name: '日拾',
        short_name: '日拾',
        description: '把日子记下来，也把花费想明白。',
        theme_color: '#F3EFE6',
        background_color: '#F3EFE6',
        display: 'standalone',
        lang: 'zh-CN',
        icons: [
          { src: '/icons/rishi.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }
        ]
      },
      workbox: {
        navigateFallbackDenylist: [/^\/api\//],
        // 中文字体按字切成很多小片，用到哪片缓存哪片，不整包预载
        runtimeCaching: [{ urlPattern: /\.woff2$/, handler: 'CacheFirst', options: { cacheName: 'fonts', expiration: { maxEntries: 400 } } }]
      }
    })
  ],
  server: { host: '127.0.0.1', port: 4173, strictPort: false }
})
