import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  SHIBAO_COMBO_MS, deriveShibao, getShibaoPrefs, initialShibaoState, nextShibaoState, setShibaoPrefs
} from '../src/lib/shibaoState'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('拾宝的账本快照', () => {
  it('distinguishes an empty ledger, expenses and an explicit no-spend day', () => {
    expect(deriveShibao({ todayExpenseCount: 0 })).toMatchObject({ mood: 'idle', bubble: { action: 'openImport' } })
    expect(deriveShibao({ todayExpenseCount: 3 }).bubble?.text).toContain('3 笔')
    expect(deriveShibao({ noSpendDay: true })).toMatchObject({ mood: 'content', prop: 'seal', bubble: { action: 'quiet' } })
  })

  it('uses the actual sync phases and prioritizes pending work before progress', () => {
    const snapshot = { savingsReached: true, overBudget: true }
    expect(deriveShibao({ ...snapshot, recognizing: true }).mood).toBe('busy')
    expect(deriveShibao({ ...snapshot, importing: true, syncPhase: 'syncing' }).bubble?.text).toContain('账单')
    expect(deriveShibao({ ...snapshot, syncPhase: 'syncing' })).toMatchObject({ mood: 'syncing', prop: 'lantern' })
    for (const syncPhase of ['offline', 'error'] as const) {
      expect(deriveShibao({ ...snapshot, syncPhase }).mood).toBe('waiting')
    }
    expect(deriveShibao({ ...snapshot, syncPhase: 'idle' }).bubble?.action).toBe('openBudget')
  })

  it('uses ratios for progress, respects explicit flags and distinguishes a full budget from overspending', () => {
    expect(deriveShibao({ budgetProgress: 0.79 }).mood).toBe('idle')
    expect(deriveShibao({ budgetProgress: 0.8 })).toMatchObject({ mood: 'careful', prop: 'abacus' })
    expect(deriveShibao({ budgetProgress: 1 }).bubble?.text).toContain('100%')
    expect(deriveShibao({ budgetProgress: 1.01 }).bubble?.text).toContain('超过')
    expect(deriveShibao({ savingsProgress: 0.5 })).toMatchObject({ mood: 'saving', prop: 'pouch', bubble: { action: 'openSavings' } })
    expect(deriveShibao({ savingsProgress: 0.29 }).bubble?.text).toContain('29%')
    expect(deriveShibao({ savingsProgress: 0.999 }).bubble?.text).toContain('99%')
    expect(deriveShibao({ savingsProgress: 1 }).mood).toBe('proud')
    expect(deriveShibao({ savingsReached: true }).mood).toBe('proud')
  })
})

describe('拾宝的动作与偏好', () => {
  it('separates pose expiry from combo expiry and ignores stale ticks', () => {
    const one = nextShibaoState(initialShibaoState, 'tap', 0)
    expect(one).toMatchObject({ pose: 'wave', combo: 1 })
    expect(nextShibaoState(one, 'tick', one.poseUntil)).toMatchObject({ pose: null, combo: 1 })
    const two = nextShibaoState(one, 'tap', 500)
    expect(nextShibaoState(two, 'tick', one.poseUntil)).toBe(two)
    expect(deriveShibao({}, two)).toMatchObject({ pose: 'combo2', feedback: 'shibaoCombo2' })
    const three = nextShibaoState(two, 'tap', 800)
    expect(three).toMatchObject({ pose: 'combo3', combo: 3 })
    expect(nextShibaoState(three, 'tap', 800 + SHIBAO_COMBO_MS).combo).toBe(1)
    expect(nextShibaoState(three, 'tick', three.comboUntil).combo).toBe(0)
    expect(initialShibaoState.sequence).toBe(0)
  })

  it('holds a grab until landing, prevents competing events, and can reset immediately', () => {
    const grab = nextShibaoState(initialShibaoState, 'grabbed', 100)
    expect(nextShibaoState(grab, 'tick', 10000)).toBe(grab)
    expect(nextShibaoState(grab, 'tap', 10001)).toBe(grab)
    expect(nextShibaoState(grab, 'reset', 10002)).toEqual(initialShibaoState)
    const landed = nextShibaoState(grab, 'landing', 10002)
    expect(deriveShibao({}, landed).feedback).toBe('shibaoLand')
    expect(nextShibaoState(landed, 'tick', landed.poseUntil).pose).toBeNull()
  })

  it.each(['stamp', 'petting', 'cheer', 'sleepy'] as const)('%s cancels combos and times out', event => {
    const tap = nextShibaoState(initialShibaoState, 'tap', 0)
    const state = nextShibaoState(tap, event, 1)
    expect(state).toMatchObject({ combo: 0, pose: event })
    expect(deriveShibao({}, state).bubble?.text).toBeTruthy()
    expect(nextShibaoState(state, 'tick', state.poseUntil).pose).toBeNull()
  })

  it('persists each switch, suppresses bubbles, motion and feedback, and recovers invalid JSON', () => {
    const data = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: data.get.bind(data), setItem: data.set.bind(data) })
    const defaults = { visible: true, quiet: false }
    expect(getShibaoPrefs()).toEqual(defaults)
    const tap = nextShibaoState(initialShibaoState, 'tap', 10)
    setShibaoPrefs({ quiet: true })
    expect(deriveShibao({}, tap, getShibaoPrefs())).toMatchObject({ visible: true, bubble: null, pose: null, feedback: null })
    setShibaoPrefs({ visible: false })
    expect(JSON.parse(data.get('rishi-shibao')!)).toEqual({ visible: false, quiet: true })
    expect(deriveShibao({}, tap, setShibaoPrefs({ quiet: false }))).toMatchObject({ visible: false, bubble: null, feedback: null })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    data.set('rishi-shibao', '{')
    expect(getShibaoPrefs()).toEqual(defaults)
    expect(warn).toHaveBeenCalledOnce()
  })
})
