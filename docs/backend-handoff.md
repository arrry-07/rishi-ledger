# 云同步后端与双端互通协议真源

> **更新日期**：2026-12-29  
> **定位**：本文件是「日拾」Cloudflare Workers + D1 后端运维红线与双端（**Android 原生端 `android-native/`** + **电脑 Web 伴侣端 `src/`**）共享端到端加密协议（`RSH1` / `RSV1` / `RSA1`）的唯一权威参考。旧 Web/Capacitor `v0.2.x` 前端修补历史见 Git 提交记录，不再在此堆叠流水账。

---

## 1. 线上生产现状与运维红线

- **线上地址**：`https://rishi-ledger.hjbc59897.workers.dev`（未来可免费绑定自有自定义域名实现国内免代理直连，接口路径与协议零变化）
- **运行平台**：Cloudflare Workers（入口 [`worker/entry.ts`](../worker/entry.ts)，分发 [`worker/index.ts`](../worker/index.ts)，账号 [`worker/account.ts`](../worker/account.ts)，AI 转发 [`worker/aiRelay.ts`](../worker/aiRelay.ts)，通用安全头 [`worker/http.ts`](../worker/http.ts)）+ Cloudflare D1（`rishi-ledger`，绑定名 `DB`，表 `ledgers` 与 `accounts` 均已迁移就绪）
- **部署策略**：仅 `master` 自动部署（`Workers Builds: rishi-ledger`），非生产分支 Preview builds 关闭；同时经 `assets.binding` 免费托管冻结态电脑 Web 伴侣版。
- **不可逾越的运维红线**：
  1. **严禁新建 D1、修改 `DB` 绑定或修改/泄露 `SETUP_CODE`**；
  2. 只使用 Cloudflare 免费额度，未获项目主人确认绝不开通付费项；
  3. 服务器、日志、报错响应中严禁出现密码、同步码、`wrapKey`、API Key 或明文账本；
  4. 改动后端或真实账本数据前，必须先导出最新 ZIP 备份；合并至 `master` 前须获项目主人确认。

---

## 2. 数据库表结构（D1，双端共用零改动）

- [`migrations/0001_create_ledgers.sql`](../migrations/0001_create_ledgers.sql)：
  ```sql
  CREATE TABLE IF NOT EXISTS ledgers (
    id TEXT PRIMARY KEY,        -- SHA-256(accessToken) 小写十六进制
    revision INTEGER NOT NULL,  -- 单调递增版本号，驱动 ETag / If-Match 乐观锁
    body BLOB NOT NULL,         -- RSH1 密文（上限 1,800,000 字节）
    updated_at INTEGER NOT NULL
  );
  ```
- [`migrations/0002_create_accounts.sql`](../migrations/0002_create_accounts.sql)：
  ```sql
  CREATE TABLE accounts (
    username TEXT PRIMARY KEY,
    ledger_id TEXT NOT NULL UNIQUE,
    auth_hash TEXT NOT NULL,
    wrapped_code TEXT NOT NULL, -- RSA1 密文（base64url）
    failed_count INTEGER NOT NULL DEFAULT 0,
    locked_until INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  ```

---

## 3. HTTP 接口契约（Android 原生端与 Web 伴侣端共用）

所有 `/api/*` 响应均带 `Cache-Control: no-store`、`X-Server-Time`（客户端用于检测超过 5 分钟的设备时钟偏差）及安全响应头；请求体读取带 30s 硬超时（超时返回 `408 request_timeout`）。

### 3.1 账本密文同步（`/api/ledger`，需 `Authorization: Bearer <accessToken>`）

