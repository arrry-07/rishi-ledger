import { useId, useRef, useState } from 'react'
import { useApp } from '../../app-context'
import { Icon, Tile, type IconName } from '../../components/icons'
import { Button, Card, FootBar, Grow, Meter, MoneyInput, quiet, Row, Rows, submit, Tool } from '../../components/kit'
import { Select } from '../../components/Select'
import { Drawer, Field } from '../../components/ui'
import { useSaveLock } from '../../components/useLocalDraft'
import { LedgerRuleError, repository } from '../../db/repository'
import { calculateAccountBalances, formatCents, inputCents, toCents } from '../../domain/money'
import type { RuleEdit } from '../../domain/recurring/scheduler'
import type { Account, Category, RecurringRule } from '../../domain/types'
import { todayISO } from '../../lib/date'
import { listAmount, uid, wholeYuan } from '../../lib/format'
import { accountLook, CATEGORY_COLORS, CATEGORY_ICONS } from '../../lib/categoryLook'
import { BUDGET_KEY, flow, pickable } from '../../lib/ledger'

type RuleCode = LedgerRuleError['code']
type Say = Partial<Record<RuleCode, string>>

const SAY: Record<RuleCode, string> = {
  empty_name: '先起个名字',
  duplicate_name: '这个名字已经有了，换一个',
  last_account: '至少留一个在用账户',
  protected_category: '「其他」和「其他收入」要留着兜底，不能删',
  inactive_account: '这个账户已停用，换一个在用的账户',
  inactive_category: '这个分类已删除或收支对不上，换一个分类',
  in_use: '还有固定收支在用，先改它们或暂停',
  invalid_amount: '金额核对一下再保存',
  invalid_day: '日期核对一下：每周填 1 到 7，每月填 1 到 31',
  invalid_link: '关联的记录已经变了，重新选一下',
  not_found: '这一项已经变了，看一下刷新后的列表',
  stale_epoch: '账本已在别处更换，已刷新当前内容'
}

const quoted = (names: string[]) => names.map((name) => `「${name}」`).join('')

const SAVE_FAIL = '没有保存成功，刚填的还在，再试一次；一直不行就看看手机空间'

/** 改账户、分类和固定收支：连点只写一次；规则不允许时刷新列表，按 code 说清原因和下一步。 */
function useRuleSave() {
  const { refresh, toast } = useApp()
  const { saving, run } = useSaveLock()
  const attempt = (write: () => Promise<void>, say: Say = {}, failMessage?: string) => run(async () => {
    try { await write() }
    catch (error) {
      if (!(error instanceof LedgerRuleError)) throw error
      await refresh()
      toast(say[error.code] ?? (error.ruleNames.length ? `固定收支${quoted(error.ruleNames)}还在用，先改它们或暂停` : SAY[error.code]))
    }
  }, failMessage)
  return { saving, attempt }
}

const ICON_NAMES: Partial<Record<IconName, string>> = { food: '饭碗', social: '酒杯', digital: '手提袋', learn: '书', move: '公交车', home: '房子', fun: '票', other: '标签', income: '铜钱', savings: '陶罐', wallet: '钱包', star: '星星', photo: '照片', read: '笔尖', cash: '纸币', card: '卡片' }
const COLOR_NAMES: Record<(typeof CATEGORY_COLORS)[number], string> = { food: '棕', social: '玫红', digital: '蓝紫', learn: '绿', move: '青', home: '黄', fun: '紫', other: '灰' }
const PROTECTED = (item: Category) => ['cat-other', 'cat-other-income'].includes(item.id) || ['其他', '其他收入'].includes(item.name.trim())
const FLOW_NAMES = { expense: '支出', income: '收入' }

