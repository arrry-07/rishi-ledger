import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  SPRINGS, SpringDriver, applyRubberBand, isEdgeBackGesture, sampleSpringKeyframes, undoRubberBand
} from '../src/lib/spring'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('spring trajectory', () => {
  it.each(Object.keys(SPRINGS) as (keyof typeof SPRINGS)[])('%s settles exactly with evenly spaced frames', preset => {
    const { values, duration } = sampleSpringKeyframes(preset, { from: 30, to: -20 })
    expect(values[0]).toBe(30)
    expect(values.at(-1)).toBe(-20)
    expect(values.every(Number.isFinite)).toBe(true)
    expect(duration).toBeCloseTo((values.length - 1) * 1000 / 60)
    expect(duration).toBeLessThan(1200)
  })

  it('uses the two real roots for critical, while pop overshoots', () => {
    const { values } = sampleSpringKeyframes('critical')
    expect(values[6]).toBeCloseTo(1 - 21 * Math.exp(-2) + 20 * Math.exp(-2.1), 10)
    expect(values).toEqual([...values].sort((a, b) => a - b))
    expect(Math.max(...sampleSpringKeyframes('pop').values)).toBeGreaterThan(1.07)
  })

  it('keeps velocity at equal endpoints, but rests immediately with no velocity', () => {
    expect(sampleSpringKeyframes('press', { from: 2, to: 2 })).toEqual({ values: [2], duration: 0 })
    expect(sampleSpringKeyframes('press', { from: 2, to: 2, velocity: -10 }).values[1]).toBeLessThan(2)
    expect(() => sampleSpringKeyframes('slow', { from: NaN })).toThrow(RangeError)
  })

  it('carries displayed position and velocity across target changes, and survives a background pause', () => {
    let now = 0
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    let tick: FrameRequestCallback
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { tick = fn; return 0 })
    const cancel = vi.fn()
    vi.stubGlobal('cancelAnimationFrame', cancel)
    const stop = vi.fn()
    const update = vi.fn()
    const driver = new SpringDriver(0, update, stop)
    driver.start(1, 'pop', 4)
    tick!(now = 50)
    const { value, velocity } = driver
    expect(value).toBeCloseTo(sampleSpringKeyframes('pop', { velocity: 4 }).values[3])
    expect(velocity).toBeGreaterThan(0)
    driver.start(0, 'critical')
    expect(cancel).toHaveBeenCalledWith(0)
    tick!(now)
    expect(driver.value).toBeCloseTo(value)
    expect(driver.velocity).toBeCloseTo(velocity)
    expect(stop).not.toHaveBeenCalled()
    tick!(now = 3600000)
    expect(update).toHaveBeenLastCalledWith(0, 0)
    driver.stop()
    expect(stop.mock.calls).toEqual([[true]])
    driver.start(5, 'slow', 20)
    driver.stop()
    driver.stop()
    expect(driver.velocity).toBe(0)
    expect(stop.mock.calls).toEqual([[true], [false]])
  })
})

describe('swipe', () => {
  it.each([-1, 1])('damps and undoes excess in direction %i up to the cap', sign => {
    for (const px of [12, 50, 75, 150]) {
      const displayed = applyRubberBand(sign * px, 50, 92)
      expect(displayed).toBeCloseTo(sign * (px <= 50 ? px : 50 + (px - 50) * 0.42))
      expect(undoRubberBand(displayed, 50, 92)).toBeCloseTo(sign * px)
    }
    expect(applyRubberBand(sign * 900, 50, 92)).toBe(sign * 92)
    expect(undoRubberBand(sign * 100, 50, 92)).toBe(sign * 150)
  })

  it('reserves both system edges, excluding the exact boundaries', () => {
    expect([31, 32, 328, 329].map(x => isEdgeBackGesture(x, 360))).toEqual([true, false, false, true])
    expect(isEdgeBackGesture(10, 360, 8)).toBe(false)
  })
})
