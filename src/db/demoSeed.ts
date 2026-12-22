import type { LedgerSnapshot, SyncFields, Account, Category, JournalEntry, RecurringRule, SavingsGoal, Transaction } from '../domain/types'
import { toCents } from '../domain/money'

function dateOnly(date: Date): string {
  const offset = date.getTimezoneOffset() * 60_000
  return new Date(date.getTime() - offset).toISOString().slice(0, 10)
}

function addDays(date: Date, amount: number): string {
  const next = new Date(date)
  next.setDate(next.getDate() + amount)
  return dateOnly(next)
}

export interface DemoLedger {
  accounts: Account[]
  categories: Category[]
  transactions: Transaction[]
  journalEntries: JournalEntry[]
  recurringRules: RecurringRule[]
  savingsGoals: SavingsGoal[]
}

export function createDemoLedger(today = new Date()): DemoLedger {
  const timestamp = today.getTime()
  const accounts: Account[] = [
    { id: 'account-wechat', name: '微信', kind: 'wechat', initialBalanceCents: toCents(420), includeInNetWorth: true, sortOrder: 1, updatedAt: timestamp, deletedAt: null },
    { id: 'account-alipay', name: '支付宝', kind: 'alipay', initialBalanceCents: toCents(1680), includeInNetWorth: true, sortOrder: 2, updatedAt: timestamp, deletedAt: null },
    { id: 'account-bank', name: '银行卡', kind: 'bank', initialBalanceCents: toCents(3200), includeInNetWorth: true, sortOrder: 3, updatedAt: timestamp, deletedAt: null },
    { id: 'account-cash', name: '现金', kind: 'cash', initialBalanceCents: toCents(180), includeInNetWorth: true, sortOrder: 4, updatedAt: timestamp, deletedAt: null }
  ]
  const categories: Category[] = [
    { id: 'cat-food', name: '餐饮', flow: 'expense', icon: 'utensils', colorToken: 'coral', monthlyBudgetCents: toCents(900), sortOrder: 1, updatedAt: timestamp, deletedAt: null },
    { id: 'cat-social', name: '社交聚餐', flow: 'expense', icon: 'users', colorToken: 'ochre', monthlyBudgetCents: toCents(600), sortOrder: 2, updatedAt: timestamp, deletedAt: null },
    { id: 'cat-digital', name: '日用数码', flow: 'expense', icon: 'smartphone', colorToken: 'slate', monthlyBudgetCents: toCents(500), sortOrder: 3, updatedAt: timestamp, deletedAt: null },
    { id: 'cat-learning', name: '学习成长', flow: 'expense', icon: 'book-open', colorToken: 'pine', monthlyBudgetCents: toCents(500), sortOrder: 4, updatedAt: timestamp, deletedAt: null },
    { id: 'cat-transport', name: '交通出行', flow: 'expense', icon: 'train-front', colorToken: 'clay', monthlyBudgetCents: toCents(350), sortOrder: 5, updatedAt: timestamp, deletedAt: null },
    { id: 'cat-housing', name: '居住', flow: 'expense', icon: 'home', colorToken: 'sand', monthlyBudgetCents: toCents(800), sortOrder: 6, updatedAt: timestamp, deletedAt: null },
    { id: 'cat-living', name: '生活费', flow: 'income', icon: 'arrow-down-left', colorToken: 'pine', monthlyBudgetCents: null, sortOrder: 7, updatedAt: timestamp, deletedAt: null },
    { id: 'cat-income', name: '工资', flow: 'income', icon: 'briefcase-business', colorToken: 'pine', monthlyBudgetCents: null, sortOrder: 8, updatedAt: timestamp, deletedAt: null },
    { id: 'cat-other-income', name: '其他收入', flow: 'income', icon: 'plus', colorToken: 'pine', monthlyBudgetCents: null, sortOrder: 9, updatedAt: timestamp, deletedAt: null },
    { id: 'cat-transfer', name: '内部转账', flow: 'expense', icon: 'arrow-right-left', colorToken: 'stone', monthlyBudgetCents: null, sortOrder: 10, updatedAt: timestamp, deletedAt: null }
  ]
  const categoryId = new Map(categories.map((item) => [item.name, item.id]))
  const tx: Transaction[] = []
  const push = (offset: number, amount: number, category: string, note: string, accountId: string, type: Transaction['type'] = 'expense', worthy = false, targetAccountId?: string) => {
    const date = addDays(today, -offset)
    tx.push({
      id: `demo-tx-${offset}-${tx.length}`,
      date,
      time: offset % 2 ? '08:42' : '18:26',
      type,
      amountCents: toCents(amount),
      categoryId: categoryId.get(category) ?? 'cat-food',
      accountId,
      targetAccountId,
      note,
      tags: worthy ? ['值得'] : [],
      worthy,
      source: 'manual',
      updatedAt: timestamp - offset * 1000,
      deletedAt: null
    })
  }
  push(29, 2800, '生活费', '月初生活费', 'account-bank', 'income')
  push(16, 650, '工资', '助教课时费', 'account-bank', 'income')
  push(26, 18, '餐饮', '早餐豆浆和包子', 'account-wechat')
  push(24, 32, '交通出行', '去图书馆的地铁', 'account-wechat')
  push(22, 68, '社交聚餐', '和室友吃砂锅，聊到很晚', 'account-alipay', 'expense', true)
  push(19, 24, '餐饮', '午餐盖饭', 'account-wechat')
  push(17, 149, '学习成长', '买了课程资料', 'account-alipay')
  push(15, 42, '餐饮', '周末咖啡和可颂', 'account-wechat', 'expense', true)
  push(13, 29, '交通出行', '晚课回宿舍', 'account-wechat')
  push(11, 86, '日用数码', '手机支架', 'account-alipay')
  push(9, 55, '餐饮', '和同学吃面，讨论毕业设计', 'account-wechat', 'expense', true)
  push(7, 36, '餐饮', '食堂晚餐', 'account-wechat')
  push(5, 118, '学习成长', '打印和装订', 'account-cash')
  push(3, 28, '交通出行', '公交往返', 'account-wechat')
  push(1, 73, '社交聚餐', '给朋友的生日小礼物', 'account-alipay', 'expense', true)
  push(0, 26, '餐饮', '今天的午餐', 'account-wechat')
  push(6, 400, '内部转账', '银行卡转入支付宝', 'account-bank', 'transfer', false, 'account-alipay')
  const journals: JournalEntry[] = [
    { id: 'demo-journal-1', date: addDays(today, -22), title: '风从图书馆窗边进来', body: '和室友吃完砂锅，沿着操场走了一圈。风很轻，聊到各自想去的城市。', mood: '松弛', tags: ['人与人', '值得'], assetIds: [], linkedTxIds: ['demo-tx-22-2'], highlight: true, updatedAt: timestamp - 22000, deletedAt: null },
    { id: 'demo-journal-2', date: addDays(today, -15), title: '把一个章节读懂了', body: '今天终于把一直卡住的章节读懂，做了几页手写笔记。', mood: '充实', tags: ['成长'], assetIds: [], linkedTxIds: ['demo-tx-17-6'], highlight: true, updatedAt: timestamp - 15000, deletedAt: null },
    { id: 'demo-journal-3', date: addDays(today, -5), title: '讨论毕业设计的晚上', body: '一碗面和一场很长的讨论。对下一步要做什么，突然清楚了一点。', mood: '清醒', tags: ['人与人', '成长'], assetIds: [], linkedTxIds: ['demo-tx-5-10'], highlight: true, updatedAt: timestamp - 5000, deletedAt: null }
  ]
  const recurringRules: RecurringRule[] = [
    { id: 'rule-living', title: '每月生活费', type: 'income', amountCents: toCents(2800), categoryId: categoryId.get('生活费')!, accountId: 'account-bank', cadence: 'monthly', dayOfPeriod: 1, autoPost: false, enabled: true, lastTriggeredDate: null, updatedAt: timestamp, deletedAt: null },
    { id: 'rule-campus-net', title: '校园网', type: 'expense', amountCents: toCents(30), categoryId: categoryId.get('居住')!, accountId: 'account-wechat', cadence: 'monthly', dayOfPeriod: 8, autoPost: false, enabled: true, lastTriggeredDate: null, updatedAt: timestamp, deletedAt: null }
  ]
  const savingsGoals: SavingsGoal[] = [{ id: 'goal-trip', name: '去海边看一次日落', targetCents: toCents(3000), currentCents: toCents(1280), deadline: addDays(today, 92), linkedAccountId: 'account-bank', deposits: [{ id: 'deposit-1', date: addDays(today, -20), amountCents: toCents(500), note: '月初留出的部分' }], updatedAt: timestamp, deletedAt: null }]
  return { accounts, categories, transactions: tx, journalEntries: journals, recurringRules, savingsGoals }
}

