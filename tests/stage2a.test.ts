import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { createDemoLedger } from '../src/db/demoSeed'
import { LedgerRepository, UndoStack } from '../src/db/repository'
import { FolioDB } from '../src/db/schema'
import { LedgerSizeError, MAX_ARCHIVE_BYTES, MAX_LEDGER_BYTES } from '../src/domain/sync/ledgerInput'
import { checkBackupSize } from '../src/lib/backup'
import { transferPair } from '../src/lib/draft'

const { accounts } = createDemoLedger(new Date('2026-12-20T12:00:00'))
const [first, second] = accounts

describe('逐项填转账的两个账户', () => {
  it('默认取两个不同的账户', () => {
    const { source, target, others } = transferPair(accounts, '')
    expect(source?.name).toBe('微信')
    expect(target && target.id !== source?.id).toBe(true)
    expect(others.map((item) => item.id)).not.toContain(source?.id)
  })

  it('转入和转出撞了，换成另一个；选过的能用就保留', () => {
    expect(transferPair(accounts, second.name, second.name).target?.id).not.toBe(second.id)
    expect(transferPair(accounts, first.name, accounts[2].name).target?.id).toBe(accounts[2].id)
  })

  it('只剩一个账户时没有转入账户；停用的账户不算', () => {
    expect(transferPair([first], '').target).toBeUndefined()
    expect(transferPair([first, { ...second, deletedAt: 1 }], '', second.name).target).toBeUndefined()
  })
})

describe('备份大小上限', () => {
  it('JSON 到 32 MiB 为止，ZIP 到 256 MiB 为止', () => {
    expect(() => checkBackupSize(MAX_LEDGER_BYTES, false)).not.toThrow()
    expect(() => checkBackupSize(MAX_LEDGER_BYTES + 1, false)).toThrow(LedgerSizeError)
    expect(() => checkBackupSize(MAX_ARCHIVE_BYTES, true)).not.toThrow()
    expect(() => checkBackupSize(MAX_ARCHIVE_BYTES + 1, true)).toThrow(LedgerSizeError)
  })
})

describe('关掉隐私锁之后撤销整本操作', () => {
  const books: FolioDB[] = []
  afterEach(async () => { for (const book of books.splice(0)) await book.delete() })
  const open = () => {
    const database = new FolioDB(`pin-${books.length}-${Math.random()}`)
    books.push(database)
    const stack = new UndoStack()
    return { repository: new LedgerRepository(database, stack), stack }
  }
  const pin = { salt: 'c2FsdA==', hash: 'aGFzaA==', iterations: 1 }

  for (const [name, act] of [
    ['清空本机', (repository: LedgerRepository) => repository.clearLedger()],
    ['载入演示', (repository: LedgerRepository) => repository.seedDemo(true)],
    ['合并备份', (repository: LedgerRepository) => repository.mergeSnapshot({ transactions: [] })]
  ] as const) {
    it(`${name}的撤销不会把旧 PIN 带回来`, async () => {
      const { repository, stack } = open()
      await repository.ensureBasics()
      await repository.setMeta('pinAuth', pin, { recordUndo: false })
      await act(repository)
      expect(await repository.getMeta('pinAuth')).toEqual(pin)
      // 设置页关闭隐私锁写的就是这一条
      await repository.setMeta('pinAuth', null, { recordUndo: false })
      const action = stack.peek()
      expect(action).toBeDefined()
      expect(await stack.undo(action!)).toBe(true)
      expect(await repository.getMeta('pinAuth')).toBeNull()
    })
  }
})
