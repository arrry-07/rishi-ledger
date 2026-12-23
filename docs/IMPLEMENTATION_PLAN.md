# 拾日（Folio）· 全功能工程施工方案（IMPLEMENTATION_PLAN）

> **这是早期施工方案，保留原文作对照，部分内容已和现状不同**（例如「无自建后端」）。现有功能、缺口和长期规划看 [ROADMAP.md](./ROADMAP.md)。

> 本文档定义「拾日 Folio」纯前端个人每日记账与有意义事件记录应用的完整架构、数据模型、核心算法、同步/导入协议与分阶段验收标准。视觉、交互与图表工艺必须严格遵循同目录 [DESIGN_SPEC.md](./DESIGN_SPEC.md)。

---

## 1. 产品定位与已拍板需求总览

- **形态**：纯前端本地优先（Local-First）Web 应用 + PWA，无自建后端，桌面端与移动端双端原生级体验。
- **核心闭环**：
  - **基础**：手工添加/编辑/删除收支与有意义事件，任意操作支持撤销（Undo）。
  - **核心亮点**：自然语言一段话记账/记事（**本地强规则解析兜底 + 可选配置任意 OpenAI 兼容接口增强**，解析后必出**可编辑确认卡片**再入账；支持**消费 ↔ 有意义事件双向联动**与标记「值得的花费」）；自然语言查账（精确本地聚合计算）；AI 可选润色周报/月报一句话结语。
  - **全量扩展模块（一次性纳入架构）**：
    1. 多账户余额追踪（微信 / 支付宝 / 银行卡 / 现金 + 自定义账户）与内部转账（不虚增收支）；
    2. 微信 & 支付宝账单 CSV 导入（自动编码识别、指纹幂等去重、内部转账识别、整批一键撤销）；
    3. 固定周期收支（生活费、话费、校园网、会员订阅：支持待确认纸条或自动入账）；
    4. 月度分类预算进度 + 存钱目标倒计时与划拨记录；
    5. 「那年今日」（首年自动降级展示「上月今日 / 往日随机回响」不空窗）；
    6. 杂志风周报 / 月报工坊（暖纸/炭墨双版式 + 高清 PNG 长图导出 + Markdown 复制）；
    7. 事件照片本地 WebP 压缩存储 + 标签筛选回顾时间线；
    8. 语音输入（Web Speech API 渐进增强 + 移动端原生键盘语音无障碍兼容）；
    9. 三合一跨端同步与备份（桌面端 File System Access API 本地/网盘目录直读写 + 双向增量合并 JSON/ZIP 归档 + 手机/电脑轻量分片二维码/口令互传 + 每周备份提醒）；
    10. PIN 隐私锁（Web Crypto 加盐哈希 + 切后台模糊）与内置可一键清空的 30 天演示账本开关。

---

## 2. 技术栈与依赖锁定

| 层级 | 选型 | 选型理由 |
|---|---|---|
| 构建与框架 | Vite 6 + React 19 + TypeScript 5 (`strict: true`) | 极速构建、类型严密，后续可零重构套 Tauri |
| 样式体系 | Tailwind CSS v4 + 原生 CSS Variables (`tokens.css`) | 精确落盘 `DESIGN_SPEC.md` 暖纸/炭墨 Token，无组件库“默认丑味” |
| 本地数据库 | Dexie 4 (`dexie` + `dexie-react-hooks`) | IndexedDB 响应式查询、事务原子性、版本自动迁移 |
| 动效引擎 | `motion` (Framer Motion 12+) + 原生 CSS Transitions | 布局共享指示器、可中断物理弹簧、严格遵守 Emil 动效规范 |
| 数据可视化 | 自研高精度 SVG 引擎（MonotoneX 样条 + 十字准星 + 环形图）或 `recharts` 深度去默认化 | 100% 掌控 Claude 暖纸/炭墨视觉、零第三方丑 Tooltip 与下冲 Bug |
| 图标 | `lucide-react` (`strokeWidth={1.6}`) | 全站唯一线性图标库，严禁混入 Emoji |
| 导入/压缩/同步 | `fflate`（轻量 ZIP）、`qrcode` + `html5-qrcode`（二维码互传） | 纯前端打包含照片 ZIP 与手机扫码同步 |
| PWA | `vite-plugin-pwa` (Workbox) | 离线完整可用、手机/电脑主屏幕安装 |
| 测试与验证 | `vitest` + `@testing-library/react` + Playwright/Orca 浏览器视觉验收 | 覆盖全部纯函数金融核算、解析、CSV、合并算法与真机视口 |

