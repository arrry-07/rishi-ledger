const DEFAULT_ACCOUNTS = ['微信', '支付宝', '银行卡', '现金']
/** 口语里的付款方式 → 账本里的账户。 */
const ALIASES: Record<string, string> = { 花呗: '支付宝', 余额宝: '支付宝', 零钱通: '微信', 零钱: '微信', 信用卡: '银行卡', 储蓄卡: '银行卡', 刷卡: '银行卡' }
/** 微信读书、微信群这些是名字，不是付款方式。 */
const NOT_ACCOUNT = '(?!读书|群|公众号|小程序|好友|聊)'

export interface Mention { name: string; word: string; index: number }

const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function wordsOf(accounts: string[]): string[] {
  return [...new Set([...accounts, ...Object.keys(ALIASES).filter((word) => accounts.includes(ALIASES[word]))])].sort((a, b) => b.length - a.length)
}

/** 匹配任意一种账户说法的正则片段。 */
export function accountPattern(accounts = DEFAULT_ACCOUNTS): string { return `(?:${wordsOf(accounts).map(escape).join('|') || '(?!)'})${NOT_ACCOUNT}` }

/** 按出现先后列出句子里提到的账户。 */
export function findAccounts(text: string, accounts = DEFAULT_ACCOUNTS): Mention[] {
  return [...text.matchAll(new RegExp(accountPattern(accounts), 'g'))].map((match) => ({ name: accounts.includes(match[0]) ? match[0] : ALIASES[match[0]], word: match[0], index: match.index }))
}

export function defaultAccount(accounts = DEFAULT_ACCOUNTS): string { return DEFAULT_ACCOUNTS.find((name) => accounts.includes(name)) ?? accounts[0] ?? '现金' }
