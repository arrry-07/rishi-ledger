# 日拾长期路线图、验收标准与成本清单

> **更新日期**：2027-01-02（同步 v4「霜瓷松曜」全量重构与 `v1.0.0-next.3` Pre-release 发版；彻底取代旧 Web M0–M4 与 Capacitor 阶段 1–4 路线图）
> 开发验证已加入同步快检与原生 CI 构建缓存。下次同轨道运行对照排队时间、构建耗时及缓存命中，验证记录见[项目状态](PROJECT_STATE.md)。不改变原生端阶段和发布门禁。
> **协作分工**：**AI 主导**架构拆解、编码、自动化测试与全量文档同步；**项目主人（arrry-07）负责**主力 Android 真机安装手感验收、阶段拍板与价格/预算确认。

---

## 1. 已拍板核心决策总表（2026-12-28 锁定）

| 事项 | 已拍板结论 |
| --- | --- |
| **移动端技术栈（路线 B）** | 放弃 Capacitor WebView 路线，采用 **Android 原生（Kotlin 2.x + Jetpack Compose + Room SQLite + FTS5）**。现阶段**完全不管 iOS**，不为未来跨端妥协 Android 旗舰体验。 |
| **视觉美学（2027-01-01 v4 定稿）** | **「霜瓷松曜 · Alabaster & Carbon Spruce」**——对标 Apple（iOS 26 开放式数字主角与纯正中性色阶）/ Google M3 Expressive（分离式双件悬浮底栏、Bento 布局、无边框触感键盘）/ Telegram（纯净线性图标内嵌分组）/ Claude（微暖中性底与低疲劳暖墨），彻底告别泛黄米色调（`#F6F1E8`）与 v3 冷蓝灰 B2B 模板感；仅保留**霜瓷浅色（`#F5F5F2`）+ 炭曜暗色（`#0C0C0E` 纯 OLED 炭黑，默认跟随系统自动切换）**，依然零「瑞士」第 3 主题与「拾宝」像素小兽，随包内嵌合规 `HarmonyOS Sans SC` 三静态字重 + SIL OFL 1.1 `Inter[opsz,wght]` 可变光学字号数字字体，全站统一深岭松青/荧玉松绿主 CTA 与 `4+1` 分离导航架构。 |
| **新工程位置** | 当前仓库 `my-account-app` 根目录新建物理隔离的 `android-native/` 独立 Gradle 工程（Monorepo 共仓），共享文档、`contracts/golden/` 黄金契约与 GitHub Release 签名发布通道。 |
| **电脑端 Web 伴侣** | 保留现有 `src/`（`v0.2.10`）作为电脑端浏览器伴侣与协议基线，**冻结大改**，仅做协议兼容与必要安全维护。 |
| **云端后端与托管** | **100% 复用**现有 Cloudflare Workers + D1 免费版与 `RSH1`/`RSV1`/`RSA1` 零知识协议；经实查评估，**不将日拾后端或 Web 主线迁往 Google Antigravity Apps（Cloud Run Starter Tier）**。 |
| **国内直连策略** | 架构立即可配置自定义同步域名（`RISHI_API_ORIGIN`）；Phase 0–1 保持 **¥0**（沿用 `workers.dev`），Phase 2 主力日用时按需由项目主人自购便宜域名免费绑定到现有 Cloudflare Worker 实现免代理直连。 |
| **验收过渡方式** | Phase 0–2 使用双包变体 `dev.rishi.ledger.next`（「日拾 Next」+ 角标图标），与旧版 `v0.2.10`（`dev.rishi.ledger`）同机共存对比；Phase 3 验收稳定后再切换正式包名并移除旧 `android/` 壳。 |
| **文档同步工作流** | 每次完成相对大的更新后，收尾前**必须同步更新全部受影响文档**并清理过时冲突，已写入全局规则与仓内 `AGENTS.md` 强门禁。 |

---

## 2. 分阶段实施计划与真机验收清单（Phase 0 → Phase 3）

> **推进节奏**：先出可装真机的垂直体验原型一票否决手感（Phase 0）→ 再打通云同步与跨语言黄金契约（Phase 1）→ 再落齐高频主链路达到主力替代（Phase 2）→ 最后按需补齐低频能力并切正式包名（Phase 3）。

