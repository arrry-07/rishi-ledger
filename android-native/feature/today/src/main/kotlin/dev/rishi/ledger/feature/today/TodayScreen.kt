package dev.rishi.ledger.feature.today

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rishi.ledger.core.database.CloudSyncStatus
import dev.rishi.ledger.core.database.SyncPhase
import dev.rishi.ledger.core.designsystem.components.DualWeightAmount
import dev.rishi.ledger.core.designsystem.components.RishiCard
import dev.rishi.ledger.core.designsystem.components.RishiEmptyState
import dev.rishi.ledger.core.designsystem.components.RishiHairlineDivider
import dev.rishi.ledger.core.designsystem.components.RishiMetricTile
import dev.rishi.ledger.core.designsystem.components.RishiPill
import dev.rishi.ledger.core.designsystem.components.RishiSectionHeader
import dev.rishi.ledger.core.designsystem.components.SwipeableTransactionRow
import dev.rishi.ledger.core.designsystem.icons.RishiIcons
import dev.rishi.ledger.core.designsystem.motion.LocalReducedMotion
import dev.rishi.ledger.core.designsystem.motion.LocalRishiHaptics
import dev.rishi.ledger.core.designsystem.motion.RishiHapticTier
import dev.rishi.ledger.core.designsystem.motion.RishiMotion
import dev.rishi.ledger.core.designsystem.theme.RishiTheme
import dev.rishi.ledger.core.model.Account
import dev.rishi.ledger.core.model.AutoBookPendingItem
import dev.rishi.ledger.core.model.Category
import dev.rishi.ledger.core.model.DateUtils
import dev.rishi.ledger.core.model.FlowType
import dev.rishi.ledger.core.model.JournalEntry
import dev.rishi.ledger.core.model.Money
import dev.rishi.ledger.core.model.Transaction
import dev.rishi.ledger.core.parser.DueRecurringRule

