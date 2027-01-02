# 部署、国内直连与 Android 原生发版指南

> **更新日期**：2027-01-02  
> **生产托管组合**：**Android 原生 APK（GitHub Release 免费分发 + 应用内校验更新）** + **Cloudflare Workers & D1（免费零知识云同步后端 + 冻结态电脑 Web 伴侣）**。

---

## 1. 托管路线评估结论（为何留在 Cloudflare，不迁去 Antigravity Apps）

2026-12-28 对现有 Cloudflare 免费版与 Google Antigravity Apps（Cloud Run Starter Tier）进行了实证对比，结论锁定如下：

| 维度 | Cloudflare Workers + D1 免费版（**现行采用**） | Antigravity Apps / Cloud Run Starter Tier（**不采用**） |
| --- | --- | --- |
| 费用与门槛 | **¥0**，免绑卡，不绑定个人 AI 订阅状态 | 免绑卡但强绑定个人 Google AI Pro/Ultra 订阅；账号若有历史付费 Billing 会回退标准计费 |
| 免费额度与形态 | 静态资源无限；Worker 10 万次/日；D1 500 万读/日、10 万写/日、5 GB 存储、7 天 Time Travel；3,000 分钟构建/月 | 最多 10 个应用共享配额；单区域单实例 **Scale-to-Zero 空闲休眠（有冷启动）**；超额直接暂停服务 |
| 自定义域名（国内直连关键） | **免费版原生支持绑定自有域名** | 仅分配 `.cloud.run`；**绑自定义域名必须升级付费计费项目** |
| 与现有数据/协议兼容 | **零迁移、零停机**，现有 `worker/` + D1 + 电脑 Web 伴侣同域运行 | 需重写后端与迁移 D1 数据，且失去 D1 7 天 Time Travel |

**结论**：日拾后端与电脑 Web 伴侣继续稳跑在 Cloudflare 免费版；Antigravity Apps 仅留作未来做无关独立实验原型的可选沙盒，不纳入日拾主线。

---

## 2. Cloudflare Workers + D1（后端与电脑 Web 伴侣）

现有线上实例已部署在 `https://rishi-ledger.hjbc59897.workers.dev`（`master` 分支自动触发 `Workers Builds: rishi-ledger`，非生产分支 Preview builds 已关闭）。

### 配置清单（参考 [`wrangler.jsonc`](../wrangler.jsonc)）
- **项目名**：`rishi-ledger`（必须与 `wrangler.jsonc` 一致）
- **生产分支**：`master`
- **Build / Deploy**：`npm run build` / `npx wrangler deploy`
- **绑定与密钥**：D1 绑定 `DB`（已建 `ledgers` 与 `accounts` 两表），后台 Secret 填 `SETUP_CODE`（**绝不提交入库**）。

### 本机后端联调与干跑校验

```bash
npm ci && npm run build && npx wrangler deploy --dry-run
npx wrangler d1 migrations apply DB --local --persist-to ./output/local-d1
npx wrangler dev --local --ip 127.0.0.1 --port 49174 --inspector-port 49175 --persist-to ./output/local-d1 --var SETUP_CODE:local-only-test
```

另开终端跑 `npx vite-node tests/localAccount.ts` 验证登录、双向同步、锁定、恢复码重设、冲突与联删（全程使用假数据与本机临时 D1）。

---

## 3. 手机端国内免代理直连（可选自定义域名方案）

- **Phase 0–1（¥0）**：沿用现网 `https://rishi-ledger.hjbc59897.workers.dev`（国内网络可能需要代理）。
- **Phase 2 主力日用后（可选小几十元/年）**：
  1. 项目主人自行购买一个便宜的常规域名，将 NS 托管至 Cloudflare（DNS 与 Worker Custom Domain 绑定均为 **¥0**）；
  2. 在 Cloudflare Workers `rishi-ledger` → **Settings → Domains & Routes** 添加自定义子域（如 `ledger.你的域名`），自动签发 HTTPS 证书；
  3. 在 GitHub 仓库 **Settings → Variables** 将 `RISHI_API_ORIGIN` 更新为新域名；
  4. 新构建的 Android 原生 APK（`BuildConfig.DEFAULT_API_ORIGIN`）自动切换直连，**零代码修改、零数据迁移**；旧设备也可在设置中平滑切换同步源。

---

## 4. Android 原生 APK 构建、双包共存与 GitHub Release 发布

### 4.1 签名密钥与环境变量（复用既有 Secrets，绝不入库）
复用仓库既有 GitHub Secrets：
- `ANDROID_KEYSTORE_BASE64`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

可选 Repository Variable：
- `RISHI_API_ORIGIN`（未设置时默认回退现网 Worker 地址）

