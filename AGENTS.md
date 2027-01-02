# 日拾（rishi-ledger）项目协作与工程规则

本文件是本仓库的权威 AI 协作与工程门禁入口。所有新建对话、子代理与编码工人开工前必须先读本文件与 [`docs/PROJECT_STATE.md`](docs/PROJECT_STATE.md)。

## 1. 当前主线定位与架构红线

- **移动端主线（路线 B）**：Android 原生应用（Kotlin 2.x + Jetpack Compose + Room SQLite + FTS5），位于物理隔离的 `android-native/` 独立 Gradle 工程。现阶段**只做 Android，彻底不管 iOS**，不为未来跨端牺牲当前 Android 旗舰体验。
- **设计方向（2027-01-01 v4 旗舰重构定稿）**：「霜瓷松曜 · Alabaster & Carbon Spruce」大厂标杆视觉与信息架构体系（对标 Apple / Google M3 Expressive / Telegram / Claude）——彻底告别旧版泛黄米色调（`#F6F1E8`）与 v3 冷蓝灰模板感（`#F3F5F8`/`#3451E8`），仅保留**霜瓷浅色（`#F5F5F2`）+ 炭曜暗色（`#0C0C0E` 纯正 OLED 炭黑，默认跟随系统自动切换）**，以深岭松青/荧玉松绿为全站唯一主 CTA 点睛色，随包内嵌 `HarmonyOS Sans SC` 三静态字重与 `Inter` 可变光学字号数字字体；彻底砍掉「瑞士」第 3 主题与「拾宝」像素桌宠，彻底废弃旧版笨重剪影图标与桌面报刊折行布局。详见 [`docs/DESIGN_SPEC.md`](docs/DESIGN_SPEC.md) 与 [`android-native/DESIGN.md`](android-native/DESIGN.md)。
- **电脑 Web 伴侣版（冻结维护）**：现有 `src/` + `tests/` + `e2e/`（React 19 + Vite + Dexie）冻结大改，仅保留为电脑浏览器伴侣入口与协议兼容性对照，不再投入移动端 UI 补丁。
- **旧 Capacitor Android 壳（冻结待退场）**：现有 `android/` 目录在 Phase 0–2 冻结保留，待 Phase 3 原生正式版切换 `dev.rishi.ledger` 并验收通过后统一归档移除。
- **云端后端（100% 复用，零破坏）**：`worker/` + `migrations/` 运行于 Cloudflare Workers + D1 免费版，作为 Android 原生端与电脑 Web 伴侣端共用的零知识端到端加密后端（`RSH1`/`RSV1`/`RSA1`）。
  - **后端运维铁律**：严禁新建 D1、修改 `DB` 绑定或 `SETUP_CODE`，严禁在仓库/日志/错误信息中输出密钥、同步码、密码或明文账本，严禁开通未授权付费服务。
  - **托管结论**：不将日拾后端或 Web 主线迁往 Google Antigravity Apps（Cloud Run Starter Tier）。

## 2. 协作与验收分工

- **AI 主导**：架构拆解、编码、重构、自动化测试（单测 + 黄金契约互操作测试 + Lint/构建）与文档全量同步均由 AI 负责。
- **项目主人负责**：主力 Android 真机安装与手感验收、规划拍板、价格/预算确认（如未来是否自购自定义域名绑定 Cloudflare 实现免代理直连）。
- **双包并行验收**：Phase 0–2 使用 `next` 变体（包名 `dev.rishi.ledger.next`，应用名「日拾 Next」，带角标图标），与旧版 `dev.rishi.ledger`（`v0.2.10`）同机共存对比；Phase 3 验收通过后切换 `prod` 正式包名。

## 3. 重大更新文档收尾铁律（DoD 硬门禁）

凡完成一次**相对大的更新**（满足任一条件即触发）：
1. 架构/技术栈变更、新建或重构模块；
2. 页面信息架构、视觉规范、本地数据库 Schema、云同步/加密协议或接口变更；
3. 构建、CI/CD、签名发布、托管策略或成本边界调整；
4. 完成任一 Phase 里程碑、重要功能 PR 或准备发版。

**收尾前必须同步更新全部受影响文档，删除过时方案、消除与代码和配置的冲突；文档未对齐不得宣布完成，严禁留待以后补写。**

### 文档同步联动矩阵

| 变更类型 | 必须同步更新的文档 |
| --- | --- |
| 视觉 Token、图标、字体、信息架构、交互/动效/震动 | [`docs/DESIGN_SPEC.md`](docs/DESIGN_SPEC.md) |
| 目录结构、模块依赖、Room 表、原生能力、黄金契约、双轨 CI | [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) |
| 云同步协议（`RSH1`/`RSV1`/`RSA1`）、Worker 接口、D1 表或安全不变量 | [`docs/backend-handoff.md`](docs/backend-handoff.md)、[`docs/login-design.md`](docs/login-design.md) |
| AI 识别、读图、转发或模型配置 | [`docs/llm-local-api.md`](docs/llm-local-api.md) |
| 自然语言解析规则或黄金语料 | [`docs/parser-issues.md`](docs/parser-issues.md) |
| 构建、签名、GitHub Release、Cloudflare/域名部署、托管或成本 | [`docs/deploy.md`](docs/deploy.md)、[`README.md`](README.md) |
| 任一 Phase 推进、里程碑交付、发版或项目状态变化 | [`docs/ROADMAP.md`](docs/ROADMAP.md)、[`docs/PROJECT_STATE.md`](docs/PROJECT_STATE.md)、[`README.md`](README.md) |

每次重大更新收尾汇报中，必须显式列出「已同步更新的文档清单」；确实无需改动的文档才可略过。

## 4. 数据安全与防倒退门禁

- 金额在全端（SQLite / JSON / Worker 密文 / UI）一律采用**整数分（`Long` / `number`）**，严禁浮点累计；Kotlin 端 `Long` 金额与时间戳必须钳制在 JS 安全整数范围内（`±9_007_199_254_740_991L`），软删 `deletedAt` 必须为 `> 0` 的正整数毫秒时间戳（永不写 `0`）。
- 所有写入、合并与备份导入必须兼容既有 `LedgerSnapshot` 字段语义与旧数据放行边界（如 `2025-02-29`、0 元、缺可选字段）。
- Phase 1 起，任何加密、合并与解析逻辑变更必须通过 `contracts/golden/` 跨语言黄金契约测试。
- 涉及真实账本测试前，先提醒项目主人导出最新 ZIP 备份；Phase 0 仅用模拟数据，Phase 1 仅用独立测试账号。
