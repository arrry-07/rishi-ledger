package dev.rishi.ledger.core.model

import kotlinx.serialization.json.JsonPrimitive
import java.time.LocalDate
import kotlin.random.Random

object DefaultSeedData {
    fun defaultAccounts(nowMs: Long): List<Account> = listOf(
        Account("account-wechat", "微信", AccountKind.WECHAT, 42000, true, 1, nowMs, null),
        Account("account-alipay", "支付宝", AccountKind.ALIPAY, 168000, true, 2, nowMs, null),
        Account("account-bank", "银行卡", AccountKind.BANK, 320000, true, 3, nowMs, null),
        Account("account-cash", "现金", AccountKind.CASH, 18000, true, 4, nowMs, null),
    )

    fun defaultCategories(nowMs: Long): List<Category> = listOf(
        Category("cat-food", "餐饮", CategoryFlow.EXPENSE, "food", "food", 90000, 1, nowMs, null),
        Category("cat-transport", "交通出行", CategoryFlow.EXPENSE, "move", "move", 35000, 2, nowMs, null),
        Category("cat-digital", "日用数码", CategoryFlow.EXPENSE, "digital", "digital", 50000, 3, nowMs, null),
        Category("cat-housing", "居住", CategoryFlow.EXPENSE, "home", "home", 80000, 4, nowMs, null),
        Category("cat-fun", "娱乐", CategoryFlow.EXPENSE, "fun", "fun", 30000, 5, nowMs, null),
        Category("cat-social", "社交聚餐", CategoryFlow.EXPENSE, "social", "social", 60000, 6, nowMs, null),
        Category("cat-learning", "学习成长", CategoryFlow.EXPENSE, "learn", "learn", 50000, 7, nowMs, null),
        Category("cat-other", "其他", CategoryFlow.EXPENSE, "other", "other", null, 8, nowMs, null),
        Category("cat-living", "生活费", CategoryFlow.INCOME, "income", "learn", null, 9, nowMs, null),
        Category("cat-income", "工资", CategoryFlow.INCOME, "income", "learn", null, 10, nowMs, null),
        Category("cat-refund", "退款", CategoryFlow.INCOME, "income", "learn", null, 11, nowMs, null),
        Category("cat-other-income", "其他收入", CategoryFlow.INCOME, "income", "learn", null, 12, nowMs, null),
        Category("cat-transfer", "内部转账", CategoryFlow.EXPENSE, "swapmoney", "other", null, 13, nowMs, null),
    )

