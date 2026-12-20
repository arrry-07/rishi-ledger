# 云同步后端交接文档

给接手的 AI 或开发者。状态：**已完成并上线（PR #3–#7 已合并至 `master` `1b75963`，电脑端读写已实测升级至版本 `#2`；仅剩手机端拉取验证与体验优化）**。前置条件：攒钱功能已合并，网站已按 [deploy.md](deploy.md) 上线。

## 目标

同一个人的手机和电脑打开线上网站，账目、记事、分类、账户、固定收支、攒钱目标和每日心情保持一致。只用免费额度。

这一期不做：照片同步、多人共享账本、邮箱注册、网页端大模型。

## 现状

- 前端：React 19 + TypeScript + Vite，数据在浏览器 IndexedDB（Dexie，库名 `folio-db`）。
- 后端：Cloudflare Worker（`worker/index.ts`）+ D1（`migrations/0001_create_ledgers.sql`），与前端同域部署，只存密文。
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
- **未实测项**：
  - 手机端拉取 `测试同步 1元` 确认双端互见（需用户本人在手机端刷新/点「立即同步」核对，验后删掉这笔 ¥1 测试账）。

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
| `DELETE /api/ledger` | 删除云端这一份 |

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
4. **[已完成] 演示数据会混进真账。** 开启/接入云同步前检测 `demoMode`，为 `loaded` 时自动清除演示数据（PR #6）。
5. **[已完成] 设备时钟不准。** 响应头携带 `X-Server-Time`，客户端偏差超过 5 分钟时显示提醒（PR #5、PR #6、PR #7）。
6. **[已完成] 自动合并不应占用撤销。** 自动同步调用 `mergeSnapshot(..., { recordUndo: false })` 跳过撤销栈（PR #4、PR #6）。
7. **[已完成] 不同步图片时别丢图。** 上传前剔除 `assets` 二进制，合并保留本地图片与 `assetIds`（PR #6）。

## 分步做，每步一个 PR

1. **[已完成 · PR #4]** 修好上面第 1、2、3、6 条，补测试，不碰网络。
2. **[已完成 · PR #5]** Worker、D1 迁移和接口测试。`wrangler.jsonc` 加 `main`、`assets.binding`、`run_worker_first: ["/api/*"]` 和 `d1_databases`。
3. **[已完成 · PR #6]** 加密和同步客户端，用模拟接口测。
4. **[已完成 · PR #7]** 设置页界面：开启、输入同步码、状态、立即同步、断开、删除云端数据。
5. **[进行中]** 线上双设备实测：电脑端读写（`#1` → `#2`）与 D1 只读查库已完成；待用户手机端确认看到 `测试同步 1元` 后删掉测试账即收口。

## 已知待优化项与下一阶段任务（交接给 Claude）

1. **跨浏览器相机扫码兜底**（`src/domain/sync/qrCamera.ts`）：目前仅调用浏览器原生 `BarcodeDetector`，iOS Safari、部分手机浏览器和桌面/内嵌浏览器不支持，会直接报不可用。需补纯 JS 二维码解码兜底（如 `jsqr` 或 `html5-qrcode`）并给出清晰权限提示。
2. **「立即同步」反馈与健壮性**（`src/features/settings/vault-cards.tsx`、`src/domain/sync/cloudSync.ts`）：
   - 点击「立即同步」期间按钮缺少“同步中…”文案，同分钟内重复点或无差异拉取时用户体感像“没反应”；
   - 离线/网络异常时在卡片或 toast 中给出更明确提示；
   - `parseRevisionEtag` 可顺手兼容弱 ETag（`W/"..."`）。
3. **下一阶段新功能：图片 / 订单 / 支付信息 AI 读取与核对**（已拍板约束）：
   - 复用现有浏览器端 `aiConfig`（API Key 只存本机、不上传云端）；
   - 使用通用 OpenAI 兼容多模态 `image_url` 格式；
   - 解析结果仍经可编辑确认卡片再入账，不悄悄自动入账。
4. **运维与协作红线**：
   - **严禁新建 D1、修改 `DB` 绑定或 `SETUP_CODE`**（Cloudflare 后台已收口，非生产分支 Preview builds 已关闭）；
   - 需要登录态的 Cloudflare 后台检查/查询，不要折腾未登录的内置浏览器，直接给清晰提示词（不含密钥、不查 `body`/`id`）由用户转交 `muse` 或 `dot` 执行；
   - **并行主仓提醒**：`D:\codex\每日记录网站\my-account-app` 当前停在 `fix/parser-income-words` 分支且有未提交改动（`docs/parser-issues.md`、`src/domain/nlp/flow.ts`、`tests/parserCorpus.ts`）。请从干净的 `origin/master` 或独立工作树开展新任务，不要误覆盖主仓改动。

## 验收

- `npm run typecheck`、`npm test`、`npm run build`、`npm run test:e2e` 全过，GitHub Actions 变绿。
- 自动测试覆盖：两台设备同时新增都保留；一台改一台删取较新的；同一目标各存一笔都保留；撤销和清空不复活；412 后重试成功；断网后恢复；同步过程中新记的账不丢；密文里搜不到明文；错误令牌读不到数据。
- 旧数据不用迁移，没开同步的人行为不变。

## 约束

- 只用 Cloudflare 免费额度，不开通付费项目。
- 不提交任何密钥，`SETUP_CODE` 由用户自己在 Cloudflare 后台填写。
- 创建 D1 数据库、填密钥、合并到 `master` 都先征得用户同意。合并会直接发布到线上。
- 动手前让用户先导出一份 ZIP 备份。
- 不改数据库里已有字段的含义，金额一律是整数分。

## 可以直接发给接手 AI 的提示词

```text
你来接手「日拾」记账网站的后续优化与新功能。GitHub 私有仓库 arrry-07/rishi-ledger，线上地址 https://rishi-ledger.hjbc59897.workers.dev。

先跑 `python -B "$HOME/.config/magpie/agent-infra/bin/agent_state.py" recover rishi-cloud-sync --brief` 恢复 MA-1213 状态并核对当前分支、工作树与验收项，再读 docs/backend-handoff.md、README.md 和相关源码；以实测代码为准。
云同步 PR #3-#7 已合并到 master (1b75963) 并上线，电脑端读写已实测版本 #1 -> #2。注意主仓 D:\codex\每日记录网站\my-account-app 当前有 fix/parser-income-words 未提交改动，请从干净 origin/master 或独立工作树开新分支，勿碰主仓改动。

按我选的方向推进（一次一个 PR）：
- A：修复跨浏览器相机扫码兜底（src/domain/sync/qrCamera.ts 补纯 JS 二维码解码）与「立即同步」反馈/弱 ETag 兼容（vault-cards.tsx、cloudSync.ts）。
- B：实现图片/订单/支付信息 AI 读取与核对（复用现有浏览器端 aiConfig + OpenAI 兼容多模态 image_url 格式，仍走确认卡片入账）。

红线：严禁新建 D1、修改 DB 绑定或 SETUP_CODE，不读取或输出任何密钥/同步码，不开通付费服务；需要登录态的 Cloudflare 后台操作只给提示词让我转交 muse。完成后跑 npm run typecheck、npm test、npm run build、npm run test:e2e，推送并开 PR 等我确认合并。
```
