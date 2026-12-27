import { useLayoutEffect, useMemo, useRef, useState, type SetStateAction } from 'react'
import { useApp } from '../app-context'
import { repository, undoStack } from '../db/repository'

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
  epoch: string
}

export interface LocalDraftOptions {
  expectedEpoch?: string
  onConflict?: () => void
}

const DRAFT_PENDING_PREFIX = 'rishi-draft-pending-v1:'

function hasBlob(value: unknown): boolean {
  if (value instanceof Blob) return true
  if (Array.isArray(value)) return value.some(hasBlob)
  if (value && typeof value === 'object' && value.constructor === Object) return Object.values(value).some(hasBlob)
  return false
}

function writePendingDraft<T>(key: string, epoch: string, value: T): void {
  try {
    if (typeof sessionStorage === 'undefined' || hasBlob(value)) return
    sessionStorage.setItem(DRAFT_PENDING_PREFIX + key, JSON.stringify({ epoch, value }))
  } catch { /* 存储不可用时仅走 IndexedDB */ }
}

function readPendingDraft<T>(key: string, expectedEpoch: string): T | undefined {
  try {
    if (typeof sessionStorage === 'undefined') return undefined
    const raw = sessionStorage.getItem(DRAFT_PENDING_PREFIX + key)
    if (!raw) return undefined
    const parsed = JSON.parse(raw) as { epoch?: string; value?: T } | null
    if (!parsed || parsed.epoch !== expectedEpoch || parsed.value === undefined) return undefined
    return parsed.value
  } catch {
    return undefined
  }
}

function clearPendingDraft(key: string): void {
  try { sessionStorage?.removeItem(DRAFT_PENDING_PREFIX + key) } catch { /* 忽略 */ }
}

function clearAllPendingDrafts(): void {
  try {
    if (typeof sessionStorage === 'undefined') return
    const toRemove: string[] = []
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const k = sessionStorage.key(i)
      if (k?.startsWith(DRAFT_PENDING_PREFIX)) toRemove.push(k)
    }
    for (const k of toRemove) sessionStorage.removeItem(k)
  } catch { /* 忽略 */ }
}

let draftWipeEpoch = 0
/** 忘 PIN 清本机时递增代次，阻断清空前在途的图片压缩、语音或慢读回调写回草稿表。 */
export function invalidateLocalDrafts(): void {
  draftWipeEpoch++
  clearAllPendingDrafts()
}

