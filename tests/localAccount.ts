import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { FolioDB } from '../src/db/schema'
import { LedgerRepository, UndoStack } from '../src/db/repository'
import { AccountClient, AccountError } from '../src/domain/sync/account'
import { CloudSyncClient } from '../src/domain/sync/cloudSync'
import { deriveSyncCredentials } from '../src/domain/sync/cloudCrypto'

// 固定回环地址，测试永远不能使用生产站点或浏览器里已有的账本。
const endpoint = 'http://127.0.0.1:49174/api/ledger'
const send: typeof fetch = (input, init) => fetch(new URL(String(input), endpoint), { ...init, redirect: 'error' })
const setup = 'local-only-test'
const name = 'local-' + crypto.randomUUID().slice(0, 12)
const password = crypto.randomUUID()
const changed = crypto.randomUUID()

function device() {
  const db = new FolioDB(crypto.randomUUID())
  const repo = new LedgerRepository(db, new UndoStack())
  const sync = new CloudSyncClient({ repository: repo, fetch: send, debounceMs: 60_000 })
  const client = new AccountClient(sync, send)
  const add = (id: string) => repo.putTransaction({
    id, amountCents: 100, type: 'expense', date: '2026-12-23', time: '12:30', accountId: 'cash',
    categoryId: 'food', note: id, source: 'manual', tags: [], worthy: false, updatedAt: Date.now(), deletedAt: null
  })
  const entries = async () => (await repo.snapshot()).transactions.map(t => t.id).sort()
  return { db, sync, client, add, entries }
}

const a = device()
const b = device()
try {
  const { recoveryCode } = await a.client.register(name, password, setup)
  assert.equal(await a.client.currentUsername(), name)
  assert.equal((await b.client.login(name, password)).status, 'connected')
  console.log('PASS register + second client login')
  await a.add('first')
  await b.add('second')
  for (const client of [a, b, a]) assert.equal((await client.sync.syncNow()).phase, 'idle')
  assert.deepEqual(await a.entries(), ['first', 'second'])
  assert.deepEqual(await b.entries(), ['first', 'second'])
  console.log('PASS bidirectional sync 2/2')
  await b.client.logout()
  for (let i = 1; i <= 10; i++) {
    await assert.rejects(b.client.login(name, 'wrong-password'), { code: i === 10 ? 'locked' : 'invalid_credentials' })
  }
  await assert.rejects(b.client.login(name, password), e => e instanceof AccountError && e.code === 'locked' && Number(e.retryAfter) > 0)
  console.log('PASS 9 x 401 + 429 with Retry-After')
  assert.equal((await b.client.resetPassword(name, recoveryCode, changed)).status, 'connected')
  await assert.rejects(a.client.login(name, password), { code: 'invalid_credentials' })
  assert.equal((await a.client.login(name, changed)).status, 'connected')
  console.log('PASS reset while locked + old password rejected')
  const { accessToken } = await deriveSyncCredentials(recoveryCode)
  const headers = { Authorization: 'Bearer ' + accessToken, 'If-Match': '"1"' }
  for (const method of ['PUT', 'DELETE']) {
    assert.equal((await send(endpoint, { method, headers, body: method === 'PUT' ? 'stale' : undefined })).status, 412)
  }
  assert.equal(await b.client.currentUsername(), name)
  assert.equal((await a.sync.deleteCloudAndDisconnect()).enabled, false)
  assert.equal(await b.client.currentUsername(), null)
  assert.equal((await send(endpoint, { headers })).status, 404)
  await assert.rejects(b.client.login(name, changed), { code: 'invalid_credentials' })
  console.log('PASS stale PUT/DELETE 412 + ledger/account deletion')
} finally {
  for (const client of [a, b]) {
    client.sync.dispose()
    await client.db.delete()
  }
}
