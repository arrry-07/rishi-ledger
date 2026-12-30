package dev.rishi.ledger.app

import android.content.Context
import android.content.Intent
import android.graphics.Color as AndroidColor
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.provider.Settings
import android.view.WindowManager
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
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.animation.core.tween
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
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
import dev.rishi.ledger.feature.quickadd.QuickAddDraft
import dev.rishi.ledger.feature.quickadd.QuickAddSheetContent
import dev.rishi.ledger.feature.quickadd.QuickAddTab
import dev.rishi.ledger.feature.review.ReviewAndSavingsScreen
import dev.rishi.ledger.feature.review.ReviewTab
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
    private var skipNextLockUntilMs: Long = 0L

    fun markSkipNextBackgroundLock() {
        // 限定 8 秒内触发的系统选择器/分享跳转才免锁一次，防止失败残留造成 fail-open
        skipNextLockUntilMs = SystemClock.elapsedRealtime() + 8_000L
    }

    private fun isBiometricPrefEnabled(): Boolean =
        getSharedPreferences(RishiViewModel.LOCK_PREFS_NAME, Context.MODE_PRIVATE)
            .getBoolean(RishiViewModel.KEY_BIOMETRIC_ENABLED, false)

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        val initialTheme = viewModel.readPersistedThemeMode()
        val initialNight = when (initialTheme) {
            ThemeMode.SYSTEM -> (resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES
            ThemeMode.PAPER -> false
            ThemeMode.CHARCOAL -> true
        }
        val initialBarStyle = if (initialNight) {
            SystemBarStyle.dark(AndroidColor.TRANSPARENT)
        } else {
            SystemBarStyle.light(AndroidColor.TRANSPARENT, AndroidColor.TRANSPARENT)
        }
        enableEdgeToEdge(statusBarStyle = initialBarStyle, navigationBarStyle = initialBarStyle)
        super.onCreate(savedInstanceState)

        // 冷启动 fail-closed：只要持久化锁屏开关为 true，立即同步锁定并挂 FLAG_SECURE
        if (isBiometricPrefEnabled()) {
            isLocked.value = true
            window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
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
            val focusManager = LocalFocusManager.current

            // 随宣纸浅色 / 暖炭深色动态同步状态栏与导航栏图标对比度
            LaunchedEffect(useDark) {
                val style = if (useDark) {
                    SystemBarStyle.dark(AndroidColor.TRANSPARENT)
                } else {
                    SystemBarStyle.light(AndroidColor.TRANSPARENT, AndroidColor.TRANSPARENT)
                }
                enableEdgeToEdge(statusBarStyle = style, navigationBarStyle = style)
            }

            // 锁定态立刻清除底层焦点，解锁后再解除 FLAG_SECURE
            LaunchedEffect(isLocked.value) {
                if (isLocked.value) {
                    focusManager.clearFocus(force = true)
                    window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
                }
            }

            RishiAppTheme(themeMode = themeMode) {
                ProvideRishiHaptics(enabled = hapticsEnabled) {
                    val activeTabNameState = rememberSaveable { mutableStateOf(TopTab.TODAY.name) }
                    Box(modifier = Modifier.fillMaxSize()) {
                        // 锁定时彻底卸载主界面，销毁全部独立 Dialog/BottomSheet 窗口（防止恢复码等敏感弹窗在锁屏后继续展示或可复制）
                        if (!isLocked.value) {
                            RishiMainShell(
                                viewModel = viewModel,
                                activeTabName = activeTabNameState.value,
                                onActiveTabChange = { activeTabNameState.value = it },
                                externalOpenQuickAdd = launchQuickAdd.value,
                                externalQuickAddTab = launchQuickAddTab.value,
                                externalSharedImage = launchSharedImage.value,
                                onBeforeSystemPickerLaunch = ::markSkipNextBackgroundLock,
                                onConsumedExternal = {
                                    launchQuickAdd.value = false
                                    launchSharedImage.value = null
                                },
                            )
                        }

                        if (isLocked.value) {
                            val canAuth = BiometricLockManager.canAuthenticate(this@MainActivity)
                            BiometricLockGate(
                                errorHint = lockErrorHint.value,
                                canAuthenticate = canAuth,
                                onUnlockClick = { triggerBiometric() },
                                onOpenSecuritySettings = {
                                    markSkipNextBackgroundLock()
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
                        }
                    }
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        skipNextLockUntilMs = 0L
        viewModel.drainNotificationQueue()
        viewModel.syncOnForegroundResume()
        val bioOn = isBiometricPrefEnabled() || viewModel.biometricEnabled.value
        if (bioOn && isLocked.value) {
            if (BiometricLockManager.canAuthenticate(this)) {
                triggerBiometric()
            } else {
                lockErrorHint.value = "检测到系统锁屏或生物识别不可用，请先前往系统设置恢复保护"
            }
        } else if (!isLocked.value) {
            window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
    }

    override fun onStop() {
        super.onStop()
        val bioOn = isBiometricPrefEnabled() || viewModel.biometricEnabled.value
        if (bioOn) {
            // 同步挂 FLAG_SECURE 抢在系统截取多任务缩略图前隐藏明文
            window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
            val nowElapsed = SystemClock.elapsedRealtime()
            val exempt = nowElapsed <= skipNextLockUntilMs
            skipNextLockUntilMs = 0L
            if (!exempt) {
                isLocked.value = true
            }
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

    // 拦截系统返回键，防止穿透触发底部挂载的 RishiMainShell BackHandler
    BackHandler(enabled = true) {
        if (confirmDisable) confirmDisable = false
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.canvas)
            .pointerInput(Unit) {
                awaitPointerEventScope {
                    while (true) {
                        val event = awaitPointerEvent()
                        event.changes.forEach { it.consume() }
                    }
                }
            },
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
                    colors = ButtonDefaults.buttonColors(
                        containerColor = if (colors.isDark) Color(0xFFBA3830) else colors.semanticDanger,
                        contentColor = Color.White,
                    ),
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
    activeTabName: String,
    onActiveTabChange: (String) -> Unit,
    externalOpenQuickAdd: Boolean,
    externalQuickAddTab: QuickAddTab,
    externalSharedImage: ByteArray?,
    onBeforeSystemPickerLaunch: () -> Unit,
    onConsumedExternal: () -> Unit,
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    val hostDensity = LocalDensity.current
    val snackbarHostState = remember { SnackbarHostState() }

    val activeTab = remember(activeTabName) { TopTab.entries.firstOrNull { it.name == activeTabName } ?: TopTab.TODAY }
    var showReviewSubpage by rememberSaveable { mutableStateOf(false) }
    var reviewInitialTabName by rememberSaveable { mutableStateOf(ReviewTab.REVIEW.name) }
    val reviewInitialTab = remember(reviewInitialTabName) { ReviewTab.entries.firstOrNull { it.name == reviewInitialTabName } ?: ReviewTab.REVIEW }
    var showQuickAddSheet by remember { mutableStateOf(false) }
    var quickAddTab by remember { mutableStateOf(QuickAddTab.QUICK) }
    var quickAddSample by remember { mutableStateOf("") }
    var quickAddAutoFocus by remember { mutableStateOf(false) }
    var quickAddSharedImage by remember { mutableStateOf<ByteArray?>(null) }
    var editingTx by remember { mutableStateOf<Transaction?>(null) }
    var editingJournal by remember { mutableStateOf<JournalEntry?>(null) }
    val quickAddDraft by viewModel.quickAddDraft.collectAsStateWithLifecycle()
    val draftReceiptBytes by viewModel.draftReceiptBytes.collectAsStateWithLifecycle()
    val draftJournalImageBytes by viewModel.draftJournalImageBytes.collectAsStateWithLifecycle()

    // 4 个顶层 Tab 滚动位置保活（Multi-BackStack 状态）
    val todayListState = rememberLazyListState()
    val ledgerListState = rememberLazyListState()
    val insightsListState = rememberLazyListState()
    val settingsListState = rememberLazyListState()

    // 系统返回键层级：先关子页 -> 再回首页 Tab -> 再退出
    BackHandler(enabled = showReviewSubpage || activeTab != TopTab.TODAY) {
        if (showReviewSubpage) {
            showReviewSubpage = false
        } else {
            onActiveTabChange(TopTab.TODAY.name)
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
    val currentMonthExpenseCents by viewModel.currentMonthExpenseCents.collectAsStateWithLifecycle()
    val currentMonthIncomeCents by viewModel.currentMonthIncomeCents.collectAsStateWithLifecycle()
    val todayDayMeta by viewModel.todayDayMeta.collectAsStateWithLifecycle()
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
                modifier = Modifier.navigationBarsPadding().padding(bottom = 86.dp, start = 20.dp, end = 20.dp),
            ) { data ->
                Surface(
                    shape = RoundedCornerShape(RishiRadius.pill),
                    color = if (colors.isDark) Color(0xFF332E29) else Color(0xFF231F1B),
                    modifier = Modifier.shadow(6.dp, RoundedCornerShape(RishiRadius.pill), ambientColor = Color(0x28000000), spotColor = Color(0x32000000)),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Text(
                            text = data.visuals.message,
                            style = RishiTheme.typography.bodyMeta,
                            color = Color(0xFFF6F1E8),
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false),
                        )
                        data.visuals.actionLabel?.let { act ->
                            Text(
                                text = act,
                                style = RishiTheme.typography.bodyMeta.copy(fontWeight = FontWeight.SemiBold),
                                color = Color(0xFFF28B79),
                                modifier = Modifier.clickable { data.performAction() },
                            )
                        }
                    }
                }
            }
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
                    initialTab = reviewInitialTab,
                    journals = allJournals,
                    worthyTransactions = remember(allTransactions) { allTransactions.filter { it.worthy } },
                    assets = allAssets,
                    savingsGoals = savingsGoals,
                    accounts = accounts,
                    onCreateGoal = viewModel::createSavingsGoal,
                    onAddDeposit = viewModel::addSavingsDeposit,
                    onMarkGoalBought = viewModel::markSavingsGoalBought,
                    onDeleteGoal = viewModel::deleteSavingsGoal,
                    onEditJournal = ::openEditJournal,
                    onDeleteJournal = viewModel::deleteJournalWithUndo,
                    onBack = { showReviewSubpage = false },
                )
            } else {
                Crossfade(
                    targetState = activeTab,
                    animationSpec = tween(durationMillis = 180),
                    label = "TopTabCrossfade",
                ) { tab ->
                    when (tab) {
                        TopTab.TODAY -> TodayScreen(
                            selectedDate = selectedDate,
                            dayMood = todayDayMeta.first,
                            dayLine = todayDayMeta.second,
                            monthlyBudgetCents = monthlyBudgetCents,
                            monthExpenseCents = currentMonthExpenseCents,
                            monthIncomeCents = currentMonthIncomeCents,
                            todayTransactions = todayTransactions,
                            todayJournals = todayJournals,
                            allTransactions = allTransactions,
                            categoriesById = categoriesById,
                            accountsById = accountsById,
                            savingsGoals = savingsGoals,
                            pendingAutoBook = pendingAutoBook,
                            dueRecurring = dueRecurring,
                            syncStatus = syncStatus,
                            listState = todayListState,
                            onPrevDay = { viewModel.shiftSelectedDay(-1) },
                            onNextDay = { viewModel.shiftSelectedDay(1) },
                            onResetToday = viewModel::resetToToday,
                            onSelectDate = viewModel::selectDate,
                            onSetDayMood = { viewModel.setDayMood(selectedDate, it) },
                            onSetDayLine = { viewModel.setDayLine(selectedDate, it) },
                            onToggleTheme = { viewModel.cycleThemeMode(colors.isDark) },
                            onOpenSearch = { onActiveTabChange(TopTab.LEDGER.name) },
                            onOpenSavings = {
                                reviewInitialTabName = ReviewTab.SAVINGS.name
                                showReviewSubpage = true
                            },
                            onOpenQuickAdd = {
                                editingTx = null
                                editingJournal = null
                                quickAddSample = ""
                                quickAddAutoFocus = false
                                quickAddSharedImage = null
                                quickAddTab = QuickAddTab.QUICK
                                showQuickAddSheet = true
                            },
                            onOpenQuickAddWithSample = { sample ->
                                editingTx = null
                                editingJournal = null
                                quickAddSample = sample
                                quickAddAutoFocus = true
                                quickAddTab = QuickAddTab.NLP
                                showQuickAddSheet = true
                            },
                            onOpenQuickAddReceipt = {
                                editingTx = null
                                editingJournal = null
                                quickAddSample = ""
                                quickAddAutoFocus = false
                                quickAddSharedImage = null
                                quickAddTab = QuickAddTab.RECEIPT
                                showQuickAddSheet = true
                            },
                            onOpenQuickAddJournal = {
                                editingTx = null
                                editingJournal = null
                                quickAddSample = ""
                                quickAddAutoFocus = true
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
                            allJournals = allJournals,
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
                            onOpenSavings = {
                                reviewInitialTabName = ReviewTab.SAVINGS.name
                                showReviewSubpage = true
                            },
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
                            journalCount = allJournals.size,
                            savingsGoalCount = savingsGoals.count { it.boughtAt == null },
                            listState = settingsListState,
                            onOpenReview = {
                                reviewInitialTabName = ReviewTab.REVIEW.name
                                showReviewSubpage = true
                            },
                            onOpenSavings = {
                                reviewInitialTabName = ReviewTab.SAVINGS.name
                                showReviewSubpage = true
                            },
                            onSetThemeMode = viewModel::setThemeMode,
                            onSetHaptics = viewModel::setHapticsEnabled,
                            onSetBiometric = viewModel::setBiometricEnabled,
                            onSetBudgetCents = viewModel::setMonthlyBudgetCents,
                            onSetCategoryBudget = viewModel::updateCategoryBudget,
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
                            showLabTools = viewModel.isLabToolsAllowed,
                            onBeforeSystemPickerLaunch = onBeforeSystemPickerLaunch,
                            onMessage = { msg -> viewModel.showMessage(msg) },
                        )
                    }
                }

                // 贴合悬浮胶囊底栏的精确两段封底蒙层（杜绝四角与底缝透出碎字残影，不向上溢散白雾）
                Column(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .fillMaxWidth(),
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(104.dp)
                            .background(
                                Brush.verticalGradient(
                                    0.0f to Color.Transparent,
                                    0.28f to colors.canvas.copy(alpha = 0.65f),
                                    0.56f to colors.canvas,
                                    1.0f to colors.canvas,
                                )
                            ),
                    )
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(colors.canvas)
                            .navigationBarsPadding(),
                    )
                }

                // 真胶囊悬浮 4+1 底部导航栏
                FloatingNavBar(
                    activeTab = activeTab,
                    onSelectTab = { tab ->
                        haptics.perform(RishiHapticTier.KEY_TAP)
                        onActiveTabChange(tab.name)
                    },
                    onQuickAddClick = {
                        haptics.perform(RishiHapticTier.KEY_TAP)
                        editingTx = null
                        editingJournal = null
                        quickAddSample = ""
                        quickAddAutoFocus = false
                        quickAddSharedImage = null
                        quickAddTab = quickAddDraft.activeTab ?: QuickAddTab.QUICK
                        showQuickAddSheet = true
                    },
                    onQuickAddLongClick = {
                        haptics.perform(RishiHapticTier.THRESHOLD)
                        editingTx = null
                        editingJournal = null
                        quickAddSample = ""
                        quickAddAutoFocus = true
                        quickAddSharedImage = null
                        quickAddTab = QuickAddTab.NLP
                        showQuickAddSheet = true
                    },
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .navigationBarsPadding()
                        .padding(start = 16.dp, end = 16.dp, bottom = 12.dp),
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
            CompositionLocalProvider(LocalDensity provides hostDensity) {
            SyncDialogSystemBars(forceLightStatusIcons = true)
            QuickAddSheetContent(
                initialTab = quickAddTab,
                initialNlpText = quickAddSample,
                initialSharedImageBytes = quickAddSharedImage,
                autoFocusInput = quickAddAutoFocus,
                draft = quickAddDraft,
                draftReceiptBytes = draftReceiptBytes,
                draftJournalImageBytes = draftJournalImageBytes,
                onDraftChange = viewModel::updateQuickAddDraft,
                onDraftReceiptBytesChange = viewModel::updateDraftReceiptBytes,
                onDraftJournalImageBytesChange = viewModel::updateDraftJournalImageBytes,
                onClearDraft = viewModel::clearQuickAddDraft,
                onBeforeSystemPickerLaunch = onBeforeSystemPickerLaunch,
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
    val navShape = RoundedCornerShape(RishiRadius.nav)
    val navBorder = if (colors.isDark) {
        BorderStroke(
            RishiStroke.hairline,
            Brush.verticalGradient(listOf(colors.surfaceTopEdge, colors.outlineSubtle)),
        )
    } else null

    Surface(
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = 62.dp)
            .shadow(
                elevation = if (colors.isDark) 6.dp else 10.dp,
                shape = navShape,
                ambientColor = if (colors.isDark) Color(0x66000000) else Color(0x282A2118),
                spotColor = if (colors.isDark) Color(0x66000000) else Color(0x322A2118),
            ),
        shape = navShape,
        color = colors.surfaceElevated,
        border = navBorder,
        shadowElevation = 0.dp,
        tonalElevation = 0.dp,
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceAround,
        ) {
            NavTabItem(
                label = TopTab.TODAY.label,
                selected = activeTab == TopTab.TODAY,
                icon = RishiIcons.navToday(if (activeTab == TopTab.TODAY) colors.brandInk else null),
                onClick = { onSelectTab(TopTab.TODAY) },
                modifier = Modifier.weight(1f),
            )
            NavTabItem(
                label = TopTab.LEDGER.label,
                selected = activeTab == TopTab.LEDGER,
                icon = RishiIcons.navLedger(if (activeTab == TopTab.LEDGER) colors.brandInk else null),
                onClick = { onSelectTab(TopTab.LEDGER) },
                modifier = Modifier.weight(1f),
            )

            // 中心朱印赤印章 + 按钮（带柔和暖红投影，轻盈浮出栏面）
            Box(
                modifier = Modifier
                    .padding(horizontal = 4.dp)
                    .size(46.dp)
                    .rishiPressScale(plusInteraction, pressedScale = 0.94f)
                    .shadow(
                        elevation = 7.dp,
                        shape = CircleShape,
                        ambientColor = Color(0x66B83B28),
                        spotColor = Color(0x88B83B28),
                    )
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
                Icon(RishiIcons.Plus, contentDescription = "速记", tint = colors.brandOnPrimary, modifier = Modifier.size(22.dp))
            }

            NavTabItem(
                label = TopTab.INSIGHTS.label,
                selected = activeTab == TopTab.INSIGHTS,
                icon = RishiIcons.navInsights(if (activeTab == TopTab.INSIGHTS) colors.brandInk else null),
                onClick = { onSelectTab(TopTab.INSIGHTS) },
                modifier = Modifier.weight(1f),
            )
            NavTabItem(
                label = TopTab.SETTINGS.label,
                selected = activeTab == TopTab.SETTINGS,
                icon = RishiIcons.navSettings(if (activeTab == TopTab.SETTINGS) colors.brandInk else null),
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
    val pillBg = when {
        selected && colors.isDark -> Color(0x30F28B79)
        selected -> colors.brandWash
        else -> Color.Transparent
    }
    Column(
        modifier = modifier
            .heightIn(min = 48.dp)
            .clip(RoundedCornerShape(RishiRadius.pill))
            .clickable(onClick = onClick)
            .padding(vertical = 2.dp, horizontal = 2.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Box(
            modifier = Modifier
                .size(width = 44.dp, height = 26.dp)
                .clip(RoundedCornerShape(RishiRadius.pill))
                .background(pillBg),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = icon,
                contentDescription = label,
                tint = if (selected) colors.brandInk else colors.inkSecondary,
                modifier = Modifier.size(20.dp),
            )
        }
        Spacer(Modifier.height(2.dp))
        Text(
            text = label,
            style = RishiTheme.typography.caption.copy(
                fontSize = 10.5.sp,
                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
            ),
            color = if (selected) colors.brandInk else colors.inkSecondary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}
