# 日拾最简登录：`RSA1` 二进制编码与实施参考

> **状态（2026-12-28）**：服务端（`worker/account.ts` + `migrations/0002_create_accounts.sql`）与 Web 伴侣客户端已上线生产；本文保留的核心价值是 **`RSA1` 二进制编码细节与接入事务边界**，供 Android 原生端 `core/crypto-sync/`（Phase 1）严格字节级对齐实现。规范总纲见 [`login-design.md`](login-design.md)。

## 二进制编码与事务契约（双端严格对齐）

- 现有 `connectExisting` 会直接合并。账号接入要共用拉取与解密，在 IndexedDB 写事务中按最新本机数据决定能否合并，避免另一个标签页在下载期间换账本。正在同步同一本时直接同步，保留离线补清记录。原同步码入口保持原行为。
- 本机沿用 meta，存 `lastLedgerId`（访问令牌的 SHA-256 小写十六进制）。断开保留，清本机删除，旧连接启动时核对同步码再补记。替换要清掉旧账照片、草稿、撤销历史及补清状态，保留本机隐私锁和识别配置。只在事务成功后清撤销栈。
- 设计未指定二进制编码细节。用户名和密码按规范化后的 Unicode 码点计长。HKDF 用空盐，info 分别为 `rishi-ledger-account-auth-v1` 和 `rishi-ledger-account-wrap-v1`。authKey 与完整 RSA1 包用无填充 base64url，服务端对解码后的 32 字节 authKey 做 SHA-256。两端共用用户名与编码校验。
- 并发重设时，登录更新须匹配刚核对的凭据，不能把旧密码的结果用于新密码。第 10 次失败返回 429，锁期内不续期，到期后第一次失败从 1 计。不存在与错误密码统一比较并返回 401。
- 注册用条件插入和同批查询判断冲突。只将同账本、同用户名、同核对值和同密文视为重发成功。响应丢失后可先查当前用户名。回退到旧 Worker 后它不联删账号，恢复新版前须核查孤立记录。
- 以上不改变接口、表结构或设计第 2 节约束。

## 实施和逐步验证

每步先在公开入口加失败用例，记录红测，再实现和复跑。

1. 抽取 tests/workerLedger.test.ts 与 tests/cloudSync.test.ts 的 SQLite 测试适配器到 tests/sqliteD1.ts，支持事务批处理。通过 tests/workerAccount.test.ts 驱动 migrations/0002_create_accounts.sql、worker/account.ts、index.ts、http.ts 和共享协议。测身份与体积限制、规范化、重发、并发同名、版本错删保护、注册和删除竞态、失败计数与锁定边界、恢复与旧密码失效。
2. 用 tests/account.test.ts 驱动 src/domain/sync/account.ts、共享协议、cloudCrypto.ts 和 cloudSync.ts。测派生和密封互操作、错误类型、无口令接旧账、建账后注册失败、双端登录互传、恢复码含空白、登出、本机和服务端敏感信息边界。
3. 通过同一客户端入口覆盖设计第 5 节五种分流，修改 src/db/repository.ts 和云同步接入事务。覆盖旧设备、演示与个人数据、替换时断网、解密失败、写到一半回滚、迟到响应。检查 archiveZip.ts、qrTransfer.ts 和云端导出，回归旧 JSON、ZIP 和同步码。
4. 更新 docs/backend-handoff.md 和 docs/deploy.md。按顺序实跑 npm ci、npm run typecheck、npm test、npm run build、指定独立 E2E_PORT 的 npm run test:e2e、npx wrangler deploy --dry-run。用临时目录迁移本地 D1，起本机 Wrangler，双客户端走注册、登录、同步、锁定、重设、删除。保存命令输出并核对提交范围。