export function BudgetPanel() {
  const { snapshot, ix, refresh, toast } = useApp()
  const { saving, attempt } = useRuleSave()
  const [name, setName] = useState('')
  const [type, setType] = useState<'expense' | 'income'>('expense')
  const [icon, setIcon] = useState<IconName>()
  const [color, setColor] = useState<(typeof CATEGORY_COLORS)[number]>()
  const month = todayISO().slice(0, 7)
  const items = ix.txIn(month)
  const spent = flow(items, 'expense')
  const beyond = ix.budgetCents ? spent - ix.budgetCents : 0
  const removed = snapshot.categories.filter((item) => item.deletedAt).sort((a, b) => a.sortOrder - b.sortOrder)
  // 不挑也行：图标按收支给一个内置分类没用过的，颜色取现在用得最少的
  const uses = (token: string) => ix.categories.filter((item) => ix.badge(item.id).color === `var(--c-${token})`).length
  const chosenIcon = icon ?? (type === 'expense' ? 'wallet' : 'cash')
  const chosenColor = color ?? CATEGORY_COLORS.reduce((best, token) => uses(token) < uses(best) ? token : best)
  const saveTotal = async (cents: number) => { await repository.setMeta(BUDGET_KEY, cents); await refresh(); toast(cents ? `每月总预算改成 ${wholeYuan(cents)}` : '每月总预算改成不限', true) }
  const saveCategory = (category: Category, cents: number) => attempt(async () => { await repository.putCategory({ ...category, monthlyBudgetCents: cents || null, updatedAt: Date.now() }); await refresh(); toast(cents ? `${category.name}预算改成 ${wholeYuan(cents)}` : `${category.name}预算改成不限`, true) }, {}, SAVE_FAIL)
  const add = () => attempt(async () => {
    const saved = await repository.addCategory({ name, flow: type, icon: chosenIcon, colorToken: chosenColor })
    const revived = snapshot.categories.some((item) => item.id === saved.id)
    setName(''); setIcon(undefined); setColor(undefined); await refresh()
    toast(revived ? `恢复了删掉过的「${saved.name}」，预算和图标还是原来的` : `${FLOW_NAMES[type]}分类「${saved.name}」已添加`, true)
  }, { empty_name: '先给分类起个名字', duplicate_name: `已经有叫「${name.trim()}」的分类，换个名字` }, SAVE_FAIL)
  const remove = (item: Category) => attempt(async () => { await repository.removeCategory(item.id); await refresh(); toast(`「${item.name}」已删除，旧账目还显示原名`, true) })
  const restore = (item: Category) => attempt(async () => { await repository.restoreCategory(item.id); await refresh(); toast(`「${item.name}」已恢复`, true) }, { duplicate_name: `已经有在用的「${item.name}」，先删掉那个再恢复` })
  const trash = (item: Category) => PROTECTED(item) ? <span className="nodel" /> : <Tool label={`删除${item.name}`} disabled={saving} onClick={() => void remove(item)}><Icon name="trash" /></Tool>
  return <>
    <Card>
      <div className="total"><label htmlFor="budget">每月总预算</label><MoneyInput id="budget" grouped prefix="¥" cents={ix.budgetCents} placeholder="不限" onSave={(cents) => void saveTotal(cents)} /><span className={beyond > 0 ? 'bad' : 'mu'}>{Number(month.slice(5))}月已花 {wholeYuan(spent)}{beyond > 0 && `，超了 ${wholeYuan(beyond)}`}</span></div>
      <Meter thin value={ix.budgetCents ? spent / ix.budgetCents * 100 : 0} color={beyond > 0 ? 'var(--bad)' : undefined} />
    </Card>
    <Card title="支出分类和预算"><Rows>{pickable(ix.categories, 'expense').map((item) => {
      const used = flow(items.filter((entry) => entry.categoryId === item.id), 'expense')
      const budget = item.monthlyBudgetCents
      const badge = ix.badge(item.id)
      const over = budget !== null && budget > 0 && used > budget
      return <Grow key={item.id} id={item.id}><Row badge={badge} title={item.name} hint={over ? <span className="bad">已花 {wholeYuan(used)}，超了 {wholeYuan(used - budget)}</span> : `已花 ${wholeYuan(used)}${budget ? '' : '，不限额'}`} below={budget ? <Meter thin value={used / budget * 100} color={over ? 'var(--bad)' : badge.color} /> : undefined}>
        <MoneyInput label={`${item.name}预算`} cents={budget} placeholder="不限" onSave={(cents) => void saveCategory(item, cents)} />{trash(item)}
      </Row></Grow>
    })}</Rows></Card>
    <Card title="收入分类"><Rows>{pickable(ix.categories, 'income').map((item) => <Grow key={item.id} id={item.id}><Row badge={ix.badge(item.id)} title={item.name} hint={`本月收到 ${wholeYuan(flow(items.filter((entry) => entry.categoryId === item.id), 'income'))}`}>{trash(item)}</Row></Grow>)}</Rows></Card>
    <Card title="加一个分类"><form className="form" onSubmit={submit(add)}>
      <div className="grid">
        <Field label="收支"><Select aria-label="收支" value={type} onChange={(event) => setType(event.target.value as 'expense' | 'income')}><option value="expense">支出</option><option value="income">收入</option></Select></Field>
        <Field label="分类名"><input type="text" placeholder="比如宠物" value={name} onChange={(event) => setName(event.target.value)} /></Field>
      </div>
      <details className="lookpick"><summary><Tile name={chosenIcon} color={`var(--c-${chosenColor})`} />换图标和颜色</summary>
        <div className="picks" role="radiogroup" aria-label="图标">{CATEGORY_ICONS.map((id) => <label key={id} title={ICON_NAMES[id]}><input type="radio" name="cat-icon" aria-label={ICON_NAMES[id]} checked={chosenIcon === id} onChange={() => setIcon(id)} /><Tile name={id} color={`var(--c-${chosenColor})`} /></label>)}</div>
        <div className="dots" role="radiogroup" aria-label="颜色">{CATEGORY_COLORS.map((id) => <label key={id} title={COLOR_NAMES[id]}><input type="radio" name="cat-color" aria-label={COLOR_NAMES[id]} checked={chosenColor === id} onChange={() => setColor(id)} /><i style={{ background: `var(--c-${id})` }} /></label>)}</div>
      </details>
      <div className="do-row"><Button type="submit" kind="pri" disabled={saving}>添加分类</Button></div>
    </form></Card>
    {removed.length > 0 && <Card><details><summary>已删除 {removed.length} 个分类</summary>{removed.map((item) => <Row key={item.id} badge={ix.badge(item.id)} title={item.name} hint={FLOW_NAMES[item.flow]}><Button small aria-label={`恢复${item.name}`} disabled={saving} onClick={() => void restore(item)}>恢复</Button></Row>)}</details></Card>}
  </>
}

