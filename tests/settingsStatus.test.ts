import { describe, expect, it } from 'vitest'
import { createDemoLedger } from '../src/db/demoSeed'
import type { CloudSyncState } from '../src/domain/sync/cloudSync'
import type { LedgerSnapshot } from '../src/domain/types'
import { SECTIONS, sectionOf, statusOf, type SectionId } from '../src/features/settings/sections'
import { buildIndex } from '../src/lib/ledger'
import type { Look } from '../src/lib/look'

const NOW = new Date('2026-12-22T12:00:00+08:00')
const DAY = 86400000
const demo: LedgerSnapshot = { ...createDemoLedger(NOW), assets: [], meta: [] }
const look: Look = { skin: 'paper', accent: 0, rs: 1, fs: 1, gap: 1, slim: false }
const off = { enabled: false, phase: 'disabled' } as CloudSyncState
const status = (id: SectionId, book: LedgerSnapshot = demo, syncState = off, hasPin = false) =>
  statusOf(id, { snapshot: book, ix: buildIndex(book), look, hasPin, syncState, now: NOW.getTime() })
const withMeta = (key: string, value: unknown): LedgerSnapshot => ({ ...demo, meta: [{ key, value, updatedAt: 1 }] })

describe('设置目录', () => {
  it('十三项，地址不重复，每项都有当前状态', () => {
    expect(SECTIONS.map((item) => item.id)).toEqual(['budget', 'accounts', 'repeat', 'read', 'backup', 'bin', 'sync', 'move', 'import', 'look', 'lock', 'keys', 'reset'])
    for (const item of SECTIONS) expect(status(item.id).text, item.name).not.toBe('')
    expect(sectionOf('没有这项')).toBeUndefined()
  })
  it('备份：没备份过和超过 7 天标红，7 天内不标', () => {
    expect(status('backup')).toEqual({ text: '还没备份过', bad: true })
    expect(status('backup', withMeta('lastBackupAt', NOW.getTime() - 12 * DAY))).toEqual({ text: '12 天前备份', bad: true })
    expect(status('backup', withMeta('lastBackupAt', NOW.getTime() - 7 * DAY))).toEqual({ text: '7 天前备份', bad: false })
  })
  it('最近删除：只数 30 天内的', () => {
    const [a, b, ...rest] = demo.transactions
    const book = { ...demo, transactions: [{ ...a, deletedAt: NOW.getTime() - DAY }, { ...b, deletedAt: NOW.getTime() - 31 * DAY }, ...rest] }
    expect(status('bin').text).toBe('空的')
    expect(status('bin', book).text).toBe('1 条')
  })
  it('识别方式：没填 Key 会写出来', () => {
    const zhipu = { baseUrl: '', model: '', apiKey: '', enabled: true, mode: 'zhipu', zhipu: { apiKey: '', model: 'a', imageModel: 'b' } }
    expect(status('read', withMeta('aiConfig', zhipu)).text).toBe('智谱，没填 Key，先用本地规则')
    expect(status('read', withMeta('aiConfig', { ...zhipu, zhipu: { ...zhipu.zhipu, apiKey: 'fake' } })).text).toBe('智谱')
    expect(status('read', withMeta('aiConfig', { ...zhipu, mode: 'rules' })).text).toBe('本地规则')
  })
  it('云同步：只有没传上去和出错标红', () => {
    const at = (phase: CloudSyncState['phase']) => status('sync', demo, { ...off, enabled: true, phase })
    expect(status('sync')).toEqual({ text: '没开' })
    expect(at('idle')).toEqual({ text: '已同步' })
    expect(at('offline').bad).toBe(true)
    expect(at('error').bad).toBe(true)
  })
})