| 方法与条件头 | 行为 | 关键状态码 |
| --- | --- | --- |
| `GET /api/ledger` | 拉取当前密文 Blob 与强 `ETag: "<revision>"`（支持 `If-None-Match` 返回 `304`） | `200` / `304` / `401` / `404` / `412` |
| `PUT /api/ledger` + `If-None-Match: *` + `X-Setup-Code` | 首次创建云端账本（校验 `SETUP_CODE`；失败按 `CF-Connecting-IP` 10 分钟 10 次限流返回 `429` + `Retry-After`） | `201` / `403` / `412` / `413` / `429` |
| `PUT /api/ledger` + `If-Match: "<rev>"` | 乐观锁条件更新：`UPDATE ... WHERE id=? AND revision=?`，影响 0 行即冲突 | `200` / `412` / `413` / `428` |
| `DELETE /api/ledger`（强烈建议带 `If-Match: "<rev>"`） | 在同一个 D1 `batch` 中联删 `accounts` 与 `ledgers`；带 `If-Match` 时防静默覆盖他机更新 | `204` / `412` |

### 3.2 账号接口（`/api/account*`）
- 所有 `POST /api/account/*` 强制要求 `Content-Type: application/json`（否则 `415`），带 `Origin` 时仅放行同源与白名单原生来源（防跨站 `no-cors` 锁号 DoS）；Android 原生客户端使用 OkHttp 直连无需伪造浏览器 `Origin`。
- 完整登录/注册/恢复码密码学规范见 [`docs/login-design.md`](login-design.md)。

### 3.3 智谱 AI 转发（`POST /api/ai/chat`，**仅服务电脑 Web 伴侣**）
- 该接口强校验 `Origin` 等于同源（或旧 Capacitor 白名单 `https://localhost` 等，`worker/aiRelay.ts:156-157`），专为规避浏览器 CORS 限制而设。
- **Android 原生端（OkHttp）无浏览器 CORS 限制且默认不发送 `Origin`（调 `/api/ai/chat` 会必返 `403`）**，因此原生端调用智谱应**直接 HTTPS 请求 `https://open.bigmodel.cn/api/paas/v4/chat/completions`**（不走 Worker 转发），自定义 OpenAI 兼容接口同样 HTTPS 直连。详情见 [`docs/llm-local-api.md`](llm-local-api.md)。

---

## 4. 双端字节级加密与合并协议（Kotlin 与 TS 必须 100% 互通）

### 4.1 `RSH1` 账本密文协议（对应 `src/domain/sync/cloudCrypto.ts`）
- **同步码**：32 字节随机熵，无填充 `base64url`（43 字符）。
- **HKDF-SHA-256 派生**（Salt = `UTF8("rishi-ledger-sync-v1")`）：
  - `accessToken`：Info = `UTF8("rishi-ledger-access-token-v1")`，输出 256 bit → 无填充 `base64url`；
  - `encryptionKey`：Info = `UTF8("rishi-ledger-encryption-key-v1")`，AES-256-GCM 密钥；
  - `secretsVaultKey`：Info = `UTF8("rishi-ledger-secrets-vault-v1")`，AES-256-GCM 密钥（仅用于独立加密 API Key 保险箱）。
- **明文打包与压缩**：
  1. 剔除本机私有数据（`withoutSecrets` + `prepareCloudSnapshot`：去除明文 `aiConfig`、`pinAuth`、`cloudSync`、`lastLedgerId`、`lastClearEpoch`、`pendingCloudClearAt`、`cloudClearUndo`、`localEpoch`、`localWipeEpoch`、`autoBookPending` 及照片二进制 `assets`）；
  2. JSON 序列化后使用 **raw deflate**（对应 TS `fflate.deflateSync` / JVM `Deflater(DEFAULT_COMPRESSION, nowrap = true)`）；
  3. 加密载荷格式：`4B Magic("RSH1")` + `12B 随机 IV` + `AES-256-GCM(ciphertext + 16B tag)`，**必须设置附加认证数据 `AAD = UTF8("RSH1")`（4 字节 MAGIC，见 `cloudCrypto.ts:161,184`）**；密文上限 **1,800,000 字节**，解压明文上限 **32 MiB**。

