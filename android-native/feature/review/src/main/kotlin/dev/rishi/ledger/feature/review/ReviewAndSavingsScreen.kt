package dev.rishi.ledger.feature.review

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import coil3.compose.AsyncImage
import dev.rishi.ledger.core.designsystem.components.LunarCalendarHelper
import dev.rishi.ledger.core.designsystem.components.MoonPhaseIcon
import dev.rishi.ledger.core.designsystem.components.RishiCard
import dev.rishi.ledger.core.designsystem.components.RishiDialogShell
import dev.rishi.ledger.core.designsystem.components.RishiEmptyState
import dev.rishi.ledger.core.designsystem.components.RishiGroupedCard
import dev.rishi.ledger.core.designsystem.components.RishiHairlineDivider
import dev.rishi.ledger.core.designsystem.components.RishiPill
import dev.rishi.ledger.core.designsystem.components.RishiSectionHeader
import dev.rishi.ledger.core.designsystem.components.RishiSegmentedControl
import dev.rishi.ledger.core.designsystem.components.RishiSwitch
import dev.rishi.ledger.core.designsystem.components.RishiTextField
import dev.rishi.ledger.core.designsystem.components.horizontalFadingEdge
import dev.rishi.ledger.core.designsystem.icons.RishiIcons
import dev.rishi.ledger.core.designsystem.motion.LocalRishiHaptics
import dev.rishi.ledger.core.designsystem.motion.RishiHapticTier
import dev.rishi.ledger.core.designsystem.theme.RishiRadius
import dev.rishi.ledger.core.designsystem.theme.RishiTheme
import dev.rishi.ledger.core.model.Account
import dev.rishi.ledger.core.model.DateUtils
import dev.rishi.ledger.core.model.JournalEntry
import dev.rishi.ledger.core.model.MediaAsset
import dev.rishi.ledger.core.model.Money
import dev.rishi.ledger.core.model.SavingsGoal
import dev.rishi.ledger.core.model.Transaction
import java.io.File
import java.time.ZoneOffset
import java.time.temporal.ChronoUnit

enum class ReviewTab(val label: String) {
    REVIEW("生活回顾"),
    SAVINGS("攒钱罐"),
    PHOTOS("照片墙"),
}

