import type { ImportedTransaction } from '../csv/deduplicator'
import type { AIConfig } from '../nlp/aiAdapter'
import type { NLPContext } from '../nlp/types'
import type { LedgerSnapshot, Transaction } from '../types'

export type FileFormat = 'xlsx' | 'xls' | 'csv' | 'tsv' | 'zip' | 'pdf' | 'docx' | 'txt' | 'md' | 'json' | 'image'
export interface ImportFile { name: string; bytes: Uint8Array; type?: string }
export interface ImportEngines {
  pdf?: PdfEngine
  xls?: { readXls(bytes: Uint8Array): Promise<string[][][]> }
}
export interface PdfOptions { maxPages?: number; maxImageSide?: number; minTextCharsPerPage?: number }
export interface PdfExtraction {
  textPages: Array<{ page: number; text: string }>
  scannedPageImages: Array<{ page: number; blob: Blob }>
  totalPages: number
  truncated: boolean
}
export interface PdfEngine {
  extractPdf(bytes: Uint8Array, options?: PdfOptions): Promise<PdfExtraction>
}

export type ImportCandidate = (ImportedTransaction | (
  Pick<ImportedTransaction, 'date' | 'time' | 'amountCents' | 'type' | 'category' | 'account' | 'targetAccount' | 'note' | 'counterparty'>
  & { source: 'file_local' | 'file_ai'; fingerprint?: string }
)) & { sourceSnippet?: string; check?: string }

/** 本地预检结果。只有调用 AI 适配器后才会外发选中的材料。 */
export interface Extraction {
  candidates: ImportCandidate[]
  tables: string[][][]
  texts: string[]
  images: Blob[]
  warnings: string[]
}
export interface AIImportOptions {
  config?: AIConfig
  context?: NLPContext
  /** 只有调用方明确允许，才可将杂乱表的脱敏全文交给模型。 */
  allowMessyTableText?: boolean
  timeoutMs?: number
  signal?: AbortSignal
}
export interface ImportResult { candidates: ImportCandidate[]; warnings: string[] }
export type ReviewBucket = 'needs_check' | 'duplicate' | 'ready' | 'ignored'
export type DuplicateKind = 'hard' | 'soft'
export type ReviewRow = Pick<Transaction, 'date' | 'time' | 'type' | 'amountCents' | 'categoryId' | 'accountId' | 'targetAccountId' | 'note'> & {
  id: string
  candidate: ImportCandidate
  duplicateKind?: DuplicateKind
  selected: boolean
  confirmed: boolean
}
export type ReviewLedger = Pick<LedgerSnapshot, 'transactions' | 'accounts' | 'categories'>
export interface ReviewSession {
  rows: ReviewRow[]
  ledger: ReviewLedger
}
export interface CommitPayload {
  transactions: Transaction[]
  importBatchId: string
  estimatedCloudDeltaBytes: number
  cloudWarning: boolean
}
