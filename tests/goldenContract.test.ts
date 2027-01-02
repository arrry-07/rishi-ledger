import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  decryptApiKeysVault,
  decryptLedgerSnapshot,
  deriveSyncCredentials,
  encryptApiKeysVault,
  encryptLedgerSnapshot,
  prepareCloudSnapshot
} from '../src/domain/sync/cloudCrypto'
import { AccountClient } from '../src/domain/sync/account'
import { normalizedUsername, sha256Hex, toBase64Url } from '../src/domain/sync/accountProtocol'
import { mergeLedgers } from '../src/domain/sync/mergeEngine'
import { normalizeLedger } from '../src/domain/sync/ledgerInput'
import { parseNaturalLanguage } from '../src/domain/nlp/localParser'
import { parsePaymentNotification } from '../src/domain/autoBookkeeping/notificationParser'
import { parseWechatCsv } from '../src/domain/csv/wechatParser'
import { parseAlipayCsv } from '../src/domain/csv/alipayParser'
import { planRecurring } from '../src/domain/recurring/scheduler'
import type { Category, LedgerSnapshot, RecurringRule } from '../src/domain/types'
import { CASES, DOC_CASES, TODAY } from './parserCorpus'

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const GOLDEN_DIR = path.join(ROOT_DIR, 'contracts', 'golden')
const UPDATE = process.env.UPDATE_GOLDEN === '1'

function writeOrReadJson<T>(filename: string, build: () => Promise<T>): Promise<T> {
  const fullPath = path.join(GOLDEN_DIR, filename)
  if (UPDATE) {
    return build().then((data) => {
      mkdirSync(GOLDEN_DIR, { recursive: true })
      writeFileSync(fullPath, JSON.stringify(data, null, 2) + '\n', 'utf8')
      return data
    })
  }
  return Promise.resolve(JSON.parse(readFileSync(fullPath, 'utf8')) as T)
}

function baseSnapshot(): LedgerSnapshot {
  return {
    accounts: [
      {
        id: 'account-wechat',
        name: '微信',
        kind: 'wechat',
        initialBalanceCents: 42000,
        includeInNetWorth: true,
        sortOrder: 1,
        updatedAt: 1735000000000,
        deletedAt: null
      },
      {
        id: 'account-alipay',
        name: '支付宝',
        kind: 'alipay',
        initialBalanceCents: 168000,
        includeInNetWorth: true,
        sortOrder: 2,
        updatedAt: 1735000000000,
        deletedAt: null
      }
    ],
    categories: [
      {
        id: 'cat-food',
        name: '餐饮',
        flow: 'expense',
        icon: 'food',
        colorToken: 'food',
        monthlyBudgetCents: 90000,
        sortOrder: 1,
        updatedAt: 1735000000000,
        deletedAt: null
      },
      {
        id: 'cat-income',
        name: '工资',
        flow: 'income',
        icon: 'income',
        colorToken: 'learn',
        monthlyBudgetCents: null,
        sortOrder: 2,
        updatedAt: 1735000000000,
        deletedAt: null
      }
    ],
    transactions: [
      {
        id: 'tx-1',
        date: '2026-12-20',
        time: '12:15',
        type: 'expense',
        amountCents: 2650,
        categoryId: 'cat-food',
        accountId: 'account-wechat',
        note: '午餐盖饭',
        tags: ['工作餐'],
        worthy: true,
        assetIds: ['asset-1'],
        source: 'manual',
        updatedAt: 1735000001000,
        deletedAt: null
      },
      {
        id: 'tx-legacy-leap',
        date: '2025-02-29',
        time: '00:00',
        type: 'expense',
        amountCents: 0,
        categoryId: 'cat-food',
        accountId: 'account-wechat',
        note: '历史边界零元与非法闰日放行',
        tags: [],
        worthy: false,
        assetIds: [],
        source: 'manual',
        updatedAt: 1735000002000,
        deletedAt: null
      }
    ],
    journalEntries: [
      {
        id: 'journal-1',
        date: '2026-12-20',
        title: '冬日晴天',
        body: '下午在图书馆读完一章，很安静。',
        mood: '充实',
        tags: ['成长'],
        assetIds: [],
        linkedTxIds: ['tx-1'],
        highlight: true,
        updatedAt: 1735000003000,
        deletedAt: null
      }
    ],
    assets: [],
    recurringRules: [
      {
        id: 'rule-1',
        title: '校园网',
        type: 'expense',
        amountCents: 3000,
        categoryId: 'cat-food',
        accountId: 'account-wechat',
        cadence: 'monthly',
        dayOfPeriod: 8,
        autoPost: false,
        enabled: true,
        startDate: '2026-12-01',
        lastTriggeredDate: null,
        updatedAt: 1735000004000,
        deletedAt: null
      }
    ],
    savingsGoals: [
      {
        id: 'goal-1',
        name: '海边旅行',
        targetCents: 300000,
        currentCents: 128000,
        deadline: '2027-06-01',
        linkedAccountId: 'account-alipay',
        deposits: [
          {
            id: 'dep-1',
            date: '2026-12-01',
            amountCents: 50000,
            note: '首笔存入',
            updatedAt: 1735000005000,
            deletedAt: null
          }
        ],
        updatedAt: 1735000005000,
        deletedAt: null
      }
    ],
    meta: [
      { key: 'monthlyBudgetCents', value: 250000, updatedAt: 1735000006000 },
      { key: 'pref:look', value: { skin: 'swiss', accent: 0, rs: 1, fs: 1, gap: 1, slim: true }, updatedAt: 1735000006100 },
      { key: 'pref:shibao', value: { visible: true, quiet: false }, updatedAt: 1735000006200 },
      { key: 'pref:feedback', value: { soundEnabled: false, hapticsEnabled: true }, updatedAt: 1735000006300 },
      { key: 'pref:syncOptions', value: { syncApiKeys: true }, updatedAt: 1735000006400 }
    ]
  }
}