### Phase 0：视觉与手感垂直原型（**AI 工程与 API 35 AVD 视觉验收已完成** · 待真机手感复核）
- **AI 交付物（已全部落盘并验通）**：
  - 搭建 `android-native/` 14 模块独立 Gradle 工程（含 `app/src/main/baseline-prof.txt`）；
  - 落地 `core/designsystem/`（霜瓷浅 `#F5F5F2` / 炭曜暗 `#0C0C0E` 双主题与顶部矿雾光幕、内嵌 `HarmonyOS Sans SC` 三字重中文体 + `Inter` 可变光学字号数字字体、柔和松雾 `RishiHeroCard`、农历与东方五相月色、24dp 1.75dp 圆头 `ImageVector` 图标、双权等宽数字、弹簧物理与 4 档触觉）；
  - 交付完整「今日（开放式财务脉冲 + 双栏 Bento）」「3 秒速记 Sheet（无边框 16dp 触感键盘）」「账本（无格线浮块四阶矿青热力月历 + 5,000 条流畅度压测与空账本一键切换）」，并通过 2027-01-01 v4「霜瓷松曜」两轮隔离 AVD API 35 36 屏浅/深/`1.35x` 实屏视觉验收、`visual-diff` v3 vs v4 与 R1 vs R2 对照拼盘、真 App UI ↔ 本地 Cloudflare Worker 4 步云同步还原闭环（`AVD_UI_LOCAL_WORKER_E2E_ALL_PASSED=1`）及多轮跨厂商 `l2-review` 闭环；
  - 输出双包变体 `dev.rishi.ledger.next` / `dev.rishi.ledger` 与双轨 `.github/workflows/ci.yml`。
- **项目主人真机验收标准（全部直接体感可判）**：
  - [ ] **第一眼彻底去网页感**：浅/深双主题下，图标锐利度、留白呼吸感、主次层级与数字对齐明显优于旧版 `v0.2.10`；
  - [ ] **冷启动速度**：杀后台重开 `< 0.4 秒` 直达首页，零白屏/加载转圈；
  - [ ] **120Hz 滚动与手势**：5,000 条账单大力甩动稳帧跟手；账目右滑标星/左滑删除、月历下拉折叠、左右跟手翻月零卡顿冲突；
  - [ ] **3 秒速记闭环与键盘跟手**：点 `+` 弹 Sheet，分类+金额 **≤ 3 秒**完成；切备注时系统键盘逐帧跟手不跳闪，返回键先收键盘再关 Sheet；
  - [ ] **原生返回与保活**：Android 14/15 边缘侧滑具原生预测性返回动画；切 Tab 后原页面滚动位置与筛选态纹丝不动；
  - [ ] **触觉震动**：键盘轻拨、滑过阈值、记账落笔、删除四档震动细腻克制。
  - *（本阶段不满意就地打回重调，绝不带着瑕疵进入 Phase 1。）*

### Phase 1：数据底座 + E2EE 云同步闭环（**AI 工程与黄金契约 100% 验通** · 待真机测试账号实联）
- **AI 交付物（已全部落盘并验通）**：
  - 落地 `core/database/`（Room 10 张实体表 + FTS5 优先 / AOSP FTS4 自动回退全文检索 + 私有文件系统媒体管理 + `Mutex` 串行 & `authSyncEpoch` 防串账单事务同步）；
  - 导出 `contracts/golden/`（`crypto-vectors.json` + `merge-vectors.json`），在 `core/crypto-sync/` 实现并 100% 验通字节级兼容的 `RSA1`/`RSH1`/`RSV1`、`MergeEngine`、`LedgerNormalize`、`ArchiveZip` 与 `CloudSyncHttpClient`（含 `MockWebServer` 412/ETag/登录 5xx 不重试单测）。
- **项目主人真机验收标准（使用独立测试账号，绝不先碰真账）**：
  - [ ] 测试账号在手机新 App 记一笔 → 电脑现有 Web 伴侣 5 秒内准确同步出现（金额/分类/备注分毫不差）；
  - [ ] 电脑 Web 伴侣修改或删除一笔 → 手机新 App 切回前台静默同步更新；
  - [ ] 手机开飞行模式断网记 3 笔，恢复网络后自动补传零丢失；
  - [ ] 将现有真实账本导出的 ZIP 备份在离线模式导入新 App，核对账目笔数、收支总额、照片与记事 100% 一致。

### Phase 2：高频主链路全量落地（**AI 工程与黄金语料 100% 验通** · 待真机通知/小票/小组件实测）
- **AI 交付物（已全部落盘并验通）**：
  - 导出 `contracts/golden/nlp-corpus.json`（200+ 中文 NLP 语料 + 24 正/9 负支付通知 FNV-1a 指纹），`core/parser/` 100% 验通；实现 OkHttp 直连智谱（`open.bigmodel.cn`）/自定义 OpenAI 文本与读图；
  - 完成全量高频功能页：`feature/{today,quickadd,ledger,insights,review,settings}`（含 Canvas 交互图表 + PNG 海报导出 + 照片缩放灯箱 + 攒钱目标 + 5 大精简设置分组）；
  - 落地原生能力：`AutoBookkeepingNotificationService`（11 应用消费通知）、`BiometricLockManager`、`RishiBudgetWidget`（Jetpack Glance 桌面小组件）、系统分享图片直达读图、`AppUpdateManager`（仅 GitHub HTTPS + 强制 SHA-256 校验 + `${applicationId}.fileprovider` 最小权限安装）。
