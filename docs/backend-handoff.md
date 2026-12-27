# 云同步后端交接文档

同步码和[账号登录](#最简登录客户端交接)均已上线，入口在「设置 → 账号和同步」。现有生产库已建 `accounts`，无需重复执行迁移。未完成的实测见[长期规划](ROADMAP.md#32-做了但没有实测)。

## 2026-12-27 跨厂商后端安全整改、登录/同步卡死根治、更新提醒与宣纸印记 UI 重构（本地待发布）

- **跨厂商独立审查与后端/同步整改（Kimi K3.1 Pro + MiniMax M4 独立双审 → DeepSeek V4.1 Flash 隔离工作树实施）**：
  - **P0-1 防跨站登录锁号 DoS（`worker/account.ts`）**：所有 `POST /api/account/*` 强制 `Content-Type: application/json`（否则 415 `unsupported_media_type`），带 `Origin` 时仅放行同源与原生白名单 `nativeOrigin()`（否则 403 `forbidden`），彻底阻断跨站 `no-cors` `text/plain` POST 锁死用户名。
  - **P1-1 根治「登录中 / 同步中」永久卡死（`cloudSync.ts` / `account.ts` / `worker/http.ts`）**：`fetchLedger()` 超时覆及响应头 + 全正文流读取并在超时时取消 reader；`account.ts` `response.text()` 增加独立 `Promise.race` 截止保护且取消 `POST /login` 502/503/504 自动重试（免重复累计 `failed_count`）；`whenReady()` 不再被启动期网络同步阻塞；`runInit()`/`doSync()`/`connectAccount()` 全分支收敛退出 `'syncing'` 且保留有效 `enabled: true`；`worker/http.ts` `readBoundedBody` 增加 30s 硬超时返回 `408 request_timeout`。
  - **P1-2 / P1-4 / P2 整改**：`deleteCloudAndDisconnect()` 发送 `If-Match: "<revision>"` 防静默覆盖他机更新；`worker/index.ts` 对失败 `X-Setup-Code` 增加按 `CF-Connecting-IP` 10 分钟 10 次内存滑动窗口限流（429 `rate_limited` + `Retry-After`）；`doSync()` PUT 强制要求合法响应 `ETag` 不再伪报已同步；`runWithRerun()` 增加连跑合并微退避；`repository.ts:updateCloudConnection()` 保护 `lastSyncedAt` 单调递增；`sync-panel.tsx` 修正退出清本机文案与同步码合并说明。
- **更新提醒与可读更新说明（`appUpdate.ts` / `releaseNotes.ts` / `ReleaseNotes.tsx` / `UpdateDrawer.tsx` / `App.tsx`）**：新增 `lastSeenVersion` 升级检测与首页 `PostUpdateDrawer`（「已更新至 vX.Y.Z」What's New，全新安装与无更新均不误弹）、12h 冷却期内缓存结果水合恢复，以及无 XSS 纯 React Markdown 解析渲染器 `<ReleaseNotes>`（彻底消除 `<pre>` 裸露 `##`/`**`/`` ` ``/`Full Changelog`）。
- **「宣纸印记 · Modern Editorial Folio」交互与 UI 重构（`looks.css` / `base.css` / `today.css` / `entry.css` / `pages.css` / `settings.css` / `composer.tsx` / `TodayPage.tsx` / `InsightsPage.tsx`）**：参考 Piggo / Actual Budget / vaul / sonner / cmdk 等 MIT 开源交互范式，建立宣纸三层阶差、把主写区第一眼还给输入（接口选择收束为底部紧贴文案微胶囊）、重塑手账报头与无重影轻盈边栏、去月历双层套娃并加朱印今日圆章、补齐今日快捷示例芯片与七天/洞察温暖空态。

## 2026-12-27 登录同步加固与三主题工艺升级（PR #45，v0.2.7–v0.2.8）

- **已合入 `master`（PR #45 合并 `45a694e` → `v0.2.7` `bf93752` → 历史 P0/P1 逐项复核补丁 `e9d497c` → `v0.2.8`）并发布正式签名 Android APK 与 Cloudflare Workers 生产部署**：
  - **账号登录与云同步全链路加固**：`account.ts` / `cloudSync.ts` / `cloudCrypto.ts` / `accountTypes.ts` 补齐 20s/25s `AbortController` 超时、`redirect:'error'` 与 HTML/404 协议门卫、`requireSubtleCrypto()` 非安全上下文显式引导、`BroadcastChannel('rishi-cloud-sync')` 跨标签自愈（模态开启时不打断）、损坏配置恢复入口与 `pendingUpload` 状态；`worker/index.ts` 对 `SETUP_CODE` 统一 `.trim()`；`vite.config.ts` 远端代理自动 `changeOrigin: true`；`scripts/dev-hot.ps1` 支持保留预设远端 `VITE_DEV_API_PROXY`。
  - **三主题（纸本 / 夜读 / 瑞士）视觉与交互工艺升级**：收口剪纸图标体系、命令面板增加 `.pal-foot` 快捷键底栏与底部留白、瑞士主题 `.looks .sample` 统一 0px 直角与锋利黑框、夜读抽屉顶边高光/底栏 `.footbar` 同色衔接与禁用按钮对比度提升、手动「逐项填」隐藏 AI 条、编辑与攒钱目标抽屉 `FootBar` 三级按钮分级与忙碌锁、报错警示红框。
  - **P0 移动端抽屉+撤销 Toast+IME 三重叠加根治与超矮横屏适配**：`base.css` 将拾宝态与 `html[data-kb-open]` 态 Toast 偏移均限定为 `body:not(:has([aria-modal='true']))`，彻底消除抽屉叠加撤销 Toast 及软键盘弹起时的 ~700px 竖直黑柱（`e2e/layers.spec.ts` 新增双重断言锁定）；`@media (max-height: 480px) and (max-width: 960px)` 下隐藏拾宝、压缩底栏并居中对齐图标文字；`ShibaoCompanion.tsx` 重叠右对齐静态数字时自动应用 `data-rest-dim="true"`（`opacity: 0.34`）。
  - **CI 作用域与 WebKit 0ms 刷新持久化修复**：`UpdateDrawer.tsx` 将 `<FootBar>` 收回 `.upd-drawer` 内恢复 `in-app-update.spec.ts`；`useLocalDraft.ts` 同标签同代次 `sessionStorage` 透写与 `localSettingsStore.ts` `stagePendingAIConfig()`（覆盖 `read-panel`、`composer` 与 `FileImportDrawer`，严格 `sourceEpoch` 守卫）根治 WebKit 0ms `reload()` IDB 竞态。
- **验证统计（`v0.2.7` + `v0.2.8` `e9d497c`）**：`npm run typecheck` 0 错；Vitest `51/51` 文件（`1314 passed | 3 skipped`）；`impeccable detect --json` `[]`；PR #45 GitHub Actions CI run `52064885636` `2/2 passed`（58s + 11m2s）；三引擎定向 E2E 全绿（含 `e9d497c` 新增抽屉+Toast+IME 断言在 Chrome/Firefox/WebKit 均 17/17 通过）；隔离 Android 15 AVD `cx-journal-iso35` 重编实测 `5/5 passed` + 11 张截图 0k 视觉复检；Cloudflare `Workers Builds: rishi-ledger` 与 GitHub Release 签名 APK 均已构建发布并通过线上接口与浏览器冒烟实测。
- **未测项**：物理安卓真机长期使用、真实支付通知自动记账与应用内更新下载安装全流程待真机覆装复核。

## 2026-12-27 Android 15 实测体验修复（PR #44，v0.2.6）

- **已合入 `master`（`d393e85` / 提交 `ecdf717`）并触发发布 `v0.2.6` 正式签名 Android APK**：
  - **P1 软键盘避让双保险**：`MainActivity.java` 通过 `OnGlobalLayoutListener` + `WindowInsetsCompat.Type.ime()` 向 WebView 派发 `rishi-native-ime` 事件，`src/App.tsx` 与 `src/styles/base.css` 结合原生 IME 事件与 `visualViewport`/`focusin` 同步切换 `html[data-kb-open]` 隐藏 `.tab` / `.tab-fade` / `.shibao-stage`。
  - **P2 覆装首启白条与旧 SW 缓存根治**：`vite.config.ts` 改为 `injectRegister: false` 并显式保留 `workbox.skipWaiting: true` 与 `clientsClaim: true`；`src/main.tsx` 仅网页/PWA 注册 `/sw.js`，安卓原生壳主动注销旧 SW 并清缓存；`MainActivity.java` 在 WebView 初始化前清理遗留 `Service Worker` 目录（不触碰 IndexedDB 与 Local Storage），自动把 v0.2.4 纸本 `#ffffff` 导航条迁回 `#faf7f2`，并在 `decorView.post` 补刷 `SplitSystemBarsDrawable` 避免首帧被 Capacitor `SystemBars.setStyle()` 覆盖。
  - **P2 拾宝右缘竖拖**：`SystemBarThemePlugin.java` / `MainActivity.java` 暴露局部 `setGestureExclusionRects`，`ShibaoCompanion.tsx` 仅对 `44dp` 拾宝按钮区域申报排除区并放宽边缘竖拖水平抖动容差，保留屏幕其余边缘系统返回手势。
  - **P3 拾宝避让图表与抽屉状态栏压暗**：`ShibaoCompanion.tsx` 未手动拖动时自动检测「最近七天」`.wk` 重叠并停靠至图表卡片上方留白；`src/lib/look.ts` 新增 `pushAndroidBarScrim(alpha, dimNav)`（`persist: false`），`Drawer`（`0.34`）、`CommandPalette`（`0.30`）、`Lightbox`（`0.90`）打开时临时压暗安卓状态栏、关闭即恢复。
- **验证统计（PR #44，`ecdf717`）**：`npm run typecheck` 0 错；Vitest `51/51` 文件（`1307 passed | 3 skipped`）；`PDF_VENDOR_CHECK_BUILD=1` `5 passed`；Chrome / Firefox / WebKit 三浏览器定向回归（`m2-craft.spec.ts` + `offline.spec.ts`）均 `11/11 passed`；Chromium 全量 E2E 通过；PR #44 GitHub Actions CI `2/2 passed`；隔离 Android 15 AVD `cx-journal-iso35` 实测覆盖旧 `#ffffff`+SW 迁移首启、今日页/抽屉软键盘避让、拾宝图表避让与 `x=1031` 右缘竖拖上移 566px、抽屉状态栏 `#a5a3a0` 无缝压暗、`font_scale=1.35` 锁定并恢复 `1.0`、夜读强停持久化与 `logcat` 零 JS/FATAL 报错。
- **未测项**：物理安卓真机（不同厂商 ROM WebView、物理声震马达、真实支付通知自动记账与应用内更新下载安装全流程）待真机覆装复核。

## 2026-12-26 迭代收口与移动端缩放修复（PR #40–#43，v0.2.3–v0.2.5）

- **已合入 `master`（`3e74bb7`）与已发布 Release**：
  - PR #40：修复 `e2e/regression.spec.ts` 断网回归偶发并同步 README/路线图。
  - PR #41（`c6618de` / `v0.2.3`）：修复 AI 文件导入、补齐自账户往来默认跳过、加入每日一句与本机设置持久化；已发布 `v0.2.3`。
  - PR #42（`3e74bb7` / `v0.2.4`）：新增应用内检查、下载、SHA-256 校验安装 APK 与主页重大更新推送；`Release Android APK` run `51897759157` 已发布 `v0.2.4`（含 `rishi-android-v0.2.4.apk`、`SHA256SUMS.txt`）。
- **已查出并修复的 `master` CI 红灯**：`3e74bb7` 的 CI run `51897648865`（337 passed / 1 failed）挂在 `e2e/regression.spec.ts:501` `waitForLoadState('networkidle')` 30s 超时（本地 100% 复现：配合 `page.clock.install()` 时 36 个请求在 60ms 内均已完成但 Blink `networkIdle` 未触发；`release.yml` 不跑 E2E 故仍发出了 `v0.2.4`）。已改为显式等待 `document.fonts.ready`、`fetch('/icons/rishi.svg')` 与图片加载落稳。
- **手机 App 体验修复（PR #43，`c330da7`，升至 `v0.2.5` 发布正式签名 APK）**：
  - 禁用页面双指/双击放大与系统字号二次缩放：`index.html` 加 `minimum-scale=1.0, maximum-scale=1.0, user-scalable=no`；`capacitor.config.ts` 配 `android.zoomEnabled: false` 与 `SystemBars.initialViewportFitValueHint: 'cover'`；`AndroidManifest.xml` `configChanges` 补 `fontScale`；`MainActivity.java` 设 `setSupportZoom(false)`、`setBuiltInZoomControls(false)`、`setDisplayZoomControls(false)`、`setTextZoom(100)` 与 `OVER_SCROLL_NEVER`；`base.css` 补 `touch-action: manipulation`、`text-size-adjust: 100%`、`overflow-x: clip` 与 `overscroll-behavior-y: none`。
  - 软键盘避让：监听 `visualViewport` + `focusin`/`focusout` 设置 `html[data-kb-open]`，窄屏弹键盘时自动隐藏 `.tab`、`.tab-fade` 与 `.shibao-stage` 并收窄底部留白。
  - 底部系统导航条色值统一对齐 `--bg`（纸本 `#faf7f2` / 夜读 `#181715` / 瑞士 `#ffffff`），安全区同时兼容 `env(safe-area-inset-*)` 与 `--safe-area-inset-*`。
  - `.head` 与 `.cal` 增加 `touch-action: pan-y`；`ShibaoCompanion.tsx` 边缘区仍拦截横向返回手势，但允许明确竖向拖动挪动拾宝位置，并在 `pointerdown` 捕获指针防止快速滑出 44px 头像后丢事件。
  - 快速刷新/强杀 App 防偏好回滚：`localSettingsStore.ts` / `settingsSync.ts` / `repository.ts` 为未落盘的同代次本机偏好镜像加 `pending` 标记与启动补写（跨代次/清库后拒绝恢复，防旧 IndexedDB 盖掉新点击），补单测 `tests/localSettingsStore.test.ts`。
  - 移动端抽屉抓手/标题防误选文字：`base.css` 为 `.drw-handle` / `.dh` 补 `user-select: none`、`ui.tsx` 抓手条阻止鼠标拖选；`tests/pdfVendor.test.ts` 同步主包体积基线至 `1_200_000`（PDF.js 仍 100% 隔离）；`e2e/m2-craft.spec.ts` / `e2e/stage2-b.spec.ts` / `e2e/motion.spec.ts` 对齐跨引擎断言与动画/撤销刷新时序。
- **本轮实测统计（PR #43，`8697e3c`）**：`npm run typecheck` 0 错；Vitest 51/51 文件（`1306 passed | 3 skipped`）；`vite build` 主包 `1,078,025 B`（`index-C1ggHujR.js`）；`PDF_VENDOR_CHECK_BUILD=1` `6/6`；`cap sync android` + 离线 Debug APK `15,171,331 B`；`e2e/regression.spec.ts:495` 3/3；Chromium 全量 E2E `339 passed`（0 failed）；Firefox 定向 6 文件 `56 passed | 2 skipped`（0 failed）；WebKit 定向 6 文件首跑 `55 passed | 2 skipped | 1 既有并发偶发（stage2-b:556）`，单跑复核 `2/2 passed`；PR #43 GitHub Actions CI run `51961391718` 全绿（`类型检查、单元测试、构建` 50s + `浏览器回归` 10m3s）。
- **已清理残留 & 未测项**：已核实无未合并代码并删除 3 处旧目录（`orca/workspaces/my-account-app/fix-ai-import`、`orca/workspaces/rishi-ledger`、`orca/scratch/rishi-ledger-pr24`）。物理安卓真机待覆装或经应用内更新 `v0.2.5` 后验证缩放锁死、系统大字号、软键盘避让、底部导航条、边缘手势、声震、真实通知自动记账与应用内更新安装全流程及 B1–B7。

## 2026-12-25 批量合入（M2/M3/M4、登录修复、多 API 同步与自动记账）

以下 6 个功能 PR 与文档 PR #39 均已通过审查与 GitHub Actions CI 全绿并合并至 `master`（[`20861a7`](https://github.com/arrry-07/rishi-ledger/commit/20861a7)），随后跟进本收口 PR 修复 `e2e/regression.spec.ts:494` 偶发并同步文档。**未升 `package.json` 版本号（仍为 `0.2.2`）、未打 Tag、未触发 `release.yml`、未改动 D1 / `DB` 绑定 / `SETUP_CODE`**。

| PR | 合入 SHA | 内容摘要 | 审查记录 |
| --- | --- | --- | --- |
| PR #33 | `036bada` | M3 离线/无 API 导入增强（8 银行 + 3 平台、商户规则、多日文本降级） | `gemini-helium high` 快审拦截 3 P1，`d5a9235` 修复合入 |
| PR #35 | `f104803` | M2 暖纸朱印视觉重塑、弹簧物理手势、声震开关与「拾宝」小兽 | `gpt-6.2-sol high` 复审拦截 P0/P1，`25418f2`/`365e2cc` 修复合入 |
| PR #34 | `25f431e` | 修复登录/注册吞错、锁定兜底、重编码长度误杀与 5xx HTML 诊断 | `gemini-4-neon high` L2 独审拦截 1 P1，`0643849` 复审 PASS；线上 `workers.dev` 4 个接口只读核验正常 |
| PR #36 | `80ee824` | M4 个人深度（UTF-8 BOM CSV 导出、年度报告与 PNG 海报、回顾高级筛选） | `gpt-6.2-sol high` 快审拦截 5 P1，`2a80446` 修复合入 |
| PR #37 | `6b9694c` | 多 API 下拉与 CRUD、账号级偏好同步、`RSV1` AES-256-GCM 独立加密 Key 保险箱（默认 `false` + 清除墓碑）、退出保留/清本机抽屉、M3 离线导入接缝（含 `9700efb` 修复两处 E2E 竞态） | 2A `gemini-4-neon high` L2 独审三轮核销；2B `gpt-6.2-sol high` + 双主题审图合批修复 `48cac8c` |
| PR #38 | `16cdc27` | Android 11 包白名单与 Keystore 密封队列通知监听、TS 解析去重与脱敏 AI 补分类、`#settings/autobook` 设置页、今日页待确认队列卡片、`cloudSync.schedule(expectedEpoch)` | 3A `gemini-4-neon high` L2 独审两轮 PASS；3B `gpt-6.2-sol high` + 双主题审图合批修复 `0681685` |
| PR #39 | `20861a7` | 文档收口：补录 PR #33–#38、`16cdc27` 串行验收与未测项 | PR CI `51713526699` 2/2 通过；主干 CI `51714919414` 全绿；`Workers Builds: rishi-ledger` 已成功 |

- **主干 `16cdc27` 本地串行验收结果**：
  - `npm run typecheck`：PASS（`tsc -b`）
  - `npm test`：PASS（47 files, 1186 passed | 3 skipped, 19.79s）
  - `npm run build`：PASS（1.99s；`dist/assets/index-BfvgdAri.js` 1,023.14 kB / gzip 353.46 kB；`dist/assets/index-BoyBSGq4.css` 305.64 kB / gzip 98.31 kB；`public/vendor/pdf-engine/` 保持独立按需静态文件：`pdf-reader.mjs`、`pdf.min.mjs`、`pdf.worker.min.mjs`）
  - `npx cap sync android`：PASS（0.152s）
  - `android/gradlew.bat :app:assembleDebug --offline --max-workers=1 --no-daemon --console=plain`：PASS（`BUILD SUCCESSFUL in 12s`，`app-debug.apk` 15,027,719 bytes；注：未指定 `:app:` 的全子工程 `assembleDebug --offline` 会因 `capacitor-cordova-android-plugins` 缺 `kotlinx-coroutines-core-jvm-1.6.4.jar` 离线缓存失败）
- **线上 `workers.dev` 只读复核（2026-12-25）**：`Workers Builds: rishi-ledger` 在 `16cdc27` 与 `20861a7` 均 `success`；`GET /` 返回 `200`（主产物 `/assets/index-BfvgdAri.js`、`index-BoyBSGq4.css` 与本地 `16cdc27` 构建一致），`/icons/rishi.svg` 与 `/vendor/pdf-engine/pdf-reader.mjs` 返回 `200`，未登录 `/api/account` 与 `/api/ledger` 返回 `401`（`no-store`），`GET /api/account/login` 返回 `405`，`GET /api/unknown` 返回 `404`（`no-store`），带 `Origin: http://localhost` 的 `OPTIONS /api/account` 返回 `204`（未带 `Origin` 返回 `405`）。
- **偶发测试修复备注**：本收口 PR 已在 `e2e/regression.spec.ts:494` 断网前补齐 `networkidle` 与 `document.images` 落稳等待，根治模拟断网期间延迟请求 `/icons/rishi.svg` 引发的 `net::ERR_INTERNET_DISCONNECTED` 偶发（此前 `master` run `51637922137` 与 PR #38 首轮曾偶现）；`e2e/composer.spec.ts:98` 与 `e2e/m4-personal-depth.spec.ts:226` 已在 `9700efb` 根治。
- **本机受限与未测项**：本机资源预检 `AvailableGiB=1.08`（`HeavyStartOK=False`），本轮跳过本地 `wrangler dev` 多端保险箱回环与 Firefox/WebKit 定向 E2E；`host-check.ps1 adb -Port 5037` 报 `Unexpected listener owner`，按护栏未触碰运行中的 `emulator-5556`。其余未测：Android 真机通知监听授权/后台唤醒/API 7–10 运行时/Keystore 跨机恢复/真实支付推送样式、B1/B2/B4/B5/B6/B7、Android 声震/系统返回/CSV 原生分享、iPhone Safari、真实线上多设备跨机 Key 保险箱轮换；邀请码 D1 表、服务端停删账号与 >2MB 照片云同步因 D1/免费额度边界暂缓。

## 2026-12-23 界面审查上线（PR #25）

[PR #25](https://github.com/arrry-07/rishi-ledger/pull/25) 将界面审查全部 13 个改动包（87 项，分三批提交 `f6704d6`、`fec081c`、`2a9a313`）合入 `master`（[`918d4be`](https://github.com/arrry-07/rishi-ledger/commit/918d4be)），同步移除已被 [ROADMAP.md](ROADMAP.md) 取代的旧 `docs/IMPLEMENTATION_PLAN.md`。本次无 D1 迁移、无 Worker 接口或云端密文格式改动。

- **CI 与自动部署**：PR #25 CI（run `51371509134`）与合并后 `master` CI（run `51373551171`）均全绿，类型检查 0 错、单测 815 通过 / 2 跳过、浏览器回归全过；`Workers Builds: rishi-ledger`（run `158725514752`）自动构建部署成功。构建移除了粗体文楷字体文件，并重导 4 张主屏 PNG 图标。
- **线上只读验证**：首页返回 200（`theme-color=#f4f0e8`，主 JS/CSS 哈希与本地产物一致），`/icons/rishi.svg` 与 `/icons/icon-192.png` 返回 200，未登录 `/api/account` 返回 401，`/api/account/login` 返回 405；临时浏览器核验无横向溢出且刷新后记账持久化正常。未实测真机、iPhone Safari、真实智谱 Key、真实摄像头扫码、真实微信/支付宝账单及真实生产账号跨设备写入同步。

## 2026-12-23 登录版上线与 CI 修复

[PR #23](https://github.com/arrry-07/rishi-ledger/pull/23) 合入路线图。[PR #24](https://github.com/arrry-07/rishi-ledger/pull/24) 将登录版和阶段 2 第一批功能合入 `master`（[`01c9d5b`](https://github.com/arrry-07/rishi-ledger/commit/01c9d5b)），随后 [`ca3e650`](https://github.com/arrry-07/rishi-ledger/commit/ca3e650) 仅修复两条浏览器测试的等待条件。

- Chrome 与 Orca 的本机账本内容不同，**两份 ZIP 均已单独备份并通过恢复比对和校验**。根据项目主人转交的 Cloudflare 后台执行报告，迁移前约 18:28（北京时间）取得 D1 Time Travel 恢复书签，随后在原库执行 [0002](../migrations/0002_create_accounts.sql)。新表的 8 个字段、主键、唯一索引及默认值均核对通过。迁移时 `accounts` 为 0 行，`ledgers` 前后均为 1 行，未更改绑定或密钥。
- **线上只读验证**覆盖今日页和「设置 → 账号和同步」。独立 Chrome 窗口能打开这两个页面，主 JS 和 CSS 与 PR #24 的本地构建产物逐字节一致。首页返回 200，`GET /api/account/login` 返回 405，未登录的 `GET /api/account` 返回 401。未用真实账本做注册、换账本或跨设备写入测试。
- 核实所有提交已合入后，**移除 10 个附属工作树和对应分支**，只留 `master`。两份账本备份、独有交接资料和复审记录均已保留，临时产物移入回收站。

[合并后首轮 CI](https://github.com/arrry-07/rishi-ledger/actions/runs/51309867431/attempts/1) 有两条浏览器用例失败，[复跑](https://github.com/arrry-07/rishi-ledger/actions/runs/51309867431/attempts/2) 时 PIN 用例仍失败。两处断言都可能在操作结束前读到旧界面上的内容。修复保留了原有业务断言。

| 用例 | 过早成立的条件 | 修复后的等待条件 |
| --- | --- | --- |
| [换账本时清除草稿](../e2e/account.spec.ts) | 确认框也显示目标用户名 | 等「立即同步」按钮出现，再核对用户名和草稿 |
| [更换和关闭隐私锁](../e2e/stage2-a.spec.ts) | 上一次输错 PIN 的提示仍在 | 等本次校验清空旧 PIN 输入框，再核对提示和新 PIN |

[修复后首次 CI](https://github.com/arrry-07/rishi-ledger/actions/runs/51317897989) 通过类型检查和构建，单测 811 通过、2 跳过，Chrome 回归 265/265 通过。没有增加重试或延长超时。该提交的 [Workers Builds 检查](https://github.com/arrry-07/rishi-ledger/runs/158533427400)也已通过，自动部署后复测上述三个 HTTP 状态码，结果一致。

## 目标

同一个人的手机和电脑打开线上网站，账目、记事、分类、账户、固定收支、攒钱目标和每日心情保持一致。只用免费额度。

当前不支持照片同步、多人共享账本或邮箱注册。网页端已支持经本站转发的[智谱识别](llm-local-api.md)。

## 现状

- 前端：React 19 + TypeScript + Vite，数据在浏览器 IndexedDB（Dexie，库名 `folio-db`）。
- 后端：Cloudflare Worker（部署入口 `worker/entry.ts`，分发在 `worker/index.ts`，账号在 `worker/account.ts`）+ D1。账本内容和账号保管的同步码都是密文，用户名、关联账本 id、核对值、时间戳和锁定状态可见。
- `src/domain/sync/mergeEngine.ts` 的 `mergeLedgers` 已能合并两份账本：按 `updatedAt` 取新，删除靠 `deletedAt` 标记，攒钱的存取明细按 id 合并。
- `src/domain/sync/archiveZip.ts` 的 `withoutSecrets` 会去掉 API Key 和 PIN，上传前必须经过它（`cloudCrypto.ts` 的 `prepareCloudSnapshot` 还会剔除本机元信息与照片二进制）。
- `src/domain/sync/cloudCrypto.ts` 与 `src/domain/sync/cloudSync.ts` 已实现 HKDF-SHA-256 派生、AES-256-GCM 加解密、412 重试与生命周期监听。
- `src/domain/sync/qrTransfer.ts` 提供二维码分片编解码，供同步码与离线互传复用。

## 已上线现状与实测证据（2026-12-20）

- **线上地址**：<https://rishi-ledger.hjbc59897.workers.dev>
- **Cloudflare Workers**：`rishi-ledger`，仅保留 `master` 分支自动部署，**非生产分支 Preview builds 已关闭**（避免 PR 分支因 `wrangler.jsonc` 无 `previews` 块触发保护性报错）。
- **Cloudflare D1**：`rishi-ledger`（`database_id`: `75a1f4a9-2fe7-4ce0-bcaa-e8d1201ffb91`，绑定 `DB`，`ledgers` 表已建）；`SETUP_CODE` Secret 已在后台配置（**绝不写入仓库或回显**）。
- **已合并 PR**：
  - PR #3（`9e3463f`）：攒钱计划与免费部署配置
  - PR #4（`20d792f`）：并发合并事务化、撤销防复活、清空双模式、自动合并跳过撤销
  - PR #5（`3cb1097`）：Worker `/api/ledger` 接口、D1 迁移、接口测试与真实 `database_id`
  - PR #6（`cb0820b`）：HKDF + AES-256-GCM 加密与 `cloudSync.ts` 客户端
  - PR #7（`1b75963`）：设置页 `#set-cloud` 界面、`App.tsx` 生命周期挂载与清空双模式弹窗
- **实测证据**：
  - `muse` 只读查 D1 确认：`row_count = 1`、`revision = 1`、`body_bytes = 733`、`updated_at = 1797768390995`（北京时间 2026-12-20 20:06:30 首次写入；未查 `body`/`id`）。
  - 电脑端内置浏览器实测：打开设置 → 云同步，点击「立即同步」发出 `GET /api/ledger` 返回 `200`（`ETag: "1"`），弹出「已同步」并将时间更新至 `20:36`；在「今日」记入 `测试同步 1元` 后约 6 秒自动防抖触发 `GET /api/ledger 200 (ETag: "1")` + `PUT /api/ledger 200 (ETag: "2")`，界面更新为 `已同步（版本 #2）`，全程零控制台报错。
- **用户反馈**：2026-12-20 用户点「立即同步」后显示了那笔支出 1 元，同步可用（用户口头反馈，未注明设备、未留截图）。`测试同步 1元` 是测试账，由用户自行删除。

## 建议方案

Cloudflare Worker + D1，和网站同一个项目、同一个域名，不需要处理跨域。服务器只存密文，看不到账目。

用**同步码**代替账号密码：

1. 第一台设备生成 32 字节随机同步码，用户抄到第二台设备（也可以扫码）。
2. 浏览器用 HKDF-SHA-256 从同步码派生两个互不相同的值：访问令牌、AES-256-GCM 密钥。
3. 服务器只收到访问令牌，库里只存它的 SHA-256。加密密钥不离开浏览器。

代价：同步码丢了，云端那份就解不开，只能从还有数据的设备重新建立。界面上要写清楚。

### 接口

请求头都带 `Authorization: Bearer <访问令牌>`。

| 接口 | 行为 |
| --- | --- |
| `GET /api/ledger` | 返回密文和 `ETag`（版本号）；没有则 404 |
| `PUT /api/ledger` 带 `If-None-Match: *` | 首次创建，另需请求头 `X-Setup-Code`，和 Worker 密钥 `SETUP_CODE` 一致才允许，防止陌生人占用额度 |
| `PUT /api/ledger` 带 `If-Match` | 版本一致才写入，返回新版本；不一致返回 412 |
| `DELETE /api/ledger` | 删除云端这一份；带 `If-Match` 时版本不一致返回 412，不带则直接删 |

缺少条件请求头返回 428，超过大小返回 413。错误信息和日志里不能出现令牌、同步码或正文。

```sql
CREATE TABLE ledgers (
  id TEXT PRIMARY KEY,        -- 访问令牌的 SHA-256
  revision INTEGER NOT NULL,
  body BLOB NOT NULL,         -- 密文
  updated_at INTEGER NOT NULL
);
```

更新用一条带条件的语句完成，不要先查再写：`UPDATE ledgers SET body=?, revision=revision+1, updated_at=? WHERE id=? AND revision=?`，影响 0 行就是 412。

D1 单行上限 2,000,000 字节（2026-12-20 查证）。先压缩再加密，上限设 1.8 MB，超了要明确告诉用户，不能悄悄停止同步。

### 同步流程

拉取 → 解密 → `mergeLedgers` → 写回本地 → 加密 → 带 `If-Match` 上传。遇到 412 就从头再来，最多 3 次。打开页面、回到前台、改动后停 5 秒时各触发一次，同一时间只跑一个。断网时照常记账，界面显示「还没同步」。

## 必须先处理的坑（已全部完成）

这些在手动备份里影响不大，自动同步后会丢数据或让数据复活，已于 PR #4–#7 处理：

1. **[已完成] 合并时的并发写入。** `repository.mergeSnapshot` 已改为在单一 Dexie 读写事务里完成（PR #4）。
2. **[已完成] 撤销会复活。** 撤销已改为写入新 `updatedAt` 或 `deletedAt` 墓碑，含攒钱存取明细（PR #4）。
3. **[已完成] 清空会复活。** `clearLedger` 支持 `local` / `tombstone` 双模式，设置页弹窗询问「只清这台」或「云端也清」（PR #4、PR #7）。
4. **[已完成] 演示数据会混进真账。** 创建前只在内存中筛掉未修改的演示内容。远端创建或接入解密成功后，在事务内重读本机，保留个人增改、图片、设置和草稿，再合并并保存配置。见 `withoutUnchangedDemo` 和 `commitCloudConnection`。
5. **[已完成] 设备时钟不准。** 响应头携带 `X-Server-Time`，客户端偏差超过 5 分钟时显示提醒（PR #5、PR #6、PR #7）。
6. **[已完成] 自动合并不应占用撤销。** 自动同步调用 `mergeSnapshot(..., { recordUndo: false })` 跳过撤销栈（PR #4、PR #6）。
7. **[已完成] 不同步图片时别丢图。** 上传前剔除 `assets` 二进制，合并保留本地图片与 `assetIds`（PR #6）。

## 分步做，每步一个 PR

1. **[已完成 · PR #4]** 修好上面第 1、2、3、6 条，补测试，不碰网络。
2. **[已完成 · PR #5]** Worker、D1 迁移和接口测试。`wrangler.jsonc` 加 `main`、`assets.binding`、`run_worker_first: ["/api/*"]` 和 `d1_databases`。
3. **[已完成 · PR #6]** 加密和同步客户端，用模拟接口测。
4. **[已完成 · PR #7]** 设置页界面：开启、输入同步码、状态、立即同步、断开、删除云端数据。
5. **[已完成]** 线上双设备实测：电脑端读写（`#1` → `#2`）、D1 只读查库、用户反馈同步后能看到测试账。

## 后续任务进展（2026-12-21）

1. **[已完成 · PR #10] 跨浏览器相机扫码**（`src/domain/sync/qrCamera.ts`）：优先用浏览器原生识别，不支持时按需加载 `qr` 库用 JS 解码；没有权限、没有相机、被占用、非 HTTPS 分别提示。
2. **[已完成 · PR #10] 「立即同步」反馈与弱 ETag**：同步中按钮禁用并显示「同步中…」，离线或连不上有明确提示，上次同步时间精确到秒；`parseRevisionEtag` 兼容 `W/"..."`，`If-Match` 仍发强格式。没有「已是最新」提示，因为 `syncNow` 分不出没有变化和刚拉到新账。
3. **[已完成 · PR #11] 图片 / 订单 / 支付截图 AI 读取与核对**：复用 `aiConfig`，只在用户点「读取图片」时发送，结果进确认卡片。细节见 [llm-local-api.md](llm-local-api.md)。
4. **[已实测 · 2026-12-21] 真实模型读图**：合成票据 24 次全对，顺带修了两处读图失败，见 [llm-local-api.md](llm-local-api.md) 的「读图实测」。
   **仍未实测**：iOS Safari 和真实摄像头扫码；真实手机截图和拍照小票的读图准确率。
5. **[已上线 · PR #14] 默认用智谱识别**：设置 → 识别方式新增「智谱」并设为默认，浏览器 → 同源 `/api/ai/chat`（Worker 与 Vite 中间件共用 `worker/aiRelay.ts`）→ 智谱。Key 存在各设备浏览器里，不进备份和同步，Cloudflare 不加新密钥。细节、限制和待实测项见 [llm-local-api.md](llm-local-api.md)。
6. **运维与协作红线**：
   - **严禁新建 D1、修改 `DB` 绑定或 `SETUP_CODE`**（Cloudflare 后台已收口，非生产分支 Preview builds 已关闭）；
   - 需要登录态的 Cloudflare 后台检查/查询，不要折腾未登录的内置浏览器，直接给清晰提示词（不含密钥、不查 `body`/`id`）由用户转交 `muse` 或 `dot` 执行；
   - **并行开发提醒**：从最新 `origin/master` 的独立工作树开新任务，不要在主仓目录里切分支或覆盖别人的改动。

## 2026-12-23 全面检查（PR #19）

没有改表结构、`DB` 绑定、`SETUP_CODE` 和依赖。每条修复都有先失败后通过的回归测试。改这些地方前先知道：

- **读入校验**（`src/domain/sync/ledgerInput.ts`）：云端、备份、二维码、同步文件夹都走 `normalizeLedger`。只拦会破坏合并或算账的内容（结构、id、时间戳、金额不是整数分）。**旧版写得出的值必须放行**，例如 2025-02-29、0 元、缺标签；拦严了会让整本云账打不开。上传前也走同一校验。
- **冲突裁决**（`mergeEngine.ts`）：先比 `updatedAt`，相同则删除优先，再按内容定序，两端结果一致。
- **连接归属**：同步的每一步都核对本机当前的同步码，断开或换码后，旧标签页和迟到的响应不能写回。
- **全部清空**：在线时先拉取再清；离线时记下 `pendingCloudClearAt`（只存本机），联网后补清此前没见过的旧账。撤销清空会一并去掉它。
- **固定收支**：流水 id 由规则和到期日确定，同一期只入账一次。`lastTriggeredDate` 记处理到哪一期，入账和跳过都算。`startDate` 是新建、重新启用或更改周期和日期那天，更早的不补。只改内容时保留漏期，旧规则沿用首次询问，见[阶段 2 接口](stage2-design.md#8-给界面用的接口)。
  - 漏掉的日子最多往回找一年，流水记在原到期日。规则选了自动入账就直接补，否则在今日页一直提醒。
  - 没有 `startDate` 的旧规则，第一次漏记先问，防止和手动记过的重复。
  - 开了云同步时，当天对过账才补；连不上时漏掉的改为询问。补记不覆盖已有流水，也不恢复删掉的。自动入账的规则，撤销等于跳过这一期。
- **账单导入**：有单号按单号去重，没有单号按秒去重，退款单独算；已删除的可以重导。
- **上限**：云端密文 1.8 MB，账本文字解压后 32 MiB，含图片的 ZIP 256 MiB。单张坏图跳过并提示张数。
- **隐私锁**：用 `BroadcastChannel` 通知其他标签页上锁，只发信号，不发 PIN。
- **离线升级**：自动接管，第二次刷新可见新版。构建不拆 JS 分片，因为旧页面会请求已下线的文件。

本地跑服务端和 D1 的命令在 [deploy.md](deploy.md)。

没有实测：真实智谱、真机（含 iOS Safari）、真实摄像头、生产环境的跨设备同步、256 MiB 的大备份。
已知边界：设备时钟差得很多时，离线清空和冲突先后可能判断不准；同步文件夹和本机数据库不能一起回滚；网站的「删除云端数据」不带版本号，点了就删；到期当天连不上云端时仍会自动入账，同一天在另一台改过或删过这笔的话，联网后以较晚写入的为准。

## 最简登录客户端交接

协议与限制见 [设计第 2 至 5 节](login-design.md)，二进制编码约定见 [实施计划](login-backend-plan.md)。使用 `src/domain/sync/account.ts` 导出的单例 `account`，它与现有页面共用 `cloudSync`。等应用现有的 `cloudSync.init()` 完成后调用，以下方法均异步。

| 调用 | 界面处理 |
| --- | --- |
| `currentUsername()` | 返回规范化用户名，未连接或账本未绑定时为 `null`。离线查询失败不能当成已退出。 |
| `register(name, password, setupCode?)` | 返回 `{username, recoveryCode}`。只有新建账本才传开启口令。成功必须展示恢复码，提醒密码和恢复码都丢失的后果。若第二步失败，先查当前用户名和同步状态，已开启的账本无需重建。 |
| `login(name, password)` | 返回 `LoginResult`。保留密码首尾空格。 |
| `resetPassword(name, recoveryCode, newPassword)` | 重设成功后接着登录，也返回 `LoginResult`。接入取消或下载失败不会撤销已完成的改密。 |
| `logout()` | 断开并返回 `CloudSyncState`，保留本机账目和归属。 |

- `LoginResult.status === 'connected'` 时显示 `username`，刷新本机快照。恢复码取现有 `cloudSync.getState().syncCode`，不要另存。
- `status === 'choice_required'` 时尚未写本机。仅当 `canMerge` 才能给出 `await result.proceed('merge')`。替换前明确提醒先导出 ZIP，包含只在本机的照片，确认后调用 `await result.proceed('replace')`。两者均返回 `LoginResult`。取消时直接丢弃结果，勿持久化回调。替换后同步刷新页面草稿和账目。
- 用 `instanceof AccountError` 及 `code` 分流，完整联合类型见同模块导出的 `AccountErrorCode`。例如 `locked` 的 `retryAfter` 是秒数，`another_ledger` 提示先退出，`connection_changed` 提示刷新，`merge_forbidden` 不允许合并。不要凭报错文本判断，也不要记录密码、恢复码或接口请求体。
- IndexedDB 的 `lastLedgerId` 记录上次连接的云端账本，断开保留，清本机删除。用账号或同步码接入已有账本时，在写事务内核对归属。切换账本或替换成功后清掉当前撤销栈，包括清空本机留下的撤销按钮。仅给本机账本新开同步时保留原撤销，清理演示数据的情况除外。

### 跨标签页的草稿隔离

同一个浏览器的标签页共享 IndexedDB。读取草稿时必须同时取得本机账本的 `localEpoch`。保存、清空、撤销、入账或编辑记录时，在写事务内比对读取时的值，避免旧页面操作另一份账本的同日草稿。清空时才获取归属会把旧内容错误地归到新账本。

回归时先在 A 页打开草稿，再用 B 页替换账本并保存同日新草稿。分别在 A 页尝试清空并撤销、继续编辑、直接入账。每次刷新 B 页后，新草稿必须仍在，旧流水不能写进来。另测先清空再换账本的顺序，见 [双页回归](../e2e/account.spec.ts) 和 [仓库事务测试](../tests/repository.test.ts)。

## 验收

- `npm run typecheck`、`npm test`、`npm run build`、`npm run test:e2e` 全过，GitHub Actions 变绿。
- 自动测试覆盖：两台设备同时新增都保留；一台改一台删取较新的；同一目标各存一笔都保留；撤销和清空不复活；412 后重试成功；断网后恢复；同步过程中新记的账不丢；密文里搜不到明文；错误令牌读不到数据。
- 已有账本无需改写。登录功能只新增 `accounts` 表，未开启同步的用户仍可在本机记账。

## 约束

- 只用 Cloudflare 免费额度，不开通付费项目。
- 不提交任何密钥，`SETUP_CODE` 由用户自己在 Cloudflare 后台填写。
- 创建 D1 数据库、填密钥、合并到 `master` 都先征得用户同意（历史授权只适用于当次操作）。合并会直接发布到线上。
- 动手前让用户先导出一份 ZIP 备份。
- 不改数据库里已有字段的含义，金额一律是整数分。

## 可以直接发给接手 AI 的提示词

```text
你来接手「日拾」记账网站的后续优化与新功能。GitHub 私有仓库 arrry-07/rishi-ledger，线上地址 https://rishi-ledger.hjbc59897.workers.dev。

先读 docs/backend-handoff.md、docs/ROADMAP.md、README.md 和相关源码。复查这次发布时，可用 python -B "$HOME/.config/magpie/agent-infra/bin/agent_state.py" recover rishi-pr24-20261223 --brief 查看本机记录。
本次收尾和测试修复见文首「2026-12-23 登录版上线与 CI 修复」。请先核对最新 origin/master、工作树和 CI，再从独立工作树开新分支，保留主仓已有改动。

按路线图中的未实测项和我指定的方向推进，一次一个 PR。

红线：严禁新建 D1、修改 DB 绑定或 SETUP_CODE，不读取或输出任何密钥/同步码，不开通付费服务；需要登录态的 Cloudflare 后台操作只给提示词让我转交 muse。完成后跑 npm run typecheck、npm test、npm run build、npm run test:e2e，推送并开 PR 等我确认合并。
```
