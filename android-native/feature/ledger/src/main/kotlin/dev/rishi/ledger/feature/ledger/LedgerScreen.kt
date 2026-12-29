package dev.rishi.ledger.feature.ledger

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.rishi.ledger.core.designsystem.components.RishiCard
import dev.rishi.ledger.core.designsystem.components.RishiEmptyState
import dev.rishi.ledger.core.designsystem.components.RishiHairlineDivider
import dev.rishi.ledger.core.designsystem.components.RishiPill
import dev.rishi.ledger.core.designsystem.components.SwipeableTransactionRow
import dev.rishi.ledger.core.designsystem.components.fullBleedHorizontal
import dev.rishi.ledger.core.designsystem.icons.RishiIcons
import dev.rishi.ledger.core.designsystem.motion.LocalRishiHaptics
import dev.rishi.ledger.core.designsystem.motion.RishiHapticTier
import dev.rishi.ledger.core.designsystem.theme.RishiRadius
import dev.rishi.ledger.core.designsystem.theme.RishiStroke
import dev.rishi.ledger.core.designsystem.theme.RishiTheme
import dev.rishi.ledger.core.model.Account
import dev.rishi.ledger.core.model.Category
import dev.rishi.ledger.core.model.DateUtils
import dev.rishi.ledger.core.model.FlowType
import dev.rishi.ledger.core.model.Money
import dev.rishi.ledger.core.model.Transaction
import java.time.LocalDate
import java.time.YearMonth

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun LedgerScreen(
    yearMonth: String,
    monthTransactions: List<Transaction>,
    searchQuery: String,
    searchResults: List<Transaction>?,
    categoriesById: Map<String, Category>,
    accountsById: Map<String, Account>,
    listState: LazyListState = rememberLazyListState(),
    onChangeMonth: (String) -> Unit,
    onSearchQueryChange: (String) -> Unit,
    onEditTx: (Transaction) -> Unit,
    onToggleWorthy: (String) -> Unit,
    onDeleteTx: (String) -> Unit,
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    var calendarExpanded by remember { mutableStateOf(true) }
    var selectedDay by remember(yearMonth) { mutableStateOf<String?>(null) }
    var flowFilter by remember { mutableStateOf("all") } // all | expense | income | transfer | worthy
    var accountFilterId by remember { mutableStateOf<String?>(null) }
    val currentYm = remember { DateUtils.yearMonthOf(DateUtils.todayIso()) }

    val isSearching = searchQuery.isNotBlank()
    val sourceList = if (isSearching && searchResults != null) searchResults else monthTransactions
    val filtered = remember(sourceList, selectedDay, flowFilter, accountFilterId, isSearching) {
        sourceList.filter { tx ->
            if (!isSearching && selectedDay != null && tx.date != selectedDay) return@filter false
            if (accountFilterId != null && tx.accountId != accountFilterId && tx.targetAccountId != accountFilterId) return@filter false
            when (flowFilter) {
                "expense" -> tx.type == FlowType.EXPENSE
                "income" -> tx.type == FlowType.INCOME
                "transfer" -> tx.type == FlowType.TRANSFER
                "worthy" -> tx.worthy
                else -> true
            }
        }
    }
    val filteredExpense = remember(filtered) { filtered.filter { it.type == FlowType.EXPENSE }.sumOf { it.amountCents } }
    val filteredIncome = remember(filtered) { filtered.filter { it.type == FlowType.INCOME }.sumOf { it.amountCents } }
    val grouped = remember(filtered) { filtered.groupBy { it.date }.toSortedMap(compareByDescending { it }) }
    val expenseByDate = remember(monthTransactions) {
        monthTransactions.filter { it.type == FlowType.EXPENSE }.groupBy { it.date }.mapValues { (_, list) -> list.sumOf { it.amountCents } }
    }

    LazyColumn(
        state = listState,
        modifier = Modifier
            .fillMaxSize()
            .background(colors.canvas),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 116.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        // 顶部月份切换 + 折叠按钮
        item(key = "ledger-header") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(2.dp),
                    modifier = Modifier.weight(1f),
                ) {
                    Box(
                        modifier = Modifier
                            .size(44.dp)
                            .clip(CircleShape)
                            .clickable {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                onChangeMonth(DateUtils.shiftMonth(yearMonth, -1))
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        Surface(shape = CircleShape, color = colors.surfaceTinted, modifier = Modifier.size(34.dp)) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(RishiIcons.Back, contentDescription = "上个月", tint = colors.inkSecondary, modifier = Modifier.size(16.dp))
                            }
                        }
                    }
                    Text(
                        text = DateUtils.formatChineseYearMonth(yearMonth),
                        style = RishiTheme.typography.pageTitle,
                        color = colors.inkPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Box(
                        modifier = Modifier
                            .size(44.dp)
                            .clip(CircleShape)
                            .clickable {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                onChangeMonth(DateUtils.shiftMonth(yearMonth, 1))
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        Surface(shape = CircleShape, color = colors.surfaceTinted, modifier = Modifier.size(34.dp)) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(RishiIcons.ChevronRight, contentDescription = "下个月", tint = colors.inkSecondary, modifier = Modifier.size(16.dp))
                            }
                        }
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (yearMonth != currentYm) {
                        RishiPill(text = "本月", selected = true) {
                            haptics.perform(RishiHapticTier.KEY_TAP)
                            onChangeMonth(currentYm)
                        }
                    }
                    RishiPill(
                        text = if (calendarExpanded) "收起月历" else "展开月历",
                        onClick = {
                            haptics.perform(RishiHapticTier.KEY_TAP)
                            calendarExpanded = !calendarExpanded
                        },
                    )
                }
            }
        }

        // 全文搜索框 + 筛选胶囊 + 汇总统计条
        item(key = "ledger-search") {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = searchQuery,
                    onValueChange = onSearchQueryChange,
                    placeholder = { Text("全文搜索备注、标签…", style = RishiTheme.typography.bodyMeta, color = colors.inkSecondary.copy(alpha = 0.72f)) },
                    leadingIcon = { Icon(RishiIcons.Search, contentDescription = null, tint = colors.inkTertiary, modifier = Modifier.size(18.dp)) },
                    trailingIcon = {
                        if (searchQuery.isNotEmpty()) {
                            IconButton(onClick = { onSearchQueryChange("") }) {
                                Icon(RishiIcons.Close, contentDescription = "清除", tint = colors.inkSecondary, modifier = Modifier.size(16.dp))
                            }
                        }
                    },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = colors.brandPrimary,
                        unfocusedBorderColor = colors.outlineSubtle,
                        focusedContainerColor = colors.surface,
                        unfocusedContainerColor = colors.surface,
                    ),
                )
                LazyRow(
                    modifier = Modifier.fullBleedHorizontal(16.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    contentPadding = PaddingValues(horizontal = 16.dp),
                ) {
                    val filters = listOf("all" to "全部", "expense" to "支出", "income" to "收入", "transfer" to "转账", "worthy" to "★ 值得")
                    items(filters) { (key, label) ->
                        RishiPill(
                            text = label,
                            selected = flowFilter == key,
                            onClick = {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                flowFilter = key
                            },
                        )
                    }
                    items(accountsById.values.toList(), key = { "acc-f-${it.id}" }) { acc ->
                        RishiPill(
                            text = acc.name,
                            selected = accountFilterId == acc.id,
                            onClick = {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                accountFilterId = if (accountFilterId == acc.id) null else acc.id
                            },
                        )
                    }
                    if (!isSearching && selectedDay != null) {
                        item {
                            RishiPill(
                                text = "已选 ${selectedDay!!.takeLast(5)} ✕",
                                selected = true,
                                onClick = { selectedDay = null },
                            )
                        }
                    }
                }
                // 实时汇总统计条
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text(
                        text = if (isSearching) "搜索命中 ${filtered.size} 笔" else "共 ${filtered.size} 笔",
                        style = RishiTheme.typography.caption,
                        color = colors.inkSecondary,
                    )
                    Text(
                        text = "支 ${Money.formatPlain(filteredExpense)}  ·  收 ${Money.formatPlain(filteredIncome)}",
                        style = RishiTheme.typography.caption,
                        color = colors.inkTertiary,
                    )
                }
            }
        }

        // 可折叠紧凑月历热力图
        item(key = "ledger-calendar") {
            AnimatedVisibility(visible = calendarExpanded && !isSearching) {
                MonthHeatmapCard(
                    yearMonth = yearMonth,
                    expenseByDate = expenseByDate,
                    selectedDay = selectedDay,
                    onSelectDay = { day ->
                        haptics.perform(RishiHapticTier.KEY_TAP)
                        selectedDay = if (selectedDay == day) null else day
                    },
                )
            }
        }

        // 日期吸顶流水流
        if (grouped.isEmpty()) {
            item(key = "ledger-empty") {
                val hasActiveFilter = isSearching || flowFilter != "all" || accountFilterId != null || selectedDay != null
                RishiEmptyState(
                    icon = RishiIcons.Search,
                    title = if (isSearching) "未找到与「$searchQuery」相关的记录" else "当前筛选下暂无流水",
                    subtitle = if (hasActiveFilter) "可以放宽筛选条件或一键清除恢复全部记录。" else "轻点底部「+」记下本月第一笔收支。",
                ) {
                    if (hasActiveFilter) {
                        RishiPill(
                            text = "清除筛选",
                            selected = true,
                            onClick = {
                                onSearchQueryChange("")
                                flowFilter = "all"
                                accountFilterId = null
                                selectedDay = null
                            },
                        )
                    }
                }
            }
        } else {
            grouped.forEach { (date, txs) ->
                val dayExp = txs.filter { it.type == FlowType.EXPENSE }.sumOf { it.amountCents }
                val dayInc = txs.filter { it.type == FlowType.INCOME }.sumOf { it.amountCents }
                stickyHeader(key = "header-$date") {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(colors.canvas),
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 8.dp, horizontal = 4.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(DateUtils.formatChineseMonthDay(date), style = RishiTheme.typography.sectionEyebrow, color = colors.inkSecondary)
                            Text(
                                text = buildString {
                                    if (dayExp > 0L) append("支 ${Money.formatPlain(dayExp)}")
                                    if (dayInc > 0L) {
                                        if (isNotEmpty()) append("  ")
                                        append("收 ${Money.formatPlain(dayInc)}")
                                    }
                                },
                                style = RishiTheme.typography.numericMeta,
                                color = colors.inkTertiary,
                            )
                        }
                        RishiHairlineDivider()
                    }
                }
                items(txs, key = { it.id }, contentType = { "tx" }) { tx ->
                    val cat = categoriesById[tx.categoryId]
                    val acc = accountsById[tx.accountId]
                    val targetAcc = tx.targetAccountId?.let { accountsById[it]?.name }
                    SwipeableTransactionRow(
                        tx = tx,
                        category = cat,
                        accountName = acc?.name ?: "账户",
                        targetAccountName = targetAcc,
                        onEdit = { onEditTx(tx) },
                        onToggleWorthy = { onToggleWorthy(tx.id) },
                        onDelete = { onDeleteTx(tx.id) },
                    )
                }
            }
        }
    }
}