describe('contracts/golden cross-language contract vectors', () => {
  it('crypto-vectors.json (RSH1 / RSV1 / RSA1)', async () => {
    const syncCodeBytes = Uint8Array.from({ length: 32 }, (_, idx) => (idx * 7 + 13) & 0xff)
    const syncCode = toBase64Url(syncCodeBytes)
    const rawUsername = '  Ｒｉｓｈｉ_User-01  '
    const rawPassword = '  Ｒｉｓｈｉ#Pass2026  '

    const vector = await writeOrReadJson('crypto-vectors.json', async () => {
      const creds = await deriveSyncCredentials(syncCode)
      const ledgerId = await sha256Hex(new TextEncoder().encode(creds.accessToken))
      const snapshot = baseSnapshot()
      const vaultPayload = {
        keys: { zhipu: 'zp-demo-key-001', custom_ds: 'sk-demo-key-002' },
        zhipuApiKey: 'zp-demo-key-001'
      }
      const rsv1Cipher = await encryptApiKeysVault(vaultPayload, creds.secretsVaultKey)
      snapshot.meta.push({
        key: 'secret:aiKeys',
        value: { v: 1, cipher: rsv1Cipher },
        updatedAt: 1735000006500
      })
      const cloudSnapshot = normalizeLedger(prepareCloudSnapshot(snapshot))
      const rsh1Bytes = await encryptLedgerSnapshot(cloudSnapshot, creds.encryptionKey)

      let capturedRegisterBody: { username: string; authKey: string; wrappedCode: string } | null = null
      const mockSync = {
        whenReady: async () => {},
        localEpoch: async () => 'epoch-1',
        accountSyncCode: async () => syncCode,
        ensureEpoch: async () => {},
        rememberUsername: async () => {}
      } as unknown as ConstructorParameters<typeof AccountClient>[0]
      const mockFetch: typeof fetch = async (_input, init) => {
        capturedRegisterBody = JSON.parse(String(init?.body ?? '{}'))
        return new Response(JSON.stringify({ username: capturedRegisterBody?.username }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' }
        })
      }
      const client = new AccountClient(mockSync, mockFetch, 15_000)
      await client.register(rawUsername, rawPassword)
      if (!capturedRegisterBody) throw new Error('Failed to capture RSA1 register payload')
      const normUser = normalizedUsername(rawUsername)!
      const saltBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('rishi-ledger-account-v1:' + normUser))
      const saltHex = Array.from(new Uint8Array(saltBuf), (b) => b.toString(16).padStart(2, '0')).join('')
      const authHashHex = await sha256Hex(new TextEncoder().encode(capturedRegisterBody.authKey))

      return {
        version: 1,
        syncCode,
        syncCodeHex: Array.from(syncCodeBytes, (b) => b.toString(16).padStart(2, '0')).join(''),
        accessToken: creds.accessToken,
        ledgerIdSha256Hex: ledgerId,
        rsv1: {
          plaintext: vaultPayload,
          cipherBase64Url: rsv1Cipher
        },
        rsh1: {
          snapshot: cloudSnapshot,
          cipherBase64: Buffer.from(rsh1Bytes).toString('base64')
        },
        rsa1: {
          rawUsername,
          normalizedUsername: normUser,
          rawPassword,
          saltHex,
          authKey: capturedRegisterBody.authKey,
          authKeySha256Hex: authHashHex,
          wrappedCode: capturedRegisterBody.wrappedCode
        }
      }
    })

    const creds = await deriveSyncCredentials(vector.syncCode)
    expect(creds.accessToken).toBe(vector.accessToken)
    expect(await sha256Hex(new TextEncoder().encode(creds.accessToken))).toBe(vector.ledgerIdSha256Hex)

    const decryptedVault = await decryptApiKeysVault(vector.rsv1.cipherBase64Url, creds.secretsVaultKey)
    expect(decryptedVault).toEqual(vector.rsv1.plaintext)

    const decryptedSnap = await decryptLedgerSnapshot(
      new Uint8Array(Buffer.from(vector.rsh1.cipherBase64, 'base64')),
      creds.encryptionKey
    )
    expect(decryptedSnap.transactions).toHaveLength(2)
    expect(decryptedSnap.transactions[1].date).toBe('2025-02-29')
    expect(decryptedSnap.meta.find((m) => m.key === 'pref:look')?.value).toEqual({
      skin: 'swiss',
      accent: 0,
      rs: 1,
      fs: 1,
      gap: 1,
      slim: true
    })

    // Verify RSA1 unseal via AccountClient.login against saved wrappedCode
    let unwrappedCode = ''
    const loginSync = {
      whenReady: async () => {},
      localEpoch: async () => 'epoch-1',
      ensureEpoch: async () => {},
      rememberUsername: async () => {},
      connectAccount: async (code: string) => {
        unwrappedCode = code
        return { enabled: true, phase: 'idle', syncCode: code, pendingChanges: false, error: null }
      }
    } as unknown as ConstructorParameters<typeof AccountClient>[0]
    const loginFetch: typeof fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'))
      expect(body.username).toBe(vector.rsa1.normalizedUsername)
      expect(body.authKey).toBe(vector.rsa1.authKey)
      return new Response(JSON.stringify({ wrappedCode: vector.rsa1.wrappedCode }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    }
    const loginClient = new AccountClient(loginSync, loginFetch, 15_000)
    const loginRes = await loginClient.login(vector.rsa1.rawUsername, vector.rsa1.rawPassword)
    expect(loginRes).toEqual({ status: 'connected', username: vector.rsa1.normalizedUsername })
    expect(unwrappedCode).toBe(vector.syncCode)
  })

  it('merge-vectors.json (LWW / tombstone / winsTie / SavingsGoal baseCents / winsMetaTie)', async () => {
    const vectors = await writeOrReadJson('merge-vectors.json', async () => {
      const empty = (): LedgerSnapshot => ({
        accounts: [],
        categories: [],
        transactions: [],
        journalEntries: [],
        assets: [],
        recurringRules: [],
        savingsGoals: [],
        meta: []
      })

      // Case 1: Transaction LWW + tombstone beats live on tie + deletedAt:0 treated as live + same-ts winsTie
      const c1Local: LedgerSnapshot = {
        ...empty(),
        transactions: [
          {
            id: 'tx-lww',
            date: '2026-12-20',
            time: '09:00',
            type: 'expense',
            amountCents: 1000,
            categoryId: 'cat-food',
            accountId: 'account-wechat',
            note: '旧备注',
            tags: [],
            worthy: false,
            source: 'manual',
            updatedAt: 1000,
            deletedAt: null
          },
          {
            id: 'tx-tombstone-tie',
            date: '2026-12-20',
            time: '10:00',
            type: 'expense',
            amountCents: 2000,
            categoryId: 'cat-food',
            accountId: 'account-wechat',
            note: '存活版',
            tags: [],
            worthy: false,
            source: 'manual',
            updatedAt: 2000,
            deletedAt: null
          },
          {
            id: 'tx-zero-deleted',
            date: '2026-12-20',
            time: '11:00',
            type: 'expense',
            amountCents: 3000,
            categoryId: 'cat-food',
            accountId: 'account-wechat',
            note: 'deletedAt零视为存活',
            tags: [],
            worthy: false,
            source: 'manual',
            updatedAt: 3000,
            deletedAt: 0
          },
          {
            id: 'tx-content-tie',
            date: '2026-12-20',
            time: '12:00',
            type: 'expense',
            amountCents: 4000,
            categoryId: 'cat-food',
            accountId: 'account-wechat',
            note: 'A备注',
            tags: [],
            worthy: false,
            source: 'manual',
            updatedAt: 4000,
            deletedAt: null
          }
        ]
      }
      const c1Remote: LedgerSnapshot = {
        ...empty(),
        transactions: [
          { ...c1Local.transactions[0], note: '新备注', updatedAt: 1500 },
          { ...c1Local.transactions[1], deletedAt: 2000 },
          { ...c1Local.transactions[2], deletedAt: 3000 },
          { ...c1Local.transactions[3], note: 'Z备注' }
        ]
      }

      // Case 2: SavingsGoal baseCents invariant + deposit-level merge
      const c2Local: LedgerSnapshot = {
        ...empty(),
        savingsGoals: [
          {
            id: 'goal-base',
            name: '旅行基金',
            targetCents: 500000,
            currentCents: 150000, // baseCents = 100000, deposit d1 = 50000
            deadline: '2027-05-01',
            deposits: [
              { id: 'd1', date: '2026-12-01', amountCents: 50000, note: '第一笔', updatedAt: 1000, deletedAt: null },
              { id: 'd2', date: '2026-12-05', amountCents: 20000, note: '本地新增', updatedAt: 2000, deletedAt: null }
            ],
            updatedAt: 1000,
            deletedAt: null
          }
        ]
      }
      // Make local currentCents consistent with base=100000 + d1(50000) + d2(20000) = 170000
      c2Local.savingsGoals[0].currentCents = 170000
      const c2Remote: LedgerSnapshot = {
        ...empty(),
        savingsGoals: [
          {
            id: 'goal-base',
            name: '旅行基金',
            targetCents: 500000,
            currentCents: 180000, // baseCents = 100000 + d1(50000) + d3(30000)
            deadline: '2027-05-01',
            deposits: [
              { id: 'd1', date: '2026-12-01', amountCents: 50000, note: '第一笔', updatedAt: 1000, deletedAt: null },
              { id: 'd3', date: '2026-12-06', amountCents: 30000, note: '远端新增', updatedAt: 2500, deletedAt: null }
            ],
            updatedAt: 1500,
            deletedAt: null
          }
        ]
      }

      // Case 3: Meta winsMetaTie + pref:look / pref:shibao transparent passthrough
      const c3Local: LedgerSnapshot = {
        ...empty(),
        meta: [
          { key: 'pref:syncOptions', value: { syncApiKeys: true }, updatedAt: 5000 },
          { key: 'secret:aiKeys', value: { v: 1, cipher: 'RSV1_FAKE_CIPHER' }, updatedAt: 6000 },
          { key: 'pref:look', value: { skin: 'paper', accent: 0, rs: 1, fs: 1, gap: 1, slim: false }, updatedAt: 1000 }
        ]
      }
      const c3Remote: LedgerSnapshot = {
        ...empty(),
        meta: [
          { key: 'pref:syncOptions', value: { syncApiKeys: false }, updatedAt: 5000 },
          { key: 'secret:aiKeys', value: { v: 1, cleared: true }, updatedAt: 6000 },
          { key: 'pref:look', value: { skin: 'swiss', accent: 2, rs: 0.9, fs: 1.05, gap: 1.1, slim: true }, updatedAt: 2000 },
          { key: 'pref:shibao', value: { visible: true, quiet: true }, updatedAt: 2500 }
        ]
      }

      return {
        version: 1,
        cases: [
          { name: 'transactions-lww-tombstone-tie', local: c1Local, remote: c1Remote, expected: mergeLedgers(c1Local, c1Remote).snapshot },
          { name: 'savings-goal-base-cents-and-deposits', local: c2Local, remote: c2Remote, expected: mergeLedgers(c2Local, c2Remote).snapshot },
          { name: 'meta-tie-and-transparent-prefs', local: c3Local, remote: c3Remote, expected: mergeLedgers(c3Local, c3Remote).snapshot }
        ]
      }
    })

    for (const c of vectors.cases) {
      expect(mergeLedgers(c.local, c.remote).snapshot).toEqual(c.expected)
    }
    const goalCase = vectors.cases.find((c) => c.name === 'savings-goal-base-cents-and-deposits')!
    expect(goalCase.expected.savingsGoals[0].currentCents).toBe(200000) // base 100000 + d1 50000 + d2 20000 + d3 30000
    const metaCase = vectors.cases.find((c) => c.name === 'meta-tie-and-transparent-prefs')!
    expect(metaCase.expected.meta.find((m) => m.key === 'pref:syncOptions')?.value).toEqual({ syncApiKeys: false })
    expect(metaCase.expected.meta.find((m) => m.key === 'secret:aiKeys')?.value).toEqual({ v: 1, cleared: true })
  })

  it('nlp-corpus.json (parserCorpus + notificationParser fingerprints)', async () => {
    const postedAt = new Date(2026, 11, 22, 23, 59, 30).getTime()
    const notifyCategories: Category[] = [
      { id: 'cat-food', name: '餐饮', flow: 'expense', deletedAt: null, updatedAt: 1, icon: '', colorToken: '', monthlyBudgetCents: null, sortOrder: 0 },
      { id: 'cat-traffic', name: '交通出行', flow: 'expense', deletedAt: null, updatedAt: 1, icon: '', colorToken: '', monthlyBudgetCents: null, sortOrder: 1 },
      { id: 'cat-other', name: '其他', flow: 'expense', deletedAt: null, updatedAt: 1, icon: '', colorToken: '', monthlyBudgetCents: null, sortOrder: 2 },
      { id: 'cat-other-income', name: '其他收入', flow: 'income', deletedAt: null, updatedAt: 1, icon: '', colorToken: '', monthlyBudgetCents: null, sortOrder: 3 },
      { id: 'cat-refund', name: '退款', flow: 'income', deletedAt: null, updatedAt: 1, icon: '', colorToken: '', monthlyBudgetCents: null, sortOrder: 4 },
      { id: 'cat-red-packet', name: '红包', flow: 'income', deletedAt: null, updatedAt: 1, icon: '', colorToken: '', monthlyBudgetCents: null, sortOrder: 5 },
      { id: 'test-custom', name: '合成器材', flow: 'expense', deletedAt: null, updatedAt: 1, icon: '', colorToken: '', monthlyBudgetCents: null, sortOrder: 6 }
    ]

    const notifyPositives: Array<[string, string, string]> = [
      ['com.tencent.mm', '微信支付', '支付成功 ￥２０．３１\n商户：合成咖啡店'],
      ['com.tencent.mm', '微信支付', '支付成功 ¥20.00, 收款方：合成咖啡店。如需退款请联系商家'],
      ['com.tencent.mm', '微信支付 · 支付成功', '支付金额：0.01元\n付款方式：零钱'],
      ['com.tencent.mm', '微信支付', '消费金额：¥1,234.56\n付款方式：零钱通'],
      ['com.tencent.mm', '微信收款助手', '收款成功 15元'],
      ['com.tencent.mm', '微信支付', '退款金额：23.45元\n商户：合成车站'],
      ['com.tencent.mm', '微信红包', '收到合成用户的红包 8.88元'],
      ['com.tencent.mm', '微信转账', '收到一笔转账 10元'],
      ['com.eg.android.AlipayGphone', '支付宝：付款成功', '实付 ¥12.3\n商家：合成外卖'],
      ['com.eg.android.AlipayGphone', '花呗', '支付成功 200元，付款方式：花呗'],
      ['com.eg.android.AlipayGphone', '余额宝', '付款成功 15.99元，付款方式：余额宝'],
      ['com.eg.android.AlipayGphone', '支付宝收款助手', '收钱到账：¥13.12'],
      ['com.eg.android.AlipayGphone', '支付宝', '原支付金额：99元，退款金额：9元'],
      ['com.eg.android.AlipayGphone', '支付宝自动扣款', '自动扣款成功 ¥18.01'],
      ['com.unionpay', '云闪付交易提醒', '实付人民币310元，商户：合成地铁站'],
      ['com.unionpay', '云闪付退款', '退款到账 20元'],
      ['cmb.pb', '招商银行', '您的账户尾号1234消费人民币35.99元，可用余额9000元'],
      ['com.icbc', '工商银行', '您的账户转入¥120.53，余额888元'],
      ['com.chinamworld.main', '建设银行动账通知', '账户支出金额10.8元，当前余额6,999.00元'],
      ['com.android.bankabc', '农业银行', '入账人民币18元，余额人民币20元'],
      ['com.chinamworld.bocmbci', '中国银行', '借记 ¥26.88，余额 ¥120'],
      ['com.bankcomm.Bankcomm', '交通银行', '贷记 ¥2.33'],
      ['com.pingan.paces.ccms', '平安银行', '刷卡消费 CNY 30.50，商户：合成器材铺'],
      ['com.ecitic.bank.mobile', '中信银行', '消费金额：人民币1000.00元']
    ]
    const notifyNegatives: Array<[string, string, string]> = [
      ['com.tencent.mm', '合成好友', '今天买了20元奶茶'],
      ['com.tencent.mm', '合成群聊', '支付成功 ¥20.00'],
      ['com.tencent.mm', '微信支付', '支付失败 20元，请重试'],
      ['com.tencent.mm', '微信支付', '可用余额20元'],
      ['com.tencent.mm', '微信支付', '支付成功 0.00元'],
      ['com.eg.android.AlipayGphone', '支付宝', '退款处理中 50元'],
      ['com.eg.android.AlipayGphone', '支付宝', '支付验证码123456，金额20元'],
      ['com.unionpay', '云闪付', '请支付20元'],
      ['com.example.synthetic', '微信支付', '支付成功 20元']
    ]

    const corpus = await writeOrReadJson('nlp-corpus.json', async () => {
      const nlpCases = [...CASES, ...DOC_CASES]
        .filter((c) => !c.p12)
        .map((c) => {
          const parsed = parseNaturalLanguage(c.s, { date: TODAY })
          return {
            group: c.g,
            input: c.s,
            date: TODAY,
            expectedKind: c.q ? 'query' : parsed.kind,
            expectedDate: c.d ?? TODAY,
            expectedTx: (c.t ?? []).map(([type, yuan, category, account], idx) => ({
              type,
              amountCents: Math.round(yuan * 100),
              category: category ?? null,
              account: account ?? null,
              hasCheck: parsed.transactions[idx] ? Boolean(parsed.transactions[idx].check) : false,
              amountOptionCents: parsed.transactions[idx]?.amountOptions?.map((o) => o.amountCents) ?? []
            })),
            expectedJournalCount: c.j ?? null,
            expectedNoticeCount: parsed.notices?.length ?? 0,
            tsActual: parsed
          }
        })

      const notifications = {
        postedAt,
        categories: notifyCategories.map((c) => ({ id: c.id, name: c.name, flow: c.flow })),
        positives: notifyPositives.map(([packageName, title, text], idx) => {
          const parsed = parsePaymentNotification(
            { key: `golden-${idx}`, packageName, title, text, postedAt },
            notifyCategories
          )
          if (!parsed) throw new Error(`Expected notification to parse: ${packageName} ${title}`)
          return {
            packageName,
            title,
            text,
            expected: {
              platform: parsed.platform,
              type: parsed.type,
              amountCents: parsed.amountCents,
              date: parsed.date,
              time: parsed.time,
              merchant: parsed.merchant,
              accountName: parsed.accountName,
              categoryName: parsed.categoryName,
              fingerprint: parsed.fingerprint
            }
          }
        }),
        negatives: notifyNegatives.map(([packageName, title, text]) => ({ packageName, title, text }))
      }

      return {
        version: 1,
        today: TODAY,
        nlpCount: nlpCases.length,
        nlpCases,
        notifications
      }
    })

    expect(corpus.nlpCases.length).toBeGreaterThanOrEqual(200)
    expect(corpus.notifications.positives).toHaveLength(24)
    expect(corpus.notifications.negatives).toHaveLength(9)
    // Spot check fingerprint consistency
    for (const item of corpus.notifications.positives) {
      const actual = parsePaymentNotification(
        { key: 'check', packageName: item.packageName, title: item.title, text: item.text, postedAt: corpus.notifications.postedAt },
        notifyCategories
      )
      expect(actual?.fingerprint).toBe(item.expected.fingerprint)
    }
  })

  it('import-samples.json (WeChat CSV / Alipay CSV / Recurring Scheduler)', async () => {
    const wechatCsv = [
      '\uFEFF微信支付账单',
      '交易时间,交易类型,交易对方,商品,收/支,金额(元),当前状态,交易单号',
      '2026-12-20 08:20:00,商户消费,早餐店,豆浆包子,支出,6.50,支付成功,wx-order-001',
      '2026-12-20 09:20:00,商户消费,已关闭商户,测试,支出,9.00,交易关闭,wx-order-002',
      '2026-12-20 10:00:00,提现,,零钱提现,收入,100.00,成功,wx-order-003',
      '2026-12-20 11:00:00,退款,早餐店,退款,收入,6.50,退款成功,wx-order-001'
    ].join('\n')

    const alipayCsv = [
      '支付宝交易明细',
      '交易时间,交易分类,交易对方,对方账号,商品说明,收/支,金额,交易状态,交易订单号,商户订单号',
      '2026-12-20 10:00:00,余额宝转出,余额宝,,,支出,100.00,交易成功,ali-tx-001,m-001',
      '2026-12-20 12:30:05,餐饮美食,咖啡店,,,支出,24.50,交易成功,ali-tx-002,m-002',
      '2026-12-20 18:00:00,退款,咖啡店,,,收入,10.00,退款成功,ali-tx-003,m-002'
    ].join('\n')

    const recurringRules: RecurringRule[] = [
      {
        id: 'rec-monthly-clamp',
        title: '房租',
        type: 'expense',
        amountCents: 120000,
        categoryId: 'cat-housing',
        accountId: 'account-bank',
        cadence: 'monthly',
        dayOfPeriod: 31,
        autoPost: true,
        enabled: true,
        startDate: '2026-01-31',
        lastTriggeredDate: '2026-01-31',
        updatedAt: 1735000000000,
        deletedAt: null
      },
      {
        id: 'rec-weekly',
        title: '每周会员',
        type: 'expense',
        amountCents: 1500,
        categoryId: 'cat-fun',
        accountId: 'account-wechat',
        cadence: 'weekly',
        dayOfPeriod: 7,
        autoPost: false,
        enabled: true,
        startDate: '2026-12-01',
        lastTriggeredDate: '2026-12-13',
        updatedAt: 1735000000000,
        deletedAt: null
      }
    ]

    const samples = await writeOrReadJson('import-samples.json', async () => {
      const wx = await parseWechatCsv(wechatCsv)
      const ali = await parseAlipayCsv(alipayCsv)
      const recurringPlanFeb = planRecurring(recurringRules, '2026-02-28', 'ready')
      const recurringPlanDec = planRecurring(recurringRules, '2026-12-20', 'ready')
      return {
        version: 1,
        wechat: { csv: wechatCsv, rows: wx.rows },
        alipay: { csv: alipayCsv, rows: ali.rows },
        recurring: {
          rules: recurringRules,
          feb28Plan: {
            post: recurringPlanFeb.post.map((p) => ({ ruleId: p.rule.id, dates: p.dates })),
            ask: recurringPlanFeb.ask.map((p) => ({ ruleId: p.rule.id, dates: p.dates }))
          },
          dec20Plan: {
            post: recurringPlanDec.post.map((p) => ({ ruleId: p.rule.id, dates: p.dates })),
            ask: recurringPlanDec.ask.map((p) => ({ ruleId: p.rule.id, dates: p.dates }))
          }
        }
      }
    })

    expect((await parseWechatCsv(samples.wechat.csv)).rows).toEqual(samples.wechat.rows)
    expect((await parseAlipayCsv(samples.alipay.csv)).rows).toEqual(samples.alipay.rows)
    expect(samples.recurring.feb28Plan.post).toEqual([{ ruleId: 'rec-monthly-clamp', dates: ['2026-02-28'] }])
    expect(samples.recurring.dec20Plan.ask).toEqual([{ ruleId: 'rec-weekly', dates: ['2026-12-20'] }])
  })
})