const KINDS: Array<[Account['kind'], string]> = [['other', '其他'], ['wechat', '微信'], ['alipay', '支付宝'], ['bank', '银行卡'], ['cash', '现金']]
const kindName = (kind: Account['kind']) => KINDS.find(([id]) => id === kind)?.[1] ?? '其他'
const kindHint = (item: Account) => KINDS.some(([, text]) => text === item.name) ? undefined : kindName(item.kind)
const kindOptions = KINDS.map(([id, text]) => <option key={id} value={id}>{text}</option>)

function AccountDrawer({ account, balance, onClose }: { account: Account; balance: number; onClose: () => void }) {
  const { snapshot, ix, refresh, toast, go } = useApp()
  const { saving, attempt } = useRuleSave()
  const [name, setName] = useState(account.name)
  const [kind, setKind] = useState(account.kind)
  const [initial] = useState(() => inputCents(balance))
  const [actual, setActual] = useState(initial)
  const [actualError, setActualError] = useState('')
  const errId = useId()
  const actualRef = useRef<HTMLInputElement>(null)
  const rules = snapshot.recurringRules.filter((item) => !item.deletedAt && item.enabled && item.accountId === account.id).map((item) => item.title)
  const last = !ix.accounts.some((item) => item.id !== account.id)
  const money = formatCents(Math.abs(balance))
  const effect = !account.includeInNetWorth ? '它本来就不算进总额。' : balance > 0 ? `现在的 ${money} 会从总额里拿掉。` : balance < 0 ? `它欠的 ${money} 不再从总额里扣。` : '现在余额是 0，总额不变。'
  const save = () => attempt(async () => {
    const amount = actual.replace(/[−－]/g, '-').replace(/[,，¥￥元\s]/g, '')
    // 余额没动过就不传，保存时仓库按最新流水算，不会把刚记的账抵掉
    const calibrate = amount !== '' && amount !== initial
    if (calibrate && !/^-?(\d+(\.\d*)?|\.\d+)$/.test(amount)) {
      setActualError('余额只填数字，欠着钱就在前面加减号')
      toast('余额只填数字，欠着钱就在前面加减号')
      actualRef.current?.scrollIntoView({ block: 'center', behavior: quiet() ? 'auto' : 'smooth' })
      actualRef.current?.focus()
      return
    }
    setActualError('')
    const changes = { ...(name.trim() !== account.name && { name }), ...(kind !== account.kind && { kind }), ...(calibrate && { actualBalanceCents: toCents(amount) }) }
    if (!Object.keys(changes).length) { onClose(); return }
    await repository.editAccount(account.id, changes)
    await refresh(); onClose(); toast('账户已更新', true)
  }, { empty_name: '先给账户起个名字', duplicate_name: '已经有同名账户，换一个名字', invalid_amount: '余额数字太大了，核对一下' }, SAVE_FAIL)
  const disable = () => attempt(async () => {
    await repository.disableAccount(account.id)
    await refresh(); onClose(); toast(`「${account.name}」已停用`, true)
  })
  return <Drawer title="编辑账户" sub={account.name} inlineFeedback={false} onClose={onClose}>
    <form onSubmit={submit(save)}>
      <div className="fgrid">
        <Field label="名字"><input type="text" value={name} onChange={(event) => setName(event.target.value)} /></Field>
        <Field label="类型"><Select aria-label="类型" value={kind} onChange={(event) => setKind(event.target.value as Account['kind'])}>{kindOptions}</Select></Field>
        <Field label="现在实际余额（元）" full error={actualError} errorId={errId}><input ref={actualRef} type="text" className="num" inputMode="decimal" aria-invalid={actualError ? true : undefined} aria-describedby={actualError ? errId : undefined} value={actual} onChange={(event) => { setActual(event.target.value); if (actualError) setActualError('') }} /></Field>
        {/* 有的手机数字键盘没有减号 */}
        <label className="check full"><input type="checkbox" checked={/^\s*[-−－]/.test(actual)} onChange={(event) => setActual(event.target.checked ? `-${actual.trim()}` : actual.trim().replace(/^[-−－]/, ''))} />这是欠的钱，记成负数</label>
        <p className="full mu sm">填你现在真实看到的数就行。不会多出一笔账，收支统计不变。</p>
      </div>
      <div className="stop">
        {rules.length ? <><p>还不能停用：固定收支{quoted(rules)}正用着它。先改它们的账户，或者暂停。</p><Button onClick={() => go('settings', 'repeat')}>去固定收支</Button></>
          : last ? <p>这是最后一个在用账户，至少要留一个。</p>
            : <p>停用后记账时选不到它，旧账目照常显示，以后可以恢复。{effect}</p>}
        <Button kind="danger" disabled={saving || rules.length > 0 || last} onClick={() => void disable()}>停用账户</Button>
      </div>
      <FootBar><span className="sp" /><Button onClick={onClose}>取消</Button><Button type="submit" kind="pri" disabled={saving}>保存</Button></FootBar>
    </form>
  </Drawer>
}

