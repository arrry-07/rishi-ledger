package dev.rishi.ledger.feature.ledger

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rishi.ledger.core.designsystem.components.RishiCard
import dev.rishi.ledger.core.designsystem.components.RishiEmptyState
import dev.rishi.ledger.core.designsystem.components.RishiGroupedCard
import dev.rishi.ledger.core.designsystem.components.RishiHairlineDivider
import dev.rishi.ledger.core.designsystem.components.RishiIconButton
import dev.rishi.ledger.core.designsystem.components.RishiPill
import dev.rishi.ledger.core.designsystem.components.RishiTextField
import dev.rishi.ledger.core.designsystem.components.RollingDigitAmount
import dev.rishi.ledger.core.designsystem.components.SwipeableTransactionRow
import dev.rishi.ledger.core.designsystem.components.fullBleedHorizontal
import dev.rishi.ledger.core.designsystem.components.horizontalFadingEdge
import dev.rishi.ledger.core.designsystem.components.rishiHorizontalPageSwipe
import dev.rishi.ledger.core.designsystem.icons.RishiIcons
import dev.rishi.ledger.core.designsystem.motion.LocalReducedMotion
import dev.rishi.ledger.core.designsystem.motion.LocalRishiHaptics
import dev.rishi.ledger.core.designsystem.motion.RishiHapticTier
import dev.rishi.ledger.core.designsystem.motion.RishiMotion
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

