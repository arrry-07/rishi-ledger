package dev.rishi.ledger.feature.ledger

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
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rishi.ledger.core.designsystem.components.RishiEmptyState
import dev.rishi.ledger.core.designsystem.components.RishiGroupedCard
import dev.rishi.ledger.core.designsystem.components.RishiHairlineDivider
import dev.rishi.ledger.core.designsystem.components.RishiPill
import dev.rishi.ledger.core.designsystem.components.RishiTextField
import dev.rishi.ledger.core.designsystem.components.SwipeableTransactionRow
import dev.rishi.ledger.core.designsystem.components.fullBleedHorizontal
import dev.rishi.ledger.core.designsystem.components.horizontalFadingEdge
import dev.rishi.ledger.core.designsystem.components.rishiHorizontalPageSwipe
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
import dev.rishi.ledger.core.model.JournalEntry
import dev.rishi.ledger.core.model.Money
import dev.rishi.ledger.core.model.Transaction
import java.time.LocalDate
import java.time.YearMonth
import kotlin.math.pow

/**
 * 账本与月历页（无缝纸格月历 + 无框三栏看板 + 按日分组细线流水卡）：
 * - 彻底淘汰 35 个散装粉红方块与独立白砖流水行；
 * - 彻底修复吸顶日期头硬切卡片与 3 位数金额账户名提前截断问题；
 * - 展开态首屏清晰露出 2–3 条流水。
 */
