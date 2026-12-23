import { useState } from 'react'
import { useApp } from '../../app-context'
import { Button, Card, Grow, Meter, MoneyInput, Row, Rows, submit } from '../../components/kit'
import { Field } from '../../components/ui'
import { repository } from '../../db/repository'
import { calculateAccountBalances, toCents } from '../../domain/money'
import type { Account, Category, RecurringRule } from '../../domain/types'
import { todayISO } from '../../lib/date'
import { listAmount, uid, wholeYuan } from '../../lib/format'
import { accountLook } from '../../lib/categoryLook'
import { BUDGET_KEY, flow, pickable } from '../../lib/ledger'

export function BudgetPanel() {
  const { ix, refresh, toast } = useApp()
  const month = todayISO().slice(0, 7)
  const items = ix.txIn(month)
  const spent = flow(items, 'expense')
  const beyond = ix.budgetCents ? spent - ix.budgetCents : 0
  const saveTotal = async (cents: number) => { await repository.setMeta(BUDGET_KEY, cents); await refresh(); toast('每月总预算已更新', true) }
  const saveCategory = async (category: Category, cents: number) => { await repository.putCategory({ ...category, monthlyBudgetCents: cents || null, updatedAt: Date.now() }); await refresh(); toast(`${category.name}预算已更新`, true) }
  return <>
    <Card>
      <div className="total"><label htmlFor="budget">每月总预算</label><span className="yen">¥<MoneyInput id="budget" grouped cents={ix.budgetCents} placeholder="不限" onSave={(cents) => void saveTotal(cents)} /></span><span className={beyond > 0 ? 'bad' : 'mu'}>{Number(month.slice(5))}月已花 {wholeYuan(spent)}{beyond > 0 && `，超了 ${wholeYuan(beyond)}`}</span></div>
      <Meter thin value={ix.budgetCents ? spent / ix.budgetCents * 100 : 0} color={beyond > 0 ? 'var(--bad)' : undefined} />
    </Card>
    <Card title="分类预算">{pickable(ix.categories, 'expense').map((item) => {
      const used = flow(items.filter((entry) => entry.categoryId === item.id), 'expense')
      const budget = item.monthlyBudgetCents
      const badge = ix.badge(item.id)
      const over = budget !== null && budget > 0 && used > budget
      return <Row key={item.id} badge={badge} title={item.name} hint={over ? <span className="bad">已花 {wholeYuan(used)}，超了 {wholeYuan(used - budget)}</span> : `已花 ${wholeYuan(used)}${budget ? '' : '，不限额'}`} below={budget ? <Meter thin value={used / budget * 100} color={over ? 'var(--bad)' : badge.color} /> : undefined}>
        <MoneyInput label={`${item.name}预算`} cents={budget} placeholder="不限" onSave={(cents) => void saveCategory(item, cents)} />
      </Row>
    })}</Card>
  </>
}

const KINDS: Array<[Account['kind'], string]> = [['other', '其他'], ['wechat', '微信'], ['alipay', '支付宝'], ['bank', '银行卡'], ['cash', '现金']]

