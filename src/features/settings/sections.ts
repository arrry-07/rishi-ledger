import { createElement, type ReactNode } from 'react'
import { useApp } from '../../app-context'
import type { IconName } from '../../components/icons'
import type { CloudSyncState } from '../../domain/sync/cloudSync'
import { getActiveAIProfile, isReady, modeOf, normalizeAIConfig, type AIConfig } from '../../domain/nlp/aiAdapter'
import { AUTO_BOOK_PREFS_KEY, normalizeAutoBookPrefs, type AutoBookPrefs } from '../../domain/autoBookkeeping'
import { recentlyDeleted } from '../../db/repository'
import { netWorthCents } from '../../domain/money'
import type { LedgerSnapshot } from '../../domain/types'
import { backupAlert } from '../../lib/backup'
import { BUILD_APP_VERSION, type UpdateCheckResult } from '../../lib/appUpdate'
import { qty, wholeYuan } from '../../lib/format'
import type { LedgerIndex } from '../../lib/ledger'
import { SKINS, type Look } from '../../lib/look'
import { isNativeAndroid } from '../../lib/nativeAndroid'

export type SectionId = 'budget' | 'accounts' | 'repeat' | 'read' | 'autobook' | 'backup' | 'bin' | 'sync' | 'move' | 'import' | 'look' | 'lock' | 'keys' | 'about' | 'reset'
export interface Section { id: SectionId; name: string; hint: ReactNode; icon: IconName; color: string }

/** 开着云同步时账目另有一份，照片没有。说法和今日页的备份提醒一致。 */
function BackupHint() {
  const nativeAndroid = isNativeAndroid()
  return useApp().syncState.enabled
    ? '账目会同步到云端；云同步不带照片，照片只在这台设备上。'
    : nativeAndroid
      ? '账本只在这台设备上，清除应用数据会一起删掉。'
      : '账本只在这个浏览器里，清除网站数据会一起删掉。'
}

/** 设置目录：分组、顺序、图标。颜色按组走：记账赭、数据黛青、外观和隐私酱紫。id 就是地址 #settings/<id>，改了旧链接会失效。 */
export const GROUPS: Array<{ name: string; items: Section[] }> = [
  { name: '记账', items: [
    { id: 'budget', name: '分类和预算', hint: '预算改完点别处就会保存，总预算没单独填时按各分类相加。删掉的分类，旧账目照样显示原名。', icon: 'budget', color: 'var(--i-gold)' },
    { id: 'accounts', name: '账户', hint: '记账时按付款方式归到这里，账户之间转账不算支出。', icon: 'wallet', color: 'var(--i-gold)' },
    { id: 'repeat', name: '固定收支', hint: '生活费、话费、订阅这类。到了日子在今日页问你，也可以自动记上。', icon: 'repeat', color: 'var(--i-gold)' },
    { id: 'read', name: '识别方式', hint: '你写的一段话怎样变成账目。接口出问题会自动改用本地规则，结果都要你确认才入账。', icon: 'read', color: 'var(--i-gold)' },
    { id: 'autobook', name: '自动记账', hint: '监听 Android 支付通知并解析入账，Web 端可预先配置与模拟测试。偏好会随云同步自动保持一致。', icon: 'scan', color: 'var(--i-gold)' }
  ] },
  { name: '数据', items: [
    { id: 'backup', name: '备份', hint: createElement(BackupHint), icon: 'backup', color: 'var(--i-teal)' },
    { id: 'bin', name: '最近删除', hint: '删掉的账目和记事先放在这里，30 天内都能找回。照片只能从保存过原图的设备找回。', icon: 'bin', color: 'var(--i-teal)' },
    { id: 'sync', name: '账号和同步', hint: '手机和电脑自动保持一致。内容先加密再上传，照片不同步。', icon: 'sync', color: 'var(--i-teal)' },
    { id: 'move', name: '换设备', hint: '不用联网，把账本搬到另一台设备。照片请用 ZIP 搬。', icon: 'swap', color: 'var(--i-teal)' },
    { id: 'import', name: '导入账单', hint: '选好文件会先列出每一笔，确认后才写入，重复的自动跳过。', icon: 'bill', color: 'var(--i-teal)' }
  ] },
  { name: '外观和隐私', items: [
    { id: 'look', name: '外观', hint: '随时可以换，不影响数据。', icon: 'look', color: 'var(--i-plum)' },
    { id: 'lock', name: '隐私锁', hint: '离开页面再回来要输 PIN。PIN 只存在这台设备上，忘了没法找回，请先备份。', icon: 'lock', color: 'var(--i-plum)' },
    { id: 'keys', name: '快捷键', hint: '打字的时候不会触发。按问号随时打开这张表。', icon: 'keys', color: 'var(--i-plum)' },
    { id: 'about', name: '版本与更新', hint: '查看当前版本，从 GitHub Releases 检查安卓客户端新版本。', icon: 'update', color: 'var(--i-plum)' }
  ] },
  { name: '', items: [
    { id: 'reset', name: '重新开始', hint: '', icon: 'reset', color: 'var(--bad)' }
  ] }
]
export const SECTIONS = GROUPS.flatMap((group) => group.items)
export const sectionOf = (id: string | undefined): Section | undefined => SECTIONS.find((item) => item.id === id)

