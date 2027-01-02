# 日拾 Android 原生工程蓝图与系统架构

> **生效日期**：2026-12-29  
> **定位**：定义「路线 B（Android 原生 Kotlin + Jetpack Compose + Room SQLite）」的完整工程拓扑、模块依赖边界、数据库 Schema、跨端协议互操作防线与双轨 CI/发版架构。

---

## 1. 总体系统架构（双端一云、各司其职）

```text
┌─────────────────────────────────────┐    ┌─────────────────────────────────────┐
│   Android 原生旗舰端（核心主线）      │    │   电脑端 Web 伴侣版（冻结维护）       │
│   android-native/ (v1.0.0 已落地)   │    │   src/ (v0.2.10, React + Dexie)     │
│   Kotlin 2.2 · Compose · Room/FTS   │    │   桌面大屏浏览 / 备用入口 / 协议对照  │
└─────────────────┬───────────────────┘    └──────────────────┬──────────────────┘
                  │  100% 字节级兼容协议：RSA1 / RSH1 / RSV1   │
                  │  HTTPS + Bearer Token + ETag / If-Match   │
                  └────────────────────┬──────────────────────┘
                                       ▼
                ┌──────────────────────────────────────────────┐
                │   Cloudflare Workers + D1（100% 原样复用）    │
                │   worker/ + migrations/ (免费版 · 零冷启动)   │
                │   /api/account/* · /api/ledger · /api/ai/chat│
                │   仅存不透明密文 Blob，零知识、无状态          │
                └──────────────────────────────────────────────┘
```

### 核心边界决策
1. **Android 优先、暂不管 iOS**：不为未来可能的跨平台需求引入中间渲染层或妥协 Android 原生能力（桌面小组件、通知监听、预测性返回、120Hz `WindowInsetsAnimation` 键盘联动、`VibrationEffect.Composition`）。
2. **Monorepo 物理隔离**：新原生工程建于仓库内独立根目录 `android-native/`，不依赖 Node.js / Capacitor；现有 `android/`（旧 Capacitor 壳）在 Phase 0–2 冻结保留，待 Phase 3 正式版切换 `dev.rishi.ledger` 并验收通过后统一移除。
3. **100% 复用云端后端与加密协议**：不动 D1 表结构与 Worker API；通过 `contracts/golden/` 跨语言黄金测试集保证新 Kotlin 端与旧 Web 端及历史 ZIP 备份 100% 互通。

---

## 2. 仓库与 `android-native/` 多模块拓扑

