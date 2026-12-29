package dev.rishi.ledger.app

import android.content.Context
import android.content.Intent
import android.graphics.Color as AndroidColor
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.animation.Crossfade
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.lifecycleScope
import dev.rishi.ledger.core.designsystem.components.RishiBannerTone
import dev.rishi.ledger.core.designsystem.components.RishiDialogShell
import dev.rishi.ledger.core.designsystem.components.RishiStateBanner
import dev.rishi.ledger.core.designsystem.components.SyncDialogSystemBars
import dev.rishi.ledger.core.designsystem.icons.RishiIcons
import dev.rishi.ledger.core.designsystem.motion.LocalRishiHaptics
import dev.rishi.ledger.core.designsystem.motion.ProvideRishiHaptics
import dev.rishi.ledger.core.designsystem.motion.RishiHapticTier
import dev.rishi.ledger.core.designsystem.motion.rishiPressScale
import dev.rishi.ledger.core.designsystem.theme.RishiAppTheme
import dev.rishi.ledger.core.designsystem.theme.RishiRadius
import dev.rishi.ledger.core.designsystem.theme.RishiStroke
import dev.rishi.ledger.core.designsystem.theme.RishiTheme
import dev.rishi.ledger.core.model.JournalEntry
import dev.rishi.ledger.core.model.ThemeMode
import dev.rishi.ledger.core.model.Transaction
import dev.rishi.ledger.core.nativesys.BiometricLockManager
import dev.rishi.ledger.feature.insights.InsightsScreen
import dev.rishi.ledger.feature.ledger.LedgerScreen
import dev.rishi.ledger.feature.quickadd.QuickAddSheetContent
import dev.rishi.ledger.feature.quickadd.QuickAddTab
import dev.rishi.ledger.feature.review.ReviewAndSavingsScreen
import dev.rishi.ledger.feature.settings.SettingsScreen
import dev.rishi.ledger.feature.today.TodayScreen
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private enum class TopTab(val label: String) {
    TODAY("今日"),
    LEDGER("账本"),
    INSIGHTS("洞察"),
    SETTINGS("我的"),
}

class MainActivity : FragmentActivity() {
    private val viewModel: RishiViewModel by viewModels()
    private val launchQuickAdd = mutableStateOf(false)
    private val launchQuickAddTab = mutableStateOf(QuickAddTab.QUICK)
    private val launchSharedImage = mutableStateOf<ByteArray?>(null)
    private val isLocked = mutableStateOf(false)
    private val lockErrorHint = mutableStateOf<String?>(null)

