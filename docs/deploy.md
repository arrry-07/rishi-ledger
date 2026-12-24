# 把日拾放到网上（免费）

用 Cloudflare Workers 的静态托管，连接 GitHub 仓库后，每次 `master` 有新提交就自动更新。仓库可以保持私有，不用绑卡，也不用在电脑上装东西。

2026-12-20 按 Cloudflare 官方文档核对：静态文件请求免费且不限量，免费版每月有 3000 分钟构建时间。界面文字以后可能会变。

## 第一次部署

1. 打开 <https://dash.cloudflare.com/sign-up>，用邮箱注册并验证。已有账号就直接登录。
2. 左侧进入 **Workers & Pages**，点 **Create application**，选 **GitHub**。
3. 按提示授权 GitHub。选 **Only select repositories**，只勾 `rishi-ledger`，不要授权全部仓库。
4. 在列表里选 `rishi-ledger`，然后填：

   | 项目 | 填什么 |
   | --- | --- |
   | 项目名 | `rishi-ledger`（必须和 `wrangler.jsonc` 里的 `name` 一样，否则会失败） |
   | 生产分支 | `master` |
   | Build command | `npm run build` |
   | Deploy command | `npx wrangler deploy`（默认就是它） |
   | 环境变量、密钥 | 纯静态托管无需填写；**若启用云同步**，需绑定 D1 数据库（绑定名 `DB`）并在后台填写密钥 `SETUP_CODE`（不提交到仓库），同时建议在 Builds 设置里关闭非生产分支 Preview builds |

5. 点 **Save and Deploy**，等几分钟。成功后会给一个 `https://rishi-ledger.你的子域.workers.dev` 地址。

## 登录版上线顺序

