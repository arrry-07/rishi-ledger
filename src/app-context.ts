import { createContext, useContext } from 'react'
import type { DueRule } from './domain/recurring/scheduler'
import type { CloudSyncState } from './domain/sync/cloudSync'
import type { JournalEntry, LedgerSnapshot, Transaction } from './domain/types'
import type { DownloadProgressEvent, PostUpdateNotice, ReleaseInfo, UpdateCheckResult } from './lib/appUpdate'
import type { FeedbackPrefs } from './lib/feedback'
import type { LedgerIndex } from './lib/ledger'
import type { Look } from './lib/look'
import type { ShibaoPrefs } from './lib/shibaoState'

export const ROUTES = ['today', 'calendar', 'insights', 'review', 'savings', 'settings'] as const
export type Route = (typeof ROUTES)[number]
export const ROUTE_NAMES: Record<Route, string> = { today: '今日', calendar: '月历', insights: '洞察', review: '回顾', savings: '攒钱', settings: '设置' }

export type Layer =
  | { kind: 'day'; date: string }
  | { kind: 'compose'; date: string; files?: File[] }
  | { kind: 'import'; initialImages?: Blob[] }
  | { kind: 'tx'; record: Transaction }
  | { kind: 'journal'; record: JournalEntry }
  | { kind: 'photos'; ids: string[]; index: number }
  | { kind: 'update'; pushed?: boolean }
  | { kind: 'post-update'; notice: PostUpdateNotice }

export interface InAppUpdateState {
  phase: 'idle' | 'downloading' | 'permission-required' | 'installer-launched' | 'web-downloaded' | 'error'
  version: string | null
  progress: DownloadProgressEvent | null
  filePath: string | null
  fileName: string | null
  error: string
}

export interface AppContextValue {
  snapshot: LedgerSnapshot
  ix: LedgerIndex
  look: Look
  setLook: (patch: Partial<Look>) => void
  feedbackPrefs: FeedbackPrefs
  setFeedbackPrefs: (patch: Partial<FeedbackPrefs>) => void
  shibaoPrefs: ShibaoPrefs
  setShibaoPrefs: (patch: Partial<ShibaoPrefs>) => void
  setBusyActivity: (patch: { recognizing?: boolean; importing?: boolean }) => void
  refresh: () => Promise<void>
  feedback?: string
  toast: (message: string, undoable?: boolean) => void
  go: (route: Route, target?: string) => void
  /** 在今日页打开某一天 */
  openDay: (date: string) => void
  /** 打开一层抽屉或大图，叠在已有的上面 */
  open: (layer: Layer) => void
  lock: () => void
  hasPin: boolean
  syncState: CloudSyncState
  /** 到期等用户决定的固定收支 */
  dueRules: DueRule[]
  appVersion: string
  appBuild: string | null
  appUpdate: UpdateCheckResult | null
  checkingUpdate: boolean
  dismissedUpdateVersion: string | null
  updateInstallState: InAppUpdateState
  checkUpdate: (options?: { silent?: boolean }) => Promise<UpdateCheckResult>
  dismissUpdate: (version: string) => void
  startInAppUpdate: (release?: ReleaseInfo) => Promise<void>
  cancelInAppUpdate: () => void
  retryInAppInstall: () => Promise<void>
  openInstallPermission: () => Promise<void>
  openUpdateDrawer: (options?: { pushed?: boolean }) => void
}

export const AppContext = createContext<AppContextValue | null>(null)

export function useApp(): AppContextValue {
  const value = useContext(AppContext)
  if (!value) throw new Error('useApp 只能在 App 里使用')
  return value
}