    private fun isBiometricPrefEnabled(): Boolean =
        getSharedPreferences(RishiViewModel.LOCK_PREFS_NAME, Context.MODE_PRIVATE)
            .getBoolean(RishiViewModel.KEY_BIOMETRIC_ENABLED, false)

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)

        // 冷启动 fail-closed：只要持久化锁屏开关为 true，立即锁定（杜绝系统锁屏被临时移除或首帧竞态绕过）
        if (isBiometricPrefEnabled()) {
            isLocked.value = true
        }

        handleIncomingIntent(intent)

        setContent {
            val themeMode by viewModel.themeMode.collectAsStateWithLifecycle()
            val hapticsEnabled by viewModel.hapticsEnabled.collectAsStateWithLifecycle()
            val systemDark = isSystemInDarkTheme()
            val useDark = when (themeMode) {
                ThemeMode.SYSTEM -> systemDark
                ThemeMode.PAPER -> false
                ThemeMode.CHARCOAL -> true
            }

            // 随宣纸浅色 / 暖炭深色动态同步状态栏与导航栏图标对比度
            LaunchedEffect(useDark) {
                val style = if (useDark) {
                    SystemBarStyle.dark(AndroidColor.TRANSPARENT)
                } else {
                    SystemBarStyle.light(AndroidColor.TRANSPARENT, AndroidColor.TRANSPARENT)
                }
                enableEdgeToEdge(statusBarStyle = style, navigationBarStyle = style)
            }

            RishiAppTheme(themeMode = themeMode) {
                ProvideRishiHaptics(enabled = hapticsEnabled) {
                    if (isLocked.value) {
                        val canAuth = BiometricLockManager.canAuthenticate(this@MainActivity)
                        BiometricLockGate(
                            errorHint = lockErrorHint.value,
                            canAuthenticate = canAuth,
                            onUnlockClick = { triggerBiometric() },
                            onOpenSecuritySettings = {
                                runCatching {
                                    startActivity(Intent(Settings.ACTION_SECURITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                                }
                            },
                            onDisableLockFallback = {
                                viewModel.setBiometricEnabled(false)
                                isLocked.value = false
                                lockErrorHint.value = null
                            },
                        )
                    } else {
                        RishiMainShell(
                            viewModel = viewModel,
                            externalOpenQuickAdd = launchQuickAdd.value,
                            externalQuickAddTab = launchQuickAddTab.value,
                            externalSharedImage = launchSharedImage.value,
                            onConsumedExternal = {
                                launchQuickAdd.value = false
                                launchSharedImage.value = null
                            },
                        )
                    }
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIncomingIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        viewModel.drainNotificationQueue()
        viewModel.syncOnForegroundResume()
        if ((isBiometricPrefEnabled() || viewModel.biometricEnabled.value) && isLocked.value) {
            if (BiometricLockManager.canAuthenticate(this)) {
                triggerBiometric()
            } else {
                lockErrorHint.value = "检测到系统锁屏或生物识别不可用，请先前往系统设置恢复保护"
            }
        }
    }

    override fun onStop() {
        super.onStop()
        // 切后台 fail-closed：只要开关处于开启态，一律重新加锁
        if (isBiometricPrefEnabled() || viewModel.biometricEnabled.value) {
            isLocked.value = true
        }
    }

    private fun triggerBiometric() {
        if (!BiometricLockManager.canAuthenticate(this)) {
            lockErrorHint.value = "系统未录入生物识别或锁屏密码，请先恢复系统锁屏或确认临时关闭保护"
            return
        }
        lockErrorHint.value = null
        BiometricLockManager.authenticate(
            activity = this,
            onSuccess = {
                isLocked.value = false
                lockErrorHint.value = null
            },
            onError = { msg ->
                lockErrorHint.value = msg.ifBlank { "验证未通过，请重试" }
            },
        )
    }

    private fun handleIncomingIntent(intent: Intent?) {
        if (intent == null) return
        if (intent.getBooleanExtra("open_quick_add", false)) {
            launchQuickAddTab.value = QuickAddTab.QUICK
            launchQuickAdd.value = true
            return
        }
        if (intent.action == Intent.ACTION_SEND && intent.type?.startsWith("image/") == true) {
            val uri: Uri? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
                @Suppress("DEPRECATION")
                intent.getParcelableExtra(Intent.EXTRA_STREAM)
            }
            if (uri != null) {
                lifecycleScope.launch {
                    val bytes = withContext(Dispatchers.IO) {
                        runCatching {
                            contentResolver.openInputStream(uri)?.use { stream ->
                                val maxBytes = 15 * 1024 * 1024
                                val buf = java.io.ByteArrayOutputStream()
                                val chunk = ByteArray(16 * 1024)
                                var total = 0
                                while (true) {
                                    val n = stream.read(chunk)
                                    if (n < 0) break
                                    total += n
                                    if (total > maxBytes) error("图片超过 15 MB 上限")
                                    buf.write(chunk, 0, n)
                                }
                                buf.toByteArray()
                            }
                        }.getOrNull()
                    }
                    if (bytes != null) {
                        launchSharedImage.value = bytes
                        launchQuickAddTab.value = QuickAddTab.RECEIPT
                        launchQuickAdd.value = true
                    } else {
                        viewModel.showMessage("无法读取分享的图片（或体积超过 15 MB）")
                    }
                }
            }
        }
    }
}

@Composable
private fun BiometricLockGate(
    errorHint: String?,
    canAuthenticate: Boolean,
    onUnlockClick: () -> Unit,
    onOpenSecuritySettings: () -> Unit,
    onDisableLockFallback: () -> Unit,
) {
    val colors = RishiTheme.colors
    var confirmDisable by remember { mutableStateOf(false) }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.canvas),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 32.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(64.dp)
                    .clip(CircleShape)
                    .background(colors.brandWash),
                contentAlignment = Alignment.Center,
            ) {
                Icon(RishiIcons.Lock, contentDescription = null, tint = colors.brandPrimary, modifier = Modifier.size(30.dp))
            }
            Text("日拾已锁定", style = RishiTheme.typography.pageTitle, color = colors.inkPrimary)
            Text(
                "未提交的记账草稿完整保留",
                style = RishiTheme.typography.bodyMeta,
                color = colors.inkSecondary,
                textAlign = TextAlign.Center,
            )
            errorHint?.let {
                RishiStateBanner(
                    tone = if (canAuthenticate) RishiBannerTone.DANGER else RishiBannerTone.WARNING,
                    title = it,
                )
            }
            Spacer(Modifier.height(4.dp))
            if (canAuthenticate) {
                Button(
                    onClick = onUnlockClick,
                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                    shape = RoundedCornerShape(RishiRadius.input),
                ) {
                    Text("验证身份解锁", fontWeight = FontWeight.SemiBold)
                }
            } else {
                Button(
                    onClick = onOpenSecuritySettings,
                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                    shape = RoundedCornerShape(RishiRadius.input),
                ) {
                    Text("前往系统设置恢复锁屏", fontWeight = FontWeight.SemiBold)
                }
                TextButton(
                    onClick = { confirmDisable = true },
                    modifier = Modifier.heightIn(min = 48.dp),
                ) {
                    Text("临时关闭锁屏保护", color = colors.inkSecondary)
                }
            }
        }
    }

    if (confirmDisable) {
        RishiDialogShell(
            title = "临时关闭锁屏保护？",
            subtitle = "关闭后本机可直接打开账本",
            onDismiss = { confirmDisable = false },
            confirmButton = {
                Button(
                    onClick = {
                        confirmDisable = false
                        onDisableLockFallback()
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = colors.semanticDanger, contentColor = Color.White),
                    shape = RoundedCornerShape(RishiRadius.control),
                ) {
                    Text("确认关闭")
                }
            },
            dismissButton = {
                TextButton(onClick = { confirmDisable = false }) {
                    Text("取消", color = colors.inkSecondary)
                }
            },
        ) {
            Text(
                "检测到当前设备未配置生物识别或系统锁屏密码。若确认不再受锁屏保护，将关闭日拾锁屏开关并恢复访问。",
                style = RishiTheme.typography.bodyMeta,
                color = colors.inkSecondary,
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
@Composable
private fun RishiMainShell(
    viewModel: RishiViewModel,
    externalOpenQuickAdd: Boolean,
    externalQuickAddTab: QuickAddTab,
    externalSharedImage: ByteArray?,
    onConsumedExternal: () -> Unit,
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    val snackbarHostState = remember { SnackbarHostState() }

    var activeTabName by rememberSaveable { mutableStateOf(TopTab.TODAY.name) }
    val activeTab = remember(activeTabName) { TopTab.entries.firstOrNull { it.name == activeTabName } ?: TopTab.TODAY }
    var showReviewSubpage by rememberSaveable { mutableStateOf(false) }
    var showQuickAddSheet by remember { mutableStateOf(false) }
    var quickAddTab by remember { mutableStateOf(QuickAddTab.QUICK) }
    var quickAddSample by remember { mutableStateOf("") }
    var quickAddSharedImage by remember { mutableStateOf<ByteArray?>(null) }
    var editingTx by remember { mutableStateOf<Transaction?>(null) }
    var editingJournal by remember { mutableStateOf<JournalEntry?>(null) }

    // 4 个顶层 Tab 滚动位置严格保活（Multi-BackStack 状态）
    val todayListState = rememberLazyListState()
    val ledgerListState = rememberLazyListState()
    val insightsListState = rememberLazyListState()
    val settingsListState = rememberLazyListState()

    // 系统返回键层级：先关子页 -> 再回首页 Tab -> 再退出
    BackHandler(enabled = showReviewSubpage || activeTab != TopTab.TODAY) {
        if (showReviewSubpage) {
            showReviewSubpage = false
        } else {
            activeTabName = TopTab.TODAY.name
        }
    }

    LaunchedEffect(externalOpenQuickAdd, externalQuickAddTab, externalSharedImage) {
        if (externalOpenQuickAdd) {
            editingTx = null
            editingJournal = null
            quickAddTab = externalQuickAddTab
            quickAddSharedImage = externalSharedImage
            quickAddSample = ""
            showQuickAddSheet = true
            onConsumedExternal()
        }
    }

    LaunchedEffect(Unit) {
        viewModel.snackbarEvents.collect { ev ->
            val res = snackbarHostState.showSnackbar(
                message = ev.message,
                actionLabel = ev.actionLabel,
                duration = if (ev.action != null) SnackbarDuration.Long else SnackbarDuration.Short,
            )
            if (res == SnackbarResult.ActionPerformed) {
                ev.action?.invoke()
            }
        }
    }

    val selectedDate by viewModel.selectedDate.collectAsStateWithLifecycle()
    val selectedMonth by viewModel.selectedMonth.collectAsStateWithLifecycle()
    val searchQuery by viewModel.searchQuery.collectAsStateWithLifecycle()
    val searchResults by viewModel.searchResults.collectAsStateWithLifecycle()
    val apiOrigin by viewModel.apiOrigin.collectAsStateWithLifecycle()
    val accounts by viewModel.accounts.collectAsStateWithLifecycle()
    val categories by viewModel.categories.collectAsStateWithLifecycle()
    val allTransactions by viewModel.allTransactions.collectAsStateWithLifecycle()
    val deletedTransactions by viewModel.deletedTransactions.collectAsStateWithLifecycle()
    val todayTransactions by viewModel.todayTransactions.collectAsStateWithLifecycle()
    val monthTransactions by viewModel.monthTransactions.collectAsStateWithLifecycle()
    val allJournals by viewModel.allJournals.collectAsStateWithLifecycle()
    val allAssets by viewModel.allAssets.collectAsStateWithLifecycle()
    val savingsGoals by viewModel.savingsGoals.collectAsStateWithLifecycle()
    val recurringRules by viewModel.recurringRules.collectAsStateWithLifecycle()
    val pendingAutoBook by viewModel.pendingAutoBook.collectAsStateWithLifecycle()
    val dueRecurring by viewModel.dueRecurringRules.collectAsStateWithLifecycle()
    val monthlyBudgetCents by viewModel.monthlyBudgetCents.collectAsStateWithLifecycle()
    val monthExpenseCents by viewModel.currentMonthExpenseCents.collectAsStateWithLifecycle()
    val monthIncomeCents by viewModel.currentMonthIncomeCents.collectAsStateWithLifecycle()
    val syncStatus by viewModel.syncStatus.collectAsStateWithLifecycle()
    val themeMode by viewModel.themeMode.collectAsStateWithLifecycle()
    val hapticsEnabled by viewModel.hapticsEnabled.collectAsStateWithLifecycle()
    val biometricEnabled by viewModel.biometricEnabled.collectAsStateWithLifecycle()
    val aiConfig by viewModel.aiConfig.collectAsStateWithLifecycle()

    val categoriesById = remember(categories) { categories.associateBy { it.id } }
    val accountsById = remember(accounts) { accounts.associateBy { it.id } }
    val todayJournals = remember(allJournals, selectedDate) { allJournals.filter { it.date == selectedDate } }

    fun openEditTransaction(tx: Transaction) {
        editingTx = tx
        editingJournal = null
        quickAddSample = ""
        quickAddSharedImage = null
        quickAddTab = QuickAddTab.QUICK
        showQuickAddSheet = true
    }

    fun openEditJournal(j: JournalEntry) {
        editingTx = null
        editingJournal = j
        quickAddSample = ""
        quickAddSharedImage = null
        quickAddTab = QuickAddTab.JOURNAL
        showQuickAddSheet = true
    }

    Scaffold(
        containerColor = colors.canvas,
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        snackbarHost = {
            SnackbarHost(
                snackbarHostState,
                modifier = Modifier.navigationBarsPadding().padding(bottom = 86.dp),
            )
        },
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(colors.canvas)
                .padding(innerPadding)
                .statusBarsPadding(),
        ) {
            if (showReviewSubpage) {
                ReviewAndSavingsScreen(
                    journals = allJournals,
                    worthyTransactions = remember(allTransactions) { allTransactions.filter { it.worthy } },
                    assets = allAssets,
                    savingsGoals = savingsGoals,
                    onCreateGoal = viewModel::createSavingsGoal,
                    onAddDeposit = viewModel::addSavingsDeposit,
                    onDeleteGoal = viewModel::deleteSavingsGoal,
                    onEditJournal = ::openEditJournal,
                    onDeleteJournal = viewModel::deleteJournalWithUndo,
                    onBack = { showReviewSubpage = false },
                )
            } else {
                Crossfade(targetState = activeTab, label = "TopTabCrossfade") { tab ->
                    when (tab) {
                        TopTab.TODAY -> TodayScreen(
                            selectedDate = selectedDate,
                            monthlyBudgetCents = monthlyBudgetCents,
                            monthExpenseCents = monthExpenseCents,
                            monthIncomeCents = monthIncomeCents,
                            todayTransactions = todayTransactions,
                            todayJournals = todayJournals,
                            categoriesById = categoriesById,
                            accountsById = accountsById,
                            pendingAutoBook = pendingAutoBook,
                            dueRecurring = dueRecurring,
                            syncStatus = syncStatus,
                            listState = todayListState,
                            onPrevDay = { viewModel.shiftSelectedDay(-1) },
                            onNextDay = { viewModel.shiftSelectedDay(1) },
                            onResetToday = viewModel::resetToToday,
                            onOpenSearch = { activeTabName = TopTab.LEDGER.name },
                            onOpenQuickAddWithSample = { sample ->
                                editingTx = null
                                editingJournal = null
                                quickAddSample = sample
                                quickAddTab = QuickAddTab.NLP
                                showQuickAddSheet = true
                            },
                            onOpenQuickAddJournal = {
                                editingTx = null
                                editingJournal = null
                                quickAddSample = ""
                                quickAddTab = QuickAddTab.JOURNAL
                                showQuickAddSheet = true
                            },
                            onEditTx = ::openEditTransaction,
                            onEditJournal = ::openEditJournal,
                            onDeleteJournal = viewModel::deleteJournalWithUndo,
                            onToggleWorthy = viewModel::toggleWorthy,
                            onDeleteTx = viewModel::deleteTransactionWithUndo,
                            onAcceptAutoBook = viewModel::acceptAutoBookItem,
                            onDismissAutoBook = viewModel::dismissAutoBookItem,
                            onPostRecurring = viewModel::postDueRecurring,
                            onSkipRecurring = viewModel::skipDueRecurring,
                        )

                        TopTab.LEDGER -> LedgerScreen(
                            yearMonth = selectedMonth,
                            monthTransactions = monthTransactions,
                            searchQuery = searchQuery,
                            searchResults = searchResults,
                            categoriesById = categoriesById,
                            accountsById = accountsById,
                            listState = ledgerListState,
                            onChangeMonth = viewModel::changeMonth,
                            onSearchQueryChange = viewModel::updateSearchQuery,
                            onEditTx = ::openEditTransaction,
                            onToggleWorthy = viewModel::toggleWorthy,
                            onDeleteTx = viewModel::deleteTransactionWithUndo,
                        )

                        TopTab.INSIGHTS -> InsightsScreen(
                            allTransactions = allTransactions,
                            categoriesById = categoriesById,
                            savingsGoals = savingsGoals,
                            monthlyBudgetCents = monthlyBudgetCents,
                            listState = insightsListState,
                            onPosterMessage = { msg -> viewModel.showMessage(msg) },
                        )

                        TopTab.SETTINGS -> SettingsScreen(
                            appVersionName = BuildConfig.VERSION_NAME,
                            appVersionLabel = "v${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})",
                            flavorLabel = BuildConfig.CHANNEL_LABEL,
                            apiOrigin = apiOrigin,
                            syncStatus = syncStatus,
                            themeMode = themeMode,
                            hapticsEnabled = hapticsEnabled,
                            biometricEnabled = biometricEnabled,
                            monthlyBudgetCents = monthlyBudgetCents,
                            deletedTransactions = deletedTransactions,
                            accounts = accounts,
                            categories = categories,
                            recurringRules = recurringRules,
                            aiConfig = aiConfig,
                            listState = settingsListState,
                            onOpenReview = { showReviewSubpage = true },
                            onSetThemeMode = viewModel::setThemeMode,
                            onSetHaptics = viewModel::setHapticsEnabled,
                            onSetBiometric = viewModel::setBiometricEnabled,
                            onSetBudgetCents = viewModel::setMonthlyBudgetCents,
                            onSaveAiConfig = viewModel::saveAiConfig,
                            onSetApiOrigin = viewModel::setCustomApiOrigin,
                            onGetCurrentSyncCode = viewModel::getCurrentSyncCode,
                            onCloudLogin = viewModel::cloudLoginSuspend,
                            onCloudRegister = viewModel::cloudRegisterSuspend,
                            onCloudResetPassword = viewModel::cloudResetPasswordSuspend,
                            onCloudLoginWithSyncCode = viewModel::cloudLoginWithSyncCodeSuspend,
                            onCloudSyncNow = { viewModel.cloudSyncNow(silent = false) },
                            onCloudLogout = viewModel::cloudLogout,
                            onExportZip = viewModel::exportZipBytes,
                            onImportZip = viewModel::importZipBytes,
                            onExportCsv = viewModel::exportCsvBytes,
                            onImportBillCsv = viewModel::importBillCsvBytes,
                            onRestoreDeleted = viewModel::restoreDeleted,
                            onPermanentlyDelete = viewModel::permanentlyDeleteTransaction,
                            onEmptyTrash = viewModel::emptyTrash,
                            onSaveRecurringRule = viewModel::saveRecurringRule,
                            onToggleRecurring = viewModel::toggleRecurringEnabled,
                            onDeleteRecurring = viewModel::deleteRecurringRule,
                            onAddCategory = viewModel::addCustomCategory,
                            onDeleteCategory = viewModel::deleteCategory,
                            onAddAccount = viewModel::addCustomAccount,
                            onDeleteAccount = viewModel::deleteAccount,
                            onLoadBenchmark5000 = viewModel::loadBenchmark5000,
                            onClearEmpty = viewModel::clearToEmptyLedger,
                            onMessage = { msg -> viewModel.showMessage(msg) },
                        )
                    }
                }

                // 底部垂直渐变遮罩：防止列表滚动至悬浮底栏下方或系统手势条后方被切半露底
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .fillMaxWidth()
                        .height(128.dp)
                        .background(
                            Brush.verticalGradient(
                                0.0f to Color.Transparent,
                                0.35f to colors.canvas.copy(alpha = 0.90f),
                                0.65f to colors.canvas,
                                1.0f to colors.canvas,
                            )
                        ),
                )

                // 悬浮 4+1 底部导航栏（适配 1.35x 字号 + 中心朱印赤弹性按压按钮）
                FloatingNavBar(
                    activeTab = activeTab,
                    onSelectTab = { tab ->
                        haptics.perform(RishiHapticTier.KEY_TAP)
                        activeTabName = tab.name
                    },
                    onQuickAddClick = {
                        haptics.perform(RishiHapticTier.KEY_TAP)
                        editingTx = null
                        editingJournal = null
                        quickAddSample = ""
                        quickAddSharedImage = null
                        quickAddTab = QuickAddTab.QUICK
                        showQuickAddSheet = true
                    },
                    onQuickAddLongClick = {
                        haptics.perform(RishiHapticTier.THRESHOLD)
                        editingTx = null
                        editingJournal = null
                        quickAddSample = ""
                        quickAddSharedImage = null
                        quickAddTab = QuickAddTab.NLP
                        showQuickAddSheet = true
                    },
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .navigationBarsPadding()
                        .padding(horizontal = 16.dp, vertical = 10.dp),
                )
            }
        }
    }

    if (showQuickAddSheet) {
        val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ModalBottomSheet(
            onDismissRequest = {
                showQuickAddSheet = false
                editingTx = null
                editingJournal = null
            },
            sheetState = sheetState,
            shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp),
            containerColor = colors.surfaceElevated,
        ) {
            SyncDialogSystemBars(forceLightStatusIcons = true)
            QuickAddSheetContent(
                initialTab = quickAddTab,
                initialNlpText = quickAddSample,
                initialSharedImageBytes = quickAddSharedImage,
                editingTransaction = editingTx,
                editingJournal = editingJournal,
                selectedDate = selectedDate,
                accounts = accounts,
                categories = categories,
                allTransactions = allTransactions,
                aiConfig = aiConfig,
                aiClient = viewModel.aiClient,
                onSaveTransactions = viewModel::saveTransactions,
                onSaveJournals = viewModel::saveJournals,
                onSaveMediaAsset = viewModel::saveMediaAsset,
                onDeleteTransaction = viewModel::deleteTransactionWithUndo,
                onDeleteJournal = viewModel::deleteJournalWithUndo,
                onDismiss = {
                    showQuickAddSheet = false
                    editingTx = null
                    editingJournal = null
                },
            )
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun FloatingNavBar(
    activeTab: TopTab,
    onSelectTab: (TopTab) -> Unit,
    onQuickAddClick: () -> Unit,
    onQuickAddLongClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = RishiTheme.colors
    val plusInteraction = remember { MutableInteractionSource() }
    val navBorder = if (colors.isDark) {
        BorderStroke(
            RishiStroke.hairline,
            Brush.verticalGradient(listOf(colors.surfaceTopEdge, colors.outlineSubtle)),
        )
    } else {
        BorderStroke(RishiStroke.hairline, colors.outlineSubtle)
    }

    Surface(
        modifier = modifier.fillMaxWidth().heightIn(min = 66.dp),
        shape = RoundedCornerShape(RishiRadius.nav),
        color = colors.surfaceElevated,
        border = navBorder,
        shadowElevation = if (colors.isDark) 0.dp else 4.dp,
        tonalElevation = 0.dp,
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceAround,
        ) {
            NavTabItem(
                label = TopTab.TODAY.label,
                selected = activeTab == TopTab.TODAY,
                icon = RishiIcons.navToday(if (activeTab == TopTab.TODAY) colors.brandPrimary else null),
                onClick = { onSelectTab(TopTab.TODAY) },
                modifier = Modifier.weight(1f),
            )
            NavTabItem(
                label = TopTab.LEDGER.label,
                selected = activeTab == TopTab.LEDGER,
                icon = RishiIcons.navLedger(if (activeTab == TopTab.LEDGER) colors.brandPrimary else null),
                onClick = { onSelectTab(TopTab.LEDGER) },
                modifier = Modifier.weight(1f),
            )

            // 中心朱印赤 + 按钮（按压微缩并遵守系统减弱动效；短按 3 秒速记，长按一段话）
            Box(
                modifier = Modifier
                    .size(48.dp)
                    .rishiPressScale(plusInteraction, pressedScale = 0.94f)
                    .clip(CircleShape)
                    .background(colors.brandPrimary)
                    .combinedClickable(
                        interactionSource = plusInteraction,
                        indication = null,
                        onClick = onQuickAddClick,
                        onLongClick = onQuickAddLongClick,
                    ),
                contentAlignment = Alignment.Center,
            ) {
                Icon(RishiIcons.Plus, contentDescription = "速记", tint = colors.brandOnPrimary, modifier = Modifier.size(24.dp))
            }

            NavTabItem(
                label = TopTab.INSIGHTS.label,
                selected = activeTab == TopTab.INSIGHTS,
                icon = RishiIcons.navInsights(if (activeTab == TopTab.INSIGHTS) colors.brandPrimary else null),
                onClick = { onSelectTab(TopTab.INSIGHTS) },
                modifier = Modifier.weight(1f),
            )
            NavTabItem(
                label = TopTab.SETTINGS.label,
                selected = activeTab == TopTab.SETTINGS,
                icon = RishiIcons.navSettings(if (activeTab == TopTab.SETTINGS) colors.brandPrimary else null),
                onClick = { onSelectTab(TopTab.SETTINGS) },
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
private fun NavTabItem(
    label: String,
    selected: Boolean,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = RishiTheme.colors
    Column(
        modifier = modifier
            .heightIn(min = 48.dp)
            .clip(RoundedCornerShape(RishiRadius.input))
            .clickable(onClick = onClick)
            .padding(vertical = 4.dp, horizontal = 2.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Icon(
            imageVector = icon,
            contentDescription = label,
            tint = if (selected) colors.brandPrimary else colors.inkSecondary,
            modifier = Modifier.size(22.dp),
        )
        Spacer(Modifier.height(2.dp))
        Text(
            text = label,
            style = RishiTheme.typography.caption.copy(fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium),
            color = if (selected) colors.brandPrimary else colors.inkSecondary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}