```text
my-account-app/
├── android-native/                 # 独立 Gradle Root Project（Kotlin DSL + Version Catalog，14 模块已落地）
│   ├── DESIGN.md                   # 原创 9 节结构化设计系统真源（v4「霜瓷松曜」双主题 + HarmonyOS Sans SC & Inter）
│   ├── version.properties          # Android 独立版本真源（v1.0.0 / versionCode=1000099）
│   ├── gradle/libs.versions.toml   # 全工程唯一依赖版本真源
│   ├── app/                        # 壳工程：轻量化显式 DI（RishiViewModel）、RishiAtmosphereBackdrop、分离式双件悬浮底栏+108dp 羽化遮罩、SaveableStateHolder Multi-BackStack 保活、Edge-to-Edge、ic_splash_seal 安全圆启动章、next/prod 变体、baseline-prof.txt
│   ├── core/
│   │   ├── model/                  # 纯 Kotlin 不可变领域模型（Money 安全整数运算/严格预算校验/BigInteger 比例阈值/单调看板字号 + LunarAndQuote 离线节气与每日一句/mergeDayMeta）
│   │   ├── designsystem/           # v4「霜瓷松曜」双主题语义与四阶热力色板 Tokens（含全矩阵 WCAG 机测单测）、HarmonyOS Sans SC 三字重中文字体 + Inter 可变光学字号数字字体(SIL OFL 1.1)、RishiAtmosphereBackdrop/RishiHeroCard/RollingDigitAmount/RishiActionButton/RishiEmptyState 等原语、1.75dp 矢量图标与命名贝塞尔动效 + 4 档 Haptics
│   │   ├── database/               # Room SQLite（含导出 schema 1.json）、DAO（无 SQLite SUM 溢出，改 Flow<List<Long>> 安全汇总）、FTS5/FTS4、day:<date> meta、Mutex 串行原子云同步
│   │   ├── crypto-sync/            # RSA1/RSH1/RSV1 加密、mergeLedgers（BigInteger 安全汇总）、normalizeLedger、ArchiveZip、OkHttp 同步引擎
│   │   ├── parser/                 # 中文 NLP 记账/查账、OkHttp 直连智谱/OpenAI 文本+读图、11 应用通知解析、CSV/固定收支
│   │   └── native-sys/             # NotificationListenerService、KeystoreVault、BiometricLock、AppUpdateManager（强制 SHA-256 校验安装）
│   ├── feature/
│   │   ├── today/                  # v4 开放式财务脉冲首屏（42sp Inter）+ 双栏 Bento（今日记账 / 今日一念与五相月色）+ 3 捷径胶囊 + 本周活页周刊抽屉 + 66dp 缩进内嵌分组流水 + 7 日松青动态柱
│   │   ├── quickadd/               # 30dp 圆角 3 秒速记 Sheet（AnimatedContent 4 模式）+ 无边框 16dp 触感键盘与松青主 CTA + 圆形矿物分类网格 + 1.35x 紧凑账户行 + 行内可编辑预览（防空/负金额 & 防回调竞态）
│   │   ├── ledger/                 # 两层非对称月度概览卡 + 胶囊搜索与高对比筛选 + 无格线浮块四阶矿青热力月历（1.35x 两位日期零裁切 & 居中语义双点）+ animateItem 内嵌分组流水流
│   │   ├── insights/               # 28sp 大标题 + 柔和松雾 RishiHeroCard 与 2 列 Bento + 胶囊日粒度趋势图（动态左右避让均线标）+ 矿物环图 + 绿/陶土解耦 6 月双柱 + v4 同源 Inter PNG 海报导出
│   │   ├── review/                 # 通透顶栏「拾光集」3-Tab（生活回顾时间轴末项收口 / 攒钱罐柔和松雾 RishiHeroCard + 统一松青存入弹窗 / 光学居中照片墙）+ 下滑关闭缩放灯箱 + 幂等「买到了」流
│   │   └── settings/               # 28sp 大标题 + 零彩虹方块纯净线性图标内嵌分组 + 霜瓷/炭曜双主题预览卡 + 合规字体鸣谢页脚（Inter）+ 5 个无分割线通透顶栏全屏子页（预算按 cat-transfer 精确过滤与脏态保存）
│   └── widget/                     # Jetpack Glance 桌面小组件（对齐 v4 霜瓷松曜双主题 + 松青一键速记 + 预算进度条）
├── contracts/
│   └── golden/                     # 已建立并验通：跨语言 JSON 黄金测试集（加密向量/合并冲突/NLP语料/账单与固定收支样本）
├── scripts/native-release-meta.mjs # Android 原生发版标签与 version.properties 一致性校验脚本
├── worker/ & migrations/           # 100% 保留：Cloudflare Workers + D1
├── src/ & tests/ & e2e/            # 冻结态电脑端 Web 伴侣
└── android/                        # 冻结态旧 Capacitor 壳（保留至真机主力切换稳定后移除）
```

### 模块依赖单向规则（严禁循环依赖）
- `app` → `feature/*` + `widget` + `core/*`
- `feature/*` → 仅依赖 `core/*`（**feature 之间严禁互相直接依赖**，跨页跳转统一走类型安全导航契约）
- `widget` → 仅依赖 `core/model` + `core/database` + `core/designsystem`
- `core/model` → 纯 Kotlin（零 Android Framework 依赖，可独立跑高速 JVM 单测）
- `core/crypto-sync`、`core/parser` → 仅依赖 `core/model` 与纯 JVM 标准库/OkHttp/Kotlinx Serialization（极易跑跨语言黄金测试）

---

## 3. 工具链基线、依赖选型与双包变体

