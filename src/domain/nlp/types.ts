import type { Category, FlowType } from '../types'

export type ParseSource = 'local' | 'ai'

export interface NLPContext {
  date?: string
  time?: string
  accounts?: string[]
  categories?: string[]
  categoryRows?: readonly Pick<Category, 'id' | 'name' | 'flow' | 'deletedAt'>[]
}

export interface AmountOption {
  label: string
  amountCents: number
}

export interface TransactionDraft {
  id: string
  date: string
  time: string
  type: FlowType
  amountCents: number
  category: string
  account: string
  targetAccount?: string
  note: string
  tags: string[]
  worthy: boolean
  source: ParseSource
  linkedJournalIndex?: number
  /** 需要用户核对的原因，只在确认卡上提示，不入库 */
  check?: string
  /** 存在单价/AA 等歧义时的备选金额（仅预览切换，不入库） */
  amountOptions?: AmountOption[]
}

export interface JournalDraft {
  id: string
  date: string
  title: string
  body: string
  mood?: string
  tags: string[]
  highlight: boolean
  linkedTransactionIndexes: number[]
  source: ParseSource
}

export interface QueryDSL {
  dateRange?: { from: string; to: string }
  flow?: 'income' | 'expense' | 'transfer' | 'net'
  categoryNames?: string[]
  accountNames?: string[]
  worthyOnly?: boolean
  aggregation: 'sum' | 'avg' | 'count' | 'compare'
  /** 平均按天算，不填则按笔算 */
  perDay?: boolean
  compareRange?: { from: string; to: string }
}

export interface ParseResult {
  kind: 'entry' | 'query'
  source: ParseSource
  rawText: string
  transactions: TransactionDraft[]
  journals: JournalDraft[]
  query?: QueryDSL
  hint?: string
  /** 需要告诉用户的事：没认出的查询条件、多出来的日期 */
  notices?: string[]
}
