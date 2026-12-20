import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: '拾日 · Folio',
        short_name: '拾日',
        description: '把日子记下来，也把花费想明白。',
        theme_color: '#FAF9F5',
        background_color: '#FAF9F5',
        display: 'standalone',
        lang: 'zh-CN',
        icons: [
          { src: '/icons/folio.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }
        ]
      }
    })
  ],
  server: { host: '127.0.0.1', port: 4173, strictPort: false }
})
