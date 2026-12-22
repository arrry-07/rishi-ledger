import { useLayoutEffect, useRef, useState, type SetStateAction } from 'react'
import { useApp } from '../app-context'
import { db } from '../db/database'

/** 每个编辑器以固定 key 挂载。读取完成才允许输入，避免慢读覆盖刚写的字。 */
export function useLocalDraft<T extends object>(key: string, initial: T) {
  const { toast } = useApp()
  const [value, setValue] = useState(initial)
  const [ready, setReady] = useState(false)
  const [dirty, setDirty] = useState(false)
  const current = useRef(initial)
  useLayoutEffect(() => {
    let alive = true
    void db.drafts.get(key).then((row) => {
      if (!alive || !row) return
      current.current = row.value as T
      setValue(current.current)
      setDirty(true)
    }).catch(() => toast('本机草稿读取失败')).finally(() => { if (alive) setReady(true) })
    return () => { alive = false }
  }, [key, toast])

  const change = (patch: Partial<T>, clear = false) => {
    const next = { ...current.current, ...patch }
    current.current = next
    setValue(next)
    setDirty(!clear)
    // 在事件内发起写入，关闭抽屉后也能完成。Blob 交给 IndexedDB 结构化克隆。
    const write: Promise<unknown> = clear ? db.drafts.delete(key) : db.drafts.put({ key, value: next })
    void write.catch(() => toast('草稿未能保存，请检查本机存储空间'))
  }
  function field<K extends keyof T>(name: K) {
    return (update: SetStateAction<T[K]>) => {
      const next = typeof update === 'function' ? (update as (old: T[K]) => T[K])(current.current[name]) : update
      const patch: Partial<T> = {}
      patch[name] = next
      change(patch)
    }
  }
  return { value, ready, dirty, field, change, clear: () => change(initial, true) }
}

/** 同一事件循环内的快捷键和连点也必须共用这把锁。 */
export function useSaveLock() {
  const held = useRef(false)
  const [saving, setSaving] = useState(false)
  const { toast } = useApp()
  const run = async (save: () => Promise<void>) => {
    if (held.current) return
    held.current = true
    setSaving(true)
    try { await save() }
    catch { toast('操作未完成，请核对账本后重试') }
    finally { held.current = false; setSaving(false) }
  }
  return { saving, run }
}
