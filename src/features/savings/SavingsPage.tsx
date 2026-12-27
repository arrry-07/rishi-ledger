import { useEffect, useId, useRef, useState } from 'react'
import { useApp } from '../../app-context'
import { useSaveLock } from '../../components/useLocalDraft'
import { Icon, Tile } from '../../components/icons'
import { Button, Card, FootBar, Meter, play, quiet, submit } from '../../components/kit'
import { Select } from '../../components/Select'
import { Drawer, Empty, Field, PageHead, Rolling, Seg } from '../../components/ui'
import { repository } from '../../db/repository'
import { inputCents, toCents } from '../../domain/money'
import { deadlineFor, openGoals, savingsPlan, type SavingsPlan } from '../../domain/savings/plan'
import type { SavingsGoal } from '../../domain/types'
import { addDays, dayLabel, daysBetween, nowHM, todayISO } from '../../lib/date'
import { triggerFeedback } from '../../lib/feedback'
import { percent, qty, uid, wholeYuan, yuan } from '../../lib/format'
import { accountFor, categoryFor, pickable } from '../../lib/ledger'

const fullDate = (date: string, today: string) => `${date.slice(0, 4) === today.slice(0, 4) ? '' : `${date.slice(0, 4)}年`}${dayLabel(date)}`

/** 存入或取出，今日页和攒钱页共用。 */
function useDeposit() {
  const { refresh, toast } = useApp()
  return async (goal: SavingsGoal, amountCents: number) => {
    const out = amountCents < 0
    if (out && -amountCents > goal.currentCents) { toast(`「${goal.name}」里只有 ${yuan(goal.currentCents)}`); return false }
    const stamp = Date.now()
    await repository.putSavingsGoal({ ...goal, currentCents: goal.currentCents + amountCents, deposits: [...goal.deposits, { id: uid('deposit'), date: todayISO(), amountCents, updatedAt: stamp, deletedAt: null }], updatedAt: stamp })
    await refresh()
    if (!out) void triggerFeedback('coin')
    toast(out ? `从「${goal.name}」取出 ${yuan(-amountCents)}` : `「${goal.name}」存入 ${yuan(amountCents)}`, true)
    return true
  }
}

/** 今日页的卡片：每个目标今天该存多少，点一下就存。 */
export function TodaySavings() {
  const { snapshot, go } = useApp()
  const deposit = useDeposit()
  const [busyId, setBusyId] = useState<string | null>(null)
  const today = todayISO()
  const goals = openGoals(snapshot.savingsGoals).map((goal) => ({ goal, plan: savingsPlan(goal, today) }))
  if (!goals.length) return null
  const quickSave = async (goal: SavingsGoal, cents: number) => {
    if (busyId) return
    setBusyId(goal.id)
    try { await deposit(goal, cents) } finally { setBusyId(null) }
  }
  return <Card id="today-savings" title="攒钱" extra={<button type="button" className="link sm" onClick={() => go('savings')}>全部</button>}>
    {goals.map(({ goal, plan }) => <div key={goal.id}>
      <div className="pot-row"><Tile name="savings" color="var(--in)" /><b>{goal.name}</b>{plan.dueTodayCents > 0 ? <Button small disabled={busyId === goal.id} aria-busy={busyId === goal.id} onClick={() => void quickSave(goal, plan.dueTodayCents)}>{busyId === goal.id ? '处理中…' : `存 ${yuan(plan.dueTodayCents)}`}</Button> : <span className="sm mu">{plan.status === 'done' ? '可以买了' : plan.status === 'overdue' ? '' : '今天已存够'}</span>}</div>
      <Meter value={goal.currentCents / Math.max(1, goal.targetCents) * 100} color="var(--in)" />
      <p className="mu">{plan.status === 'done' ? '已经攒够了' : plan.status === 'overdue' ? `过了计划日期，还差 ${yuan(plan.leftCents)}` : `还差 ${yuan(plan.leftCents)}，剩 ${qty(plan.daysLeft, '天')}`}</p>
    </div>)}
  </Card>
}

