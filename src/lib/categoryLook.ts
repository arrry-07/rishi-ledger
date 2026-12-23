import type { IconName } from '../components/icons'
import type { Account, Category, FlowType } from '../domain/types'

export interface Badge { icon: IconName; color: string }

const INCOME: Badge = { icon: 'income', color: 'var(--in)' }
const OTHER: Badge = { icon: 'other', color: 'var(--c-other)' }

export const CATEGORY_ICONS: readonly IconName[] = ['food', 'social', 'digital', 'learn', 'move', 'home', 'fun', 'other', 'income', 'savings', 'wallet', 'star', 'photo', 'read', 'cash', 'card']
export const CATEGORY_COLORS = ['food', 'social', 'digital', 'learn', 'move', 'home', 'fun', 'other'] as const

export const CATEGORY_LOOKS: Record<string, Badge> = {
  'cat-food': { icon: 'food', color: 'var(--c-food)' },
  'cat-social': { icon: 'social', color: 'var(--c-social)' },
  'cat-digital': { icon: 'digital', color: 'var(--c-digital)' },
  'cat-learning': { icon: 'learn', color: 'var(--c-learn)' },
  'cat-transport': { icon: 'move', color: 'var(--c-move)' },
  'cat-housing': { icon: 'home', color: 'var(--c-home)' },
  'cat-fun': { icon: 'fun', color: 'var(--c-fun)' },
  'cat-other': OTHER,
  'cat-living': INCOME,
  'cat-income': INCOME,
  'cat-other-income': INCOME,
  'cat-transfer': { icon: 'swapmoney', color: 'var(--c-other)' }
}

export function categoryLook(id: string | undefined, flow: FlowType = 'expense', category?: Category): Badge {
  if (flow === 'transfer') return CATEGORY_LOOKS['cat-transfer']
  if (id && Object.hasOwn(CATEGORY_LOOKS, id)) return CATEGORY_LOOKS[id]
  const icon = CATEGORY_ICONS.find(name => name === category?.icon)
  const color = CATEGORY_COLORS.find(name => name === category?.colorToken)
  if (icon && color) return { icon, color: `var(--c-${color})` }
  return flow === 'income' ? INCOME : OTHER
}

/** 账户按类型各画一个，颜色都用「记账」组的赭色，靠形状区分。 */
const ACCOUNT_ICONS: Record<Account['kind'], IconName> = { wechat: 'chat', alipay: 'scan', bank: 'card', cash: 'cash', other: 'wallet' }
export function accountLook(kind: Account['kind']): Badge { return { icon: ACCOUNT_ICONS[kind] ?? 'wallet', color: 'var(--i-gold)' } }
