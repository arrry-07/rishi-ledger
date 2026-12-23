import { useLayoutEffect, useMemo, useRef, useState, type SetStateAction } from 'react'
import { useApp } from '../app-context'
import { db } from '../db/database'
import { repository } from '../db/repository'

/**
 * 草稿里的图片先复制到内存。入账时会在同一步里删草稿、存图片，
 * Safari 的图片还指着草稿那份文件，草稿一删就读不出来，要重开浏览器才恢复。
 */
async function detach<T>(value: T): Promise<T> {
  if (value instanceof Blob) return new Blob([await value.arrayBuffer()], { type: value.type }) as T
  if (Array.isArray(value)) return await Promise.all(value.map(detach)) as T
  if (value?.constructor !== Object) return value
  return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([name, item]) => [name, await detach(item)]))) as T
}

export interface ClearedDraft {
  version: number
  token: Promise<string | null>
}

let draftWipeEpoch = 0
/** 忘 PIN 清本机时递增代次，阻断清空前在途的图片压缩、语音或慢读回调写回草稿表。 */
export function invalidateLocalDrafts(): void {
  draftWipeEpoch++
}

/** 按编辑入口和日期切换草稿。读取完成才允许输入，避免慢读覆盖刚写的字。 */
export function useLocalDraft<T extends object>(key: string, initial: T) {
  const { toast } = useApp()
  const [value, setValue] = useState(initial)
  const [loaded, setLoaded] = useState('')
  const ready = loaded === key
  const [dirty, setDirty] = useState(false)
  // 日期切换时让旧异步回调仍然指向旧草稿。
  const current = useMemo(() => ({ value: initial, active: false, generation: 0, version: 0, restoring: false, epoch: draftWipeEpoch }), [key])
  useLayoutEffect(() => {
    let alive = true
    const startVersion = current.version
    current.active = true
    setLoaded('')
    setValue(current.value)
    setDirty(false)
    void db.drafts.get(key).then(detach).then((row) => {
      if (!alive || !row || current.version !== startVersion || current.epoch !== draftWipeEpoch) return
      current.version++
      current.value = row.value as T
      setValue(current.value)
      setDirty(true)
    }).catch(() => toast('本机草稿读取失败')).finally(() => { if (alive) setLoaded(key) })
    return () => { alive = false; current.active = false }
  }, [key, toast])

  // 入账事务已同步写回剩余内容，此处只更新界面。
  const reset = (remaining?: T) => {
    current.generation++
    current.version++
    current.value = remaining ?? initial
    if (current.active) { setValue(current.value); setDirty(Boolean(remaining)) }
  }
  const clear = (): ClearedDraft => {
    reset()
    const version = current.version
    const token = repository.clearDraft(key).catch(() => {
      toast('本机草稿清除失败')
      return null
    })
    return { version, token }
  }
  const restore = async (saved: T, cleared: ClearedDraft): Promise<boolean> => {
    // 跨日期、跨页面、已有新修改或并发撤销时直接拒绝，持久化成功后再更新界面。
    if (!current.active || current.restoring || current.version !== cleared.version || current.epoch !== draftWipeEpoch) return false
    current.restoring = true
    try {
      const ownerToken = await cleared.token
      if (!ownerToken || !current.active || current.version !== cleared.version || current.epoch !== draftWipeEpoch) return false
      const restored = await repository.restoreDraftIfEmpty(key, saved, ownerToken)
      if (!restored || !current.active || current.version !== cleared.version || current.epoch !== draftWipeEpoch) return false
      current.generation++
      current.version++
      current.value = saved
      setValue(saved)
      setDirty(true)
      return true
    } catch {
      return false
    } finally {
      current.restoring = false
    }
  }
  const generation = current.generation
  const change = (patch: Partial<T> | ((value: T) => Partial<T>)) => {
    // 清空、入账或忘 PIN 重置后，晚到的图片压缩和语音回调不能重建草稿。
    if (current.generation !== generation || current.epoch !== draftWipeEpoch) return
    current.version++
    const next = { ...current.value, ...(typeof patch === 'function' ? patch(current.value) : patch) }
    current.value = next
    if (current.active) { setValue(next); setDirty(true) }
    // 在事件内发起写入，关闭抽屉后也能完成。Blob 交给 IndexedDB 结构化克隆。
    void db.drafts.put({ key, value: next }).catch(() => toast('草稿未能保存，请检查本机存储空间'))
  }
  function field<K extends keyof T>(name: K) {
    return (update: SetStateAction<T[K]>) => {
      const next = typeof update === 'function' ? (update as (old: T[K]) => T[K])(current.value[name]) : update
      const patch: Partial<T> = {}
      patch[name] = next
      change(patch)
    }
  }
  return { key, value: ready ? value : initial, ready, dirty, field, change, clear, reset, restore }
}

/** 同一事件循环内的快捷键和连点也必须共用这把锁。 */
export function useSaveLock() {
  const held = useRef(false)
  const [saving, setSaving] = useState(false)
  const { toast } = useApp()
  const run = async (save: () => Promise<void>, failMessage = '没有完成，账本没有改动的话再试一次') => {
    if (held.current) return
    held.current = true
    setSaving(true)
    try { await save() }
    catch { toast(failMessage) }
    finally { held.current = false; setSaving(false) }
  }
  return { saving, run }
}
