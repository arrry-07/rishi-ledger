package dev.rishi.ledger.feature.settings

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.FileProvider
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import dev.rishi.ledger.core.database.CloudSyncStatus
import dev.rishi.ledger.core.database.SyncPhase
import dev.rishi.ledger.core.designsystem.components.CategoryBadge
import dev.rishi.ledger.core.designsystem.components.RishiActionButton
import dev.rishi.ledger.core.designsystem.components.RishiActionState
import dev.rishi.ledger.core.designsystem.components.RishiBannerTone
import dev.rishi.ledger.core.designsystem.components.RishiCard
import dev.rishi.ledger.core.designsystem.components.RishiCopyButton
import dev.rishi.ledger.core.designsystem.components.RishiDialogShell
import dev.rishi.ledger.core.designsystem.components.RishiEmptyState
import dev.rishi.ledger.core.designsystem.components.RishiGroupedCard
import dev.rishi.ledger.core.designsystem.components.RishiHairlineDivider
import dev.rishi.ledger.core.designsystem.components.RishiIconButton
import dev.rishi.ledger.core.designsystem.components.RishiPill
import dev.rishi.ledger.core.designsystem.components.RishiSectionHeader
import dev.rishi.ledger.core.designsystem.components.RishiSegmentedControl
import dev.rishi.ledger.core.designsystem.components.RishiStateBanner
import dev.rishi.ledger.core.designsystem.components.RishiSwitch
import dev.rishi.ledger.core.designsystem.components.RishiTextField
import dev.rishi.ledger.core.designsystem.components.horizontalFadingEdge
import dev.rishi.ledger.core.designsystem.icons.RishiIcons
import dev.rishi.ledger.core.designsystem.motion.LocalReducedMotion
import dev.rishi.ledger.core.designsystem.motion.LocalRishiHaptics
import dev.rishi.ledger.core.designsystem.motion.RishiHapticTier
import dev.rishi.ledger.core.designsystem.motion.RishiMotion
import dev.rishi.ledger.core.designsystem.motion.rishiPressScale
import dev.rishi.ledger.core.designsystem.theme.CharcoalColors
import dev.rishi.ledger.core.designsystem.theme.PaperColors
import dev.rishi.ledger.core.designsystem.theme.RishiRadius
import dev.rishi.ledger.core.designsystem.theme.RishiStroke
import dev.rishi.ledger.core.designsystem.theme.RishiTheme
import dev.rishi.ledger.core.model.Account
import dev.rishi.ledger.core.model.AccountKind
import dev.rishi.ledger.core.model.Category
import dev.rishi.ledger.core.model.CategoryFlow
import dev.rishi.ledger.core.model.FlowType
import dev.rishi.ledger.core.model.Money
import dev.rishi.ledger.core.model.RecurringCadence
import dev.rishi.ledger.core.model.RecurringRule
import dev.rishi.ledger.core.model.ThemeMode
import dev.rishi.ledger.core.model.Transaction
import dev.rishi.ledger.core.nativesys.AppUpdateManager
import dev.rishi.ledger.core.nativesys.AutoBookkeepingNotificationService
import dev.rishi.ledger.core.nativesys.BiometricLockManager
import dev.rishi.ledger.core.parser.AiEndpointConfig
import dev.rishi.ledger.core.parser.DirectAiClient
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

private enum class SettingsSubpage {
    BUDGET,
    CAT_ACC,
    RECURRING,
    AI,
    TRASH,
}

/**
 * 「我的」与设置页（三色系分组图标 + 单行右列即时状态 + 视觉化双主题样板卡 + 统一胶囊按钮 + 全屏子页）：
 * - 一屏直接扫描 7–8 项完整设置（不再无图标双行松散堆砌）；
 * - 生活回顾与攒钱罐为独立双入口，账单导入归位数据组并修复为向下箭头 ImportDown；
 * - 预算（含分分类预算）、分类账户、固定收支、AI 配置、回收站均为充裕全屏子页。
 */