function outlook(goal: SavingsGoal, plan: SavingsPlan, today: string): string {
  const eta = plan.etaDate && `照最近的速度，${fullDate(plan.etaDate, today)}能攒够`
  if (plan.status === 'done') return '已经攒够了，可以去买了。'
  if (plan.status === 'overdue') return `过了计划的${fullDate(goal.deadline, today)}。${eta ? `${eta}。` : ''}改个日期，每天该存多少会重新算。`
  if (!plan.etaDate) return plan.status === 'idle' ? `最近 ${qty(30, '天')}没有存入，存一笔就能推算哪天攒够。` : '照最近的速度要十年以上，可以每天多存一点，或者把日期放宽。'
  const gap = daysBetween(plan.etaDate, goal.deadline)
  return `${eta}，${gap > 0 ? `比计划早 ${qty(gap, '天')}` : gap < 0 ? `比计划晚 ${qty(-gap, '天')}` : '和计划同一天'}。`
}

/** 钱存进来时陶罐轻轻一沉；进度条的增长在样式里。 */
function useSink(cents: number) {
  const ref = useRef<HTMLSpanElement>(null)
  const before = useRef(cents)
  useEffect(() => {
    const from = before.current
    before.current = cents
    if (cents <= from) return
    play(ref.current, [{ transform: 'none' }, { transform: 'translateY(4px) scale(1.04, .93)', offset: .4 }, { transform: 'none' }], { name: 'sink', duration: 240 })
  }, [cents])
  return ref
}

function GoalCard({ goal, onEdit, onBuy }: { goal: SavingsGoal; onEdit: () => void; onBuy: () => void }) {
  const { toast } = useApp()
  const deposit = useDeposit()
  const [amount, setAmount] = useState('')
  const [moving, setMoving] = useState(false)
  const amtId = useId()
  const jar = useSink(goal.currentCents)
  const today = todayISO()
  const plan = savingsPlan(goal, today)
  const done = plan.status === 'done'
  const quickDue = !amount.trim() && plan.dueTodayCents > 0
  const move = async (sign: 1 | -1, allowQuick = false) => {
    if (moving) return
    if (sign === 1 && allowQuick && !amount.trim() && plan.dueTodayCents > 0) {
      setMoving(true)
      try { await deposit(goal, plan.dueTodayCents) } finally { setMoving(false) }
      return
    }
    const cents = toCents(amount)
    if (cents <= 0) { toast('先填一个大于 0 的金额'); return }
    setMoving(true)
    try {
      if (await deposit(goal, sign * cents)) setAmount('')
    } finally {
      setMoving(false)
    }
  }
  const progress = percent(goal.currentCents, goal.targetCents)
  const liveDeposits = goal.deposits.filter((item) => !item.deletedAt)
  return <article className="card pot" aria-label={goal.name}>
    <div className="pot-state">
      <header className="pot-head"><span className="jar" ref={jar}><Tile name="savings" color="var(--in)" /></span><h2>{goal.name}</h2><Button small kind="ghost" onClick={onEdit}>修改</Button></header>
      <p className="sm mu">计划{fullDate(goal.deadline, today)}前攒够</p>
      <p className="num saved"><Rolling key={goal.id} cents={goal.currentCents} format={(value) => value === goal.currentCents ? yuan(value) : wholeYuan(value)} /> <span className="mu">/ {yuan(goal.targetCents)}</span></p>
      <div role="progressbar" aria-label="攒钱进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, progress)}><Meter value={goal.currentCents / Math.max(1, goal.targetCents) * 100} color="var(--in)" /></div>
      {!done && <dl className="facts">
        <div><dt>还差</dt><dd className="num">{yuan(plan.leftCents)}</dd></div>
        <div><dt>剩下</dt>{plan.daysLeft ? <dd className="num">{plan.daysLeft}<small className="unit">天</small></dd> : <dd className="unit-txt">已到期</dd>}</div>
        <div><dt>每天存</dt><dd className="num">{plan.perDayCents ? yuan(plan.perDayCents) : '—'}</dd></div>
      </dl>}
    </div>
    <div className="pot-do">
      <p className="sm">{outlook(goal, plan, today)}</p>
      <form className="putin" onSubmit={submit(() => move(1, false))}>
        <label className="sm mu" htmlFor={amtId}>金额（元）</label>
        <input id={amtId} type="text" className="num" inputMode="decimal" disabled={moving} aria-label={`${goal.name}的金额`} placeholder={plan.dueTodayCents ? '存别的数' : '金额'} value={amount} onChange={(event) => setAmount(event.target.value)} />
        <Button type="button" kind={done ? undefined : 'pri'} className="in-pot" disabled={moving} aria-busy={moving} onClick={() => void move(1, true)}>{moving ? '处理中…' : (quickDue ? `存入 ${yuan(plan.dueTodayCents)}` : '存入')}</Button><Button disabled={moving} onClick={() => void move(-1)}>取出</Button>
        <Button kind={done ? 'pri' : 'ghost'} className="buy" disabled={moving} onClick={onBuy}>买到了</Button>
      </form>
      {liveDeposits.length > 0 && <details className="sm"><summary>存取记录，{qty(liveDeposits.length, '笔')}</summary>
        {liveDeposits.slice(-20).reverse().map((item) => <div className="li" key={item.id}><div>{fullDate(item.date, today)}{item.note && <small>{item.note}</small>}</div><span className={`num ${item.amountCents < 0 ? '' : 'in'}`}>{item.amountCents < 0 ? '取出' : '存入'} {yuan(Math.abs(item.amountCents))}</span></div>)}
        {liveDeposits.length > 20 && <p className="mu">只列出最近 {qty(20, '笔')}</p>}
      </details>}
    </div>
  </article>
}