### 4.2 双包变体发版规则与独立版本号（Phase 0 → Phase 3）

> **版本号真源解耦**：`android-native/` 由 `android-native/version.properties` 独立管理版本号（不再强绑定冻结在 `0.2.10` 的 Web 根目录 `package.json`）。`versionCode` 采用 `major * 1_000_000 + minor * 10_000 + patch * 100 + prereleaseSeq`（`next.1` → `1000001`，`next.2` → `1000002`，`next.3` → `1000003`，正式版 `prereleaseSeq = 99` → `1000099`），确保 `next` 预发迭代与正式版均严格递增可覆盖安装。

| 阶段 | Git 标签示例 | 构建变体 | 包名（`applicationId`） | 分发形式与用途 |
| --- | --- | --- | --- | --- |
| **Phase 0–2（并行验收期）** | `v1.0.0-next.1` | `nextRelease` | `dev.rishi.ledger.next`（「日拾 Next」+ 角标） | GitHub **Pre-release** + `SHA256SUMS.txt`；与旧版 `v0.2.10` 同机并排共存对比，零破坏真实账本 |
| **Phase 3+（主力正式版）** | `v1.0.0` | `prodRelease` | `dev.rishi.ledger`（「日拾」） | GitHub **正式 Release** + `SHA256SUMS.txt`；接替旧 Capacitor APK，支持应用内校验下载与系统覆盖安装 |

> `.github/workflows/release.yml` 与校验脚本 [`scripts/native-release-meta.mjs`](../scripts/native-release-meta.mjs)（附 `tests/nativeReleaseMeta.test.ts`）已升级落地：自动校验标签与 `android-native/version.properties` 一致 → 执行 Kotlin 单测与 `contracts/golden/` 黄金契约测试 → `:app:lintProdRelease` → 注入 GitHub Secrets 并设置 `RISHI_REQUIRE_RELEASE_SIGNING=true` 强制签名构建 `assemble*Release` → `apksigner verify --print-certs` 验签 → 生成 `SHA256SUMS.txt` → 上传 GitHub Release。
>
> **本机预验 vs CI 正式签名边界**：本机开发环境下不含生产 `ANDROID_KEYSTORE_*` Secrets 时，`:app:assembleNextDebug` 生成 debug 签名包（可直接装机试玩），`:app:assembleNextRelease` / `:app:assembleProdRelease` 输出 R8 压缩的 `*-unsigned.apk` 供体积、混淆与静态校验预验；正式签名仅在配置好 Secrets 的环境或 GitHub Actions Release 流水线中触发。

### 4.3 应用内自动更新与 `FileProvider` 安全校验
Android 原生 `core/native-sys/BiometricAndUpdateManager.kt` 实现了纯 Kotlin 协程版安全更新校验内核：
- 仅允许 `https://` 下的 `github.com` / `*.github.com` / `*.githubusercontent.com`，逐跳手动校验重定向（最多 6 跳）；
- 精确按文件名匹配 `SHA256SUMS.txt`（64 位小写十六进制），下载过程流式计算 SHA-256；**缺失校验和（`MISSING_CHECKSUM`）或不匹配（`CHECKSUM_MISMATCH`）均立即删除 `.part` 文件并中止安装**；
- `installApk` 强制校验 `canonical.parentFile == updatesDir && canonical.name.endsWith(".apk")`，通过动态 authority `${applicationId}.fileprovider` 唤起系统安装器；`file_paths.xml` 最小权限仅开放 `cache-path` `updates/` 与 `files-path` `exports/`，彻底去除旧版暴露外存的 `external-path path="."`。

---

## 开发验证与 CI 排查

本地修改同步逻辑时先运行 `npm run test:sync`。快检覆盖 Web 的四组回归，跨端协议变更仍须校验 Kotlin、完整单测和浏览器。CI 设置上海时区。核对[双轨工作流](../.github/workflows/ci.yml)时分别看排队、首次执行与重跑，跳过的轨道不算通过。原生任务可通过 `--no-build-cache` 在本地对比缓存是否影响结果。浏览器失败保留报告和现场，按用例复现，不自动重试。发布签名、标签与托管流程不变。

## 5. 故障与回滚速查

| 现象 | 处理方式 |
| --- | --- |
| Worker 新版异常 | 在 Cloudflare Dashboard → Deployments 直接一键回滚上一版（D1 表只增不删，安全回退） |
| Android Next 验收版有问题 | 直接卸载 `dev.rishi.ledger.next` 即可，绝不影响同机旧版 `dev.rishi.ledger` 与云端真账 |
| 正式版同步前防意外 | 任何大版本切换前，先在旧端导出完整 ZIP 备份留存 |