export function AccountsPanel() {
  const { snapshot, ix, refresh, toast } = useApp()
  const { saving, attempt } = useRuleSave()
  const [name, setName] = useState('')
  const [kind, setKind] = useState<Account['kind']>('other')
  const [editing, setEditing] = useState<string>()
  const balances = new Map(calculateAccountBalances(snapshot.accounts, snapshot.transactions).map((item) => [item.accountId, item.balanceCents]))
  const stopped = snapshot.accounts.filter((item) => item.deletedAt).sort((a, b) => a.sortOrder - b.sortOrder)
  const chosen = ix.accounts.find((item) => item.id === editing)
  const add = () => attempt(async () => {
    const saved = await repository.addAccount({ name, kind })
    const revived = snapshot.accounts.some((item) => item.id === saved.id)
    setName(''); await refresh()
    toast(!revived ? '新账户已添加' : `恢复了停用过的「${saved.name}」，旧账目接上了${saved.kind === kind ? '' : `，类型还是${kindName(saved.kind)}`}`, true)
  }, { empty_name: '先给账户起个名字', duplicate_name: '已经有同名账户，换一个名字' }, SAVE_FAIL)
  const restore = (item: Account) => attempt(async () => { await repository.restoreAccount(item.id); await refresh(); toast(`「${item.name}」已恢复`, true) }, { duplicate_name: `已经有在用的「${item.name}」，先给那个改名再恢复` })
  const stoppedRows = stopped.map((item) => <Row key={item.id} badge={accountLook(item.kind)} title={item.name} hint={kindHint(item)}><Button small aria-label={`恢复${item.name}`} disabled={saving} onClick={() => void restore(item)}>恢复</Button></Row>)
  return <>
    {ix.accounts.length > 0
      ? <Card><Rows>{ix.accounts.map((item) => <Grow key={item.id} id={item.id}><Row badge={accountLook(item.kind)} title={<button type="button" className="rowopen" onClick={() => setEditing(item.id)}>{item.name}</button>} hint={kindHint(item)}><span className="num">{listAmount(balances.get(item.id) ?? 0)}</span><Icon name="right" small /></Row></Grow>)}</Rows></Card>
      : <Card title="恢复一个账户"><p className="msg">现在一个在用的账户都没有，记的账没地方放。两台设备各停用了一个时会这样。恢复一个，或在下面新加一个。</p>{stoppedRows}</Card>}
    {ix.accounts.length > 0 && stopped.length > 0 && <Card><details><summary>已停用 {stopped.length} 个账户</summary>{stoppedRows}</details></Card>}
    <Card title="加一个账户"><form className="form" onSubmit={submit(add)}>
      <div className="grid"><Field label="名字"><input type="text" placeholder="比如校园卡" value={name} onChange={(event) => setName(event.target.value)} /></Field><Field label="类型"><Select aria-label="类型" value={kind} onChange={(event) => setKind(event.target.value as Account['kind'])}>{kindOptions}</Select></Field></div>
      <div className="do-row"><Button type="submit" kind="pri" disabled={saving}>添加账户</Button></div>
    </form></Card>
    {chosen && <AccountDrawer account={chosen} balance={balances.get(chosen.id) ?? 0} onClose={() => setEditing(undefined)} />}
  </>
}

