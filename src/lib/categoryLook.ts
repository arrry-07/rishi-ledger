import type { IconName } from '../components/icons'
import type { Account, FlowType } from '../domain/types'

export interface Badge { icon: IconName; color: string }

const INCOME: Badge = { icon: 'income', color: 'var(--in)' }
const OTHER: Badge = { icon: 'other', color: 'var(--c-other)' }

/**
 * 分类的图标和颜色只在这里定一次，按分类 id 查，所以同一个分类在全站永远同一个样子。
 * 库里的 icon、colorToken 不读也不回写。
 */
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

/** 没见过的 id（例如别的设备合并过来的）按收入或支出给默认样子。 */
export function categoryLook(id: string | undefined, flow: FlowType = 'expense'): Badge {
  if (flow === 'transfer') return CATEGORY_LOOKS['cat-transfer']
  return (id !== undefined && Object.hasOwn(CATEGORY_LOOKS, id) ? CATEGORY_LOOKS[id] : undefined) ?? (flow === 'income' ? INCOME : OTHER)
}

const ACCOUNT_COLORS: Record<Account['kind'], string> = { wechat: 'var(--i-green)', alipay: 'var(--i-teal)', bank: 'var(--i-violet)', cash: 'var(--i-gold)', other: 'var(--i-grey)' }
export function accountLook(kind: Account['kind']): Badge { return { icon: 'wallet', color: ACCOUNT_COLORS[kind] ?? 'var(--i-grey)' } }