    fun createDemoSnapshot(today: LocalDate = LocalDate.now(), nowMs: Long = System.currentTimeMillis()): LedgerSnapshot {
        val accounts = defaultAccounts(nowMs)
        val categories = defaultCategories(nowMs)
        fun d(offset: Long) = today.minusDays(offset).toString()

        val txs = listOf(
            Transaction("demo-tx-0", d(0), "12:18", FlowType.EXPENSE, 2600, "cat-food", "account-wechat", null, "午餐盖饭与热汤", emptyList(), false, null, emptyList(), RecordSource.MANUAL, null, null, nowMs - 1000, null),
            Transaction("demo-tx-1", d(0), "08:35", FlowType.EXPENSE, 1450, "cat-food", "account-wechat", null, "美式咖啡与牛角包", listOf("值得"), true, null, emptyList(), RecordSource.MANUAL, null, null, nowMs - 2000, null),
            Transaction("demo-tx-2", d(0), "08:12", FlowType.EXPENSE, 400, "cat-transport", "account-alipay", null, "早班地铁", emptyList(), false, null, emptyList(), RecordSource.MANUAL, null, null, nowMs - 3000, null),
            Transaction("demo-tx-3", d(1), "19:20", FlowType.EXPENSE, 7300, "cat-social", "account-alipay", null, "给朋友的生日小礼物", listOf("值得"), true, null, emptyList(), RecordSource.MANUAL, null, null, nowMs - 86_400_000, null),
            Transaction("demo-tx-4", d(2), "18:40", FlowType.EXPENSE, 3800, "cat-food", "account-wechat", null, "食堂砂锅面", emptyList(), false, null, emptyList(), RecordSource.MANUAL, null, null, nowMs - 2 * 86_400_000, null),
            Transaction("demo-tx-5", d(3), "14:15", FlowType.EXPENSE, 2800, "cat-transport", "account-wechat", null, "去书店打车", emptyList(), false, null, emptyList(), RecordSource.MANUAL, null, null, nowMs - 3 * 86_400_000, null),
            Transaction("demo-tx-6", d(4), "15:10", FlowType.EXPENSE, 11800, "cat-learning", "account-alipay", null, "参考书与装订打印", listOf("值得"), true, null, emptyList(), RecordSource.MANUAL, null, null, nowMs - 4 * 86_400_000, null),
            Transaction("demo-tx-7", d(6), "11:00", FlowType.TRANSFER, 40000, "cat-transfer", "account-bank", "account-alipay", "银行卡转入支付宝", listOf("账户整理"), false, null, emptyList(), RecordSource.MANUAL, null, null, nowMs - 6 * 86_400_000, null),
            Transaction("demo-tx-8", d(8), "10:00", FlowType.INCOME, 65000, "cat-income", "account-bank", null, "助教课时费", emptyList(), false, null, emptyList(), RecordSource.MANUAL, null, null, nowMs - 8 * 86_400_000, null),
            Transaction("demo-tx-9", d(10), "20:05", FlowType.EXPENSE, 5500, "cat-food", "account-wechat", null, "和同学吃面讨论毕设", listOf("值得"), true, "demo-journal-3", emptyList(), RecordSource.MANUAL, null, null, nowMs - 10 * 86_400_000, null),
            Transaction("demo-tx-10", d(12), "16:20", FlowType.EXPENSE, 8600, "cat-digital", "account-alipay", null, "桌面磁吸支架", emptyList(), false, null, emptyList(), RecordSource.MANUAL, null, null, nowMs - 12 * 86_400_000, null),
            Transaction("demo-tx-11", d(15), "09:00", FlowType.INCOME, 280000, "cat-living", "account-bank", null, "本月生活费", emptyList(), false, null, emptyList(), RecordSource.MANUAL, null, null, nowMs - 15 * 86_400_000, null),
        )

        val journals = listOf(
            JournalEntry("demo-journal-1", d(0), "冬日安静的一天", "早上喝了热美式，下午把重要模块整理清爽，心情很平静。", "充实", listOf("日常"), emptyList(), listOf("demo-tx-1"), true, nowMs - 500, null),
            JournalEntry("demo-journal-2", d(4), "把难啃的章节读懂了", "在图书馆坐了一整个下午，终于理清底层协议，做了几页笔记。", "充实", listOf("成长"), emptyList(), listOf("demo-tx-6"), true, nowMs - 4 * 86_400_000, null),
            JournalEntry("demo-journal-3", d(10), "讨论毕业设计的晚上", "一碗热面和一场很长的讨论，对下一步方向更明确了。", "平静", listOf("人与人"), emptyList(), listOf("demo-tx-9"), true, nowMs - 10 * 86_400_000, null),
        )

        val rules = listOf(
            RecurringRule("rule-living", "每月生活费", CategoryFlow.INCOME, 280000, "cat-living", "account-bank", RecurringCadence.MONTHLY, 1, false, true, d(30), d(15), nowMs, null),
            RecurringRule("rule-campus-net", "校园网", CategoryFlow.EXPENSE, 3000, "cat-housing", "account-wechat", RecurringCadence.MONTHLY, 8, false, true, d(30), null, nowMs, null),
        )

        val goals = listOf(
            SavingsGoal(
                id = "goal-trip",
                name = "去海边看一次日落",
                targetCents = 300000,
                currentCents = 128000,
                deadline = today.plusDays(92).toString(),
                linkedAccountId = "account-bank",
                deposits = listOf(
                    SavingsDeposit("deposit-1", d(20), 50000, "月初留出的部分", nowMs - 20 * 86_400_000, null)
                ),
                boughtAt = null,
                updatedAt = nowMs,
                deletedAt = null,
            )
        )

        val meta = listOf(
            AppMetaRecord("monthlyBudgetCents", JsonPrimitive(250000), nowMs),
        )

        return LedgerSnapshot(
            accounts = accounts,
            categories = categories,
            transactions = txs,
            journalEntries = journals,
            assets = emptyList(),
            recurringRules = rules,
            savingsGoals = goals,
            meta = meta,
        )
    }

    /** Phase 0 5,000 条压测数据集生成器（用于测试 120Hz 滚动与 Room/FTS5 性能） */
    fun createBenchmarkTransactions(
        count: Int = 5_000,
        today: LocalDate = LocalDate.now(),
        nowMs: Long = System.currentTimeMillis(),
    ): List<Transaction> {
        val rng = Random(20261228)
        val expenseCats = listOf("cat-food", "cat-transport", "cat-digital", "cat-housing", "cat-fun", "cat-social", "cat-learning", "cat-other")
        val accounts = listOf("account-wechat", "account-alipay", "account-bank", "account-cash")
        val notes = listOf(
            "早餐豆浆油条", "午餐盖饭", "手冲咖啡", "晚班地铁", "书店购书", "聚餐火锅",
            "日用补货", "话费充值", "打印讲义", "水果酸奶", "电影票", "理发",
        )
        return List(count) { idx ->
            val dayOffset = (idx / 6).toLong()
            val date = today.minusDays(dayOffset).toString()
            val hour = 7 + (idx * 3) % 15
            val minute = (idx * 17) % 60
            val isIncome = idx % 29 == 0
            val type = if (isIncome) FlowType.INCOME else FlowType.EXPENSE
            val catId = if (isIncome) "cat-income" else expenseCats[idx % expenseCats.size]
            val amount = if (isIncome) (20000 + rng.nextInt(180000)).toLong() else (350 + rng.nextInt(16000)).toLong()
            val worthy = !isIncome && idx % 9 == 0
            Transaction(
                id = "bench-tx-$idx",
                date = date,
                time = "${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}",
                type = type,
                amountCents = amount,
                categoryId = catId,
                accountId = accounts[idx % accounts.size],
                targetAccountId = null,
                note = "${notes[idx % notes.size]} #${idx + 1}",
                tags = if (worthy) listOf("值得") else emptyList(),
                worthy = worthy,
                linkedJournalId = null,
                assetIds = emptyList(),
                source = RecordSource.MANUAL,
                fingerprint = null,
                importBatchId = null,
                updatedAt = nowMs - idx * 1000L,
                deletedAt = null,
            )
        }
    }
}