@Composable
private fun MonthHeatmapCard(
    yearMonth: String,
    expenseByDate: Map<String, Long>,
    selectedDay: String?,
    onSelectDay: (String) -> Unit,
) {
    val colors = RishiTheme.colors
    val ym = remember(yearMonth) { runCatching { YearMonth.parse(yearMonth) }.getOrDefault(YearMonth.now()) }
    val firstDay = ym.atDay(1)
    val leadingBlanks = firstDay.dayOfWeek.value - 1
    val totalDays = ym.lengthOfMonth()
    val maxDayExpense = (expenseByDate.values.maxOrNull() ?: 1L).coerceAtLeast(1L)
    val today = DateUtils.todayIso()

    RishiCard(modifier = Modifier.fillMaxWidth(), contentPadding = PaddingValues(12.dp)) {
        Row(modifier = Modifier.fillMaxWidth()) {
            listOf("一", "二", "三", "四", "五", "六", "日").forEach { w ->
                Text(
                    text = w,
                    style = RishiTheme.typography.caption,
                    color = colors.inkTertiary,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.weight(1f),
                )
            }
        }
        Spacer(Modifier.height(6.dp))
        val cells = List(leadingBlanks) { null } + (1..totalDays).map { day -> ym.atDay(day) }
        cells.chunked(7).forEach { week ->
            Row(
                modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                week.forEach { date: LocalDate? ->
                    if (date == null) {
                        Spacer(Modifier.weight(1f).heightIn(min = 42.dp))
                    } else {
                        val iso = date.toString()
                        val spent = expenseByDate[iso] ?: 0L
                        val heatRatio = if (spent > 0L) (spent.toFloat() / maxDayExpense.toFloat()).coerceIn(0f, 1f) else 0f
                        val heatAlpha = when {
                            spent <= 0L -> 0f
                            heatRatio < 0.25f -> 0.08f
                            heatRatio < 0.55f -> 0.16f
                            heatRatio < 0.80f -> 0.26f
                            else -> 0.36f
                        }
                        val isSelected = selectedDay == iso
                        val isToday = iso == today
                        val cellModifier = Modifier
                            .weight(1f)
                            .heightIn(min = 42.dp)
                            .clip(RoundedCornerShape(RishiRadius.xs))
                            .background(
                                when {
                                    isSelected -> colors.brandPrimary
                                    heatAlpha > 0f -> colors.brandPrimary.copy(alpha = heatAlpha)
                                    else -> colors.surface
                                }
                            )
                            .then(
                                if (isToday && !isSelected) {
                                    Modifier.border(BorderStroke(RishiStroke.focus, colors.brandPrimary), RoundedCornerShape(RishiRadius.xs))
                                } else Modifier
                            )
                            .clickable { onSelectDay(iso) }
                            .padding(vertical = 4.dp)
                        Box(
                            modifier = cellModifier,
                            contentAlignment = Alignment.Center,
                        ) {
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text(
                                    text = date.dayOfMonth.toString(),
                                    style = RishiTheme.typography.numericMeta.copy(fontWeight = if (isToday || isSelected) FontWeight.Bold else FontWeight.Medium),
                                    color = when {
                                        isSelected -> colors.brandOnPrimary
                                        else -> colors.inkPrimary
                                    },
                                    maxLines = 1,
                                )
                                if (spent > 0L && !isSelected) {
                                    Spacer(Modifier.height(2.dp))
                                    Box(
                                        modifier = Modifier
                                            .size(4.dp)
                                            .clip(CircleShape)
                                            .background(colors.brandPrimary.copy(alpha = (heatAlpha + 0.42f).coerceAtMost(0.95f)))
                                    )
                                }
                            }
                        }
                    }
                }
                repeat(7 - week.size) { Spacer(Modifier.weight(1f).heightIn(min = 42.dp)) }
            }
        }
    }
}