- **项目主人真机验收标准（正式账本先导出 ZIP 双备份后再接入试跑）**：
  - [ ] 真实微信/支付宝支付后，首页收件箱出现自动记账卡片，右滑 1 秒入账；
  - [ ] 微信/支付宝账单页点系统「分享 → 日拾 Next」直达 AI 读图核对；
  - [ ] 桌面添加小组件，查看今日预算并一键直达 3 秒速记；
  - [ ] 真实小票拍照与复杂口语（如「午饭 28.5 微信，打车 16 支付宝，心情很好」）识别与核对流畅；
  - [ ] 大图捏合缩放/下拉缩回原位自然，月报 PNG 海报清晰；
  - [ ] 切后台指纹解锁回 App，未提交草稿完整保留；
  - [ ] 确认是否购买自有域名绑定 Cloudflare 实现手机免代理国内直连。

### Phase 3：低频功能补齐 + 正式包切换退场（**AI 工程与发版流水线已就绪** · 待主力稳定后正式发版并移除旧 `android/`）
- **AI 交付物（已全部落盘并验通）**：
  - 导出 `contracts/golden/import-samples.json`，补齐固定收支调度、自定义分类与账户、微信/支付宝 CSV 导入与 UTF-8 BOM 导出、30 天最近删除回收站；
  - 落地 `android-native/version.properties`（当前预发 `1.0.0-next.3` / `versionCode=1000003`，正式版 `v1.0.0` / `versionCode=1000099`）、`scripts/native-release-meta.mjs` 与 `.github/workflows/release.yml`（支持 `v1.0.0-next.*` Pre-release 与 `v1.0.0` 正式 Release）；
  - 冻结保留旧 Capacitor `android/` 壳，待项目主人真机主力验收稳定并确认发版后再归档移除。
- **项目主人真机验收标准**：
  - [ ] 导入真实微信/支付宝账单，核对去重、改分类与整批撤销准确；
  - [ ] 实测 GitHub Release 应用内下载 → SHA-256 校验 → 正式包覆盖安装升级全流程。

---

## 2.1 后续体验打磨规划：v1.0.x 动效与微交互精修（待真机主力稳定后排期）

> **来源归档**：整理自 `D:/codex/参考仓库/UI/motion-libraries-reference.md`（8 个开源 UI 动效库筛选结论，仅提取交互机制，**100% 用 Jetpack Compose 原生 API 实现，零引入 JS/React 依赖**）。\
> **红线约束**：所有新增动效必须接入 `LocalReducedMotion`（减弱动效下直接 `snap()`），严禁拖慢 120Hz 滚动帧率或阻塞 3 秒速记输入；日常页面零 `stagger`、零动态底图。

