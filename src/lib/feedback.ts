import { Capacitor, registerPlugin } from '@capacitor/core'
import { isNativeAndroid } from './nativeAndroid'
import { readStored } from './localSettingsStore'
import { persistBrowserPreference } from '../domain/sync/settingsSync'

export type FeedbackKind =
  | 'tap' | 'swipeThreshold' | 'stamp' | 'complete' | 'delete' | 'coin' | 'syncDone'
  | 'shibaoTap' | 'shibaoCombo2' | 'shibaoCombo3' | 'shibaoPet' | 'shibaoGrab' | 'shibaoLand' | 'shibaoCheer'

export interface FeedbackPrefs {
  soundEnabled: boolean
  hapticsEnabled: boolean
}

const KEY = 'rishi-feedback'

export function getFeedbackPrefs(): FeedbackPrefs {
  const raw = readStored(KEY)
  let saved: Partial<FeedbackPrefs> | null = null
  if (raw) {
    try {
      saved = JSON.parse(raw)
    } catch {
      console.warn('[rishi] Invalid feedback preferences, using defaults')
    }
  }
  return { soundEnabled: saved?.soundEnabled !== false, hapticsEnabled: saved?.hapticsEnabled !== false }
}

export function setFeedbackPrefs(patch: Partial<FeedbackPrefs>): FeedbackPrefs {
  const next = { ...getFeedbackPrefs(), ...patch }
  persistBrowserPreference('pref:feedback', next)
  return next
}

interface NativeFeedback {
  feedback(options: { kind: FeedbackKind; sound: boolean; haptics: boolean }): Promise<void>
}

const InteractionFeedback = registerPlugin<NativeFeedback>('InteractionFeedback')
const lastPlayed = new Map<FeedbackKind, number>()
let context: AudioContext | undefined
let unlockBound = false

function ensureAudioContext(): AudioContext | undefined {
  if (typeof AudioContext === 'undefined') return undefined
  context ??= new AudioContext()
  return context
}

/** 首次用户手势时立刻预热并 resume AudioContext，避免异步 await 后或 WebView 内静音。 */
export function bindAudioUnlock(): void {
  if (unlockBound || typeof window === 'undefined') return
  unlockBound = true
  const unlock = () => {
    const audio = ensureAudioContext()
    if (audio && audio.state === 'suspended') {
      void audio.resume().catch(() => undefined)
    }
    window.removeEventListener('pointerdown', unlock, true)
    window.removeEventListener('touchstart', unlock, true)
  }
  window.addEventListener('pointerdown', unlock, { capture: true, passive: true })
  window.addEventListener('touchstart', unlock, { capture: true, passive: true })
}

bindAudioUnlock()

// 短促的撞击声：起止频率（Hz）、衰减时长（秒）、震动（毫秒）。过滑动阈值只震动。
const effects: Record<FeedbackKind, [number, number, number, number]> = {
  tap: [820, 380, 0.032, 6],
  swipeThreshold: [0, 0, 0, 12],
  stamp: [275, 68, 0.085, 18],
  complete: [1150, 1520, 0.09, 14],
  delete: [540, 115, 0.065, 12],
  coin: [2480, 2180, 0.14, 10],
  syncDone: [910, 1230, 0.07, 8],
  shibaoTap: [730, 980, 0.05, 6],
  shibaoCombo2: [920, 1390, 0.06, 10],
  shibaoCombo3: [1090, 1820, 0.08, 14],
  shibaoPet: [490, 365, 0.065, 5],
  shibaoGrab: [315, 790, 0.065, 9],
  shibaoLand: [340, 90, 0.055, 14],
  shibaoCheer: [860, 1740, 0.115, 16]
}

function impact(audio: AudioContext, from: number, to: number, duration: number, volume: number) {
  const start = audio.currentTime
  const end = start + duration
  const oscillator = audio.createOscillator()
  const gain = audio.createGain()
  oscillator.type = 'triangle'
  oscillator.frequency.setValueAtTime(from, start)
  oscillator.frequency.exponentialRampToValueAtTime(to, end)
  gain.gain.setValueAtTime(0, start)
  gain.gain.linearRampToValueAtTime(volume, start + 0.002)
  gain.gain.exponentialRampToValueAtTime(0.0001, end)
  oscillator.connect(gain).connect(audio.destination)
  oscillator.start(start)
  oscillator.stop(end)
}

// 指尖擦过纸面的短噪声，直接在缓冲区内衰减至静音。
function paper(audio: AudioContext, duration: number) {
  const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * duration), audio.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) {
    data[i] = (Math.random() - 0.5) * 0.045 * (1 - i / data.length) ** 3
  }
  const source = audio.createBufferSource()
  source.buffer = buffer
  source.connect(audio.destination)
  source.start()
}

async function playSound(kind: FeedbackKind) {
  if (!isNativeAndroid() && navigator.userActivation?.hasBeenActive === false) return
  const audio = ensureAudioContext()
  if (!audio) return
  if (audio.state === 'suspended') await audio.resume()
  const [from, to, duration] = effects[kind]
  if (!from || !duration) return
  const volume = kind === 'tap' ? 0.13 : kind === 'stamp' || kind === 'delete' ? 0.15 : kind === 'coin' || kind === 'complete' || kind === 'syncDone' ? 0.11 : 0.1
  impact(audio, from, to, duration, volume)
  if (kind === 'stamp' || kind === 'delete') paper(audio, kind === 'stamp' ? 0.024 : 0.065)
  if (kind === 'coin') impact(audio, 3870, 3720, 0.075, 0.055)
  if (kind === 'syncDone' || kind === 'complete') {
    const start = audio.currentTime + 0.055
    const osc = audio.createOscillator()
    const g = audio.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(kind === 'syncDone' ? 1480 : 1760, start)
    g.gain.setValueAtTime(0, start)
    g.gain.linearRampToValueAtTime(0.08, start + 0.004)
    g.gain.exponentialRampToValueAtTime(0.0001, start + 0.09)
    osc.connect(g).connect(audio.destination)
    osc.start(start)
    osc.stop(start + 0.09)
  }
}

/** 由手势处理器调用。预览只绕过限频，仍尊重两个独立开关。 */
export async function triggerFeedback(kind: FeedbackKind, options: { preview?: boolean } = {}): Promise<void> {
  bindAudioUnlock()
  const prefs = getFeedbackPrefs()
  const sound = prefs.soundEnabled && kind !== 'swipeThreshold'
  const haptics = prefs.hapticsEnabled
  if (!sound && !haptics) return
  if (!options.preview) {
    const now = performance.now()
    const last = lastPlayed.get(kind)
    if (last !== undefined && now - last < 80) return
    lastPlayed.set(kind, now)
  }
  const tasks: Array<Promise<void>> = []
  if (isNativeAndroid() && Capacitor.isPluginAvailable('InteractionFeedback')) {
    if (haptics) {
      tasks.push(InteractionFeedback.feedback({ kind, sound: false, haptics: true }).catch(error => {
        console.warn('[rishi] InteractionFeedback failed', error)
      }))
    }
    if (sound) {
      tasks.push(playSound(kind).catch(error => {
        console.warn('[rishi] Web Audio feedback failed', error)
      }))
    }
    await Promise.all(tasks)
    return
  }
  if (haptics) globalThis.navigator?.vibrate?.(effects[kind][3])
  if (sound) await playSound(kind).catch(error => {
    console.warn('[rishi] Web Audio feedback failed', error)
  })
}
