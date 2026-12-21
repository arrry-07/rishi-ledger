# 日拾

[![CI](https://github.com/arrry-07/rishi-ledger/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/arrry-07/rishi-ledger/actions/workflows/ci.yml)

把日子记下来，也把花费想明白。

日拾是一个本地优先的记账和日记网站。随手写一段话，比如「午餐 26 元，用微信付，和同学聊到很开心」，它会拆成一笔账和一条记事，你确认后才入账。数据默认存在你的浏览器里，没有账号；也可以按需开启端到端加密云同步（Cloudflare Workers + D1，只存密文）。

> 早期版本，主要为一个人在电脑和手机浏览器上使用而做。重要数据请定期导出备份。

## 功能

**一段话记账**
- 一句多笔、口语金额（八块五、一百二、1.5 万）、昨天 / 上周五 / 12 月 18 日、收入支出和账户间转账
- 拿不准的金额标「请核对」，不会悄悄入账
- 直接用话查账：「本月餐饮花了多少」「平均每天花多少」
- 也可以手动填、语音输入、附照片
- 附上订单、小票或支付截图，点「读取图片」让大模型读出账目，对照原图核对后才入账（智谱的免费图片模型就能读，要先填 Key）

**回看**
- 今日：当天收支、记事、心情、七天支出和预算
- 月历：每天按结余着色，可以补记过去的日子
- 洞察：分类和渠道占比、收支趋势、周报和月报（可导出 Markdown 和图片）
- 攒钱：写下想买的东西和价钱，算出还差多少、每天存多少、照最近的速度哪天能买；今日页提醒今天该存的钱
- 回顾：按时间线串起记事、值得的花费和照片，支持搜索和标签

**管理**
- 账户、分类预算、固定收支提醒
- 导入微信和支付宝的 CSV 账单，自动去重，整批可撤销
- ZIP / JSON 备份，通过同步文件夹或二维码搬到另一台设备
- 可选端到端加密云同步（Cloudflare Workers + D1，同步码本地派生密钥，不同步照片和 API Key）
- PIN 隐私锁，三套外观（纸本、瑞士、夜读），可安装成桌面应用

## 本地运行

需要 [Node.js](https://nodejs.org/) 22 或更新版本。

```bash
npm install
npm run dev
```

打开终端里显示的地址，默认是 <http://127.0.0.1:4173>。第一次打开会有一份演示数据，可以在页面底部清空。

想用构建后的版本：

```bash
npm run build
npm run preview
```

数据按网址分开存。换端口或换浏览器打开会是另一份账本，用备份搬过去。

想放到网上用手机打开，见 [免费部署教程](docs/deploy.md)。已支持多设备端到端加密云同步，架构与现状见 [云同步文档](docs/backend-handoff.md)。

## 识别方式

默认用**智谱**的免费模型：文字用 `glm-4.7-flash`，读图用 `glm-4.6v-flash`，能处理「AA 了 120 我出一半」这类要理解意思的话。没填 Key 就一直用本地规则，不联网、不发任何请求；接口出问题时也总会退回本地规则。以前保存过设置的设备维持原来的选择，要手动切一次。

### 默认：智谱

1. 到 [智谱开放平台](https://bigmodel.cn/usercenter/proj-mgmt/apikeys) 申请一个 API Key。
2. 设置 → 解析方式，选「智谱」，粘贴 Key，点「测试连接」，通了再保存。
3. 想换模型就改「文字模型」「图片模型」；点「恢复默认模型」只还原模型名，Key 保留。

Key 只存在这台设备的浏览器里，不进备份和同步，换设备要重新填一次。请求先发到本站自己的转发（`/api/ai/chat`）再转给智谱，转发不保存也不记录内容。原因、限制和出错处理见 [docs/llm-local-api.md](docs/llm-local-api.md)。想不用智谱，在同一处选「本地规则」或下面两种接法。

### 接法一：Magpie 里的 DeepSeek

适合已经在本机运行 Magpie 网关的人。

1. 打开 Magpie，确认网关在运行。
2. 选「本机 API」→「Magpie DeepSeek」。地址 `http://127.0.0.1:3425/v1` 和模型名已经填好，不用 Key。
3. 点「测试连接」，通了再保存。

DeepSeek 在云端运行，识别时那段话会经 Magpie 发出去。

### 接法二：本地模型

内容不出这台电脑。日拾不会替你安装工具或下载模型，需要自己先装好。

1. 用 Ollama、LM Studio、llama.cpp 等工具启动一个兼容 OpenAI 接口的服务。
2. 选「本机 API」→「本地模型」，填地址和模型名。例如 Ollama 默认是 `http://127.0.0.1:11434/v1`，模型名用 `ollama list` 查看。
3. 点「测试连接」，第一次要等模型载入。

这个预设目前只用模拟接口测过，还没有在真实的本地模型上比较过准确率。

两种接法都要用 `npm run dev` 或 `npm run preview` 打开页面，由它们把请求转给本机接口。线上网站和把 `dist/` 放到静态网站上时用不了「本机 API」。原理、思考强度和实测数据见 [docs/llm-local-api.md](docs/llm-local-api.md)。

## 隐私

- 账本存在浏览器的 IndexedDB 里。清除网站数据会一起删掉，请先备份。
- 只有用智谱并填了 Key，或者改选了其他接口，文字才会发出去：点「识别」时发那段话；在洞察页润色周报结语时，发这段时间的收支合计和高光标题。没填 Key 就一直用本地规则，什么都不发。
- 图片只有点「读取图片」时才会发出去，连同输入框里的文字一起发给你选的接口（智谱经本站转发）。只附图、不点按钮就不会发。
- API Key 和 PIN 不进备份、同步和二维码。
- 导出的备份文件没有加密，请自己保管好。

## 开发

```bash
npm test            # 单元测试
npm run typecheck
npm run build
npm run test:e2e    # 浏览器回归，先 build，用电脑上已装的 Chrome
```

每次推送和 PR，GitHub Actions 会把这四项都跑一遍（[ci.yml](.github/workflows/ci.yml)），Node 版本取自 `.nvmrc`。不需要密钥，大模型由测试里的模拟接口代替（智谱的转发地址也在测试里被拦截），测试不会访问外网。

`PARSER_REPORT=1 npm test` 会另外打印解析器的通过率。PowerShell 里先执行 `$env:PARSER_REPORT=1`。

| 位置 | 内容 |
| --- | --- |
| `src/domain/nlp/` | 一段话解析、查账、大模型适配 |
| `src/domain/`、`src/db/` | 导入、同步、报告和数据层 |
| `src/features/` | 今日、月历、洞察、回顾、攒钱、设置六个页面 |
| `src/components/`、`src/styles/` | 共用组件和三套主题 |
| `vite.local-api.ts` | 本机接口转发 |
| `e2e/` | 浏览器回归 |
| `tests/parserCorpus.ts` | 解析器的测试句和期望结果 |

技术栈：React 19、TypeScript、Vite、Dexie、Tailwind CSS。更多背景见 [解析器问题与修复记录](docs/parser-issues.md) 和 [改版计划](docs/ui-revamp-plan.md)。

## 许可证

[MIT](LICENSE)。界面用到的字体通过 npm 安装，各自遵循自己的许可证。