/** 旧账本的 demoMode 写入稍晚于生成时间。用各行相对模板的时间偏移还原生成时刻，
 * 取出现次数最多的值，不用最后编辑时间推测用户是否改过。新账本直接记录生成时刻。
 * 必须 ID、日期、金额、图片等全部字段都与原始模板一致才排除，无法确认的保留。
 * 不修改输入，网络成功前只把此视图交给原有加密上传流程。 */
export function withoutUnchangedDemo(book: LedgerSnapshot): LedgerSnapshot {
  const flag = book.meta.find((row) => row.key === 'demoMode')
  if (flag?.value !== 'loaded') return book
  const initial = createDemoLedger(new Date(flag.updatedAt))
  const votes = new Map<number, number>([[flag.updatedAt, 1]])
  for (const name of Object.keys(initial) as Array<keyof DemoLedger>) {
    const times = new Map(book[name].map((row) => [row.id, row.updatedAt]))
    for (const row of initial[name]) {
      const time = times.get(row.id)
      if (time === undefined) continue
      const stamp = time + (flag.updatedAt - row.updatedAt)
      if (stamp <= flag.updatedAt) votes.set(stamp, (votes.get(stamp) ?? 0) + 1)
    }
  }
  const stamp = [...votes].sort((a, b) => b[1] - a[1])[0][0]
  const seed = createDemoLedger(new Date(stamp))
  const same = (a: SyncFields, b: SyncFields) => JSON.stringify(a) === JSON.stringify(b)
  const keep = <T extends SyncFields>(rows: T[], originals: T[]) =>
    rows.filter((row) => !originals.some((example) => example.id === row.id && same(row, example)))
  return {
    ...book,
    transactions: keep(book.transactions, seed.transactions),
    journalEntries: keep(book.journalEntries, seed.journalEntries),
    recurringRules: keep(book.recurringRules, seed.recurringRules),
    savingsGoals: keep(book.savingsGoals, seed.savingsGoals),
    // 默认项的时间戳归零，不能盖过另一台设备上的真实余额或预算。
    accounts: book.accounts.map((row) => {
      const example = seed.accounts.find((entry) => entry.id === row.id)
      if (!example || row.initialBalanceCents !== example.initialBalanceCents) return row
      return { ...row, initialBalanceCents: 0, updatedAt: same(row, example) ? 0 : row.updatedAt }
    }),
    categories: book.categories.map((row) => {
      const example = seed.categories.find((entry) => entry.id === row.id)
      if (!example || row.monthlyBudgetCents !== example.monthlyBudgetCents) return row
      return { ...row, monthlyBudgetCents: null, updatedAt: same(row, example) ? 0 : row.updatedAt }
    }),
    meta: book.meta.map((row) => row === flag ? { ...flag, value: 'cleared', updatedAt: Date.now() } : row)
  }
}
