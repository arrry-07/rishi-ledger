import { deduplicateTransactions } from '../csv/deduplicator'
import { addDays } from '../../lib/date'
import type { Account, AccountKind, Transaction } from '../types'
import type { DuplicateKind, DuplicateReference, ReviewRow } from './types'

type Comparable = Pick<Transaction, 'id' | 'date' | 'time' | 'amountCents' | 'type' | 'accountId' | 'categoryId' | 'note'>
type Entry = {
  row: Comparable
  source: DuplicateReference['source']
  importSource: Transaction['source']
  tableOrigin?: string
  timeEstimated?: boolean
  merchant: string[]
  words: string[]
  tokens: Set<string>
  brands: string[]
  meanings: string[]
}
type Match = { entry: Entry; kind: DuplicateKind; reason: string; rank: number }

const generic = /^(?:账单导入|支付|消费|转账|收入|支出|扫码|付款|收款|微信|支付宝|微信支付|银行卡|现金|订单|商品|交易|购物|其他|未知|费用|退款|网购|外卖|分店|门店|商户|小荷包|自动攒|转入|转出|零钱|余额宝|餐饮|早餐|午[饭餐]|晚[饭餐]|咖啡|奶茶|打车|超市|便利店|购书|工资|奖金|报销)$/
const brandAliases: [string, RegExp][] = [
  ['瑞幸', /瑞幸|luckin/i], ['星巴克', /星巴克|starbucks/i], ['麦当劳', /麦当劳|mcdonald/i],
  ['肯德基', /肯德基|kfc/i], ['滴滴', /滴滴|didi/i], ['山姆', /山姆|sam'?s\s*club/i],
  ['饿了么', /饿了么|ele\.?me/i], ['美团', /美团|meituan/i], ['罗森', /罗森|lawson/i]
]
const meaningAliases: [string, RegExp][] = [
  ['外卖餐饮', /美团外卖|饿了么|京东外卖|外卖|吃饭|食堂|餐厅|饭店|早[餐饭]|午[餐饭]|晚[餐饭]|快餐|盒饭/],
  ['咖啡茶饮', /瑞幸|luckin|星巴克|starbucks|咖啡|拿铁|美式|奶茶|茶饮|喜茶|奈雪/i],
  ['打车出行', /滴滴|didi|高德打车|曹操出行|打车|出租车|网约车/i],
  ['商超消费', /超市|便利店|商超|山姆|罗森|lawson|永辉|盒马|沃尔玛|walmart/i]
]

function keywords(value: string): string[] {
  const words = value.normalize('NFKC').toLowerCase()
    .replace(/股份有限公司|有限责任公司|有限公司|快捷支付|平台代收/g, ' ')
    .match(/[\p{L}\d]+/gu) ?? []
  return [...new Set(words.filter(word => word.length >= 2 && !/^\d+$/.test(word) && !generic.test(word)))]
}

function entryFor(row: Comparable, source: Entry['source'], importSource: Entry['importSource'], counterparty = ''): Entry {
  const meaningful = keywords([counterparty, row.note].join(' · '))
  // 标准账单和本地表格把交易对象追加在备注末尾。
  const merchant = keywords(counterparty || (source === 'existing' && row.note.includes(' · ') ? row.note.split(' · ').at(-1)! : ''))
  const tokens = new Set(meaningful.flatMap(word => [
    word, ...Array.from(word.matchAll(/(?=(\p{Script=Han}{2}))/gu), match => match[1]).filter(token => !generic.test(token))
  ]))
  const description = (counterparty + ' ' + row.note).normalize('NFKC')
  const matching = (aliases: [string, RegExp][]) => aliases.filter(([, pattern]) => pattern.test(description)).map(([label]) => label)
  return { row, source, importSource, merchant, words: meaningful, tokens, brands: matching(brandAliases), meanings: matching(meaningAliases) }
}

function strongWords(left: string[], right: string[]): boolean {
  return left.some(a => right.some(b => {
    const [short, long] = a.length <= b.length ? [a, b] : [b, a]
    if (long.includes(short)) return true
    const pairs = (word: string) => new Set(Array.from(word.matchAll(/(?=(\p{Script=Han}{2}))/gu), match => match[1])
      .filter(token => !generic.test(token)))
    const aPairs = pairs(a)
    const bPairs = pairs(b)
    const common = [...aPairs].filter(token => bPairs.has(token)).length
    return common >= 2 && 2 * common / (aPairs.size + bPairs.size) >= 0.7
  }))
}

function minute(time: string): number | undefined {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
}

function matchEntry(current: Entry, previous: Entry, dayOffset: number, pendingFlow: boolean, accounts: Map<string, Account>): Match | undefined {
  const a = minute(current.row.time), b = minute(previous.row.time)
  const gap = a === undefined || b === undefined || current.timeEstimated || previous.timeEstimated
    ? undefined : Math.abs(a - b - dayOffset * 1440)
  const overlap = [...current.tokens].some(token => previous.tokens.has(token))
  const crossSource = current.importSource !== previous.importSource
    || Boolean(current.tableOrigin && previous.tableOrigin && current.tableOrigin !== previous.tableOrigin)
  const sameAccount = Boolean(current.row.accountId && current.row.accountId === previous.row.accountId)
  const brand = current.brands.find(label => previous.brands.includes(label))
  const meaning = current.meanings.find(label => previous.meanings.includes(label))
  const sameCategory = Boolean(current.row.categoryId && current.row.categoryId === previous.row.categoryId
    && !/^cat-(?:other|transfer)(?:-|$)/.test(current.row.categoryId))
  const walletOrBank = (kind?: AccountKind) => kind === 'wechat' || kind === 'alipay' || kind === 'bank'
  const compatibleChannel = !sameAccount && walletOrBank(accounts.get(current.row.accountId)?.kind)
    && walletOrBank(accounts.get(previous.row.accountId)?.kind)
  const bothMerchantsKnown = current.merchant.length > 0 && previous.merchant.length > 0
  if (!dayOffset && gap !== undefined && gap <= 2 && crossSource && !pendingFlow
    && (bothMerchantsKnown ? strongWords(current.merchant, previous.merchant) : strongWords(current.words, previous.words))) {
    return { entry: previous, kind: 'hard', rank: gap, reason: `同日同金额、同方向，时间相差 ${gap} 分钟且商户或备注高度一致` }
  }
  const near = gap !== undefined && gap <= 15
  const contextual = sameCategory && (sameAccount || compatibleChannel)
  if (dayOffset) {
    if (!near || !(overlap || brand || meaning || crossSource && contextual)) return
  } else if (!(sameAccount || overlap || brand || crossSource && gap !== undefined && gap <= 30
    || near && (meaning || contextual))) return
  const amount = '¥' + (current.row.amountCents / 100).toFixed(2)
  const details = [
    dayOffset ? '跨午夜同金额' : '同日同金额', `(${amount})、同方向`,
    gap === undefined ? '' : `，时间相差 ${gap} 分钟`,
    overlap ? '，备注关键词重叠' : '',
    brand ? `，品牌线索一致（${brand}）` : '',
    meaning ? `，消费语义相近（${meaning}）` : '',
    sameCategory ? '，账本分类相同' : '',
    sameAccount ? '，账户相同' : compatibleChannel ? '，钱包与银行卡等支付渠道兼容' : '',
    '，疑似重复'
  ].join('')
  const timeScore = gap === undefined ? 0 : Math.max(0, 30 - gap)
  const rank = -(timeScore + (overlap ? 30 : 0) + (brand ? 24 : 0) + (meaning ? 16 : 0)
    + (sameCategory ? 12 : 0) + (sameAccount ? 10 : compatibleChannel ? 6 : 0))
  return { entry: previous, kind: 'soft', rank, reason: details }
}

/** 为重复行记录审核证据。跨来源硬匹配需要更强的时间和商户一致性。 */
export function markDuplicates(rows: ReviewRow[], existing: Transaction[], accounts?: Account[]): ReviewRow[] {
  const live = existing.filter(tx => !tx.deletedAt)
  const accountById = new Map(accounts?.map(account => [account.id, account]))
  const byFingerprint = new Map<string, Entry>()
  const existingByFingerprint = new Map<string, Transaction>()
  const byDayAmount = new Map<string, Entry[]>()
  const key = (row: Comparable, date = row.date) => `${date}|${row.type}|${row.amountCents}`
  const index = (entry: Entry) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.row.date) || !Number.isSafeInteger(entry.row.amountCents) || entry.row.amountCents <= 0) return
    const bucket = key(entry.row)
    const previous = byDayAmount.get(bucket)
    if (previous) previous.push(entry)
    else byDayAmount.set(bucket, [entry])
  }
  for (const tx of live) {
    const entry = entryFor(tx, 'existing', tx.source)
    if (tx.fingerprint) {
      byFingerprint.set(tx.fingerprint, entry)
      existingByFingerprint.set(tx.fingerprint, tx)
    }
    index(entry)
  }
  return rows.map(row => {
    const candidate = row.candidate
    const entry = entryFor(row, 'batch', candidate.source, candidate.counterparty)
    entry.timeEstimated = candidate.timeEstimated
    entry.tableOrigin = candidate.tableOrigin
    const fingerprint = candidate.fingerprint
    const legacy = 'platform' in candidate && candidate.legacyFingerprint ? existingByFingerprint.get(candidate.legacyFingerprint) : undefined
    const exact = (fingerprint && byFingerprint.get(fingerprint))
      || (legacy && 'platform' in candidate && deduplicateTransactions([candidate], [legacy]).duplicates.length
        ? byFingerprint.get(legacy.fingerprint!) : undefined)
    if (fingerprint && !byFingerprint.has(fingerprint)) byFingerprint.set(fingerprint, entry)

    const pendingFlow = !row.confirmed && (row.flowReviewKind === 'shared_wallet' || row.flowReviewKind === 'uncertain_transfer')
    let match: Match | undefined
    if (exact) match = { kind: 'hard', entry: exact, rank: 0, reason: '单号指纹完全一致' }
    else if ((row.selected || row.flowReviewKind !== 'internal_transfer') && /^\d{4}-\d{2}-\d{2}$/.test(row.date)
      && Number.isSafeInteger(row.amountCents) && row.amountCents > 0) {
      const days = minute(row.time) === undefined ? [0] : [0, -1, 1]
      for (const offset of days) {
        const date = offset ? addDays(row.date, offset) : row.date
        for (const previous of byDayAmount.get(key(row, date)) ?? []) {
          const possible = matchEntry(entry, previous, offset, pendingFlow, accountById)
          if (possible && (!match || (possible.kind !== match.kind ? possible.kind === 'hard' : possible.rank < match.rank))) match = possible
        }
      }
    }

    const previous = match?.entry.row
    const duplicateOf = previous && match ? {
      id: previous.id, source: match.entry.source, date: previous.date, time: previous.time, amountCents: previous.amountCents,
      note: previous.note, accountName: accountById.get(previous.accountId)?.name
    } : undefined
    const sameMatch = duplicateOf && row.duplicateOf?.id === duplicateOf.id && row.duplicateOf.source === duplicateOf.source
    const aiDupVerdict = sameMatch && match?.kind === 'soft' ? row.aiDupVerdict : undefined
    const duplicateKind = aiDupVerdict === 'distinct' ? undefined : match?.kind
    const previouslyBlocked = row.duplicateKind === 'hard' && !match
      && (row.flowReviewKind !== 'internal_transfer' || row.type === 'transfer')
    const selected = duplicateKind !== 'hard' && (row.selected || previouslyBlocked)
      && (duplicateKind !== 'soft' || sameMatch || pendingFlow)
    if (selected && (!pendingFlow || row.confirmed)) index(entry)
    return {
      ...row, duplicateKind, selected, duplicateOf, duplicateReason: match?.reason,
      aiDupVerdict, aiDupReason: aiDupVerdict ? row.aiDupReason : undefined
    }
  })
}
