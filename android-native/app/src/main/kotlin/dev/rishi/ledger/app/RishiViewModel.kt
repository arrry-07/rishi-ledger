package dev.rishi.ledger.app

import android.app.Application
import android.content.Context
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import dev.rishi.ledger.core.cryptosync.ArchiveZip
import dev.rishi.ledger.core.cryptosync.CloudApiResult
import dev.rishi.ledger.core.cryptosync.CloudCrypto
import dev.rishi.ledger.core.cryptosync.CloudSyncHttpClient
import dev.rishi.ledger.core.database.CloudSyncStatus
import dev.rishi.ledger.core.database.LedgerRepository
import dev.rishi.ledger.core.database.RishiDatabase
import dev.rishi.ledger.core.database.SyncPhase
import dev.rishi.ledger.core.model.Account
import dev.rishi.ledger.core.model.AccountKind
import dev.rishi.ledger.core.model.AutoBookPendingItem
import dev.rishi.ledger.core.model.Category
import dev.rishi.ledger.core.model.CategoryFlow
import dev.rishi.ledger.core.model.DateUtils
import dev.rishi.ledger.core.model.FlowType
import dev.rishi.ledger.core.model.JournalEntry
import dev.rishi.ledger.core.model.MediaAsset
import dev.rishi.ledger.core.model.ProtocolConstants
import dev.rishi.ledger.core.model.RecordSource
import dev.rishi.ledger.core.model.RecurringCadence
import dev.rishi.ledger.core.model.RecurringRule
import dev.rishi.ledger.core.model.ThemeMode
import dev.rishi.ledger.core.model.Transaction
import dev.rishi.ledger.feature.quickadd.DraftImageCacheStore
import dev.rishi.ledger.feature.quickadd.QuickAddDraft
import dev.rishi.ledger.feature.quickadd.QuickAddDraftCodec
import dev.rishi.ledger.core.nativesys.AutoBookkeepingNotificationService
import dev.rishi.ledger.core.nativesys.KeystoreVault
import dev.rishi.ledger.core.parser.AiEndpointConfig
import dev.rishi.ledger.core.parser.BillCsvImporter
import dev.rishi.ledger.core.parser.DirectAiClient
import dev.rishi.ledger.core.parser.DueRecurringRule
import dev.rishi.ledger.core.parser.RecurringScheduler
import dev.rishi.ledger.widget.refreshRishiWidgets
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.net.URI
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

data class SnackbarEvent(
    val id: Long = System.nanoTime(),
    val message: String,
    val actionLabel: String? = null,
    val action: (() -> Unit)? = null,
)

@OptIn(ExperimentalCoroutinesApi::class)
class RishiViewModel(application: Application) : AndroidViewModel(application) {
    private val db = RishiDatabase.build(application)
    val repo = LedgerRepository(application, db)
    private val secretVault = KeystoreVault(application)
    private val authSyncEpoch = AtomicLong(0L)
    private val localDirtyForSync = AtomicBoolean(false)
    private var autoSyncJob: Job? = null
    private var searchJob: Job? = null
    private var lastResumeSyncAtMs: Long = 0L

    val aiClient = DirectAiClient()

    val isLabToolsAllowed: Boolean = BuildConfig.DEBUG || BuildConfig.FLAVOR == "next"

    private val lockPrefs = application.getSharedPreferences(LOCK_PREFS_NAME, Context.MODE_PRIVATE)
    private val draftPrefs = application.getSharedPreferences(DRAFT_PREFS_NAME, Context.MODE_PRIVATE)
    private val draftImageStore = DraftImageCacheStore(application.cacheDir)

    private val _quickAddDraft = MutableStateFlow(loadPersistedQuickAddDraft())
    val quickAddDraft: StateFlow<QuickAddDraft> = _quickAddDraft.asStateFlow()

    private val _draftReceiptBytes = MutableStateFlow(draftImageStore.readReceipt())
    val draftReceiptBytes: StateFlow<ByteArray?> = _draftReceiptBytes.asStateFlow()

    private val _draftJournalImageBytes = MutableStateFlow(draftImageStore.readJournal())
    val draftJournalImageBytes: StateFlow<ByteArray?> = _draftJournalImageBytes.asStateFlow()

    private fun loadPersistedQuickAddDraft(): QuickAddDraft {
        val decoded = QuickAddDraftCodec.decode(draftPrefs.getString(KEY_QUICK_ADD_DRAFT, null))
        return decoded.copy(
            hasReceiptImage = draftImageStore.hasReceipt(),
            hasJournalImage = draftImageStore.hasJournal(),
        )
    }

    fun updateQuickAddDraft(draft: QuickAddDraft) {
        _quickAddDraft.value = draft
        draftPrefs.edit().putString(KEY_QUICK_ADD_DRAFT, QuickAddDraftCodec.encode(draft)).apply()
    }

    fun updateDraftReceiptBytes(bytes: ByteArray?) {
        val valid = draftImageStore.sanitize(bytes)
        val epoch = draftImageStore.nextReceiptEpoch()
        _draftReceiptBytes.value = valid
        viewModelScope.launch(Dispatchers.IO) { draftImageStore.persistReceiptBlocking(epoch, valid) }
        val cur = _quickAddDraft.value
        val hasImg = valid != null
        if (cur.hasReceiptImage != hasImg) {
            updateQuickAddDraft(cur.copy(hasReceiptImage = hasImg))
        }
    }

    fun updateDraftJournalImageBytes(bytes: ByteArray?) {
        val valid = draftImageStore.sanitize(bytes)
        val epoch = draftImageStore.nextJournalEpoch()
        _draftJournalImageBytes.value = valid
        viewModelScope.launch(Dispatchers.IO) { draftImageStore.persistJournalBlocking(epoch, valid) }
        val cur = _quickAddDraft.value
        val hasImg = valid != null
        if (cur.hasJournalImage != hasImg) {
            updateQuickAddDraft(cur.copy(hasJournalImage = hasImg))
        }
    }

