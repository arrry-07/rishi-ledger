# 日拾（rishi-ledger）项目活体状态

> **最后更新**：2026-12-29  
> **维护铁律**：本文件是项目当前进展、版本、已验/未测项与风险的单一活体真源；每次完成相对大的更新（架构/模块/UI/协议/发版/里程碑）收尾前必须同步刷新本文件。

## 1. 当前所处阶段与核心结论

- **当前阶段**：**Android 原生 `v1.0.0-next.2`（`versionCode=1000002`，`dev.rishi.ledger.next` 双包共存预发验收版；`next.1` 标签因 Ubuntu UTC 时区测试差异未建 Release，已顺延由 `next.2` 替代）已完成 Stage 2 深度设计融合重构、原创 `android-native/DESIGN.md`、`MainActivity` 生物识别锁 fail-closed 加固、真 App UI ↔ 本地 Cloudflare Worker 4 步云同步还原闭环、隔离 AVD API 35 17 屏终审、华为 Android 10 真机 3 轮视觉审计与 5,000 条硬件帧率实测、跨语言黄金契约及双轨 CI/Release，正式提交推送并发布 GitHub Pre-release 签名验收包**；正式版 `v1.0.0`（`versionCode=1000099`，`dev.rishi.ledger`）待真机日常使用与体验打磨完成后切换。
- **已拍板战略决策（2026-12-28）**：
  1. **移动端技术栈**：采用 **路线 B（Android 原生：Kotlin 2.2 + Jetpack Compose + Room SQLite + FTS5/FTS4 自适应全文检索）**，物理隔离建在 `android-native/`（14 模块）；现阶段**彻底不管 iOS**。
  2. **视觉美学**：采用 **方案 A（克制东方纸韵 · 彻底升级版）**——仅保留**宣纸浅色（`#F6F3EC`）+ 暖炭深色（`#121110`）**，**彻底砍掉「瑞士」第 3 主题**与**「拾宝」像素小兽**，全量落地 24dp 1.75dp 圆头线性 `ImageVector` 图标、淡底分类圆标、等宽双权数字与 4+1 信息架构。
  3. **电脑端 Web 伴侣**：保留现有 `src/`（`v0.2.10`）运行于 Cloudflare Workers 免费托管，作为电脑浏览器伴侣与兼容基线，**冻结大改**，仅做协议同步与必要安全维护（54/54 Vitest 1,339 项全绿）。
  4. **云同步后端与托管**：100% 复用现有 **Cloudflare Workers + D1** 与 `RSH1`/`RSV1`/`RSA1` 协议，零破坏迁移；不采纳 Google Antigravity Apps。
  5. **国内直连策略**：已支持 `BuildConfig.DEFAULT_API_ORIGIN` 注入（`RISHI_API_ORIGIN`，默认现网 `workers.dev`），后续按需绑定自有域名零改码直连。
  6. **协作与验收模式**：双包变体 `next`（`dev.rishi.ledger.next`）与 `prod`（`dev.rishi.ledger`）已全部就绪；未执行任何未授权 `git commit`/`git push`/`git tag`/公开发布。

## 2. 各端基线版本与状态总览

| 端 / 模块 | 当前版本 | 当前状态 | 备注 |
| --- | --- | --- | --- |
| **Android 原生 App（`android-native/`）** | `1.0.0-next.2`（`versionCode=1000002`） | **已发布 GitHub Pre-release · 真机日常验收中** | `dev.rishi.ledger.next` 与旧版共存；正式版 `v1.0.0`（`versionCode=1000099`）待真机体验打磨后切换 |
| **跨语言黄金契约（`contracts/golden/`）** | 4 套 JSON 向量 | **TS ↔ Kotlin 双向 100% 验通** | 覆盖 `RSH1`/`RSV1`/`RSA1`、LWW 合并、200+ NLP 语料 + 33 条通知指纹、CSV/固定收支 |
| **电脑 Web 伴侣（`src/`）** | `v0.2.10`（`master` `8a9552b`） | **线上稳定 · 冻结大改** | `npm run typecheck && npm test` 54/54 文件 1,339 通过，零回归 |
| **旧 Capacitor Android 壳（`android/`）** | `v0.2.10` | **冻结保留（过渡期）** | 供同机双包对比；待真机主力切换 `dev.rishi.ledger` 稳定后移除 |
| **Cloudflare Workers + D1（`worker/`、`migrations/`）** | 生产运行中 | **线上稳定 · 100% 复用** | 零触碰 D1 / `DB` / `SETUP_CODE` |

