package dev.rishi.ledger.feature.today

import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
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
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rishi.ledger.core.designsystem.components.CategoryBadge
import dev.rishi.ledger.core.designsystem.components.DualWeightAmount
import dev.rishi.ledger.core.designsystem.components.LunarCalendarHelper
import dev.rishi.ledger.core.designsystem.components.MoonPhaseIcon
import dev.rishi.ledger.core.designsystem.components.RishiCard
import dev.rishi.ledger.core.designsystem.components.RishiDialogShell
import dev.rishi.ledger.core.designsystem.components.RishiEmptyState
import dev.rishi.ledger.core.designsystem.components.RishiGroupedCard
import dev.rishi.ledger.core.designsystem.components.RishiHairlineDivider
import dev.rishi.ledger.core.designsystem.components.RishiIconButton
import dev.rishi.ledger.core.designsystem.components.RishiTextField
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
import dev.rishi.ledger.core.model.SolarTermsAndQuotes
import dev.rishi.ledger.core.model.Transaction
import java.time.LocalDate
import java.time.temporal.WeekFields

data class WeeklyZineDay(
    val date: String,
    val shortWeekday: String,
    val mood: Int,
    val dayLine: String,
    val transactions: List<Transaction>,
    val journals: List<JournalEntry>,
    val expenseCents: Long,
    val incomeCents: Long,
)

data class WeeklyZineSummary(
    val issueNumber: Int,
    val startDate: String,
    val endDate: String,
    val totalExpenseCents: Long,
    val totalIncomeCents: Long,
    val totalTxCount: Int,
    val worthyCount: Int,
    val journalCount: Int,
    val headline: String,
    val daysDesc: List<WeeklyZineDay>,
    val daysAsc: List<WeeklyZineDay>,
)

fun buildWeeklyZineSummary(
    anchorDate: String,
    allTransactions: List<Transaction>,
    allJournals: List<JournalEntry>,
    allDayMeta: Map<String, Pair<Int, String>>,
): WeeklyZineSummary {
    val startDate = DateUtils.addDays(anchorDate, -6)
    val issue = runCatching {
        LocalDate.parse(anchorDate).get(WeekFields.ISO.weekOfWeekBasedYear())
    }.getOrDefault(1)

    val weekTxs = allTransactions.filter { !it.isDeleted && it.date in startDate..anchorDate }
    val weekJournals = allJournals.filter { !it.isDeleted && it.date in startDate..anchorDate }
    val txByDate = weekTxs.groupBy { it.date }
    val journalByDate = weekJournals.groupBy { it.date }

    val daysAsc = (6L downTo 0L).map { back ->
        val d = DateUtils.addDays(anchorDate, -back)
        val meta = allDayMeta[d] ?: (0 to "")
        val list = txByDate[d].orEmpty().sortedByDescending { it.time }
        val js = journalByDate[d].orEmpty()
        val resolvedMood = when {
            meta.first > 0 -> meta.first
            meta.first < 0 -> 0 // 尊重主动取消（-1）语义，不覆盖回退
            else -> js.firstNotNullOfOrNull { entry ->
                LunarCalendarHelper.moodPhaseFromText(entry.mood).takeIf { p -> p > 0 }
            } ?: 0
        }
        WeeklyZineDay(
            date = d,
            shortWeekday = SolarTermsAndQuotes.longChineseWeekday(d).takeLast(1),
            mood = resolvedMood,
            dayLine = meta.second,
            transactions = list,
            journals = js,
            expenseCents = Money.safeSumCents(list.filter { it.type == FlowType.EXPENSE }.map { it.amountCents }),
            incomeCents = Money.safeSumCents(list.filter { it.type == FlowType.INCOME }.map { it.amountCents }),
        )
    }

    val totalExpense = Money.safeSumCents(weekTxs.filter { it.type == FlowType.EXPENSE }.map { it.amountCents })
    val totalIncome = Money.safeSumCents(weekTxs.filter { it.type == FlowType.INCOME }.map { it.amountCents })
    val worthyList = weekTxs.filter { it.worthy }
    val topExpense = weekTxs.filter { it.type == FlowType.EXPENSE }.maxByOrNull { it.amountCents }

    val headline = when {
        weekTxs.isEmpty() && weekJournals.isEmpty() ->
            "这一期周刊还留着空白页，记下第一笔便会慢慢长出轮廓。"
        topExpense != null && worthyList.isNotEmpty() ->
            "这七天共记 ${weekTxs.size} 笔，大头落在「${topExpense.note.ifBlank { "日常消费" }}」，留下 ${worthyList.size} 处值得的花费。"
        topExpense != null ->
            "这七天共记 ${weekTxs.size} 笔，最大一笔是「${topExpense.note.ifBlank { "日常消费" }}」（${Money.formatPlain(topExpense.amountCents)}）。"
        else ->
            "这七天记下了 ${weekTxs.size} 笔收支与 ${weekJournals.size} 条生活记事，步子很轻。"
    }

    return WeeklyZineSummary(
        issueNumber = issue,
        startDate = startDate,
        endDate = anchorDate,
        totalExpenseCents = totalExpense,
        totalIncomeCents = totalIncome,
        totalTxCount = weekTxs.size,
        worthyCount = worthyList.size,
        journalCount = weekJournals.size,
        headline = headline,
        daysDesc = daysAsc.reversed(),
        daysAsc = daysAsc,
    )
}

