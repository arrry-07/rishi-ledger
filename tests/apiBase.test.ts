import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

it.each([undefined, '', '   '])('未配置基址时保留网页相对路径 (%s)', async origin => {
  vi.stubEnv('VITE_API_ORIGIN', origin)
  const { apiUrl, isNativeApiMode } = await import('../src/lib/apiBase')
  expect(isNativeApiMode()).toBe(false)
  expect(apiUrl('/api/account/login')).toBe('/api/account/login')
})

it.each(['https://worker.example', 'http://127.0.0.1:8787'])('只用编译期基址 %s，去掉末尾斜线', async origin => {
  vi.stubEnv('VITE_API_ORIGIN', origin + '///')
  const { apiUrl, isNativeApiMode } = await import('../src/lib/apiBase')
  expect(isNativeApiMode()).toBe(true)
  for (const path of ['/api/ledger', '/api/account', '/api/ai/chat']) {
    expect(apiUrl(path)).toBe(origin + path)
  }
})