### 3.1 编译与本机环境基线（已实测就绪）
- **JDK**：Temurin OpenJDK `21`（本机实测 `21.0.13 LTS`）
- **Android SDK**：`compileSdk = 36`、`targetSdk = 36`、`minSdk = 26`（Android 8.0+，原生 `java.time` 与 Adaptive Icons，零 desugaring）
- **核心工具链**：AGP `8.13.1` · Kotlin `2.2.20` · KSP `2.2.20-2.0.3` · Room `2.7.0` · Compose BOM `2025.12.00` · Gradle `8.14.3` + Version Catalog（`libs.versions.toml`）
- **Windows 非 ASCII 路径适配**：`android-native/gradle.properties` 启用 `android.overridePathCheck=true`，`android-native/build.gradle.kts` 在检测到 Windows 非 ASCII 仓库路径时自动将构建中间目录重定向至同盘 `D:\rishi-android-build`（保证 Gradle Test Worker 与 KSP 同根解析；Linux CI 保持默认 `build/`）。

### 3.2 核心库选型（零冗余抽象，只选一线成熟库）

| 能力 | 选定方案 | 说明 |
| --- | --- | --- |
| UI 与导航 | `compose-bom`、`material3`（仅借交互原语，视觉全覆写）、`navigation-compose`、`core-splashscreen` | 120Hz 原生渲染 + 预测性返回 |
| 状态与集合 | `kotlinx-coroutines-android`、`kotlinx-collections-immutable`、`lifecycle-runtime-compose` | 不可变状态杜绝 Compose 冗余重组 |
| 依赖注入 | 轻量化显式组合（`AndroidViewModel` + `RishiDatabase`/`LedgerRepository`/`KeystoreVault`） | 零反射与零额外 Hilt KSP 体积开销；随包内嵌 `HarmonyOS Sans SC` 三静态字重（~23.5 MB）与 `Inter` 可变光学字号数字字体（876 KB），Debug 包约 36.68 MB |
| 本地存储 | Room `2.7.0` + KSP + SQLite 全文索引（**纯只读 `PRAGMA compile_options` 探测 `ENABLE_FTS5`，无 FTS5 时自动建 FTS4**） | 彻底消灭全库扫表；规避部分 OEM（如华为 Android 10 API 29）SQLite 事务内盲探 `fts5` 残留僵尸表崩溃，无 FTS5 时无缝使用 FTS4（`tokenize=unicode61`） |
| 安全与加密 | `javax.crypto`（AES-256-GCM / PBKDF2）+ RFC 5869 HKDF + `Deflater/Inflater(nowrap=true)` + AndroidKeyStore + `androidx.biometric` | 零第三方重型加密库，与 WebCrypto/`fflate` 字节级互通 |
| 网络与序列化 | OkHttp 4/5 + `kotlinx-serialization-json` | 严格超时与流取消控制，彻底杜绝同步卡死 |
| 图片与文档 | Coil 3 + 系统 Photo Picker + 原生 `PdfRenderer` + 轻量 ZIP/XML 解析 | 异步降采样缓存、免敏感相册权限、原生 PDF 光栅化 |
| 小组件与性能 | Jetpack Glance `1.1.1` + `app/src/main/baseline-prof.txt`（ART Baseline Profile） | 原生桌面小组件直接读 Room SQLite；冷启动加速 |
| 自动化测试 | JUnit 5 + JUnit 4 + OkHttp MockWebServer | 覆盖跨语言黄金契约、HTTP 412/ETag/不重试、ZIP 防护与更新包安全边界 |

### 3.3 双包并行变体、版本递增与防冲突安全约束
- **`next` Flavor（Phase 0–2 主用）**：
  - `applicationId = "dev.rishi.ledger.next"`，应用名「日拾 Next」，图标带 `NEXT` 角标；
  - 可与手机上现有 `dev.rishi.ledger`（`v0.2.10`）同机并排安装、直接滑屏对比。
- **`prod` Flavor（Phase 3 正式版）**：
  - `applicationId = "dev.rishi.ledger"`，应用名「日拾」，使用仓库既有正式签名密钥。