/**
 * 私人周刊 · 活页小样抽屉（成熟组合核心载体）：
 * - 在不改动 4+1 底部导航的前提下，把过去 7 天账单、五相月色、每日一句与值得花费自动编排为东方宣纸周刊；
 * - 支持在周刊正文内直接标「值得」、行内改备注/写当日一句、软删（触发主壳 Snackbar 撤销）及一键补记；
 * - 密集日期（>3 笔）自动折叠余项，大字号下双行排版零劈字、严守唯一实心朱印赤主 CTA 纪律。
 */
@Composable
fun WeeklyZineSheetContent(
    anchorDate: String,
    allTransactions: List<Transaction>,
    allJournals: List<JournalEntry>,
    allDayMeta: Map<String, Pair<Int, String>>,
    categoriesById: Map<String, Category>,
    accountsById: Map<String, Account>,
    onToggleWorthy: (String) -> Unit,
    onUpdateTransactionNote: (String, String) -> Unit,
    onDeleteTx: (String) -> Unit,
    onSetDayLineForDate: (String, String) -> Unit,
    onQuickAddForWeek: () -> Unit,
    onJumpToDate: (String) -> Unit,
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    val reducedMotion = LocalReducedMotion.current
    val summary = remember(anchorDate, allTransactions, allJournals, allDayMeta) {
        buildWeeklyZineSummary(anchorDate, allTransactions, allJournals, allDayMeta)
    }

    var expandedDates by remember(anchorDate) { mutableStateOf(setOf<String>()) }
    var editingNoteTx by remember { mutableStateOf<Transaction?>(null) }
    var editingLineDay by remember { mutableStateOf<WeeklyZineDay?>(null) }
    var deleteConfirmTx by remember { mutableStateOf<Transaction?>(null) }

    val rangeLabel = "${summary.startDate.takeLast(5).replace('-', '/')} – ${summary.endDate.takeLast(5).replace('-', '/')}"
    val activeDays = remember(summary) {
        summary.daysDesc.filter { it.transactions.isNotEmpty() || it.journals.isNotEmpty() || it.dayLine.isNotBlank() }
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxWidth()
            .background(colors.canvas)
            .navigationBarsPadding(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 40.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        // 1. 刊头报眉 + 唯一实心主操作 + 柔底七日五相月色带
        item(key = "zine-masthead") {
            Column(modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "日拾私人周刊 · 第 ${summary.issueNumber} 期（$rangeLabel）",
                        style = RishiTheme.typography.caption,
                        color = colors.inkSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    Spacer(Modifier.width(8.dp))
                    Surface(
                        shape = RoundedCornerShape(RishiRadius.pill),
                        color = colors.brandWash,
                    ) {
                        Text(
                            text = "活页",
                            style = RishiTheme.typography.caption.copy(fontSize = 10.5.sp, fontWeight = FontWeight.Medium),
                            color = colors.brandInk,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                        )
                    }
                }
                Spacer(Modifier.height(8.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "七日收梢记",
                        style = RishiTheme.typography.pageTitle.copy(fontSize = 26.sp),
                        color = colors.inkPrimary,
                        modifier = Modifier.weight(1f),
                    )
                    Button(
                        onClick = {
                            haptics.perform(RishiHapticTier.KEY_TAP)
                            onQuickAddForWeek()
                        },
                        shape = RoundedCornerShape(RishiRadius.pill),
                        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = colors.brandAccent,
                            contentColor = colors.brandOnAccent,
                        ),
                    ) {
                        Text("+ 补记一笔", style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.SemiBold), maxLines = 1)
                    }
                }

                Spacer(Modifier.height(14.dp))

                // 柔底圆角七日五相月色晴雨带（未记录态渲染虚环，达标 48dp 触控高度）
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(RishiRadius.tile),
                    color = colors.surface,
                    border = BorderStroke(RishiStroke.hairline, colors.outlineSubtle),
                ) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 4.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    summary.daysAsc.forEach { d ->
                        val active = d.mood >= 4 || (d.date == anchorDate && d.mood > 0)
                        val moodDesc = LunarCalendarHelper.moodLabel(d.mood) ?: "未记录"
                        Column(
                            modifier = Modifier
                                .weight(1f)
                                .heightIn(min = 50.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .background(if (d.date == anchorDate) colors.brandWash else androidx.compose.ui.graphics.Color.Transparent)
                                .clickable {
                                    haptics.perform(RishiHapticTier.KEY_TAP)
                                    onJumpToDate(d.date)
                                }
                                .semantics {
                                    contentDescription = "${d.date} 周${d.shortWeekday} 心情：$moodDesc"
                                }
                                .padding(vertical = 6.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically),
                        ) {
                            MoonPhaseIcon(
                                phase = d.mood.coerceIn(0, 5),
                                active = active,
                                size = 16.dp,
                            )
                            Text(
                                text = d.shortWeekday,
                                style = RishiTheme.typography.caption.copy(
                                    fontSize = 10.5.sp,
                                    fontWeight = if (d.date == anchorDate) FontWeight.Medium else FontWeight.Normal,
                                ),
                                color = if (d.date == anchorDate) colors.brandInk else colors.inkSecondary,
                            )
                        }
                    }
                }
                }
            }
        }

        // 2. 编者按 + 3 列等宽指标卡（去左侧粗竖条，改用现代胶囊徽标）
        item(key = "zine-lead") {
            RishiCard(
                modifier = Modifier.fillMaxWidth(),
                contentPadding = PaddingValues(16.dp),
            ) {
                Surface(
                    shape = RoundedCornerShape(RishiRadius.pill),
                    color = colors.brandWash,
                ) {
                    Text(
                        text = "本期编者按",
                        style = RishiTheme.typography.caption.copy(fontSize = 11.sp, fontWeight = FontWeight.SemiBold),
                        color = colors.brandInk,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                    )
                }
                Spacer(Modifier.height(8.dp))
                Text(
                    text = summary.headline,
                    style = RishiTheme.typography.editorialQuote,
                    color = colors.inkPrimary,
                )
                Spacer(Modifier.height(10.dp))
                RishiHairlineDivider()
                Spacer(Modifier.height(10.dp))
                Row(modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text("本期支出", style = RishiTheme.typography.caption, color = colors.inkTertiary, maxLines = 1)
                        Spacer(Modifier.height(2.dp))
                        DualWeightAmount(
                            cents = summary.totalExpenseCents,
                            color = colors.inkPrimary,
                            integerFontSize = 14.5.sp,
                        )
                    }
                    Column(modifier = Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text("收入/退款", style = RishiTheme.typography.caption, color = colors.inkTertiary, maxLines = 1)
                        Spacer(Modifier.height(2.dp))
                        DualWeightAmount(
                            cents = summary.totalIncomeCents,
                            showPlusSign = summary.totalIncomeCents > 0L,
                            color = if (summary.totalIncomeCents > 0L) colors.semanticIncome else colors.inkPrimary,
                            integerFontSize = 14.5.sp,
                        )
                    }
                    ZineKpiCol(
                        label = "值得花费",
                        valueText = "${summary.worthyCount} 处",
                        valueColor = colors.brandInk,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }

        // 3. 流光七日折栏（账与事同轴 + 密集日期 >3 笔自动折叠）
        if (activeDays.isEmpty()) {
            item(key = "zine-empty") {
                RishiEmptyState(
                    icon = RishiIcons.TimelineBook,
                    title = "这七天还是素纸一页",
                    subtitle = "点上方「+ 补记一笔」，每笔账和一句话都会自动排入本期活页周刊。",
                )
            }
        } else {
            items(activeDays, key = { "zine-day-${it.date}" }) { day ->
                val isExpanded = day.date in expandedDates
                val visibleTxs = if (isExpanded) day.transactions else day.transactions.take(3)
                val hiddenCount = (day.transactions.size - visibleTxs.size).coerceAtLeast(0)

                Column(modifier = Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = DateUtils.formatChineseMonthDay(day.date),
                            style = RishiTheme.typography.editorialTitle.copy(fontSize = 15.sp, lineHeight = 20.sp),
                            color = colors.inkPrimary,
                        )
                        Text(
                            text = if (day.expenseCents > 0L) "${day.transactions.size} 笔 · 支出 ${Money.formatPlain(day.expenseCents)}" else "${day.transactions.size} 笔",
                            style = RishiTheme.typography.numericMeta,
                            color = colors.inkSecondary,
                        )
                    }

                    // 当日一句话（可直接点击改写/补写）
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(RishiRadius.control))
                            .background(colors.surfaceTinted.copy(alpha = 0.6f))
                            .clickable {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                editingLineDay = day
                            }
                            .padding(horizontal = 10.dp, vertical = 7.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = if (day.dayLine.isNotBlank()) "「${day.dayLine}」" else "＋ 给这一天补一句旁批…",
                            style = RishiTheme.typography.editorialQuote.copy(fontSize = 12.5.sp, lineHeight = 18.sp),
                            color = if (day.dayLine.isNotBlank()) colors.inkSecondary else colors.inkTertiary,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                        Spacer(Modifier.width(8.dp))
                        Text(
                            text = if (day.dayLine.isNotBlank()) "改写" else "补记",
                            style = RishiTheme.typography.caption,
                            color = colors.brandInk,
                        )
                    }

                    if (day.transactions.isNotEmpty() || day.journals.isNotEmpty()) {
                        RishiGroupedCard(
                            modifier = Modifier.animateContentSize(RishiMotion.gentle(reducedMotion)),
                        ) {
                            visibleTxs.forEachIndexed { idx, tx ->
                                if (idx > 0) RishiHairlineDivider(insetStart = 52.dp)
                                ZineTransactionRow(
                                    tx = tx,
                                    category = categoriesById[tx.categoryId],
                                    accountName = accountsById[tx.accountId]?.name ?: "账户",
                                    targetAccountName = tx.targetAccountId?.let { accountsById[it]?.name },
                                    onToggleWorthy = {
                                        haptics.perform(RishiHapticTier.KEY_TAP)
                                        onToggleWorthy(tx.id)
                                    },
                                    onEditNote = {
                                        haptics.perform(RishiHapticTier.KEY_TAP)
                                        editingNoteTx = tx
                                    },
                                    onDelete = {
                                        haptics.perform(RishiHapticTier.KEY_TAP)
                                        deleteConfirmTx = tx
                                    },
                                )
                            }
                            if (hiddenCount > 0) {
                                RishiHairlineDivider()
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .heightIn(min = 40.dp)
                                        .clickable {
                                            haptics.perform(RishiHapticTier.KEY_TAP)
                                            expandedDates = expandedDates + day.date
                                        }
                                        .padding(vertical = 8.dp),
                                    horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterHorizontally),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        text = "展开当日其余 $hiddenCount 笔",
                                        style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.SemiBold),
                                        color = colors.brandInk,
                                    )
                                    Icon(RishiIcons.ChevronDown, contentDescription = null, tint = colors.brandInk, modifier = Modifier.size(14.dp))
                                }
                            } else if (isExpanded && day.transactions.size > 3) {
                                RishiHairlineDivider()
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .heightIn(min = 40.dp)
                                        .clickable {
                                            haptics.perform(RishiHapticTier.KEY_TAP)
                                            expandedDates = expandedDates - day.date
                                        }
                                        .padding(vertical = 8.dp),
                                    horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterHorizontally),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        text = "收起多余条目",
                                        style = RishiTheme.typography.caption,
                                        color = colors.inkSecondary,
                                    )
                                    Icon(RishiIcons.ChevronUp, contentDescription = null, tint = colors.inkSecondary, modifier = Modifier.size(14.dp))
                                }
                            }
                            // 当日生活记事并入同一张宣纸活页卡，减少碎片感
                            day.journals.forEachIndexed { jIdx, j ->
                                if (day.transactions.isNotEmpty() || jIdx > 0) RishiHairlineDivider(insetStart = 14.dp)
                                Column(modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp)) {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        Icon(RishiIcons.Journal, contentDescription = null, tint = colors.toneGold, modifier = Modifier.size(14.dp))
                                        Text(
                                            text = j.title.ifBlank { "生活记事" },
                                            style = RishiTheme.typography.itemTitle.copy(fontSize = 13.5.sp),
                                            color = colors.inkPrimary,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                    }
                                    if (j.body.isNotBlank()) {
                                        Spacer(Modifier.height(3.dp))
                                        Text(
                                            text = j.body,
                                            style = RishiTheme.typography.editorialQuote.copy(fontSize = 12.5.sp, lineHeight = 18.sp),
                                            color = colors.inkSecondary,
                                            maxLines = 3,
                                            overflow = TextOverflow.Ellipsis,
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

    // 行内快速改备注弹窗
    editingNoteTx?.let { target ->
        var noteInput by remember(target.id) { mutableStateOf(target.note) }
        RishiDialogShell(
            title = "修改周刊账目备注",
            subtitle = "${target.date} · ${Money.formatSigned(target.amountCents, target.type)}",
            scrollableContent = true,
            onDismiss = { editingNoteTx = null },
            confirmButton = {
                Button(
                    enabled = noteInput.trim().isNotEmpty(),
                    onClick = {
                        haptics.perform(RishiHapticTier.COMMIT)
                        onUpdateTransactionNote(target.id, noteInput)
                        editingNoteTx = null
                    },
                    shape = RoundedCornerShape(RishiRadius.pill),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                ) { Text("保存") }
            },
            dismissButton = {
                TextButton(onClick = { editingNoteTx = null }) {
                    Text("取消", color = colors.inkSecondary)
                }
            },
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                RishiTextField(
                    value = noteInput,
                    onValueChange = { if (it.length <= 80) noteInput = it },
                    placeholder = "补充这笔账的旁批或说明…",
                    singleLine = false,
                    minLines = 2,
                    minHeight = 68.dp,
                    containerColor = colors.surface,
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = {
                        if (noteInput.trim().isNotEmpty()) {
                            onUpdateTransactionNote(target.id, noteInput)
                            editingNoteTx = null
                        }
                    }),
                )
                Text(
                    text = "${noteInput.length}/80",
                    style = RishiTheme.typography.caption,
                    color = colors.inkTertiary,
                    modifier = Modifier.align(Alignment.End),
                )
            }
        }
    }

    // 改写某日一句话弹窗
    editingLineDay?.let { targetDay ->
        var lineInput by remember(targetDay.date) { mutableStateOf(targetDay.dayLine) }
        RishiDialogShell(
            title = "给这一天写一句话",
            subtitle = DateUtils.formatChineseMonthDay(targetDay.date),
            scrollableContent = true,
            onDismiss = { editingLineDay = null },
            confirmButton = {
                Button(
                    onClick = {
                        haptics.perform(RishiHapticTier.COMMIT)
                        onSetDayLineForDate(targetDay.date, lineInput)
                        editingLineDay = null
                    },
                    shape = RoundedCornerShape(RishiRadius.pill),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                ) { Text("保存") }
            },
            dismissButton = {
                TextButton(onClick = { editingLineDay = null }) {
                    Text("取消", color = colors.inkSecondary)
                }
            },
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                RishiTextField(
                    value = lineInput,
                    onValueChange = { if (it.length <= 80) lineInput = it },
                    placeholder = "记下这天值得留住的一句小事…",
                    singleLine = false,
                    minLines = 2,
                    minHeight = 68.dp,
                    containerColor = colors.surface,
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = {
                        onSetDayLineForDate(targetDay.date, lineInput)
                        editingLineDay = null
                    }),
                )
                Text(
                    text = "${lineInput.length}/80",
                    style = RishiTheme.typography.caption,
                    color = colors.inkTertiary,
                    modifier = Modifier.align(Alignment.End),
                )
            }
        }
    }

    // 删除周刊账目二次确认（防阅读误触，仍支持移入回收站撤销）
    deleteConfirmTx?.let { target ->
        RishiDialogShell(
            title = "移入最近删除？",
            subtitle = "${target.date} · ${Money.formatSigned(target.amountCents, target.type)}",
            onDismiss = { deleteConfirmTx = null },
            confirmButton = {
                Button(
                    onClick = {
                        haptics.perform(RishiHapticTier.WARNING)
                        onDeleteTx(target.id)
                        deleteConfirmTx = null
                    },
                    shape = RoundedCornerShape(RishiRadius.pill),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = colors.semanticDangerSolid,
                        contentColor = colors.onSolidLight,
                    ),
                ) { Text("删除") }
            },
            dismissButton = {
                TextButton(onClick = { deleteConfirmTx = null }) {
                    Text("取消", color = colors.inkSecondary)
                }
            },
        ) {
            Text(
                text = "确定删除「${target.note.ifBlank { "该笔账目" }}」吗？30 天内可在回收站随时恢复。",
                style = RishiTheme.typography.bodyMeta,
                color = colors.inkSecondary,
            )
        }
    }
}