/**
 * 回顾、攒钱罐与照片墙（三分栏独立子页）：
 * - 生活回顾：支持关键词检索、五相心情筛选、纵向细线时间轴与值得消费回响；
 * - 攒钱罐：自定义截止日、日均需攒计算、历史存入展开、一键「买到了」闭环（可选记为支出）；
 * - 照片墙：3 列宫格 + 双指/双击缩放灯箱。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ReviewAndSavingsScreen(
    initialTab: ReviewTab = ReviewTab.REVIEW,
    journals: List<JournalEntry>,
    worthyTransactions: List<Transaction>,
    assets: List<MediaAsset>,
    savingsGoals: List<SavingsGoal>,
    accounts: List<Account> = emptyList(),
    onCreateGoal: (name: String, targetCents: Long, initialCents: Long, deadline: String) -> Unit,
    onAddDeposit: (goalId: String, amountCents: Long, date: String, note: String) -> Unit,
    onMarkGoalBought: (goalId: String, recordExpense: Boolean, accountId: String) -> Unit = { _, _, _ -> },
    onDeleteGoal: (String) -> Unit,
    onEditJournal: (JournalEntry) -> Unit,
    onDeleteJournal: (String) -> Unit,
    onBack: () -> Unit,
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    var activeTab by remember(initialTab) { mutableStateOf(initialTab) }
    var searchText by remember { mutableStateOf("") }
    var moodFilter by remember { mutableStateOf<String?>(null) }
    var showNewGoalDialog by remember { mutableStateOf(false) }
    var depositGoal by remember { mutableStateOf<SavingsGoal?>(null) }
    var boughtGoal by remember { mutableStateOf<SavingsGoal?>(null) }
    var deleteGoalConfirm by remember { mutableStateOf<SavingsGoal?>(null) }
    var lightboxAsset by remember { mutableStateOf<MediaAsset?>(null) }
    var expandedGoalId by remember { mutableStateOf<String?>(null) }

    val filteredJournals = remember(journals, searchText, moodFilter) {
        journals.filter { j ->
            val q = searchText.trim()
            val matchText = q.isEmpty() || j.title.contains(q, true) || j.body.contains(q, true) || j.tags.any { it.contains(q, true) }
            val matchMood = moodFilter == null || j.mood == moodFilter
            matchText && matchMood
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.canvas),
    ) {
        // 顶栏 + 分段
        Row(
            modifier = Modifier.fillMaxWidth().padding(start = 6.dp, end = 16.dp, top = 6.dp, bottom = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onBack) {
                Icon(RishiIcons.Back, contentDescription = "返回", tint = colors.inkPrimary)
            }
            Text(
                text = when (activeTab) {
                    ReviewTab.REVIEW -> "生活回顾"
                    ReviewTab.SAVINGS -> "攒钱罐"
                    ReviewTab.PHOTOS -> "照片墙"
                },
                style = RishiTheme.typography.editorialTitle,
                color = colors.inkPrimary,
                modifier = Modifier.weight(1f),
            )
            if (activeTab == ReviewTab.SAVINGS) {
                RishiPill(text = "+ 新目标", selected = true) { showNewGoalDialog = true }
            }
        }
        Box(modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp)) {
            RishiSegmentedControl(
                options = ReviewTab.entries.map { it to it.label },
                selected = activeTab,
                onSelect = { activeTab = it },
                modifier = Modifier.fillMaxWidth(),
                height = 36.dp,
            )
        }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 10.dp, bottom = 40.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            when (activeTab) {
                ReviewTab.REVIEW -> {
                    item(key = "review-search") {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            RishiTextField(
                                value = searchText,
                                onValueChange = { searchText = it },
                                placeholder = "搜索记事标题、正文或标签…",
                                singleLine = true,
                                minHeight = 38.dp,
                                containerColor = colors.surface,
                                leadingIcon = { Icon(RishiIcons.Search, contentDescription = null, tint = colors.inkTertiary, modifier = Modifier.size(16.dp)) },
                                trailingIcon = {
                                    if (searchText.isNotEmpty()) {
                                        Icon(RishiIcons.Close, contentDescription = "清除", tint = colors.inkSecondary, modifier = Modifier.size(16.dp).clickable { searchText = "" })
                                    }
                                },
                            )
                            LazyRow(
                                modifier = Modifier.horizontalFadingEdge(endFade = 18.dp),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                contentPadding = PaddingValues(end = 36.dp),
                            ) {
                                item {
                                    RishiPill("全部心情", selected = moodFilter == null) { moodFilter = null }
                                }
                                items(listOf("充实", "开心", "平静", "累", "低落", "焦虑")) { m ->
                                    RishiPill(m, selected = moodFilter == m) {
                                        moodFilter = if (moodFilter == m) null else m
                                    }
                                }
                            }
                        }
                    }

                    // 值得的花费回响
                    if (worthyTransactions.isNotEmpty() && searchText.isBlank() && moodFilter == null) {
                        item(key = "review-worthy") {
                            RishiGroupedCard(
                                header = { RishiSectionHeader(title = "值得的花费", trailingText = "${worthyTransactions.size} 笔") },
                            ) {
                                worthyTransactions.take(6).forEachIndexed { idx, tx ->
                                    if (idx > 0) RishiHairlineDivider(insetStart = 14.dp)
                                    Row(
                                        modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 9.dp),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.weight(1f)) {
                                            Text(
                                                text = tx.date.takeLast(5),
                                                style = RishiTheme.typography.numericMeta.copy(fontSize = 11.sp),
                                                color = colors.inkTertiary,
                                                modifier = Modifier.width(42.dp),
                                            )
                                            Icon(RishiIcons.StarFilled, contentDescription = null, tint = colors.brandInk, modifier = Modifier.size(12.dp))
                                            Text(tx.note, style = RishiTheme.typography.bodyMeta, color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                                        }
                                        Text(Money.formatPlain(tx.amountCents), style = RishiTheme.typography.numericMeta.copy(fontWeight = FontWeight.SemiBold), color = colors.inkPrimary)
                                    }
                                }
                            }
                        }
                    }

                    if (filteredJournals.isEmpty()) {
                        item(key = "review-empty") {
                            RishiEmptyState(
                                icon = RishiIcons.TimelineBook,
                                title = if (journals.isEmpty()) "还没有生活记事" else "没有匹配的记事",
                                subtitle = if (journals.isEmpty()) "在底部「+」切到「记事」，记下今天的小事或心情。" else "换个关键词或心情筛选试试。",
                            )
                        }
                    } else {
                        items(filteredJournals, key = { it.id }) { j ->
                            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
                                // 左侧衬线日期锚点 + 细线轴
                                Column(
                                    modifier = Modifier.width(46.dp).padding(top = 6.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                ) {
                                    Text(
                                        text = j.date.takeLast(2).trimStart('0').ifEmpty { j.date.takeLast(2) },
                                        style = RishiTheme.typography.numericItem.copy(fontSize = 18.sp),
                                        color = if (j.highlight) colors.brandInk else colors.inkPrimary,
                                    )
                                    Text(
                                        text = "${j.date.substring(5, 7).trimStart('0')}月",
                                        style = RishiTheme.typography.caption.copy(fontSize = 10.sp),
                                        color = colors.inkTertiary,
                                    )
                                }
                                Spacer(Modifier.width(6.dp))
                                RishiCard(
                                    modifier = Modifier.weight(1f),
                                    contentPadding = PaddingValues(13.dp),
                                    onClick = { onEditJournal(j) },
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Text(
                                            text = j.title.ifBlank { j.date },
                                            style = RishiTheme.typography.editorialTitle.copy(fontSize = 15.sp, lineHeight = 20.sp),
                                            color = colors.inkPrimary,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f),
                                        )
                                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                            val phase = LunarCalendarHelper.moodPhaseFromText(j.mood)
                                            if (phase > 0) MoonPhaseIcon(phase = phase, active = j.highlight, size = 13.dp)
                                            j.mood?.let { Text(it, style = RishiTheme.typography.caption, color = if (j.highlight) colors.brandInk else colors.inkTertiary) }
                                            Icon(RishiIcons.ChevronRight, contentDescription = "编辑记事", tint = colors.inkTertiary.copy(alpha = 0.65f), modifier = Modifier.size(14.dp))
                                        }
                                    }
                                    if (j.body.isNotBlank()) {
                                        Spacer(Modifier.height(5.dp))
                                        Text(
                                            text = j.body,
                                            style = RishiTheme.typography.editorialQuote.copy(fontSize = 13.sp, lineHeight = 20.sp),
                                            color = colors.inkSecondary,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                ReviewTab.SAVINGS -> {
                    item(key = "savings-hint") {
                        Text(
                            text = "攒钱进度不计入日常收支；目标达成点「买到了」时可选择同步记入一笔支出。",
                            style = RishiTheme.typography.caption,
                            color = colors.inkTertiary,
                        )
                    }
                    if (savingsGoals.isEmpty()) {
                        item(key = "savings-empty") {
                            RishiEmptyState(
                                icon = RishiIcons.Savings,
                                title = "还没有攒钱目标",
                                subtitle = "设定一个温和的小目标，慢慢攒下期待。",
                            ) {
                                RishiPill(text = "+ 新建目标", selected = true) { showNewGoalDialog = true }
                            }
                        }
                    } else {
                        items(savingsGoals, key = { it.id }) { goal ->
                            val ratio = if (goal.targetCents > 0L) (goal.currentCents.toFloat() / goal.targetCents.toFloat()).coerceIn(0f, 1f) else 0f
                            val remaining = (goal.targetCents - goal.currentCents).coerceAtLeast(0L)
                            val daysLeft = remember(goal.deadline) {
                                val today = DateUtils.toLocalDate(DateUtils.todayIso())
                                val dl = DateUtils.toLocalDate(goal.deadline)
                                if (today != null && dl != null) ChronoUnit.DAYS.between(today, dl).toInt() else null
                            }
                            val dailyNeed = if (remaining > 0L && daysLeft != null && daysLeft > 0) Math.round(remaining.toDouble() / daysLeft.toDouble()) else null
                            val pctRounded = Math.round(ratio * 100f)
                            val expanded = expandedGoalId == goal.id
                            val isBought = !goal.boughtAt.isNullOrBlank()

                            RishiCard(modifier = Modifier.fillMaxWidth(), contentPadding = PaddingValues(14.dp)) {
                                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.Top) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                            Text(goal.name, style = RishiTheme.typography.editorialTitle.copy(fontSize = 16.sp), color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                            if (isBought) {
                                                RishiPill("已达成", selected = true)
                                            }
                                        }
                                        Spacer(Modifier.height(2.dp))
                                        Text(
                                            text = "已攒 ${Money.formatPlain(goal.currentCents)} / ${Money.formatPlain(goal.targetCents)} · ${pctRounded}%",
                                            style = RishiTheme.typography.numericMeta,
                                            color = if (isBought) colors.semanticIncome else colors.inkSecondary,
                                        )
                                        if (!isBought && remaining > 0L) {
                                            Text(
                                                text = buildString {
                                                    append("还差 ${Money.formatPlain(remaining)}")
                                                    if (daysLeft != null) append(if (daysLeft > 0) " · 剩 ${daysLeft} 天" else " · 已过目标日")
                                                    if (dailyNeed != null && dailyNeed > 0L) append(" · 约 ${Money.formatPlain(dailyNeed)}/天")
                                                },
                                                style = RishiTheme.typography.caption,
                                                color = colors.inkTertiary,
                                            )
                                        }
                                    }
                                }
                                Spacer(Modifier.height(10.dp))
                                Box(modifier = Modifier.fillMaxWidth().height(5.dp).clip(RoundedCornerShape(999.dp)).background(colors.surfaceTinted)) {
                                    Box(modifier = Modifier.fillMaxWidth(ratio).height(5.dp).clip(RoundedCornerShape(999.dp)).background(colors.semanticIncome))
                                }
                                Spacer(Modifier.height(10.dp))
                                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                    val liveDeps = goal.deposits.filter { !it.isDeleted }
                                    Text(
                                        text = when {
                                            expanded -> "收起管理"
                                            liveDeps.isEmpty() -> "管理目标"
                                            else -> "存入明细 (${liveDeps.size})"
                                        },
                                        style = RishiTheme.typography.caption,
                                        color = colors.brandInk,
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(6.dp))
                                            .clickable { expandedGoalId = if (expanded) null else goal.id }
                                            .padding(vertical = 4.dp, horizontal = 2.dp),
                                    )
                                    if (!isBought) {
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            RishiPill("买到了") { boughtGoal = goal }
                                            Surface(
                                                onClick = { depositGoal = goal },
                                                shape = RoundedCornerShape(RishiRadius.pill),
                                                color = if (colors.isDark) Color(0xFF1F6E4A) else colors.semanticIncome,
                                            ) {
                                                Text("存入", style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.SemiBold), color = Color.White, modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp))
                                            }
                                        }
                                    }
                                }
                                AnimatedVisibility(visible = expanded) {
                                    Column(modifier = Modifier.padding(top = 8.dp)) {
                                        RishiHairlineDivider()
                                        val liveDeps = goal.deposits.filter { !it.isDeleted }.sortedByDescending { it.date }
                                        if (liveDeps.isEmpty()) {
                                            Text(
                                                text = "暂无存入记录",
                                                style = RishiTheme.typography.caption,
                                                color = colors.inkTertiary,
                                                modifier = Modifier.padding(vertical = 8.dp),
                                            )
                                        } else {
                                            liveDeps.forEach { dep ->
                                                Row(modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                                                    Text("${dep.date}${dep.note?.let { " · $it" }.orEmpty()}", style = RishiTheme.typography.caption, color = colors.inkSecondary)
                                                    Text("+${Money.formatPlain(dep.amountCents)}", style = RishiTheme.typography.numericMeta, color = colors.semanticIncome)
                                                }
                                            }
                                        }
                                        RishiHairlineDivider()
                                        Row(
                                            modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
                                            horizontalArrangement = Arrangement.End,
                                        ) {
                                            Text(
                                                text = "删除目标",
                                                style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.Medium),
                                                color = colors.semanticDanger,
                                                modifier = Modifier
                                                    .clip(RoundedCornerShape(6.dp))
                                                    .clickable { deleteGoalConfirm = goal }
                                                    .padding(horizontal = 8.dp, vertical = 4.dp),
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                ReviewTab.PHOTOS -> {
                    if (assets.isEmpty()) {
                        item(key = "photos-empty") {
                            RishiEmptyState(
                                icon = RishiIcons.Camera,
                                title = "照片墙还是空的",
                                subtitle = "拍小票或给记事附上照片后，会自动沉淀在这里。",
                            )
                        }
                    } else {
                        items(assets.chunked(3)) { rowAssets ->
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                rowAssets.forEach { asset ->
                                    AsyncImage(
                                        model = File(asset.thumbPath.ifEmpty { asset.localPath }),
                                        contentDescription = "账本照片",
                                        contentScale = ContentScale.Crop,
                                        modifier = Modifier
                                            .weight(1f)
                                            .aspectRatio(1f)
                                            .clip(RoundedCornerShape(RishiRadius.control))
                                            .background(colors.surfaceTinted)
                                            .clickable { lightboxAsset = asset },
                                    )
                                }
                                repeat(3 - rowAssets.size) { Spacer(Modifier.weight(1f)) }
                            }
                        }
                    }
                }
            }
        }
    }

    if (showNewGoalDialog) {
        var name by remember { mutableStateOf("") }
        var target by remember { mutableStateOf("3000") }
        var initial by remember { mutableStateOf("0") }
        var deadline by remember { mutableStateOf(DateUtils.addDays(DateUtils.todayIso(), 90)) }
        var pickDeadline by remember { mutableStateOf(false) }

        RishiDialogShell(
            title = "新建攒钱目标",
            onDismiss = { showNewGoalDialog = false },
            confirmButton = {
                Button(
                    onClick = {
                        val tCents = Money.parseToCents(target) ?: 0L
                        val iCents = Money.parseToCents(initial) ?: 0L
                        if (name.isNotBlank() && tCents > 0L) {
                            haptics.perform(RishiHapticTier.COMMIT)
                            onCreateGoal(name, tCents, iCents, deadline)
                            showNewGoalDialog = false
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                    shape = RoundedCornerShape(RishiRadius.pill),
                ) { Text("创建") }
            },
            dismissButton = { TextButton(onClick = { showNewGoalDialog = false }) { Text("取消", color = colors.inkSecondary) } },
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                RishiTextField(value = name, onValueChange = { name = it }, placeholder = "目标名称（如：新耳机）")
                RishiTextField(value = target, onValueChange = { target = it }, placeholder = "目标金额（元）")
                RishiTextField(value = initial, onValueChange = { initial = it }, placeholder = "起始已有余额（元）")
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("预计达成日", style = RishiTheme.typography.caption, color = colors.inkSecondary)
                    RishiPill("$deadline ▾") { pickDeadline = true }
                }
            }
        }
        if (pickDeadline) {
            val initMs = remember(deadline) { DateUtils.toLocalDate(deadline)?.atStartOfDay(ZoneOffset.UTC)?.toInstant()?.toEpochMilli() }
            val state = rememberDatePickerState(initialSelectedDateMillis = initMs)
            DatePickerDialog(
                onDismissRequest = { pickDeadline = false },
                confirmButton = {
                    TextButton(onClick = {
                        state.selectedDateMillis?.let { deadline = DateUtils.epochMsToLocalDate(it, ZoneOffset.UTC) }
                        pickDeadline = false
                    }) { Text("确定", color = colors.brandInk) }
                },
                dismissButton = { TextButton(onClick = { pickDeadline = false }) { Text("取消", color = colors.inkSecondary) } },
            ) { DatePicker(state = state) }
        }
    }

    depositGoal?.let { goal ->
        var amount by remember { mutableStateOf("200") }
        var note by remember { mutableStateOf("") }
        RishiDialogShell(
            title = "存入 · ${goal.name}",
            onDismiss = { depositGoal = null },
            confirmButton = {
                Button(
                    onClick = {
                        val cents = Money.parseToCents(amount) ?: 0L
                        if (cents > 0L) {
                            haptics.perform(RishiHapticTier.COMMIT)
                            onAddDeposit(goal.id, cents, DateUtils.todayIso(), note)
                            depositGoal = null
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = colors.semanticIncome, contentColor = Color.White),
                    shape = RoundedCornerShape(RishiRadius.pill),
                ) { Text("确认存入") }
            },
            dismissButton = { TextButton(onClick = { depositGoal = null }) { Text("取消", color = colors.inkSecondary) } },
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                RishiTextField(value = amount, onValueChange = { amount = it }, placeholder = "存入金额（元）")
                RishiTextField(value = note, onValueChange = { note = it }, placeholder = "备注（选填）")
            }
        }
    }

    boughtGoal?.let { goal ->
        var recordTx by remember { mutableStateOf(true) }
        var accId by remember { mutableStateOf(accounts.firstOrNull()?.id ?: "account-wechat") }
        RishiDialogShell(
            title = "标记「${goal.name}」已买到",
            onDismiss = { boughtGoal = null },
            confirmButton = {
                Button(
                    onClick = {
                        haptics.perform(RishiHapticTier.COMMIT)
                        onMarkGoalBought(goal.id, recordTx, accId)
                        boughtGoal = null
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                    shape = RoundedCornerShape(RishiRadius.pill),
                ) { Text("确认达成") }
            },
            dismissButton = { TextButton(onClick = { boughtGoal = null }) { Text("取消", color = colors.inkSecondary) } },
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("同时记一笔 ${Money.formatPlain(goal.currentCents)} 支出", style = RishiTheme.typography.bodyMeta, color = colors.inkPrimary)
                    RishiSwitch(checked = recordTx, onCheckedChange = { recordTx = it })
                }
                if (recordTx && accounts.isNotEmpty()) {
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        items(accounts, key = { it.id }) { acc ->
                            RishiPill(acc.name, selected = accId == acc.id) { accId = acc.id }
                        }
                    }
                }
            }
        }
    }

    deleteGoalConfirm?.let { goal ->
        RishiDialogShell(
            title = "删除攒钱目标？",
            onDismiss = { deleteGoalConfirm = null },
            confirmButton = {
                Button(
                    onClick = {
                        haptics.perform(RishiHapticTier.WARNING)
                        onDeleteGoal(goal.id)
                        deleteGoalConfirm = null
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = if (colors.isDark) Color(0xFFBA3830) else colors.semanticDanger,
                        contentColor = Color.White,
                    ),
                    shape = RoundedCornerShape(RishiRadius.pill),
                ) { Text("删除") }
            },
            dismissButton = { TextButton(onClick = { deleteGoalConfirm = null }) { Text("取消", color = colors.inkSecondary) } },
        ) {
            Text("确定删除「${goal.name}」吗？该操作会同步至云端。", style = RishiTheme.typography.bodyMeta, color = colors.inkSecondary)
        }
    }

    lightboxAsset?.let { asset ->
        var scale by remember { mutableFloatStateOf(1f) }
        var offsetX by remember { mutableFloatStateOf(0f) }
        var offsetY by remember { mutableFloatStateOf(0f) }
        Dialog(onDismissRequest = { lightboxAsset = null }, properties = DialogProperties(usePlatformDefaultWidth = false)) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = 0.94f))
                    .pointerInput(Unit) {
                        detectTapGestures(onDoubleTap = {
                            if (scale > 1.2f) { scale = 1f; offsetX = 0f; offsetY = 0f } else { scale = 2.5f }
                        })
                    }
                    .pointerInput(Unit) {
                        detectTransformGestures { _, pan, zoom, _ ->
                            scale = (scale * zoom).coerceIn(1f, 4f)
                            if (scale > 1f) {
                                val maxO = (scale - 1f) * 600f
                                offsetX = (offsetX + pan.x).coerceIn(-maxO, maxO)
                                offsetY = (offsetY + pan.y).coerceIn(-maxO, maxO)
                            } else { offsetX = 0f; offsetY = 0f }
                        }
                    },
                contentAlignment = Alignment.Center,
            ) {
                AsyncImage(
                    model = File(asset.localPath),
                    contentDescription = "高清大图",
                    contentScale = ContentScale.Fit,
                    modifier = Modifier.fillMaxWidth().graphicsLayer(scaleX = scale, scaleY = scale, translationX = offsetX, translationY = offsetY),
                )
                Surface(
                    onClick = { lightboxAsset = null },
                    shape = CircleShape,
                    color = Color.Black.copy(alpha = 0.55f),
                    modifier = Modifier.align(Alignment.TopEnd).statusBarsPadding().padding(16.dp).size(40.dp),
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(RishiIcons.Close, contentDescription = "关闭大图", tint = Color.White, modifier = Modifier.size(20.dp))
                    }
                }
            }
        }
    }
}
