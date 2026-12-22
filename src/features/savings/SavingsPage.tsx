import { useState, type FormEvent } from 'react'
import { useApp } from '../../app-context'
import { useSaveLock } from '../../components/useLocalDraft'
import { Icon } from '../../components/icons'
import { Drawer, Empty, Field, PageHead, Seg } from '../../components/ui'
import { repository } from '../../db/repository'
import { inputCents, toCents } from '../../domain/money'
import { deadlineFor, openGoals, savingsPlan, type SavingsPlan } from '../../domain/savings/plan'
import type { SavingsGoal } from '../../domain/types'
import { addDays, dayLabel, daysBetween, nowHM, todayISO } from '../../lib/date'
import { percent, uid, yuan } from '../../lib/format'
import { accountFor, categoryFor, pickable } from '../../lib/ledger'

const fullDate = (date: string, today: string) => `${date.slice(0, 4) === today.slice(0, 4) ? '' : `${date.slice(0, 4)}年`}${dayLabel(date)}`
const submit = (run: () => Promise<void>) => (event: FormEvent) => { event.preventDefault(); void run() }

/** 存入或取出，今日页和攒钱页共用。 */
function useDeposit() {
  const { refresh, toast } = useApp()
  return async (goal: SavingsGoal, amountCents: number) => {
    const out = amountCents < 0
    if (out && -amountCents > goal.currentCents) { toast(`「${goal.name}」里只有 ${yuan(goal.currentCents)}`); return false }
    const stamp = Date.now()
    await repository.putSavingsGoal({ ...goal, currentCents: goal.currentCents + amountCents, deposits: [...goal.deposits, { id: uid('deposit'), date: todayISO(), amountCents, updatedAt: stamp, deletedAt: null }], updatedAt: stamp })
    await refresh(); toast(out ? `从「${goal.name}」取出 ${yuan(-amountCents)}` : `「${goal.name}」存入 ${yuan(amountCents)}`, true)
    return true
  }
}

/** 今日页的卡片：每个目标今天该存多少，点一下就存。 */
export function TodaySavings() {
  const { snapshot, go } = useApp()
  const deposit = useDeposit()
  const today = todayISO()
  const goals = openGoals(snapshot.savingsGoals).map((goal) => ({ goal, plan: savingsPlan(goal, today) }))
  if (!goals.length) return null
  const total = goals.reduce((sum, { plan }) => sum + plan.dueTodayCents, 0)
  return <div className="card" id="today-savings">
    <div className="ch"><h3>今天的攒钱计划</h3><button type="button" className="link sm" onClick={() => go('savings')}>全部</button></div>
    <p className="sm mu" style={{ marginBottom: 10 }}>{total ? `照计划今天还要存 ${yuan(total)}。` : '今天没有要存的了。'}</p>
    {goals.map(({ goal, plan }) => <div className="li" key={goal.id}><div>{goal.name}<small>{plan.status === 'done' ? '已经攒够了' : plan.status === 'overdue' ? `过了计划日期，还差 ${yuan(plan.leftCents)}` : `还差 ${yuan(plan.leftCents)}，剩 ${plan.daysLeft} 天`}</small></div>
      {plan.dueTodayCents > 0 ? <button type="button" className="btn small" onClick={() => void deposit(goal, plan.dueTodayCents)}>存 {yuan(plan.dueTodayCents)}</button>
        : <span className="sm mu">{plan.status === 'done' ? '可以买了' : plan.status === 'overdue' ? '' : '今天已存够'}</span>}</div>)}
  </div>
}

