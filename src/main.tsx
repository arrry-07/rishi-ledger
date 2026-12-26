import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { applySavedLook } from './lib/look'
import { isNativeAndroid } from './lib/nativeAndroid'
import './styles/base.css'
import './styles/entry.css'
import './styles/today.css'
import './styles/settings.css'
import './styles/pages.css'

applySavedLook()

if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  if (isNativeAndroid()) {
    // 安卓原生壳静态资源随 APK 本机分发，不注册 SW，并兜底注销任何旧版残余 SW 与缓存
    void navigator.serviceWorker.getRegistrations()
      .then((regs) => Promise.all(regs.map((reg) => reg.unregister())))
      .catch(() => {})
    if (typeof caches !== 'undefined') {
      void caches.keys()
        .then((keys) => Promise.all(keys
          .filter((key) => key.startsWith('workbox-') || key === 'fonts' || key.startsWith('pdf-engine-'))
          .map((key) => caches.delete(key))))
        .catch(() => {})
    }
  } else {
    const registerSw = () => { void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {}) }
    if (document.readyState === 'complete') registerSw()
    else window.addEventListener('load', registerSw, { once: true })
  }
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