function GoalEditor({ goal, onClose }: { goal?: SavingsGoal; onClose: () => void }) {
  const { refresh, toast } = useApp()
  const today = todayISO()
  const [form, setForm] = useState({ name: goal?.name ?? '', target: goal ? inputCents(goal.targetCents) : '', saved: '', by: 'date' as 'date' | 'daily', deadline: goal?.deadline ?? addDays(today, 90), daily: '' })
  const [errors, setErrors] = useState<{ name?: string; target?: string; deadline?: string; daily?: string }>({})
  const errPrefix = useId()
  const nameRef = useRef<HTMLInputElement>(null)
  const targetRef = useRef<HTMLInputElement>(null)
  const dateRef = useRef<HTMLInputElement>(null)
  const dailyRef = useRef<HTMLInputElement>(null)
  const set = (patch: Partial<typeof form>) => { setForm((current) => ({ ...current, ...patch })); setErrors({}) }
  const focus = (el: HTMLInputElement | null) => { el?.scrollIntoView({ block: 'center', behavior: quiet() ? 'auto' : 'smooth' }); el?.focus() }
  const targetCents = toCents(form.target)
  const savedCents = goal?.currentCents ?? Math.max(0, toCents(form.saved))
  const dailyCents = toCents(form.daily)
  const leftCents = Math.max(0, targetCents - savedCents)
  const deadline = form.by === 'date' ? form.deadline : dailyCents > 0 ? deadlineFor(leftCents, dailyCents, today) : ''
  const draft: SavingsGoal = { id: '', deposits: [], ...goal, name: form.name.trim(), targetCents, currentCents: savedCents, deadline, updatedAt: Date.now(), deletedAt: null }
  const ready = targetCents > 0 && Boolean(deadline)
  const preview = ready ? savingsPlan(draft, today) : undefined
  const { saving, run } = useSaveLock()
  const save = () => run(async () => {
    const next: typeof errors = {}
    if (!draft.name) next.name = '先起个名字'
    if (targetCents <= 0) next.target = '金额要大于 0'
    if (!deadline) {
      if (form.by === 'date') next.deadline = '选一个日期'
      else next.daily = '填每天打算存多少'
    } else if (!goal && deadline < today) next.deadline = '日期要在今天或以后'
    if (Object.keys(next).length) {
      setErrors(next)
      toast(next.name && next.target ? '名称和金额都要填' : next.name ?? next.target ?? next.deadline ?? next.daily!)
      focus(next.name ? nameRef.current : next.target ? targetRef.current : next.deadline ? dateRef.current : dailyRef.current)
      return
    }
    await repository.putSavingsGoal({ ...draft, id: goal?.id ?? uid('goal') })
    await refresh(); onClose(); toast(goal ? '改好了' : `开始为「${draft.name}」攒钱`, true)
  })
  const remove = () => run(async () => {
    if (!goal) return
    const stamp = Date.now()
    await repository.putSavingsGoal({ ...goal, deletedAt: stamp, updatedAt: stamp })
    await refresh(); void triggerFeedback('delete'); onClose(); toast(`删掉了「${goal.name}」`, true)
  })
  return <Drawer title={goal ? '修改目标' : '想买什么？'} inlineFeedback={false} onClose={onClose}>
    <form onSubmit={submit(save)}><div className="fgrid">
      <Field label="名称" full error={errors.name} errorId={`${errPrefix}-name`}><input ref={nameRef} type="text" data-autofocus maxLength={40} placeholder="例如降噪耳机" aria-invalid={errors.name ? true : undefined} aria-describedby={errors.name ? `${errPrefix}-name` : undefined} value={form.name} onChange={(event) => set({ name: event.target.value })} /></Field>
      <Field label="要多少钱（元）" full={Boolean(goal)} error={errors.target} errorId={`${errPrefix}-target`}><input ref={targetRef} type="text" className="num" inputMode="decimal" placeholder="0.00" aria-invalid={errors.target ? true : undefined} aria-describedby={errors.target ? `${errPrefix}-target` : undefined} value={form.target} onChange={(event) => set({ target: event.target.value })} /></Field>
      {!goal && <Field label="已经有多少（可以不填）"><input type="text" className="num" inputMode="decimal" placeholder="0.00" value={form.saved} onChange={(event) => set({ saved: event.target.value })} /></Field>}
      <div className="full"><Seg label="怎么安排" value={form.by} options={[['date', '定好哪天买'], ['daily', '定好每天存多少']]} onChange={(by) => set({ by })} /></div>
      {form.by === 'date' ? <Field label="哪天前攒够" full error={errors.deadline} errorId={`${errPrefix}-date`}><input ref={dateRef} type="date" aria-invalid={errors.deadline ? true : undefined} aria-describedby={errors.deadline ? `${errPrefix}-date` : undefined} value={form.deadline} onChange={(event) => set({ deadline: event.target.value })} /></Field>
        : <Field label="每天存（元）" full error={errors.daily || errors.deadline} errorId={`${errPrefix}-daily`}><input ref={dailyRef} type="text" className="num" inputMode="decimal" placeholder="0.00" aria-invalid={errors.daily || errors.deadline ? true : undefined} aria-describedby={errors.daily || errors.deadline ? `${errPrefix}-daily` : undefined} value={form.daily} onChange={(event) => set({ daily: event.target.value })} /></Field>}
    </div>
      {preview && <p className="msg" role="status">{preview.status === 'done' ? '已经攒够了。' : preview.status === 'overdue' ? '这个日期已经过了。' : `还差 ${yuan(preview.leftCents)}，${fullDate(deadline, today)}前攒够，每天存 ${yuan(preview.perDayCents)}，一共 ${qty(preview.daysLeft, '天')}。`}</p>}
      <FootBar>{goal && <button type="button" className="btn ghost bad-ghost" disabled={saving} onClick={() => void remove()}><Icon name="trash" />删除</button>}<span className="sp" /><button type="button" className="btn" disabled={saving} onClick={onClose}>取消</button><button type="submit" className="btn pri" disabled={saving} aria-busy={saving}>{saving ? '保存中…' : (goal ? '保存' : '开始攒')}</button></FootBar>
    </form>
  </Drawer>
}