function outlook(goal: SavingsGoal, plan: SavingsPlan, today: string): string {
  const eta = plan.etaDate && `照最近的速度，${fullDate(plan.etaDate, today)}能攒够`
  if (plan.status === 'done') return '已经攒够了，可以去买了。'
  if (plan.status === 'overdue') return `过了计划的${fullDate(goal.deadline, today)}。${eta ? `${eta}。` : ''}改个日期，每天该存多少会重新算。`
  if (!plan.etaDate) return plan.status === 'idle' ? '最近 30 天没有存入，存一笔就能推算哪天攒够。' : '照最近的速度要十年以上，可以每天多存一点，或者把日期放宽。'
  const gap = daysBetween(plan.etaDate, goal.deadline)
  return `${eta}，${gap > 0 ? `比计划早 ${gap} 天` : gap < 0 ? `比计划晚 ${-gap} 天` : '和计划同一天'}。`
}

function GoalCard({ goal, onEdit, onBuy }: { goal: SavingsGoal; onEdit: () => void; onBuy: () => void }) {
  const { toast } = useApp()
  const deposit = useDeposit()
  const [amount, setAmount] = useState('')
  const today = todayISO()
  const plan = savingsPlan(goal, today)
  const done = plan.status === 'done'
  const move = async (sign: 1 | -1) => {
    const cents = toCents(amount)
    if (cents <= 0) { toast('先填一个大于 0 的金额'); return }
    if (await deposit(goal, sign * cents)) setAmount('')
  }
  const progress = percent(goal.currentCents, goal.targetCents)
  const liveDeposits = goal.deposits.filter((item) => !item.deletedAt)
  return <article className="card pot" aria-label={goal.name}>
    <div className="sh"><h2>{goal.name}</h2><button type="button" className="btn small ghost" onClick={onEdit}>修改</button></div>
    <p className="sm mu">计划{fullDate(goal.deadline, today)}前攒够</p>
    <p className="num bbig">{yuan(goal.currentCents)} <span className="mu">/ {yuan(goal.targetCents)}</span></p>
    <div className="meter" role="progressbar" aria-label="攒钱进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, progress)}><i style={{ width: `${Math.min(100, progress)}%` }} /></div>
    {!done && <dl className="facts">
      <div><dt>还差</dt><dd className="num">{yuan(plan.leftCents)}</dd></div>
      <div><dt>剩下</dt><dd className="num">{plan.daysLeft ? `${plan.daysLeft} 天` : '已到期'}</dd></div>
      <div><dt>每天存</dt><dd className="num">{plan.perDayCents ? yuan(plan.perDayCents) : '—'}</dd></div>
    </dl>}
    <p className="sm">{outlook(goal, plan, today)}</p>
    <form className="putin" onSubmit={submit(() => move(1))}>
      <input type="text" className="num" inputMode="decimal" aria-label={`${goal.name}的金额`} placeholder={plan.dueTodayCents ? `今天还该存 ${yuan(plan.dueTodayCents)}` : '金额'} value={amount} onChange={(event) => setAmount(event.target.value)} />
      <button type="submit" className={`btn ${done ? '' : 'pri'}`}>存入</button><button type="button" className="btn ghost" onClick={() => void move(-1)}>取出</button>
      <button type="button" className={`btn ${done ? 'pri' : 'ghost'}`} onClick={onBuy}>买到了</button>
    </form>
    {liveDeposits.length > 0 && <details className="sm"><summary>存取记录，{liveDeposits.length} 笔</summary>
      {liveDeposits.slice(-20).reverse().map((item) => <div className="li" key={item.id}><div>{fullDate(item.date, today)}{item.note && <small>{item.note}</small>}</div><span className={`num ${item.amountCents < 0 ? 'out' : 'in'}`}>{item.amountCents < 0 ? '取出' : '存入'} {yuan(Math.abs(item.amountCents))}</span></div>)}
      {liveDeposits.length > 20 && <p className="mu">只列出最近 20 笔</p>}
    </details>}
  </article>
}