---

## 3. 深模块目录架构（关注点彻底解耦）

```text
my-account-app/
├── docs/
│   ├── DESIGN_SPEC.md             # 视觉/交互/图表唯一真源
│   └── IMPLEMENTATION_PLAN.md     # 本文档
├── public/
│   └── icons/                     # PWA 暖纸/陶土珊瑚矢量图标
├── src/
│   ├── styles/
│   │   ├── tokens.css             # 浅/深色 Claude Token、字体、缓动、浏览器表面定制
│   │   └── globals.css            # 排版基线、tabular-nums、@media(hover:hover)
│   ├── db/
│   │   ├── schema.ts              # Dexie 8 张表 TypeScript 接口与版本号
│   │   ├── database.ts            # FolioDB 实例、迁移脚本与种子默认分类/账户
│   │   ├── repository.ts          # 原子读写事务、软删除、Undo 快照栈、批次撤销
│   │   └── demoSeed.ts            # 30 天真实感演示账本（支持一键加载与彻底清空）
│   ├── domain/                    # 纯函数核心业务层（零 React/DOM 依赖，100% 易单测）
│   │   ├── money.ts               # 整数分运算、千分位格式化、收支净额与账户实时余额
│   │   ├── nlp/
│   │   │   ├── localParser.ts     # 本地规则解析器（中文数字/多子句/记账+事件双拆/转账）
│   │   │   ├── queryEngine.ts     # 结构化 QueryDSL 本地精确查账引擎
│   │   │   ├── aiAdapter.ts       # OpenAI 兼容接口客户端（记账增强/查账转DSL/周报润色）
│   │   │   └── types.ts           # DraftResult / QueryDSL / ParseSource 统一契约
│   │   ├── csv/
│   │   │   ├── encoding.ts        # UTF-8 BOM / GB18030 自动探测解码
│   │   │   ├── wechatParser.ts    # 微信支付账单 CSV 状态机解析器
│   │   │   ├── alipayParser.ts    # 支付宝账单 CSV 状态机解析器
│   │   │   └── deduplicator.ts    # 交易单号 / 确定性 SHA-256 指纹去重与转账识别
│   │   ├── sync/
│   │   │   ├── mergeEngine.ts     # 基于 updatedAt + deletedAt 墓碑的双向增量合并算法
│   │   │   ├── fileSystemSync.ts  # 桌面端 File System Access API 本地目录直绑读写
│   │   │   ├── archiveZip.ts      # 增量 JSON + 含照片完整 ZIP 导出/导入
│   │   │   └── qrTransfer.ts      # 轻量增量压缩分片二维码编解码与扫码合并
│   │   ├── media/
│   │   │   └── imageCompressor.ts # Canvas WebP 压缩（长边≤1600px）+ 缩略图 + SHA-256 去重
│   │   ├── recurring/
│   │   │   └── scheduler.ts       # 周期规则到期检测（日/周/月）与待确认纸条生成
│   │   ├── report/
│   │   │   ├── aggregator.ts      # 周报/月报统计指标、同比/环比、那年今日/上月今日计算
│   │   │   └── posterRenderer.ts  # 高清 PNG 杂志风长图绘制与 Markdown 生成
│   │   └── security/
│   │       └── pinLock.ts         # Web Crypto PBKDF2/SHA-256 加盐 PIN 验证
│   ├── features/                  # 按功能页面组织的 React UI 组件
│   │   ├── layout/                # AppShell、可折叠侧栏、移动端底栏、零延迟 CmdK、ToastUndo
│   │   ├── today/                 # 悬浮鹅卵石 Composer、确认草稿卡、查账卡、今日收支/事件流
│   │   ├── calendar/              # 月历热力网格、每日详情抽屉、历史补录
│   │   ├── insights/              # 炭黑锚点总览、MonotoneX 面积图、交互环形图、账户/预算/目标、周报工坊
│   │   ├── chronicle/             # 有意义的事时间线、标签/高光筛选、本地照片画廊
│   │   ├── vault/                 # 同步与备份中心、CSV 导入向导、固定收支管理、AI 设置、PIN 锁
│   │   └── lock/                  # 极简 PIN 锁屏遮罩与切后台模糊监听
│   ├── hooks/                     # useTheme、useUndoToast、useSpeechInput、useBackupReminder
│   ├── App.tsx
│   └── main.tsx
└── tests/                         # Vitest 核心纯函数单元测试套件
    ├── money.test.ts
    ├── localParser.test.ts
    ├── queryEngine.test.ts
    ├── csvParsers.test.ts
    └── mergeEngine.test.ts
```