## 3. 本机 Android 构建工具链与本地产物实测现状（2026-12-29）

- **JDK / SDK / Gradle**：Temurin OpenJDK `21.0.13 LTS` · Android SDK（API 34–36 / build-tools `36.0.0`）· AGP `8.13.1` · Kotlin `2.2.20` · Gradle `8.14.3`（Windows 非 ASCII 路径自动重定向中间产物至同盘 ASCII 构建根目录）。
- **华为 Android 10（API 29, 1080×2400, 360dp）物理真机实测证据**：
  - 双包共存安装 `dev.rishi.ledger.next` 与同机旧版 `dev.rishi.ledger` 零冲突；
  - 捕获并彻底根治华为 API 29 SQLite 在事务内盲探 `fts5` 导致 `sqlite_master` 残留僵尸表的冷启动崩溃（改为纯只读 `PRAGMA compile_options` 探测 `ENABLE_FTS5` + 僵尸表清理自愈，全新安装冷启动 `0` 崩溃）；
  - 5,000 条流水硬件 GPU 实测滚动帧率（`nextDebug` 未开 R8）：`Total frames = 280`、`p50 = 8ms`、`p90 = 12ms`、`p95 = 13ms`、`p99 = 16ms`、`Janky = 1.43%`（4/280 帧）；
  - 完成 360dp 真机 3 轮视觉审计与定点闭环整改（3 处窄屏文案截断、浅色 `ModalBottomSheet` 暗遮罩状态栏对比度、横向全宽 Chip 滚动、洞察页标题/X 轴、吸顶日期头 100% 不透明防透字、今日 Hero 3 列均衡布局与流水行时间戳永不截断）。
- **本地验证产物（`release-dist/`，已加入 `.gitignore`）**：
  - `rishi-android-next-debug-v1.0.0.apk`（20.47 MB / 21,460,151 B，Android Debug 签名，`apksigner verify` 通过，SHA-256 `15a00c7473936683d9adc10330c7bbd0238f6f725d456ecd2ac3b9abe7cf5f35`）
  - `rishi-android-next-v1.0.0-unsigned.apk`（4.25 MB / 4,458,083 B，R8+资源压缩，SHA-256 `a99dbd1866366587b0e2cd357d05c5531467fe891c2b84e7aaee2d94b5416963`）
  - `rishi-android-v1.0.0-unsigned.apk`（4.25 MB / 4,457,891 B，R8+资源压缩，SHA-256 `d07bc650fb4d34e5b58e90c3852c300b7b4f9f128db9fcb37c5f9691e0dfb21e`）
  - `SHA256SUMS.txt`（已同步刷新）；本地未放生产 `ANDROID_KEYSTORE_*` Secrets，正式签名由 GitHub Actions `.github/workflows/release.yml` 注入 Secrets 执行。

## 4. 阶段进度与待验清单

- [x] **Step A + 冗余目录清理（2026-12-28）**：全仓权威文档重建并完成 Step A 跨厂商独审；核实零用户 ZIP 备份后清理 `.artifacts-m2-wave2/`（2 PNG）、`.artifacts-m4-ui/`（2 PNG）、`output/`（48 项旧 APK/预览图）与 3 份旧交接稿
- [x] **Phase 0–3 AI 全量工程施工与门禁闭环（2026-12-28）**：
  - 建立 `contracts/golden/` 4 套黄金契约与 `tests/goldenContract.test.ts`；
  - 完整交付 `android-native/` 14 模块（Room + FTS5/FTS4 自适应全文检索、`RSH1`/`RSV1`/`RSA1` 加密同步、中文 NLP + 直连智谱/OpenAI AI、11 应用通知自动记账、指纹锁、Glance 小组件、系统分享读图、GitHub Release 强制 SHA-256 更新安装）；
  - 升级双轨 `.github/workflows/ci.yml`、`.github/workflows/release.yml` 与 `scripts/native-release-meta.mjs`；
  - 通过隔离 AVD `cx-journal-iso35`（API 35）冷启动与浅/深双主题 6 屏视觉验收（捕获并修复 AOSP 无 FTS5 崩溃 + 4 处 P2 视觉/文案微调，AVD 已安全关闭）；
  - 通过正式跨厂商 L2 独审（`group/kimi-k3.1-pro high` 2 批全覆盖），完成 P1 并发同步串账整改（`LedgerRepository` `Mutex` + `isSessionStillActive` + `RishiViewModel` `authSyncEpoch`）及更新包强制校验和/父目录/ZIP `sha256` 加固，全部单测与 Lint（0 Error）复跑全绿。
