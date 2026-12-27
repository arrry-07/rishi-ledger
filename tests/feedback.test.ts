import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getFeedbackPrefs, setFeedbackPrefs, triggerFeedback } from '../src/lib/feedback'

const native = vi.hoisted(() => ({
  android: vi.fn(() => false),
  available: vi.fn(() => true),
  feedback: vi.fn(async () => {})
}))
vi.mock('../src/lib/nativeAndroid', () => ({ isNativeAndroid: native.android }))
vi.mock('@capacitor/core', () => ({
  Capacitor: { isPluginAvailable: native.available },
  registerPlugin: (name: string) => name === 'InteractionFeedback' ? { feedback: native.feedback } : undefined
}))

const vibrate = vi.fn()
let now = 0
beforeEach(() => {
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: data.get.bind(data), setItem: data.set.bind(data) })
  vi.stubGlobal('navigator', { vibrate })
  now += 1000
  vi.spyOn(performance, 'now').mockImplementation(() => now)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  native.android.mockReturnValue(false)
  native.available.mockReturnValue(true)
})

describe('feedback', () => {
  it('persists switches independently and handles corrupt data with a diagnostic', () => {
    const defaults = { soundEnabled: true, hapticsEnabled: true }
    expect(getFeedbackPrefs()).toEqual(defaults)
    setFeedbackPrefs({ soundEnabled: false })
    setFeedbackPrefs({ hapticsEnabled: false })
    expect(JSON.parse(localStorage.getItem('rishi-feedback')!)).toEqual({ soundEnabled: false, hapticsEnabled: false })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    localStorage.setItem('rishi-feedback', '{')
    expect(getFeedbackPrefs()).toEqual(defaults)
    expect(warn).toHaveBeenCalledOnce()
  })

  it('throttles per kind for 80 ms, without preview consuming or extending the window', async () => {
    await triggerFeedback('tap')
    now += 79
    await triggerFeedback('tap')
    await triggerFeedback('stamp')
    await triggerFeedback('tap', { preview: true })
    expect(vibrate.mock.calls).toEqual([[6], [18], [6]])
    now++
    await triggerFeedback('tap')
    expect(vibrate).toHaveBeenCalledTimes(4)
  })

  it('skips unavailable web features, and never previews through disabled channels', async () => {
    vi.stubGlobal('navigator', {})
    await triggerFeedback('coin')
    vi.stubGlobal('navigator', { vibrate })
    native.android.mockReturnValue(true)
    setFeedbackPrefs({ soundEnabled: false, hapticsEnabled: false })
    await triggerFeedback('coin', { preview: true })
    expect(native.feedback).not.toHaveBeenCalled()
    expect(vibrate).not.toHaveBeenCalled()
  })

  it('lazily resumes one context for impacts, paper noise and the coin overtone', async () => {
    const userActivation = { hasBeenActive: false }
    vi.stubGlobal('navigator', { vibrate, userActivation })
    const param = { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }
    const start = vi.fn()
    const stop = vi.fn()
    const paper = vi.fn()
    const resume = vi.fn()
    const created = vi.fn()
    vi.stubGlobal('AudioContext', class {
      constructor() { created() }
      currentTime = 1
      state = 'suspended'
      async resume() { resume(); this.state = 'running' }
      sampleRate = 48000
      createBuffer(_: number, size: number) { return { getChannelData: () => new Float32Array(size) } }
      createBufferSource() { return { connect: vi.fn(), start: paper } }
      createOscillator() { return { frequency: param, connect: (node: unknown) => node, start, stop } }
      createGain() { return { gain: param, connect: vi.fn() } }
    })
    setFeedbackPrefs({ hapticsEnabled: false })
    await triggerFeedback('syncDone')
    expect(created).not.toHaveBeenCalled()
    userActivation.hasBeenActive = true
    await triggerFeedback('stamp')
    await triggerFeedback('coin')
    await triggerFeedback('swipeThreshold')
    expect(created).toHaveBeenCalledOnce()
    expect(resume).toHaveBeenCalledOnce()
    expect(start).toHaveBeenCalledTimes(3)
    expect(stop).toHaveBeenCalledTimes(3)
    expect(paper).toHaveBeenCalledOnce()
    expect(vibrate).not.toHaveBeenCalled()
  })

  it('routes haptics to Android plugin and plays Web Audio sound without a second web vibration', async () => {
    vi.resetModules()
    const { triggerFeedback: triggerFresh, setFeedbackPrefs: setPrefsFresh } = await import('../src/lib/feedback')
    native.android.mockReturnValue(true)
    const start = vi.fn()
    const stop = vi.fn()
    const param = { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }
    vi.stubGlobal('AudioContext', class {
      currentTime = 1
      state = 'running'
      async resume() { this.state = 'running' }
      createOscillator() { return { frequency: param, connect: (node: unknown) => node, start, stop } }
      createGain() { return { gain: param, connect: vi.fn() } }
    })
    await triggerFresh('swipeThreshold')
    setPrefsFresh({ hapticsEnabled: false })
    await triggerFresh('shibaoGrab')
    expect(native.feedback.mock.calls).toEqual([
      [{ kind: 'swipeThreshold', sound: false, haptics: true }]
    ])
    expect(start).toHaveBeenCalledOnce()
    expect(vibrate).not.toHaveBeenCalled()
  })

  it('falls back to web when the Android shell lacks the plugin', async () => {
    native.android.mockReturnValue(true)
    native.available.mockReturnValue(false)
    setFeedbackPrefs({ soundEnabled: false })
    await triggerFeedback('complete')
    expect(native.feedback).not.toHaveBeenCalled()
    expect(vibrate).toHaveBeenCalledOnce()
  })
})