- **独立版本号与单调 `versionCode` 规则（脱离冻结的 Web `package.json`）**：
  - `android-native/` 由独立文件 `android-native/version.properties` 管理版本号（不与冻结在 `0.2.10` 的根目录 `package.json` 强绑定，避免旧 `scripts/release-meta.mjs` 对 `v1.0.0-next.1`/`next.2`/`1.0.0` 算出相同 `versionCode = 10000` 导致无法覆盖安装）；
  - 计算公式：`major * 1_000_000 + minor * 10_000 + patch * 100 + prereleaseSeq`（`next.1` → `1000001`，`next.2` → `1000002`，正式版 `prereleaseSeq = 99` → `1000099`），确保 `next` 迭代与正式版均严格单调递增且远高于旧版 `v0.2.10`（`210`）。
- **双包安全隔离硬规**：
  1. **`FileProvider` 动态 Authority 与最小权限**：Manifest 强制使用 `android:authorities="${applicationId}.fileprovider"`（防双包共存安装时报 authority 冲突）；`file_paths.xml` 仅开放 `<cache-path name="apk_updates" path="updates/" />` 与 `<files-path name="share_exports" path="exports/" />`，**严禁复制旧 Capacitor `android/` 中暴露整个外部存储根目录的 `<external-path path="." />`**；
  2. **`NotificationListenerService` 双包防重**：双包共存验收期，同一台手机**同一时间只开启一个包的系统通知使用权**（避免旧版与 Next 同时监听同一笔支付通知并上传云端产生重复流水）；同时 Kotlin 通知解析的 `fingerprint` 算法必须与 `src/domain/autoBookkeeping/notificationParser.ts` 保持字节级一致并纳入 `contracts/golden/`；
  3. **AndroidKeyStore 隔离**：AndroidKeyStore 按应用 UID 隔离，`dev.rishi.ledger.next` 与 `dev.rishi.ledger` 天然互不冲突，无需额外前缀。
- **同步源注入（国内直连零改码切换）**：
  - `BuildConfig.DEFAULT_API_ORIGIN` 读取 Gradle/环境变量 `RISHI_API_ORIGIN`（默认 `https://rishi-ledger.hjbc59897.workers.dev`）；未来绑定自有域名后改 1 个环境变量即可切换。
- **Release 产物优化**：开启 R8 混淆与资源压缩（`isMinifyEnabled = true`, `isShrinkResources = true`）；自 2027-01-01 v4 起内嵌官方原版 `HarmonyOS Sans SC` 三字重（`Regular`/`Medium`/`Bold`）与 SIL OFL 1.1 `Inter[opsz,wght].ttf` 可变光学字号数字字体（替换旧 `Manrope`/`Newsreader`），并经 `CopyFontLicensesTask` 自动打包两份零 NUL 字体许可至 `assets/licenses/`，当前 `v1.0.0-next.3` 实测体积约 **36.01 MB（Debug）/ 20.96 MB（R8 Release）**（详见 `PROJECT_STATE.md` 实时产物校验值）。
- **生物识别锁安全模型（fail-closed）**：`MainActivity.kt` 冷启动与 `onStop` 只要持久化开关 `KEY_BIOMETRIC_ENABLED` 为 `true` 一律置 `isLocked = true`，并**彻底卸载 `RishiMainShell` 子树**，销毁恢复码等全部独立 `Dialog` / `ModalBottomSheet` 窗口，杜绝后台切回后敏感弹窗继续展示或可复制；当设备系统锁屏临时不可用时，保持锁定并经 `RishiDialogShell` 二次确认后才允许临时关闭保护。
- **金额溢出与跨端契约防护（及极值边界声明）**：全链（`RishiDatabase` `Flow<List<Long>>`、`LedgerRepository`、`MergeEngine`、`Models.kt` `exactLiveDepositSum`/`exactBaseCents`、各页净结余与海报 `netCents`、占比 `BigDecimal`）在中间态采用精确 `BigInteger` 计算，输出前仅钳制一次于 JS 安全整数域（`±9_007_199_254_740_991L` 分），杜绝 SQLite `integer overflow` 与 `Long` 回绕。**已知极值契约边界**：在 `±9_007_199_254_740_991L` 分（约 ¥90 万亿）及 Room 64 位 `INTEGER` `base_cents`（`±Long.MAX_VALUE`）范围内与 Web 伴侣版语义一致；超过安全整数域的合成极值段，Web JS `number` 自身存在 `±1` 浮点舍入且 Room v1 64 位整型列存在物理上下限，不宣称无限域逐分一致（待未来确有需求再评估文本列迁移与协议升级）。`day:<date>` meta（`observeDayMeta`/`patchDayMeta`）严格保留 Web 端 `mood = -1` 主动取消语义并再钳制单调时间戳。