### 4.2 `RSV1` 独立 API Key 保险箱协议
- 默认关闭；开启后将 `{ keys, zhipuApiKey? }` 序列化为 UTF-8 JSON，用 `secretsVaultKey` 做 `AES-256-GCM` 加密并**必须设置 `AAD = UTF8("RSV1")`（4 字节 MAGIC，见 `cloudCrypto.ts:106,127`）**，拼装 `4B Magic("RSV1") + 12B IV + ciphertext + 16B tag` 后作无填充 `base64url` 编码，存入同步元信息键 **`secret:aiKeys`**（值格式 `{ v: 1, cipher }` 或清除墓碑 `{ v: 1, cleared: true }`，不进明文备份与二维码）。

### 4.3 `RSA1` 账号信封协议（对应 `src/domain/sync/account.ts:18-52`）
- **规范化**：`username` 走 NFKC + 去首尾空白 + 小写（2–32 字符）；`password` 走 NFKC、**保留首尾空格**、长度按 Unicode 码点计 `10–1024`。
- **慢速派生（客户端本地执行）**：
  - `salt = SHA-256(UTF8("rishi-ledger-account-v1:" + normalizedUsername))`（**原始 32 字节摘要**，非十六进制字符串）；
  - `master = PBKDF2-HMAC-SHA-256(passwordUtf8, salt, iterations = 600_000, keyLen = 256 bit)`；
  - `HKDF-SHA-256`（**空盐 `byteArrayOf()`**）：
    - `authKey`：`info = UTF8("rishi-ledger-account-auth-v1")`，输出 256 bit → 无填充 `base64url`；
    - `wrapKey`：`info = UTF8("rishi-ledger-account-wrap-v1")`，AES-256-GCM 密钥。