@Composable
fun SettingsScreen(
    appVersionName: String,
    appVersionLabel: String,
    flavorLabel: String,
    apiOrigin: String,
    syncStatus: CloudSyncStatus,
    themeMode: ThemeMode,
    hapticsEnabled: Boolean,
    biometricEnabled: Boolean,
    monthlyBudgetCents: Long,
    deletedTransactions: List<Transaction>,
    accounts: List<Account>,
    categories: List<Category>,
    recurringRules: List<RecurringRule>,
    aiConfig: AiEndpointConfig,
    journalCount: Int = 0,
    savingsGoalCount: Int = 0,
    listState: LazyListState = rememberLazyListState(),
    onOpenReview: () -> Unit,
    onOpenSavings: () -> Unit = onOpenReview,
    onSetThemeMode: (ThemeMode) -> Unit,
    onSetHaptics: (Boolean) -> Unit,
    onSetBiometric: (Boolean) -> Unit,
    onSetBudgetCents: (Long) -> Unit,
    onSetCategoryBudget: (String, Long?) -> Unit = { _, _ -> },
    onSaveAiConfig: (AiEndpointConfig) -> Unit,
    onSetApiOrigin: (String) -> Result<String>,
    onGetCurrentSyncCode: () -> String?,
    onCloudLogin: suspend (username: String, password: String) -> Result<String>,
    onCloudRegister: suspend (username: String, password: String, setupCode: String) -> Result<String>,
    onCloudResetPassword: suspend (username: String, recoveryCode: String, newPassword: String) -> Result<String>,
    onCloudLoginWithSyncCode: suspend (syncCode: String) -> Result<String>,
    onCloudSyncNow: () -> Unit,
    onCloudLogout: () -> Unit,
    onExportZip: suspend () -> ByteArray,
    onImportZip: suspend (ByteArray) -> String,
    onExportCsv: suspend () -> ByteArray,
    onImportBillCsv: suspend (ByteArray, String) -> String,
    onRestoreDeleted: (String) -> Unit,
    onPermanentlyDelete: (String) -> Unit,
    onEmptyTrash: () -> Unit,
    onSaveRecurringRule: (String, FlowType, Long, String, String, RecurringCadence, Int, Boolean) -> Unit,
    onToggleRecurring: (RecurringRule) -> Unit,
    onDeleteRecurring: (String) -> Unit,
    onAddCategory: (String, CategoryFlow, String, String) -> Unit,
    onDeleteCategory: (String) -> Unit,
    onAddAccount: (String, AccountKind, Long) -> Unit,
    onDeleteAccount: (String) -> Unit,
    onLoadBenchmark5000: () -> Unit,
    onClearEmpty: () -> Unit,
    showLabTools: Boolean = false,
    onBeforeSystemPickerLaunch: () -> Unit = {},
    onSubpageVisibleChange: (Boolean) -> Unit = {},
    onMessage: (String) -> Unit,
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    val reducedMotion = LocalReducedMotion.current
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val scope = rememberCoroutineScope()

    var activeSubpageName by rememberSaveable { mutableStateOf<String?>(null) }
    val activeSubpage = remember(activeSubpageName) {
        activeSubpageName?.let { name -> SettingsSubpage.entries.firstOrNull { it.name == name } }
    }
    var showAccountDialog by remember { mutableStateOf(false) }
    var showOriginDialog by remember { mutableStateOf(false) }
    var showRecoveryDialog by remember { mutableStateOf(false) }
    var showFontLicensesDialog by remember { mutableStateOf(false) }
    var expandLabTools by rememberSaveable { mutableStateOf(false) }
    var pendingZipBytesConfirm by remember { mutableStateOf<ByteArray?>(null) }
    var confirmAction by remember { mutableStateOf<Triple<String, Boolean, () -> Unit>?>(null) }
    var updateProgress by remember { mutableStateOf<Int?>(null) }
    var updateBusy by remember { mutableStateOf(false) }
    var ioBusy by remember { mutableStateOf(false) }
    var notifGranted by remember { mutableStateOf(AutoBookkeepingNotificationService.isPermissionGranted(context)) }

    BackHandler(enabled = activeSubpage != null) {
        activeSubpageName = null
    }

    LaunchedEffect(activeSubpage) {
        onSubpageVisibleChange(activeSubpage != null)
    }

    DisposableEffect(Unit) {
        onDispose { onSubpageVisibleChange(false) }
    }

    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                notifGranted = AutoBookkeepingNotificationService.isPermissionGranted(context)
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    val zipExportSafLauncher = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/zip")) { uri ->
        if (uri != null && !ioBusy) {
            ioBusy = true
            scope.launch {
                val res = withContext(Dispatchers.IO) {
                    runCatching {
                        val bytes = onExportZip()
                        context.contentResolver.openOutputStream(uri)?.use { it.write(bytes) } ?: error("无法写入目标文件")
                        "已保存全量 ZIP 备份（${bytes.size / 1024} KB）"
                    }
                }
                ioBusy = false
                onMessage(res.getOrElse { "导出 ZIP 失败：${it.message}" })
            }
        }
    }

    val csvExportSafLauncher = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/csv")) { uri ->
        if (uri != null && !ioBusy) {
            ioBusy = true
            scope.launch {
                val res = withContext(Dispatchers.IO) {
                    runCatching {
                        val bytes = onExportCsv()
                        context.contentResolver.openOutputStream(uri)?.use { it.write(bytes) } ?: error("无法写入目标文件")
                        "已保存 UTF-8 BOM CSV 表格（${bytes.size / 1024} KB）"
                    }
                }
                ioBusy = false
                onMessage(res.getOrElse { "导出 CSV 失败：${it.message}" })
            }
        }
    }

    val zipImportLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null && !ioBusy) {
            ioBusy = true
            scope.launch {
                val bytes = withContext(Dispatchers.IO) { context.contentResolver.openInputStream(uri)?.use { it.readBytes() } }
                ioBusy = false
                if (bytes != null) pendingZipBytesConfirm = bytes
            }
        }
    }

    val billCsvImportLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null && !ioBusy) {
            ioBusy = true
            scope.launch {
                val bytes = withContext(Dispatchers.IO) { context.contentResolver.openInputStream(uri)?.use { it.readBytes() } }
                if (bytes != null) {
                    val msg = runCatching { onImportBillCsv(bytes, uri.lastPathSegment ?: "bill.csv") }
                        .getOrElse { "账单导入失败：${it.message}" }
                    onMessage(msg)
                }
                ioBusy = false
            }
        }
    }

    fun shareExportedFileAsync(filename: String, mime: String, producer: suspend () -> ByteArray) {
        if (ioBusy) return
        ioBusy = true
        scope.launch {
            val result = withContext(Dispatchers.IO) {
                runCatching {
                    val bytes = producer()
                    val dir = File(context.filesDir, "exports").apply { mkdirs() }
                    dir.listFiles()?.sortedByDescending { it.lastModified() }?.drop(5)?.forEach { it.delete() }
                    val file = File(dir, filename)
                    file.writeBytes(bytes)
                    file to bytes.size
                }
            }
            ioBusy = false
            result.onSuccess { (file, size) ->
                val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
                val intent = Intent(Intent.ACTION_SEND).apply {
                    type = mime
                    putExtra(Intent.EXTRA_STREAM, uri)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                onBeforeSystemPickerLaunch()
                runCatching { context.startActivity(Intent.createChooser(intent, "分享 $filename").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                onMessage("已生成：$filename（${size / 1024} KB）")
            }.onFailure {
                onMessage("导出失败：${it.message}")
            }
        }
    }

    // 充裕全屏设置子页（替代 380dp 逼仄弹窗）
    val currentSub = activeSubpage
    if (currentSub != null) {
        when (currentSub) {
            SettingsSubpage.BUDGET -> BudgetSubpage(
                monthlyBudgetCents = monthlyBudgetCents,
                categories = categories,
                onSaveMonthly = onSetBudgetCents,
                onSaveCategoryBudget = onSetCategoryBudget,
                onMessage = onMessage,
                onBack = { activeSubpageName = null },
            )
            SettingsSubpage.CAT_ACC -> CatAccSubpage(
                categories = categories,
                accounts = accounts,
                onAddCategory = onAddCategory,
                onDeleteCategory = onDeleteCategory,
                onAddAccount = onAddAccount,
                onDeleteAccount = onDeleteAccount,
                onBack = { activeSubpageName = null },
            )
            SettingsSubpage.RECURRING -> RecurringSubpage(
                rules = recurringRules,
                categories = categories,
                accounts = accounts,
                onSave = onSaveRecurringRule,
                onToggle = onToggleRecurring,
                onDelete = onDeleteRecurring,
                onBack = { activeSubpageName = null },
            )
            SettingsSubpage.AI -> AiConfigSubpage(
                aiConfig = aiConfig,
                onSave = {
                    onSaveAiConfig(it)
                    activeSubpageName = null
                },
                onBack = { activeSubpageName = null },
            )
            SettingsSubpage.TRASH -> TrashSubpage(
                deletedTransactions = deletedTransactions,
                onRestore = onRestoreDeleted,
                onPermanentDelete = onPermanentlyDelete,
                onEmpty = {
                    confirmAction = Triple("确认清空回收站中全部 ${deletedTransactions.size} 笔记录？此操作不可撤销。", true, onEmptyTrash)
                },
                onBack = { activeSubpageName = null },
            )
        }
        return
    }

    LazyColumn(
        state = listState,
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Transparent),
        contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 12.dp, bottom = 148.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item(key = "settings-title") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("我的", style = RishiTheme.typography.pageTitle, color = colors.inkPrimary)
                Text("v$appVersionName", style = RishiTheme.typography.caption, color = colors.inkTertiary)
            }
        }

        // 紧凑云同步状态卡（统一 10dp 圆角图标容器 + 离线对称双按钮 + 登录态可横滚按钮栏防大字裁切）
        item(key = "settings-cloud") {
            val badgeFg = when {
                syncStatus.phase == SyncPhase.SYNCING -> colors.brandInk
                syncStatus.phase == SyncPhase.ERROR -> colors.semanticDanger
                syncStatus.phase == SyncPhase.OFFLINE -> colors.semanticWarning
                syncStatus.enabled -> colors.semanticIncome
                else -> colors.inkSecondary
            }
            val badgeBg = when {
                syncStatus.phase == SyncPhase.SYNCING -> colors.brandWash
                syncStatus.phase == SyncPhase.ERROR -> colors.semanticDangerWash
                syncStatus.phase == SyncPhase.OFFLINE -> colors.semanticWarningWash
                syncStatus.enabled -> colors.semanticIncomeWash
                else -> colors.surfaceTinted
            }
            RishiCard(modifier = Modifier.fillMaxWidth(), contentPadding = PaddingValues(18.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Box(
                        modifier = Modifier.size(44.dp).clip(CircleShape).background(badgeBg),
                        contentAlignment = Alignment.Center,
                    ) {
                        if (syncStatus.phase == SyncPhase.SYNCING) {
                            CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp, color = colors.brandInk)
                        } else {
                            Icon(RishiIcons.CloudSync, contentDescription = null, tint = badgeFg, modifier = Modifier.size(21.dp))
                        }
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = if (syncStatus.enabled) {
                                "${syncStatus.username ?: "同步码模式"}${syncStatus.revision?.let { " · v$it" }.orEmpty()}"
                            } else "离线本地账本",
                            style = RishiTheme.typography.itemTitle,
                            color = colors.inkPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            text = when {
                                syncStatus.enabled && apiOrigin.contains("workers.dev") -> "已开启端到端加密云同步"
                                syncStatus.enabled -> "自定义节点：$apiOrigin"
                                else -> "登录后多端加密同步"
                            },
                            style = RishiTheme.typography.caption,
                            color = colors.inkTertiary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                syncStatus.lastError?.let { err ->
                    Spacer(Modifier.height(8.dp))
                    RishiStateBanner(
                        tone = RishiBannerTone.DANGER,
                        title = err,
                        actionLabel = if (syncStatus.enabled) "重试" else null,
                        onAction = if (syncStatus.enabled) onCloudSyncNow else null,
                    )
                }
                Spacer(Modifier.height(12.dp))
                if (syncStatus.enabled) {
                    LazyRow(
                        modifier = Modifier.fillMaxWidth().horizontalFadingEdge(endFade = 18.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        contentPadding = PaddingValues(end = 18.dp),
                    ) {
                        item {
                            RishiActionButton(
                                label = "立即同步",
                                loadingLabel = "同步中…",
                                state = if (syncStatus.phase == SyncPhase.SYNCING) RishiActionState.LOADING else RishiActionState.IDLE,
                                minWidth = 96.dp,
                                minHeight = 36.dp,
                                onClick = onCloudSyncNow,
                            )
                        }
                        item { RishiPill("恢复码") { showRecoveryDialog = true } }
                        item { RishiPill("同步源") { showOriginDialog = true } }
                        item {
                            RishiPill("退出") {
                                confirmAction = Triple("确认退出云同步？本地账本与照片将完整保留。", false, onCloudLogout)
                            }
                        }
                    }
                } else {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        RishiActionButton(
                            label = "登录 / 注册",
                            minWidth = 96.dp,
                            minHeight = 36.dp,
                            modifier = Modifier.weight(1f),
                            onClick = { showAccountDialog = true },
                        )
                        RishiPill(
                            text = "切换同步源",
                            modifier = Modifier.weight(1f),
                            onClick = { showOriginDialog = true },
                        )
                    }
                }
            }
        }

        // 双独立快捷入口：生活回顾 & 攒钱罐（专属图标，不再混塞或配错箭头）
        item(key = "settings-shortcuts") {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                ShortcutTile(
                    icon = RishiIcons.TimelineBook,
                    tint = colors.brandInk,
                    title = "生活回顾",
                    subtitle = "$journalCount 记 · 照片墙",
                    onClick = onOpenReview,
                    modifier = Modifier.weight(1f),
                )
                ShortcutTile(
                    icon = RishiIcons.Savings,
                    tint = colors.semanticIncome,
                    title = "攒钱罐",
                    subtitle = if (savingsGoalCount > 0) "$savingsGoalCount 个进行中" else "设个温和目标",
                    onClick = onOpenSavings,
                    modifier = Modifier.weight(1f),
                )
            }
        }

        // 分组 1：账本（warm gold）
        item(key = "group-ledger") {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                RishiSectionHeader(title = "账本", modifier = Modifier.padding(horizontal = 4.dp))
                RishiGroupedCard {
                    SettingIndexRow(RishiIcons.BudgetGauge, colors.toneGold, "预算管理", Money.formatPlain(monthlyBudgetCents)) { activeSubpageName = SettingsSubpage.BUDGET.name }
                    RishiHairlineDivider(insetStart = 54.dp)
                    SettingIndexRow(RishiIcons.Wallet, colors.toneGold, "分类与账户", "${categories.size} 分类 · ${accounts.size} 账户") { activeSubpageName = SettingsSubpage.CAT_ACC.name }
                    RishiHairlineDivider(insetStart = 54.dp)
                    SettingIndexRow(RishiIcons.Repeat, colors.toneGold, "固定收支", "${recurringRules.count { it.enabled }} 条启用") { activeSubpageName = SettingsSubpage.RECURRING.name }
                    RishiHairlineDivider(insetStart = 54.dp)
                    SettingIndexRow(RishiIcons.Trash, colors.toneGold, "最近删除", "${deletedTransactions.size} 笔可恢复") { activeSubpageName = SettingsSubpage.TRASH.name }
                }
            }
        }

        // 分组 2：智能与数据（teal）— 修正「账单导入」向下箭头 + 忙碌防重入保护 + 温和未开启态
        item(key = "group-data") {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                RishiSectionHeader(title = "智能与数据", modifier = Modifier.padding(horizontal = 4.dp))
                RishiGroupedCard {
                    SettingIndexRow(
                        icon = RishiIcons.Sparkle,
                        tint = colors.toneTeal,
                        title = "AI 识别配置",
                        value = if (aiConfig.apiKey.isNotBlank()) aiConfig.model.take(14) else "本地规则",
                    ) { activeSubpageName = SettingsSubpage.AI.name }
                    RishiHairlineDivider(insetStart = 54.dp)
                    SettingIndexRow(
                        icon = RishiIcons.Bell,
                        tint = colors.toneTeal,
                        title = "通知自动记账",
                        value = if (notifGranted) "已开启" else "未开启",
                    ) {
                        onBeforeSystemPickerLaunch()
                        AutoBookkeepingNotificationService.openPermissionSettings(context)
                    }
                    RishiHairlineDivider(insetStart = 54.dp)
                    SettingIndexRow(RishiIcons.ImportDown, colors.toneTeal, "账单导入", if (ioBusy) "处理中…" else "微信 / 支付宝") {
                        if (ioBusy) return@SettingIndexRow
                        onBeforeSystemPickerLaunch()
                        billCsvImportLauncher.launch(arrayOf("text/*", "application/octet-stream", "*/*"))
                    }
                    RishiHairlineDivider(insetStart = 54.dp)
                    SettingIndexRow(RishiIcons.ArchiveZip, colors.toneTeal, "导出 ZIP 备份", if (ioBusy) "处理中…" else "含照片") {
                        if (ioBusy) return@SettingIndexRow
                        onBeforeSystemPickerLaunch()
                        zipExportSafLauncher.launch("rishi-backup-${System.currentTimeMillis()}.zip")
                    }
                    RishiHairlineDivider(insetStart = 54.dp)
                    SettingIndexRow(RishiIcons.ExportUp, colors.toneTeal, "分享备份文件", if (ioBusy) "处理中…" else "发至微信等") {
                        shareExportedFileAsync("rishi-backup-${System.currentTimeMillis()}.zip", "application/zip", onExportZip)
                    }
                    RishiHairlineDivider(insetStart = 54.dp)
                    SettingIndexRow(RishiIcons.ImportDown, colors.toneTeal, "导入 ZIP 备份", if (ioBusy) "处理中…" else "离线恢复") {
                        if (ioBusy) return@SettingIndexRow
                        onBeforeSystemPickerLaunch()
                        zipImportLauncher.launch(arrayOf("application/zip", "application/octet-stream", "*/*"))
                    }
                    RishiHairlineDivider(insetStart = 54.dp)
                    SettingIndexRow(RishiIcons.FileSheet, colors.toneTeal, "导出 CSV 表格", if (ioBusy) "处理中…" else "Excel 兼容") {
                        if (ioBusy) return@SettingIndexRow
                        onBeforeSystemPickerLaunch()
                        csvExportSafLauncher.launch("rishi-ledger-${System.currentTimeMillis()}.csv")
                    }
                }
            }
        }

        // 分组 3：外观、隐私与版本（plum）— 视觉化主题色板卡 + 高对比 RishiSwitch
        item(key = "group-appearance") {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                RishiSectionHeader(title = "外观与安全", modifier = Modifier.padding(horizontal = 4.dp))
                RishiGroupedCard {
                    Column(modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                            SettingsIconBadge(RishiIcons.Palette, colors.inkSecondary)
                            Text("界面主题", style = RishiTheme.typography.itemTitle, color = colors.inkPrimary)
                        }
                        Spacer(Modifier.height(12.dp))
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            ThemeSwatchCard("跟随系统", ThemeMode.SYSTEM, themeMode == ThemeMode.SYSTEM, { onSetThemeMode(ThemeMode.SYSTEM) }, Modifier.weight(1f))
                            ThemeSwatchCard("霜瓷浅色", ThemeMode.PAPER, themeMode == ThemeMode.PAPER, { onSetThemeMode(ThemeMode.PAPER) }, Modifier.weight(1f))
                            ThemeSwatchCard("炭曜暗色", ThemeMode.CHARCOAL, themeMode == ThemeMode.CHARCOAL, { onSetThemeMode(ThemeMode.CHARCOAL) }, Modifier.weight(1f))
                        }
                    }
                    RishiHairlineDivider(insetStart = 54.dp)
                    Row(
                        modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 16.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        SettingsIconBadge(RishiIcons.Vibrate, colors.inkSecondary)
                        Column(modifier = Modifier.weight(1f)) {
                            Text("触觉震动反馈", style = RishiTheme.typography.itemTitle, color = colors.inkPrimary)
                            Text("按键、滑动阈值、落笔", style = RishiTheme.typography.caption, color = colors.inkTertiary, maxLines = 1)
                        }
                        RishiSwitch(checked = hapticsEnabled, onCheckedChange = onSetHaptics)
                    }
                    RishiHairlineDivider(insetStart = 54.dp)
                    Row(
                        modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 16.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        SettingsIconBadge(RishiIcons.Shield, colors.inkSecondary)
                        Column(modifier = Modifier.weight(1f)) {
                            Text("生物识别锁屏", style = RishiTheme.typography.itemTitle, color = colors.inkPrimary)
                            Text("切回前台需验证身份", style = RishiTheme.typography.caption, color = colors.inkTertiary, maxLines = 1)
                        }
                        RishiSwitch(
                            checked = biometricEnabled,
                            onCheckedChange = { target ->
                                if (target && !BiometricLockManager.canAuthenticate(context)) {
                                    onMessage("当前设备未设置指纹或系统锁屏密码")
                                } else {
                                    onSetBiometric(target)
                                }
                            },
                        )
                    }
                    RishiHairlineDivider(insetStart = 54.dp)
                    SettingIndexRow(
                        icon = RishiIcons.UpdateArrow,
                        tint = colors.tonePlum,
                        title = "检查应用内更新",
                        value = when {
                            updateProgress != null -> "${updateProgress}%"
                            updateBusy -> "检查中…"
                            else -> flavorLabel
                        },
                    ) {
                        if (updateBusy) return@SettingIndexRow
                        updateBusy = true
                        updateProgress = null
                        scope.launch {
                            val updater = AppUpdateManager(context)
                            updater.checkLatestRelease(appVersionName)
                                .onSuccess { info ->
                                    if (info == null) {
                                        onMessage("当前已是最新版本（$appVersionLabel）")
                                    } else {
                                        onMessage("发现新版本 ${info.tag}，开始下载并校验…")
                                        updater.downloadAndVerifyApk(info) { pct -> updateProgress = pct }
                                            .onSuccess { apk ->
                                                if (!updater.installApk(apk)) onMessage("请允许「安装未知应用」后重试安装")
                                            }
                                            .onFailure { onMessage("下载或校验失败：${it.message}") }
                                    }
                                }
                                .onFailure { onMessage("检查更新失败：${it.message}") }
                            updateProgress = null
                            updateBusy = false
                        }
                    }
                }
            }
        }

        // 实验室工具（仅 Debug / next 预发通道可见）
        if (showLabTools) {
            item(key = "group-lab") {
                RishiGroupedCard {
                    SettingIndexRow(
                        icon = RishiIcons.LabFlask,
                        tint = colors.inkSecondary,
                        title = "实验室与压测",
                        value = if (expandLabTools) "收起" else "展开",
                    ) { expandLabTools = !expandLabTools }
                    AnimatedVisibility(
                        visible = expandLabTools,
                        enter = RishiMotion.expandEnter(reducedMotion),
                        exit = RishiMotion.expandExit(reducedMotion),
                    ) {
                        Column {
                            RishiHairlineDivider(insetStart = 54.dp)
                            SettingIndexRow(RishiIcons.NavInsightsFallback, colors.inkSecondary, "装入 5,000 条压测数据", "演示") {
                                confirmAction = Triple(
                                    "确认替换当前本地账本为 5,000 条压测模拟数据？如含重要记录请先导出 ZIP 备份。",
                                    false,
                                ) {
                                    haptics.perform(RishiHapticTier.COMMIT)
                                    onLoadBenchmark5000()
                                }
                            }
                            RishiHairlineDivider(insetStart = 54.dp)
                            SettingIndexRow(RishiIcons.Journal, colors.inkSecondary, "切换为空账本", "体验空态") {
                                confirmAction = Triple(
                                    "确认清空当前本地流水与记事以体验空账本？",
                                    true,
                                ) {
                                    haptics.perform(RishiHapticTier.WARNING)
                                    onClearEmpty()
                                }
                            }
                        }
                    }
                }
            }
        }

        // 页脚安静版本信息与合规字体鸣谢（完整版本号收纳于底端，顶栏保持轻量整洁）
        item(key = "settings-footer") {
            Column(
                modifier = Modifier.fillMaxWidth().padding(top = 6.dp, bottom = 8.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Text(
                    text = "日拾 · $appVersionLabel · $flavorLabel",
                    style = RishiTheme.typography.caption.copy(fontSize = 11.sp),
                    color = colors.inkTertiary,
                )
                Text(
                    text = "字体鸣谢：HarmonyOS Sans SC · Inter · 查看许可",
                    style = RishiTheme.typography.caption.copy(fontSize = 11.sp),
                    color = colors.inkTertiary,
                    modifier = Modifier
                        .clip(RoundedCornerShape(RishiRadius.pill))
                        .clickable(role = Role.Button) { showFontLicensesDialog = true }
                        .padding(horizontal = 8.dp, vertical = 4.dp),
                )
            }
        }
    }

    // 确认 / 导入 / 账号 / 同步源 / 恢复码 弹窗
    confirmAction?.let { (prompt, isDanger, action) ->
        RishiDialogShell(
            title = "请确认操作",
            onDismiss = { confirmAction = null },
            confirmButton = {
                Button(
                    onClick = { confirmAction = null; action() },
                    shape = RoundedCornerShape(RishiRadius.pill),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = if (isDanger) colors.semanticDangerSolid else colors.brandPrimary,
                        contentColor = if (isDanger) colors.onSolidLight else colors.brandOnPrimary,
                    ),
                ) { Text("确认") }
            },
            dismissButton = { TextButton(onClick = { confirmAction = null }) { Text("取消", color = colors.inkSecondary) } },
        ) {
            Text(prompt, style = RishiTheme.typography.bodyMeta, color = colors.inkSecondary)
        }
    }

    pendingZipBytesConfirm?.let { zipBytes ->
        RishiDialogShell(
            title = "确认导入 ZIP 备份？",
            onDismiss = { pendingZipBytesConfirm = null },
            confirmButton = {
                Button(
                    enabled = !ioBusy,
                    onClick = {
                        val payload = zipBytes
                        pendingZipBytesConfirm = null
                        ioBusy = true
                        scope.launch {
                            val msg = runCatching { onImportZip(payload) }.getOrElse { "导入 ZIP 失败：${it.message}" }
                            ioBusy = false
                            onMessage(msg)
                        }
                    },
                    shape = RoundedCornerShape(RishiRadius.pill),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                ) { Text("确认导入") }
            },
            dismissButton = { TextButton(onClick = { pendingZipBytesConfirm = null }) { Text("取消", color = colors.inkSecondary) } },
        ) {
            Text("将使用该备份文件（${zipBytes.size / 1024} KB）替换当前本机账本并恢复照片。建议先导出当前账本备份。", style = RishiTheme.typography.bodyMeta, color = colors.inkSecondary)
        }
    }

    if (showAccountDialog) {
        AccountSyncDialog(
            onDismiss = { showAccountDialog = false },
            onCloudLogin = onCloudLogin,
            onCloudRegister = onCloudRegister,
            onCloudResetPassword = onCloudResetPassword,
            onCloudLoginWithSyncCode = onCloudLoginWithSyncCode,
            onMessage = onMessage,
        )
    }

    if (showOriginDialog) {
        var originInput by remember { mutableStateOf(apiOrigin) }
        var originErr by remember { mutableStateOf<String?>(null) }
        RishiDialogShell(
            title = "设置云同步源地址",
            onDismiss = { showOriginDialog = false },
            confirmButton = {
                Button(
                    onClick = {
                        onSetApiOrigin(originInput)
                            .onSuccess { showOriginDialog = false }
                            .onFailure { originErr = it.message }
                    },
                    shape = RoundedCornerShape(RishiRadius.pill),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                ) { Text("保存") }
            },
            dismissButton = { TextButton(onClick = { showOriginDialog = false }) { Text("取消", color = colors.inkSecondary) } },
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("绑定自有域名后可一键切为免代理直连；留空恢复默认官方地址。", style = RishiTheme.typography.caption, color = colors.inkSecondary)
                RishiTextField(
                    value = originInput,
                    onValueChange = { originInput = it; originErr = null },
                    placeholder = "https://...",
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                )
                originErr?.let { RishiStateBanner(tone = RishiBannerTone.DANGER, title = it) }
            }
        }
    }

    if (showRecoveryDialog) {
        var revealed by remember { mutableStateOf(false) }
        val syncCode = remember { onGetCurrentSyncCode().orEmpty() }
        RishiDialogShell(
            title = "端到端同步恢复码",
            onDismiss = { showRecoveryDialog = false },
            confirmButton = { TextButton(onClick = { showRecoveryDialog = false }) { Text("关闭", color = colors.inkPrimary) } },
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("恢复码是解密云端账本的唯一凭证，请妥善保管，勿截图外传。", style = RishiTheme.typography.caption, color = colors.inkSecondary)
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(RishiRadius.control))
                        .background(colors.surfaceControl)
                        .border(RishiStroke.hairline, colors.outlineSubtle, RoundedCornerShape(RishiRadius.control))
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                ) {
                    Text(
                        text = if (syncCode.isBlank()) "当前未登录" else if (revealed) syncCode else "${syncCode.take(6)}••••••••••••••••••${syncCode.takeLast(4)}",
                        style = RishiTheme.typography.bodyMeta.copy(fontWeight = FontWeight.Medium),
                        color = colors.inkPrimary,
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    RishiPill(
                        text = if (revealed) "隐藏" else "显示恢复码",
                        leadingIcon = if (revealed) RishiIcons.EyeOff else RishiIcons.Eye,
                    ) { revealed = !revealed }
                    if (syncCode.isNotBlank()) {
                        RishiCopyButton(
                            label = "复制恢复码",
                            copiedLabel = "已复制",
                            onCopy = {
                                val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                                cm?.setPrimaryClip(ClipData.newPlainText("rishi-sync-code", syncCode))
                                onMessage("已复制同步恢复码")
                            },
                        )
                    }
                }
            }
        }
    }

    if (showFontLicensesDialog) {
        var licensesText by remember { mutableStateOf<String?>(null) }
        LaunchedEffect(Unit) {
            licensesText = withContext(Dispatchers.IO) {
                val harmony = runCatching {
                    context.assets.open("licenses/LICENSE-HarmonyOS-Sans.txt").bufferedReader(Charsets.UTF_8).use {
                        sanitizeLicenseText(it.readText())
                    }
                }.getOrElse { "HarmonyOS Sans Fonts License Agreement（许可文件加载失败）" }
                val inter = runCatching {
                    context.assets.open("licenses/LICENSE-Inter-OFL.txt").bufferedReader(Charsets.UTF_8).use {
                        sanitizeLicenseText(it.readText())
                    }
                }.getOrElse { "Inter SIL Open Font License 1.1（许可文件加载失败）" }
                "$harmony\n\n================================================================================\n\n$inter"
            }
        }
        RishiDialogShell(
            title = "字体许可声明",
            onDismiss = { showFontLicensesDialog = false },
            confirmButton = {
                TextButton(onClick = { showFontLicensesDialog = false }) {
                    Text("关闭", color = colors.brandInk)
                }
            },
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 360.dp)
                    .verticalScroll(rememberScrollState()),
            ) {
                Text(
                    text = licensesText ?: "正在读取随包打包的完整字体许可声明…",
                    style = RishiTheme.typography.caption.copy(fontSize = 11.sp, lineHeight = 16.sp),
                    color = colors.inkSecondary,
                )
            }
        }
    }
}