@Composable
fun LedgerScreen(
    yearMonth: String,
    monthTransactions: List<Transaction>,
    allJournals: List<JournalEntry> = emptyList(),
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
    var flowFilter by remember { mutableStateOf("all") }
    var accountFilterId by remember { mutableStateOf<String?>(null) }
    val currentYm = remember { DateUtils.yearMonthOf(DateUtils.todayIso()) }

    val isSearching = searchQuery.isNotBlank()
    val isSearchPending = isSearching && searchResults == null
    val sourceList = if (isSearching) searchResults.orEmpty() else monthTransactions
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

    val monthExpense = remember(monthTransactions) { Money.safeSumCents(monthTransactions.filter { it.type == FlowType.EXPENSE }.map { it.amountCents }) }
    val monthIncome = remember(monthTransactions) { Money.safeSumCents(monthTransactions.filter { it.type == FlowType.INCOME }.map { it.amountCents }) }
    val monthNet = remember(monthTransactions) {
        Money.safeSumCents(
            monthTransactions.mapNotNull {
                when (it.type) {
                    FlowType.INCOME -> it.amountCents
                    FlowType.EXPENSE -> -it.amountCents
                    FlowType.TRANSFER -> null
                }
            }
        )
    }

    val grouped = remember(filtered) { filtered.groupBy { it.date }.toSortedMap(compareByDescending { it }) }
    val expenseByDate = remember(monthTransactions) {
        monthTransactions.filter { it.type == FlowType.EXPENSE }.groupBy { it.date }.mapValues { (_, list) -> Money.safeSumCents(list.map { it.amountCents }) }
    }
    val incomeByDate = remember(monthTransactions) {
        monthTransactions.filter { it.type == FlowType.INCOME }.groupBy { it.date }.mapValues { (_, list) -> Money.safeSumCents(list.map { it.amountCents }) }
    }
    val journalDays = remember(allJournals, yearMonth) {
        allJournals.asSequence().filter { !it.isDeleted && it.date.startsWith(yearMonth) }.map { it.date }.toSet()
    }
    val activeDaysCount = remember(monthTransactions, journalDays) {
        (monthTransactions.map { it.date } + journalDays).toSet().size
    }

    LazyColumn(
        state = listState,
        modifier = Modifier
            .fillMaxSize()
            .background(colors.canvas)
            .rishiHorizontalPageSwipe(
                onPrev = { onChangeMonth(DateUtils.shiftMonth(yearMonth, -1)) },
                onNext = { onChangeMonth(DateUtils.shiftMonth(yearMonth, 1)) },
            ),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 122.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        // 顶部单行月份栏
        item(key = "ledger-header") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(2.dp),
                ) {
                    Text(
                        text = DateUtils.formatChineseYearMonth(yearMonth),
                        style = RishiTheme.typography.editorialTitle,
                        color = colors.inkPrimary,
                        maxLines = 1,
                    )
                    Spacer(Modifier.width(4.dp))
                    Box(
                        modifier = Modifier
                            .size(32.dp)
                            .clip(CircleShape)
                            .clickable {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                onChangeMonth(DateUtils.shiftMonth(yearMonth, -1))
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(RishiIcons.Back, contentDescription = "上个月", tint = colors.inkSecondary, modifier = Modifier.size(16.dp))
                    }
                    Box(
                        modifier = Modifier
                            .size(32.dp)
                            .clip(CircleShape)
                            .clickable {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                onChangeMonth(DateUtils.shiftMonth(yearMonth, 1))
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(RishiIcons.ChevronRight, contentDescription = "下个月", tint = colors.inkSecondary, modifier = Modifier.size(16.dp))
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (yearMonth != currentYm) {
                        RishiPill(text = "本月", selected = true) {
                            haptics.perform(RishiHapticTier.KEY_TAP)
                            onChangeMonth(currentYm)
                        }
                    }
                    RishiPill(
                        text = if (calendarExpanded) "收起月历" else "月历",
                        onClick = {
                            haptics.perform(RishiHapticTier.KEY_TAP)
                            calendarExpanded = !calendarExpanded
                        },
                    )
                }
            }
        }

        // 无框 3 栏月度看板（恢复「结余」与绿/墨语义色）
        item(key = "ledger-board") {
            Column(modifier = Modifier.fillMaxWidth()) {
                RishiHairlineDivider()
                Row(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 9.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    BoardMetricCol(
                        label = "收入",
                        text = if (monthIncome > 0L) "+${Money.formatPlain(monthIncome)}" else Money.formatPlain(0L),
                        color = if (monthIncome > 0L) colors.semanticIncome else colors.inkPrimary,
                        modifier = Modifier.weight(1f),
                    )
                    Box(modifier = Modifier.width(0.5.dp).height(26.dp).background(colors.outlineSubtle))
                    BoardMetricCol(
                        label = "支出",
                        text = Money.formatPlain(monthExpense),
                        color = colors.inkPrimary,
                        modifier = Modifier.weight(1f),
                    )
                    Box(modifier = Modifier.width(0.5.dp).height(26.dp).background(colors.outlineSubtle))
                    BoardMetricCol(
                        label = "结余",
                        text = if (monthNet > 0L) "+${Money.formatPlain(monthNet)}" else Money.formatPlain(monthNet),
                        color = if (monthNet > 0L) colors.semanticIncome else colors.inkPrimary,
                        modifier = Modifier.weight(1f),
                    )
                }
                RishiHairlineDivider()
            }
        }

        // 紧凑纸韵搜索框 + 右缘渐隐筛选胶囊条
        item(key = "ledger-search") {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                RishiTextField(
                    value = searchQuery,
                    onValueChange = onSearchQueryChange,
                    placeholder = "搜索备注、标签或关键词…",
                    singleLine = true,
                    minHeight = 38.dp,
                    containerColor = colors.surface,
                    leadingIcon = {
                        Icon(RishiIcons.Search, contentDescription = null, tint = colors.inkTertiary, modifier = Modifier.size(16.dp))
                    },
                    trailingIcon = {
                        if (searchQuery.isNotEmpty()) {
                            Icon(
                                RishiIcons.Close,
                                contentDescription = "清除",
                                tint = colors.inkSecondary,
                                modifier = Modifier.size(16.dp).clickable { onSearchQueryChange("") },
                            )
                        }
                    },
                    modifier = Modifier.fillMaxWidth(),
                )
                LazyRow(
                    modifier = Modifier
                        .fullBleedHorizontal(16.dp)
                        .horizontalFadingEdge(endFade = 28.dp),
                    horizontalArrangement = Arrangement.spacedBy(7.dp),
                    contentPadding = PaddingValues(start = 16.dp, end = 32.dp),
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
            }
        }

        // 无缝 1px 细线纸格月历（带邻月日期、日支出缩略额、收入绿点、记事暖金点与图例）
        item(key = "ledger-calendar") {
            AnimatedVisibility(visible = calendarExpanded && !isSearching) {
                SeamlessPaperCalendarCard(
                    yearMonth = yearMonth,
                    expenseByDate = expenseByDate,
                    incomeByDate = incomeByDate,
                    journalDays = journalDays,
                    activeDaysCount = activeDaysCount,
                    totalTxCount = monthTransactions.size,
                    selectedDay = selectedDay,
                    onSelectDay = { day ->
                        haptics.perform(RishiHapticTier.KEY_TAP)
                        selectedDay = if (selectedDay == day) null else day
                    },
                )
            }
        }

        // 筛选命中状态提示（仅筛选/搜索态展示）
        if (isSearching || flowFilter != "all" || accountFilterId != null || selectedDay != null) {
            item(key = "ledger-filter-summary") {
                val fe = Money.safeSumCents(filtered.filter { it.type == FlowType.EXPENSE }.map { it.amountCents })
                val fi = Money.safeSumCents(filtered.filter { it.type == FlowType.INCOME }.map { it.amountCents })
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = when {
                            isSearchPending -> "正在搜索…"
                            isSearching -> "命中 ${filtered.size} 笔"
                            else -> "筛选 ${filtered.size} 笔"
                        },
                        style = RishiTheme.typography.caption,
                        color = colors.inkSecondary,
                    )
                    Text(
                        text = "支 ${Money.formatPlain(fe)} · 收 ${Money.formatPlain(fi)}",
                        style = RishiTheme.typography.numericMeta.copy(fontSize = 11.sp),
                        color = colors.inkTertiary,
                    )
                }
            }
        }

        // 按日合并纸页流水组（零独立白砖、零吸顶硬切）
        if (isSearchPending) {
            item(key = "ledger-search-pending") {
                RishiEmptyState(
                    icon = RishiIcons.Search,
                    title = "正在搜索「$searchQuery」…",
                    subtitle = "全文匹配笔记、标签与关键词",
                )
            }
        } else if (grouped.isEmpty()) {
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
            items(grouped.entries.toList(), key = { "day-group-${it.key}" }) { (date, txs) ->
                val dayExp = Money.safeSumCents(txs.filter { it.type == FlowType.EXPENSE }.map { it.amountCents })
                val dayInc = Money.safeSumCents(txs.filter { it.type == FlowType.INCOME }.map { it.amountCents })
                RishiGroupedCard(
                    header = {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = DateUtils.formatChineseMonthDay(date),
                                style = RishiTheme.typography.sectionEyebrow.copy(fontWeight = FontWeight.SemiBold),
                                color = colors.inkPrimary,
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                if (dayInc > 0L) {
                                    Text("+${Money.formatPlain(dayInc)}", style = RishiTheme.typography.numericMeta.copy(fontSize = 11.5.sp), color = colors.semanticIncome)
                                }
                                if (dayExp > 0L) {
                                    Text(Money.formatPlain(dayExp), style = RishiTheme.typography.numericMeta.copy(fontSize = 11.5.sp), color = colors.inkSecondary)
                                }
                            }
                        }
                    },
                ) {
                    txs.forEachIndexed { idx, tx ->
                        if (idx > 0) RishiHairlineDivider(insetStart = 59.dp)
                        SwipeableTransactionRow(
                            tx = tx,
                            category = categoriesById[tx.categoryId],
                            accountName = accountsById[tx.accountId]?.name ?: "账户",
                            targetAccountName = tx.targetAccountId?.let { accountsById[it]?.name },
                            grouped = true,
                            onEdit = { onEditTx(tx) },
                            onToggleWorthy = { onToggleWorthy(tx.id) },
                            onDelete = { onDeleteTx(tx.id) },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun BoardMetricCol(
    label: String,
    text: String,
    color: Color,
    modifier: Modifier = Modifier,
) {
    val colors = RishiTheme.colors
    Column(modifier = modifier, horizontalAlignment = Alignment.CenterHorizontally) {
        Text(label, style = RishiTheme.typography.caption, color = colors.inkTertiary, maxLines = 1)
        Spacer(Modifier.height(2.dp))
        Text(
            text = text,
            style = RishiTheme.typography.numericItem.copy(fontSize = 14.5.sp),
            color = color,
            maxLines = 1,
            softWrap = false,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun SeamlessPaperCalendarCard(
    yearMonth: String,
    expenseByDate: Map<String, Long>,
    incomeByDate: Map<String, Long>,
    journalDays: Set<String>,
    activeDaysCount: Int,
    totalTxCount: Int,
    selectedDay: String?,
    onSelectDay: (String) -> Unit,
) {
    val colors = RishiTheme.colors
    val ym = remember(yearMonth) { runCatching { YearMonth.parse(yearMonth) }.getOrDefault(YearMonth.now()) }
    val firstDay = ym.atDay(1)
    val leading = firstDay.dayOfWeek.value - 1
    val totalDays = ym.lengthOfMonth()
    val totalCells = ((leading + totalDays + 6) / 7) * 7
    val startDate = firstDay.minusDays(leading.toLong())
    val cells = remember(yearMonth) { (0 until totalCells).map { startDate.plusDays(it.toLong()) } }
    val maxExpense = remember(expenseByDate) { (expenseByDate.values.maxOrNull() ?: 1L).coerceAtLeast(1L) }
    val today = remember { DateUtils.todayIso() }
    val shape = RoundedCornerShape(RishiRadius.card)
    val gridColor = colors.outlineSubtle

    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = shape,
            color = colors.surface,
            border = BorderStroke(RishiStroke.hairline, gridColor),
            shadowElevation = 0.dp,
        ) {
            Column(modifier = Modifier.fillMaxWidth()) {
                // 星期头 + 细分割线
                Row(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
                ) {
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
                RishiHairlineDivider()

                // 无缝 7 列细线格
                cells.chunked(7).forEachIndexed { rowIdx, week ->
                    if (rowIdx > 0) RishiHairlineDivider()
                    Row(modifier = Modifier.fillMaxWidth().height(44.dp)) {
                        week.forEachIndexed { colIdx, date: LocalDate ->
                            if (colIdx > 0) {
                                Box(modifier = Modifier.width(0.5.dp).height(44.dp).background(gridColor))
                            }
                            val iso = date.toString()
                            val inMonth = date.month == ym.month && date.year == ym.year
                            val spent = if (inMonth) expenseByDate[iso] ?: 0L else 0L
                            val earned = if (inMonth) incomeByDate[iso] ?: 0L else 0L
                            val hasJournal = inMonth && iso in journalDays
                            val isToday = iso == today
                            val isSelected = selectedDay == iso

                            val heatRatio = if (spent > 0L) (spent.toDouble() / maxExpense.toDouble()).pow(0.75).toFloat() else 0f
                            val cellBg = when {
                                isSelected -> colors.brandWash
                                !inMonth -> colors.surfaceTinted.copy(alpha = if (colors.isDark) 0.25f else 0.42f)
                                spent > 0L -> colors.brandPrimary.copy(alpha = (0.04f + heatRatio * if (colors.isDark) 0.22f else 0.14f))
                                else -> Color.Transparent
                            }

                            Box(
                                modifier = Modifier
                                    .weight(1f)
                                    .height(44.dp)
                                    .background(cellBg)
                                    .then(
                                        if (isSelected) Modifier.border(RishiStroke.focus, colors.brandInk) else Modifier
                                    )
                                    .clickable(enabled = inMonth) { onSelectDay(iso) }
                                    .padding(horizontal = 3.dp, vertical = 3.dp),
                            ) {
                                // 左上角日期数字（今日朱砂圆点徽章）
                                Box(
                                    modifier = Modifier
                                        .align(Alignment.TopStart)
                                        .size(18.dp)
                                        .clip(CircleShape)
                                        .background(if (isToday) colors.brandPrimary else Color.Transparent),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Text(
                                        text = date.dayOfMonth.toString(),
                                        style = RishiTheme.typography.numericMeta.copy(
                                            fontSize = 10.5.sp,
                                            fontWeight = if (isToday || isSelected) FontWeight.Bold else FontWeight.Medium,
                                        ),
                                        color = when {
                                            isToday -> colors.brandOnPrimary
                                            !inMonth -> colors.inkTertiary.copy(alpha = 0.45f)
                                            isSelected -> colors.brandInk
                                            else -> colors.inkPrimary
                                        },
                                        maxLines = 1,
                                    )
                                }

                                // 右上角收入绿点 / 记事暖金点
                                if (earned > 0L || hasJournal) {
                                    Row(
                                        modifier = Modifier.align(Alignment.TopEnd).padding(top = 2.dp, end = 1.dp),
                                        horizontalArrangement = Arrangement.spacedBy(2.dp),
                                    ) {
                                        if (earned > 0L) {
                                            Box(modifier = Modifier.size(4.dp).clip(CircleShape).background(colors.semanticIncome))
                                        }
                                        if (hasJournal) {
                                            Box(modifier = Modifier.size(4.dp).clip(CircleShape).background(colors.toneGold))
                                        }
                                    }
                                }

                                // 底行紧凑当日金额（支出或仅收入）
                                if (spent > 0L) {
                                    Text(
                                        text = formatCompactCellAmount(-spent),
                                        style = RishiTheme.typography.numericMeta.copy(fontSize = 9.sp, lineHeight = 11.sp),
                                        color = if (isSelected) colors.brandInk else colors.inkSecondary,
                                        maxLines = 1,
                                        softWrap = false,
                                        modifier = Modifier.align(Alignment.BottomCenter),
                                    )
                                } else if (earned > 0L) {
                                    Text(
                                        text = formatCompactCellAmount(earned),
                                        style = RishiTheme.typography.numericMeta.copy(fontSize = 9.sp, lineHeight = 11.sp),
                                        color = colors.semanticIncome,
                                        maxLines = 1,
                                        softWrap = false,
                                        modifier = Modifier.align(Alignment.BottomCenter),
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        // 图例与本月记录天数
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("少", style = RishiTheme.typography.caption.copy(fontSize = 10.sp), color = colors.inkTertiary)
                Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                    val alphas = if (colors.isDark) listOf(0.34f, 0.58f, 0.86f) else listOf(0.10f, 0.22f, 0.36f)
                    val swatchColor = if (colors.isDark) colors.brandInk else colors.brandPrimary
                    alphas.forEach { a ->
                        Box(modifier = Modifier.size(9.dp, 6.dp).clip(RoundedCornerShape(2.dp)).background(swatchColor.copy(alpha = a)))
                    }
                }
                Text("多", style = RishiTheme.typography.caption.copy(fontSize = 10.sp), color = colors.inkTertiary)
                Spacer(Modifier.width(4.dp))
                Box(modifier = Modifier.size(5.dp).clip(CircleShape).background(colors.semanticIncome))
                Text("收入", style = RishiTheme.typography.caption.copy(fontSize = 10.sp), color = colors.inkTertiary)
                Box(modifier = Modifier.size(5.dp).clip(CircleShape).background(colors.toneGold))
                Text("记事", style = RishiTheme.typography.caption.copy(fontSize = 10.sp), color = colors.inkTertiary)
            }
            Text(
                text = "记 $activeDaysCount 天 · $totalTxCount 笔",
                style = RishiTheme.typography.caption.copy(fontSize = 10.5.sp),
                color = colors.inkTertiary,
            )
        }
    }
}

private fun formatCompactCellAmount(signedCents: Long): String {
    val absYuan = kotlin.math.abs(signedCents) / 100.0
    val sign = if (signedCents < 0L) "-" else "+"
    return when {
        absYuan >= 10_000 -> "${sign}${String.format("%.1f", absYuan / 10_000.0)}w"
        absYuan >= 1_000 -> "${sign}${String.format("%.1f", absYuan / 1_000.0)}k"
        else -> "${sign}${Math.round(absYuan.coerceAtLeast(1.0))}"
    }
}