生产库已于 2026-12-23 完成[登录版迁移](backend-handoff.md#2026-12-23-登录版上线与-ci-修复)。以下步骤只用于尚未建表的环境。已有 `accounts` 时先核对[表结构](../migrations/0002_create_accounts.sql)。一致就跳过建表，有差异先排查，不要删表重建。

先导出 ZIP。线上建表和合并分别需要项目主人确认。先在现有 D1 应用 `migrations/0002_create_accounts.sql`，核实新表后再合并发布。顺序反了，旧客户端删账本也会因缺表失败。不改 `DB`、`SETUP_CODE` 或原账本表。回退 Worker 时保留新表。旧 Worker 删除账本不会联删账号，再次上线前应核对孤立账号。

## 发布前在本机验证

先运行 `npm ci`、`npm run build` 和 `npx wrangler deploy --dry-run`。干跑只验证打包，还要验证运行时能加载 `worker/entry.ts`。入口只导出默认处理器，测试用的函数和常量留在 `worker/index.ts`。

用空的临时目录作为 `--persist-to` 的值，两条命令要用同一个目录。下面的开启口令仅供本地测试，不能填真实值。仅使用已有的 `DB` 绑定，不需要创建数据库。

```sh
npx wrangler d1 migrations apply DB --local --persist-to ./output/local-d1
npx wrangler dev --local --ip 127.0.0.1 --port 49174 --inspector-port 49175 --persist-to ./output/local-d1 --var SETUP_CODE:local-only-test
```

- 两份迁移都成功、服务就绪后，另一终端运行 `npx vite-node tests/localAccount.ts`。脚本固定请求本机 49174，用两个独立的内存 IndexedDB 客户端验证注册登录、双向记账、连续失败锁定、恢复码重设、旧密码失效、版本冲突和联删。看到五行 `PASS` 后停止本地服务。不要给脚本传真实凭据。
- 用随机测试令牌和假数据走一次创建、读取、带版本更新、旧版本冲突（412）和删除。删除带 `If-Match` 时只删除匹配版本，不带时维持现有客户端的幂等删除。账本上限为 1,800,000 字节。
- `/api` 和 `/api/*` 由 Worker 优先处理，未知接口返回 404。API 的禁止缓存和安全头来自 `worker/http.ts`。静态页的 `public/_headers` 只允许本站脚本，禁用对象、嵌入与修改基址，保留自填模型接口和本机图片预览。
- `npm run test:e2e -- e2e/offline.spec.ts --workers=1` 验证首屏字体、断网打开和升级。只补存首次加载过的字体片，其余按需缓存。新版 Service Worker 装好后自动接管并清理旧预缓存，不强制刷新编辑页。构建把扫码解码等动态导入的 JS 合入主包，旧页面首次扫码也不需要再下载已下线的分片。

## 上线后检查

用推送后的完整提交 SHA 核对远端 `master`、GitHub Actions 和生产分支的 `Workers Builds: rishi-ledger` 检查。自动部署可能早于浏览器回归结束，需分别确认结果。仅改文档或测试时，线上 JS、CSS 文件名可能不变，不能单凭文件名判断部署版本。

- 打开地址能看到今日页和「设置 → 账号和同步」。匿名请求 `GET /api/account` 应返回 401（`unauthorized`），`GET /api/account/login` 应返回 405（`method_not_allowed`）。这两项只检查路由和访问限制。
- 用测试账本记一笔，刷新后确认记录还在。
- 手机浏览器打开同一地址，选「添加到主屏幕」，就能像应用一样用。
- 设置 → 备份，下载一次 ZIP 试试。

## 先知道这几件事

- **默认每个浏览器各有一份账本，已支持端到端加密云同步。** 线上地址和本机的 `127.0.0.1:4173` 是两份；搬数据可用「下载 ZIP」再「从备份恢复」，或在线上「设置 → 账号和同步」登录。首次创建云端账本需要部署时设置的 `SETUP_CODE`，已有同步账本补设账号无需再填。详见[账号接入说明](backend-handoff.md#最简登录客户端交接)。
- **别人打开你的网址看不到你的账**，他们看到的是自己浏览器里的演示账本。网页本身是公开的。
- **线上用不了「本机接口」**（Magpie、Ollama），它要靠 `npm run dev` 或 `npm run preview` 转发。线上默认用智谱：转发 `/api/ai/chat` 随 Worker 一起部署，**不用在 Cloudflare 填新密钥**，Key 由每台设备在「设置 → 识别方式」里自己填。没填 Key 就用本地规则。细节见 [llm-local-api.md](llm-local-api.md)。
- **国内网络可能打不开 `workers.dev`。** 打不开时换网络或走代理。绑定自己的域名通常会好一些，但域名要花钱。

## 出问题时

| 现象 | 处理 |
| --- | --- |
| 构建失败，提示名字不匹配 | 把 Cloudflare 里的项目名改成 `rishi-ledger` |
| 构建失败，别的原因 | 在 Deployments 查看失败步骤，分享报错前去除令牌、账号和密钥等敏感信息 |
| 更新后还是旧页面 | 联网并保存手头的内容后刷新。首次刷新可能刚触发下载，等新版接管后再刷新即可 |
| 新版有问题 | Deployments 里找到上一个版本，选回滚 |

## Android APK 与 GitHub Release 发布

应用标志以 `public/icons/rishi.svg` 为原稿。修改后用已安装 Chrome 的环境运行 `npm run icons`，将网页、主屏、Android 启动图标和启动页资源随原稿一起提交。自适应图标的前景透明，底色来自同一份 SVG。

版本号以根目录 `package.json` 的 `version` 为唯一真源；`android/app/build.gradle` 会自动同步 `versionName` 并按 `major * 10000 + minor * 100 + patch` 计算 `versionCode`。

1. 更新 `package.json` 中的 `version`（例如改为 `0.2.0`），提交并合并到 `master`。
2. 推送匹配的语义化版本标签即可自动触发 `.github/workflows/release.yml`：
   ```sh
   git tag v0.2.0
   git push origin v0.2.0
   ```
3. 工作流会依次执行：校验标签与 `package.json` 一致 → `npm run typecheck && npm test` → 构建生产端前端（读取仓库变量 `VITE_API_ORIGIN`）→ `npx cap sync android` → 使用 GitHub Secrets 中的正式签名密钥构建 `assembleRelease` → `apksigner` 验签并生成 `SHA256SUMS.txt` → 自动创建/更新 GitHub Release 并上传 `rishi-android-vX.Y.Z.apk` 与校验和文件。
4. 仓库需配置以下 GitHub Secrets（勿提交密钥文件入库）：`ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`；可选配置 Repository Variable `VITE_API_ORIGIN`。
5. 应用内检查更新位于「设置 → 版本与更新」：Android 客户端启动时会按 12 小时节流静默检查一次最新正式 Release，发现新版本后在今日页提醒卡与设置目录提示，点击可查看更新说明并跳转下载新版本 APK。

## 想让 AI 带着做

把下面这段发给任意能看网页的 AI：

```text
请一步一步带我把 GitHub 私有仓库 rishi-ledger 部署到 Cloudflare Workers 免费版。
先读仓库里的 docs/deploy.md，以它为准。每次只说一步，等我说做好了再说下一步。
生产分支是 master，构建命令 npm run build，部署命令 npx wrangler deploy，项目名必须是 rishi-ledger。
GitHub 只授权这一个仓库。不要让我填写任何密钥，不要开通付费项目，也不要改代码。
我看到和文档不一样的界面时会截图给你，你按截图判断。
```