private val RishiIcons.NavInsightsFallback: ImageVector
    get() = navInsights(null)

@Composable
private fun ShortcutTile(
    icon: ImageVector,
    tint: Color,
    title: String,
    subtitle: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = RishiTheme.colors
    RishiCard(
        modifier = modifier.heightIn(min = 96.dp),
        shape = RoundedCornerShape(RishiRadius.tile),
        contentPadding = PaddingValues(16.dp),
        onClick = onClick,
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier.size(36.dp).clip(CircleShape).background(tint.copy(alpha = if (colors.isDark) 0.18f else 0.10f)),
                contentAlignment = Alignment.Center,
            ) {
                Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(18.dp))
            }
            Icon(RishiIcons.ChevronRight, contentDescription = null, tint = colors.inkTertiary.copy(alpha = 0.65f), modifier = Modifier.size(14.dp))
        }
        Spacer(Modifier.height(14.dp))
        Text(title, style = RishiTheme.typography.itemTitle, color = colors.inkPrimary, maxLines = 1)
        Spacer(Modifier.height(2.dp))
        Text(subtitle, style = RishiTheme.typography.caption, color = colors.inkTertiary, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/**
 * Telegram / iOS 风格纯净无框线性图标列（彻底去彩虹方块噪音，统一 24dp 列宽 + 20dp 精锐线性图标）。
 */
@Composable
private fun SettingsIconBadge(icon: ImageVector, @Suppress("UNUSED_PARAMETER") tint: Color) {
    Box(
        modifier = Modifier.size(24.dp),
        contentAlignment = Alignment.Center,
    ) {
        Icon(icon, contentDescription = null, tint = RishiTheme.colors.inkSecondary, modifier = Modifier.size(20.dp))
    }
}

@Composable
private fun SettingIndexRow(
    icon: ImageVector,
    tint: Color,
    title: String,
    value: String,
    valueAccent: Boolean = false,
    onClick: () -> Unit,
) {
    val colors = RishiTheme.colors
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 54.dp)
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        SettingsIconBadge(icon, tint)
        Text(
            text = title,
            style = RishiTheme.typography.itemTitle.copy(fontSize = 15.sp),
            color = colors.inkPrimary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        Text(
            text = value,
            style = RishiTheme.typography.caption.copy(fontSize = 12.sp),
            color = if (valueAccent) colors.brandInk else colors.inkTertiary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Icon(RishiIcons.ChevronRight, contentDescription = null, tint = colors.inkTertiary.copy(alpha = 0.65f), modifier = Modifier.size(15.dp))
    }
}

/**
 * 视觉化主题色板选择卡：高对比选中框 + 勾选角标，彻底根治深色选中态暗红糊字。
 */
@Composable
private fun ThemeSwatchCard(
    label: String,
    mode: ThemeMode,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    val interaction = remember { MutableInteractionSource() }
    val shape = RoundedCornerShape(RishiRadius.control)
    Column(
        modifier = modifier
            .rishiPressScale(interaction, pressedScale = 0.97f)
            .clip(shape)
            .background(if (selected) colors.brandWash else colors.surfaceTinted.copy(alpha = 0.55f))
            .border(
                width = if (selected) RishiStroke.focus else RishiStroke.hairline,
                color = if (selected) colors.brandInk else colors.outlineSubtle,
                shape = shape,
            )
            .semantics(mergeDescendants = true) {
                role = Role.RadioButton
                this.selected = selected
            }
            .clickable(interactionSource = interaction, indication = null) {
                haptics.perform(RishiHapticTier.KEY_TAP)
                onClick()
            }
            .padding(8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(30.dp)
                .clip(RoundedCornerShape(6.dp))
                .border(RishiStroke.hairline, colors.outlineStrong.copy(alpha = 0.45f), RoundedCornerShape(6.dp)),
        ) {
            when (mode) {
                ThemeMode.PAPER -> {
                    Row(modifier = Modifier.fillMaxSize().background(PaperColors.canvas).padding(5.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(modifier = Modifier.size(16.dp, 18.dp).clip(RoundedCornerShape(4.dp)).background(PaperColors.surface))
                        Spacer(Modifier.width(4.dp))
                        Box(modifier = Modifier.size(10.dp).clip(CircleShape).background(PaperColors.brandPrimary))
                        Spacer(Modifier.width(3.dp))
                        Box(modifier = Modifier.size(7.dp).clip(CircleShape).background(PaperColors.brandAccent))
                    }
                }
                ThemeMode.CHARCOAL -> {
                    Row(modifier = Modifier.fillMaxSize().background(CharcoalColors.canvas).padding(5.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(modifier = Modifier.size(16.dp, 18.dp).clip(RoundedCornerShape(4.dp)).background(CharcoalColors.surfaceElevated))
                        Spacer(Modifier.width(4.dp))
                        Box(modifier = Modifier.size(10.dp).clip(CircleShape).background(CharcoalColors.brandPrimary))
                        Spacer(Modifier.width(3.dp))
                        Box(modifier = Modifier.size(7.dp).clip(CircleShape).background(CharcoalColors.brandAccent))
                    }
                }
                ThemeMode.SYSTEM -> {
                    Row(modifier = Modifier.fillMaxSize()) {
                        Box(modifier = Modifier.weight(1f).fillMaxHeight().background(PaperColors.canvas))
                        Box(modifier = Modifier.weight(1f).fillMaxHeight().background(CharcoalColors.canvas))
                    }
                }
            }
            if (selected) {
                Box(
                    modifier = Modifier.align(Alignment.TopEnd).padding(2.dp).size(14.dp).clip(CircleShape).background(colors.brandAccent),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(RishiIcons.Check, contentDescription = null, tint = colors.brandOnAccent, modifier = Modifier.size(9.dp))
                }
            }
        }
        Text(
            text = label,
            style = RishiTheme.typography.caption.copy(fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal),
            color = if (selected) colors.inkPrimary else colors.inkSecondary,
            maxLines = 1,
        )
    }
}

@Composable
private fun SubpageScaffold(
    title: String,
    onBack: () -> Unit,
    trailing: (@Composable () -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    val colors = RishiTheme.colors
    Column(modifier = Modifier.fillMaxSize().background(Color.Transparent)) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(start = 8.dp, end = 18.dp, top = 6.dp, bottom = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            RishiIconButton(
                icon = RishiIcons.Back,
                contentDescription = "返回",
                tint = colors.inkPrimary,
                containerColor = if (colors.isDark) colors.surfaceElevated else colors.surface.copy(alpha = 0.92f),
                iconSize = 18.dp,
                visualSize = 38.dp,
                minTouchSize = 48.dp,
                onClick = onBack,
            )
            Spacer(Modifier.width(6.dp))
            Text(
                text = title,
                style = RishiTheme.typography.dialogTitle.copy(fontSize = 22.sp),
                color = colors.inkPrimary,
                modifier = Modifier.weight(1f),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            trailing?.invoke()
        }
        val navBottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
        Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
            content()
            if (navBottom > 0.dp) {
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .fillMaxWidth()
                        .height(navBottom + 16.dp)
                        .background(
                            Brush.verticalGradient(
                                0.0f to Color.Transparent,
                                0.45f to colors.canvas.copy(alpha = 0.88f),
                                0.78f to colors.canvas,
                                1.0f to colors.canvas,
                            )
                        ),
                )
            }
        }
    }
}

@Composable
private fun BudgetSubpage(
    monthlyBudgetCents: Long,
    categories: List<Category>,
    onSaveMonthly: (Long) -> Unit,
    onSaveCategoryBudget: (String, Long?) -> Unit,
    onMessage: (String) -> Unit,
    onBack: () -> Unit,
) {
    val colors = RishiTheme.colors
    val compactLargeFont = LocalDensity.current.fontScale > 1.18f
    var totalInput by remember(monthlyBudgetCents) { mutableStateOf(Money.formatEditableYuan(monthlyBudgetCents)) }
    val expenseCats = remember(categories) {
        filterBudgetExpenseCategories(categories)
    }

    SubpageScaffold(title = "预算管理", onBack = onBack) {
        val navBottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, top = 16.dp, end = 16.dp, bottom = 28.dp + navBottom),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item {
                RishiCard(modifier = Modifier.fillMaxWidth()) {
                    Text("本月总预算（元）", style = RishiTheme.typography.sectionEyebrow, color = colors.inkSecondary)
                    Spacer(Modifier.height(8.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        RishiTextField(
                            value = totalInput,
                            onValueChange = { totalInput = it },
                            placeholder = "如 2500.50",
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            modifier = Modifier.weight(1f),
                        )
                        Button(
                            onClick = {
                                val parsed = Money.parseBudgetInputToCents(totalInput)
                                if (parsed != null && parsed > 0L) {
                                    totalInput = Money.formatEditableYuan(parsed)
                                    onSaveMonthly(parsed)
                                } else {
                                    onMessage("请输入大于 0 的有效预算金额（最多两位小数）")
                                }
                            },
                            shape = RoundedCornerShape(RishiRadius.pill),
                            colors = ButtonDefaults.buttonColors(containerColor = colors.brandAccent, contentColor = colors.brandOnAccent),
                        ) { Text("保存") }
                    }
                }
            }
            item { RishiSectionHeader(title = "分类月度预算（选填，留空或 0 不限）", modifier = Modifier.padding(horizontal = 4.dp)) }
            item {
                RishiGroupedCard {
                    expenseCats.forEachIndexed { idx, cat ->
                        if (idx > 0) RishiHairlineDivider(insetStart = 54.dp)
                        val savedText = cat.monthlyBudgetCents?.takeIf { it > 0L }?.let { Money.formatEditableYuan(it) }.orEmpty()
                        var catInput by remember(cat.id, cat.monthlyBudgetCents) {
                            mutableStateOf(savedText)
                        }
                        val isDirty = catInput.trim() != savedText.trim()
                        val saveCat = {
                            when (val plan = resolveCategoryBudgetSave(catInput)) {
                                CategoryBudgetSavePlan.Invalid -> onMessage("「${cat.name}」预算格式有误，未更改")
                                is CategoryBudgetSavePlan.Valid -> {
                                    catInput = plan.normalizedInput
                                    onSaveCategoryBudget(cat.id, plan.cents)
                                }
                            }
                        }
                        if (compactLargeFont) {
                            Column(
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    CategoryBadge(iconKey = cat.icon, colorToken = cat.colorToken, size = 30.dp, iconSize = 15.dp)
                                    Text(cat.name, style = RishiTheme.typography.itemTitle.copy(fontSize = 14.sp), color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    RishiTextField(
                                        value = catInput,
                                        onValueChange = { catInput = it },
                                        placeholder = "不限",
                                        minHeight = 36.dp,
                                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                                        modifier = Modifier.weight(1f),
                                    )
                                    RishiPill(
                                        text = if (isDirty) "保存" else "已存",
                                        selected = isDirty,
                                        accentSelected = isDirty,
                                        onClick = saveCat,
                                    )
                                }
                            }
                        } else {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 9.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                CategoryBadge(iconKey = cat.icon, colorToken = cat.colorToken, size = 30.dp, iconSize = 15.dp)
                                Text(
                                    text = cat.name,
                                    style = RishiTheme.typography.itemTitle.copy(fontSize = 14.sp),
                                    color = colors.inkPrimary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f),
                                )
                                RishiTextField(
                                    value = catInput,
                                    onValueChange = { catInput = it },
                                    placeholder = "不限",
                                    minHeight = 36.dp,
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                                    modifier = Modifier.widthIn(min = 80.dp, max = 94.dp),
                                )
                                RishiPill(
                                    text = if (isDirty) "保存" else "已存",
                                    selected = isDirty,
                                    accentSelected = isDirty,
                                    onClick = saveCat,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CatAccSubpage(
    categories: List<Category>,
    accounts: List<Account>,
    onAddCategory: (String, CategoryFlow, String, String) -> Unit,
    onDeleteCategory: (String) -> Unit,
    onAddAccount: (String, AccountKind, Long) -> Unit,
    onDeleteAccount: (String) -> Unit,
    onBack: () -> Unit,
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    var tab by rememberSaveable { mutableStateOf("cat") }
    var newName by remember { mutableStateOf("") }
    var catFlow by remember { mutableStateOf(CategoryFlow.EXPENSE) }
    var catColor by remember { mutableStateOf("food") }
    var accKind by remember { mutableStateOf(AccountKind.BANK) }
    var initBalance by remember { mutableStateOf("0") }
    var formError by remember { mutableStateOf<String?>(null) }
    val colorOptions = remember {
        listOf(
            "food" to "陶土橘",
            "move" to "青瓷蓝",
            "digital" to "靛蓝灰",
            "home" to "麦穗金",
            "fun" to "紫檀色",
            "social" to "胭脂粉",
            "learn" to "竹叶绿",
            "other" to "暖岩灰",
        )
    }

    SubpageScaffold(title = "分类与账户", onBack = onBack) {
        val navBottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, top = 16.dp, end = 16.dp, bottom = 28.dp + navBottom),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item {
                RishiSegmentedControl(
                    options = listOf("cat" to "分类（${categories.size}）", "acc" to "账户（${accounts.size}）"),
                    selected = tab,
                    onSelect = { tab = it; formError = null },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            item {
                RishiCard(modifier = Modifier.fillMaxWidth()) {
                    RishiTextField(
                        value = newName,
                        onValueChange = { newName = it; formError = null },
                        placeholder = if (tab == "cat") "新分类名称" else "新账户名称",
                    )
                    Spacer(Modifier.height(10.dp))
                    if (tab == "cat") {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            RishiPill("支出", selected = catFlow == CategoryFlow.EXPENSE) { catFlow = CategoryFlow.EXPENSE }
                            RishiPill("收入", selected = catFlow == CategoryFlow.INCOME) { catFlow = CategoryFlow.INCOME }
                        }
                        Spacer(Modifier.height(8.dp))
                        LazyRow(
                            modifier = Modifier.horizontalFadingEdge(endFade = 16.dp),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            contentPadding = PaddingValues(end = 16.dp),
                        ) {
                            items(colorOptions) { (token, colorName) ->
                                val c = colors.categoryColor(token)
                                val isSel = catColor == token
                                Box(
                                    modifier = Modifier
                                        .size(38.dp)
                                        .clip(CircleShape)
                                        .semantics {
                                            contentDescription = "颜色：$colorName"
                                            role = Role.RadioButton
                                            selected = isSel
                                        }
                                        .clickable {
                                            haptics.perform(RishiHapticTier.KEY_TAP)
                                            catColor = token
                                        },
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .size(28.dp)
                                            .clip(CircleShape)
                                            .background(c)
                                            .then(if (isSel) Modifier.border(2.dp, colors.inkPrimary, CircleShape) else Modifier),
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        if (isSel) {
                                            Icon(RishiIcons.Check, contentDescription = null, tint = Color.White, modifier = Modifier.size(13.dp))
                                        }
                                    }
                                }
                            }
                        }
                    } else {
                        LazyRow(
                            modifier = Modifier.horizontalFadingEdge(endFade = 16.dp),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            contentPadding = PaddingValues(end = 16.dp),
                        ) {
                            items(AccountKind.entries) { k ->
                                val lbl = when (k) {
                                    AccountKind.WECHAT -> "微信"
                                    AccountKind.ALIPAY -> "支付宝"
                                    AccountKind.BANK -> "银行卡"
                                    AccountKind.CASH -> "现金"
                                    AccountKind.OTHER -> "其他"
                                }
                                RishiPill(lbl, selected = accKind == k) { accKind = k }
                            }
                        }
                        Spacer(Modifier.height(8.dp))
                        RishiTextField(
                            value = initBalance,
                            onValueChange = { initBalance = it; formError = null },
                            placeholder = "期初余额（元）",
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        )
                    }
                    formError?.let {
                        Spacer(Modifier.height(8.dp))
                        RishiStateBanner(tone = RishiBannerTone.DANGER, title = it)
                    }
                    Spacer(Modifier.height(10.dp))
                    Button(
                        onClick = {
                            if (newName.isBlank()) {
                                formError = if (tab == "cat") "请输入新分类名称" else "请输入新账户名称"
                                return@Button
                            }
                            haptics.perform(RishiHapticTier.COMMIT)
                            if (tab == "cat") onAddCategory(newName.trim(), catFlow, catColor, catColor)
                            else onAddAccount(newName.trim(), accKind, Money.parseToCents(initBalance) ?: 0L)
                            newName = ""; initBalance = "0"; formError = null
                        },
                        shape = RoundedCornerShape(RishiRadius.pill),
                        colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                        modifier = Modifier.fillMaxWidth(),
                    ) { Text(if (tab == "cat") "+ 新增分类" else "+ 新增账户") }
                }
            }
            item {
                RishiGroupedCard {
                    if (tab == "cat") {
                        categories.forEachIndexed { idx, cat ->
                            if (idx > 0) RishiHairlineDivider(insetStart = 54.dp)
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 7.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                CategoryBadge(iconKey = cat.icon, colorToken = cat.colorToken, size = 30.dp, iconSize = 15.dp)
                                Text(
                                    text = cat.name,
                                    style = RishiTheme.typography.itemTitle.copy(fontSize = 14.sp),
                                    color = colors.inkPrimary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f),
                                )
                                Text(if (cat.flow == CategoryFlow.INCOME) "收入" else "支出", style = RishiTheme.typography.caption, color = colors.inkTertiary)
                                if (cat.id.startsWith("cat-custom-")) {
                                    RishiIconButton(
                                        icon = RishiIcons.Trash,
                                        contentDescription = "删除分类 ${cat.name}",
                                        tint = colors.semanticDanger,
                                        iconSize = 15.dp,
                                        visualSize = 30.dp,
                                        minTouchSize = 44.dp,
                                        onClick = { onDeleteCategory(cat.id) },
                                    )
                                }
                            }
                        }
                    } else {
                        accounts.forEachIndexed { idx, acc ->
                            if (idx > 0) RishiHairlineDivider(insetStart = 14.dp)
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 9.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(acc.name, style = RishiTheme.typography.itemTitle.copy(fontSize = 14.sp), color = colors.inkPrimary)
                                    Text("期初 ${Money.formatPlain(acc.initialBalanceCents)}", style = RishiTheme.typography.caption, color = colors.inkTertiary)
                                }
                                if (accounts.size > 1) {
                                    RishiIconButton(
                                        icon = RishiIcons.Trash,
                                        contentDescription = "删除账户 ${acc.name}",
                                        tint = colors.semanticDanger,
                                        iconSize = 15.dp,
                                        visualSize = 30.dp,
                                        minTouchSize = 44.dp,
                                        onClick = { onDeleteAccount(acc.id) },
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun RecurringSubpage(
    rules: List<RecurringRule>,
    categories: List<Category>,
    accounts: List<Account>,
    onSave: (String, FlowType, Long, String, String, RecurringCadence, Int, Boolean) -> Unit,
    onToggle: (RecurringRule) -> Unit,
    onDelete: (String) -> Unit,
    onBack: () -> Unit,
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    val reducedMotion = LocalReducedMotion.current
    var showForm by rememberSaveable { mutableStateOf(rules.isEmpty()) }
    var title by remember { mutableStateOf("") }
    var amount by remember { mutableStateOf("") }
    var dayText by remember { mutableStateOf("1") }
    var recFlow by remember { mutableStateOf(FlowType.EXPENSE) }
    var cadence by remember { mutableStateOf(RecurringCadence.MONTHLY) }
    var autoPost by remember { mutableStateOf(false) }
    var formError by remember { mutableStateOf<String?>(null) }
    var deleteRuleConfirm by remember { mutableStateOf<RecurringRule?>(null) }
    var selectedAccId by remember { mutableStateOf(accounts.firstOrNull()?.id ?: "account-wechat") }
    val matchingCats = remember(categories, recFlow) {
        val f = if (recFlow == FlowType.INCOME) CategoryFlow.INCOME else CategoryFlow.EXPENSE
        categories.filter { !it.isDeleted && it.flow == f }
    }
    var selectedCatId by remember(matchingCats) { mutableStateOf(matchingCats.firstOrNull()?.id ?: "cat-home") }

    SubpageScaffold(
        title = "固定收支规则",
        onBack = onBack,
        trailing = {
            RishiPill(
                text = if (showForm) "收起表单" else "+ 新建规则",
                selected = !showForm,
            ) { showForm = !showForm }
        },
    ) {
        val navBottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, top = 16.dp, end = 16.dp, bottom = 28.dp + navBottom),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item(key = "recurring-form") {
                AnimatedVisibility(
                    visible = showForm,
                    enter = RishiMotion.expandEnter(reducedMotion),
                    exit = RishiMotion.expandExit(reducedMotion),
                ) {
                    RishiCard(modifier = Modifier.fillMaxWidth()) {
                        RishiSegmentedControl(
                            options = listOf(FlowType.EXPENSE to "固定支出", FlowType.INCOME to "固定收入"),
                            selected = recFlow,
                            onSelect = { recFlow = it },
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Spacer(Modifier.height(10.dp))
                        RishiTextField(value = title, onValueChange = { title = it; formError = null }, placeholder = "名称（如房租 / 校园网 / 工资）")
                        Spacer(Modifier.height(8.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            RishiTextField(value = amount, onValueChange = { amount = it; formError = null }, placeholder = "金额（元）", keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.weight(1f))
                            if (cadence != RecurringCadence.DAILY) {
                                RishiTextField(value = dayText, onValueChange = { dayText = it }, placeholder = if (cadence == RecurringCadence.WEEKLY) "周几(1-7)" else "几号(1-31)", keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(0.9f))
                            }
                        }
                        Spacer(Modifier.height(8.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            RishiPill("每月", selected = cadence == RecurringCadence.MONTHLY) { cadence = RecurringCadence.MONTHLY }
                            RishiPill("每周", selected = cadence == RecurringCadence.WEEKLY) { cadence = RecurringCadence.WEEKLY }
                            RishiPill("每天", selected = cadence == RecurringCadence.DAILY) { cadence = RecurringCadence.DAILY }
                        }
                        Spacer(Modifier.height(8.dp))
                        LazyRow(
                            modifier = Modifier.horizontalFadingEdge(endFade = 16.dp),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            contentPadding = PaddingValues(end = 16.dp),
                        ) {
                            items(accounts, key = { it.id }) { a ->
                                RishiPill(a.name, selected = selectedAccId == a.id) { selectedAccId = a.id }
                            }
                        }
                        Spacer(Modifier.height(8.dp))
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("到期自动记账（免确认）", style = RishiTheme.typography.bodyMeta, color = colors.inkPrimary)
                            RishiSwitch(checked = autoPost, onCheckedChange = { autoPost = it })
                        }
                        formError?.let {
                            Spacer(Modifier.height(8.dp))
                            RishiStateBanner(tone = RishiBannerTone.DANGER, title = it)
                        }
                        Spacer(Modifier.height(10.dp))
                        Button(
                            onClick = {
                                val cents = Money.parseToCents(amount) ?: 0L
                                val dom = dayText.toIntOrNull()?.coerceIn(1, if (cadence == RecurringCadence.WEEKLY) 7 else 31) ?: 1
                                when {
                                    title.isBlank() -> formError = "请填写固定收支名称"
                                    cents <= 0L -> formError = "请输入大于 0 的金额"
                                    else -> {
                                        haptics.perform(RishiHapticTier.COMMIT)
                                        onSave(title.trim(), recFlow, cents, selectedCatId, selectedAccId, cadence, dom, autoPost)
                                        title = ""; amount = ""; formError = null; showForm = false
                                    }
                                }
                            },
                            shape = RoundedCornerShape(RishiRadius.pill),
                            colors = ButtonDefaults.buttonColors(containerColor = colors.brandAccent, contentColor = colors.brandOnAccent),
                            modifier = Modifier.fillMaxWidth(),
                        ) { Text("+ 添加固定收支规则") }
                    }
                }
            }
            item(key = "recurring-list") {
                if (rules.isEmpty()) {
                    RishiEmptyState(
                        icon = RishiIcons.Repeat,
                        title = "暂无固定收支规则",
                        subtitle = "把房租、会员订阅或工资设为固定规则，到期自动提醒或入账。",
                    )
                } else {
                    RishiGroupedCard {
                        rules.forEachIndexed { idx, r ->
                            if (idx > 0) RishiHairlineDivider(insetStart = 14.dp)
                            val cadenceTxt = when (r.cadence) {
                                RecurringCadence.DAILY -> "每天"
                                RecurringCadence.WEEKLY -> "每周${r.dayOfPeriod ?: 1}"
                                RecurringCadence.MONTHLY -> "每月${r.dayOfPeriod ?: 1}号"
                            }
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text("${r.title} · ${Money.formatPlain(r.amountCents)}", style = RishiTheme.typography.itemTitle.copy(fontSize = 14.sp), color = colors.inkPrimary)
                                    Text("$cadenceTxt · ${if (r.autoPost) "自动入账" else "提醒确认"}", style = RishiTheme.typography.caption, color = colors.inkTertiary)
                                }
                                RishiSwitch(checked = r.enabled, onCheckedChange = { onToggle(r) })
                                RishiIconButton(
                                    icon = RishiIcons.Trash,
                                    contentDescription = "删除规则 ${r.title}",
                                    tint = colors.semanticDanger,
                                    iconSize = 16.dp,
                                    visualSize = 32.dp,
                                    minTouchSize = 44.dp,
                                    onClick = { deleteRuleConfirm = r },
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    deleteRuleConfirm?.let { rule ->
        RishiDialogShell(
            title = "删除固定收支？",
            onDismiss = { deleteRuleConfirm = null },
            confirmButton = {
                Button(
                    onClick = {
                        haptics.perform(RishiHapticTier.WARNING)
                        onDelete(rule.id)
                        deleteRuleConfirm = null
                    },
                    shape = RoundedCornerShape(RishiRadius.pill),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.semanticDangerSolid, contentColor = colors.onSolidLight),
                ) { Text("删除") }
            },
            dismissButton = { TextButton(onClick = { deleteRuleConfirm = null }) { Text("取消", color = colors.inkSecondary) } },
        ) {
            Text("确定删除固定规则「${rule.title}」吗？已入账的历史流水不受影响。", style = RishiTheme.typography.bodyMeta, color = colors.inkSecondary)
        }
    }
}

@Composable
private fun AiConfigSubpage(
    aiConfig: AiEndpointConfig,
    onSave: (AiEndpointConfig) -> Unit,
    onBack: () -> Unit,
) {
    val colors = RishiTheme.colors
    val scope = rememberCoroutineScope()
    var providerKind by remember { mutableStateOf(aiConfig.providerKind) }
    var baseUrl by remember { mutableStateOf(aiConfig.baseUrl) }
    var model by remember { mutableStateOf(aiConfig.model) }
    var imageModel by remember { mutableStateOf(aiConfig.imageModel) }
    var apiKey by remember { mutableStateOf(aiConfig.apiKey) }
    var showApiKey by remember { mutableStateOf(false) }
    var testState by remember { mutableStateOf(RishiActionState.IDLE) }
    var testStatus by remember { mutableStateOf<Pair<Boolean, String>?>(null) }

    SubpageScaffold(title = "AI 识别配置", onBack = onBack) {
        val navBottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
        Column(
            modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(start = 16.dp, top = 16.dp, end = 16.dp, bottom = 28.dp + navBottom),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("API Key 通过 AndroidKeyStore 加密保存在本机，永不上传至云账本。", style = RishiTheme.typography.caption, color = colors.inkSecondary)
            RishiCard(modifier = Modifier.fillMaxWidth()) {
                RishiSegmentedControl(
                    options = listOf("zhipu" to "智谱直连", "openai_compatible" to "OpenAI 兼容"),
                    selected = providerKind,
                    onSelect = {
                        providerKind = it
                        if (it == "zhipu") {
                            baseUrl = AiEndpointConfig.ZHIPU_ENDPOINT
                            model = AiEndpointConfig.ZHIPU_DEFAULT_TEXT_MODEL
                            imageModel = AiEndpointConfig.ZHIPU_DEFAULT_VISION_MODEL
                        }
                    },
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(12.dp))
                if (providerKind != "zhipu") {
                    Text("接口地址", style = RishiTheme.typography.caption, color = colors.inkSecondary)
                    Spacer(Modifier.height(4.dp))
                    RishiTextField(value = baseUrl, onValueChange = { baseUrl = it }, placeholder = "https://...")
                    Spacer(Modifier.height(10.dp))
                }
                Text("文字识别模型", style = RishiTheme.typography.caption, color = colors.inkSecondary)
                Spacer(Modifier.height(4.dp))
                RishiTextField(value = model, onValueChange = { model = it }, placeholder = "模型名")
                Spacer(Modifier.height(10.dp))
                Text("小票读图模型", style = RishiTheme.typography.caption, color = colors.inkSecondary)
                Spacer(Modifier.height(4.dp))
                RishiTextField(value = imageModel, onValueChange = { imageModel = it }, placeholder = "视觉模型名")
                Spacer(Modifier.height(10.dp))
                Text("API Key", style = RishiTheme.typography.caption, color = colors.inkSecondary)
                Spacer(Modifier.height(4.dp))
                RishiTextField(
                    value = apiKey,
                    onValueChange = { apiKey = it },
                    placeholder = "留空则使用离线本地规则",
                    visualTransformation = if (showApiKey) VisualTransformation.None else PasswordVisualTransformation(),
                    trailingIcon = {
                        RishiIconButton(
                            icon = if (showApiKey) RishiIcons.EyeOff else RishiIcons.Eye,
                            contentDescription = if (showApiKey) "隐藏 API Key" else "显示 API Key",
                            tint = colors.inkSecondary,
                            iconSize = 16.dp,
                            visualSize = 28.dp,
                            minTouchSize = 40.dp,
                            onClick = { showApiKey = !showApiKey },
                        )
                    },
                )
                Spacer(Modifier.height(14.dp))
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    RishiActionButton(
                        label = "测试连接",
                        loadingLabel = "测试中…",
                        state = testState,
                        containerColor = colors.surfaceControl,
                        contentColor = colors.inkPrimary,
                        modifier = Modifier.weight(1f),
                        onClick = {
                            if (testState != RishiActionState.IDLE) return@RishiActionButton
                            testState = RishiActionState.LOADING
                            testStatus = null
                            scope.launch {
                                val cfg = AiEndpointConfig(providerKind, baseUrl, model, imageModel, apiKey)
                                val res = DirectAiClient().testConnection(cfg)
                                testStatus = res.fold({ true to it }, { false to (it.message ?: "连接失败，请核对地址与密钥") })
                                testState = RishiActionState.IDLE
                            }
                        },
                    )
                    Button(
                        onClick = { onSave(AiEndpointConfig(providerKind, baseUrl, model, imageModel, apiKey)) },
                        shape = RoundedCornerShape(RishiRadius.pill),
                        colors = ButtonDefaults.buttonColors(containerColor = colors.brandAccent, contentColor = colors.brandOnAccent),
                        modifier = Modifier.weight(1f).heightIn(min = 38.dp),
                    ) { Text("加密保存") }
                }
                testStatus?.let { (ok, msg) ->
                    Spacer(Modifier.height(10.dp))
                    RishiStateBanner(
                        tone = if (ok) RishiBannerTone.INCOME else RishiBannerTone.DANGER,
                        title = msg,
                    )
                }
            }
        }
    }
}

@Composable
private fun TrashSubpage(
    deletedTransactions: List<Transaction>,
    onRestore: (String) -> Unit,
    onPermanentDelete: (String) -> Unit,
    onEmpty: () -> Unit,
    onBack: () -> Unit,
) {
    val colors = RishiTheme.colors
    SubpageScaffold(
        title = "最近删除",
        onBack = onBack,
        trailing = if (deletedTransactions.isNotEmpty()) {
            { RishiPill("清空（${deletedTransactions.size}）") { onEmpty() } }
        } else null,
    ) {
        val navBottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, top = 16.dp, end = 16.dp, bottom = 28.dp + navBottom),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (deletedTransactions.isEmpty()) {
                item(key = "trash-empty") {
                    RishiEmptyState(
                        icon = RishiIcons.Trash,
                        title = "回收站是空的",
                        subtitle = "最近删除的流水会暂留在这里，随时可以一键恢复。",
                    )
                }
            } else {
                items(deletedTransactions, key = { it.id }) { tx ->
                    RishiCard(
                        modifier = Modifier.fillMaxWidth().animateItem(),
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = tx.note.ifBlank { "已删账目" },
                                    style = RishiTheme.typography.itemTitle.copy(fontSize = 14.sp),
                                    color = colors.inkPrimary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    text = "${tx.date} · ${Money.formatPlain(tx.amountCents)}",
                                    style = RishiTheme.typography.numericMeta,
                                    color = colors.inkTertiary,
                                )
                            }
                            RishiPill("恢复", selected = true) { onRestore(tx.id) }
                            RishiIconButton(
                                icon = RishiIcons.Trash,
                                contentDescription = "彻底清除",
                                tint = colors.semanticDanger,
                                iconSize = 16.dp,
                                visualSize = 32.dp,
                                minTouchSize = 44.dp,
                                onClick = { onPermanentDelete(tx.id) },
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AccountSyncDialog(
    onDismiss: () -> Unit,
    onCloudLogin: suspend (username: String, password: String) -> Result<String>,
    onCloudRegister: suspend (username: String, password: String, setupCode: String) -> Result<String>,
    onCloudResetPassword: suspend (username: String, recoveryCode: String, newPassword: String) -> Result<String>,
    onCloudLoginWithSyncCode: suspend (syncCode: String) -> Result<String>,
    onMessage: (String) -> Unit,
) {
    val colors = RishiTheme.colors
    val scope = rememberCoroutineScope()
    var mode by remember { mutableStateOf("login") }
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }
    var setupCode by remember { mutableStateOf("") }
    var recoveryCode by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var formError by remember { mutableStateOf<String?>(null) }

    RishiDialogShell(
        title = when (mode) {
            "register" -> "注册云同步账号"
            "reset" -> "用恢复码重设密码"
            "synccode" -> "恢复码直接接入"
            else -> "登录云同步账号"
        },
        subtitle = "端到端加密 · 仅本机与你持有密钥",
        onDismiss = { if (!busy) onDismiss() },
        scrollableContent = true,
        confirmButton = {
            RishiActionButton(
                label = when (mode) {
                    "register" -> "注册并同步"
                    "reset" -> "重设并同步"
                    "synccode" -> "恢复码接入"
                    else -> "登录并同步"
                },
                loadingLabel = "连接中…",
                state = if (busy) RishiActionState.LOADING else RishiActionState.IDLE,
                minWidth = 108.dp,
                onClick = {
                    formError = null
                    val uTrim = username.trim()
                    val codePoints = password.codePointCount(0, password.length)
                    when (mode) {
                        "login" -> {
                            if (uTrim.length !in 2..32) { formError = "用户名需为 2–32 位"; return@RishiActionButton }
                            if (codePoints < 10) { formError = "密码至少需要 10 个字符"; return@RishiActionButton }
                        }
                        "register" -> {
                            if (uTrim.length !in 2..32) { formError = "用户名需为 2–32 位"; return@RishiActionButton }
                            if (codePoints < 10) { formError = "密码至少需要 10 个字符"; return@RishiActionButton }
                            if (setupCode.isBlank()) { formError = "请输入服务器开启口令"; return@RishiActionButton }
                        }
                        "reset" -> {
                            if (uTrim.length !in 2..32) { formError = "用户名需为 2–32 位"; return@RishiActionButton }
                            if (recoveryCode.replace(Regex("\\s+"), "").length < 32) { formError = "请输入完整恢复码"; return@RishiActionButton }
                            if (codePoints < 10) { formError = "新密码至少需要 10 个字符"; return@RishiActionButton }
                        }
                        "synccode" -> {
                            if (recoveryCode.replace(Regex("\\s+"), "").length < 32) { formError = "请输入完整恢复码"; return@RishiActionButton }
                        }
                    }
                    busy = true
                    scope.launch {
                        val res = when (mode) {
                            "register" -> onCloudRegister(uTrim, password, setupCode)
                            "reset" -> onCloudResetPassword(uTrim, recoveryCode, password)
                            "synccode" -> onCloudLoginWithSyncCode(recoveryCode)
                            else -> onCloudLogin(uTrim, password)
                        }
                        busy = false
                        res.onSuccess { msg -> onMessage(msg); onDismiss() }
                            .onFailure { err -> formError = err.message ?: "请求失败，请重试" }
                    }
                },
            )
        },
        dismissButton = {
            TextButton(enabled = !busy, onClick = onDismiss) { Text("取消", color = colors.inkSecondary) }
        },
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                RishiPill("登录", selected = mode == "login", modifier = Modifier.weight(1f)) { if (!busy) { mode = "login"; formError = null } }
                RishiPill("注册", selected = mode == "register", modifier = Modifier.weight(1f)) { if (!busy) { mode = "register"; formError = null } }
            }
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                RishiPill("重设密码", selected = mode == "reset", modifier = Modifier.weight(1f)) { if (!busy) { mode = "reset"; formError = null } }
                RishiPill("恢复码直登", selected = mode == "synccode", modifier = Modifier.weight(1f)) { if (!busy) { mode = "synccode"; formError = null } }
            }
            if (mode != "synccode") {
                RishiTextField(value = username, onValueChange = { username = it; formError = null }, placeholder = "用户名（2-32 位）", enabled = !busy)
            }
            if (mode == "reset" || mode == "synccode") {
                RishiTextField(value = recoveryCode, onValueChange = { recoveryCode = it; formError = null }, placeholder = "43 位同步恢复码", enabled = !busy)
            }
            if (mode != "synccode") {
                RishiTextField(
                    value = password,
                    onValueChange = { password = it; formError = null },
                    placeholder = if (mode == "reset") "新密码（至少 10 位）" else "密码（至少 10 位）",
                    visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                    trailingIcon = {
                        RishiIconButton(
                            icon = if (showPassword) RishiIcons.EyeOff else RishiIcons.Eye,
                            contentDescription = if (showPassword) "隐藏密码" else "显示密码",
                            tint = colors.inkSecondary,
                            iconSize = 16.dp,
                            visualSize = 28.dp,
                            minTouchSize = 40.dp,
                            onClick = { showPassword = !showPassword },
                        )
                    },
                    enabled = !busy,
                )
            }
            if (mode == "register") {
                RishiTextField(value = setupCode, onValueChange = { setupCode = it; formError = null }, placeholder = "开启口令（SETUP_CODE）", enabled = !busy)
            }
            formError?.let { RishiStateBanner(tone = RishiBannerTone.DANGER, title = it) }
        }
    }
}

/**
 * 预算分类列表严格排除已删除、非支出类目及内部转账默认分类（精确 `id != "cat-transfer"`），
 * 保留合法的自定义/同步支出分类（包括 id 为 `transfer` 的消费类目）。
 */
internal fun filterBudgetExpenseCategories(categories: List<Category>): List<Category> =
    categories.filter { !it.isDeleted && it.flow == CategoryFlow.EXPENSE && it.id != "cat-transfer" }

internal sealed interface CategoryBudgetSavePlan {
    data class Valid(val cents: Long?, val normalizedInput: String) : CategoryBudgetSavePlan
    data object Invalid : CategoryBudgetSavePlan
}

/**
 * 解析并归一化分类预算输入，确保等价数值（如已存 100 时输入 `100.00` 或无限额时输入 `0`）保存后与规范文本对齐以复位脏态。
 */
internal fun resolveCategoryBudgetSave(rawInput: String): CategoryBudgetSavePlan {
    val trimmed = rawInput.trim()
    if (trimmed.isEmpty()) {
        return CategoryBudgetSavePlan.Valid(cents = null, normalizedInput = "")
    }
    val parsed = Money.parseBudgetInputToCents(trimmed) ?: return CategoryBudgetSavePlan.Invalid
    return if (parsed == 0L) {
        CategoryBudgetSavePlan.Valid(cents = null, normalizedInput = "")
    } else {
        CategoryBudgetSavePlan.Valid(cents = parsed, normalizedInput = Money.formatEditableYuan(parsed))
    }
}

/** 清理许可声明文本中的无效 NUL 控制字符与首尾空白，防止弹窗正文夹带不可见填充字节。 */
internal fun sanitizeLicenseText(raw: String): String =
    raw.replace("\u0000", "").trim()