    fun clearQuickAddDraft() {
        val (receiptEp, journalEp) = draftImageStore.bumpAllEpochs()
        _quickAddDraft.value = QuickAddDraft()
        _draftReceiptBytes.value = null
        _draftJournalImageBytes.value = null
        draftPrefs.edit().remove(KEY_QUICK_ADD_DRAFT).apply()
        viewModelScope.launch(Dispatchers.IO) {
            draftImageStore.persistReceiptBlocking(receiptEp, null)
            draftImageStore.persistJournalBlocking(journalEp, null)
        }
    }

    fun readPersistedThemeMode(): ThemeMode {
        val raw = lockPrefs.getString(KEY_THEME_MODE, null) ?: return ThemeMode.SYSTEM
        return runCatching { ThemeMode.valueOf(raw) }.getOrDefault(ThemeMode.SYSTEM)
    }

    private fun runDbMutation(
        errorPrefix: String = "保存失败",
        onResult: ((Boolean) -> Unit)? = null,
        block: suspend () -> Unit,
    ) {
        viewModelScope.launch {
            runCatching { block() }
                .onSuccess { onResult?.invoke(true) }
                .onFailure { err ->
                    if (err is CancellationException) throw err
                    val detail = err.message?.takeIf { it.isNotBlank() }?.let { "：$it" }.orEmpty()
                    showMessage("$errorPrefix$detail")
                    onResult?.invoke(false)
                }
        }
    }

    private val _selectedDate = MutableStateFlow(DateUtils.todayIso())
    val selectedDate: StateFlow<String> = _selectedDate.asStateFlow()

    private val _selectedMonth = MutableStateFlow(DateUtils.yearMonthOf(DateUtils.todayIso()))
    val selectedMonth: StateFlow<String> = _selectedMonth.asStateFlow()

    private val _searchQuery = MutableStateFlow("")
    val searchQuery: StateFlow<String> = _searchQuery.asStateFlow()

    private val _searchResults = MutableStateFlow<List<Transaction>?>(null)
    val searchResults: StateFlow<List<Transaction>?> = _searchResults.asStateFlow()

    private val _apiOrigin = MutableStateFlow(BuildConfig.DEFAULT_API_ORIGIN)
    val apiOrigin: StateFlow<String> = _apiOrigin.asStateFlow()

    private val _syncStatus = MutableStateFlow(CloudSyncStatus())
    val syncStatus: StateFlow<CloudSyncStatus> = _syncStatus.asStateFlow()

    private val _aiConfig = MutableStateFlow(loadAiConfig())
    val aiConfig: StateFlow<AiEndpointConfig> = _aiConfig.asStateFlow()

    private val snackbarChannel = Channel<SnackbarEvent>(Channel.BUFFERED)
    val snackbarEvents = snackbarChannel.receiveAsFlow()