@Composable
fun TodayScreen(
    selectedDate: String,
    monthlyBudgetCents: Long,
    monthExpenseCents: Long,
    monthIncomeCents: Long,
    todayTransactions: List<Transaction>,
    todayJournals: List<JournalEntry>,
    categoriesById: Map<String, Category>,
    accountsById: Map<String, Account>,
    pendingAutoBook: List<AutoBookPendingItem>,
    dueRecurring: List<DueRecurringRule>,
    syncStatus: CloudSyncStatus,
    listState: LazyListState = rememberLazyListState(),
    onPrevDay: () -> Unit,
    onNextDay: () -> Unit,
    onResetToday: () -> Unit,
    onOpenSearch: () -> Unit,
    onOpenQuickAddWithSample: (String) -> Unit,
    onOpenQuickAddJournal: () -> Unit,
    onEditTx: (Transaction) -> Unit,
    onEditJournal: (JournalEntry) -> Unit,
    onDeleteJournal: (String) -> Unit,
    onToggleWorthy: (String) -> Unit,
    onDeleteTx: (String) -> Unit,
    onAcceptAutoBook: (AutoBookPendingItem) -> Unit,
    onDismissAutoBook: (AutoBookPendingItem) -> Unit,
    onPostRecurring: (DueRecurringRule) -> Unit,
    onSkipRecurring: (DueRecurringRule) -> Unit,
    contentBottomPadding: PaddingValues = PaddingValues(bottom = 108.dp),
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    val reducedMotion = LocalReducedMotion.current
    val largeFont = LocalDensity.current.fontScale >= 1.28f
    val remainingBudget = monthlyBudgetCents - monthExpenseCents
    val rawBudgetRatio = if (monthlyBudgetCents > 0L) (monthExpenseCents.toFloat() / monthlyBudgetCents.toFloat()).coerceIn(0f, 1f) else 0f
    val animatedRatio by animateFloatAsState(
        targetValue = rawBudgetRatio,
        animationSpec = RishiMotion.gentle(reducedMotion),
        label = "TodayBudgetProgress",
    )
    val budgetPercent = if (monthlyBudgetCents > 0L) {
        kotlin.math.round((monthExpenseCents.toDouble() * 100.0) / monthlyBudgetCents.toDouble()).toInt()
    } else 0
    val overBudget = monthlyBudgetCents > 0L && monthExpenseCents > monthlyBudgetCents
    val todayExpense = remember(todayTransactions) {
        todayTransactions.filter { it.type == FlowType.EXPENSE }.sumOf { it.amountCents }
    }
    var expandMood by remember { mutableStateOf(false) }

    LazyColumn(
        state = listState,
        modifier = Modifier
            .fillMaxSize()
            .background(colors.canvas),
        contentPadding = PaddingValues(
            start = 16.dp,
            end = 16.dp,
            top = 12.dp,
            bottom = contentBottomPadding.calculateBottomPadding() + 16.dp,
        ),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        // 第 1 层：极简顶栏（左日期胶囊 + 切日 + 右搜索 + 平时隐身的同步微点）
        item(key = "today-topbar") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.weight(1f),
                ) {
                    RishiPill(
                        text = DateUtils.formatChineseMonthDay(selectedDate),
                        selected = selectedDate != DateUtils.todayIso(),
                        onClick = {
                            haptics.perform(RishiHapticTier.KEY_TAP)
                            onResetToday()
                        },
                    )
                    Box(
                        modifier = Modifier
                            .size(48.dp)
                            .clip(CircleShape)
                            .clickable {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                onPrevDay()
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        Surface(
                            shape = CircleShape,
                            color = colors.surfaceTinted,
                            modifier = Modifier.size(36.dp),
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(RishiIcons.Back, contentDescription = "前一天", tint = colors.inkSecondary, modifier = Modifier.size(16.dp))
                            }
                        }
                    }
                    Box(
                        modifier = Modifier
                            .size(48.dp)
                            .clip(CircleShape)
                            .clickable {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                onNextDay()
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        Surface(
                            shape = CircleShape,
                            color = colors.surfaceTinted,
                            modifier = Modifier.size(36.dp),
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(RishiIcons.ChevronRight, contentDescription = "后一天", tint = colors.inkSecondary, modifier = Modifier.size(16.dp))
                            }
                        }
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (syncStatus.phase != SyncPhase.IDLE) {
                        val dotColor = when (syncStatus.phase) {
                            SyncPhase.SYNCING -> colors.brandPrimary
                            SyncPhase.OFFLINE -> colors.semanticWarning
                            SyncPhase.ERROR -> colors.semanticDanger
                            SyncPhase.IDLE -> colors.semanticIncome
                        }
                        Box(
                            modifier = Modifier
                                .padding(end = 6.dp)
                                .size(8.dp)
                                .clip(CircleShape)
                                .background(dotColor)
                        )
                    }
                    IconButton(onClick = {
                        haptics.perform(RishiHapticTier.KEY_TAP)
                        onOpenSearch()
                    }) {
                        Icon(RishiIcons.Search, contentDescription = "搜索", tint = colors.inkPrimary, modifier = Modifier.size(22.dp))
                    }
                }
            }
        }

        // 第 2 层：首屏主概览卡（本月剩余预算双权大数字 + 弹簧进度条 + 3 列自适应汇总 + 今日一句）
        item(key = "today-hero") {
            RishiCard(modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = if (overBudget) "本月已超预算" else "本月剩余预算",
                        style = RishiTheme.typography.bodyMeta,
                        color = if (overBudget) colors.semanticDanger else colors.inkSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    RishiPill(
                        text = if (overBudget) "超支 ${budgetPercent - 100}%" else "已用 ${budgetPercent.coerceIn(0, 100)}%",
                        selected = overBudget,
                    )
                }
                Spacer(Modifier.height(6.dp))
                DualWeightAmount(
                    cents = if (overBudget) -remainingBudget else remainingBudget,
                    color = if (overBudget) colors.semanticDanger else colors.inkPrimary,
                    integerFontSize = 34.sp,
                )
                Spacer(Modifier.height(4.dp))
                Text(
                    text = "月度总预算 ${Money.formatPlain(monthlyBudgetCents)}",
                    style = RishiTheme.typography.caption,
                    color = colors.inkTertiary,
                )
                Spacer(Modifier.height(12.dp))
                // 弹簧细进度条
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(6.dp)
                        .clip(RoundedCornerShape(999.dp))
                        .background(colors.surfaceTinted),
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth(animatedRatio)
                            .height(6.dp)
                            .clip(RoundedCornerShape(999.dp))
                            .background(if (overBudget) colors.semanticDanger else colors.brandPrimary),
                    )
                }
                Spacer(Modifier.height(14.dp))
                val metricFontSize = if (largeFont) 13.5.sp else 15.sp
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(if (largeFont) 6.dp else 8.dp),
                ) {
                    RishiMetricTile(
                        label = "当日支出",
                        cents = todayExpense,
                        modifier = Modifier.weight(1f),
                        integerFontSize = metricFontSize,
                    )
                    RishiMetricTile(
                        label = "本月支出",
                        cents = monthExpenseCents,
                        modifier = Modifier.weight(1f),
                        alignment = Alignment.CenterHorizontally,
                        integerFontSize = metricFontSize,
                    )
                    RishiMetricTile(
                        label = "本月收入",
                        cents = monthIncomeCents,
                        modifier = Modifier.weight(1f),
                        alignment = Alignment.End,
                        color = colors.semanticIncome,
                        showPlusSign = true,
                        integerFontSize = metricFontSize,
                    )
                }
                Spacer(Modifier.height(12.dp))
                RishiHairlineDivider()
                Spacer(Modifier.height(8.dp))
                val latestJournal = todayJournals.firstOrNull()
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable {
                            if (latestJournal != null) expandMood = !expandMood else onOpenQuickAddJournal()
                        }
                        .padding(vertical = 4.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                        Icon(RishiIcons.Journal, contentDescription = null, tint = colors.inkTertiary, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(8.dp))
                        Text(
                            text = latestJournal?.let {
                                listOfNotNull(it.mood, it.title.ifBlank { it.body }).joinToString(" · ")
                            } ?: "记一句今日心情或小事…",
                            style = RishiTheme.typography.bodyMeta,
                            color = if (latestJournal != null) colors.inkPrimary else colors.inkTertiary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    Icon(RishiIcons.ChevronRight, contentDescription = null, tint = colors.inkTertiary, modifier = Modifier.size(16.dp))
                }
                AnimatedVisibility(visible = expandMood && latestJournal != null) {
                    Column(modifier = Modifier.padding(top = 6.dp)) {
                        Text(
                            text = latestJournal?.body.orEmpty(),
                            style = RishiTheme.typography.bodyMeta,
                            color = colors.inkSecondary,
                        )
                        Spacer(Modifier.height(6.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            RishiPill("编辑记事") { latestJournal?.let(onEditJournal) }
                            RishiPill("再写一条") { onOpenQuickAddJournal() }
                        }
                    }
                }
            }
        }

        // 第 3 层 A：动态待办收件箱条（仅当有自动记账/固定收支到期时才出现）
        if (pendingAutoBook.isNotEmpty() || dueRecurring.isNotEmpty()) {
            item(key = "today-inbox") {
                RishiCard(
                    modifier = Modifier.fillMaxWidth(),
                    containerColor = colors.brandWash,
                ) {
                    Text(
                        text = "待确认入账（${pendingAutoBook.size + dueRecurring.size}）",
                        style = RishiTheme.typography.caption,
                        color = colors.brandPrimary,
                    )
                    Spacer(Modifier.height(8.dp))
                    pendingAutoBook.take(5).forEach { item ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 6.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(item.rawSummary, style = RishiTheme.typography.itemTitle, color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text("${item.accountName} · ${item.date} ${item.time}", style = RishiTheme.typography.caption, color = colors.inkSecondary)
                            }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(Money.formatSigned(item.amountCents, item.type), style = RishiTheme.typography.numericItem, color = colors.inkPrimary)
                                TextButton(onClick = {
                                    haptics.perform(RishiHapticTier.COMMIT)
                                    onAcceptAutoBook(item)
                                }) { Text("入账", color = colors.brandPrimary) }
                                TextButton(onClick = {
                                    haptics.perform(RishiHapticTier.KEY_TAP)
                                    onDismissAutoBook(item)
                                }) { Text("忽略", color = colors.inkTertiary) }
                            }
                        }
                    }
                    dueRecurring.take(5).forEach { due ->
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 6.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Column(modifier = Modifier.fillMaxWidth()) {
                                Text(
                                    "固定收支 · ${due.rule.title}",
                                    style = RishiTheme.typography.itemTitle,
                                    color = colors.inkPrimary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    "${Money.formatPlain(due.rule.amountCents)} · 到期 ${due.dates.size} 期（${DateUtils.formatChineseMonthDay(due.dates.first())}）",
                                    style = RishiTheme.typography.caption,
                                    color = colors.inkSecondary,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.End,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                TextButton(onClick = {
                                    haptics.perform(RishiHapticTier.KEY_TAP)
                                    onSkipRecurring(due)
                                }) { Text("跳过", color = colors.inkSecondary) }
                                Spacer(Modifier.width(4.dp))
                                RishiPill(text = "入账", selected = true) {
                                    haptics.perform(RishiHapticTier.COMMIT)
                                    onPostRecurring(due)
                                }
                            }
                        }
                    }
                }
            }
        }

        // 第 3 层 B：今日流水时间轴 / 温暖行动空态
        if (todayTransactions.isEmpty() && todayJournals.isEmpty()) {
            item(key = "today-empty") {
                RishiEmptyState(
                    icon = RishiIcons.Journal,
                    title = "今天还没有记账或记事",
                    subtitle = "点下方任意一句体验速记，或轻点底部「+」开始记录：",
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf("午饭 24 微信", "早班地铁 4 支付宝", "今天读完一章，很充实").forEach { sample ->
                            RishiPill(
                                text = sample,
                                onClick = {
                                    haptics.perform(RishiHapticTier.KEY_TAP)
                                    onOpenQuickAddWithSample(sample)
                                },
                            )
                        }
                    }
                }
            }
        } else {
            item(key = "today-section-header") {
                RishiSectionHeader(
                    title = "当日记录",
                    trailingText = "${todayTransactions.size} 账 · ${todayJournals.size} 记",
                    modifier = Modifier.padding(horizontal = 4.dp, vertical = 2.dp),
                )
            }
            items(todayTransactions, key = { it.id }) { tx ->
                val cat = categoriesById[tx.categoryId]
                val acc = accountsById[tx.accountId]
                val targetAcc = tx.targetAccountId?.let { accountsById[it]?.name }
                SwipeableTransactionRow(
                    tx = tx,
                    category = cat,
                    accountName = acc?.name ?: "默认账户",
                    targetAccountName = targetAcc,
                    onEdit = { onEditTx(tx) },
                    onToggleWorthy = { onToggleWorthy(tx.id) },
                    onDelete = { onDeleteTx(tx.id) },
                )
            }
            items(todayJournals, key = { it.id }) { j ->
                RishiCard(
                    modifier = Modifier.fillMaxWidth(),
                    onClick = { onEditJournal(j) },
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            j.title.ifBlank { "今日记事" },
                            style = RishiTheme.typography.itemTitle,
                            color = colors.inkPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            j.mood?.let { RishiPill(text = it, selected = j.highlight) }
                            IconButton(
                                onClick = {
                                    haptics.perform(RishiHapticTier.WARNING)
                                    onDeleteJournal(j.id)
                                },
                                modifier = Modifier.size(44.dp),
                            ) {
                                Icon(RishiIcons.Trash, contentDescription = "删除记事", tint = colors.inkTertiary, modifier = Modifier.size(16.dp))
                            }
                        }
                    }
                    if (j.body.isNotBlank()) {
                        Spacer(Modifier.height(6.dp))
                        Text(j.body, style = RishiTheme.typography.bodyMeta, color = colors.inkSecondary)
                    }
                }
            }
        }
    }
}
