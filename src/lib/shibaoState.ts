import type { CloudSyncPhase } from '../domain/sync/cloudSync'
import type { FeedbackKind } from './feedback'
import { persistBrowserPreference } from '../domain/sync/settingsSync'

export interface ShibaoPrefs {
  visible: boolean
  quiet: boolean
}

const KEY = 'rishi-shibao'
const defaults: ShibaoPrefs = { visible: true, quiet: false }

export function getShibaoPrefs(): ShibaoPrefs {
  const raw = globalThis.localStorage?.getItem(KEY)
  if (!raw) return { ...defaults }
  try {
    const saved = JSON.parse(raw)
    return { visible: saved?.visible !== false, quiet: saved?.quiet === true }
  } catch {
    console.warn('[rishi] Invalid Shibao preferences, using defaults')
    return { ...defaults }
  }
}

export function setShibaoPrefs(patch: Partial<ShibaoPrefs>): ShibaoPrefs {
  const next = { ...getShibaoPrefs(), ...patch }
  localStorage.setItem(KEY, JSON.stringify(next))
  persistBrowserPreference('pref:shibao', next)
  return next
}

/** 进度用比例，1 为 100%。无消费日须主动标记，不能仅凭零笔支出断定。 */
export interface ShibaoSnapshot {
  todayExpenseCount?: number
  noSpendDay?: boolean
  budgetProgress?: number
  overBudget?: boolean
  recognizing?: boolean
  importing?: boolean
  syncPhase?: CloudSyncPhase
  savingsProgress?: number
  savingsReached?: boolean
}

export type ShibaoMood = 'idle' | 'content' | 'busy' | 'syncing' | 'waiting' | 'careful' | 'saving' | 'proud'
export type ShibaoProp = 'seal' | 'abacus' | 'lantern' | 'pouch'
export type ShibaoAction = 'openImport' | 'openBudget' | 'openSavings' | 'quiet'
export interface ShibaoBubble {
  text: string
  action?: ShibaoAction
}

interface Scene {
  mood: ShibaoMood
  prop: ShibaoProp
  bubble: ShibaoBubble
}

// 保留到整数百分比，不把尚未达成的目标四舍五入成 100%。
function percent(ratio: number) {
  return Math.floor((ratio + Number.EPSILON) * 100) + '%'
}

// 手头的任务和同步提示优先，避免在账目尚未确定时播报金额进度。
function sceneFor(s: ShibaoSnapshot): Scene {
  if (s.importing || s.recognizing) {
    return { mood: 'busy', prop: 'abacus', bubble: { text: s.importing ? '正在把账单排成行。' : '正在辨认票据上的小字。' } }
  }
  if (s.syncPhase === 'syncing') {
    return { mood: 'syncing', prop: 'lantern', bubble: { text: '正和云端对账。' } }
  }
  if (s.syncPhase === 'error' || s.syncPhase === 'offline') {
    const text = s.syncPhase === 'offline' ? '等网络回来再同步。' : '同步没成功，稍后再试试。'
    return { mood: 'waiting', prop: 'lantern', bubble: { text } }
  }
  if (s.overBudget || (s.budgetProgress ?? 0) > 1) {
    return { mood: 'careful', prop: 'abacus', bubble: { text: '支出超过预算了，一起看看明细？', action: 'openBudget' } }
  }
  if (s.savingsReached || (s.savingsProgress ?? 0) >= 1) {
    return { mood: 'proud', prop: 'pouch', bubble: { text: '攒够了，给这个日子盖枚朱印。', action: 'openSavings' } }
  }
  if (s.budgetProgress !== undefined && s.budgetProgress >= 0.8) {
    const text = '预算已用 ' + percent(s.budgetProgress) + '。'
    return { mood: 'careful', prop: 'abacus', bubble: { text, action: 'openBudget' } }
  }
  if (s.noSpendDay) {
    return { mood: 'content', prop: 'seal', bubble: { text: '今天的无消费印章，收好啦。', action: 'quiet' } }
  }
  if (s.savingsProgress !== undefined && s.savingsProgress > 0) {
    const text = '小钱袋装到 ' + percent(s.savingsProgress) + ' 了。'
    return { mood: 'saving', prop: 'pouch', bubble: { text, action: 'openSavings' } }
  }
  if (s.todayExpenseCount) {
    return { mood: 'content', prop: 'seal', bubble: { text: '今天记了 ' + s.todayExpenseCount + ' 笔支出。', action: 'openImport' } }
  }
  return { mood: 'idle', prop: 'seal', bubble: { text: '有账单的话，可以从这里导入。', action: 'openImport' } }
}

