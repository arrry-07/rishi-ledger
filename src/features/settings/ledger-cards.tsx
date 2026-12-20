import { useEffect, useState, type FormEvent } from 'react'
import { useApp } from '../../app-context'
import { repository } from '../../db/repository'
import { calculateAccountBalances, toCents } from '../../domain/money'
import type { Account, Category, RecurringRule } from '../../domain/types'
import { dayLabel, todayISO } from '../../lib/date'
import { uid, yuan } from '../../lib/format'
import { BUDGET_KEY, pickable } from '../../lib/ledger'

/** 失焦或回车时保存的金额输入。 */
function MoneyInput({ id, cents, onSave, placeholder }: { id?: string; cents: number | null; onSave: (cents: number) => void; placeholder: string }) {
  const initial = cents ? String(cents / 100) : ''
  const [text, setText] = useState(initial)
  useEffect(() => setText(initial), [initial])
  return <input id={id} type="text" className="num" inputMode="decimal" placeholder={placeholder} value={text} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} onBlur={() => { if (text !== initial) { const next = toCents(text); if (next >= 0) onSave(next) } }} />
}

const submit = (run: () => Promise<void>) => (event: FormEvent) => { event.preventDefault(); void run() }

export function BudgetCard() {
  const { ix, refresh, toast } = useApp()
  const saveTotal = async (cents: number) => { await repository.setMeta(BUDGET_KEY, cents); await refresh(); toast('每月总预算已更新', true) }
  const saveCategory = async (category: Category, cents: number) => { await repository.putCategory({ ...category, monthlyBudgetCents: cents || null, updatedAt: Date.now() }); await refresh(); toast(`${category.name}预算已更新`, true) }
  return <div className="card" id="set-budget"><h2>预算</h2><p className="mu">总预算没单独填时，按各分类预算相加。改完点别处就会保存。</p>
    <div className="row"><label className="lb2" htmlFor="budget">每月总预算</label><MoneyInput id="budget" cents={ix.budgetCents} placeholder="不限" onSave={(cents) => void saveTotal(cents)} /></div>
    <div className="row"><div className="cbg">{pickable(ix.categories, 'expense').map((item) => <label key={item.id}><span>{item.name}</span><MoneyInput cents={item.monthlyBudgetCents} placeholder="不限" onSave={(cents) => void saveCategory(item, cents)} /></label>)}</div></div>
  </div>
}

const KINDS: Array<[Account['kind'], string]> = [['wechat', '微信'], ['alipay', '支付宝'], ['bank', '银行卡'], ['cash', '现金'], ['other', '其他']]