| 优先级 | 能力项（参考来源） | Compose 原生实现要点 | 状态与落点 |
| --- | --- | --- | --- |
| **P1** | **贝塞尔缓动令牌补齐**（`Bézier Easing`） | 在 `RishiMotion` 补充 `StandardPaper` / `EmphasizedDecel` / `ExitAccel` / `DrawerEase` 与 `FAST/STANDARD/EXIT/EMPHASIZED` 时长及 `expandEnter/Exit`、`dialogEnter/Exit` | **已落地**（`RishiMotionAndHaptics.kt` 及全页面统一接入 `LocalReducedMotion`） |
| **P1** | **逐位滚动金额**（`NumberFlow`） | 基于 `DualWeightAmount` + `Inter`（`tnum, lnum, cv05, ss01`）新增 `RollingDigitAmount`（符号/逗号/小数点锁宽静止，仅变动数字位纵滚，超长与减弱动效自动退回） | **已落地**（今日开放式财务脉冲、账本非对称概览、洞察主卡/Bento、攒钱总计卡；速记键盘实时输入禁滚） |
| **P1** | **列表平滑让位与灯箱手势退场**（`Motion`） | 账本/回顾/攒钱罐/回收站补 `Modifier.animateItem()` 与 `animateContentSize`；看图灯箱补垂直下滑缩放+背景渐隐关闭（缩略图→全屏 `SharedTransitionLayout` 留作可选进阶） | **已落地主体**（列表让位与灯箱下滑退场已完成；缩略图共享元素待按需排期） |
| **P2** | **异步按钮三态锁宽与开关回弹**（`Animate UI`） | `RishiSwitch` 增加 `48dp` 热区与按压滑块拉伸；新增 `RishiActionButton` 统一 `IDLE / LOADING / SUCCESS` 锁宽防重入 | **已落地**（云同步、账号登录、AI 测连、拍小票读图、记事保存、洞察海报导出） |
| **P2** | **复制态与进度条微交互**（`Magic UI`） | 新增 `RishiCopyButton`（复制图标→对勾平滑切换 + 1.8s 复原 + `KEY_TAP`）；预算与攒钱条跨 75% / 100% 阈值平滑色阶过渡 | **已落地**（云同步恢复码复制、今日与洞察预算条、攒钱进度条） |
| **P2（按需）** | **管理页长按拖拽排序**（`dnd kit`） | 纯 Compose `pointerInput` 实现长按拖起、相邻项提前让位、松手落位与 `THRESHOLD` 轻震（无重型第三方库） | **待按需排期**（仅限分类/账户与攒钱目标排序；严禁用于日常流水行） |
| **暂缓 / 实验** | **悬浮栏实时玻璃折射**（`Liquid Glass React`） | 现行采用 98% 高不透度分离式悬浮双件底栏 + `108dp` 丝滑底部羽化遮罩（彻底杜绝透字重影与狭缝残字）；若主力真机仍有余量再评估 API 33+ AGSL 微折射 | **暂缓**（仅限小面积悬浮底栏，严禁上正文卡片） |
| **明确不做** | **动态底图 / 逐字入场 / 营销流光**（`React Bits` / `Magic UI` 部分特效） | 违背「霜瓷松曜」克制秩序与「高频工具零延迟」铁律 | **明确不做**（零入场 stagger、零粒子/流星雨/跑马灯） |

---

## 3. 完整价格与成本清单（已核实免费边界 / 潜在自选付费）

| 项目 | 费用状态 | 已核实额度与边界 | 说明 |
| --- | --- | --- | --- |
| **Cloudflare Workers + D1（后端 + 电脑 Web 伴侣）** | **免费（¥0）** | 静态资源不限量；Worker 10 万次/日；D1 500 万行读/日、10 万行写/日、5 GB 存储、7 天 Time Travel 恢复；3,000 分钟构建/月；免绑卡 | 个人及少量用户用量远低于免费上限 1% |
| **GitHub Actions + Release（Android 构包与分发）** | **免费（¥0）** | 私有仓免费 Actions 额度 + Release 托管自签名 APK 免费 | 复用现有 `arrry-07/rishi-ledger` 签名发布链路 |
| **默认 AI 模型（智谱免费档）** | **免费（¥0）** | `glm-4.7-flash` / `glm-4.6v-flash`（免费并发受限，限流自动降级本地规则）；具体额度以智谱开放平台实时政策为准 | 无 Key 或断网时 100% 走本地规则，无强制费用 |
| **自有自定义域名（可选，国内免代理直连同步）** | **潜在自选付费** | 约几十元人民币/年（按后缀与注册商实时定价）；Cloudflare DNS 与 Worker 绑定本身 **¥0** | Phase 0–1 不花钱；Phase 2 主力日用时由你拍板是否购买 |
| **商用大模型 API（可选）** | **按需自选（¥0 起）** | 如需更强视觉/文字模型，可自填 DeepSeek 等 OpenAI 兼容 Key 按 Token 付费 | 完全可选，默认 ¥0 |
| **Google Play 上架费** | **当前不需要（¥0）** | 自用走 GitHub Release 装 APK 免费；仅未来决定上架 Play 商店时需支付官方一次性注册费 | 现阶段无需考虑 |
| **Google Antigravity Apps（Cloud Run Starter Tier）** | **已评估不采用** | 依赖个人 Google AI Pro/Ultra 订阅、最多 10 应用共享、单实例空闲休眠冷启动、**免费档不支持自定义域名**、超额暂停；精确月度 CPU/请求上限待官方进一步实测 | 不如现有 Cloudflare 免费版稳定灵活，不纳入日拾主线 |

---

## 4. 明确不做清单（保持旗舰纯净度，防止范围蔓延）

- 现阶段不做 iOS 客户端（如需 iPhone 偶发查看，直接使用电脑/手机浏览器访问现有 Web 伴侣版）；
- 原生端不做「瑞士」第 3 主题、不做多强调色下标切换、不做「拾宝」像素桌宠；
- 原生端不做浏览器专属的「同步文件夹」、不做「分片二维码换设备」、不做「本机 Ollama/Magpie Vite 代理」（均保留在冻结态电脑 Web 伴侣）；
- 暂不做「对外开放给陌生人」的邀请码管理后台与 >2MB 照片云同步（维持 Cloudflare 免费额度与单人极简架构）。
