package dev.rishi.ledger.core.database

import android.content.Context
import androidx.room.withTransaction
import dev.rishi.ledger.core.cryptosync.CloudApiResult
import dev.rishi.ledger.core.cryptosync.CloudCrypto
import dev.rishi.ledger.core.cryptosync.CloudSyncHttpClient
import dev.rishi.ledger.core.cryptosync.LedgerCanonicalJson
import dev.rishi.ledger.core.cryptosync.LedgerNormalize
import dev.rishi.ledger.core.cryptosync.MergeEngine
import dev.rishi.ledger.core.model.Account
import dev.rishi.ledger.core.model.AccountKind
import dev.rishi.ledger.core.model.AppMetaRecord
import dev.rishi.ledger.core.model.AutoBookPendingItem
import dev.rishi.ledger.core.model.Category
import dev.rishi.ledger.core.model.CategoryFlow
import dev.rishi.ledger.core.model.DefaultSeedData
import dev.rishi.ledger.core.model.FlowType
import dev.rishi.ledger.core.model.JournalEntry
import dev.rishi.ledger.core.model.LedgerSnapshot
import dev.rishi.ledger.core.model.MediaAsset
import dev.rishi.ledger.core.model.Money
import dev.rishi.ledger.core.model.ProtocolConstants
import dev.rishi.ledger.core.model.RecordSource
import dev.rishi.ledger.core.model.RecurringCadence
import dev.rishi.ledger.core.model.RecurringRule
import dev.rishi.ledger.core.model.SavingsDeposit
import dev.rishi.ledger.core.model.SavingsGoal
import dev.rishi.ledger.core.model.ThemeMode
import dev.rishi.ledger.core.model.Transaction
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import java.io.File
import java.math.BigInteger
import java.util.UUID

enum class SyncPhase { IDLE, SYNCING, OFFLINE, ERROR }

data class CloudSyncStatus(
    val enabled: Boolean = false,
    val username: String? = null,
    val phase: SyncPhase = SyncPhase.IDLE,
    val lastSyncedAt: Long? = null,
    val lastError: String? = null,
    val revision: Long? = null,
)