---

## 4. 本地数据库设计（Room SQLite + FTS5/FTS4 自适应全文检索）

彻底摒弃旧版每次写入全库 `readAllTables()` + 全内存 `buildIndex()` 的架构债，改为 **「局部按需 SQL 查询 + Flow 增量订阅 + 同步期按事务打包快照」**：

| 表名 | 核心字段要点 | 关键索引与设计说明 |
| --- | --- | --- |
| `accounts` | `id (PK)`, `name`, `kind`, `initial_balance_cents (Long)`, `include_in_net_worth`, `sort_order`, `updated_at`, `deleted_at` | `(deleted_at, sort_order)`；金额全域一律 `Long` 整数分且强制钳制在 JS `MAX_SAFE_INTEGER`（`±9_007_199_254_740_991L`）内；软删 `deleted_at` 须 `> 0`（永不写 `0`） |
| `categories` | `id (PK)`, `name`, `flow`, `icon`, `color_token`, `monthly_budget_cents (Long?)`, `sort_order`, `updated_at`, `deleted_at` | `(flow, deleted_at, sort_order)`；保留旧字段实现云同步无损往返 |
| `transactions` | `id (PK)`, `date`, `time`, `type`, `amount_cents (Long)`, `category_id`, `account_id`, `target_account_id?`, `note`, `tags_json`, `worthy`, `linked_journal_id?`, `asset_ids_json`, `source`, `fingerprint?`, `import_batch_id?`, `updated_at`, `deleted_at` | `(deleted_at, date DESC, time DESC)`、`fingerprint`、`import_batch_id`、`linked_journal_id`；今日/月历/洞察均走 SQL 聚合 |
| `journal_entries` | `id (PK)`, `date`, `title`, `body`, `mood?`, `tags_json`, `asset_ids_json`, `linked_tx_ids_json`, `highlight`, `updated_at`, `deleted_at` | `(deleted_at, date DESC)` |
| `media_assets` | `id (PK)`, `sha256`, `mime_type`, `local_path`, `thumb_path`, `width`, `height`, `size_bytes`, `created_at`, `updated_at`, `deleted_at` | **图片二进制落应用私有文件系统（`filesDir/media/`），SQLite 仅存路径**，避免 CursorWindow 上限与内存峰值 |
| `recurring_rules` | 与既有 `RecurringRule` 100% 字段映射 | 支持到期补记、自动入账与撤销跳过 |
| `savings_goals` / `savings_deposits` | 目标主表（含 `base_cents` / `current_cents` 起始余额字段）+ 独立存取明细子表（保留明细级 `updated_at` / `deleted_at`） | 精准支撑 `mergeGoalDeposits` 增量合并；**严禁仅由 `savings_deposits` 求和推导 `currentCents`**（旧数据允许含无明细的起始余额 `baseCents = currentCents - liveDepositSum(deposits)`） |
| `ledger_meta` | `key (PK)`, `value_json`, `updated_at` | 精确同步键：`monthlyBudgetCents`、`day:YYYY-MM-DD`、`pref:look`、`pref:feedback`、`pref:shibao`、`pref:autoBook`、`pref:aiProfiles`、`pref:syncOptions`、`secret:aiKeys`（原生端对 `pref:look`/`pref:shibao` 须透明保留并原样透传，不破坏电脑 Web 伴侣） |
| `tx_fts` / `journal_fts` | SQLite 全文虚拟表（触发器自动同步；优先建 `fts5`，AOSP 无 FTS5 时自动回退 `fts4(notindexed=..., tokenize=unicode61)`） | 毫秒级中文关键字全文搜索（查询词转义 + LIKE 安全兜底） |
| `local_drafts` / `local_state` | 本机私有表与 `rishi_draft_pref` + `cacheDir` 临时草稿图缓存（**严禁进云同步与 ZIP 备份**） | `local_state` 存 `lastLedgerId`、`localEpoch`、`pendingCloudClearAt`、待确认自动记账队列；速记未提交草稿（含 `nlpPreview` 手工微调、`amountOptions`、`keepOpenForContinuous` 及 `hasReceiptImage`/`hasJournalImage`）经 `QuickAddDraftCodec` 落盘至 `SharedPreferences("rishi_draft_pref")`，未提交小票/记事原图经 `DraftImageCacheStore`（10 MB 上限 + 串行锁/Epoch 定序）落盘至应用私有 `cacheDir`，提交/清空/登出/ZIP 导入/切换空账本时全量清除 |

