# 日拾（Rishi Ledger）

[![CI](https://github.com/arrry-07/rishi-ledger/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/arrry-07/rishi-ledger/actions/workflows/ci.yml)

把日子记下来，也把花费想明白。

日拾是一个**本地优先、端到端加密**的个人记账与日记应用。当前项目已确立以 **Android 原生旗舰应用（Kotlin + Jetpack Compose + Room SQLite）** 为核心主线，同时保留既有 **电脑端 Web 伴侣版（React + Vite + Dexie）** 与 **Cloudflare Workers + D1 零知识加密同步后端**，双端共用同一套 `RSH1`/`RSV1`/`RSA1` 加密同步协议与云端密文账本。

> **2026-12-28 架构升级说明**：原 Capacitor WebView 打包路线（`v0.2.x`）已停止功能迭代并冻结；移动端全面转向 `android-native/` 原生重写（详见 [路线图](docs/ROADMAP.md)、[工程蓝图](docs/ARCHITECTURE.md) 与 [项目现状](docs/PROJECT_STATE.md)）。

## 产品形态与三端分工

| 端 / 模块 | 定位与状态 | 技术栈 | 分发与托管 |
| --- | --- | --- | --- |
| **Android 原生 App**（`android-native/`，**v1.0.0 全量落地就绪**） | **核心主力端**（追求 120Hz 原生旗舰手感、3 秒极速记账、桌面小组件、通知自动记账与系统分享读图；暂不管 iOS） | Kotlin 2.2、Jetpack Compose、Room (SQLite) + FTS5/FTS4、Coil 3、OkHttp、Jetpack Glance、Biometric | GitHub Release 签名 APK（零费用），支持应用内强制 SHA-256 校验更新；双包变体 `dev.rishi.ledger.next` / `dev.rishi.ledger` 已就绪 |
| **电脑端 Web 伴侣版**（`src/`，当前 `v0.2.10`） | **电脑浏览器伴侣（冻结大改）**，仅做协议兼容与必要安全维护，不与移动端重复造轮子 | React 19、TypeScript、Vite、Dexie (IndexedDB)、Tailwind CSS v4 | Cloudflare Workers Static Assets 免费托管（与后端同域） |
| **零知识加密云后端**（`worker/`、`migrations/`） | **双端共用唯一后端（100% 复用）**，服务器仅存不透明密文，零冷启动 | Cloudflare Workers + D1 (SQLite) | Cloudflare 免费版（`¥0`）；未来可选绑自有域名实现手机免代理国内直连 |

## 核心设计理念与能力边界

- **视觉美学（v4 霜瓷松曜 · Alabaster & Carbon Spruce）**：对标 Apple / Google M3 Expressive / Telegram / Claude，彻底告别旧版泛黄米色调与冷蓝灰 B2B 模板感，仅保留**霜瓷浅色（`#F5F5F2` + 顶部矿雾光幕）+ 炭曜暗色（`#0C0C0E` 纯正 OLED 炭黑，跟随系统自动切换）**，砍掉「瑞士」第 3 主题与「拾宝」像素桌宠；以深岭松青/荧玉松绿为全站唯一主 CTA 点睛色，随包内嵌官方原版 **`HarmonyOS Sans SC`** 三静态字重中文体与 SIL OFL 1.1 **`Inter[opsz,wght]`** 可变光学字号数字字体（`tnum, lnum, cv05, ss01`），落地分离式双件悬浮底栏、今日开放式财务脉冲 + Bento、无格线浮块四阶矿青月历、柔和松雾焦点主卡、无边框 `16dp` 触感键盘、纯净线性图标设置分组与原生 4 档触觉反馈。详见 [界面规范](docs/DESIGN_SPEC.md) 与 [原生设计令牌](android-native/DESIGN.md)。
- **3 秒记账闭环与智能输入**：
  - 底部 `4+1` 极简架构（`今日 · 账本 · [+记一笔] · 洞察 · 我的`）；
  - 短按 `+` 直达自带四则运算的数字键盘 + 高频分类速记 Sheet，2.5 秒完成一笔；
  - 支持一段话自然语言记账/查账（本地规则兜底 + 智谱免费模型 / 自定义 OpenAI 兼容 API）、拍照/系统分享截图 AI 读图、Android 11 应用消费通知自动记账与桌面小组件一键速记。
- **隐私与零知识同步**：
  - 数据默认全留本机，不登录也能完整使用；
  - 开启账号同步后，密码慢速派生（PBKDF2 600k）与账本加密（HKDF-SHA-256 + AES-256-GCM + raw deflate）100% 在端侧完成，云端 D1 只保存密文与加密后的同步码信封（`RSA1`/`RSH1`）；
  - 照片、草稿与本机解锁锁只留本机；API Key 默认仅留本机，可选开启独立加密保险箱（`RSV1`）同步；
  - 导出的 ZIP/JSON 备份不加密，请自行妥善保管。

## 仓库目录导览

| 路径 | 职责与当前状态 |
| --- | --- |
| `android-native/` | **（已落地 v1.0.0 · 全界面视觉、交互与动效全面重构完成）** Android 原生独立 Gradle 14 模块工程（含原创 [`DESIGN.md`](android-native/DESIGN.md)、`app`、`core/*`、`feature/*`、`widget`，独立版本真源 `version.properties`） |
| `contracts/golden/` | **（已建立并验通）** 跨端 JSON 黄金测试集（加密向量、合并冲突、NLP 语料、账单与固定收支），保障 TS 与 Kotlin 字节级互操作 |
| `scripts/native-release-meta.mjs` | Android 原生发版标签与 `version.properties` 校验脚本（附 Vitest 回归） |
| `worker/`、`migrations/` | Cloudflare Workers 后端与 D1 迁移（`/api/account/*`、`/api/ledger`、`/api/ai/chat`） |
| `src/`、`tests/`、`e2e/` | 冻结态电脑端 Web 伴侣源码与测试（54 文件 / 1,355+ 单测，339+ E2E） |
| `android/` | 冻结态旧 Capacitor 8 Android 壳（保留至 Phase 3 正式版切换 `dev.rishi.ledger` 后统一移除） |
| `docs/` | 权威设计、架构、路线图、协议、部署与活体项目状态文档 |
| `AGENTS.md`、`GEMINI.md` | 项目协作红线与「重大更新收尾必同步全部相关文档」强门禁 |

## 权威文档索引

- **当前状态**：[项目活体状态（PROJECT_STATE）](docs/PROJECT_STATE.md)
- **路线与验收**：[Android 原生重写路线图与成本清单（ROADMAP）](docs/ROADMAP.md)
- **视觉与交互**：[日拾界面与体验规范（DESIGN_SPEC）](docs/DESIGN_SPEC.md)
- **技术架构**：[Android 原生工程蓝图与模块架构（ARCHITECTURE）](docs/ARCHITECTURE.md)
- **云端与协议**：[云同步后端与协议真源（backend-handoff）](docs/backend-handoff.md) · [账号与 RSA1 登录设计（login-design）](docs/login-design.md)
- **部署与发版**：[部署、国内直连与 Android Release 发版指南（deploy）](docs/deploy.md)
- **AI 与解析**：[AI 识别与读图说明（llm-local-api）](docs/llm-local-api.md) · [中文解析器边界与黄金语料（parser-issues）](docs/parser-issues.md)

## 本地运行与开发命令

### 电脑 Web 伴侣版与后端测试（Node.js 22+）

```bash
npm install
npm run dev         # 启动本地 Web 伴侣（默认 http://127.0.0.1:4173）
npm run typecheck   # TypeScript 类型检查
npm run test:sync   # 串行快检黄金契约、合并、云同步和设置同步
npm test            # 运行 Vitest 单元测试（$env:PARSER_REPORT=1 可看解析通过率）
npm run build       # 先跑 tsc -b，再构建静态前端产物至 dist/
npm run test:e2e    # 运行 Playwright 浏览器回归
```

### Android 原生端（需 JDK 21 + Android SDK 36）

```bash
cd android-native
./gradlew :core:model:test :core:crypto-sync:test :core:parser:test :core:native-sys:testDebugUnitTest :app:testNextDebugUnitTest :app:lintProdRelease
./gradlew :app:assembleNextDebug     # 构建双包共存调试版（dev.rishi.ledger.next）
./gradlew :app:assembleNextRelease   # 构建 Next 预发 Release 包（开启 R8 压缩，内嵌 HarmonyOS Sans SC + Inter 字体；配置签名环境变量后自动签名）
./gradlew :app:assembleProdRelease   # 构建正式 Prod Release 包（dev.rishi.ledger）
```

## 许可证

[MIT](LICENSE)。