export const SHIBAO_COMBO_MS = 1200

// grabbed 由松手结束，其他动作到期后用 tick 复位。
const poses = {
  wave: { ms: 650, feedback: 'shibaoTap', lines: [] },
  stamp: { ms: 480, feedback: 'stamp', lines: ['落印，这笔收好了。', '印泥还没干呢。'] },
  combo2: { ms: 720, feedback: 'shibaoCombo2', lines: ['两枚小印，刚好一对。', '笃笃，听见了。'] },
  combo3: { ms: 900, feedback: 'shibaoCombo3', lines: ['第三枚印，藏在尾巴下。', '再印就要盖到鼻尖了。'] },
  petting: { ms: 1100, feedback: 'shibaoPet', lines: ['耳朵上的纸屑掉了。', '手心暖暖的。'] },
  grabbed: { ms: Infinity, feedback: 'shibaoGrab', lines: ['搬到哪一角？', '我把印泥盒抱紧了。'] },
  landing: { ms: 400, feedback: 'shibaoLand', lines: ['这里刚好放得下我。', '落在格子里了。'] },
  cheer: { ms: 1050, feedback: 'shibaoCheer', lines: ['这一天，值得圈起来。', '留一枚红印作纪念。'] },
  sleepy: { ms: 1800, feedback: null, lines: ['我把灯调暗一点。', '小印章也要歇一会儿。'] }
} as const satisfies Record<string, { ms: number; feedback: FeedbackKind | null; lines: readonly string[] }>

export type ShibaoPose = keyof typeof poses
export type ShibaoEvent = 'tap' | 'tick' | 'reset' | Exclude<ShibaoPose, 'wave' | 'combo2' | 'combo3'>

export interface ShibaoState {
  pose: ShibaoPose | null
  poseUntil: number
  combo: number
  comboUntil: number
  sequence: number
}

export const initialShibaoState: Readonly<ShibaoState> = {
  pose: null, poseUntil: 0, combo: 0, comboUntil: 0, sequence: 0
}

/** now 为同一时钟的毫秒值。无内置定时器，旧 tick 不会清掉新动作。 */
export function nextShibaoState(state: ShibaoState, event: ShibaoEvent, now: number): ShibaoState {
  if (event === 'reset') return initialShibaoState
  const previous = now < state.comboUntil ? state.combo : 0
  if (event === 'tick') {
    const pose = now < state.poseUntil ? state.pose : null
    if (pose === state.pose && previous === state.combo) return state
    return { ...state, pose, poseUntil: pose ? state.poseUntil : 0, combo: previous, comboUntil: previous ? state.comboUntil : 0 }
  }
  if (state.pose === 'grabbed' && event !== 'landing') return state
  const combo = event === 'tap' ? previous + 1 : 0
  const pose = event !== 'tap' ? event : combo === 1 ? 'wave' : combo === 2 ? 'combo2' : 'combo3'
  return {
    pose, poseUntil: now + poses[pose].ms,
    combo, comboUntil: combo ? now + SHIBAO_COMBO_MS : 0,
    sequence: state.sequence + 1
  }
}

/** 仅在 sequence 增加时触发一次 feedback；账本快照变化本身无副作用。 */
export function deriveShibao(snapshot: ShibaoSnapshot, state = initialShibaoState, prefs = defaults) {
  const scene = sceneFor(snapshot)
  const pose = prefs.visible && !prefs.quiet ? state.pose : null
  const effect = pose && poses[pose]
  const lines = effect?.lines
  const bubble: ShibaoBubble = lines?.length
    ? { text: lines[(state.sequence - 1) % lines.length], action: 'quiet' }
    : scene.bubble
  return {
    visible: prefs.visible, mood: scene.mood, prop: scene.prop, pose,
    bubble: prefs.visible && !prefs.quiet ? bubble : null,
    feedback: effect?.feedback ?? null
  }
}