const CADENCE = { monthly: '每月', weekly: '每周', daily: '每天' }
function when(rule: RecurringRule): string {
  if (rule.dayOfPeriod === null) return '周期日期缺失，暂不入账'
  return rule.cadence === 'daily' ? '每天' : rule.cadence === 'weekly' ? `每周${'一二三四五六日'[rule.dayOfPeriod - 1] ?? ''}` : `每月 ${rule.dayOfPeriod} 日`
}

interface RuleDraft { title: string; amount: string; type: 'income' | 'expense'; categoryId: string; accountId: string; cadence: RecurringRule['cadence']; day: string; auto: boolean }
const BLANK: RuleDraft = { title: '', amount: '', type: 'expense', categoryId: '', accountId: '', cadence: 'monthly', day: '1', auto: false }
const draftOf = (rule: RecurringRule): RuleDraft => ({ title: rule.title, amount: inputCents(rule.amountCents), type: rule.type, categoryId: rule.categoryId, accountId: rule.accountId, cadence: rule.cadence, day: String(rule.dayOfPeriod ?? ''), auto: rule.autoPost })

/** 新增和修改共用：把表单读成规则字段，填得不对时返回要说的话。没挑分类和账户时取第一个。 */
function useRuleForm(initial: RuleDraft) {
  const { ix } = useApp()
  const [form, setForm] = useState(initial)
  const set = (patch: Partial<RuleDraft>) => setForm((current) => ({ ...current, ...patch }))
  const categoryId = form.categoryId || pickable(ix.categories, form.type)[0]?.id || ''
  const accountId = form.accountId || ix.accounts[0]?.id || ''
  const read = () => {
    const limit = form.cadence === 'weekly' ? 7 : 31
    const day = Math.round(Number(form.day))
    if (!form.title.trim() || toCents(form.amount) <= 0) return '名称和金额都要填'
    if (form.cadence !== 'daily' && !(day >= 1 && day <= limit)) return form.cadence === 'weekly' ? '每周填 1 到 7，1 是周一' : '每月填 1 到 31'
    if (!accountId) return '没有在用的账户，先到「账户」里恢复一个'
    if (!categoryId) return '没有可选的分类，先到「分类和预算」里加一个'
    return { title: form.title.trim(), type: form.type, amountCents: toCents(form.amount), categoryId, accountId, cadence: form.cadence, dayOfPeriod: form.cadence === 'daily' ? 1 : day, autoPost: form.auto }
  }
  return { form, set, setForm, categoryId, accountId, read }
}

