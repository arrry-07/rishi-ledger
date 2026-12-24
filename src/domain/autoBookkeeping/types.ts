export interface AutoBookPrefs {
  enabled: boolean
  mode: 'auto' | 'review'
  useAiEnrich: boolean
  packages: string[]
  ignoreKeywords: string[]
  updatedAt: number
}

export interface PaymentNotification {
  key: string
  packageName: string
  title: string
  text: string
  postedAt: number
}

export interface ParsedPaymentNotification {
  type: 'expense' | 'income'
  amountCents: number
  platform: string
  accountName: string
  merchant: string
  categoryName: string
  date: string
  time: string
  fingerprint: string
  rawSummary: string
  confidence: 'high' | 'medium'
}

export interface PendingAutoBookEntry extends ParsedPaymentNotification {
  id: string
}

export const AUTO_BOOK_PREFS_KEY = 'pref:autoBook'
export const AUTO_BOOK_PENDING_KEY = 'autoBookPending'

// Keep in sync with the native service allowlist. Configuration can narrow it.
export const PAYMENT_PLATFORMS = {
  'com.tencent.mm': { id: 'wechat', name: '微信' },
  'com.eg.android.AlipayGphone': { id: 'alipay', name: '支付宝' },
  'com.unionpay': { id: 'unionpay', name: '云闪付' },
  'cmb.pb': { id: 'cmb', name: '招商银行' },
  'com.icbc': { id: 'icbc', name: '工商银行' },
  'com.chinamworld.bocmbci': { id: 'boc', name: '中国银行' },
  'com.chinamworld.main': { id: 'ccb', name: '建设银行' },
  'com.android.bankabc': { id: 'abc', name: '农业银行' },
  'com.bankcomm.Bankcomm': { id: 'bocom', name: '交通银行' },
  'com.pingan.paces.ccms': { id: 'pingan', name: '平安银行' },
  'com.ecitic.bank.mobile': { id: 'citic', name: '中信银行' }
} as const

export const DEFAULT_PACKAGES = Object.freeze(Object.keys(PAYMENT_PLATFORMS))

export const DEFAULT_AUTO_BOOK_PREFS: Readonly<Omit<AutoBookPrefs, 'packages' | 'ignoreKeywords'>> & {
  readonly packages: readonly string[]
  readonly ignoreKeywords: readonly string[]
} = Object.freeze({
  enabled: false,
  mode: 'auto',
  useAiEnrich: true,
  packages: DEFAULT_PACKAGES,
  ignoreKeywords: Object.freeze([]),
  updatedAt: 0
})

export function normalizeAutoBookPrefs(prefs?: Partial<AutoBookPrefs>): AutoBookPrefs {
  const packages = Array.isArray(prefs?.packages) ? prefs.packages : DEFAULT_PACKAGES
  const keywords = Array.isArray(prefs?.ignoreKeywords) ? prefs.ignoreKeywords : []
  const updatedAt = prefs?.updatedAt ?? 0
  return {
    enabled: prefs?.enabled === true,
    mode: prefs?.mode === 'review' ? 'review' : 'auto',
    useAiEnrich: prefs?.useAiEnrich !== false,
    packages: [...new Set(packages)].filter(name => typeof name === 'string' && Object.hasOwn(PAYMENT_PLATFORMS, name)),
    ignoreKeywords: [...new Set(keywords.filter(word => typeof word === 'string').map(word => word.trim()).filter(Boolean))],
    updatedAt: Number.isSafeInteger(updatedAt) && updatedAt >= 0 ? updatedAt : 0
  }
}