@Composable
private fun ZineKpiCol(
    label: String,
    valueText: String,
    valueColor: androidx.compose.ui.graphics.Color,
    modifier: Modifier = Modifier,
) {
    val colors = RishiTheme.colors
    Column(modifier = modifier, horizontalAlignment = Alignment.CenterHorizontally) {
        Text(label, style = RishiTheme.typography.caption, color = colors.inkTertiary, maxLines = 1)
        Spacer(Modifier.height(2.dp))
        Text(
            text = valueText,
            style = RishiTheme.typography.numericItem.copy(fontSize = 14.sp),
            color = valueColor,
            maxLines = 1,
            softWrap = false,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/**
 * 周刊专用双行流水行：上行「标题 + 等宽金额」（防 1.35x 劈字截断），下行「分类账户时间 + 值得/备注/删除操作组」。
 */
@Composable
private fun ZineTransactionRow(
    tx: Transaction,
    category: Category?,
    accountName: String,
    targetAccountName: String?,
    onToggleWorthy: () -> Unit,
    onEditNote: () -> Unit,
    onDelete: () -> Unit,
) {
    val colors = RishiTheme.colors
    val accDesc = if (tx.type == FlowType.TRANSFER && !targetAccountName.isNullOrBlank()) {
        "$accountName → $targetAccountName"
    } else {
        accountName
    }
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.Top,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        CategoryBadge(
            iconKey = category?.icon,
            colorToken = category?.colorToken,
            size = 30.dp,
            iconSize = 15.dp,
        )
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    modifier = Modifier.weight(1f),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    if (tx.worthy) {
                        Icon(RishiIcons.StarFilled, contentDescription = "值得", tint = colors.brandInk, modifier = Modifier.size(12.dp))
                    }
                    Text(
                        text = tx.note.ifBlank { category?.name ?: "记账" },
                        style = RishiTheme.typography.itemTitle.copy(fontSize = 14.sp),
                        color = colors.inkPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Spacer(Modifier.width(8.dp))
                DualWeightAmount(
                    cents = if (tx.type == FlowType.EXPENSE) -tx.amountCents else tx.amountCents,
                    showPlusSign = tx.type == FlowType.INCOME,
                    color = when (tx.type) {
                        FlowType.INCOME -> colors.semanticIncome
                        FlowType.TRANSFER -> colors.inkSecondary
                        FlowType.EXPENSE -> colors.inkPrimary
                    },
                    integerFontSize = 14.5.sp,
                )
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = "${category?.name ?: "其他"} · $accDesc · ${tx.time}",
                    style = RishiTheme.typography.caption,
                    color = colors.inkTertiary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Spacer(Modifier.width(6.dp))
                Row(
                    horizontalArrangement = Arrangement.spacedBy(2.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    RishiIconButton(
                        icon = if (tx.worthy) RishiIcons.StarFilled else RishiIcons.Star,
                        contentDescription = if (tx.worthy) "取消值得" else "标为值得",
                        onClick = onToggleWorthy,
                        tint = if (tx.worthy) colors.brandInk else colors.inkSecondary,
                        containerColor = if (tx.worthy) colors.brandWash else androidx.compose.ui.graphics.Color.Transparent,
                        iconSize = 14.dp,
                        visualSize = 28.dp,
                        minTouchSize = 36.dp,
                    )
                    RishiIconButton(
                        icon = RishiIcons.Edit,
                        contentDescription = "编辑备注",
                        onClick = onEditNote,
                        tint = colors.inkSecondary,
                        iconSize = 14.dp,
                        visualSize = 28.dp,
                        minTouchSize = 36.dp,
                    )
                    RishiIconButton(
                        icon = RishiIcons.Trash,
                        contentDescription = "删除账目",
                        onClick = onDelete,
                        tint = colors.inkSecondary,
                        iconSize = 14.dp,
                        visualSize = 28.dp,
                        minTouchSize = 36.dp,
                    )
                }
            }
        }
    }
}
