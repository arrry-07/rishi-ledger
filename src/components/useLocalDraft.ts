import { useLayoutEffect, useMemo, useRef, useState, type SetStateAction } from 'react'
import { useApp } from '../app-context'
import { db } from '../db/database'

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

/** 按编辑入口和日期切换草稿。读取完成才允许输入，避免慢读覆盖刚写的字。 */
export function useLocalDraft<T extends object>(key: string, initial: T) {
  const { toast } = useApp()
  const [value, setValue] = useState(initial)
  const [loaded, setLoaded] = useState('')
  const ready = loaded === key
  const [dirty, setDirty] = useState(false)
  // 日期切换时让旧异步回调仍然指向旧草稿。
  const current = useMemo(() => ({ value: initial, active: false, generation: 0 }), [key])
  useLayoutEffect(() => {
    let alive = true
    current.active = true
    setLoaded('')
    setValue(current.value)
    setDirty(false)
    void db.drafts.get(key).then(detach).then((row) => {
      if (!alive || !row) return
      current.value = row.value as T
      setValue(current.value)
      setDirty(true)
    }).catch(() => toast('本机草稿读取失败')).finally(() => { if (alive) setLoaded(key) })
    return () => { alive = false; current.active = false }
  }, [key, toast])

  // 入账事务已同步写回剩余内容，此处只更新界面。
  const reset = (remaining?: T) => {
    current.generation++
    current.value = remaining ?? initial
    if (current.active) { setValue(current.value); setDirty(Boolean(remaining)) }
  }
  const clear = () => {
    reset()
    void db.drafts.delete(key).catch(() => toast('本机草稿清除失败'))
  }
  const restore = async (saved: T) => {
    // 撤销清空草稿时跳过 generation 检查并写回库；已切到别的日期时只写库，不动当前输入框。
    current.generation++
    current.value = saved
    if (current.active) { setValue(saved); setDirty(true) }
    try { await db.drafts.put({ key, value: saved }) }
    catch { toast('草稿未能恢复，请检查本机存储空间') }
  }
  const generation = current.generation
  const change = (patch: Partial<T> | ((value: T) => Partial<T>)) => {
    // 清空或入账后，晚到的图片压缩和语音回调不能重建草稿。
    if (current.generation !== generation) return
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