function BuyDrawer({ goal, onClose }: { goal: SavingsGoal; onClose: () => void }) {
  const { snapshot, ix, refresh, toast } = useApp()
  const [form, setForm] = useState({ amount: inputCents(goal.targetCents), categoryId: categoryFor(snapshot.categories, '购物').id, accountId: accountFor(snapshot.accounts, '').id })
  const [amountError, setAmountError] = useState('')
  const amountErrId = useId()
  const amountRef = useRef<HTMLInputElement>(null)
  const set = (patch: Partial<typeof form>) => { setForm((current) => ({ ...current, ...patch })); if ('amount' in patch) setAmountError('') }
  const { saving, run } = useSaveLock()
  const buy = async () => {
    const amountCents = toCents(form.amount)
    if (amountCents <= 0) {
      setAmountError('填实际花了多少')
      toast('填实际花了多少')
      amountRef.current?.scrollIntoView({ block: 'center', behavior: quiet() ? 'auto' : 'smooth' })
      amountRef.current?.focus()
      return
    }
    await repository.buyGoal(goal, { id: uid('tx'), date: todayISO(), time: nowHM(), type: 'expense', amountCents, categoryId: form.categoryId, accountId: form.accountId, note: goal.name, tags: [], worthy: true, source: 'manual', updatedAt: Date.now(), deletedAt: null })
    await refresh(); void triggerFeedback('stamp'); onClose(); toast(`「${goal.name}」买到了，记下一笔支出`, true)
  }
  return <Drawer title={`买到了「${goal.name}」`} sub="会记一笔今天的支出，这个目标收进「已经买到」" inlineFeedback={false} onClose={onClose}>
    <form inert={saving} onSubmit={submit(() => run(buy, '没有保存成功，刚填的还在，再试一次；一直不行就看看手机空间'))}><div className="fgrid">
      <Field label="实际花了（元）" full error={amountError} errorId={amountErrId}><input ref={amountRef} type="text" data-autofocus className="num" inputMode="decimal" aria-invalid={amountError ? true : undefined} aria-describedby={amountError ? amountErrId : undefined} value={form.amount} onChange={(event) => set({ amount: event.target.value })} /></Field>
      <Field label="分类"><Select aria-label="分类" value={form.categoryId} onChange={(event) => set({ categoryId: event.target.value })}>{pickable(ix.categories, 'expense').map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></Field>
      <Field label="付款账户"><Select aria-label="付款账户" value={form.accountId} onChange={(event) => set({ accountId: event.target.value })}>{ix.accounts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></Field>
    </div><FootBar><span className="sp" /><button type="button" className="btn" onClick={onClose}>取消</button><button type="submit" disabled={saving} className="btn pri">记下来</button></FootBar></form>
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
  const add = <Button kind="pri" onClick={() => setEditing('new')}><Icon name="plus" />新目标</Button>
  return <div className="view">
    <PageHead title="攒钱" sub={goals.length === 1 ? `存了 ${yuan(saved)}，还差 ${yuan(left)}` : goals.length > 1 ? `存了 ${yuan(saved)}，还差 ${yuan(left)}，${due ? `今天还该存 ${yuan(due)}` : '今天没有要存的了'}` : '想买的东西，一天一天攒出来'}>{goals.length > 0 && add}</PageHead>
    {goals.length ? <div className="pots">{goals.map((goal) => <GoalCard key={goal.id} goal={goal} onEdit={() => setEditing(goal)} onBuy={() => setBuying(goal)} />)}</div>
      : <div className="card"><Tile name="savings" color="var(--in)" className="none-yet" /><Empty title="还没有想攒的东西">写下名字和价钱，这里会算出每天存多少、哪天能买。<p style={{ marginTop: 14 }}>{add}</p></Empty></div>}
    <p className="foot-note">这里的存入和取出只是给钱做记号，不算收支，也不改变账户余额。点「买到了」才会记一笔支出。</p>
    {bought.length > 0 && <Card className="list bought" title="已经买到"><div className="rows">{bought.map((goal) => <div className="li" key={goal.id}><div>{goal.name}<small>{fullDate(goal.boughtAt ?? today, today)}</small></div><span className="num">{yuan(goal.targetCents)}</span></div>)}</div></Card>}
    {editing && <GoalEditor goal={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    {buying && <BuyDrawer goal={buying} onClose={() => setBuying(null)} />}
  </div>
}