---

## 4. 数据模型设计（Dexie 8 张表 + `schemaVersion`）

所有可变实体统一包含同步三元组：`id: string`（ULID/UUID）、`updatedAt: number`（UTC 毫秒时间戳）、`deletedAt: number | null`（软删除墓碑，同步合并时绝不丢弃删改状态）。金额一律采用 **`amountCents: number` 整数分**，彻底杜绝浮点误差。

```ts
export interface Account {
  id: string;
  name: string;
  kind: 'wechat' | 'alipay' | 'bank' | 'cash' | 'other';
  initialBalanceCents: number;
  includeInNetWorth: boolean;
  sortOrder: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface Category {
  id: string;
  name: string;
  flow: 'expense' | 'income';
  icon: string;              // Lucide 图标名
  colorToken: string;        // 映射到低饱和编辑色盘
  monthlyBudgetCents: number | null;
  sortOrder: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface Transaction {
  id: string;
  date: string;              // 'YYYY-MM-DD'
  time: string;              // 'HH:mm'
  type: 'income' | 'expense' | 'transfer';
  amountCents: number;       // 正整数分
  categoryId: string;
  accountId: string;
  targetAccountId?: string;  // 仅 transfer 必填
  note: string;
  tags: string[];
  worthy: boolean;           // 「值得的花费」高光标记
  linkedJournalId?: string;  // 与某条有意义事件双向联动
  source: 'manual' | 'nlp_local' | 'nlp_ai' | 'csv_wechat' | 'csv_alipay' | 'recurring';
  fingerprint?: string;      // 幂等去重指纹（交易单号或确定性哈希）
  importBatchId?: string;    // 归属 CSV 导入批次，支持整批撤销
  updatedAt: number;
  deletedAt: number | null;
}

export interface JournalEntry {
  id: string;
  date: string;              // 'YYYY-MM-DD'
  title: string;
  body: string;
  mood?: string;             // 可选克制中文心情词，如「平静」「充实」「松弛」
  tags: string[];
  assetIds: string[];        // 引用 assets 表压缩图片
  linkedTxIds: string[];     // 关联的收支流水 ID
  highlight: boolean;
  updatedAt: number;
  deletedAt: number | null;
}

export interface MediaAsset {
  id: string;
  sha256: string;            // 内容哈希去重
  mimeType: 'image/webp';
  blob: Blob;                // 主图（长边≤1600px, quality 0.8）
  thumbBlob: Blob;           // 列表缩略图（长边≤420px）
  width: number;
  height: number;
  sizeBytes: number;
  createdAt: number;
  deletedAt: number | null;
}

export interface RecurringRule {
  id: string;
  title: string;
  type: 'income' | 'expense';
  amountCents: number;
  categoryId: string;
  accountId: string;
  cadence: 'daily' | 'weekly' | 'monthly';
  dayOfPeriod: number;       // weekly: 1-7; monthly: 1-31（月末自动夹紧）
  autoPost: boolean;         // false=今日页弹待确认纸条（默认）; true=自动入账
  enabled: boolean;
  lastTriggeredDate: string | null;
  updatedAt: number;
  deletedAt: number | null;
}

export interface SavingsGoal {
  id: string;
  name: string;
  targetCents: number;
  currentCents: number;
  deadline: string;          // 'YYYY-MM-DD'
  linkedAccountId?: string;
  deposits: Array<{ id: string; date: string; amountCents: number; note?: string }>;
  updatedAt: number;
  deletedAt: number | null;
}

export interface AppMetaRecord {
  key: string;               // 'settings' | 'aiConfig' | 'pinAuth' | 'syncState' | 'importBatches' | 'undoStack'
  value: unknown;
  updatedAt: number;
}
```