- [x] **Stage 2 深度设计融合重构与终局验收（2026-12-29）**：
  - 精选吸收 `VoltAgent/awesome-design-md`（9 套标杆原则，零原文照搬）与本机 `no-slop-design`/`no-slop-ui` 反 AI 味纪律，升级 `core/designsystem`（语义淡底、暗色 `surfaceTopEdge` 顶边微光、`RishiSpacing`/`RishiRadius`/`RishiStroke`、`LocalReducedMotion`、`rishiPressScale` 与 6 大原语），全量改造 6 大页面与 `MainActivity`，创建原创 `android-native/DESIGN.md`；
  - 完成 `MainActivity.kt` 生物识别锁冷启动与 `onStop` **fail-closed** 安全加固（含零首帧闪烁与无系统锁屏回退二次确认）；
  - 根因修复 Android 15 浮动 `AlertDialog` `FLAG_DIM_BEHIND` 强行将浅色状态栏图标反白的问题（升级 `RishiDialogShell` 为全屏透明窗口 + 自定义 `colors.scrim`）；
  - 完整跑通隔离 AVD `cx-journal-iso35` **真 App UI ↔ 本地 Cloudflare Worker + D1 4 步云同步还原闭环**（`AVD_UI_LOCAL_WORKER_E2E_ALL_PASSED=1`：`v1` → 登出切空 → 重登解密还原 `午餐盖饭与热汤` & `¥44.50` 至 `v2`）；
  - 完成 17 屏浅/深/`1.35x` 极端大字号两轮 0k 视觉终审 **PASS（0 P0 / 0 P1）** 及零崩溃扫描（`ZERO_FATAL_CRASHES=1`）；模拟器 Debug 包软渲 5,000 条滚动实测 `p50=53ms, p90=69ms, p99=85ms`（Janky `49.64%`），AVD 已 `shutdown` 释放；
  - 完成正式跨厂商 L2 独审（Orca 受管 Codex 工人 `ctx_c34da2977198`，`group/kimi-k3.1-pro` high），核实并整改归零 **1 处 P1（深色 `brandPrimary` `#D95843` 配白字 `3.87:1` → 调整为暖朱砂 `#C84632`，实测配白字 `4.80:1 ≥ 4.5:1` WCAG AA，同步 `InsightsScreen` 海报与 `RishiBudgetWidget`）** 及 **2 处 P2（`RishiBudgetWidget` `inkTertiary` 与 `docs/DESIGN_SPEC.md` 抽屉下拉描述对齐实现）**；
  - 终版全量 Gradle 单测、`:app:lintProdRelease`（`0 errors, 8 warnings`）、Web 回归（54/54, 1,339 通过）及 `release-dist/` 3 个 APK + `SHA256SUMS.txt` + `apksigner verify` 全部刷新通过。
- [ ] **真机人工验收与正式发布（待项目主人拍板执行）**：在主力机安装 `rishi-android-next-debug-v1.0.0.apk` 验证 120Hz R8 手感、真实微信/支付宝通知与小票读图、测试账号云同步互通、小组件与生物识别锁；确认后执行 commit / push / tag 发布 GitHub Pre-release（`v1.0.0-next.1`）或正式 Release（`v1.0.0`），并在主力稳定后移除旧 `android/` 壳。

## 5. 已知风险与待决项

- **补充参考访问边界（`@guanmo_ai` X 推文）**：oEmbed 验证作者与文案为「很直观的展示了怎么去AI味」，但其附图短链在无登录态下返回 `HTTP 403`，未臆测附图内容；已结合本机 MIT 许可的 `no-slop-design` / `no-slop-ui` 完成反 AI 味精修。如后续补充截图可再针对性微调。
- **未在真机实测的硬件/外部链路**：① 真实微信/支付宝/银行消费通知格式；② 真实拍照小票/系统分享截屏 AI 读图准确率与智谱免费档 429 限流；③ 主力真机 120Hz R8 Release 包 5,000 条滚动与 4 档线性马达触觉手感；④ 生产签名 Secrets 下的 GitHub Release 正式签包与覆盖安装链路；⑤ 是否自购自定义域名绑定 Cloudflare 实现国内免代理直连。
- **签名边界**：本机 `release-dist/*-unsigned.apk` 仅供 R8 体积与打包预验，不可直接安装于未解锁签名的真机；真机直接体验请安装已 debug 签名的 `release-dist/rishi-android-next-debug-v1.0.0.apk`，或经 GitHub Release CI 签出正式包。