export function AccountsPanel() {
  const { snapshot, ix, refresh, toast } = useApp()
  const [name, setName] = useState('')
  const [kind, setKind] = useState<Account['kind']>('other')
  const balances = new Map(calculateAccountBalances(snapshot.accounts, snapshot.transactions).map((item) => [item.accountId, item.balanceCents]))
  const add = async () => {
    if (!name.trim()) { toast('先给账户起个名字'); return }
    await repository.putAccount({ id: uid('account'), name: name.trim(), kind, initialBalanceCents: 0, includeInNetWorth: true, sortOrder: snapshot.accounts.length + 1, updatedAt: Date.now(), deletedAt: null })
    setName(''); await refresh(); toast('新账户已添加', true)
  }
  return <>
    <Card>{ix.accounts.map((item) => <Row key={item.id} badge={accountLook(item.kind)} title={item.name} hint={KINDS.some(([, text]) => text === item.name) ? undefined : KINDS.find(([id]) => id === item.kind)?.[1]}><span className="num">{listAmount(balances.get(item.id) ?? 0)}</span></Row>)}</Card>
    <Card title="加一个账户"><form className="form" onSubmit={submit(add)}>
      <div className="grid"><Field label="名字"><input type="text" placeholder="比如校园卡" value={name} onChange={(event) => setName(event.target.value)} /></Field><Field label="类型"><select value={kind} onChange={(event) => setKind(event.target.value as Account['kind'])}>{KINDS.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></Field></div>
      <div className="do-row"><Button type="submit" kind="pri">添加账户</Button></div>
    </form></Card>
  </>
}

const CADENCE = { monthly: '每月', weekly: '每周', daily: '每天' }
function when(rule: RecurringRule): string {
  if (rule.dayOfPeriod === null) return '周期日期缺失，暂不入账'
  return rule.cadence === 'daily' ? '每天' : rule.cadence === 'weekly' ? `每周${'一二三四五六日'[rule.dayOfPeriod - 1] ?? ''}` : `每月 ${rule.dayOfPeriod} 日`
}

export function RepeatPanel() {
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
    await repository.putRecurringRule({ id: uid('rule'), title: form.title.trim(), type: form.type, amountCents: toCents(form.amount), categoryId: form.categoryId || categories[0]?.id || '', accountId: form.accountId || ix.accounts[0]?.id || '', cadence: form.cadence, dayOfPeriod: form.cadence === 'daily' ? 1 : day, autoPost: form.auto, enabled: true, startDate: todayISO(), lastTriggeredDate: null, updatedAt: Date.now(), deletedAt: null })
    set({ title: '', amount: '' }); await refresh(); toast('固定收支已添加', true)
  }
  const toggle = async (rule: RecurringRule) => { await repository.putRecurringRule({ ...rule, enabled: !rule.enabled, ...(!rule.enabled && { startDate: todayISO() }), updatedAt: Date.now() }); await refresh(); toast(rule.enabled ? `${rule.title}已暂停` : `${rule.title}已启用`, true) }
  const remove = async (rule: RecurringRule) => { await repository.softDeleteRecurringRule(rule.id); await refresh(); toast(`${rule.title}已删除`, true) }
  return <>
    <Card><Rows>{rules.map((item) => <Grow key={item.id} id={item.id}><Row badge={ix.badge(item.categoryId, item.type)} title={item.title} hint={<>{when(item)}，{ix.account(item.accountId)?.name}，<span className={item.type === 'income' ? 'in' : ''}>{listAmount(item.amountCents, item.type === 'income')}</span>{item.autoPost ? '，自动入账' : ''}{item.enabled ? '' : '，已暂停'}</>}>
      <Button small onClick={() => void toggle(item)}>{item.enabled ? '暂停' : '启用'}</Button><Button small onClick={() => void remove(item)}>删除</Button>
    </Row></Grow>)}</Rows>{!rules.length && <Row title="还没有固定收支" hint="在下面加一条，到了日子会提醒你" />}</Card>
    <Card title="加一条"><form className="form" onSubmit={submit(add)}>
      <div className="grid">
        <Field label="名称"><input type="text" placeholder="比如话费" value={form.title} onChange={(event) => set({ title: event.target.value })} /></Field>
        <Field label="金额"><input type="text" className="num" inputMode="decimal" placeholder="0.00" value={form.amount} onChange={(event) => set({ amount: event.target.value })} /></Field>
        <Field label="收支"><select value={form.type} onChange={(event) => set({ type: event.target.value as 'income' | 'expense', categoryId: '' })}><option value="expense">支出</option><option value="income">收入</option></select></Field>
        <Field label="分类"><select value={form.categoryId || categories[0]?.id} onChange={(event) => set({ categoryId: event.target.value })}>{categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
        <Field label="账户"><select value={form.accountId || ix.accounts[0]?.id} onChange={(event) => set({ accountId: event.target.value })}>{ix.accounts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
        <Field label="周期"><select value={form.cadence} onChange={(event) => set({ cadence: event.target.value as RecurringRule['cadence'] })}>{Object.entries(CADENCE).map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></Field>
        {form.cadence !== 'daily' && <Field label={form.cadence === 'weekly' ? '周几，1 是周一' : '几号，1 到 31'}><input type="text" inputMode="numeric" value={form.day} onChange={(event) => set({ day: event.target.value })} /></Field>}
        <label className="check"><input type="checkbox" checked={form.auto} onChange={(event) => set({ auto: event.target.checked })} />到期自动入账</label>
      </div>
      <div className="do-row"><Button type="submit" kind="pri">添加</Button></div>
    </form></Card>
  </>
}
