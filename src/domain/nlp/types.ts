import type { FlowType } from '../types'

export type ParseSource = 'local' | 'ai'

export interface NLPContext {
  date?: string
  time?: string
  accounts?: string[]
  categories?: string[]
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
}