function RuleFields({ form, set, categoryId, accountId }: ReturnType<typeof useRuleForm>) {
  const { ix } = useApp()
  const categories = pickable(ix.categories, form.type)
  return <div className="grid">
    <Field label="名称"><input type="text" placeholder="比如话费" value={form.title} onChange={(event) => set({ title: event.target.value })} /></Field>
    <Field label="金额"><input type="text" className="num" inputMode="decimal" placeholder="0.00" value={form.amount} onChange={(event) => set({ amount: event.target.value })} /></Field>
    <Field label="收支"><Select aria-label="收支" value={form.type} onChange={(event) => set({ type: event.target.value as 'income' | 'expense', categoryId: '' })}><option value="expense">支出</option><option value="income">收入</option></Select></Field>
    <Field label="分类"><Select aria-label="分类" value={categoryId} onChange={(event) => set({ categoryId: event.target.value })}>
      {categoryId && !categories.some((item) => item.id === categoryId) && <option value={categoryId}>{ix.category(categoryId)?.name ?? '原分类'}（已删除）</option>}
      {categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
    </Select></Field>
    <Field label="账户"><Select aria-label="账户" value={accountId} onChange={(event) => set({ accountId: event.target.value })}>
      {accountId && !ix.accounts.some((item) => item.id === accountId) && <option value={accountId}>{ix.account(accountId)?.name ?? '原账户'}（已停用）</option>}
      {ix.accounts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
    </Select></Field>
    <Field label="周期"><Select aria-label="周期" value={form.cadence} onChange={(event) => set({ cadence: event.target.value as RecurringRule['cadence'] })}>{Object.entries(CADENCE).map(([id, text]) => <option key={id} value={id}>{text}</option>)}</Select></Field>
    {form.cadence !== 'daily' && <Field label={form.cadence === 'weekly' ? '周几，1 是周一' : '几号，1 到 31'}><input type="text" inputMode="numeric" value={form.day} onChange={(event) => set({ day: event.target.value })} /></Field>}
    <label className="check"><input type="checkbox" checked={form.auto} onChange={(event) => set({ auto: event.target.checked })} />到期自动入账</label>
  </div>
}

/** 这条规则用的账户、分类里，哪个已经不在用了。 */
function useGone() {
  const { ix } = useApp()
  return (rule: RecurringRule) => [
    !ix.accounts.some((item) => item.id === rule.accountId) && `账户「${ix.account(rule.accountId)?.name ?? '原账户'}」已停用`,
    !ix.categories.some((item) => item.id === rule.categoryId) && `分类「${ix.category(rule.categoryId)?.name ?? '原分类'}」已删除`
  ].filter(Boolean).join('，')
}

function RuleDrawer({ rule, onClose }: { rule: RecurringRule; onClose: () => void }) {
  const { refresh, toast } = useApp()
  const { saving, attempt } = useRuleSave()
  const [initial] = useState(() => draftOf(rule))
  const fields = useRuleForm(initial)
  const { form } = fields
  const gone = useGone()(rule)
  const retimed = form.cadence !== initial.cadence || (form.cadence !== 'daily' && form.day.trim() !== initial.day)
  const save = () => attempt(async () => {
    const next = fields.read()
    if (typeof next === 'string') { toast(next); return }
    // 只传改过的：周期和日期原样时，漏掉的几期照旧提醒
    const changes: RuleEdit = Object.fromEntries(Object.entries(next).filter(([key, value]) => key === 'dayOfPeriod' ? retimed : value !== rule[key as keyof typeof next]))
    // 账户或分类已停用时照样交给仓库，让它拒绝，别悄悄关掉
    if (!Object.keys(changes).length && !gone) { onClose(); return }
    await repository.editRecurringRule(rule.id, changes, todayISO())
    await refresh(); onClose(); toast('固定收支已更新', true)
  }, {}, SAVE_FAIL)
  return <Drawer title="修改固定收支" sub={rule.title} inlineFeedback={false} onClose={onClose}>
    <form className="form" onSubmit={submit(save)}>
      {gone && <p className="msg">原来的{gone}。换成在用的再保存{rule.enabled ? '' : '，然后点「启用」'}。</p>}
      <RuleFields {...fields} />
      {retimed && <p className="msg">保存后从今天重新算，以前没处理的几期不再提醒，已经入账的不变。</p>}
      <FootBar><span className="sp" /><Button onClick={onClose}>取消</Button><Button type="submit" kind="pri" disabled={saving}>保存</Button></FootBar>
    </form>
  </Drawer>
}

export function RepeatPanel() {
  const { snapshot, ix, refresh, toast } = useApp()
  const { saving, attempt } = useRuleSave()
  const gone = useGone()
  const rules = snapshot.recurringRules.filter((item) => !item.deletedAt)
  const fields = useRuleForm(BLANK)
  const [editing, setEditing] = useState<string>()
  const chosen = rules.find((item) => item.id === editing)
  const add = () => attempt(async () => {
    const next = fields.read()
    if (typeof next === 'string') { toast(next); return }
    await repository.putRecurringRule({ id: uid('rule'), ...next, enabled: true, startDate: todayISO(), lastTriggeredDate: null, updatedAt: Date.now(), deletedAt: null })
    fields.set({ title: '', amount: '' }); await refresh(); toast('固定收支已添加', true)
  }, {}, SAVE_FAIL)
  const toggle = (rule: RecurringRule) => {
    // 账户停用或分类删掉了的，启用前要先改
    if (!rule.enabled && gone(rule)) { setEditing(rule.id); return }
    void attempt(async () => { await repository.putRecurringRule({ ...rule, enabled: !rule.enabled, ...(!rule.enabled && { startDate: todayISO() }), updatedAt: Date.now() }); await refresh(); toast(rule.enabled ? `${rule.title}已暂停` : `${rule.title}已启用`, true) })
  }
  const remove = async (rule: RecurringRule) => { await repository.softDeleteRecurringRule(rule.id); await refresh(); toast(`${rule.title}已删除`, true) }
  const accountName = (id: string) => `${ix.account(id)?.name ?? '原账户'}${ix.accounts.some((item) => item.id === id) ? '' : '（已停用）'}`
  return <>
    <Card><Rows>{rules.map((item) => <Grow key={item.id} id={item.id}><Row wide badge={ix.badge(item.categoryId, item.type)} title={item.title} hint={<>{when(item)}，{accountName(item.accountId)}，<span className={item.type === 'income' ? 'in' : ''}>{listAmount(item.amountCents, item.type === 'income')}</span>{item.autoPost ? '，自动入账' : ''}{item.enabled ? '' : '，已暂停'}</>}>
      <Button small onClick={() => setEditing(item.id)}>修改</Button><Button small disabled={saving} onClick={() => toggle(item)}>{item.enabled ? '暂停' : '启用'}</Button><Button small onClick={() => void remove(item)}>删除</Button>
    </Row></Grow>)}</Rows>{!rules.length && <Row title="还没有固定收支" hint="在下面加一条，到了日子会提醒你" />}</Card>
    <Card title="加一条"><form className="form" onSubmit={submit(add)}>
      <RuleFields {...fields} />
      <div className="do-row"><Button type="submit" kind="pri" disabled={saving}>添加</Button></div>
    </form></Card>
    {chosen && <RuleDrawer rule={chosen} onClose={() => setEditing(undefined)} />}
  </>
}
