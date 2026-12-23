# 完善现有功能：方案

2026-12-23。对应 [ROADMAP.md](ROADMAP.md) 阶段 2 的 A1–A7、A9、B8，以及盘点时发现的几处小问题。只补现有功能，不加新功能。

## 1 共同规则

- 不改表结构，不改已有字段的含义。旧版本写出的账本和备份必须还能打开；旧版设备收到新数据不能丢账、不能算错。
- 每个改数据的操作都能用一次「撤销」退回，改动在一个 Dexie 事务里完成。
- 业务规则放在 `src/db`、`src/domain`，界面只负责显示和提示。规则不允许时抛带类型的 `LedgerRuleError`，界面按 `code` 写文案。
- 名字比较前先去首尾空白；空名字不允许。

## 2 账户（A1）

- **停用就是现有的软删除**（`deletedAt`），不新增状态。旧账目照常显示原名，转账另一边的余额照常算。
- 停用后不再出现在任何选择框里，余额不计入总额。界面要先说明「还有多少钱会不计入」。
- 至少留一个在用的账户。被启用中的固定收支用着的账户不能停用，提示是哪几条。
- 在用的账户不能重名。新增时和已停用的同名，就恢复原来那个，历史账目自动接上。
- 改名、改类型只改账户本身，不动账目。
- **余额校准**：用户填「现在实际有多少」，由它倒推 `initialBalanceCents`，可以是负数（信用卡、花呗）。不生成调整流水，不影响收支统计。

## 3 分类（A9）

- 能新增和删除，也能恢复已删除的。**不做改名和排序**。
- 删除同样是软删除：旧账目、统计、报告仍显示原名；不再出现在选择框和预算里。
- 「其他」「其他收入」「内部转账」是兜底和转账用的，不能删。被启用中的固定收支用着的不能删。
- 在用分类不分收支都不能重名，因为按名字匹配时不区分收支。新增时和已删除的同名同方向，就恢复原来那个。
- 外观：内置分类仍由 `categoryLook.ts` 按 id 决定。自定义分类从**现有图标和现有 8 种分类颜色**里选，存进原本就有的 `icon`、`colorToken`；读到不认识的值用默认样子。旧版设备会显示默认样子，不影响账目。
- 记账、查账先按原话判断收支方向，自定义分类不能反转它。没有方向词且命中自定义收入分类时才推断为收入，并提示「请核对」。
- 只匹配同方向分类。自定义名称与内置全名及关键词取较长者，等长时自定义优先。单字名称必须独立出现，句首尾、标点、空白、数字、金额和查账套话可作为边界。「书包」「二手书」不匹配「书」，「花了 25」不匹配「花」。名字正好是记账动作的单字（花、买、卖、付、收、用、赚、交、充、还、存、取、转、借）一律不自动识别，只能手动选。
- 查账可查已删除分类。大模型提示词只用在用的分类。

## 4 固定收支可以修改（A2）

- 名称、金额、收支、分类、账户、周期、日期、是否自动入账都能改。**已经入账的流水一律不动**，还没处理的那几期按新内容。
- 改了周期或日期，等于从今天重新开始算：不能补出以前从没约定过的日子，今天已经处理过就从下一期开始。界面要提示之前没处理的几期不再提醒。
- 没改周期和日期时，漏掉的那几期照旧。没有起始日的旧规则，编辑后不能从「先问一句」变成自动补记，也不能漏期。

## 5 账目和记事的关联（A6）

- **只认 `Transaction.linkedJournalId`**。一笔账最多关联一条记事，一条记事可以有多笔账。`JournalEntry.linkedTxIds` 只为兼容保留，不读它来显示。
- 账目编辑里能选当天的一条记事，或解除；记事编辑里能勾选当天的账目。已经关联但日期不同的，保留并显示出来。
- 从记事一侧改关联，实际改的是那几笔账目，和记事的修改在同一个事务、同一次撤销里。
- 记事删除后，账目按独立一笔显示；记事找回后关联自动恢复。

## 6 其余缺口