---

## 5. 关键模块详细工程设计

### 5.1 自然语言双引擎（记账 + 记事 + 查账 + 周报润色）
1. **意图路由**：
   - 先识别**查账意图**（含疑问词/聚合词且非记账句式）→ 输出 `QueryDSL`（`{ dateRange, flow, categoryNames, accountNames, worthyOnly, aggregation: 'sum' | 'avg' | 'count' | 'compare' }`）→ 本地 TypeScript 对 Dexie 流水做 **100% 精确整数分计算**，渲染带可点击明细的答案卡。**绝不让 LLM 直接做加减法**。
   - 否则进入**记录解析**：先识别内部转账（`A 转 B 金额`），再按中文标点/换行切分子句：
     - 含金额子句（需排除「第 3 章」「2 小时」「5 公里」「大二」等非金额数字，支持简单中文数字转换）→ 提取收支类型、整数分、账户、分类与清理后的备注。
     - 纯叙述子句 → 抽为 `JournalEntry` 草稿（自动提取标签与是否高光），并默认勾选「与同句消费联动为值得的花费」。
2. **OpenAI 兼容增强适配器 (`aiAdapter.ts`)**：
   - 支持用户填写 `baseUrl`、`apiKey`、`model`，提供「连通性测试」按钮（校验 CORS 与鉴权失败，报错给出清晰可操作提示）。
   - 解析调用使用 `response_format: { type: "json_object" }` + 严格前端 Zod/类型校验；超时（8s）或网络/CORS 失败时**自动无感降级到本地规则引擎**并在确认卡顶部标明来源（`AI 增强解析` vs `本地规则兜底`）。
   - **确认入账铁律**：无论本地还是 AI 解析，均**必须先展开可编辑确认卡片**，允许修改金额、类型、分类、账户、事件标题与是否联动「值得的花费」，用户点击「确认记入」才写入 Dexie 事务并压入 Undo 栈。
   - **周报一句话结语润色**：仅把本周脱敏摘要指标与事件标题（不含账号/余额/敏感明细）发给接口生成一句克制的编辑风结语；无 Key 时自动使用本地多模板算法生成。

### 5.2 微信 & 支付宝 CSV 账单导入流水线
1. **编码自动探测**：读取 `ArrayBuffer` → 先按 UTF-8（`fatal: true`）尝试解码，失败则自动切换 `new TextDecoder('gb18030')`（彻底解决支付宝 GBK 乱码问题），剥离 UTF-8 BOM。
2. **表头动态定位**：扫描前 30 行定位真正字段头（微信含 `交易时间,交易类型,交易对方,商品,收/支,金额(元)`；支付宝含 `交易时间,交易分类,交易对方,对方账号,商品说明,收/支,金额`），忽略顶部汇总注释行与底部说明行。
3. **状态与内部转账过滤**：
   - 自动跳过「交易关闭」「已全额退款」「不计收支」等无效行；
   - 识别「零钱提现」「零钱充值」「余额宝转入/转出」「信用卡/花呗还款」为 `type: 'transfer'`，只平衡账户余额，绝不虚增月总收支。
4. **幂等去重与整批撤销**：
   - 指纹生成：`txOrderNo ? sha256(platform + txOrderNo) : sha256(date + time + amountCents + counterparty + note)`；
   - 导入前弹出预览摘要页，清晰展示「新增 N 笔 / 重复跳过 M 笔 / 识别为内部转账 K 笔」，支持手动改分类后再写入；
   - 整批流水打同一 `importBatchId`，在「保险箱 → 导入历史」中随时一键整批软删除撤销。