function GoalEditor({ goal, onClose }: { goal?: SavingsGoal; onClose: () => void }) {
  const { refresh, toast } = useApp()
  const today = todayISO()
  const [form, setForm] = useState({ name: goal?.name ?? '', target: goal ? inputCents(goal.targetCents) : '', saved: '', by: 'date' as 'date' | 'daily', deadline: goal?.deadline ?? addDays(today, 90), daily: '' })
  const set = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }))
  const targetCents = toCents(form.target)
  const savedCents = goal?.currentCents ?? Math.max(0, toCents(form.saved))
  const dailyCents = toCents(form.daily)
  const leftCents = Math.max(0, targetCents - savedCents)
  const deadline = form.by === 'date' ? form.deadline : dailyCents > 0 ? deadlineFor(leftCents, dailyCents, today) : ''
  const draft: SavingsGoal = { id: '', deposits: [], ...goal, name: form.name.trim(), targetCents, currentCents: savedCents, deadline, updatedAt: Date.now(), deletedAt: null }
  const ready = targetCents > 0 && Boolean(deadline)
  const preview = ready ? savingsPlan(draft, today) : undefined
  const save = async () => {
    if (!draft.name || targetCents <= 0) { toast('名称和金额都要填'); return }
    if (!deadline) { toast(form.by === 'date' ? '选一个日期' : '填每天打算存多少'); return }
    if (!goal && deadline < today) { toast('日期要在今天或以后'); return }
    await repository.putSavingsGoal({ ...draft, id: goal?.id ?? uid('goal') })
    await refresh(); onClose(); toast(goal ? '改好了' : `开始为「${draft.name}」攒钱`, true)
  }
  const remove = async () => {
    if (!goal) return
    const stamp = Date.now()
    await repository.putSavingsGoal({ ...goal, deletedAt: stamp, updatedAt: stamp })
    await refresh(); onClose(); toast(`删掉了「${goal.name}」`, true)
  }
  return <Drawer title={goal ? '修改目标' : '想买什么？'} onClose={onClose}>
    <form onSubmit={submit(save)}><div className="fgrid">
      <Field label="名称" full><input type="text" data-autofocus maxLength={40} placeholder="例如降噪耳机" value={form.name} onChange={(event) => set({ name: event.target.value })} /></Field>
      <Field label="要多少钱（元）" full={Boolean(goal)}><input type="text" className="num" inputMode="decimal" placeholder="0.00" value={form.target} onChange={(event) => set({ target: event.target.value })} /></Field>
      {!goal && <Field label="已经有多少（可以不填）"><input type="text" className="num" inputMode="decimal" placeholder="0.00" value={form.saved} onChange={(event) => set({ saved: event.target.value })} /></Field>}
      <div className="full"><Seg label="怎么安排" value={form.by} options={[['date', '定好哪天买'], ['daily', '定好每天存多少']]} onChange={(by) => set({ by })} /></div>
      {form.by === 'date' ? <Field label="哪天前攒够" full><input type="date" value={form.deadline} onChange={(event) => set({ deadline: event.target.value })} /></Field>
        : <Field label="每天存（元）" full><input type="text" className="num" inputMode="decimal" placeholder="0.00" value={form.daily} onChange={(event) => set({ daily: event.target.value })} /></Field>}
    </div>
      {preview && <p className="msg" role="status">{preview.status === 'done' ? '已经攒够了。' : preview.status === 'overdue' ? '这个日期已经过了。' : `还差 ${yuan(preview.leftCents)}，${fullDate(deadline, today)}前攒够，每天存 ${yuan(preview.perDayCents)}，一共 ${preview.daysLeft} 天。`}</p>}
      <div className="rva">{goal && <button type="button" className="btn ghost" onClick={() => void remove()}><Icon name="trash" />删除</button>}<span className="sp" /><button type="button" className="btn" onClick={onClose}>取消</button><button type="submit" className="btn pri">{goal ? '保存' : '开始攒'}</button></div>
    </form>
  </Drawer>
}