| 编号 | 做法 |
| --- | --- |
| A3 | 逐项填加「转账」：转出账户、转入账户、金额、备注。两个账户不能相同，不计入收支，没有分类和「值得」 |
| A4 | 导入预览每行能改分类（转账除外）；备注相同的其余几笔可以一起改；超过 200 笔可以继续往下列，保证每笔都改得到 |
| A5 | 隐私锁能关。关闭和更换都要先输对现在的 PIN。关闭后其他标签页也不再上锁 |
| A7 | 标签超过 14 个时能展开全部 |
| B8 | 「看了三体 2」「高数 90」这类没有货币单位、数字又像编号或分数的，不当成金额，或标「请核对」；「早餐 8 元，地铁 3 元，用支付宝」单独成段的付款方式算到前面每一笔，并标「请核对」。现有语料不能退步 |

另外修掉：

- 恢复 JSON 备份时没有按 32 MiB 限制文字大小。
- 清空本机后，用同步码接入另一本账，撤销会把旧账带进来。改成和账号登录一样清掉旧的撤销记录。
- 开了云同步时，备份提醒仍说「数据只在这个浏览器里」。改成说清照片只在本机。
- 主屏图标只有 SVG，iPhone 不认。由现有 SVG 导出 180、192、512 的 PNG，样子不变。
- 没人用的代码：`recordUpdated`、`RepositoryTables`、`countMergeStats`。

## 7 分工

| 部分 | 范围 |
| --- | --- |
| 数据层 | 第 2–5 节的规则和接口、B8、撤销记录、没用的代码。`src/db`、`src/domain`、`src/lib/ledger.ts`、`src/lib/categoryLook.ts`、`tests` |
| 界面一 | A3、A4、A5、A7、JSON 上限、备份提醒、图标 |
| 界面二 | 账户、分类、固定收支、关联的界面，等数据层接口提交后再做 |
| 工具维护 | 测试工具升级、没用的依赖、CI 重复跑、一条偶发失败的用例 |

## 8 给界面用的接口

从 `src/db/repository.ts` 导入 `repository` 和 `LedgerRuleError`。下面的写操作都要 `await`，成功后刷新并用现有撤销提示。一次保存只压入一个撤销操作。账户、分类和固定收支的新增接口或编辑接口返回保存后的对象，金额单位都是分。

### 账户与分类

- `addAccount({ name, kind, actualBalanceCents? })`、`editAccount(id, { name?, kind?, actualBalanceCents? })`、`disableAccount(id)`、`restoreAccount(id)`。新增遇到已停用同名账户会恢复原 ID 和原类型。省略余额时保留原期初，新账户默认 0。只有用户校准余额时才传实际余额，允许负数。
- 停用前用 `src/domain/money.ts` 的 `calculateAccountBalances(snapshot.accounts, snapshot.transactions)` 展示本次移出总额的钱。预览期初可用 `initialBalanceFor(account, transactions, actualBalanceCents)`。保存时仓库按事务内最新流水重算。
- `addCategory({ name, flow, icon, colorToken })`、`removeCategory(id)`、`restoreCategory(id)`。同名同方向恢复原 ID、预算和外观。图标名从 `src/lib/categoryLook.ts` 的 `CATEGORY_ICONS` 取，颜色名从 `CATEGORY_COLORS` 取，预览颜色用 `var(--c-颜色名)`。显示用 `ix.badge(categoryId, type)`。
- `src/features/settings/ledger-panels.tsx` 账户新增改用 `addAccount`。选择框和预算用 `ix.accounts`、`ix.categories` 和 `pickable`。恢复列表从快照筛 `deletedAt`，旧记录用 `ix.account(id)`、`ix.category(id)`。报告继续传完整分类快照。

### 固定收支

- 设置页编辑用 `editRecurringRule(id, changes, todayISO())`。只传改过的字段，支持 `title`、`type`、`amountCents`、`categoryId`、`accountId`、`cadence`、`dayOfPeriod`、`autoPost`。每日填 1，每周周一到周日填 1–7，每月填 1–31，短月按月末处理。改收支方向同时选同方向分类。
- 周期或日期变动时提示旧漏期不再提醒。不要传入旧表单的时间戳、起始日或已处理日期。新增、暂停和重新启用沿用 `putRecurringRule`，重新启用时要处理账户和分类已停用的情况。
- 撤销编辑时，若同步只推进了入账或跳过的日期，保留进度并还原本机编辑。若同步还改了规则内容，放弃这次撤销，`undoStack.undo(action)` 返回 `false`，界面不显示「已撤销」。