### 5.3 三合一跨端同步与双向增量合并
1. **合并引擎 (`mergeEngine.ts`)**：
   - 对 7 张业务表逐条按 `id` 对比：本地无则插入；两边都有则取 `updatedAt` 更大者（含 `deletedAt !== null` 软删除墓碑，确保手机删掉的记录合并到电脑后不会复活）；图片表按 `sha256` 幂等合并。
   - 任何导入合并前先在内存生成差异预览（新增/更新/删除条数）并写入一次快照，支持回退。
2. **三条通道**：
   - **桌面端本地目录直绑（File System Access API）**：用户授权选择一个本地文件夹（如 OneDrive/iCloud/坚果云同步目录），目录内采用 `ledger.json`（文本/账单）+ `assets/<sha256>.webp`（照片）分层存储；每次写操作防抖 1.5s 自动增量落盘，启动时检测文件修改时间自动拉取合并（不支持该 API 的浏览器优雅隐藏并提示使用导出/导入）。
   - **JSON / ZIP 归档备份**：轻量 JSON 仅含文本账本（几 KB–几十 KB）；完整归档用 `fflate` 打包 `ledger.json + assets/*.webp` 为 `.zip`；内置「距上次备份超 7 天」轻提醒条。
   - **手机/电脑轻量二维码互传**：支持选择「近 7 天 / 近 30 天 / 仅未同步增量」文本记录，经 deflate + Base64URL 压缩后按 1.2KB 自动分片生成可轮播二维码（及可一键复制的短同步口令）；另一端用摄像头扫码或粘贴口令即触发 `mergeEngine` 无损合并。

### 5.4 照片本地压缩与杂志风周/月报长图
- 照片选择后通过离屏 Canvas 等比缩放（主图长边 ≤ 1600px，缩略图 ≤ 420px）导出 `image/webp`（quality `0.8`），单张控制在 80–180KB，计算 SHA-256 存入 `assets` 表，避免撑爆 IndexedDB 与同步包。
- 周报/月报由 `aggregator.ts` 精确计算收支、净结余、Top 分类、环比变化、值得的花费清单与高光事件；支持「暖纸手账」与「炭墨典藏」两套杂志排版，通过 `posterRenderer.ts`（2x DPR Canvas 绘制，保证字迹锐利与离线字体不跑偏）导出高清 PNG 及复制 Markdown。

### 5.5 固定收支、语音、隐私锁、PWA 与演示数据
- **固定收支**：每次打开应用由 `scheduler.ts` 按当前本地日期扫描 `recurringRules`，生成到期项——`autoPost: false` 时在今日页顶部显示极薄暖砂提醒条（一键入账 / 本月跳过）；`autoPost: true` 时静默入账并弹可撤销 Toast。
- **语音输入**：检测 `SpeechRecognition || webkitSpeechRecognition`，可用时支持中文口语直接填入自然语言框并自动触发解析；不支持环境保留静默提示，无缝兼容手机系统输入法语音键盘。
- **PIN 隐私锁**：4–6 位 PIN 用 Web Crypto 生成随机盐 + PBKDF2 哈希存 `metaAndAudit`；支持锁定全屏遮罩、`visibilitychange` 切后台自动模糊内容；首页侧栏提供快速上锁入口。
- **演示账本开关**：提供可一键载入/一键清空的 30 天真实感大学生演示账本（含收支、内部转账、值得的花费、有意义事件、往日回响、固定收支与存钱目标），首次体验与视觉验收完成后一键清零即可正式记账。

---

## 6. 分阶段施工里程碑与验收清单