- **64 字节密封包**：`4B Magic("RSA1") + 12B 随机 IV + AES-256-GCM(32B 原始同步码, AAD = UTF8("RSA1" + normalizedUsername))`（含 16B tag），整包无填充 `base64url` 编码；详见 [`docs/login-design.md`](login-design.md#3-密码学约定)。

### 4.4 同步 `meta` 键白名单与双端透明兼容（`src/domain/sync/ledgerInput.ts`）
云端仅允许同步以下两类 `meta` 键，其余一律视为本机私有：
- **账本元数据（`isLedgerMetaKey`）**：`monthlyBudgetCents`、`day:YYYY-MM-DD`。
- **账号级偏好设置（`isSettingsMetaKey`）**：`pref:look`、`pref:feedback`、`pref:shibao`、`pref:autoBook`、`pref:aiProfiles`、`pref:syncOptions`、`secret:aiKeys`。
- **双端透明透传铁律**：Android 原生端已砍掉「瑞士」主题与「拾宝」UI，但同步收到远端 `pref:look`（可能含电脑 Web 伴侣的 `swiss`/`rs`/`fs`/`gap`/`slim`）与 `pref:shibao` 时**必须透明保存并在合并上传时原样透传**，严禁校验报错、覆盖清空或篡改其时间戳，避免破坏电脑 Web 伴侣配置。
- **ZIP 备份互操作硬契约（`src/domain/sync/archiveZip.ts`）**：ZIP 根目录为 `ledger.json`（剔除所有私有键与图片二进制），照片按 `assets/${asset.sha256}.webp` 打包（即使 `mimeType` 为 `image/jpeg`，旧版也固定 `.webp` 后缀），Kotlin 导入导出须字节级兼容该路径规则。

### 4.5 合并、校验与防数据异常铁律（双端必须严格遵守）
1. **读入宽容校验（`normalizeLedger`）与整数安全范围**：
   - 仅拦截会破坏结构或算账的非法值（非对象结构、缺失 id/时间戳、金额非安全整数分）；**必须放行旧版写得出的历史值**（如 `2025-02-29`、0 元、缺标签/缺 `assetIds`），防止新客户端打不开旧云账或旧备份。
   - **跨语言安全整数上界**：虽然 Kotlin 端金额与时间戳使用 `Long`，但电脑 Web 伴侣遵循 JS `Number.isSafeInteger`（`[-9_007_199_254_740_991L, 9_007_199_254_740_991L]`，`src/domain/sync/ledgerInput.ts:132,156`）；Android 原生写入与校验必须强制钳制在该安全区间内，严禁写出超 `2^53 - 1` 的 `Long` 导致 Web 端整包拒收。
2. **确定性 LWW 冲突裁决（`mergeLedgers`）与墓碑/键序边界**：
   - 先比 `updatedAt`（较新胜）；
   - **墓碑语义严格对齐**：现有 TS 实现用真值判断墓碑（`Boolean(row.deletedAt)`，`mergeEngine.ts:29,37,95`），会把 `deletedAt: 0` 当作未删除。因此双端新写入软删时间戳 `deletedAt` **必须为 `> 0` 的正整数毫秒时间戳（严禁写 `0`）**，且 Kotlin 合并判断与 TS 对齐为 `deletedAt != null && deletedAt > 0`；
   - `meta` 特殊平局裁决（`winsMetaTie`）：`pref:syncOptions` 同时间戳时**关闭优先**（`syncApiKeys: false` 胜 `true`）；`secret:aiKeys` 同时间戳时**清除墓碑优先**（`cleared: true` 胜密文）；
   - **同时间戳稳定内容序边界**：TS 端平局比较直接依赖 `JSON.stringify(row)` 的键插入序（`mergeEngine.ts:27`），Kotlin 端序列化与 `winsTie` 比较**必须严格按 `src/domain/types.ts` 相同的字段声明顺序输出（且省略 `undefined` 可选字段）**，并在 Phase 1 黄金测试集中包含同时间戳平局用例验证两端结果一致；
   - 攒钱存取明细（`SavingsGoal.deposits`）按明细级 `id` 与 `updatedAt`/`deletedAt` 独立合并；目标主记录需保留无明细起始余额不变量 `baseCents = currentCents - liveDepositSum(deposits)`，合并后重算 `currentCents = baseCents + liveDepositSum(mergedDeposits)`。
3. **单事务并发隔离与防串账**：拉取 → 解密 → 合并 → 写回本地在 `LedgerRepository.syncWithCloud` 中由协程 `Mutex` 串行化，并在单一 Room 写事务内通过 `isSessionStillActive`（结合 `RishiViewModel` 原子 `authSyncEpoch` 与当前 `KeystoreVault` 同步码）二次核验；若期间本机切换或退出了账号/同步码，立即放弃写回并返回 `sync_session_changed`。
4. **防复活机制**：撤销写入新的 `updatedAt`/`deletedAt` 墓碑；「云端也清」走墓碑模式，离线全清记录 `pendingCloudClearAt` 并在联网后补清早于截止时间的未见记录；自动后台同步不得污染用户撤销栈；上传剔除图片二进制但本地合并必须保留本机 `media_assets` 与 `assetIds`。
5. **客户端防卡死规范**：所有网络请求必须覆盖**响应头 + 正文流读取**全链路超时（20s–25s），`POST /api/account/login` 禁止对 5xx 自动重试（避免误累计 `failed_count` 锁号），`PUT /api/ledger` 响应必须核验合法 `ETag` 才可标记同步成功，任何异常分支必须收敛退出 `syncing` 状态。
6. **跨端黄金验收门禁与真 App UI 云同步闭环（已双端验通）**：`contracts/golden/`（含 `crypto-vectors.json`、`merge-vectors.json`、`nlp-corpus.json`、`import-samples.json`）已由 `tests/goldenContract.test.ts` 生成并纳入双端 CI；Android 原生 `core/crypto-sync/` 与 `core/parser/` 已 100% 通过字节级互操作测试，并在隔离 AVD API 35 上通过 **真 App UI ↔ 本地 Cloudflare Worker + D1** 4 步注册/同步 `v1`/登出切空/重登解密还原 `v2` 全链路实测（`AVD_UI_LOCAL_WORKER_E2E_ALL_PASSED=1`）。