    val accounts = repo.accountsFlow.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())
    val categories = repo.categoriesFlow.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())
    val allTransactions = repo.liveTransactionsFlow.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())
    val deletedTransactions = repo.deletedTransactionsFlow.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())
    val allJournals = repo.liveJournalsFlow.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())
    val allAssets = repo.liveAssetsFlow.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())
    val savingsGoals = repo.liveSavingsGoalsFlow.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())
    val recurringRules = repo.liveRecurringRulesFlow.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())
    val pendingAutoBook = repo.pendingAutoBookFlow.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())
    val monthlyBudgetCents = repo.monthlyBudgetCentsFlow.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), 250_000L)
    val themeMode = repo.themeModeFlow.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), readPersistedThemeMode())
    val hapticsEnabled = repo.hapticsEnabledFlow.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), true)
    val biometricEnabled = repo.biometricLockEnabledFlow.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), false)

    val todayTransactions = _selectedDate.flatMapLatest { d -> repo.observeTransactionsForDate(d) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val monthTransactions = _selectedMonth.flatMapLatest { ym -> repo.observeTransactionsInMonth(ym) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val currentMonthExpenseCents = _selectedDate.flatMapLatest { d -> repo.observeMonthExpenseCents(DateUtils.yearMonthOf(d)) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), 0L)

    val currentMonthIncomeCents = _selectedDate.flatMapLatest { d -> repo.observeMonthIncomeCents(DateUtils.yearMonthOf(d)) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), 0L)

    val todayDayMeta: StateFlow<Pair<Int, String>> = _selectedDate.flatMapLatest { d -> repo.observeDayMeta(d) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), 0 to "")

    val allDayMeta: StateFlow<Map<String, Pair<Int, String>>> = repo.observeAllDayMeta()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyMap())

    val dueRecurringRules: StateFlow<List<DueRecurringRule>> = recurringRules.map { rules ->
        val plan = RecurringScheduler.planRecurring(rules, DateUtils.todayIso(), "ready")
        plan.post + plan.ask
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    private val syncClient = CloudSyncHttpClient(baseUrlProvider = { _apiOrigin.value })

    init {
        viewModelScope.launch {
            repo.ensureInitialized()
            restoreLocalOrigin()
            restoreSyncStatus()
            drainNotificationQueue()
            triggerWidgetRefresh()
        }
    }

    private suspend fun restoreLocalOrigin() {
        val saved = repo.getLocalState("customApiOrigin")?.trim().orEmpty()
        if (saved.isNotEmpty() && isValidApiOrigin(saved)) {
            _apiOrigin.value = saved.trimEnd('/')
        }
    }

    fun isValidApiOrigin(raw: String): Boolean {
        val trimmed = raw.trim().trimEnd('/')
        val uri = runCatching { URI(trimmed) }.getOrNull() ?: return false
        val scheme = uri.scheme?.lowercase() ?: return false
        val host = uri.host?.lowercase() ?: return false
        if (scheme == "https") return host.isNotEmpty()
        if (scheme == "http" && BuildConfig.DEBUG) {
            return host == "127.0.0.1" || host == "localhost" || host == "10.0.2.2"
        }
        return false
    }

    fun setCustomApiOrigin(raw: String): Result<String> {
        val trimmed = raw.trim().trimEnd('/')
        val effective = trimmed.ifEmpty { BuildConfig.DEFAULT_API_ORIGIN }
        if (!isValidApiOrigin(effective)) {
            val tip = if (BuildConfig.DEBUG) "请输入合法 HTTPS 地址（调试版亦支持 127.0.0.1 / 10.0.2.2）" else "仅支持 HTTPS 同步源地址"
            return Result.failure(IllegalArgumentException(tip))
        }
        _apiOrigin.value = effective
        viewModelScope.launch(Dispatchers.IO) {
            if (effective == BuildConfig.DEFAULT_API_ORIGIN) {
                repo.setLocalState("customApiOrigin", "")
            } else {
                repo.setLocalState("customApiOrigin", effective)
            }
        }
        showMessage("同步源已切换：$effective")
        return Result.success(effective)
    }

    fun getCurrentSyncCode(): String? = secretVault.getSecret("sync_code")

    fun drainNotificationQueue() {
        viewModelScope.launch(Dispatchers.IO) {
            val drained = AutoBookkeepingNotificationService.drainQueuedItems(getApplication())
            for (item in drained) {
                repo.enqueueAutoBookItem(item)
            }
        }
    }

    fun syncOnForegroundResume() {
        val now = System.currentTimeMillis()
        if (!_syncStatus.value.enabled) return
        if (now - lastResumeSyncAtMs < 15_000L) return
        lastResumeSyncAtMs = now
        cloudSyncNow(silent = true)
    }

    private fun onLedgerMutated() {
        localDirtyForSync.set(true)
        triggerWidgetRefresh()
        scheduleAutoSync()
    }

    private fun triggerWidgetRefresh() {
        viewModelScope.launch(Dispatchers.IO) {
            refreshRishiWidgets(getApplication())
        }
    }

    private fun scheduleAutoSync() {
        if (!_syncStatus.value.enabled) return
        autoSyncJob?.cancel()
        autoSyncJob = viewModelScope.launch(Dispatchers.IO) {
            delay(1800L)
            cloudSyncNow(silent = true)
        }
    }

    fun shiftSelectedDay(delta: Long) {
        _selectedDate.value = DateUtils.addDays(_selectedDate.value, delta)
    }

    fun selectDate(isoDate: String) {
        _selectedDate.value = isoDate
    }

    fun resetToToday() {
        _selectedDate.value = DateUtils.todayIso()
    }

    fun changeMonth(ym: String) {
        _selectedMonth.value = ym
    }

    fun updateSearchQuery(query: String) {
        _searchQuery.value = query
        searchJob?.cancel()
        if (query.isBlank()) {
            _searchResults.value = null
            return
        }
        searchJob = viewModelScope.launch(Dispatchers.IO) {
            delay(140L)
            _searchResults.value = repo.searchTransactionsFts(query)
        }
    }

    fun saveTransactions(list: List<Transaction>, isEdit: Boolean = false, onResult: (Boolean) -> Unit = {}) {
        runDbMutation(errorPrefix = if (isEdit) "更新账目失败" else "记账保存失败", onResult = onResult) {
            repo.addTransactions(list)
            onLedgerMutated()
            showMessage(if (isEdit) "已更新账目" else "已记下 ${list.size} 笔账目")
        }
    }

    fun saveJournals(list: List<JournalEntry>, isEdit: Boolean = false, onResult: (Boolean) -> Unit = {}) {
        runDbMutation(errorPrefix = if (isEdit) "更新记事失败" else "保存记事失败", onResult = onResult) {
            list.forEach { repo.addJournal(it) }
            onLedgerMutated()
            showMessage(if (isEdit) "已更新记事" else "已保存记事")
        }
    }

    suspend fun saveMediaAsset(bytes: ByteArray, mimeType: String = "image/jpeg"): MediaAsset = withContext(Dispatchers.IO) {
        val asset = repo.registerLocalMediaAsset(bytes, mimeType)
        asset
    }

    fun toggleWorthy(txId: String) {
        runDbMutation(errorPrefix = "更新标记失败") {
            repo.toggleWorthy(txId)
            onLedgerMutated()
        }
    }

    fun updateTransactionNote(txId: String, newNote: String) {
        val trimmed = newNote.trim()
        if (trimmed.isEmpty()) return
        runDbMutation(errorPrefix = "更新备注失败") {
            if (repo.updateTransactionNote(txId, trimmed)) {
                onLedgerMutated()
                showMessage("已更新账目备注")
            }
        }
    }

    fun deleteTransactionWithUndo(txId: String) {
        runDbMutation(errorPrefix = "删除账目失败") {
            val deleted = repo.softDeleteTransaction(txId) ?: return@runDbMutation
            onLedgerMutated()
            showMessage("已移入最近删除", actionLabel = "撤销") {
                runDbMutation(errorPrefix = "撤销删除失败") {
                    repo.restoreTransaction(deleted.id)
                    onLedgerMutated()
                }
            }
        }
    }

    fun deleteJournalWithUndo(journalId: String) {
        runDbMutation(errorPrefix = "删除记事失败") {
            val deleted = repo.softDeleteJournal(journalId) ?: return@runDbMutation
            onLedgerMutated()
            showMessage("已删除记事", actionLabel = "撤销") {
                runDbMutation(errorPrefix = "撤销删除失败") {
                    repo.restoreJournal(deleted.id)
                    onLedgerMutated()
                }
            }
        }
    }

    fun restoreDeleted(txId: String) {
        runDbMutation(errorPrefix = "恢复账目失败") {
            repo.restoreTransaction(txId)
            onLedgerMutated()
            showMessage("已恢复账目")
        }
    }

    fun permanentlyDeleteTransaction(txId: String) {
        runDbMutation(errorPrefix = "彻底清除失败") {
            repo.permanentlyDeleteTransaction(txId)
            showMessage("已彻底清除该账目")
        }
    }

    fun emptyTrash() {
        runDbMutation(errorPrefix = "清空回收站失败") {
            repo.emptyTrash()
            showMessage("已清空回收站")
        }
    }

    fun acceptAutoBookItem(item: AutoBookPendingItem) {
        runDbMutation(errorPrefix = "自动记账入账失败") {
            val now = ProtocolConstants.clampTimestamp(System.currentTimeMillis())
            val cats = categories.value
            val accs = accounts.value
            val catId = cats.firstOrNull { it.name == item.categoryName }?.id
                ?: if (item.type == FlowType.INCOME) "cat-other-income" else "cat-other"
            val accId = accs.firstOrNull { it.name == item.accountName }?.id
                ?: accs.firstOrNull()?.id ?: "account-wechat"
            repo.addTransaction(
                Transaction(
                    id = item.id,
                    date = item.date,
                    time = item.time,
                    type = item.type,
                    amountCents = item.amountCents,
                    categoryId = catId,
                    accountId = accId,
                    note = item.merchant.ifBlank { item.rawSummary },
                    tags = listOf("自动记账"),
                    worthy = false,
                    assetIds = emptyList(),
                    source = RecordSource.AUTO_NOTIFY,
                    fingerprint = item.fingerprint,
                    updatedAt = now,
                    deletedAt = null,
                )
            )
            repo.removeAutoBookItem(item.id)
            onLedgerMutated()
            showMessage("自动记账已入账")
        }
    }

    fun dismissAutoBookItem(item: AutoBookPendingItem) {
        runDbMutation(errorPrefix = "忽略待办失败") { repo.removeAutoBookItem(item.id) }
    }

    fun postDueRecurring(due: DueRecurringRule) {
        runDbMutation(errorPrefix = "固定收支入账失败") {
            val today = DateUtils.todayIso()
            val now = ProtocolConstants.clampTimestamp(System.currentTimeMillis())
            val txs = due.dates.map { d -> RecurringScheduler.toTransaction(due.rule, d, today, now) }
            repo.addTransactions(txs)
            repo.upsertRecurringRule(due.rule.copy(lastTriggeredDate = due.dates.last(), updatedAt = now))
            onLedgerMutated()
            showMessage("固定收支已入账 ${txs.size} 期")
        }
    }

    fun skipDueRecurring(due: DueRecurringRule) {
        runDbMutation(errorPrefix = "跳过固定收支失败") {
            val now = ProtocolConstants.clampTimestamp(System.currentTimeMillis())
            repo.upsertRecurringRule(due.rule.copy(lastTriggeredDate = due.dates.last(), updatedAt = now))
            onLedgerMutated()
            showMessage("已跳过本期固定收支")
        }
    }

    fun saveRecurringRule(
        title: String,
        type: FlowType,
        amountCents: Long,
        categoryId: String,
        accountId: String,
        cadence: RecurringCadence,
        dayOfMonth: Int,
        autoPost: Boolean,
    ) {
        runDbMutation(errorPrefix = "添加固定收支失败") {
            val now = ProtocolConstants.clampTimestamp(System.currentTimeMillis())
            val rule = RecurringRule(
                id = "rec-${UUID.randomUUID()}",
                title = title.trim(),
                type = if (type == FlowType.INCOME) CategoryFlow.INCOME else CategoryFlow.EXPENSE,
                amountCents = ProtocolConstants.clampSafeCents(amountCents),
                categoryId = categoryId,
                accountId = accountId,
                cadence = cadence,
                dayOfPeriod = dayOfMonth.coerceIn(1, 31),
                startDate = DateUtils.todayIso(),
                autoPost = autoPost,
                enabled = true,
                updatedAt = now,
                deletedAt = null,
            )
            repo.upsertRecurringRule(rule)
            onLedgerMutated()
            showMessage("已添加固定收支「${rule.title}」")
        }
    }

    fun toggleRecurringEnabled(rule: RecurringRule) {
        runDbMutation(errorPrefix = "更新规则状态失败") {
            val now = ProtocolConstants.clampTimestamp(System.currentTimeMillis())
            repo.upsertRecurringRule(rule.copy(enabled = !rule.enabled, updatedAt = now))
            onLedgerMutated()
        }
    }

    fun deleteRecurringRule(ruleId: String) {
        runDbMutation(errorPrefix = "删除固定收支失败") {
            repo.softDeleteRecurringRule(ruleId)
            onLedgerMutated()
            showMessage("已删除固定收支规则")
        }
    }

    fun addCustomCategory(name: String, flow: CategoryFlow, icon: String = "other", colorToken: String = "other") {
        runDbMutation(errorPrefix = "添加分类失败") {
            val now = ProtocolConstants.clampTimestamp(System.currentTimeMillis())
            val cat = Category(
                id = "cat-custom-${UUID.randomUUID().toString().take(8)}",
                name = name.trim(),
                flow = flow,
                icon = icon,
                colorToken = colorToken,
                sortOrder = categories.value.size + 1,
                updatedAt = now,
                deletedAt = null,
            )
            repo.upsertCategory(cat)
            onLedgerMutated()
            showMessage("已添加分类「${cat.name}」")
        }
    }

    fun deleteCategory(catId: String) {
        runDbMutation(errorPrefix = "删除分类失败") {
            repo.softDeleteCategory(catId)
            onLedgerMutated()
            showMessage("已删除分类")
        }
    }

    fun addCustomAccount(name: String, kind: AccountKind, initialBalanceCents: Long = 0L) {
        runDbMutation(errorPrefix = "添加账户失败") {
            val now = ProtocolConstants.clampTimestamp(System.currentTimeMillis())
            val acc = Account(
                id = "acc-${UUID.randomUUID().toString().take(8)}",
                name = name.trim(),
                kind = kind,
                initialBalanceCents = ProtocolConstants.clampSafeCents(initialBalanceCents),
                includeInNetWorth = true,
                sortOrder = accounts.value.size + 1,
                updatedAt = now,
                deletedAt = null,
            )
            repo.upsertAccount(acc)
            onLedgerMutated()
            showMessage("已添加账户「${acc.name}」")
        }
    }

    fun deleteAccount(accId: String) {
        runDbMutation(errorPrefix = "删除账户失败") {
            repo.softDeleteAccount(accId)
            onLedgerMutated()
            showMessage("已删除账户")
        }
    }

    fun createSavingsGoal(name: String, targetCents: Long, initialCents: Long, deadline: String) {
        runDbMutation(errorPrefix = "创建攒钱目标失败") {
            repo.addSavingsGoal(name, targetCents, initialCents, deadline)
            onLedgerMutated()
            showMessage("已创建攒钱目标「$name」")
        }
    }

    fun addSavingsDeposit(goalId: String, amountCents: Long, date: String, note: String) {
        runDbMutation(errorPrefix = "存入目标失败") {
            repo.addSavingsDeposit(goalId, amountCents, date, note)
            onLedgerMutated()
            showMessage("已存入目标进度")
        }
    }

    fun deleteSavingsGoal(goalId: String) {
        runDbMutation(errorPrefix = "删除攒钱目标失败") {
            repo.softDeleteSavingsGoal(goalId)
            onLedgerMutated()
            showMessage("已删除攒钱目标")
        }
    }

    fun setThemeMode(mode: ThemeMode) {
        lockPrefs.edit().putString(KEY_THEME_MODE, mode.name).commit()
        runDbMutation(errorPrefix = "切换主题失败") { repo.setThemeMode(mode) }
    }

    fun cycleThemeMode(currentlyDark: Boolean) {
        setThemeMode(if (currentlyDark) ThemeMode.PAPER else ThemeMode.CHARCOAL)
    }

    fun setDayMood(date: String, mood: Int) {
        runDbMutation(errorPrefix = "保存心情失败") {
            repo.patchDayMeta(date = date, mood = mood.coerceIn(-1, 5))
            onLedgerMutated()
        }
    }

    fun setDayLine(date: String, line: String) {
        runDbMutation(errorPrefix = "保存一句话失败") {
            repo.patchDayMeta(date = date, line = line.trim())
            onLedgerMutated()
        }
    }

    fun updateCategoryBudget(categoryId: String, budgetCents: Long?) {
        runDbMutation(errorPrefix = "更新分类预算失败") {
            repo.updateCategoryBudget(categoryId, budgetCents)
            onLedgerMutated()
            showMessage("已更新分类预算")
        }
    }

    fun markSavingsGoalBought(goalId: String, recordExpense: Boolean, accountId: String) {
        runDbMutation(errorPrefix = "更新攒钱目标失败") {
            val changed = repo.markSavingsGoalBought(goalId, DateUtils.todayIso(), recordExpense, accountId)
            if (changed) {
                onLedgerMutated()
                showMessage(if (recordExpense) "已标记达成并记入支出" else "已标记为「买到了」")
            }
        }
    }

    fun setHapticsEnabled(enabled: Boolean) {
        runDbMutation(errorPrefix = "更新触觉开关失败") { repo.setHapticsEnabled(enabled) }
    }

    fun setBiometricEnabled(enabled: Boolean) {
        lockPrefs.edit().putBoolean(KEY_BIOMETRIC_ENABLED, enabled).commit()
        runDbMutation(errorPrefix = "更新锁屏开关失败") { repo.setBiometricLockEnabled(enabled) }
    }

    fun setMonthlyBudgetCents(cents: Long) {
        runDbMutation(errorPrefix = "更新本月预算失败") {
            repo.setMonthlyBudgetCents(cents)
            onLedgerMutated()
            showMessage("已更新本月预算")
        }
    }

    fun loadBenchmark5000() {
        if (!isLabToolsAllowed) return
        clearQuickAddDraft()
        viewModelScope.launch(Dispatchers.IO) {
            runCatching {
                repo.loadBenchmark5000()
                triggerWidgetRefresh()
                showMessage("已装入 5,000 条流畅度压测流水")
            }.onFailure { err -> showMessage("装入压测数据失败：${err.message}") }
        }
    }

    fun clearToEmptyLedger() {
        if (!isLabToolsAllowed) return
        clearQuickAddDraft()
        viewModelScope.launch(Dispatchers.IO) {
            runCatching {
                repo.clearToEmptyLedger()
                triggerWidgetRefresh()
                showMessage("已切换为空账本")
            }.onFailure { err -> showMessage("切换空账本失败：${err.message}") }
        }
    }

    fun saveAiConfig(cfg: AiEndpointConfig) {
        secretVault.putSecret("ai_provider_kind", cfg.providerKind)
        secretVault.putSecret("ai_base_url", cfg.baseUrl)
        secretVault.putSecret("ai_model", cfg.model)
        secretVault.putSecret("ai_image_model", cfg.imageModel)
        secretVault.putSecret("ai_api_key", cfg.apiKey)
        _aiConfig.value = cfg
        showMessage("AI 配置已加密保存至 AndroidKeyStore")
    }

    private fun loadAiConfig(): AiEndpointConfig = AiEndpointConfig(
        providerKind = secretVault.getSecret("ai_provider_kind") ?: "zhipu",
        baseUrl = secretVault.getSecret("ai_base_url") ?: AiEndpointConfig.ZHIPU_ENDPOINT,
        model = secretVault.getSecret("ai_model") ?: AiEndpointConfig.ZHIPU_DEFAULT_TEXT_MODEL,
        imageModel = secretVault.getSecret("ai_image_model") ?: AiEndpointConfig.ZHIPU_DEFAULT_VISION_MODEL,
        apiKey = secretVault.getSecret("ai_api_key") ?: "",
    )

    private suspend fun restoreSyncStatus() {
        val code = secretVault.getSecret("sync_code")
        val username = repo.getLocalState("syncUsername")?.takeIf { it.isNotBlank() }
        val lastAt = repo.getLocalState("lastSyncedAt")?.toLongOrNull()
        val rev = repo.getLocalState("lastSyncRevision")?.toLongOrNull()
        _syncStatus.value = CloudSyncStatus(
            enabled = !code.isNullOrBlank(),
            username = username,
            phase = SyncPhase.IDLE,
            lastSyncedAt = lastAt,
            revision = rev,
        )
    }

    suspend fun cloudLoginSuspend(username: String, password: String): Result<String> = withContext(Dispatchers.IO) {
        val myEpoch = authSyncEpoch.incrementAndGet()
        _syncStatus.value = _syncStatus.value.copy(phase = SyncPhase.SYNCING, lastError = null)
        runCatching {
            val keys = CloudCrypto.deriveAccountKeys(username, password)
            when (val loginResp = syncClient.loginAccount(keys.username, keys.authKey)) {
                is CloudApiResult.Success -> {
                    if (authSyncEpoch.get() != myEpoch) error("登录会话已被新操作取消")
                    val syncCode = CloudCrypto.unsealAccountEnvelope(keys, loginResp.data)
                    secretVault.putSecret("sync_code", syncCode)
                    repo.setLocalState("syncUsername", keys.username)
                    val syncRes = repo.syncWithCloud(
                        client = syncClient,
                        syncCode = syncCode,
                        hasLocalDirtyChanges = true,
                        isSessionStillActive = {
                            authSyncEpoch.get() == myEpoch && secretVault.getSecret("sync_code") == syncCode
                        },
                    )
                    if (authSyncEpoch.get() != myEpoch) error("登录会话已被新操作取消")
                    handleSyncOutcome(syncRes, keys.username, silent = false)
                    if (syncRes is CloudApiResult.Success) {
                        localDirtyForSync.set(false)
                        triggerWidgetRefresh()
                        "登录并同步成功（v${syncRes.data}）"
                    } else if (syncRes is CloudApiResult.Error) {
                        error(translateCloudError(syncRes.code))
                    } else {
                        error("云端同步遇到冲突，请稍后重试")
                    }
                }
                is CloudApiResult.Error -> {
                    val friendly = translateCloudError(loginResp.code)
                    if (authSyncEpoch.get() == myEpoch) {
                        _syncStatus.value = _syncStatus.value.copy(phase = SyncPhase.ERROR, lastError = friendly)
                    }
                    error(friendly)
                }
                else -> {
                    if (authSyncEpoch.get() == myEpoch) {
                        _syncStatus.value = _syncStatus.value.copy(phase = SyncPhase.ERROR, lastError = "登录返回异常")
                    }
                    error("登录返回异常")
                }
            }
        }.onFailure { e ->
            if (authSyncEpoch.get() == myEpoch && _syncStatus.value.phase == SyncPhase.SYNCING) {
                _syncStatus.value = _syncStatus.value.copy(phase = SyncPhase.ERROR, lastError = e.message)
            }
        }
    }

    suspend fun cloudRegisterSuspend(username: String, password: String, setupCode: String): Result<String> = withContext(Dispatchers.IO) {
        val myEpoch = authSyncEpoch.incrementAndGet()
        _syncStatus.value = _syncStatus.value.copy(phase = SyncPhase.SYNCING, lastError = null)
        runCatching {
            val keys = CloudCrypto.deriveAccountKeys(username, password)
            val syncCode = secretVault.getSecret("sync_code") ?: CloudCrypto.generateSyncCode()
            val creds = CloudCrypto.deriveSyncCredentials(syncCode)
            val created = repo.syncWithCloud(
                client = syncClient,
                syncCode = syncCode,
                setupCodeForCreate = setupCode.trim(),
                hasLocalDirtyChanges = true,
                isSessionStillActive = { authSyncEpoch.get() == myEpoch },
            )
            if (authSyncEpoch.get() != myEpoch) error("注册会话已被取消")
            if (created !is CloudApiResult.Success) {
                val reason = if (created is CloudApiResult.Error) translateCloudError(created.code) else "云端建账冲突，请重试"
                _syncStatus.value = _syncStatus.value.copy(phase = SyncPhase.ERROR, lastError = reason)
                error(reason)
            }
            // 云账一旦创建成功立即落盘同步码，避免后续用户名冲突产生孤儿云账
            secretVault.putSecret("sync_code", syncCode)
            val envelope = CloudCrypto.sealAccountEnvelope(keys, syncCode)
            when (val reg = syncClient.registerAccount(creds.accessToken, envelope)) {
                is CloudApiResult.Success -> {
                    if (authSyncEpoch.get() != myEpoch) error("注册会话已被取消")
                    repo.setLocalState("syncUsername", keys.username)
                    localDirtyForSync.set(false)
                    _syncStatus.value = CloudSyncStatus(
                        enabled = true,
                        username = keys.username,
                        phase = SyncPhase.IDLE,
                        lastSyncedAt = System.currentTimeMillis(),
                        revision = created.data,
                    )
                    triggerWidgetRefresh()
                    showMessage("注册并开启 E2EE 云同步成功")
                    "注册成功，请妥善保存同步恢复码"
                }
                is CloudApiResult.Error -> {
                    val friendly = translateCloudError(reg.code)
                    _syncStatus.value = _syncStatus.value.copy(enabled = true, phase = SyncPhase.ERROR, lastError = friendly)
                    error("$friendly（云账本已保留，可直接更换用户名重试注册）")
                }
                else -> {
                    _syncStatus.value = _syncStatus.value.copy(enabled = true, phase = SyncPhase.ERROR, lastError = "注册账号返回异常")
                    error("注册账号返回异常")
                }
            }
        }.onFailure { e ->
            if (authSyncEpoch.get() == myEpoch && _syncStatus.value.phase == SyncPhase.SYNCING) {
                _syncStatus.value = _syncStatus.value.copy(phase = SyncPhase.ERROR, lastError = e.message)
            }
        }
    }

    suspend fun cloudResetPasswordSuspend(
        username: String,
        recoverySyncCode: String,
        newPassword: String,
    ): Result<String> = withContext(Dispatchers.IO) {
        val myEpoch = authSyncEpoch.incrementAndGet()
        _syncStatus.value = _syncStatus.value.copy(phase = SyncPhase.SYNCING, lastError = null)
        runCatching {
            val cleanedCode = CloudCrypto.normalizeSyncCode(recoverySyncCode)
            val creds = CloudCrypto.deriveSyncCredentials(cleanedCode)
            val keys = CloudCrypto.deriveAccountKeys(username, newPassword)
            val envelope = CloudCrypto.sealAccountEnvelope(keys, cleanedCode)
            when (val res = syncClient.resetPassword(creds.accessToken, envelope)) {
                is CloudApiResult.Success -> {
                    if (authSyncEpoch.get() != myEpoch) error("重设会话已取消")
                    secretVault.putSecret("sync_code", cleanedCode)
                    repo.setLocalState("syncUsername", keys.username)
                    val syncRes = repo.syncWithCloud(
                        client = syncClient,
                        syncCode = cleanedCode,
                        hasLocalDirtyChanges = true,
                        isSessionStillActive = {
                            authSyncEpoch.get() == myEpoch && secretVault.getSecret("sync_code") == cleanedCode
                        },
                    )
                    if (authSyncEpoch.get() == myEpoch) {
                        handleSyncOutcome(syncRes, keys.username, silent = false)
                    }
                    "密码已重设并重新接入云同步"
                }
                is CloudApiResult.Error -> {
                    val friendly = translateCloudError(res.code)
                    _syncStatus.value = _syncStatus.value.copy(phase = SyncPhase.ERROR, lastError = friendly)
                    error(friendly)
                }
                else -> error("重设密码返回异常")
            }
        }.onFailure { e ->
            if (authSyncEpoch.get() == myEpoch && _syncStatus.value.phase == SyncPhase.SYNCING) {
                _syncStatus.value = _syncStatus.value.copy(phase = SyncPhase.ERROR, lastError = e.message)
            }
        }
    }

    suspend fun cloudLoginWithSyncCodeSuspend(rawSyncCode: String): Result<String> = withContext(Dispatchers.IO) {
        val myEpoch = authSyncEpoch.incrementAndGet()
        _syncStatus.value = _syncStatus.value.copy(phase = SyncPhase.SYNCING, lastError = null)
        runCatching {
            val cleaned = CloudCrypto.normalizeSyncCode(rawSyncCode)
            val creds = CloudCrypto.deriveSyncCredentials(cleaned)
            val remoteUser = when (val u = syncClient.getAccountUsername(creds.accessToken)) {
                is CloudApiResult.Success -> u.data
                else -> null
            }
            if (authSyncEpoch.get() != myEpoch) error("同步码接入已取消")
            secretVault.putSecret("sync_code", cleaned)
            repo.setLocalState("syncUsername", remoteUser.orEmpty())
            val syncRes = repo.syncWithCloud(
                client = syncClient,
                syncCode = cleaned,
                hasLocalDirtyChanges = true,
                isSessionStillActive = {
                    authSyncEpoch.get() == myEpoch && secretVault.getSecret("sync_code") == cleaned
                },
            )
            if (authSyncEpoch.get() != myEpoch) error("同步码接入已取消")
            handleSyncOutcome(syncRes, remoteUser, silent = false)
            if (syncRes is CloudApiResult.Success) {
                localDirtyForSync.set(false)
                triggerWidgetRefresh()
                "已通过恢复码接入并同步（v${syncRes.data}）"
            } else if (syncRes is CloudApiResult.Error) {
                error(translateCloudError(syncRes.code))
            } else {
                error("同步遇到冲突，请重试")
            }
        }.onFailure { e ->
            if (authSyncEpoch.get() == myEpoch && _syncStatus.value.phase == SyncPhase.SYNCING) {
                _syncStatus.value = _syncStatus.value.copy(phase = SyncPhase.ERROR, lastError = e.message)
            }
        }
    }

    fun cloudSyncNow(silent: Boolean = false) {
        val myEpoch = authSyncEpoch.get()
        viewModelScope.launch(Dispatchers.IO) {
            val syncCode = secretVault.getSecret("sync_code") ?: return@launch
            _syncStatus.value = _syncStatus.value.copy(phase = SyncPhase.SYNCING, lastError = null)
            val dirty = localDirtyForSync.get()
            val res = repo.syncWithCloud(
                client = syncClient,
                syncCode = syncCode,
                hasLocalDirtyChanges = dirty || !silent,
                isSessionStillActive = {
                    authSyncEpoch.get() == myEpoch && secretVault.getSecret("sync_code") == syncCode
                },
            )
            if (authSyncEpoch.get() == myEpoch) {
                if (res is CloudApiResult.Success) {
                    localDirtyForSync.set(false)
                    triggerWidgetRefresh()
                }
                handleSyncOutcome(res, _syncStatus.value.username, silent = silent)
            }
        }
    }

    fun cloudLogout() {
        authSyncEpoch.incrementAndGet()
        autoSyncJob?.cancel()
        localDirtyForSync.set(false)
        clearQuickAddDraft()
        viewModelScope.launch(Dispatchers.IO) {
            secretVault.removeSecret("sync_code")
            repo.clearSyncMeta()
            _syncStatus.value = CloudSyncStatus(enabled = false)
            showMessage("已退出云同步，本机账本完整保留")
        }
    }

    private fun handleSyncOutcome(res: CloudApiResult<Long>, username: String?, silent: Boolean) {
        when (res) {
            is CloudApiResult.Success -> {
                val clockHint = res.serverTimeMs?.let { serverMs ->
                    if (kotlin.math.abs(System.currentTimeMillis() - serverMs) > 5 * 60 * 1000L) "（设备时钟偏差超 5 分钟）" else ""
                }.orEmpty()
                _syncStatus.value = CloudSyncStatus(
                    enabled = true,
                    username = username?.takeIf { it.isNotBlank() },
                    phase = SyncPhase.IDLE,
                    lastSyncedAt = System.currentTimeMillis(),
                    revision = res.data,
                )
                if (!silent || clockHint.isNotEmpty()) {
                    showMessage("云端 E2EE 同步完成（v${res.data}）$clockHint")
                }
            }
            is CloudApiResult.Error -> {
                if (res.code == "sync_session_changed") return
                val phase = if (res.code == "offline") SyncPhase.OFFLINE else SyncPhase.ERROR
                val friendly = translateCloudError(res.code)
                _syncStatus.value = _syncStatus.value.copy(
                    enabled = true,
                    username = username?.takeIf { it.isNotBlank() },
                    phase = phase,
                    lastError = friendly,
                )
                if (!silent) {
                    showMessage(if (phase == SyncPhase.OFFLINE) "当前离线，本地记账不受影响" else "同步失败：$friendly")
                }
            }
            else -> {
                _syncStatus.value = _syncStatus.value.copy(phase = SyncPhase.ERROR, lastError = "同步冲突，请重试")
                if (!silent) showMessage("同步冲突，请重试")
            }
        }
    }

    private fun translateCloudError(code: String): String = when (code) {
        "invalid_credentials", "wrong_password" -> "用户名或密码错误"
        "account_locked" -> "密码错误次数过多，账号已暂时锁定，请稍后重试或用恢复码重设"
        "username_taken", "account_exists" -> "该用户名已被使用，请换一个"
        "invalid_setup_code", "forbidden" -> "开启口令（SETUP_CODE）不正确"
        "rate_limited", "too_many_requests" -> "请求过于频繁，请稍后再试"
        "payload_too_large" -> "账本数据超出 1.8 MB 云端上限，请清理冗余数据"
        "offline" -> "无法连接同步服务器，请检查网络或同步源地址"
        "invalid_etag" -> "服务器返回异常版本标识，已中止防覆盖"
        "not_found" -> "云端尚无该账本，请先注册建账"
        else -> code
    }

    suspend fun exportZipBytes(): ByteArray = withContext(Dispatchers.IO) {
        val snap = repo.exportSnapshot()
        ArchiveZip.exportZip(snap) { asset -> repo.readMediaBytes(asset) }
    }

    suspend fun importZipBytes(bytes: ByteArray): String = withContext(Dispatchers.IO) {
        val imported = ArchiveZip.importZip(bytes)
        val assetsWithPaths = imported.snapshot.assets.map { asset ->
            val imgBytes = imported.imageBytesBySha256[asset.sha256]
            if (imgBytes != null) {
                val file = repo.saveMediaBytes(asset.sha256, imgBytes)
                asset.copy(localPath = file.absolutePath, thumbPath = file.absolutePath)
            } else {
                asset
            }
        }
        repo.replaceAllFromSnapshot(imported.snapshot.copy(assets = assetsWithPaths), keepLocalState = true)
        clearQuickAddDraft()
        onLedgerMutated()
        "ZIP 导入成功：${imported.snapshot.transactions.size} 笔账目、${imported.imageBytesBySha256.size} 张照片（跳过 ${imported.skippedImages}）"
    }

    suspend fun exportCsvBytes(): ByteArray = withContext(Dispatchers.IO) {
        val snap = repo.exportSnapshot()
        val cats = snap.categories.associate { it.id to it.name }
        val accs = snap.accounts.associate { it.id to it.name }
        BillCsvImporter.exportCsvUtf8Bom(snap.transactions, cats, accs)
    }

    suspend fun importBillCsvBytes(bytes: ByteArray, filename: String): String = withContext(Dispatchers.IO) {
        val (text, encoding) = BillCsvImporter.decodeBytes(bytes)
        val rows = if (text.contains("支付宝") || filename.contains("alipay", ignoreCase = true)) {
            BillCsvImporter.parseAlipayCsv(text)
        } else {
            BillCsvImporter.parseWechatCsv(text)
        }
        val existingFps = allTransactions.value.mapNotNull { it.fingerprint }.toSet()
        val fresh = rows.filter { it.fingerprint !in existingFps }
        val now = ProtocolConstants.clampTimestamp(System.currentTimeMillis())
        val batchId = "batch-${UUID.randomUUID()}"
        val cats = categories.value
        val accs = accounts.value
        val txs = fresh.map { r ->
            Transaction(
                id = r.id,
                date = r.date,
                time = r.time,
                type = r.type,
                amountCents = r.amountCents,
                categoryId = cats.firstOrNull { it.name == r.category }?.id ?: "cat-other",
                accountId = accs.firstOrNull { it.name == r.account }?.id ?: (accs.firstOrNull()?.id ?: "account-wechat"),
                targetAccountId = r.targetAccount?.let { tName -> accs.firstOrNull { it.name == tName }?.id },
                note = r.note,
                tags = listOf("账单导入"),
                worthy = false,
                assetIds = emptyList(),
                source = r.source,
                fingerprint = r.fingerprint,
                importBatchId = batchId,
                updatedAt = now,
                deletedAt = null,
            )
        }
        if (txs.isNotEmpty()) {
            repo.addTransactions(txs)
            onLedgerMutated()
        }
        "账单导入完成（$encoding）：新增 ${txs.size} 笔，自动去重 ${rows.size - txs.size} 笔"
    }

    fun showMessage(message: String, actionLabel: String? = null, undoAction: (() -> Unit)? = null) {
        snackbarChannel.trySend(
            SnackbarEvent(
                message = message,
                actionLabel = actionLabel ?: if (undoAction != null) "撤销" else null,
                action = undoAction,
            )
        )
    }

    companion object {
        const val LOCK_PREFS_NAME = "rishi_lock_pref"
        const val DRAFT_PREFS_NAME = "rishi_draft_pref"
        const val KEY_BIOMETRIC_ENABLED = "biometric_enabled"
        const val KEY_THEME_MODE = "theme_mode"
        const val KEY_QUICK_ADD_DRAFT = "quick_add_draft_v1"
    }
}