/** 按编辑入口和日期切换草稿。读取与本机归属代次在同事务产生，避免跨账本写入或清除。 */
export function useLocalDraft<T extends object>(key: string, initial: T, options?: LocalDraftOptions) {
  const { refresh, toast } = useApp()
  const [value, setValue] = useState(initial)
  const [loaded, setLoaded] = useState('')
  const ready = loaded === key
  const [dirty, setDirty] = useState(false)
  const onConflictRef = useRef(options?.onConflict)
  onConflictRef.current = options?.onConflict
  const expectedEpochRef = useRef(options?.expectedEpoch)
  expectedEpochRef.current = options?.expectedEpoch
  // 日期切换时让旧异步回调仍然指向旧草稿。
  const current = useMemo(() => ({
    initial,
    value: initial,
    active: false,
    generation: 0,
    version: 0,
    restoring: false,
    wipeEpoch: draftWipeEpoch,
    ownerEpoch: null as string | null,
    loading: false,
    loadSeq: 0,
    queue: Promise.resolve()
  }), [key])

  const enqueue = <R,>(task: () => Promise<R>): Promise<R> => {
    const run = current.queue.then(task, task)
    current.queue = run.then(() => undefined, () => undefined)
    return run
  }

  const load = (clearUiFirst: boolean): Promise<void> => {
    const seq = ++current.loadSeq
    current.wipeEpoch = draftWipeEpoch
    current.ownerEpoch = null
    current.loading = true
    current.generation++
    current.version++
    if (current.active) setLoaded('')
    if (clearUiFirst) {
      current.value = current.initial
      if (current.active) {
        setValue(current.initial)
        setDirty(false)
      }
    }
    const startVersion = current.version
    const startGeneration = current.generation
    const startWipe = current.wipeEpoch
    return repository.readDraft<T>(key)
      .then(async ({ value: raw, epoch }) => {
        const next = raw === undefined ? undefined : await detach(raw)
        if (!current.active || current.loadSeq !== seq || current.wipeEpoch !== draftWipeEpoch) return
        current.loading = false
        const expected = expectedEpochRef.current
        if (expected !== undefined && epoch !== expected) {
          current.ownerEpoch = null
          current.generation++
          current.version++
          undoStack.clearEpoch(expected)
          setLoaded('')
          current.value = current.initial
          setValue(current.initial)
          setDirty(false)
          toast('账本已在别处更换，已刷新当前内容')
          onConflictRef.current?.()
          await refresh().catch(() => {})
          return
        }
        current.ownerEpoch = epoch
        const recovered = readPendingDraft<T>(key, epoch)
        const resolved = recovered !== undefined ? recovered : next
        if (current.version === startVersion) {
          current.version++
          if (resolved !== undefined) {
            current.value = resolved
            setValue(resolved)
            setDirty(true)
            if (recovered !== undefined) {
              const flushVersion = current.version
              void enqueue(async () => {
                if (current.version !== flushVersion || current.generation !== startGeneration || current.wipeEpoch !== draftWipeEpoch || current.ownerEpoch !== epoch) return
                try {
                  const ok = await repository.saveDraft(key, recovered, epoch)
                  if (ok) clearPendingDraft(key)
                  else { clearPendingDraft(key); await handleConflict(epoch) }
                } catch { /* 保留暂存待下次恢复 */ }
              })
            }
          } else {
            current.value = current.initial
            setValue(current.initial)
            setDirty(false)
          }
        } else {
          // 刚挂载时用户在读草稿完成前已经输入：用本次读取的归属代次补落盘，不丢按键。
          const pendingVersion = current.version
          const pendingValue = current.value
          void enqueue(async () => {
            if (current.version !== pendingVersion || current.generation !== startGeneration || current.wipeEpoch !== draftWipeEpoch || current.wipeEpoch !== startWipe || current.ownerEpoch !== epoch) {
              return
            }
            try {
              const ok = await repository.saveDraft(key, pendingValue, epoch)
              if (!ok) await handleConflict(epoch)
            } catch {
              if (current.wipeEpoch === draftWipeEpoch) toast('草稿未能保存，请检查本机存储空间')
            }
          })
        }
        setLoaded(key)
      })
      .catch(() => {
        if (current.loadSeq === seq) current.loading = false
        if (current.active && current.loadSeq === seq && current.wipeEpoch === draftWipeEpoch) {
          toast('本机草稿读取失败')
        }
      })
  }

  const handleConflict = async (staleEpoch: string, notify = true): Promise<void> => {
    clearPendingDraft(key)
    if (current.wipeEpoch !== draftWipeEpoch || current.ownerEpoch !== staleEpoch) return
    current.ownerEpoch = null
    current.loading = false
    current.generation++
    current.version++
    undoStack.clearEpoch(staleEpoch)
    if (!current.active) return
    setLoaded('')
    current.value = current.initial
    setValue(current.initial)
    setDirty(false)
    if (notify && current.wipeEpoch === draftWipeEpoch) {
      toast('账本已在别处更换，已刷新当前内容')
    }
    onConflictRef.current?.()
    await refresh().catch(() => {})
    if (current.active && current.wipeEpoch === draftWipeEpoch) {
      await load(true)
    }
  }

  useLayoutEffect(() => {
    current.active = true
    setLoaded('')
    setValue(current.initial)
    setDirty(false)
    void load(false)
    return () => {
      current.active = false
      current.loadSeq++
    }
  }, [key])

  // 入账事务已同步写回剩余内容，此处只更新界面。
  const reset = (remaining?: T) => {
    clearPendingDraft(key)
    current.generation++
    current.version++
    current.value = remaining ?? current.initial
    if (current.active) { setValue(current.value); setDirty(Boolean(remaining)) }
  }

  // 同页清空账本后重新从同事务读取草稿与新归属代次，保护新代次下已有未提交内容。
  const reload = async (): Promise<void> => {
    await load(true)
  }

  const clear = (): Promise<ClearedDraft | null> => {
    const writeEpoch = current.ownerEpoch
    if (!current.active || !writeEpoch || current.wipeEpoch !== draftWipeEpoch) {
      return Promise.resolve(null)
    }
    reset()
    const version = current.version
    const writeWipe = current.wipeEpoch
    return enqueue(async (): Promise<ClearedDraft | null> => {
      if (current.wipeEpoch !== draftWipeEpoch || current.wipeEpoch !== writeWipe || current.ownerEpoch !== writeEpoch) {
        return null
      }
      try {
        const cleared = await repository.clearDraft(key, writeEpoch)
        if (!cleared) {
          await handleConflict(writeEpoch)
          return null
        }
        if (!current.active || current.version !== version || current.ownerEpoch !== writeEpoch || current.wipeEpoch !== draftWipeEpoch) {
          return null
        }
        return { version, epoch: writeEpoch }
      } catch {
        if (current.wipeEpoch === draftWipeEpoch) toast('本机草稿清除失败')
        return null
      }
    })
  }

  const restore = async (saved: T, cleared: ClearedDraft): Promise<boolean> => {
    // 跨日期、跨页面、已有新修改、归属代次变化或并发撤销时直接拒绝，持久化成功后再更新界面。
    if (!current.active || current.restoring || current.version !== cleared.version || current.ownerEpoch !== cleared.epoch || current.wipeEpoch !== draftWipeEpoch) {
      return false
    }
    current.restoring = true
    try {
      return await enqueue(async (): Promise<boolean> => {
        if (!current.active || current.version !== cleared.version || current.ownerEpoch !== cleared.epoch || current.wipeEpoch !== draftWipeEpoch) {
          return false
        }
        try {
          const restored = await repository.restoreDraftIfEmpty(key, saved, cleared.epoch)
          if (!restored) {
            const latest = await repository.readDraft<T>(key)
            if (latest.epoch !== cleared.epoch) {
              await handleConflict(cleared.epoch, false)
            }
            return false
          }
          if (!current.active || current.version !== cleared.version || current.ownerEpoch !== cleared.epoch || current.wipeEpoch !== draftWipeEpoch) {
            return false
          }
          current.generation++
          current.version++
          current.value = saved
          setValue(saved)
          setDirty(true)
          return true
        } catch {
          return false
        }
      })
    } finally {
      current.restoring = false
    }
  }

  const prepareSubmit = async (): Promise<string | null> => {
    const startEpoch = current.ownerEpoch
    const startVersion = current.version
    const startWipe = current.wipeEpoch
    if (!current.active || !startEpoch || startWipe !== draftWipeEpoch) return null
    await current.queue
    if (!current.active || current.wipeEpoch !== draftWipeEpoch || current.wipeEpoch !== startWipe || current.ownerEpoch !== startEpoch || current.version !== startVersion) {
      return null
    }
    return startEpoch
  }

  const conflict = async (staleEpoch: string): Promise<void> => {
    await handleConflict(staleEpoch)
  }

  const generation = current.generation
  const change = (patch: Partial<T> | ((value: T) => Partial<T>)) => {
    // 清空、入账、冲突刷新或忘 PIN 重置后，晚到的图片压缩和语音回调不能重建草稿。
    const writeEpoch = current.ownerEpoch
    if (current.generation !== generation || current.wipeEpoch !== draftWipeEpoch) return
    if (!writeEpoch && !(current.active && current.loading)) return
    const writeVersion = ++current.version
    const writeGeneration = current.generation
    const writeWipe = current.wipeEpoch
    const next = { ...current.value, ...(typeof patch === 'function' ? patch(current.value) : patch) }
    current.value = next
    if (current.active) { setValue(next); setDirty(true) }
    if (!writeEpoch) return
    writePendingDraft(key, writeEpoch, next)
    // 在事件内排队写入，关闭抽屉后也能完成，且不乱序覆盖快速清空。
    void enqueue(async () => {
      if (current.version !== writeVersion || current.generation !== writeGeneration || current.wipeEpoch !== draftWipeEpoch || current.wipeEpoch !== writeWipe || current.ownerEpoch !== writeEpoch) {
        return
      }
      try {
        const ok = await repository.saveDraft(key, next, writeEpoch)
        if (ok) {
          if (current.version === writeVersion) clearPendingDraft(key)
        } else {
          clearPendingDraft(key)
          await handleConflict(writeEpoch)
        }
      } catch {
        if (current.wipeEpoch === draftWipeEpoch) toast('草稿未能保存，请检查本机存储空间')
      }
    })
  }

  function field<K extends keyof T>(name: K) {
    return (update: SetStateAction<T[K]>) => {
      const next = typeof update === 'function' ? (update as (old: T[K]) => T[K])(current.value[name]) : update
      const patch: Partial<T> = {}
      patch[name] = next
      change(patch)
    }
  }

  return { key, value: ready || dirty ? value : initial, ready, dirty, field, change, clear, reset, reload, restore, prepareSubmit, conflict }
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