/**
 * 账本与月历页（v4「霜瓷松曜」旗舰重构）：
 * - 28sp 大标题月份栏 + 透明氛围背景；
 * - 两层非对称月度概览卡（突出本月支出主数 + 右侧结余胶囊，彻底告别拥挤三栏小字）；
 * - 胶囊搜索框 + 丝绒炭高对比筛选条；
 * - 无 Excel 网格线的「12dp 悬浮圆角矿青热力月历」+ Telegram/Apple 风格按日内嵌分组流水。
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
    val reducedMotion = LocalReducedMotion.current
    val fontScale = LocalDensity.current.fontScale
    var calendarExpanded by rememberSaveable { mutableStateOf(true) }
    var selectedDay by rememberSaveable(yearMonth) { mutableStateOf<String?>(null) }
    var flowFilter by rememberSaveable { mutableStateOf("all") }
    var accountFilterId by rememberSaveable { mutableStateOf<String?>(null) }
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
            .background(Color.Transparent)
            .rishiHorizontalPageSwipe(
                onPrev = { onChangeMonth(DateUtils.shiftMonth(yearMonth, -1)) },
                onNext = { onChangeMonth(DateUtils.shiftMonth(yearMonth, 1)) },
            ),
        contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 12.dp, bottom = 148.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        // 1. 大标题月份头 + 翻月与日历切换胶囊
        item(key = "ledger-header") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        text = DateUtils.formatChineseYearMonth(yearMonth),
                        style = RishiTheme.typography.pageTitle.copy(fontSize = if (fontScale > 1.2f) 24.sp else 27.sp),
                        color = colors.inkPrimary,
                        maxLines = 1,
                    )
                    Spacer(Modifier.width(2.dp))
                    RishiIconButton(
                        icon = RishiIcons.Back,
                        contentDescription = "上个月",
                        onClick = { onChangeMonth(DateUtils.shiftMonth(yearMonth, -1)) },
                        iconSize = 15.dp,
                        visualSize = 30.dp,
                        minTouchSize = 40.dp,
                    )
                    RishiIconButton(
                        icon = RishiIcons.ChevronRight,
                        contentDescription = "下个月",
                        onClick = { onChangeMonth(DateUtils.shiftMonth(yearMonth, 1)) },
                        iconSize = 15.dp,
                        visualSize = 30.dp,
                        minTouchSize = 40.dp,
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (yearMonth != currentYm) {
                        RishiPill(text = "本月", selected = true) {
                            haptics.perform(RishiHapticTier.KEY_TAP)
                            onChangeMonth(currentYm)
                        }
                    }
                    RishiPill(
                        text = if (calendarExpanded) "收起" else "月历",
                        leadingIcon = RishiIcons.Calendar,
                        trailingIcon = if (calendarExpanded) RishiIcons.ChevronUp else RishiIcons.ChevronDown,
                        onClick = {
                            haptics.perform(RishiHapticTier.KEY_TAP)
                            calendarExpanded = !calendarExpanded
                        },
                    )
                }
            }
        }

        // 2. 两层非对称月度概览卡（告别挤成一团的三栏等宽小盒）
        item(key = "ledger-summary-card") {
            val heroSize = remember(monthExpense, fontScale) {
                (Money.boardMetricFontSizeSp(monthExpense, false, fontScale) * 1.55f).coerceIn(22f, 28f).sp
            }
            val subSize = remember(monthIncome, fontScale) {
                Money.boardMetricFontSizeSp(monthIncome, monthIncome > 0L, fontScale).sp
            }
            RishiCard(
                modifier = Modifier.fillMaxWidth(),
                contentPadding = PaddingValues(18.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.Top,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("本月支出", style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.Medium), color = colors.inkSecondary)
                        Spacer(Modifier.height(4.dp))
                        RollingDigitAmount(
                            cents = monthExpense,
                            color = colors.inkPrimary,
                            integerFontSize = heroSize,
                            integerWeight = FontWeight.Medium,
                        )
                    }
                    Surface(
                        shape = CircleShape,
                        color = if (monthNet >= 0L) colors.semanticIncomeWash else colors.surfaceTinted,
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Text("结余", style = RishiTheme.typography.caption.copy(fontSize = 11.sp), color = if (monthNet >= 0L) colors.semanticIncome else colors.inkSecondary)
                            Text(
                                text = (if (monthNet > 0L) "+" else "") + Money.formatPlain(monthNet),
                                style = RishiTheme.typography.numericMeta.copy(fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold),
                                color = if (monthNet >= 0L) colors.semanticIncome else colors.inkPrimary,
                                maxLines = 1,
                            )
                        }
                    }
                }
                Spacer(Modifier.height(12.dp))
                RishiHairlineDivider()
                Spacer(Modifier.height(10.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("收入", style = RishiTheme.typography.caption, color = colors.inkTertiary)
                        RollingDigitAmount(
                            cents = monthIncome,
                            showPlusSign = monthIncome > 0L,
                            color = if (monthIncome > 0L) colors.semanticIncome else colors.inkSecondary,
                            integerFontSize = subSize,
                            integerWeight = FontWeight.SemiBold,
                        )
                    }
                    Text(
                        text = "记 $activeDaysCount 天 · ${monthTransactions.size} 笔",
                        style = RishiTheme.typography.caption,
                        color = colors.inkTertiary,
                    )
                }
            }
        }

        // 3. 胶囊搜索栏 + 丝绒炭高对比实心筛选条
        item(key = "ledger-search") {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                RishiTextField(
                    value = searchQuery,
                    onValueChange = onSearchQueryChange,
                    placeholder = "搜索备注、标签或关键词…",
                    singleLine = true,
                    minHeight = 44.dp,
                    shape = CircleShape,
                    containerColor = colors.surface,
                    leadingIcon = {
                        Icon(RishiIcons.Search, contentDescription = null, tint = colors.inkTertiary, modifier = Modifier.size(17.dp))
                    },
                    trailingIcon = {
                        if (searchQuery.isNotEmpty()) {
                            RishiIconButton(
                                icon = RishiIcons.Close,
                                contentDescription = "清除搜索",
                                onClick = { onSearchQueryChange("") },
                                iconSize = 15.dp,
                                visualSize = 28.dp,
                                minTouchSize = 40.dp,
                            )
                        }
                    },
                    modifier = Modifier.fillMaxWidth(),
                )
                LazyRow(
                    modifier = Modifier
                        .fullBleedHorizontal(18.dp)
                        .horizontalFadingEdge(endFade = 36.dp),
                    horizontalArrangement = Arrangement.spacedBy(7.dp),
                    contentPadding = PaddingValues(start = 18.dp, end = 36.dp),
                ) {
                    val filters = listOf("all" to "全部", "expense" to "支出", "income" to "收入", "transfer" to "转账", "worthy" to "值得")
                    items(filters) { (key, label) ->
                        RishiPill(
                            text = label,
                            selected = flowFilter == key,
                            solidSelected = true,
                            leadingIcon = if (key == "worthy") {
                                if (flowFilter == key) RishiIcons.StarFilled else RishiIcons.Star
                            } else null,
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
                            solidSelected = true,
                            onClick = {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                accountFilterId = if (accountFilterId == acc.id) null else acc.id
                            },
                        )
                    }
                    if (!isSearching && selectedDay != null) {
                        item {
                            RishiPill(
                                text = "已选 ${selectedDay!!.takeLast(5)}",
                                selected = true,
                                trailingIcon = RishiIcons.Close,
                                onClick = { selectedDay = null },
                            )
                        }
                    }
                }
            }
        }

        // 4. 无格线悬浮圆角矿青热力月历（Apple Calendar / Oura 呼吸感）
        item(key = "ledger-calendar") {
            AnimatedVisibility(
                visible = calendarExpanded && !isSearching,
                enter = RishiMotion.expandEnter(reducedMotion),
                exit = RishiMotion.expandExit(reducedMotion),
            ) {
                AnimatedContent(
                    targetState = yearMonth,
                    transitionSpec = {
                        if (reducedMotion) EnterTransition.None togetherWith ExitTransition.None
                        else fadeIn(tween(RishiMotion.FAST_MS)) togetherWith fadeOut(tween(RishiMotion.EXIT_MS))
                    },
                    label = "CalendarMonthFade",
                ) { targetYm ->
                    FloatingMineralCalendarCard(
                        yearMonth = targetYm,
                        expenseByDate = expenseByDate,
                        incomeByDate = incomeByDate,
                        journalDays = journalDays,
                        selectedDay = selectedDay,
                        onSelectDay = { day ->
                            haptics.perform(RishiHapticTier.KEY_TAP)
                            selectedDay = if (selectedDay == day) null else day
                        },
                    )
                }
            }
        }

        // 5. 筛选命中条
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

        // 6. 按日内嵌分组流水（标题浮于容器上方，容器内 66dp 缩进细线）
        if (isSearchPending) {
            item(key = "ledger-search-pending") {
                RishiEmptyState(
                    icon = RishiIcons.Search,
                    title = "正在搜索「$searchQuery」…",
                    subtitle = "全文匹配笔记、标签与关键词",
                ) {
                    CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp, color = colors.brandInk)
                }
            }
        } else if (grouped.isEmpty()) {
            item(key = "ledger-empty") {
                val hasActiveFilter = isSearching || flowFilter != "all" || accountFilterId != null || selectedDay != null
                RishiEmptyState(
                    icon = RishiIcons.Search,
                    title = if (isSearching) "未找到与「$searchQuery」相关的记录" else "当前筛选下暂无流水",
                    subtitle = if (hasActiveFilter) "可以放宽筛选条件或一键清除恢复全部记录。" else "轻点右下角「+」记下本月第一笔收支。",
                ) {
                    if (hasActiveFilter) {
                        RishiPill(
                            text = "清除筛选",
                            selected = true,
                            solidSelected = true,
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
                Column(
                    modifier = Modifier.fillMaxWidth().animateItem(),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = DateUtils.formatChineseMonthDay(date),
                            style = RishiTheme.typography.sectionEyebrow.copy(fontWeight = FontWeight.Medium),
                            color = colors.inkSecondary,
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (dayInc > 0L) {
                                Text("+${Money.formatPlain(dayInc)}", style = RishiTheme.typography.numericMeta.copy(fontSize = 11.5.sp), color = colors.semanticIncome)
                            }
                            if (dayExp > 0L) {
                                Text("-${Money.formatPlain(dayExp)}", style = RishiTheme.typography.numericMeta.copy(fontSize = 11.5.sp), color = colors.inkSecondary)
                            }
                        }
                    }
                    RishiGroupedCard {
                        txs.forEachIndexed { idx, tx ->
                            if (idx > 0) RishiHairlineDivider(insetStart = 66.dp)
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
}

private fun ledgerHeatLevel(spent: Long, sortedNonZero: List<Long>): Int {
    if (spent <= 0L || sortedNonZero.isEmpty()) return 0
    val n = sortedNonZero.size
    if (n <= 2) return if (spent == sortedNonZero.last()) 3 else 1
    val q1 = sortedNonZero[(n * 0.25).toInt().coerceIn(0, n - 1)]
    val q2 = sortedNonZero[(n * 0.55).toInt().coerceIn(0, n - 1)]
    val q3 = sortedNonZero[(n * 0.82).toInt().coerceIn(0, n - 1)]
    return when {
        spent >= q3 && spent > q2 -> 4
        spent >= q2 && spent > q1 -> 3
        spent >= q1 -> 2
        else -> 1
    }
}

@Composable
private fun FloatingMineralCalendarCard(
    yearMonth: String,
    expenseByDate: Map<String, Long>,
    incomeByDate: Map<String, Long>,
    journalDays: Set<String>,
    selectedDay: String?,
    onSelectDay: (String) -> Unit,
) {
    val colors = RishiTheme.colors
    val fontScale = LocalDensity.current.fontScale
    val compactScale = fontScale > 1.15f
    val cellHeight = if (compactScale) 58.dp else 50.dp
    val dayFontSp = if (compactScale) 9.5.sp else 11.sp
    val amtFontSp = if (compactScale) 7.5.sp else 8.5.sp
    val ym = remember(yearMonth) { runCatching { YearMonth.parse(yearMonth) }.getOrDefault(YearMonth.now()) }
    val firstDay = ym.atDay(1)
    val leading = firstDay.dayOfWeek.value - 1
    val totalDays = ym.lengthOfMonth()
    val totalCells = ((leading + totalDays + 6) / 7) * 7
    val startDate = firstDay.minusDays(leading.toLong())
    val cells = remember(yearMonth) { (0 until totalCells).map { startDate.plusDays(it.toLong()) } }
    val sortedNonZero = remember(expenseByDate) { expenseByDate.values.filter { it > 0L }.sorted() }
    val today = remember { DateUtils.todayIso() }
    val cellShape = RoundedCornerShape(RishiRadius.xs)

    RishiCard(
        modifier = Modifier.fillMaxWidth(),
        contentPadding = PaddingValues(14.dp),
    ) {
        // 星期头（无粗边框，轻盈居中）
        Row(modifier = Modifier.fillMaxWidth().padding(bottom = 6.dp)) {
            listOf("一", "二", "三", "四", "五", "六", "日").forEach { w ->
                Text(
                    text = w,
                    style = RishiTheme.typography.caption.copy(fontSize = 11.sp),
                    color = colors.inkTertiary,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.weight(1f),
                )
            }
        }

        // 浮块圆角日历（4dp 留白呼吸槽，零硬编码色值，1.35x 两位日期零裁切，语义圆点独立居中不撞日期圆）
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            cells.chunked(7).forEach { week ->
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    week.forEach { date: LocalDate ->
                        val iso = date.toString()
                        val inMonth = date.month == ym.month && date.year == ym.year
                        val spent = if (inMonth) expenseByDate[iso] ?: 0L else 0L
                        val earned = if (inMonth) incomeByDate[iso] ?: 0L else 0L
                        val hasJournal = inMonth && iso in journalDays
                        val isToday = iso == today
                        val isSelected = selectedDay == iso
                        val heatLvl = if (inMonth) ledgerHeatLevel(spent, sortedNonZero) else 0
                        val isStrongPeak = heatLvl == 4 && !isSelected

                        val cellBg = when {
                            isSelected -> colors.brandWash
                            !inMonth -> Color.Transparent
                            heatLvl > 0 -> colors.heatColor(heatLvl)
                            else -> colors.surfaceControl.copy(alpha = if (colors.isDark) 0.45f else 0.55f)
                        }
                        val dayTextColor = when {
                            !inMonth -> colors.inkTertiary.copy(alpha = 0.34f)
                            isToday -> colors.brandOnPrimary
                            isSelected -> colors.brandInk
                            isStrongPeak -> colors.heatTier4OnInk
                            heatLvl == 3 -> colors.heatTier3OnInk
                            else -> colors.inkPrimary
                        }
                        val amtTextColor = when {
                            isSelected -> colors.brandInk
                            isStrongPeak -> colors.heatTier4OnInk.copy(alpha = 0.92f)
                            heatLvl == 3 -> colors.heatTier3OnInk
                            else -> colors.inkSecondary
                        }
                        val dotLevel = if (isSelected) 0 else heatLvl
                        val incomeDotColor = colors.heatIncomeDot(dotLevel)
                        val journalDotColor = colors.heatJournalDot(dotLevel)

                        Column(
                            modifier = Modifier
                                .weight(1f)
                                .heightIn(min = cellHeight)
                                .clip(cellShape)
                                .background(cellBg)
                                .then(
                                    if (isSelected) Modifier.border(RishiStroke.focus, colors.brandInk, cellShape) else Modifier
                                )
                                .clickable(enabled = inMonth) { onSelectDay(iso) }
                                .semantics {
                                    contentDescription = buildString {
                                        append("${date.monthValue}月${date.dayOfMonth}日")
                                        if (spent > 0L) append(" 支出 ${Money.formatPlain(spent)}")
                                        if (earned > 0L) append(" 收入 ${Money.formatPlain(earned)}")
                                        if (hasJournal) append(" 有记事")
                                    }
                                    selected = isSelected
                                }
                                .padding(horizontal = 1.dp, vertical = 3.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Box(
                                modifier = Modifier
                                    .widthIn(min = if (isToday) 22.dp else 20.dp)
                                    .height(if (isToday) 20.dp else 18.dp)
                                    .clip(CircleShape)
                                    .background(if (isToday && inMonth) colors.brandPrimary else Color.Transparent)
                                    .padding(horizontal = 3.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    text = date.dayOfMonth.toString(),
                                    style = RishiTheme.typography.numericMeta.copy(
                                        fontSize = dayFontSp,
                                        lineHeight = (dayFontSp.value + 2f).sp,
                                        fontWeight = if (isToday || isSelected) FontWeight.Bold else FontWeight.Medium,
                                    ),
                                    color = dayTextColor,
                                    maxLines = 1,
                                    softWrap = false,
                                )
                            }

                            if (earned > 0L || hasJournal) {
                                Row(
                                    horizontalArrangement = Arrangement.spacedBy(3.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    if (earned > 0L) {
                                        Box(modifier = Modifier.size(4.dp).clip(CircleShape).background(incomeDotColor))
                                    }
                                    if (hasJournal) {
                                        Box(modifier = Modifier.size(4.dp).clip(CircleShape).background(journalDotColor))
                                    }
                                }
                            } else {
                                Spacer(Modifier.height(4.dp))
                            }

                            if (spent > 0L) {
                                Text(
                                    text = formatCompactCellAmount(-spent),
                                    style = RishiTheme.typography.numericMeta.copy(fontSize = amtFontSp, lineHeight = (amtFontSp.value + 1.5f).sp),
                                    color = amtTextColor,
                                    maxLines = 1,
                                    softWrap = false,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            } else if (earned > 0L) {
                                Text(
                                    text = formatCompactCellAmount(earned),
                                    style = RishiTheme.typography.numericMeta.copy(fontSize = amtFontSp, lineHeight = (amtFontSp.value + 1.5f).sp),
                                    color = colors.semanticIncome,
                                    maxLines = 1,
                                    softWrap = false,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            } else {
                                Spacer(Modifier.height(10.dp))
                            }
                        }
                    }
                }
            }
        }

        Spacer(Modifier.height(10.dp))
        RishiHairlineDivider()
        Spacer(Modifier.height(8.dp))

        // 同源 4 阶矿青热力图例
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                Text("少", style = RishiTheme.typography.caption.copy(fontSize = 10.5.sp), color = colors.inkTertiary)
                Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                    (1..4).forEach { lvl ->
                        Box(
                            modifier = Modifier
                                .size(12.dp, 8.dp)
                                .clip(RoundedCornerShape(3.dp))
                                .background(colors.heatColor(lvl)),
                        )
                    }
                }
                Text("多", style = RishiTheme.typography.caption.copy(fontSize = 10.5.sp), color = colors.inkTertiary)
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    Box(modifier = Modifier.size(5.dp).clip(CircleShape).background(colors.semanticIncome))
                    Text("收入", style = RishiTheme.typography.caption.copy(fontSize = 10.5.sp), color = colors.inkTertiary)
                }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    Box(modifier = Modifier.size(5.dp).clip(CircleShape).background(colors.toneGold))
                    Text("记事", style = RishiTheme.typography.caption.copy(fontSize = 10.5.sp), color = colors.inkTertiary)
                }
            }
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