function BuyDrawer({ goal, onClose }: { goal: SavingsGoal; onClose: () => void }) {
  const { snapshot, ix, refresh, toast } = useApp()
  const [form, setForm] = useState({ amount: inputCents(goal.targetCents), categoryId: categoryFor(snapshot.categories, '购物').id, accountId: accountFor(snapshot.accounts, '').id })
  const set = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }))
  const { saving, run } = useSaveLock()
  const buy = async () => {
    const amountCents = toCents(form.amount)
    if (amountCents <= 0) { toast('填实际花了多少'); return }
    await repository.buyGoal(goal, { id: uid('tx'), date: todayISO(), time: nowHM(), type: 'expense', amountCents, categoryId: form.categoryId, accountId: form.accountId, note: goal.name, tags: [], worthy: true, source: 'manual', updatedAt: Date.now(), deletedAt: null })
    await refresh(); onClose(); toast(`「${goal.name}」买到了，记下一笔支出`, true)
  }
  return <Drawer title={`买到了「${goal.name}」`} sub="会记一笔今天的支出，这个目标收进「已经买到」" onClose={onClose}>
    <form inert={saving} onSubmit={submit(() => run(buy))}><div className="fgrid">
      <Field label="实际花了（元）" full><input type="text" data-autofocus className="num" inputMode="decimal" value={form.amount} onChange={(event) => set({ amount: event.target.value })} /></Field>
      <Field label="分类"><select value={form.categoryId} onChange={(event) => set({ categoryId: event.target.value })}>{pickable(ix.categories, 'expense').map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
      <Field label="付款账户"><select value={form.accountId} onChange={(event) => set({ accountId: event.target.value })}>{ix.accounts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
    </div><div className="rva"><span className="sp" /><button type="button" className="btn" onClick={onClose}>取消</button><button type="submit" disabled={saving} className="btn pri">记下来</button></div></form>
  </Drawer>
}

export function SavingsPage() {
  const { snapshot } = useApp()
  const [editing, setEditing] = useState<SavingsGoal | 'new' | null>(null)
  const [buying, setBuying] = useState<SavingsGoal | null>(null)
  const today = todayISO()
  const goals = openGoals(snapshot.savingsGoals)
  const bought = snapshot.savingsGoals.filter((item) => !item.deletedAt && item.boughtAt).sort((a, b) => (b.boughtAt ?? '').localeCompare(a.boughtAt ?? ''))
  const plans = goals.map((goal) => savingsPlan(goal, today))
  const saved = goals.reduce((sum, goal) => sum + goal.currentCents, 0)
  const left = plans.reduce((sum, plan) => sum + plan.leftCents, 0)
  const due = plans.reduce((sum, plan) => sum + plan.dueTodayCents, 0)
  const add = <button type="button" className="btn pri" onClick={() => setEditing('new')}><Icon name="plus" />新目标</button>
  return <div className="view">
    <PageHead title="攒钱" sub={goals.length ? `存了 ${yuan(saved)}，还差 ${yuan(left)}，${due ? `今天还该存 ${yuan(due)}` : '今天没有要存的了'}` : '想买的东西，一天一天攒出来'}>{goals.length > 0 && add}</PageHead>
    {goals.length ? <div className="pots">{goals.map((goal) => <GoalCard key={goal.id} goal={goal} onEdit={() => setEditing(goal)} onBuy={() => setBuying(goal)} />)}</div>
      : <div className="card"><Empty title="还没有想攒的东西">写下名字和价钱，这里会算出每天存多少、哪天能买。<p style={{ marginTop: 14 }}>{add}</p></Empty></div>}
    <p className="foot-note">这里的存入和取出只是给钱做记号，不算收支，也不改变账户余额。点「买到了」才会记一笔支出。</p>
    {bought.length > 0 && <section className="card" style={{ marginTop: 20 }}><h3>已经买到</h3>{bought.map((goal) => <div className="li" key={goal.id}><div>{goal.name}<small>{fullDate(goal.boughtAt ?? today, today)}</small></div><span className="num">{yuan(goal.targetCents)}</span></div>)}</section>}
    {editing && <GoalEditor goal={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    {buying && <BuyDrawer goal={buying} onClose={() => setBuying(null)} />}
  </div>
}
