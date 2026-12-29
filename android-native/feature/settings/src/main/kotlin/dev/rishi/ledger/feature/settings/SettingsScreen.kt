package dev.rishi.ledger.feature.settings

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import dev.rishi.ledger.core.database.CloudSyncStatus
import dev.rishi.ledger.core.database.SyncPhase
import dev.rishi.ledger.core.designsystem.components.RishiBannerTone
import dev.rishi.ledger.core.designsystem.components.RishiCard
import dev.rishi.ledger.core.designsystem.components.RishiDialogShell
import dev.rishi.ledger.core.designsystem.components.RishiHairlineDivider
import dev.rishi.ledger.core.designsystem.components.RishiPill
import dev.rishi.ledger.core.designsystem.components.RishiSectionHeader
import dev.rishi.ledger.core.designsystem.components.RishiStateBanner
import dev.rishi.ledger.core.designsystem.icons.RishiIcons
import dev.rishi.ledger.core.designsystem.motion.LocalRishiHaptics
import dev.rishi.ledger.core.designsystem.motion.RishiHapticTier
import dev.rishi.ledger.core.designsystem.theme.RishiRadius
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
    listState: LazyListState = rememberLazyListState(),
    onOpenReview: () -> Unit,
    onSetThemeMode: (ThemeMode) -> Unit,
    onSetHaptics: (Boolean) -> Unit,
    onSetBiometric: (Boolean) -> Unit,
    onSetBudgetCents: (Long) -> Unit,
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
    onAddCategory: (String, CategoryFlow) -> Unit,
    onDeleteCategory: (String) -> Unit,
    onAddAccount: (String, AccountKind, Long) -> Unit,
    onDeleteAccount: (String) -> Unit,
    onLoadBenchmark5000: () -> Unit,
    onClearEmpty: () -> Unit,
    onMessage: (String) -> Unit,
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val scope = rememberCoroutineScope()

    var showAccountDialog by remember { mutableStateOf(false) }
    var showOriginDialog by remember { mutableStateOf(false) }
    var showRecoveryDialog by remember { mutableStateOf(false) }
    var showBudgetDialog by remember { mutableStateOf(false) }
    var showAiDialog by remember { mutableStateOf(false) }
    var showTrashDialog by remember { mutableStateOf(false) }
    var showRecurringDialog by remember { mutableStateOf(false) }
    var showCatAccDialog by remember { mutableStateOf(false) }
    var expandLabTools by remember { mutableStateOf(false) }
    var pendingZipBytesConfirm by remember { mutableStateOf<ByteArray?>(null) }
    var confirmAction by remember { mutableStateOf<Pair<String, () -> Unit>?>(null) }
    var updateProgress by remember { mutableStateOf<Int?>(null) }
    var updateBusy by remember { mutableStateOf(false) }
    var notifGranted by remember { mutableStateOf(AutoBookkeepingNotificationService.isPermissionGranted(context)) }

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
                if (bytes != null) {
                    pendingZipBytesConfirm = bytes
                }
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
                runCatching { context.startActivity(Intent.createChooser(intent, "分享 $filename").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                onMessage("已生成：$filename（${size / 1024} KB）")
            }.onFailure {
                onMessage("导出失败：${it.message}")
            }
        }
    }

    LazyColumn(
        state = listState,
        modifier = Modifier
            .fillMaxSize()
            .background(colors.canvas),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 116.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item(key = "settings-title") {
            Text("我的", style = RishiTheme.typography.pageTitle, color = colors.inkPrimary)
        }

        // 顶栏账号与端到端云同步状态卡（语义徽标 + 异常轻提示条 + 严格单主按钮）
        item(key = "settings-cloud") {
            val badgeBg = when {
                syncStatus.phase == SyncPhase.SYNCING -> colors.brandWash
                syncStatus.phase == SyncPhase.ERROR -> colors.semanticDangerWash
                syncStatus.phase == SyncPhase.OFFLINE -> colors.semanticWarningWash
                syncStatus.enabled -> colors.semanticIncomeWash
                else -> colors.surfaceTinted
            }
            val badgeFg = when {
                syncStatus.phase == SyncPhase.SYNCING -> colors.brandPrimary
                syncStatus.phase == SyncPhase.ERROR -> colors.semanticDanger
                syncStatus.phase == SyncPhase.OFFLINE -> colors.semanticWarning
                syncStatus.enabled -> colors.semanticIncome
                else -> colors.inkSecondary
            }
            val badgeText = when {
                syncStatus.phase == SyncPhase.SYNCING -> "同步中"
                syncStatus.phase == SyncPhase.ERROR -> "同步异常"
                syncStatus.phase == SyncPhase.OFFLINE -> "离线"
                syncStatus.enabled -> "已加密同步"
                else -> "本地离线"
            }
            RishiCard(modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.Top,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Surface(
                                shape = RoundedCornerShape(RishiRadius.pill),
                                color = badgeBg,
                            ) {
                                Text(
                                    text = badgeText,
                                    style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.SemiBold),
                                    color = badgeFg,
                                    maxLines = 1,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                                )
                            }
                        }
                        Spacer(Modifier.height(6.dp))
                        Text(
                            text = if (syncStatus.enabled) {
                                val userPart = syncStatus.username ?: "同步码模式"
                                val revPart = syncStatus.revision?.let { " · v$it" }.orEmpty()
                                "云同步已开启 · $userPart$revPart"
                            } else "离线本地账本",
                            style = RishiTheme.typography.itemTitle,
                            color = colors.inkPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Spacer(Modifier.height(2.dp))
                        val originDisplay = if (apiOrigin.contains("workers.dev")) "默认云同步节点 · 端到端加密" else "自定义同步源：$apiOrigin"
                        Text(
                            text = originDisplay,
                            style = RishiTheme.typography.caption,
                            color = colors.inkTertiary,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    Spacer(Modifier.width(8.dp))
                    if (syncStatus.phase == SyncPhase.SYNCING) {
                        CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp, color = colors.brandPrimary)
                    } else {
                        Icon(RishiIcons.CloudSync, contentDescription = null, tint = badgeFg, modifier = Modifier.size(22.dp))
                    }
                }
                syncStatus.lastError?.let { err ->
                    Spacer(Modifier.height(10.dp))
                    RishiStateBanner(
                        tone = RishiBannerTone.DANGER,
                        title = err,
                        actionLabel = if (syncStatus.enabled) "重试" else null,
                        onAction = if (syncStatus.enabled) onCloudSyncNow else null,
                    )
                }
                Spacer(Modifier.height(12.dp))
                if (syncStatus.enabled) {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            Button(
                                onClick = onCloudSyncNow,
                                shape = RoundedCornerShape(RishiRadius.control),
                                colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                                modifier = Modifier.heightIn(min = 42.dp),
                            ) {
                                Text(if (syncStatus.phase == SyncPhase.SYNCING) "同步中…" else "立即同步", maxLines = 1)
                            }
                            RishiPill(text = "恢复码", onClick = { showRecoveryDialog = true })
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            RishiPill(text = "切换同步源", onClick = { showOriginDialog = true })
                            RishiPill(text = "退出账号", onClick = {
                                confirmAction = "确认退出云同步？本地账本与照片将完整保留。" to onCloudLogout
                            })
                        }
                    }
                } else {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Button(
                            onClick = { showAccountDialog = true },
                            shape = RoundedCornerShape(RishiRadius.control),
                            colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                            modifier = Modifier.heightIn(min = 42.dp),
                        ) {
                            Text("登录 / 注册", maxLines = 1)
                        }
                        RishiPill(text = "切换同步源", onClick = { showOriginDialog = true })
                    }
                }
            }
        }

        // 快捷功能格（统一 36dp 淡底圆标视觉语言）
        item(key = "settings-quickgrid") {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                RishiCard(modifier = Modifier.weight(1f), onClick = onOpenReview) {
                    Box(
                        modifier = Modifier.size(36.dp).clip(CircleShape).background(colors.brandPrimary.copy(alpha = 0.12f)),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(RishiIcons.StarFilled, contentDescription = null, tint = colors.brandPrimary, modifier = Modifier.size(18.dp))
                    }
                    Spacer(Modifier.height(8.dp))
                    Text("回顾与攒钱罐", style = RishiTheme.typography.itemTitle, color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text("照片墙 · 攒钱目标", style = RishiTheme.typography.caption, color = colors.inkTertiary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                RishiCard(
                    modifier = Modifier.weight(1f),
                    onClick = { billCsvImportLauncher.launch(arrayOf("text/*", "application/octet-stream", "*/*")) },
                ) {
                    Box(
                        modifier = Modifier.size(36.dp).clip(CircleShape).background(colors.catMove.copy(alpha = 0.12f)),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(RishiIcons.Share, contentDescription = null, tint = colors.catMove, modifier = Modifier.size(18.dp))
                    }
                    Spacer(Modifier.height(8.dp))
                    Text("账单导入", style = RishiTheme.typography.itemTitle, color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text("微信 · 支付宝 CSV", style = RishiTheme.typography.caption, color = colors.inkTertiary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }

        // 账本与固定收支
        item(key = "group-ledger") {
            RishiCard(modifier = Modifier.fillMaxWidth()) {
                RishiSectionHeader(title = "账本与固定收支")
                Spacer(Modifier.height(6.dp))
                SettingActionRow("本月总预算", Money.formatPlain(monthlyBudgetCents)) { showBudgetDialog = true }
                RishiHairlineDivider()
                SettingActionRow("分类与账户管理", "${categories.size} 个分类 · ${accounts.size} 个账户") { showCatAccDialog = true }
                RishiHairlineDivider()
                SettingActionRow("固定收支规则", "${recurringRules.count { it.enabled }} 条已启用") { showRecurringDialog = true }
                RishiHairlineDivider()
                SettingActionRow("最近删除回收站", "${deletedTransactions.size} 笔可恢复") { showTrashDialog = true }
            }
        }

        // AI 与自动记账
        item(key = "group-ai") {
            RishiCard(modifier = Modifier.fillMaxWidth()) {
                RishiSectionHeader(title = "AI 与自动记账")
                Spacer(Modifier.height(6.dp))
                SettingActionRow(
                    title = "AI 识别与读图配置",
                    subtitle = if (aiConfig.apiKey.isNotBlank()) "${aiConfig.providerKind} · ${aiConfig.model}" else "未填 Key（自动走本地规则）",
                ) { showAiDialog = true }
                RishiHairlineDivider()
                SettingActionRow(
                    title = "支付通知自动记账权限",
                    subtitle = if (notifGranted) "已授权（支持微信、支付宝及主流银行）" else "未授权，点击前往系统开启",
                ) {
                    AutoBookkeepingNotificationService.openPermissionSettings(context)
                }
            }
        }

        // 外观与触觉
        item(key = "group-appearance") {
            RishiCard(modifier = Modifier.fillMaxWidth()) {
                RishiSectionHeader(title = "外观与触觉")
                Spacer(Modifier.height(10.dp))
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    val modes = listOf(
                        ThemeMode.SYSTEM to "跟随系统",
                        ThemeMode.PAPER to "宣纸浅色",
                        ThemeMode.CHARCOAL to "暖炭深色",
                    )
                    items(modes) { (mode, label) ->
                        RishiPill(
                            text = label,
                            selected = themeMode == mode,
                            onClick = {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                onSetThemeMode(mode)
                            },
                        )
                    }
                }
                Spacer(Modifier.height(10.dp))
                RishiHairlineDivider()
                Row(
                    modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp).padding(top = 6.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("触觉震动反馈", style = RishiTheme.typography.itemTitle, color = colors.inkPrimary)
                        Text("按键轻拨、滑动阈值、记账落笔、警示", style = RishiTheme.typography.caption, color = colors.inkTertiary)
                    }
                    Switch(checked = hapticsEnabled, onCheckedChange = onSetHaptics)
                }
            }
        }

        // 安全与隐私
        item(key = "group-security") {
            RishiCard(modifier = Modifier.fillMaxWidth()) {
                RishiSectionHeader(title = "安全与隐私")
                Spacer(Modifier.height(6.dp))
                Row(
                    modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("生物识别 / 锁屏保护", style = RishiTheme.typography.itemTitle, color = colors.inkPrimary)
                        Text("冷启动与切回前台需验证身份，草稿不丢失", style = RishiTheme.typography.caption, color = colors.inkTertiary)
                    }
                    Switch(
                        checked = biometricEnabled,
                        onCheckedChange = { target ->
                            if (target && !BiometricLockManager.canAuthenticate(context)) {
                                onMessage("当前设备未设置指纹或系统锁屏密码，无法开启生物识别锁")
                            } else {
                                onSetBiometric(target)
                            }
                        },
                    )
                }
            }
        }

        // 备份与版本更新
        item(key = "group-backup") {
            RishiCard(modifier = Modifier.fillMaxWidth()) {
                RishiSectionHeader(title = "备份与版本更新")
                Spacer(Modifier.height(6.dp))
                SettingActionRow("导出全量 ZIP 备份", "保存至本机，兼容电脑 Web 伴侣与照片") {
                    zipExportSafLauncher.launch("rishi-backup-${System.currentTimeMillis()}.zip")
                }
                RishiHairlineDivider()
                SettingActionRow("分享全量 ZIP 备份", "通过微信或文件传输助手发送") {
                    shareExportedFileAsync("rishi-backup-${System.currentTimeMillis()}.zip", "application/zip", onExportZip)
                }
                RishiHairlineDivider()
                SettingActionRow("导入 ZIP 备份", "离线恢复账本与照片（导入前二次确认）") {
                    zipImportLauncher.launch(arrayOf("application/zip", "application/octet-stream", "*/*"))
                }
                RishiHairlineDivider()
                SettingActionRow("导出 CSV 表格", "保存至本机，可直接用 Excel / WPS 打开") {
                    csvExportSafLauncher.launch("rishi-ledger-${System.currentTimeMillis()}.csv")
                }
                RishiHairlineDivider()
                SettingActionRow(
                    title = when {
                        updateProgress != null -> "正在下载并校验更新（${updateProgress}%）…"
                        updateBusy -> "正在检查新版本…"
                        else -> "检查应用内更新"
                    },
                    subtitle = "$appVersionLabel · $flavorLabel · 自动校验完整性",
                ) {
                    if (updateBusy) return@SettingActionRow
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
                                            val launched = updater.installApk(apk)
                                            if (!launched) {
                                                onMessage("请在系统设置允许「安装未知应用」后重试安装")
                                            }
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

        // 实验室与测试工具（默认收起，与日常账本设置隔离防误触）
        item(key = "group-lab") {
            RishiCard(modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable { expandLabTools = !expandLabTools },
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("实验室与压测工具", style = RishiTheme.typography.itemTitle, color = colors.inkSecondary)
                        Text(if (expandLabTools) "点击收起" else "5,000 条流畅度压测 · 空账本体验", style = RishiTheme.typography.caption, color = colors.inkTertiary)
                    }
                    Icon(RishiIcons.ChevronRight, contentDescription = null, tint = colors.inkTertiary, modifier = Modifier.size(18.dp))
                }
                AnimatedVisibility(visible = expandLabTools) {
                    Column(modifier = Modifier.padding(top = 8.dp)) {
                        RishiHairlineDivider()
                        SettingActionRow("装入 5,000 条流畅度压测数据", "替换本机演示数据以测试滚动与检索") {
                            confirmAction = "确认替换当前本地账本为 5,000 条压测模拟数据？如含重要记录请先导出 ZIP 备份。" to {
                                haptics.perform(RishiHapticTier.COMMIT)
                                onLoadBenchmark5000()
                            }
                        }
                        RishiHairlineDivider()
                        SettingActionRow("切换为空账本（体验空态）", "保留默认账户与分类") {
                            confirmAction = "确认清空当前本地流水与记事以体验空账本？如含重要记录请先导出 ZIP 备份。" to {
                                haptics.perform(RishiHapticTier.WARNING)
                                onClearEmpty()
                            }
                        }
                    }
                }
            }
        }
    }

    // 通用二次确认弹窗
    confirmAction?.let { (prompt, action) ->
        RishiDialogShell(
            title = "请确认操作",
            onDismiss = { confirmAction = null },
            confirmButton = {
                Button(
                    onClick = {
                        confirmAction = null
                        action()
                    },
                    shape = RoundedCornerShape(RishiRadius.control),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                ) { Text("确认") }
            },
            dismissButton = { TextButton(onClick = { confirmAction = null }) { Text("取消", color = colors.inkSecondary) } },
        ) {
            Text(prompt, style = RishiTheme.typography.bodyMeta, color = colors.inkSecondary)
        }
    }

    // ZIP 导入二次确认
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
                    shape = RoundedCornerShape(RishiRadius.control),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                ) { Text("确认导入") }
            },
            dismissButton = { TextButton(onClick = { pendingZipBytesConfirm = null }) { Text("取消", color = colors.inkSecondary) } },
        ) {
            Text("将使用该备份文件（${zipBytes.size / 1024} KB）替换当前本机账本并恢复照片。建议先导出当前账本备份。", style = RishiTheme.typography.bodyMeta, color = colors.inkSecondary)
        }
    }

    // 账号登录 / 注册 / 恢复码重设或直登弹窗
    if (showAccountDialog) {
        var mode by remember { mutableStateOf("login") } // login | register | reset | synccode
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
            onDismiss = { if (!busy) showAccountDialog = false },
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
                                if (setupCode.isBlank()) { formError = "请输入服务器开启口令（SETUP_CODE）"; return@Button }
                            }
                            "reset" -> {
                                if (uTrim.length !in 2..32) { formError = "用户名需为 2–32 位"; return@Button }
                                if (recoveryCode.replace(Regex("\\s+"), "").length < 32) { formError = "请输入完整的同步恢复码"; return@Button }
                                if (codePoints < 10) { formError = "新密码至少需要 10 个字符"; return@Button }
                            }
                            "synccode" -> {
                                if (recoveryCode.replace(Regex("\\s+"), "").length < 32) { formError = "请输入完整的同步恢复码"; return@Button }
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
                            res.onSuccess { msg ->
                                onMessage(msg)
                                showAccountDialog = false
                            }.onFailure { err ->
                                formError = err.message ?: "请求失败，请重试"
                            }
                        }
                    },
                    shape = RoundedCornerShape(RishiRadius.control),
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
                TextButton(enabled = !busy, onClick = { showAccountDialog = false }) { Text("取消", color = colors.inkSecondary) }
            },
        ) {
            Column(
                modifier = Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                // 2x2 整齐网格，在任意屏幕宽度和 1.35x 字体缩放下绝不裁切
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        RishiPill("登录", selected = mode == "login", modifier = Modifier.weight(1f)) {
                            if (!busy) { mode = "login"; formError = null }
                        }
                        RishiPill("注册", selected = mode == "register", modifier = Modifier.weight(1f)) {
                            if (!busy) { mode = "register"; formError = null }
                        }
                    }
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        RishiPill("重设密码", selected = mode == "reset", modifier = Modifier.weight(1f)) {
                            if (!busy) { mode = "reset"; formError = null }
                        }
                        RishiPill("恢复码直登", selected = mode == "synccode", modifier = Modifier.weight(1f)) {
                            if (!busy) { mode = "synccode"; formError = null }
                        }
                    }
                }
                if (mode != "synccode") {
                    OutlinedTextField(
                        value = username,
                        onValueChange = { username = it; formError = null },
                        label = { Text("用户名（2-32 位）") },
                        singleLine = true,
                        enabled = !busy,
                    )
                }
                if (mode == "reset" || mode == "synccode") {
                    OutlinedTextField(
                        value = recoveryCode,
                        onValueChange = { recoveryCode = it; formError = null },
                        label = { Text("43 位同步恢复码") },
                        singleLine = true,
                        enabled = !busy,
                    )
                }
                if (mode != "synccode") {
                    OutlinedTextField(
                        value = password,
                        onValueChange = { password = it; formError = null },
                        label = { Text(if (mode == "reset") "新密码（至少 10 位）" else "密码（至少 10 位）") },
                        visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                        trailingIcon = {
                            TextButton(onClick = { showPassword = !showPassword }) {
                                Text(if (showPassword) "隐藏" else "显示", style = RishiTheme.typography.caption, color = colors.inkSecondary)
                            }
                        },
                        singleLine = true,
                        enabled = !busy,
                    )
                }
                if (mode == "register") {
                    OutlinedTextField(
                        value = setupCode,
                        onValueChange = { setupCode = it; formError = null },
                        label = { Text("开启口令（SETUP_CODE）") },
                        singleLine = true,
                        enabled = !busy,
                    )
                }
                formError?.let { err ->
                    RishiStateBanner(tone = RishiBannerTone.DANGER, title = err)
                }
            }
        }
    }

    // 切换同步源弹窗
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
                    shape = RoundedCornerShape(RishiRadius.control),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                ) { Text("保存") }
            },
            dismissButton = { TextButton(onClick = { showOriginDialog = false }) { Text("取消", color = colors.inkSecondary) } },
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("绑定自有 Cloudflare 域名后可在此一键切为免代理直连；留空保存即恢复默认官方地址。", style = RishiTheme.typography.caption, color = colors.inkSecondary)
                OutlinedTextField(
                    value = originInput,
                    onValueChange = { originInput = it; originErr = null },
                    label = { Text("同步服务器地址（HTTPS）") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                )
                originErr?.let { RishiStateBanner(tone = RishiBannerTone.DANGER, title = it) }
            }
        }
    }

    // 查看/复制同步恢复码弹窗
    if (showRecoveryDialog) {
        var revealed by remember { mutableStateOf(false) }
        val syncCode = remember { onGetCurrentSyncCode().orEmpty() }
        RishiDialogShell(
            title = "端到端同步恢复码",
            onDismiss = { showRecoveryDialog = false },
            confirmButton = { TextButton(onClick = { showRecoveryDialog = false }) { Text("关闭", color = colors.inkPrimary) } },
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("恢复码是解密云端账本的唯一凭证，忘记密码时可用它重设密码。请勿截图发给他人。", style = RishiTheme.typography.caption, color = colors.inkSecondary)
                Text(
                    text = if (syncCode.isBlank()) "当前未登录" else if (revealed) syncCode else "${syncCode.take(6)}••••••••••••••••••••••••••${syncCode.takeLast(4)}",
                    style = RishiTheme.typography.bodyMeta.copy(fontWeight = FontWeight.Medium),
                    color = colors.inkPrimary,
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    RishiPill(if (revealed) "隐藏" else "显示完整恢复码") { revealed = !revealed }
                    if (syncCode.isNotBlank()) {
                        RishiPill("复制恢复码", selected = true) {
                            val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                            cm?.setPrimaryClip(ClipData.newPlainText("rishi-sync-code", syncCode))
                            onMessage("已复制同步恢复码，请尽快妥善保管")
                        }
                    }
                }
            }
        }
    }

    // 预算弹窗
    if (showBudgetDialog) {
        var budgetText by remember { mutableStateOf((monthlyBudgetCents / 100L).toString()) }
        RishiDialogShell(
            title = "设置本月预算",
            onDismiss = { showBudgetDialog = false },
            confirmButton = {
                Button(
                    onClick = {
                        Money.parseToCents(budgetText)?.let(onSetBudgetCents)
                        showBudgetDialog = false
                    },
                    shape = RoundedCornerShape(RishiRadius.control),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                ) { Text("保存") }
            },
            dismissButton = { TextButton(onClick = { showBudgetDialog = false }) { Text("取消", color = colors.inkSecondary) } },
        ) {
            OutlinedTextField(value = budgetText, onValueChange = { budgetText = it }, label = { Text("金额（元）") }, singleLine = true)
        }
    }

    // 分类与账户管理弹窗
    if (showCatAccDialog) {
        var tab by remember { mutableStateOf("cat") }
        var newName by remember { mutableStateOf("") }
        var catFlow by remember { mutableStateOf(CategoryFlow.EXPENSE) }
        RishiDialogShell(
            title = "分类与账户管理",
            onDismiss = { showCatAccDialog = false },
            confirmButton = { TextButton(onClick = { showCatAccDialog = false }) { Text("完成", color = colors.inkPrimary) } },
        ) {
            Column(modifier = Modifier.heightIn(max = 380.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    RishiPill("分类（${categories.size}）", selected = tab == "cat") { tab = "cat" }
                    RishiPill("账户（${accounts.size}）", selected = tab == "acc") { tab = "acc" }
                }
                OutlinedTextField(value = newName, onValueChange = { newName = it }, label = { Text(if (tab == "cat") "新分类名称" else "新账户名称") }, singleLine = true)
                if (tab == "cat") {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        RishiPill("支出分类", selected = catFlow == CategoryFlow.EXPENSE) { catFlow = CategoryFlow.EXPENSE }
                        RishiPill("收入分类", selected = catFlow == CategoryFlow.INCOME) { catFlow = CategoryFlow.INCOME }
                    }
                }
                Button(
                    onClick = {
                        if (newName.isNotBlank()) {
                            if (tab == "cat") onAddCategory(newName.trim(), catFlow) else onAddAccount(newName.trim(), AccountKind.OTHER, 0L)
                            newName = ""
                        }
                    },
                    shape = RoundedCornerShape(RishiRadius.control),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                    modifier = Modifier.fillMaxWidth(),
                ) { Text(if (tab == "cat") "+ 新增分类" else "+ 新增账户") }
                RishiHairlineDivider()
                if (tab == "cat") {
                    categories.forEach { cat ->
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("${cat.name}（${if (cat.flow == CategoryFlow.INCOME) "收入" else "支出"}）", style = RishiTheme.typography.bodyMeta, color = colors.inkPrimary)
                            if (cat.id.startsWith("cat-custom-")) {
                                TextButton(onClick = { onDeleteCategory(cat.id) }) { Text("删除", color = colors.semanticDanger) }
                            }
                        }
                    }
                } else {
                    accounts.forEach { acc ->
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text(acc.name, style = RishiTheme.typography.bodyMeta, color = colors.inkPrimary)
                            if (accounts.size > 1) {
                                TextButton(onClick = { onDeleteAccount(acc.id) }) { Text("删除", color = colors.semanticDanger) }
                            }
                        }
                    }
                }
            }
        }
    }

    // 固定收支规则管理弹窗
    if (showRecurringDialog) {
        var title by remember { mutableStateOf("") }
        var amount by remember { mutableStateOf("") }
        var dayText by remember { mutableStateOf("1") }
        var recFlow by remember { mutableStateOf(FlowType.EXPENSE) }
        RishiDialogShell(
            title = "固定收支规则",
            onDismiss = { showRecurringDialog = false },
            confirmButton = { TextButton(onClick = { showRecurringDialog = false }) { Text("关闭", color = colors.inkPrimary) } },
        ) {
            Column(modifier = Modifier.heightIn(max = 380.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    RishiPill("固定支出", selected = recFlow == FlowType.EXPENSE) { recFlow = FlowType.EXPENSE }
                    RishiPill("固定收入", selected = recFlow == FlowType.INCOME) { recFlow = FlowType.INCOME }
                }
                OutlinedTextField(value = title, onValueChange = { title = it }, label = { Text("名称（如房租/话费/工资）") }, singleLine = true)
                OutlinedTextField(value = amount, onValueChange = { amount = it }, label = { Text("金额（元）") }, singleLine = true)
                OutlinedTextField(value = dayText, onValueChange = { dayText = it }, label = { Text("每月几号（1-31）") }, singleLine = true)
                Button(
                    onClick = {
                        val cents = Money.parseToCents(amount) ?: 0L
                        val dom = dayText.toIntOrNull()?.coerceIn(1, 31) ?: 1
                        if (title.isNotBlank() && cents > 0L) {
                            val catId = if (recFlow == FlowType.INCOME) "cat-salary" else "cat-home"
                            val accId = accounts.firstOrNull()?.id ?: "account-wechat"
                            onSaveRecurringRule(title, recFlow, cents, catId, accId, RecurringCadence.MONTHLY, dom, false)
                            title = ""; amount = ""
                        }
                    },
                    shape = RoundedCornerShape(RishiRadius.control),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                    modifier = Modifier.fillMaxWidth(),
                ) { Text("+ 添加每月规则") }
                RishiHairlineDivider()
                if (recurringRules.isEmpty()) {
                    Text("暂无固定收支规则。", style = RishiTheme.typography.caption, color = colors.inkTertiary)
                } else {
                    recurringRules.forEach { r ->
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text("${r.title} · ${Money.formatPlain(r.amountCents)}", style = RishiTheme.typography.bodyMeta, color = colors.inkPrimary)
                                Text("每月 ${r.dayOfPeriod ?: 1} 号 · ${if (r.enabled) "启用" else "暂停"}", style = RishiTheme.typography.caption, color = colors.inkSecondary)
                            }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                TextButton(onClick = { onToggleRecurring(r) }) { Text(if (r.enabled) "暂停" else "启用") }
                                IconButton(onClick = { onDeleteRecurring(r.id) }, modifier = Modifier.size(44.dp)) {
                                    Icon(RishiIcons.Trash, contentDescription = "删除", tint = colors.semanticDanger, modifier = Modifier.size(16.dp))
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // AI 配置弹窗
    if (showAiDialog) {
        var providerKind by remember { mutableStateOf(aiConfig.providerKind) }
        var baseUrl by remember { mutableStateOf(aiConfig.baseUrl) }
        var model by remember { mutableStateOf(aiConfig.model) }
        var imageModel by remember { mutableStateOf(aiConfig.imageModel) }
        var apiKey by remember { mutableStateOf(aiConfig.apiKey) }
        var testStatus by remember { mutableStateOf<String?>(null) }
        RishiDialogShell(
            title = "AI 识别直连配置",
            subtitle = "密钥通过 AndroidKeyStore 加密保存在本机",
            onDismiss = { showAiDialog = false },
            confirmButton = {
                Button(
                    onClick = {
                        onSaveAiConfig(AiEndpointConfig(providerKind, baseUrl, model, imageModel, apiKey))
                        showAiDialog = false
                    },
                    shape = RoundedCornerShape(RishiRadius.control),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                ) { Text("保存") }
            },
            dismissButton = { TextButton(onClick = { showAiDialog = false }) { Text("取消", color = colors.inkSecondary) } },
        ) {
            Column(modifier = Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    RishiPill("智谱直连", selected = providerKind == "zhipu") {
                        providerKind = "zhipu"
                        baseUrl = AiEndpointConfig.ZHIPU_ENDPOINT
                        model = AiEndpointConfig.ZHIPU_DEFAULT_TEXT_MODEL
                        imageModel = AiEndpointConfig.ZHIPU_DEFAULT_VISION_MODEL
                    }
                    RishiPill("OpenAI 兼容", selected = providerKind == "openai_compatible") {
                        providerKind = "openai_compatible"
                    }
                }
                if (providerKind != "zhipu") {
                    OutlinedTextField(value = baseUrl, onValueChange = { baseUrl = it }, label = { Text("HTTPS 接口地址") }, singleLine = true)
                }
                OutlinedTextField(value = model, onValueChange = { model = it }, label = { Text("文字模型") }, singleLine = true)
                OutlinedTextField(value = imageModel, onValueChange = { imageModel = it }, label = { Text("读图模型") }, singleLine = true)
                OutlinedTextField(
                    value = apiKey,
                    onValueChange = { apiKey = it },
                    label = { Text("API Key") },
                    visualTransformation = PasswordVisualTransformation(),
                    singleLine = true,
                )
                TextButton(onClick = {
                    testStatus = "测试中…"
                    scope.launch {
                        val cfg = AiEndpointConfig(providerKind, baseUrl, model, imageModel, apiKey)
                        testStatus = DirectAiClient().testConnection(cfg).fold({ it }, { it.message ?: "失败" })
                    }
                }) { Text("测试连接", color = colors.brandPrimary) }
                testStatus?.let { Text(it, style = RishiTheme.typography.caption, color = colors.inkSecondary) }
            }
        }
    }

    // 最近删除回收站弹窗（支持完整滚动、单笔恢复/彻底删除、一键清空）
    if (showTrashDialog) {
        RishiDialogShell(
            title = "最近删除（${deletedTransactions.size}）",
            onDismiss = { showTrashDialog = false },
            confirmButton = { TextButton(onClick = { showTrashDialog = false }) { Text("关闭", color = colors.inkPrimary) } },
            dismissButton = {
                if (deletedTransactions.isNotEmpty()) {
                    TextButton(onClick = { onEmptyTrash(); showTrashDialog = false }) { Text("清空回收站", color = colors.semanticDanger) }
                }
            },
        ) {
            if (deletedTransactions.isEmpty()) {
                Text("回收站是空的。", style = RishiTheme.typography.bodyMeta, color = colors.inkSecondary)
            } else {
                Column(modifier = Modifier.heightIn(max = 360.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    deletedTransactions.forEach { tx ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(tx.note.ifBlank { "已删账目" }, style = RishiTheme.typography.bodyMeta, color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text("${tx.date} · ${Money.formatPlain(tx.amountCents)}", style = RishiTheme.typography.numericMeta, color = colors.inkSecondary)
                            }
                            Row {
                                TextButton(onClick = { onRestoreDeleted(tx.id) }) { Text("恢复", color = colors.brandPrimary) }
                                TextButton(onClick = { onPermanentlyDelete(tx.id) }) { Text("清除", color = colors.semanticDanger) }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SettingActionRow(
    title: String,
    subtitle: String,
    onClick: () -> Unit,
) {
    val colors = RishiTheme.colors
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 52.dp)
            .clickable(onClick = onClick)
            .padding(vertical = 10.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(title, style = RishiTheme.typography.itemTitle, color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.height(2.dp))
            Text(subtitle, style = RishiTheme.typography.caption, color = colors.inkTertiary, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        Icon(RishiIcons.ChevronRight, contentDescription = null, tint = colors.inkTertiary, modifier = Modifier.size(18.dp))
    }
}
