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
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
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
import androidx.compose.material3.IconButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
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
import dev.rishi.ledger.core.designsystem.components.RishiBannerTone
import dev.rishi.ledger.core.designsystem.components.RishiCard
import dev.rishi.ledger.core.designsystem.components.RishiDialogShell
import dev.rishi.ledger.core.designsystem.components.RishiGroupedCard
import dev.rishi.ledger.core.designsystem.components.RishiHairlineDivider
import dev.rishi.ledger.core.designsystem.components.RishiPill
import dev.rishi.ledger.core.designsystem.components.RishiSectionHeader
import dev.rishi.ledger.core.designsystem.components.RishiSegmentedControl
import dev.rishi.ledger.core.designsystem.components.RishiStateBanner
import dev.rishi.ledger.core.designsystem.components.RishiSwitch
import dev.rishi.ledger.core.designsystem.components.RishiTextField
import dev.rishi.ledger.core.designsystem.icons.RishiIcons
import dev.rishi.ledger.core.designsystem.motion.LocalRishiHaptics
import dev.rishi.ledger.core.designsystem.motion.RishiHapticTier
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
    onMessage: (String) -> Unit,
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val scope = rememberCoroutineScope()

    var activeSubpage by remember { mutableStateOf<SettingsSubpage?>(null) }
    var showAccountDialog by remember { mutableStateOf(false) }
    var showOriginDialog by remember { mutableStateOf(false) }
    var showRecoveryDialog by remember { mutableStateOf(false) }
    var expandLabTools by remember { mutableStateOf(false) }
    var pendingZipBytesConfirm by remember { mutableStateOf<ByteArray?>(null) }
    var confirmAction by remember { mutableStateOf<Pair<String, () -> Unit>?>(null) }
    var updateProgress by remember { mutableStateOf<Int?>(null) }
    var updateBusy by remember { mutableStateOf(false) }
    var notifGranted by remember { mutableStateOf(AutoBookkeepingNotificationService.isPermissionGranted(context)) }

    BackHandler(enabled = activeSubpage != null) {
        activeSubpage = null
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
        if (uri != null) {
            scope.launch {
                val res = withContext(Dispatchers.IO) {
                    runCatching {
                        val bytes = onExportZip()
                        context.contentResolver.openOutputStream(uri)?.use { it.write(bytes) } ?: error("无法写入目标文件")
                        "已保存全量 ZIP 备份（${bytes.size / 1024} KB）"
                    }
                }
                onMessage(res.getOrElse { "导出 ZIP 失败：${it.message}" })
            }
        }
    }

    val csvExportSafLauncher = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/csv")) { uri ->
        if (uri != null) {
            scope.launch {
                val res = withContext(Dispatchers.IO) {
                    runCatching {
                        val bytes = onExportCsv()
                        context.contentResolver.openOutputStream(uri)?.use { it.write(bytes) } ?: error("无法写入目标文件")
                        "已保存 UTF-8 BOM CSV 表格（${bytes.size / 1024} KB）"
                    }
                }
                onMessage(res.getOrElse { "导出 CSV 失败：${it.message}" })
            }
        }
    }

    val zipImportLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            scope.launch {
                val bytes = withContext(Dispatchers.IO) { context.contentResolver.openInputStream(uri)?.use { it.readBytes() } }
                if (bytes != null) pendingZipBytesConfirm = bytes
            }
        }
    }

    val billCsvImportLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            scope.launch {
                val bytes = withContext(Dispatchers.IO) { context.contentResolver.openInputStream(uri)?.use { it.readBytes() } }
                if (bytes != null) {
                    val msg = runCatching { onImportBillCsv(bytes, uri.lastPathSegment ?: "bill.csv") }
                        .getOrElse { "账单导入失败：${it.message}" }
                    onMessage(msg)
                }
            }
        }
    }

    fun shareExportedFileAsync(filename: String, mime: String, producer: suspend () -> ByteArray) {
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
                onBack = { activeSubpage = null },
            )
            SettingsSubpage.CAT_ACC -> CatAccSubpage(
                categories = categories,
                accounts = accounts,
                onAddCategory = onAddCategory,
                onDeleteCategory = onDeleteCategory,
                onAddAccount = onAddAccount,
                onDeleteAccount = onDeleteAccount,
                onBack = { activeSubpage = null },
            )
            SettingsSubpage.RECURRING -> RecurringSubpage(
                rules = recurringRules,
                categories = categories,
                accounts = accounts,
                onSave = onSaveRecurringRule,
                onToggle = onToggleRecurring,
                onDelete = onDeleteRecurring,
                onBack = { activeSubpage = null },
            )
            SettingsSubpage.AI -> AiConfigSubpage(
                aiConfig = aiConfig,
                onSave = {
                    onSaveAiConfig(it)
                    activeSubpage = null
                },
                onBack = { activeSubpage = null },
            )
            SettingsSubpage.TRASH -> TrashSubpage(
                deletedTransactions = deletedTransactions,
                onRestore = onRestoreDeleted,
                onPermanentDelete = onPermanentlyDelete,
                onEmpty = {
                    confirmAction = "确认清空回收站中全部 ${deletedTransactions.size} 笔记录？此操作不可撤销。" to onEmptyTrash
                },
                onBack = { activeSubpage = null },
            )
        }
        return
    }

    LazyColumn(
        state = listState,
        modifier = Modifier
            .fillMaxSize()
            .background(colors.canvas),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 122.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item(key = "settings-title") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("我的", style = RishiTheme.typography.editorialTitle, color = colors.inkPrimary)
                Text(appVersionLabel, style = RishiTheme.typography.caption, color = colors.inkTertiary)
            }
        }

        // 紧凑云同步状态卡（统一同排按钮均为胶囊 RishiRadius.pill，消除圆角割裂！）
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
            RishiCard(modifier = Modifier.fillMaxWidth(), contentPadding = PaddingValues(14.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Box(
                        modifier = Modifier.size(38.dp).clip(CircleShape).background(badgeBg),
                        contentAlignment = Alignment.Center,
                    ) {
                        if (syncStatus.phase == SyncPhase.SYNCING) {
                            CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp, color = colors.brandInk)
                        } else {
                            Icon(RishiIcons.CloudSync, contentDescription = null, tint = badgeFg, modifier = Modifier.size(19.dp))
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
                Spacer(Modifier.height(10.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (syncStatus.enabled) {
                        Button(
                            onClick = onCloudSyncNow,
                            shape = RoundedCornerShape(RishiRadius.pill),
                            colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 7.dp),
                            modifier = Modifier.heightIn(min = 34.dp),
                        ) { Text(if (syncStatus.phase == SyncPhase.SYNCING) "同步中…" else "立即同步", fontSize = 12.5.sp) }
                        RishiPill("恢复码") { showRecoveryDialog = true }
                        RishiPill("同步源") { showOriginDialog = true }
                        RishiPill("退出") {
                            confirmAction = "确认退出云同步？本地账本与照片将完整保留。" to onCloudLogout
                        }
                    } else {
                        Button(
                            onClick = { showAccountDialog = true },
                            shape = RoundedCornerShape(RishiRadius.pill),
                            colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 7.dp),
                            modifier = Modifier.heightIn(min = 34.dp),
                        ) { Text("登录 / 注册", fontSize = 12.5.sp) }
                        RishiPill("切换同步源") { showOriginDialog = true }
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
                    SettingIndexRow(RishiIcons.BudgetGauge, colors.toneGold, "预算管理", Money.formatPlain(monthlyBudgetCents)) { activeSubpage = SettingsSubpage.BUDGET }
                    RishiHairlineDivider(insetStart = 54.dp)
                    SettingIndexRow(RishiIcons.Wallet, colors.toneGold, "分类与账户", "${categories.size} 分类 · ${accounts.size} 账户") { activeSubpage = SettingsSubpage.CAT_ACC }
                    RishiHairlineDivider(insetStart = 54.dp)
                    SettingIndexRow(RishiIcons.Repeat, colors.toneGold, "固定收支", "${recurringRules.count { it.enabled }} 条启用") { activeSubpage = SettingsSubpage.RECURRING }
                    RishiHairlineDivider(insetStart = 54.dp)
                    SettingIndexRow(RishiIcons.Trash, colors.toneGold, "最近删除", "${deletedTransactions.size} 笔可恢复") { activeSubpage = SettingsSubpage.TRASH }
                }
            }
        }

        // 分组 2：智能与数据（teal）— 修正「账单导入」向下箭头！
        item(key = "group-data") {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                RishiSectionHeader(title = "智能与数据", modifier = Modifier.padding(horizontal = 4.dp))
                RishiGroupedCard {
                    SettingIndexRow(
                        icon = RishiIcons.Sparkle,
                        tint = colors.toneTeal,
                        title = "AI 识别配置",
                        value = if (aiConfig.apiKey.isNotBlank()) aiConfig.model.take(14) else "本地规则",
                    ) { activeSubpage = SettingsSubpage.AI }
                    RishiHairlineDivider(insetStart = 54.dp)
                    SettingIndexRow(
                        icon = RishiIcons.Bell,
                        tint = colors.toneTeal,
                        title = "通知自动记账",
                        value = if (notifGranted) "已开启" else "未授权",
                        valueAccent = !notifGranted,
                    ) {
                        onBeforeSystemPickerLaunch()
                        AutoBookkeepingNotificationService.openPermissionSettings(context)
                    }
                    RishiHairlineDivider(insetStart = 54.dp)
                    SettingIndexRow(RishiIcons.ImportDown, colors.toneTeal, "账单导入", "微信 / 支付宝") {
                        onBeforeSystemPickerLaunch()
                        billCsvImportLauncher.launch(arrayOf("text/*", "application/octet-stream", "*/*"))
                    }
                    RishiHairlineDivider(insetStart = 54.dp)
                    SettingIndexRow(RishiIcons.ArchiveZip, colors.toneTeal, "导出 ZIP 备份", "含照片") {
                        onBeforeSystemPickerLaunch()
                        zipExportSafLauncher.launch("rishi-backup-${System.currentTimeMillis()}.zip")
                    }
                    RishiHairlineDivider(insetStart = 54.dp)
                    SettingIndexRow(RishiIcons.ExportUp, colors.toneTeal, "分享备份文件", "发至微信等") {
                        shareExportedFileAsync("rishi-backup-${System.currentTimeMillis()}.zip", "application/zip", onExportZip)
                    }
                    RishiHairlineDivider(insetStart = 54.dp)
                    SettingIndexRow(RishiIcons.ImportDown, colors.toneTeal, "导入 ZIP 备份", "离线恢复") {
                        onBeforeSystemPickerLaunch()
                        zipImportLauncher.launch(arrayOf("application/zip", "application/octet-stream", "*/*"))
                    }
                    RishiHairlineDivider(insetStart = 54.dp)
                    SettingIndexRow(RishiIcons.FileSheet, colors.toneTeal, "导出 CSV 表格", "Excel 兼容") {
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
                    Column(modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 12.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            SettingsIconBadge(RishiIcons.Palette, colors.tonePlum)
                            Text("界面主题", style = RishiTheme.typography.itemTitle, color = colors.inkPrimary)
                        }
                        Spacer(Modifier.height(10.dp))
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            ThemeSwatchCard("跟随系统", ThemeMode.SYSTEM, themeMode == ThemeMode.SYSTEM, { onSetThemeMode(ThemeMode.SYSTEM) }, Modifier.weight(1f))
                            ThemeSwatchCard("宣纸浅色", ThemeMode.PAPER, themeMode == ThemeMode.PAPER, { onSetThemeMode(ThemeMode.PAPER) }, Modifier.weight(1f))
                            ThemeSwatchCard("暖炭深色", ThemeMode.CHARCOAL, themeMode == ThemeMode.CHARCOAL, { onSetThemeMode(ThemeMode.CHARCOAL) }, Modifier.weight(1f))
                        }
                    }
                    RishiHairlineDivider(insetStart = 54.dp)
                    Row(
                        modifier = Modifier.fillMaxWidth().heightIn(min = 50.dp).padding(horizontal = 14.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        SettingsIconBadge(RishiIcons.Vibrate, colors.tonePlum)
                        Column(modifier = Modifier.weight(1f)) {
                            Text("触觉震动反馈", style = RishiTheme.typography.itemTitle, color = colors.inkPrimary)
                            Text("按键、滑动阈值、落笔", style = RishiTheme.typography.caption, color = colors.inkTertiary, maxLines = 1)
                        }
                        RishiSwitch(checked = hapticsEnabled, onCheckedChange = onSetHaptics)
                    }
                    RishiHairlineDivider(insetStart = 54.dp)
                    Row(
                        modifier = Modifier.fillMaxWidth().heightIn(min = 50.dp).padding(horizontal = 14.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        SettingsIconBadge(RishiIcons.Shield, colors.tonePlum)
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
                    AnimatedVisibility(visible = expandLabTools) {
                        Column {
                            RishiHairlineDivider(insetStart = 54.dp)
                            SettingIndexRow(RishiIcons.NavInsightsFallback, colors.inkSecondary, "装入 5,000 条压测数据", "演示") {
                                confirmAction = "确认替换当前本地账本为 5,000 条压测模拟数据？如含重要记录请先导出 ZIP 备份。" to {
                                    haptics.perform(RishiHapticTier.COMMIT)
                                    onLoadBenchmark5000()
                                }
                            }
                            RishiHairlineDivider(insetStart = 54.dp)
                            SettingIndexRow(RishiIcons.Journal, colors.inkSecondary, "切换为空账本", "体验空态") {
                                confirmAction = "确认清空当前本地流水与记事以体验空账本？" to {
                                    haptics.perform(RishiHapticTier.WARNING)
                                    onClearEmpty()
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // 确认 / 导入 / 账号 / 同步源 / 恢复码 弹窗
    confirmAction?.let { (prompt, action) ->
        RishiDialogShell(
            title = "请确认操作",
            onDismiss = { confirmAction = null },
            confirmButton = {
                Button(
                    onClick = { confirmAction = null; action() },
                    shape = RoundedCornerShape(RishiRadius.pill),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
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
                    onClick = {
                        val payload = zipBytes
                        pendingZipBytesConfirm = null
                        scope.launch {
                            val msg = runCatching { onImportZip(payload) }.getOrElse { "导入 ZIP 失败：${it.message}" }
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
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("恢复码是解密云端账本的唯一凭证，请妥善保管，勿截图外传。", style = RishiTheme.typography.caption, color = colors.inkSecondary)
                Text(
                    text = if (syncCode.isBlank()) "当前未登录" else if (revealed) syncCode else "${syncCode.take(6)}••••••••••••••••••${syncCode.takeLast(4)}",
                    style = RishiTheme.typography.bodyMeta.copy(fontWeight = FontWeight.Medium),
                    color = colors.inkPrimary,
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    RishiPill(if (revealed) "隐藏" else "显示恢复码") { revealed = !revealed }
                    if (syncCode.isNotBlank()) {
                        RishiPill("复制恢复码", selected = true) {
                            val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                            cm?.setPrimaryClip(ClipData.newPlainText("rishi-sync-code", syncCode))
                            onMessage("已复制同步恢复码")
                        }
                    }
                }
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
    RishiCard(modifier = modifier, contentPadding = PaddingValues(13.dp), onClick = onClick) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Box(
                modifier = Modifier.size(34.dp).clip(RoundedCornerShape(10.dp)).background(tint.copy(alpha = if (colors.isDark) 0.22f else 0.12f)),
                contentAlignment = Alignment.Center,
            ) {
                Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(18.dp))
            }
            Column(modifier = Modifier.weight(1f)) {
                Text(title, style = RishiTheme.typography.itemTitle.copy(fontSize = 14.sp), color = colors.inkPrimary, maxLines = 1)
                Text(subtitle, style = RishiTheme.typography.caption.copy(fontSize = 10.5.sp), color = colors.inkTertiary, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

@Composable
private fun SettingsIconBadge(icon: ImageVector, tint: Color) {
    val isDark = RishiTheme.colors.isDark
    Box(
        modifier = Modifier
            .size(30.dp)
            .clip(RoundedCornerShape(8.dp))
            .background(tint.copy(alpha = if (isDark) 0.22f else 0.12f)),
        contentAlignment = Alignment.Center,
    ) {
        Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(16.dp))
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
            .heightIn(min = 48.dp)
            .clickable(onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        SettingsIconBadge(icon, tint)
        Text(
            text = title,
            style = RishiTheme.typography.itemTitle.copy(fontSize = 14.sp),
            color = colors.inkPrimary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        Text(
            text = value,
            style = RishiTheme.typography.caption.copy(fontSize = 11.5.sp),
            color = if (valueAccent) colors.brandInk else colors.inkTertiary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Icon(RishiIcons.ChevronRight, contentDescription = null, tint = colors.inkTertiary.copy(alpha = 0.7f), modifier = Modifier.size(15.dp))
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
    val shape = RoundedCornerShape(RishiRadius.control)
    Column(
        modifier = modifier
            .clip(shape)
            .background(if (selected) colors.brandWash else colors.surfaceTinted.copy(alpha = 0.55f))
            .border(
                width = if (selected) RishiStroke.focus else RishiStroke.hairline,
                color = if (selected) colors.brandInk else colors.outlineSubtle,
                shape = shape,
            )
            .clickable {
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
                        Box(modifier = Modifier.size(16.dp, 18.dp).clip(RoundedCornerShape(3.dp)).background(PaperColors.surface))
                        Spacer(Modifier.width(4.dp))
                        Box(modifier = Modifier.size(10.dp).clip(CircleShape).background(PaperColors.brandPrimary))
                    }
                }
                ThemeMode.CHARCOAL -> {
                    Row(modifier = Modifier.fillMaxSize().background(CharcoalColors.canvas).padding(5.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(modifier = Modifier.size(16.dp, 18.dp).clip(RoundedCornerShape(3.dp)).background(CharcoalColors.surface))
                        Spacer(Modifier.width(4.dp))
                        Box(modifier = Modifier.size(10.dp).clip(CircleShape).background(CharcoalColors.brandInk))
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
                    modifier = Modifier.align(Alignment.TopEnd).padding(2.dp).size(14.dp).clip(CircleShape).background(colors.brandInk),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(RishiIcons.Check, contentDescription = null, tint = if (colors.isDark) CharcoalColors.canvas else Color.White, modifier = Modifier.size(9.dp))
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
    content: @Composable () -> Unit,
) {
    val colors = RishiTheme.colors
    Column(modifier = Modifier.fillMaxSize().background(colors.canvas)) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(start = 6.dp, end = 16.dp, top = 6.dp, bottom = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onBack) {
                Icon(RishiIcons.Back, contentDescription = "返回", tint = colors.inkPrimary)
            }
            Text(title, style = RishiTheme.typography.editorialTitle, color = colors.inkPrimary)
        }
        RishiHairlineDivider()
        content()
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
    var totalInput by remember(monthlyBudgetCents) { mutableStateOf(Money.formatEditableYuan(monthlyBudgetCents)) }
    val expenseCats = remember(categories) { categories.filter { !it.isDeleted && it.flow == CategoryFlow.EXPENSE } }

    SubpageScaffold(title = "预算管理", onBack = onBack) {
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(16.dp),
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
                                    onSaveMonthly(parsed)
                                } else {
                                    onMessage("请输入大于 0 的有效预算金额（最多两位小数）")
                                }
                            },
                            shape = RoundedCornerShape(RishiRadius.pill),
                            colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                        ) { Text("保存") }
                    }
                }
            }
            item { RishiSectionHeader(title = "分类月度预算（选填，留空或 0 不限）", modifier = Modifier.padding(horizontal = 4.dp)) }
            item {
                RishiGroupedCard {
                    expenseCats.forEachIndexed { idx, cat ->
                        if (idx > 0) RishiHairlineDivider(insetStart = 54.dp)
                        var catInput by remember(cat.id, cat.monthlyBudgetCents) {
                            mutableStateOf(cat.monthlyBudgetCents?.takeIf { it > 0L }?.let { Money.formatEditableYuan(it) }.orEmpty())
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 9.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            CategoryBadge(iconKey = cat.icon, colorToken = cat.colorToken, size = 30.dp, iconSize = 15.dp)
                            Text(cat.name, style = RishiTheme.typography.itemTitle.copy(fontSize = 14.sp), color = colors.inkPrimary, modifier = Modifier.weight(1f))
                            RishiTextField(
                                value = catInput,
                                onValueChange = { catInput = it },
                                placeholder = "不限",
                                minHeight = 34.dp,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                                modifier = Modifier.width(88.dp),
                            )
                            RishiPill("保存", selected = catInput.isNotBlank()) {
                                val trimmed = catInput.trim()
                                if (trimmed.isEmpty()) {
                                    onSaveCategoryBudget(cat.id, null)
                                } else {
                                    val parsed = Money.parseBudgetInputToCents(trimmed)
                                    when {
                                        parsed == null -> onMessage("「${cat.name}」预算格式有误，未更改")
                                        parsed == 0L -> onSaveCategoryBudget(cat.id, null)
                                        else -> onSaveCategoryBudget(cat.id, parsed)
                                    }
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
    var tab by remember { mutableStateOf("cat") }
    var newName by remember { mutableStateOf("") }
    var catFlow by remember { mutableStateOf(CategoryFlow.EXPENSE) }
    var catColor by remember { mutableStateOf("food") }
    var accKind by remember { mutableStateOf(AccountKind.BANK) }
    var initBalance by remember { mutableStateOf("0") }

    SubpageScaffold(title = "分类与账户", onBack = onBack) {
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item {
                RishiSegmentedControl(
                    options = listOf("cat" to "分类（${categories.size}）", "acc" to "账户（${accounts.size}）"),
                    selected = tab,
                    onSelect = { tab = it },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            item {
                RishiCard(modifier = Modifier.fillMaxWidth()) {
                    RishiTextField(value = newName, onValueChange = { newName = it }, placeholder = if (tab == "cat") "新分类名称" else "新账户名称")
                    Spacer(Modifier.height(10.dp))
                    if (tab == "cat") {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            RishiPill("支出", selected = catFlow == CategoryFlow.EXPENSE) { catFlow = CategoryFlow.EXPENSE }
                            RishiPill("收入", selected = catFlow == CategoryFlow.INCOME) { catFlow = CategoryFlow.INCOME }
                        }
                        Spacer(Modifier.height(8.dp))
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            items(listOf("food", "move", "digital", "home", "fun", "social", "learn", "other")) { token ->
                                val c = colors.categoryColor(token)
                                Box(
                                    modifier = Modifier
                                        .size(26.dp)
                                        .clip(CircleShape)
                                        .background(c)
                                        .then(if (catColor == token) Modifier.border(2.dp, colors.inkPrimary, CircleShape) else Modifier)
                                        .clickable { catColor = token },
                                )
                            }
                        }
                    } else {
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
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
                        RishiTextField(value = initBalance, onValueChange = { initBalance = it }, placeholder = "期初余额（元）", keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
                    }
                    Spacer(Modifier.height(10.dp))
                    Button(
                        onClick = {
                            if (newName.isNotBlank()) {
                                if (tab == "cat") onAddCategory(newName.trim(), catFlow, catColor, catColor)
                                else onAddAccount(newName.trim(), accKind, Money.parseToCents(initBalance) ?: 0L)
                                newName = ""; initBalance = "0"
                            }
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
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 9.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                CategoryBadge(iconKey = cat.icon, colorToken = cat.colorToken, size = 30.dp, iconSize = 15.dp)
                                Text(cat.name, style = RishiTheme.typography.itemTitle.copy(fontSize = 14.sp), color = colors.inkPrimary, modifier = Modifier.weight(1f))
                                Text(if (cat.flow == CategoryFlow.INCOME) "收入" else "支出", style = RishiTheme.typography.caption, color = colors.inkTertiary)
                                if (cat.id.startsWith("cat-custom-")) {
                                    Text("删除", style = RishiTheme.typography.caption, color = colors.semanticDanger, modifier = Modifier.clickable { onDeleteCategory(cat.id) }.padding(6.dp))
                                }
                            }
                        }
                    } else {
                        accounts.forEachIndexed { idx, acc ->
                            if (idx > 0) RishiHairlineDivider(insetStart = 14.dp)
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 11.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(acc.name, style = RishiTheme.typography.itemTitle.copy(fontSize = 14.sp), color = colors.inkPrimary)
                                    Text("期初 ${Money.formatPlain(acc.initialBalanceCents)}", style = RishiTheme.typography.caption, color = colors.inkTertiary)
                                }
                                if (accounts.size > 1) {
                                    Text("删除", style = RishiTheme.typography.caption, color = colors.semanticDanger, modifier = Modifier.clickable { onDeleteAccount(acc.id) }.padding(6.dp))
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
    var title by remember { mutableStateOf("") }
    var amount by remember { mutableStateOf("") }
    var dayText by remember { mutableStateOf("1") }
    var recFlow by remember { mutableStateOf(FlowType.EXPENSE) }
    var cadence by remember { mutableStateOf(RecurringCadence.MONTHLY) }
    var autoPost by remember { mutableStateOf(false) }
    var selectedAccId by remember { mutableStateOf(accounts.firstOrNull()?.id ?: "account-wechat") }
    val matchingCats = remember(categories, recFlow) {
        val f = if (recFlow == FlowType.INCOME) CategoryFlow.INCOME else CategoryFlow.EXPENSE
        categories.filter { !it.isDeleted && it.flow == f }
    }
    var selectedCatId by remember(matchingCats) { mutableStateOf(matchingCats.firstOrNull()?.id ?: "cat-home") }

    SubpageScaffold(title = "固定收支规则", onBack = onBack) {
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item {
                RishiCard(modifier = Modifier.fillMaxWidth()) {
                    RishiSegmentedControl(
                        options = listOf(FlowType.EXPENSE to "固定支出", FlowType.INCOME to "固定收入"),
                        selected = recFlow,
                        onSelect = { recFlow = it },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Spacer(Modifier.height(10.dp))
                    RishiTextField(value = title, onValueChange = { title = it }, placeholder = "名称（如房租 / 校园网 / 工资）")
                    Spacer(Modifier.height(8.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        RishiTextField(value = amount, onValueChange = { amount = it }, placeholder = "金额（元）", keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.weight(1f))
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
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        items(accounts, key = { it.id }) { a ->
                            RishiPill(a.name, selected = selectedAccId == a.id) { selectedAccId = a.id }
                        }
                    }
                    Spacer(Modifier.height(8.dp))
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("到期自动记账（免确认）", style = RishiTheme.typography.bodyMeta, color = colors.inkPrimary)
                        RishiSwitch(checked = autoPost, onCheckedChange = { autoPost = it })
                    }
                    Spacer(Modifier.height(10.dp))
                    Button(
                        onClick = {
                            val cents = Money.parseToCents(amount) ?: 0L
                            val dom = dayText.toIntOrNull()?.coerceIn(1, if (cadence == RecurringCadence.WEEKLY) 7 else 31) ?: 1
                            if (title.isNotBlank() && cents > 0L) {
                                onSave(title, recFlow, cents, selectedCatId, selectedAccId, cadence, dom, autoPost)
                                title = ""; amount = ""
                            }
                        },
                        shape = RoundedCornerShape(RishiRadius.pill),
                        colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                        modifier = Modifier.fillMaxWidth(),
                    ) { Text("+ 添加固定收支规则") }
                }
            }
            item {
                if (rules.isEmpty()) {
                    Text("暂无固定收支规则。", style = RishiTheme.typography.caption, color = colors.inkTertiary, modifier = Modifier.padding(horizontal = 4.dp))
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
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text("${r.title} · ${Money.formatPlain(r.amountCents)}", style = RishiTheme.typography.itemTitle.copy(fontSize = 14.sp), color = colors.inkPrimary)
                                    Text("$cadenceTxt · ${if (r.autoPost) "自动入账" else "提醒确认"}", style = RishiTheme.typography.caption, color = colors.inkTertiary)
                                }
                                RishiSwitch(checked = r.enabled, onCheckedChange = { onToggle(r) })
                                Spacer(Modifier.width(8.dp))
                                Icon(RishiIcons.Trash, contentDescription = "删除", tint = colors.semanticDanger, modifier = Modifier.size(16.dp).clickable { onDelete(r.id) })
                            }
                        }
                    }
                }
            }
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
    var testStatus by remember { mutableStateOf<String?>(null) }

    SubpageScaffold(title = "AI 识别配置", onBack = onBack) {
        Column(
            modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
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
                RishiTextField(value = apiKey, onValueChange = { apiKey = it }, placeholder = "留空则使用离线本地规则", visualTransformation = PasswordVisualTransformation())
                Spacer(Modifier.height(14.dp))
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    RishiPill("测试连接", modifier = Modifier.weight(1f)) {
                        testStatus = "测试中…"
                        scope.launch {
                            val cfg = AiEndpointConfig(providerKind, baseUrl, model, imageModel, apiKey)
                            testStatus = DirectAiClient().testConnection(cfg).fold({ it }, { it.message ?: "失败" })
                        }
                    }
                    Button(
                        onClick = { onSave(AiEndpointConfig(providerKind, baseUrl, model, imageModel, apiKey)) },
                        shape = RoundedCornerShape(RishiRadius.pill),
                        colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                        modifier = Modifier.weight(1f),
                    ) { Text("加密保存") }
                }
                testStatus?.let {
                    Spacer(Modifier.height(8.dp))
                    RishiStateBanner(tone = RishiBannerTone.INFO, title = it)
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
    SubpageScaffold(title = "最近删除（${deletedTransactions.size}）", onBack = onBack) {
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (deletedTransactions.isEmpty()) {
                item {
                    Text("回收站是空的。", style = RishiTheme.typography.bodyMeta, color = colors.inkSecondary)
                }
            } else {
                item {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                        RishiPill("清空回收站") { onEmpty() }
                    }
                }
                item {
                    RishiGroupedCard {
                        deletedTransactions.forEachIndexed { idx, tx ->
                            if (idx > 0) RishiHairlineDivider(insetStart = 14.dp)
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(tx.note.ifBlank { "已删账目" }, style = RishiTheme.typography.itemTitle.copy(fontSize = 14.sp), color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text("${tx.date} · ${Money.formatPlain(tx.amountCents)}", style = RishiTheme.typography.numericMeta, color = colors.inkTertiary)
                                }
                                Text("恢复", style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.SemiBold), color = colors.brandInk, modifier = Modifier.clickable { onRestore(tx.id) }.padding(8.dp))
                                Text("清除", style = RishiTheme.typography.caption, color = colors.semanticDanger, modifier = Modifier.clickable { onPermanentDelete(tx.id) }.padding(8.dp))
                            }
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
        confirmButton = {
            Button(
                enabled = !busy,
                onClick = {
                    formError = null
                    val uTrim = username.trim()
                    val codePoints = password.codePointCount(0, password.length)
                    when (mode) {
                        "login" -> {
                            if (uTrim.length !in 2..32) { formError = "用户名需为 2–32 位"; return@Button }
                            if (codePoints < 10) { formError = "密码至少需要 10 个字符"; return@Button }
                        }
                        "register" -> {
                            if (uTrim.length !in 2..32) { formError = "用户名需为 2–32 位"; return@Button }
                            if (codePoints < 10) { formError = "密码至少需要 10 个字符"; return@Button }
                            if (setupCode.isBlank()) { formError = "请输入服务器开启口令"; return@Button }
                        }
                        "reset" -> {
                            if (uTrim.length !in 2..32) { formError = "用户名需为 2–32 位"; return@Button }
                            if (recoveryCode.replace(Regex("\\s+"), "").length < 32) { formError = "请输入完整恢复码"; return@Button }
                            if (codePoints < 10) { formError = "新密码至少需要 10 个字符"; return@Button }
                        }
                        "synccode" -> {
                            if (recoveryCode.replace(Regex("\\s+"), "").length < 32) { formError = "请输入完整恢复码"; return@Button }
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
                shape = RoundedCornerShape(RishiRadius.pill),
                colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
            ) {
                if (busy) {
                    CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp, color = colors.brandOnPrimary)
                } else {
                    Text(
                        when (mode) {
                            "register" -> "注册并同步"
                            "reset" -> "重设并同步"
                            "synccode" -> "恢复码接入"
                            else -> "登录并同步"
                        }
                    )
                }
            }
        },
        dismissButton = {
            TextButton(enabled = !busy, onClick = onDismiss) { Text("取消", color = colors.inkSecondary) }
        },
    ) {
        Column(modifier = Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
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
                        Text(
                            if (showPassword) "隐藏" else "显示",
                            style = RishiTheme.typography.caption,
                            color = colors.inkSecondary,
                            modifier = Modifier.clickable { showPassword = !showPassword },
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
