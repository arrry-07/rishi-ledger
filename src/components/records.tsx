import { useId, useLayoutEffect, useRef, useState } from 'react'
import { useLocalDraft, useSaveLock } from './useLocalDraft'
import { useApp } from '../app-context'
import { LedgerRuleError, repository, snapshotEpoch } from '../db/repository'
import { inputCents, toCents } from '../domain/money'
import type { JournalEntry, MediaAsset, Transaction } from '../domain/types'
import { dayLabel } from '../lib/date'
import { cssVars } from '../lib/css'
import { triggerFeedback } from '../lib/feedback'
import { listAmount, splitTags } from '../lib/format'
import { linkedTransactions, MOODS, pickable } from '../lib/ledger'
import { filesToAssets } from '../lib/photos'
import { Icon, Tile } from './icons'
import { AddPhotos, PendingPhotos, PhotoInput, PhotoStrip, type PhotoOwner } from './photos'
import { FootBar, quiet } from './kit'
import { Select } from './Select'
import { SwipeRow } from './SwipeRow'
import { Drawer, Field, Seg, Star } from './ui'

export function TxRow({ item, fresh, photos, gallery, dated }: { item: Transaction; fresh?: boolean; photos?: boolean; gallery?: string[]; dated?: boolean }) {
  const { snapshot, ix, open, refresh, toast } = useApp()
  const { run } = useSaveLock()
  const account = ix.account(item.accountId)?.name ?? '账户'
  const move = item.type === 'transfer'
  const badge = ix.badge(item.categoryId, move ? 'transfer' : undefined)
  const categoryName = ix.category(item.categoryId)?.name ?? '其他'
  const visibleTags = item.tags.filter((tag) => tag !== '账单导入')
  const targetName = move ? (ix.account(item.targetAccountId ?? '')?.name ?? '其他账户') : ''
  const toggleWorthy = () => void run(async () => {
    const expectedEpoch = snapshotEpoch(snapshot)
    const nextWorthy = !item.worthy
    try {
      await repository.saveTransaction({ id: item.id, changes: { worthy: nextWorthy }, expectedEpoch })
    } catch (error) {
      if (error instanceof LedgerRuleError && error.code === 'stale_epoch') {
        await refresh()
        toast('账本已在别处更换，已刷新当前内容')
        return
      }
      throw error
    }
    await refresh()
    void triggerFeedback('stamp')
    toast(nextWorthy ? '已标为值得的花费' : '已取消值得标记', true)
  })
  const removeItem = () => void run(async () => {
    const expectedEpoch = snapshotEpoch(snapshot)
    try {
      await repository.softDeleteTransaction(item.id, { expectedEpoch })
    } catch (error) {
      if (error instanceof LedgerRuleError && error.code === 'stale_epoch') {
        await refresh()
        toast('账本已在别处更换，已刷新当前内容')
        return
      }
      throw error
    }
    await refresh()
    void triggerFeedback('delete')
    toast('删掉了一笔', true)
  })
  return <div>
    <SwipeRow
      rightAction={{ label: item.worthy ? '取消值得' : '值得', icon: item.worthy ? 'staroff' : 'star', tone: 'worthy', onTrigger: toggleWorthy }}
      leftAction={{ label: '删除', icon: 'trash', tone: 'delete', onTrigger: removeItem }}
    >
      <button type="button" className={`tx has-bar ${fresh ? 'fresh' : ''}`} style={cssVars({ '--bar': badge.color })} onClick={() => { void triggerFeedback('tap'); open({ kind: 'tx', record: item }) }} title="编辑这笔">
        <i className="sem-bar" aria-hidden="true" />
        <Tile name={badge.icon} color={badge.color} />
        <span>
          <span className="nt">{item.note}</span>
          <span className="meta tx-meta">
            {item.worthy && <Icon name="star" />}
            {dated && <span className="tx-chip date">{dayLabel(item.date)}</span>}
            <span className={`tx-chip ${move ? 'move' : 'cat'}`}>{move ? `${account} 转到 ${targetName}` : categoryName}</span>
            {!move && <span className="tx-acct">{account}</span>}
            {item.time && <span className="tx-time">{item.time}</span>}
            {visibleTags.map((tag) => <span key={tag} className="tx-tag">#{tag}</span>)}
          </span>
        </span>
        <span className={`amt ${item.type === 'income' ? 'in' : move ? 'mu' : ''}`}>{listAmount(Math.abs(item.amountCents), item.type === 'income')}</span>
      </button>
    </SwipeRow>
    {photos && <PhotoStrip ids={item.assetIds ?? []} gallery={gallery} />}
  </div>
}

export function JournalRow({ item, fresh, large, gallery, linked = [] }: { item: JournalEntry; fresh?: boolean; large?: boolean; gallery?: string[]; linked?: Transaction[] }) {
  const { snapshot, open, refresh, toast } = useApp()
  const { run } = useSaveLock()
  const toggle = () => run(async () => {
    const expectedEpoch = snapshotEpoch(snapshot)
    try {
      await repository.saveJournal({ id: item.id, changes: { highlight: !item.highlight }, expectedEpoch })
    } catch (error) {
      if (error instanceof LedgerRuleError && error.code === 'stale_epoch') {
        await refresh()
        toast('账本已在别处更换，已刷新当前内容')
        return
      }
      throw error
    }
    await refresh()
  })
  const body = item.body.trim()
  // 自动生成的标题就是正文开头，不重复显示
  const repeated = body === item.title || (item.title.endsWith('…') && body.startsWith(item.title.slice(0, -1)))
  return <article className={`jr has-bar ${item.highlight ? 'hi' : ''} ${fresh ? 'fresh' : ''}`}>
    <i className="sem-bar" aria-hidden="true" />
    <button type="button" className="ttl" title="编辑这条记事" onClick={() => open({ kind: 'journal', record: item })}>{repeated ? body : item.title}</button>
    <Star on={item.highlight} label={item.highlight ? '取消「有意义」' : '标为有意义'} onClick={() => void toggle()} />
    {!repeated && body && <p className="bd">{body}</p>}
    <PhotoStrip ids={item.assetIds} large={large} gallery={gallery} />
    <div className="meta">{item.mood && <span>{item.mood}</span>}{linked.map((entry) => <button key={entry.id} type="button" className="mini" title="编辑这笔账" onClick={() => open({ kind: 'tx', record: entry })}><span className={`num ${entry.type === 'income' ? 'in' : ''}`}>{listAmount(Math.abs(entry.amountCents), entry.type === 'income')}</span>{entry.date !== item.date && <span>{dayLabel(entry.date)}</span>}</button>)}{item.tags.map((tag) => <span key={tag}>#{tag}</span>)}<AddPhotos owner={{ kind: 'journal', record: item }} /></div>
  </article>
}

function useEditor<T extends object>(owner: PhotoOwner, initial: T, onConflict?: () => void) {
  const { snapshot, ix, toast } = useApp()
  const sourceEpoch = useRef(snapshotEpoch(snapshot)).current
  const local = useLocalDraft(`${owner.kind}:${owner.record.id}`, {
    changes: {} as Partial<T>, removed: [] as string[], added: [] as MediaAsset[]
  }, { expectedEpoch: sourceEpoch, onConflict })
  const { changes = {} as Partial<T>, removed = [], added } = local.value
  const form = { ...initial, ...changes }
  const set = (patch: Partial<T>) => {
    const next = { ...changes, ...patch }
    for (const key of Object.keys(patch) as Array<keyof T>) {
      if (Object.is(next[key], initial[key])) delete next[key]
    }
    local.change({ changes: next })
  }
  const lock = useSaveLock()
  const original = owner.record.assetIds ?? []
  const ids = [...new Set([...original, ...added.map((item) => item.id)])].filter((id) => !removed.includes(id))
  const known = ids.map((id) => ix.asset(id) ?? added.find((item) => item.id === id)).filter((item): item is MediaAsset => Boolean(item))
  const pending = useRef(0)
  const [compressing, setCompressing] = useState(false)
  const add = async (files: File[]) => {
    pending.current++
    setCompressing(true)
    try {
      const photos = await filesToAssets(files, [...ix.assets, ...added])
      // 多批压缩可能乱序结束，此时用户也可能已经移除其他图。
      local.change((latest) => ({
        added: [...latest.added, ...photos.filter((item) => !original.includes(item.id) && !latest.added.some((entry) => entry.sha256 === item.sha256))],
        removed: latest.removed.filter((id) => !photos.some((item) => item.id === id))
      }))
    } catch (error) { toast(error instanceof Error ? error.message : '图片没有读出来') }
    finally { if (--pending.current === 0) setCompressing(false) }
  }
  const remove = (id: string) => local.change({
    added: added.filter((item) => item.id !== id),
    removed: original.includes(id) ? [...removed, id] : removed
  })
  const checkedResume = useRef(false)
  const [resumed, setResumed] = useState(false)
  useLayoutEffect(() => {
    if (local.ready && !checkedResume.current) {
      checkedResume.current = true
      if (local.dirty) setResumed(true)
    }
  }, [local.ready, local.dirty])
  const clear = () => { setResumed(false); void local.clear() }
  const reset = () => { setResumed(false); local.reset() }
  return {
    form, set, ...lock, ready: local.ready, clear, reset, dirty: local.dirty, resumed,
    changes, draftKey: local.key, added, removed, compressing,
    prepareSubmit: local.prepareSubmit, conflict: local.conflict,
    submit: (save: () => Promise<void>) => { if (!pending.current) void lock.run(save, '没有保存成功，刚填的还在，再试一次；一直不行就看看手机空间') },
    field: <div className="f full"><span>图片</span><PendingPhotos assets={known} onRemove={remove} /><PhotoInput className="btn small ghost" onFiles={(files) => void add(files)}><Icon name="photo" />加图片</PhotoInput></div>
  }
}

function EditorActions({ onDelete, onClose, saving, clear }: { saving: boolean; clear?: () => void; onDelete: () => void; onClose: () => void }) {
  return <FootBar><button type="button" className="btn ghost bad-ghost" onClick={onDelete}><Icon name="trash" />删除</button>{clear && <button type="button" className="link sm" onClick={clear}>恢复原样</button>}<span className="sp" /><button type="button" className="btn" onClick={onClose}>取消</button><button disabled={saving} type="submit" className="btn pri">保存</button></FootBar>
}

function focusField(node: HTMLElement | null) {
  if (!node) return
  node.scrollIntoView({ block: 'center', behavior: quiet() ? 'auto' : 'smooth' })
  node.focus()
}

/** 停用了的账户不在列表里，账目还记在它上面时要补上原名，不然下拉框会悄悄显示成第一个。 */
function AccountOptions({ value }: { value: string }) {
  const { ix } = useApp()
  return <>
    {!ix.accounts.some((item) => item.id === value) && <option value={value}>{value ? `${ix.account(value)?.name ?? '原账户'}（已停用）` : '没选'}</option>}
    {ix.accounts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
  </>
}

const clip = (text: string) => text.length > 12 ? `${text.slice(0, 12)}…` : text
/** 记事里手动勾过、还没保存的账目；没动过的照账本现状。 */
const NO_LINKS: Record<string, boolean> = {}

/** 保存时发现关联对不上：刷新列表，让人重选。别的错误交给通用提示。 */
async function onBadLink(error: unknown, refresh: () => Promise<void>, toast: (message: string) => void): Promise<void> {
  if (!(error instanceof LedgerRuleError) || error.code !== 'invalid_link') throw error
  await refresh()
  toast('关联的记事或账目已删除，或不是同一天。重新选一下再保存')
}

export function TxEditor({ record, onClose }: { record: Transaction; onClose: () => void }) {
  const { ix, refresh, toast } = useApp()
  const original = record.linkedJournalId ?? ''
  const photos = useEditor({ kind: 'tx', record }, { ...record, amount: inputCents(record.amountCents), tagText: record.tags.join(' '), link: original }, onClose)
  const { form, set } = photos
  const [amountError, setAmountError] = useState('')
  const amountErrId = useId()
  const amountRef = useRef<HTMLInputElement>(null)
  if (!photos.ready) return null
  const sameDay = ix.journalsOn(form.date)
  // 原来关联的那条不在这一天：照样列着，不选别的就一直保留
  const kept = original && !sameDay.some((item) => item.id === original) ? ix.journals.find((item) => item.id === original) : undefined
  const gone = original && !ix.journals.some((item) => item.id === original)
  const redate = (date: string) => {
    const stays = !form.link || form.link === original || ix.journalsOn(date).some((item) => item.id === form.link)
    set({ date, ...(!stays && { link: original }) })
  }
  const dismiss = () => { if (photos.dirty) toast('改动先留着，还没保存'); onClose() }
  const choices = form.type === 'transfer' ? ix.categories.filter((item) => item.id === form.categoryId) : pickable(ix.categories, form.type)
  const save = async () => {
    const amountCents = toCents(form.amount)
    if (amountCents <= 0) {
      setAmountError('金额要大于 0')
      toast('金额要大于 0')
      focusField(amountRef.current)
      return
    }
    setAmountError('')
    const { amount, tagText, link, ...changes } = photos.changes
    if (link !== undefined) changes.linkedJournalId = link || undefined
    if (amount !== undefined) changes.amountCents = amountCents
    if (tagText !== undefined) changes.tags = splitTags(tagText)
    if (changes.note !== undefined) changes.note = form.note.trim() || ix.category(form.categoryId)?.name || '未命名'
    const expectedEpoch = await photos.prepareSubmit()
    if (!expectedEpoch) return
    try { await repository.saveTransaction({ id: record.id, changes, draftKey: photos.draftKey, expectedEpoch }, photos.added, photos.removed) }
    catch (error) {
      if (error instanceof LedgerRuleError && error.code === 'stale_epoch') { await photos.conflict(expectedEpoch); return }
      await onBadLink(error, refresh, toast); return
    }
    photos.reset(); await refresh(); void triggerFeedback('stamp'); onClose(); toast('改好了', true)
  }
  const remove = async () => {
    const expectedEpoch = await photos.prepareSubmit()
    if (!expectedEpoch) return
    try { await repository.softDeleteTransaction(record.id, { expectedEpoch, draftKey: photos.draftKey }) }
    catch (error) {
      if (error instanceof LedgerRuleError && error.code === 'stale_epoch') { await photos.conflict(expectedEpoch); return }
      throw error
    }
    photos.reset(); await refresh(); void triggerFeedback('delete'); onClose(); toast('删掉了一笔', true)
  }
  return <Drawer title="编辑账目" sub={dayLabel(record.date)} inlineFeedback={false} onClose={dismiss}>
    {photos.resumed && <div className="hintline"><span>{photos.changes.amount !== undefined ? `上次改了还没保存，账本里仍是 ${inputCents(record.amountCents)}` : '上次改了还没保存，账本里还是原来的'}</span><button type="button" className="link sm" onClick={() => { setAmountError(''); photos.clear() }}>恢复原样</button></div>}
    <form inert={photos.saving} onSubmit={(event) => { event.preventDefault(); photos.submit(save) }}>
      <div className="fgrid">
        {form.type !== 'transfer' && <div className="full"><Seg label="收支类型" value={form.type} options={[['expense', '支出'], ['income', '收入']]} onChange={(type) => set({ type, categoryId: pickable(ix.categories, type)[0]?.id ?? form.categoryId })} /></div>}
        <Field label="金额（元）" error={amountError} errorId={amountErrId}><input ref={amountRef} type="text" className="num" inputMode="decimal" aria-invalid={amountError ? true : undefined} aria-describedby={amountError ? amountErrId : undefined} value={form.amount} onChange={(event) => { set({ amount: event.target.value }); if (amountError) setAmountError('') }} /></Field>
        <Field label="分类"><Select aria-label="分类" value={form.categoryId} onChange={(event) => set({ categoryId: event.target.value })}>{!choices.some((item) => item.id === form.categoryId) && <option value={form.categoryId}>{ix.category(form.categoryId)?.name ?? '未分类'}</option>}{choices.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></Field>
        <Field label="日期"><input type="date" required value={form.date} onChange={(event) => redate(event.target.value)} /></Field>
        <Field label="时间"><input type="time" value={form.time} onChange={(event) => set({ time: event.target.value })} /></Field>
        <Field label={form.type === 'transfer' ? '转出账户' : '账户'} full={form.type !== 'transfer'}><Select aria-label={form.type === 'transfer' ? '转出账户' : '账户'} value={form.accountId} onChange={(event) => set({ accountId: event.target.value })}><AccountOptions value={form.accountId} /></Select></Field>
        {form.type === 'transfer' && <Field label="转入账户"><Select aria-label="转入账户" value={form.targetAccountId ?? ''} onChange={(event) => set({ targetAccountId: event.target.value })}><AccountOptions value={form.targetAccountId ?? ''} /></Select></Field>}
        <Field label="备注" full><input type="text" value={form.note} onChange={(event) => set({ note: event.target.value })} /></Field>
        <Field label="标签" full><input type="text" value={form.tagText} placeholder="用空格分开" onChange={(event) => set({ tagText: event.target.value })} /></Field>
        <Field label="关联记事" full><Select aria-label="关联记事" value={form.link} onChange={(event) => set({ link: event.target.value })}>
          <option value="">不关联</option>
          {gone && <option value={original}>原记事已删除，找回后自动接上</option>}
          {kept && <option value={kept.id}>{dayLabel(kept.date)}：{kept.title}</option>}
          {sameDay.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
        </Select></Field>
        <label className="check full"><input type="checkbox" checked={form.worthy} onChange={(event) => set({ worthy: event.target.checked })} />值得的花费，放进回顾</label>
        {photos.field}
      </div>
      <EditorActions saving={photos.saving || photos.compressing} clear={photos.dirty ? () => { setAmountError(''); photos.clear() } : undefined} onDelete={() => void photos.run(remove)} onClose={() => { if (photos.dirty) photos.clear(); onClose() }} />
    </form>
  </Drawer>
}

export function JournalEditor({ record, onClose }: { record: JournalEntry; onClose: () => void }) {
  const { ix, refresh, toast } = useApp()
  const photos = useEditor({ kind: 'journal', record }, { ...record, tagText: record.tags.join(' '), links: NO_LINKS }, onClose)
  const { form, set } = photos
  const [titleError, setTitleError] = useState('')
  const titleErrId = useId()
  const titleRef = useRef<HTMLInputElement>(null)
  if (!photos.ready) return null
  const linked = linkedTransactions(ix.tx, record.id)
  const bills = [...ix.txOn(form.date), ...linked.filter((item) => item.date !== form.date)]
  const picked = (item: Transaction) => form.links[item.id] ?? item.linkedJournalId === record.id
  const relink = (links: Record<string, boolean>) => Object.keys(links).length ? links : NO_LINKS
  const pick = (item: Transaction, on: boolean) => {
    const links = { ...form.links }
    if (on === (item.linkedJournalId === record.id)) delete links[item.id]
    else links[item.id] = on
    set({ links: relink(links) })
  }
  // 换了日期，刚勾上的原那天账目跟着取消；已经关联的不动
  const redate = (date: string) => set({ date, links: relink(Object.fromEntries(Object.entries(form.links).filter(([id, on]) => !on || ix.txOn(date).some((item) => item.id === id)))) })
  const moving = (item: Transaction) => {
    if (!item.linkedJournalId || item.linkedJournalId === record.id) return ''
    const other = ix.journalFor(item.id)
    const from = other ? `「${clip(other.title)}」` : '一条已删除的记事'
    return picked(item) ? `保存后从${from}移过来` : `现在记在${from}`
  }
  const dismiss = () => { if (photos.dirty) toast('改动先留着，还没保存'); onClose() }
  const save = async () => {
    const title = form.title.trim() || form.body.trim().slice(0, 18)
    if (!title) {
      setTitleError('写几个字再保存')
      toast('写几个字再保存')
      focusField(titleRef.current)
      return
    }
    setTitleError('')
    const { tagText, links, ...changes } = photos.changes
    if (tagText !== undefined) changes.tags = splitTags(tagText)
    if (changes.title !== undefined) changes.title = title
    if (changes.body !== undefined) changes.body = form.body.trim()
    if ('mood' in changes) changes.mood = form.mood?.trim() || undefined
    // 草稿里只记勾过什么，完整列表按现在的账本拼，不会把别处刚关联的解掉
    const ids = links && [
      ...linked.filter((item) => links[item.id] !== false),
      ...ix.txOn(form.date).filter((item) => links[item.id] && item.linkedJournalId !== record.id)
    ].map((item) => item.id)
    const expectedEpoch = await photos.prepareSubmit()
    if (!expectedEpoch) return
    try { await repository.saveJournal({ id: record.id, changes, draftKey: photos.draftKey, expectedEpoch }, photos.added, photos.removed, ids) }
    catch (error) {
      if (error instanceof LedgerRuleError && error.code === 'stale_epoch') { await photos.conflict(expectedEpoch); return }
      await onBadLink(error, refresh, toast); return
    }
    photos.reset(); await refresh(); void triggerFeedback('stamp'); onClose(); toast('改好了', true)
  }
  const remove = async () => {
    const expectedEpoch = await photos.prepareSubmit()
    if (!expectedEpoch) return
    try { await repository.softDeleteJournal(record.id, { expectedEpoch, draftKey: photos.draftKey }) }
    catch (error) {
      if (error instanceof LedgerRuleError && error.code === 'stale_epoch') { await photos.conflict(expectedEpoch); return }
      throw error
    }
    photos.reset(); await refresh(); void triggerFeedback('delete'); onClose(); toast('删掉了一条记事', true)
  }
  return <Drawer title="编辑记事" sub={dayLabel(record.date)} inlineFeedback={false} onClose={dismiss}>
    {photos.resumed && <div className="hintline"><span>上次改了还没保存，账本里还是原来的</span><button type="button" className="link sm" onClick={() => { setTitleError(''); photos.clear() }}>恢复原样</button></div>}
    <form inert={photos.saving} onSubmit={(event) => { event.preventDefault(); photos.submit(save) }}>
      <div className="fgrid">
        <Field label="标题" full error={titleError} errorId={titleErrId}><input ref={titleRef} type="text" aria-invalid={titleError ? true : undefined} aria-describedby={titleError ? titleErrId : undefined} value={form.title} onChange={(event) => { set({ title: event.target.value }); if (titleError) setTitleError('') }} /></Field>
        <Field label="正文" full><textarea className="box" rows={4} value={form.body} onChange={(event) => { set({ body: event.target.value }); if (titleError) setTitleError('') }} /></Field>
        <Field label="日期"><input type="date" required value={form.date} onChange={(event) => redate(event.target.value)} /></Field>
        <Field label="心情"><input type="text" list="mood-words" value={form.mood ?? ''} placeholder="松弛、充实、开心" onChange={(event) => set({ mood: event.target.value })} /></Field>
        <datalist id="mood-words">{MOODS.slice(1).map((item) => <option key={item} value={item} />)}</datalist>
        <Field label="标签" full><input type="text" value={form.tagText} placeholder="成长 人与人 远方" onChange={(event) => set({ tagText: event.target.value })} /></Field>
        <label className="check full"><input type="checkbox" checked={form.highlight} onChange={(event) => set({ highlight: event.target.checked })} />有意义的事</label>
        <div className="f full links" role="group" aria-label="关联账目"><span>关联账目</span>
          {bills.map((item) => <label key={item.id} className="check"><input type="checkbox" checked={picked(item)} onChange={(event) => pick(item, event.target.checked)} />
            <span>{item.note}<small>{[item.date !== form.date && dayLabel(item.date), item.type === 'transfer' ? '转账' : ix.category(item.categoryId)?.name, moving(item)].filter(Boolean).join('，')}</small></span>
            <span className={`amt ${item.type === 'income' ? 'in' : ''}`}>{listAmount(Math.abs(item.amountCents), item.type === 'income')}</span>
          </label>)}
          {!bills.length && <p className="mu sm">这天还没有账目</p>}
        </div>
        {photos.field}
      </div>
      <EditorActions saving={photos.saving || photos.compressing} clear={photos.dirty ? () => { setTitleError(''); photos.clear() } : undefined} onDelete={() => void photos.run(remove)} onClose={() => { if (photos.dirty) photos.clear(); onClose() }} />
    </form>
  </Drawer>
}
