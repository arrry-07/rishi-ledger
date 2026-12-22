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

## 上线后检查

- 打开地址能看到今日页，刷新后刚记的账还在。
- 手机浏览器打开同一地址，选「添加到主屏幕」，就能像应用一样用。
- 设置 → 备份，下载一次 ZIP 试试。

## 先知道这几件事

- **默认每个浏览器各有一份账本，已支持端到端加密云同步。** 线上地址和本机的 `127.0.0.1:4173` 是两份；搬数据可用「下载 ZIP」再「从备份恢复」，或在线上「设置 → 云同步」填开启口令（部署时设的 `SETUP_CODE`）开启并同步多设备（见 [backend-handoff.md](backend-handoff.md)）。
- **别人打开你的网址看不到你的账**，他们看到的是自己浏览器里的演示账本。网页本身是公开的。
- **线上用不了「本机接口」**（Magpie、Ollama），它要靠 `npm run dev` 或 `npm run preview` 转发。线上默认用智谱：转发 `/api/ai/chat` 随 Worker 一起部署，**不用在 Cloudflare 填新密钥**，Key 由每台设备在「设置 → 识别方式」里自己填。没填 Key 就用本地规则。细节见 [llm-local-api.md](llm-local-api.md)。
- **国内网络可能打不开 `workers.dev`。** 打不开时换网络或走代理。绑定自己的域名通常会好一些，但域名要花钱。

## 出问题时

| 现象 | 处理 |
| --- | --- |
| 构建失败，提示名字不匹配 | 把 Cloudflare 里的项目名改成 `rishi-ledger` |
| 构建失败，别的原因 | 在 Deployments 页底部的构建记录里复制最后 30 行，发给 AI |
| 更新后还是旧页面 | 关掉所有日拾标签页再打开，离线缓存会换成新版 |
| 新版有问题 | Deployments 里找到上一个版本，选回滚 |

## 想让 AI 带着做

把下面这段发给任意能看网页的 AI：

```text
请一步一步带我把 GitHub 私有仓库 rishi-ledger 部署到 Cloudflare Workers 免费版。
先读仓库里的 docs/deploy.md，以它为准。每次只说一步，等我说做好了再说下一步。
生产分支是 master，构建命令 npm run build，部署命令 npx wrangler deploy，项目名必须是 rishi-ledger。
GitHub 只授权这一个仓库。不要让我填写任何密钥，不要开通付费项目，也不要改代码。
我看到和文档不一样的界面时会截图给你，你按截图判断。
```
