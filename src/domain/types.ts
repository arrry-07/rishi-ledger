export type FlowType = 'income' | 'expense' | 'transfer'
export type AccountKind = 'wechat' | 'alipay' | 'bank' | 'cash' | 'other'
export type RecordSource = 'manual' | 'nlp_local' | 'nlp_ai' | 'csv_wechat' | 'csv_alipay' | 'recurring' | 'file_local' | 'file_ai' | 'auto_notify'

export interface SyncFields {
  id: string
  updatedAt: number
  deletedAt: number | null
}

export interface Account extends SyncFields {
  name: string
  kind: AccountKind
  initialBalanceCents: number
  includeInNetWorth: boolean
  sortOrder: number
}

export interface Category extends SyncFields {
  name: string
  flow: 'expense' | 'income'
  icon: string
  colorToken: string
  monthlyBudgetCents: number | null
  sortOrder: number
}

export interface Transaction extends SyncFields {
  date: string
  time: string
  type: FlowType
  amountCents: number
  categoryId: string
  accountId: string
  targetAccountId?: string
  note: string
  tags: string[]
  worthy: boolean
  linkedJournalId?: string
  /** 挂在这笔账上的照片；旧数据没有这个字段 */
  assetIds?: string[]
  source: RecordSource
  fingerprint?: string
  importBatchId?: string
}

export interface JournalEntry extends SyncFields {
  date: string
  title: string
  body: string
  mood?: string
  tags: string[]
  assetIds: string[]
  linkedTxIds: string[]
  highlight: boolean
}

export interface MediaAsset extends SyncFields {
  sha256: string
  mimeType: 'image/webp' | 'image/jpeg'
  blob: Blob
  thumbBlob: Blob
  width: number
  height: number
  sizeBytes: number
  createdAt: number
}

export interface RecurringRule extends SyncFields {
  title: string
  type: 'income' | 'expense'
  amountCents: number
  categoryId: string
  accountId: string
  cadence: 'daily' | 'weekly' | 'monthly'
  dayOfPeriod: number | null
  autoPost: boolean
  enabled: boolean
  /** 从哪天起算到期：新建或重新启用的那天。旧规则没有 */
  startDate?: string
  /** 处理到哪一期，入账和跳过都算 */
  lastTriggeredDate: string | null
}

export interface SavingsDeposit {
  id: string
  date: string
  amountCents: number
  note?: string
  /** 同步时间戳与软删标记；旧数据可能没有这两个字段 */
  updatedAt?: number
  deletedAt?: number | null
}

export interface SavingsGoal extends SyncFields {
  name: string
  targetCents: number
  currentCents: number
  deadline: string
  linkedAccountId?: string
  /** 存入为正，取出为负；currentCents 还可能含没有明细的起始金额 */
  deposits: SavingsDeposit[]
  /** 买到的日期；旧数据没有这个字段 */
  boughtAt?: string
}

export interface AppMetaRecord {
  key: string
  value: unknown
  updatedAt: number
}

export interface LedgerSnapshot {
  accounts: Account[]
  categories: Category[]
  transactions: Transaction[]
  journalEntries: JournalEntry[]
  assets: MediaAsset[]
  recurringRules: RecurringRule[]
  savingsGoals: SavingsGoal[]
  meta: AppMetaRecord[]
}

export type LedgerCollection = keyof Omit<LedgerSnapshot, 'meta'>

export const ledgerCollections: LedgerCollection[] = [
  'accounts',
  'categories',
  'transactions',
  'journalEntries',
  'assets',
  'recurringRules',
  'savingsGoals'
]

export interface AccountBalance {
  accountId: string
  balanceCents: number
  inflowCents: number
  outflowCents: number
}

export interface DateRange {
  from: string
  to: string
}