export function AccountsCard() {
  const { snapshot, ix, refresh, toast } = useApp()
  const [name, setName] = useState('')
  const [kind, setKind] = useState<Account['kind']>('other')
  const balances = new Map(calculateAccountBalances(snapshot.accounts, snapshot.transactions).map((item) => [item.accountId, item.balanceCents]))
  const add = async () => {
    if (!name.trim()) { toast('先给账户起个名字'); return }
    await repository.putAccount({ id: uid('account'), name: name.trim(), kind, initialBalanceCents: 0, includeInNetWorth: true, sortOrder: snapshot.accounts.length + 1, updatedAt: Date.now(), deletedAt: null })
    setName(''); await refresh(); toast('新账户已添加', true)
  }
  return <div className="card" id="set-accounts"><h2>账户</h2><p className="mu">记账时按支付渠道归到这里，账户之间转账不算支出。</p>
    {ix.accounts.map((item) => <div className="li" key={item.id}><div>{item.name}{!KINDS.some(([, text]) => text === item.name) && <small>{KINDS.find(([id]) => id === item.kind)?.[1]}</small>}</div><span className="num">{yuan(balances.get(item.id) ?? 0)}</span></div>)}
    <form className="addf" onSubmit={submit(add)}><input type="text" aria-label="账户名称" placeholder="账户名称" value={name} onChange={(event) => setName(event.target.value)} /><select aria-label="账户类型" value={kind} onChange={(event) => setKind(event.target.value as Account['kind'])}>{KINDS.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select><button type="submit" className="btn">添加账户</button></form>
  </div>
}

export function GoalsCard() {
  const { snapshot, refresh, toast } = useApp()
  const goals = snapshot.savingsGoals.filter((item) => !item.deletedAt)
  const [form, setForm] = useState({ name: '', target: '', deadline: '' })
  const [deposit, setDeposit] = useState({ id: '', amount: '' })
  const add = async () => {
    if (!form.name.trim() || toCents(form.target) <= 0 || !form.deadline) { toast('名称、金额和日期都要填'); return }
    await repository.putSavingsGoal({ id: uid('goal'), name: form.name.trim(), targetCents: toCents(form.target), currentCents: 0, deadline: form.deadline, deposits: [], updatedAt: Date.now(), deletedAt: null })
    setForm({ name: '', target: '', deadline: '' }); await refresh(); toast('存钱目标已添加', true)
  }
  const put = async () => {
    const goal = goals.find((item) => item.id === deposit.id) ?? goals[0]
    const amountCents = toCents(deposit.amount)
    if (!goal || amountCents <= 0) { toast('填一个要划入的金额'); return }
    await repository.putSavingsGoal({ ...goal, currentCents: goal.currentCents + amountCents, deposits: [...goal.deposits, { id: uid('deposit'), date: todayISO(), amountCents }], updatedAt: Date.now() })
    setDeposit({ ...deposit, amount: '' }); await refresh(); toast(`向「${goal.name}」划入 ${yuan(amountCents)}`, true)
  }
  return <div className="card" id="set-goals"><h2>存钱目标</h2><p className="mu">进度会显示在洞察页。</p>
    {goals.map((item) => <div className="li" key={item.id}><div>{item.name}<small>{item.deadline.slice(0, 4)}年{dayLabel(item.deadline)}前</small></div><span className="num">{yuan(item.currentCents)} <span className="mu">/ {yuan(item.targetCents)}</span></span></div>)}
    {goals.length > 0 && <form className="addf" onSubmit={submit(put)}><select aria-label="划入哪个目标" value={deposit.id || goals[0].id} onChange={(event) => setDeposit({ ...deposit, id: event.target.value })}>{goals.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><input type="text" className="num" inputMode="decimal" aria-label="划入金额" placeholder="划入金额" value={deposit.amount} onChange={(event) => setDeposit({ ...deposit, amount: event.target.value })} /><button type="submit" className="btn">记录划入</button></form>}
    <form className="addf" onSubmit={submit(add)}><input type="text" aria-label="目标名称" placeholder="例如去海边看日落" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /><input type="text" className="num" inputMode="decimal" aria-label="目标金额" placeholder="目标金额" value={form.target} onChange={(event) => setForm({ ...form, target: event.target.value })} /><input type="date" aria-label="截止日期" value={form.deadline} onChange={(event) => setForm({ ...form, deadline: event.target.value })} /><button type="submit" className="btn">添加目标</button></form>
  </div>
}

const CADENCE = { daily: '每天', weekly: '每周', monthly: '每月' }
function when(rule: RecurringRule): string { return rule.cadence === 'daily' ? '每天' : rule.cadence === 'weekly' ? `每周${'一二三四五六日'[rule.dayOfPeriod - 1] ?? ''}` : `每月 ${rule.dayOfPeriod} 日` }

export function RecurringCard() {
  const { snapshot, ix, refresh, toast } = useApp()
  const rules = snapshot.recurringRules.filter((item) => !item.deletedAt)
  const [form, setForm] = useState({ title: '', amount: '', type: 'expense' as 'income' | 'expense', categoryId: '', accountId: '', cadence: 'monthly' as RecurringRule['cadence'], day: '1', auto: false })
  const set = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }))
  const categories = pickable(ix.categories, form.type)
  const add = async () => {
    const limit = form.cadence === 'weekly' ? 7 : 31
    const day = Math.round(Number(form.day))
    if (!form.title.trim() || toCents(form.amount) <= 0) { toast('名称和金额都要填'); return }
    if (form.cadence !== 'daily' && !(day >= 1 && day <= limit)) { toast(form.cadence === 'weekly' ? '每周填 1 到 7，1 是周一' : '每月填 1 到 31'); return }
    await repository.putRecurringRule({ id: uid('rule'), title: form.title.trim(), type: form.type, amountCents: toCents(form.amount), categoryId: form.categoryId || categories[0]?.id || '', accountId: form.accountId || ix.accounts[0]?.id || '', cadence: form.cadence, dayOfPeriod: form.cadence === 'daily' ? 1 : day, autoPost: form.auto, enabled: true, lastTriggeredDate: null, updatedAt: Date.now(), deletedAt: null })
    set({ title: '', amount: '' }); await refresh(); toast('固定收支已添加', true)
  }
  const toggle = async (rule: RecurringRule) => { await repository.putRecurringRule({ ...rule, enabled: !rule.enabled, updatedAt: Date.now() }); await refresh(); toast(rule.enabled ? `${rule.title}已暂停` : `${rule.title}已启用`, true) }
  const remove = async (rule: RecurringRule) => { await repository.softDeleteRecurringRule(rule.id); await refresh(); toast(`${rule.title}已删除`, true) }
  return <div className="card" id="set-recurring"><h2>固定收支</h2><p className="mu">生活费、话费、订阅这类。到期那天在今日页提醒你确认，也可以自动入账。</p>
    {rules.map((item) => <div className="li" key={item.id}><div>{item.title}<small>{when(item)}，{ix.account(item.accountId)?.name}{item.autoPost ? '，自动入账' : ''}{item.enabled ? '' : '，已暂停'}</small></div><span className={`num ${item.type === 'income' ? 'in' : 'out'}`}>{yuan(item.amountCents)}</span><button type="button" className="btn small ghost" onClick={() => void toggle(item)}>{item.enabled ? '暂停' : '启用'}</button><button type="button" className="btn small ghost" onClick={() => void remove(item)}>删除</button></div>)}
    <form className="addf" onSubmit={submit(add)}>
      <input type="text" aria-label="名称" placeholder="名称，例如话费" value={form.title} onChange={(event) => set({ title: event.target.value })} />
      <input type="text" className="num" inputMode="decimal" aria-label="金额" placeholder="金额" value={form.amount} onChange={(event) => set({ amount: event.target.value })} />
      <select aria-label="收支类型" value={form.type} onChange={(event) => set({ type: event.target.value as 'income' | 'expense', categoryId: '' })}><option value="expense">支出</option><option value="income">收入</option></select>
      <select aria-label="分类" value={form.categoryId || categories[0]?.id} onChange={(event) => set({ categoryId: event.target.value })}>{categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
      <select aria-label="账户" value={form.accountId || ix.accounts[0]?.id} onChange={(event) => set({ accountId: event.target.value })}>{ix.accounts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
      <select aria-label="周期" value={form.cadence} onChange={(event) => set({ cadence: event.target.value as RecurringRule['cadence'] })}>{Object.entries(CADENCE).map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select>
      {form.cadence !== 'daily' && <input type="text" inputMode="numeric" aria-label={form.cadence === 'weekly' ? '周几，1 到 7' : '几号，1 到 31'} placeholder={form.cadence === 'weekly' ? '周几，1 到 7' : '几号，1 到 31'} value={form.day} onChange={(event) => set({ day: event.target.value })} />}
      <label className="check"><input type="checkbox" checked={form.auto} onChange={(event) => set({ auto: event.target.checked })} />到期自动入账</label>
      <button type="submit" className="btn">添加规则</button>
    </form>
  </div>
}