export const KEYS = [['写一段话', 'N'], ['记下', 'Ctrl ↵'], ['搜索和命令', 'Ctrl K 或 /'], ['切换页面', '1 到 6'], ['前后一天或一个月', '← →'], ['回到今天', 'T'], ['换风格', 'S'], ['关掉弹层', 'Esc'], ['打开这张表', '?']] as const

export interface Status { text: string; bad?: boolean }
interface Now { snapshot: LedgerSnapshot; ix: LedgerIndex; look: Look; hasPin: boolean; syncState: CloudSyncState; now?: number; appVersion?: string; appUpdate?: UpdateCheckResult | null }

const MODE_NAMES = { zhipu: '智谱', rules: '本地规则', local: '本机接口', custom: '自己的 Key' }

/** 目录每一行右边的当前状态。红色只给真出了问题的：没备份、同步出错。 */
export function statusOf(id: SectionId, { snapshot, ix, look, hasPin, syncState, now, appVersion, appUpdate }: Now): Status {
  switch (id) {
    case 'budget': return { text: ix.budgetCents ? `每月 ${wholeYuan(ix.budgetCents)}` : '没定' }
    case 'accounts': return { text: `${qty(ix.accounts.length, '个')}，共 ${wholeYuan(netWorthCents(snapshot.accounts, snapshot.transactions))}` }
    case 'repeat': { const count = snapshot.recurringRules.filter((item) => !item.deletedAt).length; return { text: count ? qty(count, '条') : '没有' } }
    case 'read': {
      const raw = snapshot.meta.find((item) => item.key === 'aiConfig')?.value as AIConfig | undefined
      const config = normalizeAIConfig(raw)
      const active = getActiveAIProfile(config)
      const mode = modeOf(config)
      const label = active ? active.name : MODE_NAMES[mode]
      return { text: `${label}${mode === 'rules' || isReady(config) ? '' : mode === 'zhipu' ? '，没填 Key，先用本地规则' : '，没填完，先用本地规则'}` }
    }
    case 'autobook': {
      const raw = snapshot.meta.find((item) => item.key === AUTO_BOOK_PREFS_KEY)?.value as Partial<AutoBookPrefs> | undefined
      const prefs = normalizeAutoBookPrefs(raw)
      return !prefs.enabled ? { text: '没开' } : { text: prefs.mode === 'review' ? '待确认' : '自动入账' }
    }
    case 'backup': { const alert = backupAlert(snapshot, now, syncState.enabled); return { text: alert.label, bad: alert.stale } }
    case 'bin': { const count = [...snapshot.transactions, ...snapshot.journalEntries].filter((item) => recentlyDeleted(item, now)).length; return { text: count ? qty(count, '条') : '空的' } }
    case 'sync': return !syncState.enabled ? { text: '没开' } : { idle: { text: '已同步' }, syncing: { text: '同步中' }, offline: { text: '还没同步', bad: true }, error: { text: '出错了', bad: true }, disabled: { text: '没开' } }[syncState.phase]
    case 'move': return { text: '二维码' }
    case 'import': return { text: '微信、支付宝' }
    case 'look': return { text: SKINS.find((item) => item.id === look.skin)?.name ?? '' }
    case 'lock': return { text: hasPin ? '开着' : '没开' }
    case 'keys': return { text: qty(KEYS.length, '个') }
    case 'about': return appUpdate?.status === 'update-available' ? { text: `有新版本 v${appUpdate.latest.version}` } : { text: `v${appVersion ?? BUILD_APP_VERSION}` }
    case 'reset': return { text: `${qty(ix.tx.length, '笔账')}，${qty(ix.journals.length, '条记事')}` }
  }
}