### 账目和记事

- `src/components/records.tsx` 在 `saveTransaction({ id, changes, draftKey }, added, removedIds)` 的 `changes` 里传 `linkedJournalId: journalId` 选中，显式传 `linkedJournalId: undefined` 解除，省略保留。草稿序列化会丢掉 undefined，保存时按用户操作组装。
- `saveJournal(record, added, removedIds, linkedTransactionIds?)` 第四个参数是关联的完整账目 ID 列表。省略保留，`[]` 全部解除。勾选已有其他记事的账目会将其移到本记事。新关联必须同日，跨日旧关联要列出并保留在勾选列表中。
- 从 `src/lib/ledger.ts` 导入 `linkedTransactions(ix.tx, journalId)` 取已关联的全部在用账目。候选用 `ix.txOn(date)` 和 `ix.journalsOn(date)`。由账找在用记事直接用 `ix.journalFor(transactionId)`，也适用于 `src/features/review/ReviewPage.tsx` 的跨日查找。记事删除时结果为空，找回后自动可见。

### 本地识别与查账

- 在 `src/components/composer.tsx` 的共享 `context` 中加入 `categoryRows: snapshot.categories`，并把 `snapshot.categories` 加进 `useMemo` 依赖。保留在用账户名列表。新的分类参数优先于旧的 `categories: string[]`，不传时沿用原分类解析。
- 同一份上下文供实时预览、重新拆分和本地提交的 `parseNaturalLanguage(text, context)`、`parseWithAIFallback`、`readImages` 使用。独立查账调用 `readQuery(text, now, context)` 或 `parseQueryDSL(text, now, context)`。入账和模型提示词只取在用分类，查账包含已删除分类。结果计算沿用 `queryTransactions(ix.tx, query, snapshot.categories, snapshot.accounts)`。
- B8 复用 `TransactionDraft.check`，确认卡照旧提示核对。只有未指定付款方式的账目才会补上本句末尾的渠道。
- 分类方向见第 3 节。记账用 `check`、查账用 `notices` 提醒核对推断出的收入。查账没有匹配到同方向分类时，提示未按该条件筛选。

### 规则错误

| `LedgerRuleError.code` | 界面处理 |
| --- | --- |
| `empty_name`、`duplicate_name` | 填写名称、换一个名称 |
| `last_account`、`protected_category` | 至少保留一个账户、保留兜底和转账分类 |
| `in_use` | 从错误的 `ruleNames: string[]` 列出占用的启用中固定收支 |
| `inactive_account`、`inactive_category` | 刷新并重选在用账户或匹配收支方向的分类 |
| `invalid_amount`、`invalid_day` | 核对金额或周期内的日期 |
| `invalid_link`、`not_found` | 刷新列表，检查关联对象是否同日且仍存在，或操作对象是否已变更 |

## 对方案的意见

- 旧规则既没起始日也没处理过时，调度器用最后修改时间起算。编辑和撤销都会改时间戳，所以只改内容时沿用调度器的撤销算法，把起点前一天作为已处理边界，保留首次询问。把起始日直接补成今天会丢漏期。
- 两台设备分别改名和停用仍按已有整行同步规则，较新版本胜，同时间墓碑胜。旧备份中的较早记录不能盖掉较新的停用或恢复。两台设备离线各自新增同名不同 ID、各自停用不同的最后两个账户，或撤销账户和分类操作时另一台设备同时占用名字或停用账户，合并后可能暂时重名或没有在用账户。账目仍保留，界面将引导恢复。
- 清演示沿用现有规则，改名保留，未改的演示期初和预算清零。停用或删除的版本保留原时间戳。同步码接入已有账本与给当前账本新开同步是两个入口，后一种操作按现有测试保留本机撤销。
- 账目关联的权威字段仍为 `Transaction.linkedJournalId`。没有新增索引，记事侧提交完整列表时扫描账目，只更新关联有变化的行。
