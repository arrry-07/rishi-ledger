# 云同步后端交接文档

给接手的 AI 或开发者。状态：**还没开始做**。前置条件：攒钱功能已合并，网站已按 [deploy.md](deploy.md) 上线。

## 目标

同一个人的手机和电脑打开线上网站，账目、记事、分类、账户、固定收支、攒钱目标和每日心情保持一致。只用免费额度。

这一期不做：照片同步、多人共享账本、邮箱注册、网页端大模型。

## 现状

- 纯前端：React 19 + TypeScript + Vite，数据在浏览器 IndexedDB（Dexie，库名 `folio-db`）。没有任何后端。
- `src/domain/sync/mergeEngine.ts` 的 `mergeLedgers` 已能合并两份账本：按 `updatedAt` 取新，删除靠 `deletedAt` 标记，攒钱的存取明细按 id 合并。
- `src/domain/sync/archiveZip.ts` 的 `withoutSecrets` 会去掉 API Key 和 PIN，上传前必须经过它。
- `src/domain/sync/qrTransfer.ts` 有「压缩后用 AES-GCM 加密」的现成写法可参考。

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

## 必须先处理的坑

这些在现在的手动备份里影响不大，自动同步后会丢数据或让数据复活：

1. **合并时的并发写入。** `repository.mergeSnapshot` 先读全部、再清空重写，不在同一个事务里，中间新记的账会丢。要改成在一个读写事务里完成。
2. **撤销会复活。** 现在撤销是写回旧的 `updatedAt`，或者直接从表里删掉。已经同步过的改动，撤销后会被云端的新版本盖回来。撤销要写成新的改动：更新 `updatedAt`，删除用 `deletedAt`。攒钱的存取明细是按 id 合并的，撤销一笔存入也要留下删除标记。
3. **清空会复活。** `clearLedger` 直接清表，下次同步又会拉回来。开启同步后，清空要先问「只清这台」还是「云端也清」，前者应同时断开同步。
4. **演示数据会混进真账。** 新设备首次打开会自动载入演示账本。开启同步前要检查 `demoMode`，是 `loaded` 就先清掉演示数据，不能上传。
5. **设备时钟不准。** 「取较新的」依赖本机时间。至少在和服务器时间差超过 5 分钟时提醒。
6. **自动合并不应占用撤销。** `mergeSnapshot` 每次都压入一个整库撤销点，自动同步要跳过，否则用户点撤销会退回整份旧账本。
7. **不同步图片时别丢图。** 上传时 `assets` 为空，合并后本地图片和 `assetIds` 都要保留。另一台设备上缺图要正常显示，不报错。

## 分步做，每步一个 PR

1. 修好上面第 1、2、3、6 条，补测试，不碰网络。
2. Worker、D1 迁移和接口测试。`wrangler.jsonc` 加 `main`、`assets.binding`、`run_worker_first: ["/api/*"]` 和 `d1_databases`。
3. 加密和同步客户端，用模拟接口测。
4. 设置页界面：开启、输入同步码、状态、立即同步、断开、删除云端数据。前端界面由 Claude Opus 做，这一步只要提供清楚的状态和函数。
5. 线上用两台设备实测。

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
你来接手「日拾」记账网站的云同步后端。项目在 D:\codex\每日记录网站\my-account-app，GitHub 私有仓库 arrry-07/rishi-ledger。

先完整读 docs/backend-handoff.md、README.md、src/domain/sync/、src/db/repository.ts 和现有测试，以当前代码为准；文档和代码不一致时告诉我。
这次只做文档「分步做」里的第 1 步：修好并发合并、撤销复活、清空复活、自动合并占用撤销这四个问题，先写能复现问题的测试再修。不要写后端，不要改界面样式。

从最新 master 开新分支，完成后跑 npm run typecheck、npm test、npm run build、npm run test:e2e，推送并开 PR，确认 GitHub Actions 通过。不要合并，等我确认。
不要读取或输出任何密钥，不要动我浏览器里的真实账本，不要开通付费服务。
最后用中文简短说明改了什么、测了什么、还有什么没解决。
```

做完一步后，把提示词里的「第 1 步」和那句说明换成下一步即可。