class LedgerRepository(
    private val context: Context,
    private val db: RishiDatabase,
) {
    private val dao = db.ledgerDao()
    private val syncMutex = Mutex()
    private val json = Json { ignoreUnknownKeys = true; explicitNulls = false }
    private val mediaDir: File by lazy { File(context.filesDir, "media").apply { mkdirs() } }

    // --- Live Flows ---
    val accountsFlow: Flow<List<Account>> = dao.observeLiveAccounts().map { list -> list.map(::toAccount) }
    val categoriesFlow: Flow<List<Category>> = dao.observeLiveCategories().map { list -> list.map(::toCategory) }
    val liveTransactionsFlow: Flow<List<Transaction>> = dao.observeAllLiveTransactions().map { list -> list.map(::toTransaction) }
    val deletedTransactionsFlow: Flow<List<Transaction>> = dao.observeDeletedTransactions().map { list -> list.map(::toTransaction) }
    val liveJournalsFlow: Flow<List<JournalEntry>> = dao.observeLiveJournals().map { list -> list.map(::toJournal) }
    val liveAssetsFlow: Flow<List<MediaAsset>> = dao.observeLiveAssets().map { list -> list.map(::toAsset) }
    val liveRecurringRulesFlow: Flow<List<RecurringRule>> = dao.observeLiveRecurringRules().map { list -> list.map(::toRecurringRule) }

    val liveSavingsGoalsFlow: Flow<List<SavingsGoal>> = combine(
        dao.observeLiveGoals(),
        dao.observeAllDeposits(),
    ) { goals, deposits ->
        val byGoal = deposits.groupBy { it.goalId }
        goals.map { g -> toSavingsGoal(g, byGoal[g.id].orEmpty()) }
    }

    val monthlyBudgetCentsFlow: Flow<Long> = dao.observeAllMeta().map { list ->
        val row = list.firstOrNull { it.key == "monthlyBudgetCents" }
        row?.let { runCatching { json.parseToJsonElement(it.valueJson) as? JsonPrimitive }.getOrNull()?.longOrNull } ?: 250_000L
    }

    /** 读取指定日期的五相心情（0..5）与「今日一句话」，与 Web 端 meta["day:<date>"] 完全兼容。 */
    fun observeDayMeta(date: String): Flow<Pair<Int, String>> = dao.observeAllMeta().map { list ->
        val row = list.firstOrNull { it.key == "day:$date" } ?: return@map (0 to "")
        val obj = runCatching { json.parseToJsonElement(row.valueJson) as? JsonObject }.getOrNull()
            ?: return@map (0 to "")
        val mood = (obj["mood"] as? JsonPrimitive)?.intOrNull?.coerceIn(-1, 5) ?: 0
        val line = (obj["line"] as? JsonPrimitive)?.contentOrNull.orEmpty()
        mood to line
    }

    /** 一次性观察所有已记录日期的五相心情与当日一句话，供今日页「本周活页周刊」直接聚合近 7 天节律。 */
    fun observeAllDayMeta(): Flow<Map<String, Pair<Int, String>>> = dao.observeAllMeta().map { list ->
        buildMap {
            for (row in list) {
                if (!row.key.startsWith("day:")) continue
                val date = row.key.removePrefix("day:")
                if (date.length != 10) continue
                val obj = runCatching { json.parseToJsonElement(row.valueJson) as? JsonObject }.getOrNull() ?: continue
                val mood = (obj["mood"] as? JsonPrimitive)?.intOrNull?.coerceIn(-1, 5) ?: 0
                val line = (obj["line"] as? JsonPrimitive)?.contentOrNull.orEmpty()
                put(date, mood to line)
            }
        }
    }

    val themeModeFlow: Flow<ThemeMode> = dao.observeLocalState().map { list ->
        when (list.firstOrNull { it.key == "themeMode" }?.valueJson) {
            "PAPER" -> ThemeMode.PAPER
            "CHARCOAL" -> ThemeMode.CHARCOAL
            else -> ThemeMode.SYSTEM
        }
    }

    val hapticsEnabledFlow: Flow<Boolean> = dao.observeLocalState().map { list ->
        list.firstOrNull { it.key == "hapticsEnabled" }?.valueJson?.toBooleanStrictOrNull() ?: true
    }

    val biometricLockEnabledFlow: Flow<Boolean> = dao.observeLocalState().map { list ->
        list.firstOrNull { it.key == "biometricLockEnabled" }?.valueJson?.toBooleanStrictOrNull() ?: false
    }

    val pendingAutoBookFlow: Flow<List<AutoBookPendingItem>> = dao.observeLocalState().map { list ->
        val raw = list.firstOrNull { it.key == "autoBookPending" }?.valueJson ?: return@map emptyList()
        runCatching { json.decodeFromString(ListSerializer(AutoBookPendingItem.serializer()), raw) }.getOrDefault(emptyList())
    }

    fun observeTransactionsForDate(date: String): Flow<List<Transaction>> =
        dao.observeTransactionsByDate(date).map { it.map(::toTransaction) }

    fun observeTransactionsInMonth(yearMonth: String): Flow<List<Transaction>> =
        dao.observeTransactionsInRange("$yearMonth-01", "$yearMonth-31").map { it.map(::toTransaction) }

    fun observeMonthExpenseCents(yearMonth: String): Flow<Long> =
        dao.observeExpenseAmountsInRange("$yearMonth-01", "$yearMonth-31").map { Money.safeSumCents(it) }

    fun observeMonthIncomeCents(yearMonth: String): Flow<Long> =
        dao.observeIncomeAmountsInRange("$yearMonth-01", "$yearMonth-31").map { Money.safeSumCents(it) }

    suspend fun searchTransactionsFts(keyword: String): List<Transaction> =
        dao.searchTransactionsRaw(RishiDatabase.buildFtsTransactionQuery(keyword)).map(::toTransaction)

    // --- Seeding & Benchmark ---
    suspend fun ensureInitialized() {
        if (dao.getAllAccounts().isEmpty() && dao.getAllCategories().isEmpty()) {
            val demo = DefaultSeedData.createDemoSnapshot()
            replaceAllFromSnapshot(demo, keepLocalState = true)
            setLocalState("demoMode", "loaded")
        }
    }

    suspend fun loadBenchmark5000() {
        val now = System.currentTimeMillis()
        val accounts = DefaultSeedData.defaultAccounts(now)
        val categories = DefaultSeedData.defaultCategories(now)
        val benchTxs = DefaultSeedData.createBenchmarkTransactions(5_000, nowMs = now)
        val demo = DefaultSeedData.createDemoSnapshot(nowMs = now)
        replaceAllFromSnapshot(
            demo.copy(accounts = accounts, categories = categories, transactions = benchTxs),
            keepLocalState = true,
        )
        setLocalState("demoMode", "benchmark_5000")
    }

    suspend fun clearToEmptyLedger() {
        val now = System.currentTimeMillis()
        val accounts = DefaultSeedData.defaultAccounts(now)
        val categories = DefaultSeedData.defaultCategories(now)
        replaceAllFromSnapshot(
            LedgerSnapshot(
                accounts = accounts,
                categories = categories,
                meta = listOf(AppMetaRecord("monthlyBudgetCents", JsonPrimitive(250_000L), now)),
            ),
            keepLocalState = true,
        )
        setLocalState("demoMode", "empty")
    }

    // --- CRUD with Safe Bounds & Positive Tombstones ---
    suspend fun addTransaction(tx: Transaction) {
        val safe = tx.copy(
            amountCents = ProtocolConstants.clampSafeCents(tx.amountCents),
            updatedAt = ProtocolConstants.clampTimestamp(tx.updatedAt),
            deletedAt = tx.deletedAt?.takeIf { it > 0L }?.let(ProtocolConstants::clampTimestamp),
        )
        dao.upsertTransaction(toEntity(safe))
    }

    suspend fun addTransactions(list: List<Transaction>) {
        dao.upsertTransactions(list.map { tx ->
            toEntity(
                tx.copy(
                    amountCents = ProtocolConstants.clampSafeCents(tx.amountCents),
                    updatedAt = ProtocolConstants.clampTimestamp(tx.updatedAt),
                    deletedAt = tx.deletedAt?.takeIf { it > 0L }?.let(ProtocolConstants::clampTimestamp),
                )
            )
        })
    }

    suspend fun toggleWorthy(txId: String) = db.withTransaction {
        val cur = dao.getTransactionById(txId) ?: return@withTransaction
        if (cur.deletedAt != null && cur.deletedAt > 0L) return@withTransaction
        val now = maxOf(ProtocolConstants.clampTimestamp(System.currentTimeMillis()), ProtocolConstants.clampTimestamp(cur.updatedAt + 1L))
        dao.upsertTransaction(cur.copy(worthy = !cur.worthy, updatedAt = now))
    }

    suspend fun updateTransactionNote(txId: String, newNote: String): Boolean {
        val trimmed = newNote.trim()
        if (trimmed.isEmpty()) return false
        return db.withTransaction {
            val cur = dao.getTransactionById(txId) ?: return@withTransaction false
            if (cur.deletedAt != null && cur.deletedAt > 0L) return@withTransaction false
            val now = maxOf(ProtocolConstants.clampTimestamp(System.currentTimeMillis()), ProtocolConstants.clampTimestamp(cur.updatedAt + 1L))
            dao.upsertTransaction(cur.copy(note = trimmed, updatedAt = now))
            true
        }
    }

    suspend fun softDeleteTransaction(txId: String): Transaction? = db.withTransaction {
        val cur = dao.getTransactionById(txId) ?: return@withTransaction null
        val prev = toTransaction(cur)
        val now = maxOf(ProtocolConstants.positiveDeletedAt(System.currentTimeMillis()), ProtocolConstants.positiveDeletedAt(cur.updatedAt + 1L))
        dao.upsertTransaction(cur.copy(deletedAt = now, updatedAt = now))
        prev
    }

    suspend fun restoreTransaction(txId: String) = db.withTransaction {
        val cur = dao.getTransactionById(txId) ?: return@withTransaction
        val now = maxOf(ProtocolConstants.clampTimestamp(System.currentTimeMillis()), ProtocolConstants.clampTimestamp(cur.updatedAt + 1L))
        dao.upsertTransaction(cur.copy(deletedAt = null, updatedAt = now))
    }

    suspend fun permanentlyDeleteTransaction(txId: String) {
        dao.deleteTransactionById(txId)
    }

    suspend fun emptyTrash() {
        dao.deleteAllDeletedTransactions()
    }

    suspend fun addJournal(entry: JournalEntry) {
        dao.upsertJournal(
            toEntity(
                entry.copy(
                    updatedAt = ProtocolConstants.clampTimestamp(entry.updatedAt),
                    deletedAt = entry.deletedAt?.takeIf { it > 0L }?.let(ProtocolConstants::clampTimestamp),
                )
            )
        )
    }

    suspend fun softDeleteJournal(journalId: String): JournalEntry? {
        val cur = dao.getJournalById(journalId) ?: return null
        val prev = toJournal(cur)
        val now = ProtocolConstants.positiveDeletedAt(System.currentTimeMillis())
        dao.upsertJournal(cur.copy(deletedAt = now, updatedAt = now))
        return prev
    }

    suspend fun restoreJournal(journalId: String) {
        val cur = dao.getJournalById(journalId) ?: return
        val now = ProtocolConstants.clampTimestamp(System.currentTimeMillis())
        dao.upsertJournal(cur.copy(deletedAt = null, updatedAt = now))
    }

    suspend fun softDeleteSavingsGoal(goalId: String) {
        val cur = dao.getAllGoals().firstOrNull { it.id == goalId } ?: return
        val now = ProtocolConstants.positiveDeletedAt(System.currentTimeMillis())
        dao.upsertGoals(listOf(cur.copy(deletedAt = now, updatedAt = now)))
    }

    suspend fun softDeleteRecurringRule(ruleId: String) {
        val cur = dao.getAllRecurringRules().firstOrNull { it.id == ruleId } ?: return
        val now = ProtocolConstants.positiveDeletedAt(System.currentTimeMillis())
        dao.upsertRecurringRule(cur.copy(deletedAt = now, updatedAt = now))
    }

    suspend fun softDeleteCategory(catId: String) {
        val cur = dao.getAllCategories().firstOrNull { it.id == catId } ?: return
        val now = ProtocolConstants.positiveDeletedAt(System.currentTimeMillis())
        dao.upsertCategories(listOf(cur.copy(deletedAt = now, updatedAt = now)))
    }

    suspend fun softDeleteAccount(accId: String) {
        val cur = dao.getAllAccounts().firstOrNull { it.id == accId } ?: return
        val now = ProtocolConstants.positiveDeletedAt(System.currentTimeMillis())
        dao.upsertAccounts(listOf(cur.copy(deletedAt = now, updatedAt = now)))
    }

    suspend fun registerLocalMediaAsset(bytes: ByteArray, mimeType: String = "image/jpeg"): MediaAsset {
        val sha = dev.rishi.ledger.core.cryptosync.CryptoPrimitives.sha256Hex(bytes)
        val file = saveMediaBytes(sha, bytes)
        val now = ProtocolConstants.clampTimestamp(System.currentTimeMillis())
        val existing = dao.getAllAssets().firstOrNull { it.sha256 == sha && (it.deletedAt == null || it.deletedAt <= 0L) }
        if (existing != null) {
            return toAsset(existing)
        }
        val asset = MediaAsset(
            id = "asset-${UUID.randomUUID()}",
            sha256 = sha,
            mimeType = mimeType,
            localPath = file.absolutePath,
            thumbPath = file.absolutePath,
            width = 0,
            height = 0,
            sizeBytes = bytes.size.toLong(),
            createdAt = now,
            updatedAt = now,
            deletedAt = null,
        )
        dao.upsertAssets(listOf(toEntity(asset)))
        return asset
    }

    suspend fun clearSyncMeta() {
        dao.deleteLocalState("lastSyncRevision")
        dao.deleteLocalState("lastLedgerId")
        dao.deleteLocalState("lastSyncedAt")
        dao.deleteLocalState("syncUsername")
    }

    suspend fun addSavingsGoal(name: String, targetCents: Long, initialCents: Long, deadline: String) {
        val now = ProtocolConstants.clampTimestamp(System.currentTimeMillis())
        val safeTarget = ProtocolConstants.clampSafeCents(targetCents)
        val safeInit = ProtocolConstants.clampSafeCents(initialCents)
        val goal = SavingsGoal(
            id = "goal-${UUID.randomUUID()}",
            name = name.trim(),
            targetCents = safeTarget,
            currentCents = safeInit,
            deadline = deadline,
            deposits = emptyList(),
            updatedAt = now,
            deletedAt = null,
        )
        dao.upsertGoals(listOf(toEntity(goal)))
    }

    suspend fun addSavingsDeposit(goalId: String, amountCents: Long, date: String, note: String) {
        db.withTransaction {
            val allGoals = dao.getAllGoals()
            val goalEntity = allGoals.firstOrNull { it.id == goalId } ?: return@withTransaction
            val existingDeposits = dao.getAllDeposits().filter { it.goalId == goalId }
            val now = ProtocolConstants.clampTimestamp(System.currentTimeMillis())
            val safeAmt = ProtocolConstants.clampSafeCents(amountCents)
            val newDep = SavingsDepositEntity(
                id = "dep-${UUID.randomUUID()}",
                goalId = goalId,
                date = date,
                amountCents = safeAmt,
                note = note.trim().ifEmpty { null },
                updatedAt = now,
                deletedAt = null,
            )
            dao.upsertDeposits(listOf(newDep))
            val liveBi = Money.exactSumCents(
                (existingDeposits + newDep).filter { it.deletedAt == null || it.deletedAt <= 0L }.map { it.amountCents }
            )
            val newCurrent = Money.clampSafeBigInt(BigInteger.valueOf(goalEntity.baseCents).add(liveBi))
            dao.upsertGoals(listOf(goalEntity.copy(currentCents = newCurrent, updatedAt = now)))
        }
    }

    suspend fun upsertRecurringRule(rule: RecurringRule) {
        dao.upsertRecurringRule(toEntity(rule))
    }

    suspend fun upsertCategory(cat: Category) {
        dao.upsertCategories(listOf(toEntity(cat)))
    }

    suspend fun upsertAccount(acc: Account) {
        dao.upsertAccounts(listOf(toEntity(acc)))
    }

    suspend fun setMonthlyBudgetCents(cents: Long) {
        val safe = ProtocolConstants.clampSafeCents(cents.coerceAtLeast(0L))
        val now = ProtocolConstants.clampTimestamp(System.currentTimeMillis())
        dao.upsertMeta(LedgerMetaEntity("monthlyBudgetCents", safe.toString(), now))
    }

    /** 局部更新某日的心情或一句话，互不覆盖，与 Web 端 day:<date>（含 -1 特意取消心情）契约完全一致。 */
    suspend fun patchDayMeta(date: String, mood: Int? = null, line: String? = null) {
        val key = "day:$date"
        db.withTransaction {
            val existing = dao.getMeta(key)
            val prevObj = existing?.let { runCatching { json.parseToJsonElement(it.valueJson) as? JsonObject }.getOrNull() }
            val prevMood = (prevObj?.get("mood") as? JsonPrimitive)?.intOrNull?.coerceIn(-1, 5) ?: 0
            val prevLine = (prevObj?.get("line") as? JsonPrimitive)?.contentOrNull.orEmpty()
            val (nextMood, nextLine) = dev.rishi.ledger.core.model.SolarTermsAndQuotes.mergeDayMeta(
                prevMood = prevMood,
                prevLine = prevLine,
                patchMood = mood,
                patchLine = line,
            )
            val payload = buildJsonObject {
                put("mood", nextMood)
                put("line", nextLine)
            }
            val now = ProtocolConstants.clampTimestamp(System.currentTimeMillis())
            val nextUpdated = ProtocolConstants.clampTimestamp(maxOf(now, (existing?.updatedAt ?: 0L) + 1L))
            dao.upsertMeta(LedgerMetaEntity(key, payload.toString(), nextUpdated))
        }
    }

    suspend fun updateCategoryBudget(categoryId: String, budgetCents: Long?) {
        db.withTransaction {
            val cur = dao.getAllCategories().firstOrNull { it.id == categoryId } ?: return@withTransaction
            if (cur.deletedAt != null && cur.deletedAt > 0L) return@withTransaction
            val safe = budgetCents?.takeIf { it > 0L }?.let { ProtocolConstants.clampSafeCents(it) }
            val now = ProtocolConstants.clampTimestamp(System.currentTimeMillis())
            val nextUpdated = ProtocolConstants.clampTimestamp(maxOf(now, cur.updatedAt + 1L))
            dao.upsertCategories(listOf(cur.copy(monthlyBudgetCents = safe, updatedAt = nextUpdated)))
        }
    }

    suspend fun markSavingsGoalBought(
        goalId: String,
        boughtDate: String,
        recordExpense: Boolean,
        accountId: String,
    ): Boolean = db.withTransaction {
        val goal = dao.getAllGoals().firstOrNull { it.id == goalId } ?: return@withTransaction false
        if ((goal.deletedAt != null && goal.deletedAt > 0L) || !goal.boughtAt.isNullOrBlank()) {
            return@withTransaction false
        }
        val now = ProtocolConstants.clampTimestamp(System.currentTimeMillis())
        val nextUpdated = ProtocolConstants.clampTimestamp(maxOf(now, goal.updatedAt + 1L))
        dao.upsertGoals(listOf(goal.copy(boughtAt = boughtDate, updatedAt = nextUpdated)))
        if (recordExpense && goal.currentCents > 0L) {
            val tx = Transaction(
                id = "tx-goal-${UUID.randomUUID()}",
                date = boughtDate,
                time = dev.rishi.ledger.core.model.DateUtils.nowTimeHm(),
                type = FlowType.EXPENSE,
                amountCents = ProtocolConstants.clampSafeCents(goal.currentCents),
                categoryId = "cat-other",
                accountId = accountId,
                note = "攒钱达成：${goal.name}",
                tags = listOf("攒钱达成"),
                worthy = true,
                assetIds = emptyList(),
                source = RecordSource.MANUAL,
                updatedAt = nextUpdated,
                deletedAt = null,
            )
            dao.upsertTransaction(toEntity(tx))
        }
        true
    }

    // --- Local Preferences & Pending Auto-Bookkeeping ---
    suspend fun setThemeMode(mode: ThemeMode) = setLocalState("themeMode", mode.name)
    suspend fun setHapticsEnabled(enabled: Boolean) = setLocalState("hapticsEnabled", enabled.toString())
    suspend fun setBiometricLockEnabled(enabled: Boolean) = setLocalState("biometricLockEnabled", enabled.toString())

    suspend fun setLocalState(key: String, value: String) {
        dao.upsertLocalState(LocalStateEntity(key, value, System.currentTimeMillis()))
    }

    suspend fun getLocalState(key: String): String? = dao.getLocalState(key)?.valueJson

    suspend fun enqueueAutoBookItem(item: AutoBookPendingItem) {
        val current = getLocalState("autoBookPending")?.let {
            runCatching { json.decodeFromString(ListSerializer(AutoBookPendingItem.serializer()), it) }.getOrDefault(emptyList())
        }.orEmpty()
        if (current.any { it.fingerprint == item.fingerprint }) return
        val updated = (listOf(item) + current).take(200)
        setLocalState("autoBookPending", json.encodeToString(ListSerializer(AutoBookPendingItem.serializer()), updated))
    }

    suspend fun removeAutoBookItem(id: String) {
        val current = getLocalState("autoBookPending")?.let {
            runCatching { json.decodeFromString(ListSerializer(AutoBookPendingItem.serializer()), it) }.getOrDefault(emptyList())
        }.orEmpty()
        val updated = current.filterNot { it.id == id }
        setLocalState("autoBookPending", json.encodeToString(ListSerializer(AutoBookPendingItem.serializer()), updated))
    }

    // --- Snapshot Export / Import / Atomic Cloud Merge ---
    suspend fun exportSnapshot(): LedgerSnapshot {
        val goals = dao.getAllGoals()
        val depositsByGoal = dao.getAllDeposits().groupBy { it.goalId }
        val meta = dao.getAllMeta().map { m ->
            AppMetaRecord(
                key = m.key,
                value = runCatching { json.parseToJsonElement(m.valueJson) }.getOrDefault(JsonPrimitive(m.valueJson)),
                updatedAt = m.updatedAt,
            )
        }
        return LedgerSnapshot(
            accounts = dao.getAllAccounts().map(::toAccount),
            categories = dao.getAllCategories().map(::toCategory),
            transactions = dao.getAllTransactions().map(::toTransaction),
            journalEntries = dao.getAllJournals().map(::toJournal),
            assets = dao.getAllAssets().map(::toAsset),
            recurringRules = dao.getAllRecurringRules().map(::toRecurringRule),
            savingsGoals = goals.map { toSavingsGoal(it, depositsByGoal[it.id].orEmpty()) },
            meta = meta,
        )
    }

    suspend fun replaceAllFromSnapshot(snapshot: LedgerSnapshot, keepLocalState: Boolean = true) {
        db.withTransaction {
            dao.deleteAllAccounts()
            dao.deleteAllCategories()
            dao.deleteAllTransactions()
            dao.deleteAllJournals()
            dao.deleteAllAssets()
            dao.deleteAllRecurringRules()
            dao.deleteAllGoals()
            dao.deleteAllDeposits()
            dao.deleteAllMeta()

            dao.upsertAccounts(snapshot.accounts.map(::toEntity))
            dao.upsertCategories(snapshot.categories.map(::toEntity))
            dao.upsertTransactions(snapshot.transactions.map(::toEntity))
            dao.upsertJournals(snapshot.journalEntries.map(::toEntity))
            dao.upsertAssets(snapshot.assets.map(::toEntity))
            dao.upsertRecurringRules(snapshot.recurringRules.map(::toEntity))
            dao.upsertGoals(snapshot.savingsGoals.map(::toEntity))
            val deposits = snapshot.savingsGoals.flatMap { g -> g.deposits.map { d -> toEntity(g.id, d) } }
            dao.upsertDeposits(deposits)
            dao.upsertMetaList(snapshot.meta.map { m ->
                LedgerMetaEntity(m.key, LedgerCanonicalJson.encodeJsonElement(m.value), m.updatedAt)
            })
        }
        if (!keepLocalState) {
            dao.deleteLocalState("lastSyncRevision")
        }
    }

    /**
     * 单事务双向云同步（Mutex 串行防并发写回、事务内校验当前会话活性防切换串账、保留本机 media_assets、412 冲突最多重试 3 次）。
     */
    suspend fun syncWithCloud(
        client: CloudSyncHttpClient,
        syncCode: String,
        setupCodeForCreate: String? = null,
        hasLocalDirtyChanges: Boolean = true,
        isSessionStillActive: () -> Boolean = { true },
    ): CloudApiResult<Long> = syncMutex.withLock {
        if (!isSessionStillActive()) {
            return@withLock CloudApiResult.Error("sync_session_changed", 409)
        }
        val creds = CloudCrypto.deriveSyncCredentials(syncCode)
        val lastLedgerId = getLocalState("lastLedgerId")
        val revision = if (lastLedgerId == creds.ledgerId) getLocalState("lastSyncRevision")?.toLongOrNull() else null
        val ifNoneMatch = if (!hasLocalDirtyChanges && revision != null) revision else null

        for (attempt in 0 until 3) {
            if (!isSessionStillActive()) {
                return@withLock CloudApiResult.Error("sync_session_changed", 409)
            }
            val probeEtag = if (attempt == 0) ifNoneMatch else null
            when (val pulled = client.getLedger(creds.accessToken, creds.encryptionKey, ifNoneMatchRevision = probeEtag)) {
                is CloudApiResult.Success -> {
                    val remoteRev = pulled.revision
                    val merged = db.withTransaction {
                        if (!isSessionStillActive()) return@withTransaction null
                        val local = exportSnapshot()
                        val res = MergeEngine.mergeLedgers(local, pulled.data).snapshot
                        // Preserve local media assets (cloud never uploads blobs)
                        val withLocalAssets = res.copy(assets = local.assets)
                        replaceAllFromSnapshot(withLocalAssets, keepLocalState = true)
                        withLocalAssets
                    } ?: return@withLock CloudApiResult.Error("sync_session_changed", 409)
                    if (!isSessionStillActive()) {
                        return@withLock CloudApiResult.Error("sync_session_changed", 409)
                    }
                    when (val pushed = client.putLedger(creds.accessToken, creds.encryptionKey, merged, expectedRevision = remoteRev)) {
                        is CloudApiResult.Success -> {
                            if (!isSessionStillActive()) {
                                return@withLock CloudApiResult.Error("sync_session_changed", 409)
                            }
                            setLocalState("lastSyncRevision", pushed.data.toString())
                            setLocalState("lastLedgerId", creds.ledgerId)
                            setLocalState("lastSyncedAt", System.currentTimeMillis().toString())
                            return@withLock pushed
                        }
                        is CloudApiResult.Conflict -> continue
                        else -> return@withLock pushed
                    }
                }
                is CloudApiResult.NotFound -> {
                    val local = exportSnapshot()
                    if (!isSessionStillActive()) {
                        return@withLock CloudApiResult.Error("sync_session_changed", 409)
                    }
                    when (val created = client.putLedger(creds.accessToken, creds.encryptionKey, local, expectedRevision = null, setupCode = setupCodeForCreate)) {
                        is CloudApiResult.Success -> {
                            if (!isSessionStillActive()) {
                                return@withLock CloudApiResult.Error("sync_session_changed", 409)
                            }
                            setLocalState("lastSyncRevision", created.data.toString())
                            setLocalState("lastLedgerId", creds.ledgerId)
                            setLocalState("lastSyncedAt", System.currentTimeMillis().toString())
                            return@withLock created
                        }
                        is CloudApiResult.Conflict -> continue
                        else -> return@withLock created
                    }
                }
                is CloudApiResult.NotModified -> {
                    return@withLock CloudApiResult.Success(revision ?: 0L, revision = revision)
                }
                is CloudApiResult.Conflict -> continue
                is CloudApiResult.Error -> return@withLock pulled
            }
        }
        return@withLock CloudApiResult.Conflict
    }

    fun saveMediaBytes(sha256: String, bytes: ByteArray): File {
        val target = File(mediaDir, "$sha256.webp")
        target.writeBytes(bytes)
        return target
    }

    fun readMediaBytes(asset: MediaAsset): ByteArray? {
        val file = if (asset.localPath.isNotEmpty()) File(asset.localPath) else File(mediaDir, "${asset.sha256}.webp")
        return if (file.exists()) file.readBytes() else null
    }

    // --- Entity <-> Domain Mappers ---
    private fun encodeStrings(list: List<String>): String = json.encodeToString(ListSerializer(String.serializer()), list)
    private fun decodeStrings(raw: String): List<String> =
        runCatching { json.decodeFromString(ListSerializer(String.serializer()), raw) }.getOrDefault(emptyList())

    private fun toAccount(e: AccountEntity) = Account(
        e.id, e.name, AccountKind.fromWire(e.kind), e.initialBalanceCents, e.includeInNetWorth, e.sortOrder, e.updatedAt, e.deletedAt
    )
    private fun toEntity(m: Account) = AccountEntity(
        m.id, m.name, m.kind.wireName(), m.initialBalanceCents, m.includeInNetWorth, m.sortOrder, m.updatedAt, m.deletedAt
    )

    private fun toCategory(e: CategoryEntity) = Category(
        e.id, e.name, CategoryFlow.fromWire(e.flow), e.icon, e.colorToken, e.monthlyBudgetCents, e.sortOrder, e.updatedAt, e.deletedAt
    )
    private fun toEntity(m: Category) = CategoryEntity(
        m.id, m.name, m.flow.wireName(), m.icon, m.colorToken, m.monthlyBudgetCents, m.sortOrder, m.updatedAt, m.deletedAt
    )

    private fun toTransaction(e: TransactionEntity) = Transaction(
        id = e.id,
        date = e.date,
        time = e.time,
        type = FlowType.fromWire(e.type),
        amountCents = e.amountCents,
        categoryId = e.categoryId,
        accountId = e.accountId,
        targetAccountId = e.targetAccountId,
        note = e.note,
        tags = decodeStrings(e.tagsJson),
        worthy = e.worthy,
        linkedJournalId = e.linkedJournalId,
        assetIds = decodeStrings(e.assetIdsJson),
        source = RecordSource.fromWire(e.source),
        fingerprint = e.fingerprint,
        importBatchId = e.importBatchId,
        updatedAt = e.updatedAt,
        deletedAt = e.deletedAt,
    )
    private fun toEntity(m: Transaction) = TransactionEntity(
        id = m.id,
        date = m.date,
        time = m.time,
        type = m.type.wireName(),
        amountCents = m.amountCents,
        categoryId = m.categoryId,
        accountId = m.accountId,
        targetAccountId = m.targetAccountId,
        note = m.note,
        tagsJson = encodeStrings(m.tags),
        worthy = m.worthy,
        linkedJournalId = m.linkedJournalId,
        assetIdsJson = encodeStrings(m.assetIds ?: emptyList()),
        source = m.source.wireName(),
        fingerprint = m.fingerprint,
        importBatchId = m.importBatchId,
        updatedAt = m.updatedAt,
        deletedAt = m.deletedAt,
    )

    private fun toJournal(e: JournalEntity) = JournalEntry(
        e.id, e.date, e.title, e.body, e.mood, decodeStrings(e.tagsJson), decodeStrings(e.assetIdsJson), decodeStrings(e.linkedTxIdsJson), e.highlight, e.updatedAt, e.deletedAt
    )
    private fun toEntity(m: JournalEntry) = JournalEntity(
        m.id, m.date, m.title, m.body, m.mood, encodeStrings(m.tags), encodeStrings(m.assetIds), encodeStrings(m.linkedTxIds), m.highlight, m.updatedAt, m.deletedAt
    )

    private fun toAsset(e: MediaAssetEntity) = MediaAsset(
        e.id, e.sha256, e.mimeType, e.width, e.height, e.sizeBytes, e.createdAt, e.updatedAt, e.deletedAt, e.localPath, e.thumbPath
    )
    private fun toEntity(m: MediaAsset) = MediaAssetEntity(
        m.id, m.sha256, m.mimeType, m.localPath, m.thumbPath, m.width, m.height, m.sizeBytes, m.createdAt, m.updatedAt, m.deletedAt
    )

    private fun toRecurringRule(e: RecurringRuleEntity) = RecurringRule(
        e.id, e.title, CategoryFlow.fromWire(e.type), e.amountCents, e.categoryId, e.accountId, RecurringCadence.fromWire(e.cadence), e.dayOfPeriod, e.autoPost, e.enabled, e.startDate, e.lastTriggeredDate, e.updatedAt, e.deletedAt
    )
    private fun toEntity(m: RecurringRule) = RecurringRuleEntity(
        m.id, m.title, m.type.wireName(), m.amountCents, m.categoryId, m.accountId, m.cadence.wireName(), m.dayOfPeriod, m.autoPost, m.enabled, m.startDate, m.lastTriggeredDate, m.updatedAt, m.deletedAt
    )

    private fun toSavingsGoal(e: SavingsGoalEntity, deposits: List<SavingsDepositEntity>): SavingsGoal {
        val depModels = deposits.map { SavingsDeposit(it.id, it.date, it.amountCents, it.note, it.updatedAt, it.deletedAt) }
        val liveBi = Money.exactSumCents(depModels.filter { !it.isDeleted }.map { it.amountCents })
        return SavingsGoal(
            id = e.id,
            name = e.name,
            targetCents = e.targetCents,
            currentCents = Money.clampSafeBigInt(BigInteger.valueOf(e.baseCents).add(liveBi)),
            deadline = e.deadline,
            linkedAccountId = e.linkedAccountId,
            deposits = depModels,
            boughtAt = e.boughtAt,
            updatedAt = e.updatedAt,
            deletedAt = e.deletedAt,
        )
    }
    private fun toEntity(m: SavingsGoal) = SavingsGoalEntity(
        id = m.id,
        name = m.name,
        targetCents = m.targetCents,
        currentCents = m.currentCents,
        baseCents = m.exactBaseCents()
            .coerceIn(BigInteger.valueOf(Long.MIN_VALUE), BigInteger.valueOf(Long.MAX_VALUE))
            .toLong(),
        deadline = m.deadline,
        linkedAccountId = m.linkedAccountId,
        boughtAt = m.boughtAt,
        updatedAt = m.updatedAt,
        deletedAt = m.deletedAt,
    )
    private fun toEntity(goalId: String, d: SavingsDeposit) = SavingsDepositEntity(
        id = d.id,
        goalId = goalId,
        date = d.date,
        amountCents = d.amountCents,
        note = d.note,
        updatedAt = d.updatedAt,
        deletedAt = d.deletedAt,
    )
}