| 阶段 | 交付内容 | 完成定义（DoD） |
|---|---|---|
| **Phase 1：底座与设计系统** | Vite + React + TS + Tailwind v4 + PWA 脚手架、`tokens.css` 双主题、Dexie 8 表 + Repository + Undo 栈 + 30 天演示数据开关、可折叠侧栏 + 移动端底栏 + 零延迟 `Ctrl+K` | `tsc --noEmit` 通过；浅/深色切换丝滑；侧栏折叠与空态切换正常 |
| **Phase 2：今日手账与双引擎** | 悬浮鹅卵石 Composer、本地规则解析 + 查账引擎、OpenAI 兼容接口与降级、可编辑确认卡片、手动内联表单、消费↔事件联动与「值得的花费」、固定收支纸条、本地 WebP 照片上传、语音输入 | Vitest 单测覆盖解析/查账/金额运算全部通过；自然语言一句话双拆、入账与 5 秒 Undo 闭环顺畅 |
| **Phase 3：月历与回顾时间线** | 月历净收支热力色块 + 墨点/珊瑚点 + 每日抽屉 + 历史补录；有意义的事时间线 + 标签/高光筛选 + 照片画廊 + 那年今日/上月今日 | 任意日期补录与筛选实时响应，空态与长文本无溢出 |
| **Phase 4：高工艺图表与周报工坊** | 炭黑锚点总览卡、MonotoneX 现金流双面积曲线 + 悬停十字准星跟随 Tooltip、分段色带 + 交互环形图、本月 vs 上月双轨对比、多账户/预算/存钱目标划拨、杂志风双版式周/月报 + 高清 PNG 导出 | 曲线绝无 0 轴下冲；金额千分位对齐；PNG 导出清晰可用 |
| **Phase 5：账单导入、三合一同步与隐私锁** | 微信/支付宝 CSV（GBK/UTF-8）解析去重 + 预览向导 + 整批撤销；LWW 双向增量合并引擎；File System Access 目录直绑 + JSON/ZIP 备份 + 分片二维码/口令互传 + 7 天提醒；PIN 锁屏与切后台模糊 | CSV 与合并单测全绿；重复导入 0 重复入账；整批撤销 100% 复原 |
| **Phase 6：全端视觉与交互终验** | `vitest run` + `tsc --noEmit` + `npm run build` 全绿；桌面端（`1360×880` 浅/深色）与移动端（`390×844`）四页面浏览器真机/视口逐页走查 | 0 Console 报错、0 横向溢出、逐条满足 `DESIGN_SPEC.md` 反 AI 味红线与交互手感 |

## 7. 实际实现补充（2026-12-20）

当前实现已按本施工方案落在 `src/`，并在实际浏览器中完成桌面暖纸、桌面炭墨和 `390×844` 移动视口走查。实现中有几处经验证的延展。

- 图表采用自研 SVG MonotoneX/Fritsch-Carlson 路径，交互区域覆盖整张图，准星与 Tooltip 不依赖第三方默认样式。
- 二维码传输增加了可选 PBKDF2 派生 AES-GCM 加密口令，分片头从 `FOLIO1` 保留兼容到 `FOLIO2`，支持复制口令、轮播和接收端合并。
- 具备原生 `BarcodeDetector` 的浏览器可以直接打开相机取景框扫描分片，不支持时会保留粘贴口令路径。保险箱也支持从 JSON/ZIP 恢复并走同一套增量合并。
- 保险箱新增账户、分类月预算、存钱目标与划拨记录的就地管理。CSV 导入保存批次元数据，并可在导入历史中整批软撤销。
- 固定收支规则可以在保险箱创建、暂停、启用或删除，并由今日页按周期显示确认纸条或自动入账。洞察页的海报工坊可以在近 7 天周报与本月月报之间切换，Markdown 和 PNG 会沿用所选周期。
- 种子、清空、同步合并、导入批次撤销、固定收支、设置变更和常规实体写入都会进入 Undo 栈。
- 设计上保留暖纸/炭墨双主题、备份提醒、固定收支纸条、四项移动底栏、无阻塞抽屉和确认卡。新增的提醒条与抽屉内容使用相同 Token，不引入渐变、毛玻璃或装饰性英文 Kicker。
- AI 适配器只负责结构化请求与降级。查账仍由前端 `QueryDSL` 和 `queryEngine.ts` 精确计算，周报润色只发送脱敏指标与事件标题。