---

## 5. 旧资产处置与跨语言黄金契约（`contracts/golden/`，已建立并验通）

> `contracts/golden/` 已由 `tests/goldenContract.test.ts` 从现行 TS 真源导出并入库（`crypto-vectors.json`、`merge-vectors.json`、`nlp-corpus.json`、`import-samples.json`），TS（Vitest）与 Kotlin（Gradle JUnit 5）双端 100% 字节级验通，并纳入 CI 硬门禁。

| 旧资产 | 处置方式 | 验证门禁 |
| --- | --- | --- |
| `worker/` + `migrations/` + 线上 Cloudflare 实例 | **100% 原样复用** | 现有 Vitest + 生产接口冒烟保持全绿 |
| `AutoBookkeepingNotificationService.java` + `AppUpdatePlugin.java` 核心 | **迁入 `core/native-sys/` 并 Kotlin 化** | 去掉 Capacitor 桥接层，直连 Room 与 Compose |
| `src/domain/sync/`（加密/合并/校验） | **移植到 `core/crypto-sync/`** | 通过 `contracts/golden/crypto-vectors.json` 与 `merge-vectors.json` 字节级验证 |
| `src/domain/nlp/` + `autoBookkeeping/` + `report/` + `savings/` | **Phase 2 移植到 `core/parser/` 与 `feature/*`** | 通过 `contracts/golden/nlp-corpus.json`（由 `tests/parserCorpus.ts` 导出），通过率 ≥ 原 TS 版 |
| `src/domain/recurring/` + `csv/` + `import/` | **Phase 3 按需移植** | 通过 `contracts/golden/import-samples.json` 脱敏账单样本验证 |
| `src/features/` + `src/components/` + `src/styles/` + `src/db/` + `MainActivity.java` WebView 补丁 | **移动端彻底废弃重写**（旧 Web 继续作为电脑伴侣冻结留存） | 由新 `android-native/` 真机验收指标把关 |
| 浏览器同步文件夹 / 分片二维码换设备 / Vite 本机代理 | **原生 App 明确不做**（保留在电脑 Web 伴侣） | 减少设置页与维护复杂度 |

---

## 6. 双轨 CI 与发版流水线设计（已落地）

- **CI（[`.github/workflows/ci.yml`](../.github/workflows/ci.yml)）**：
  - **范围判断**由 `changes` 作业对比 Git 路径，按删除和新增两侧检查重命名。手动触发或找不到基准时跑双轨。具体路径以工作流为准，跨端契约和 CI 自身变更覆盖双轨。
  - **Web 伴侣与 Worker** 分成构建和单测、浏览器回归两项并行检查。每项在独立环境里构建，构建已包含 TypeScript 检查。
  - **Android 原生** 通过 JDK 21 和 Gradle 构建缓存运行单测、黄金契约、`:app:lintNextDebug` 与 `:app:assembleNextDebug`。正式版 Lint 仍按发布流程单独验证。
- **Release（[`.github/workflows/release.yml`](../.github/workflows/release.yml) + [`scripts/native-release-meta.mjs`](../scripts/native-release-meta.mjs)）**：
  - `v1.0.0-next.*` 标签 → 校验标签与 `android-native/version.properties` 一致 → 强制签名构建 `nextRelease`（`dev.rishi.ledger.next`）→ `apksigner verify` 验签 → 发布 GitHub Pre-release + `SHA256SUMS.txt`；
  - `v1.0.0` 及以上标签 → 强制签名构建 `prodRelease`（`dev.rishi.ledger`）→ `apksigner verify` 验签 → 发布正式 GitHub Release + `SHA256SUMS.txt`，驱动应用内自动更新。
