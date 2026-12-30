package dev.rishi.ledger.feature.today

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rishi.ledger.core.database.CloudSyncStatus
import dev.rishi.ledger.core.database.SyncPhase
import dev.rishi.ledger.core.designsystem.components.CategoryBadge
import dev.rishi.ledger.core.designsystem.components.DualWeightAmount
import dev.rishi.ledger.core.designsystem.components.LunarCalendarHelper
import dev.rishi.ledger.core.designsystem.components.MoonMoodSelector
import dev.rishi.ledger.core.designsystem.components.MoonPhaseIcon
import dev.rishi.ledger.core.designsystem.components.RishiCard
import dev.rishi.ledger.core.designsystem.components.RishiDialogShell
import dev.rishi.ledger.core.designsystem.components.RishiGroupedCard
import dev.rishi.ledger.core.designsystem.components.RishiHairlineDivider
import dev.rishi.ledger.core.designsystem.components.RishiPill
import dev.rishi.ledger.core.designsystem.components.RishiTextField
import dev.rishi.ledger.core.designsystem.components.SwipeableTransactionRow
import dev.rishi.ledger.core.designsystem.components.rishiHorizontalPageSwipe
import dev.rishi.ledger.core.designsystem.icons.RishiIcons
import dev.rishi.ledger.core.designsystem.motion.LocalReducedMotion
import dev.rishi.ledger.core.designsystem.motion.LocalRishiHaptics
import dev.rishi.ledger.core.designsystem.motion.RishiHapticTier
import dev.rishi.ledger.core.designsystem.motion.RishiMotion
import dev.rishi.ledger.core.designsystem.theme.RishiRadius
import dev.rishi.ledger.core.designsystem.theme.RishiTheme
import dev.rishi.ledger.core.model.Account
import dev.rishi.ledger.core.model.AutoBookPendingItem
import dev.rishi.ledger.core.model.Category
import dev.rishi.ledger.core.model.CategoryFlow
import dev.rishi.ledger.core.model.DateUtils
import dev.rishi.ledger.core.model.FlowType
import dev.rishi.ledger.core.model.JournalEntry
import dev.rishi.ledger.core.model.Money
import dev.rishi.ledger.core.model.SavingsGoal
import dev.rishi.ledger.core.model.SolarTermsAndQuotes
import dev.rishi.ledger.core.model.Transaction
import dev.rishi.ledger.core.parser.DueRecurringRule
import java.time.YearMonth
import kotlin.math.roundToInt

/**
 * 今日页（「先纸后卡 · 东方纸韵」重构版）：
 * - 纸面直排大号 Newsreader 日期 + 思源宋体星期 + 离线农历/节气 + 极简箭头/主题切标；
 * - 五相月色心情选择器 + 纸面虚线下划线「给这一天写一句话」；
 * - 签名级 2dp 朱印赤眉微浮随手记条（直达速记/一段话/拍小票/写记事）；
 * - 极简 58dp 待确认入账条（告别 25% 屏高粉红/泥褐大块）；
 * - 同日账单合并进单一宣纸分组卡（RishiGroupedCard + 0.5dp 细线）；
 * - 无框细线「本月预算（冷静进度色 + 日期进度刻度 mark + 前 2 分类预算）、7 日墨痕柱图、攒钱速览、今日一句、近期每日明细」。
 */
@Composable
fun TodayScreen(
    selectedDate: String,
    dayMood: Int,
    dayLine: String,
    monthlyBudgetCents: Long,
    monthExpenseCents: Long,
    monthIncomeCents: Long,
    todayTransactions: List<Transaction>,
    todayJournals: List<JournalEntry>,
    allTransactions: List<Transaction>,
    categoriesById: Map<String, Category>,
    accountsById: Map<String, Account>,
    savingsGoals: List<SavingsGoal>,
    pendingAutoBook: List<AutoBookPendingItem>,
    dueRecurring: List<DueRecurringRule>,
    syncStatus: CloudSyncStatus,
    listState: LazyListState = rememberLazyListState(),
    onPrevDay: () -> Unit,
    onNextDay: () -> Unit,
    onResetToday: () -> Unit,
    onSelectDate: (String) -> Unit,
    onSetDayMood: (Int) -> Unit,
    onSetDayLine: (String) -> Unit,
    onToggleTheme: () -> Unit,
    onOpenSearch: () -> Unit,
    onOpenSavings: () -> Unit,
    onOpenQuickAdd: () -> Unit,
    onOpenQuickAddWithSample: (String) -> Unit,
    onOpenQuickAddReceipt: () -> Unit,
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
    contentBottomPadding: PaddingValues = PaddingValues(bottom = 112.dp),
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    val reducedMotion = LocalReducedMotion.current
    val todayIso = remember { DateUtils.todayIso() }
    val isToday = selectedDate == todayIso

    val ymStr = DateUtils.yearMonthOf(selectedDate)
    val ym = remember(ymStr) { runCatching { YearMonth.parse(ymStr) }.getOrDefault(YearMonth.now()) }
    val todayLocal = remember(todayIso) { DateUtils.toLocalDate(todayIso) }
    val daysInMonth = ym.lengthOfMonth()
    val isCurrentMonth = ymStr == DateUtils.yearMonthOf(todayIso)
    val daysPassed = when {
        isCurrentMonth && todayLocal != null -> todayLocal.dayOfMonth
        ymStr < DateUtils.yearMonthOf(todayIso) -> daysInMonth
        else -> 0
    }
    val daysLeft = (daysInMonth - daysPassed).coerceAtLeast(0)
    val paceRatio = if (daysInMonth > 0 && daysPassed > 0) (daysPassed.toFloat() / daysInMonth.toFloat()).coerceIn(0f, 1f) else null

    val remainingBudget = monthlyBudgetCents - monthExpenseCents
    val rawBudgetRatio = if (monthlyBudgetCents > 0L) (monthExpenseCents.toFloat() / monthlyBudgetCents.toFloat()).coerceIn(0f, 1f) else 0f
    val overBudget = monthlyBudgetCents > 0L && monthExpenseCents > monthlyBudgetCents
    val animatedRatio by animateFloatAsState(
        targetValue = rawBudgetRatio,
        animationSpec = RishiMotion.gentle(reducedMotion),
        label = "TodayBudgetProgress",
    )
    // 修正语义：预算 <75% 使用平静青苔墨灰，75–99% 暖琥珀，>=100% 才亮警示红
    val budgetBarColor = when {
        overBudget -> colors.semanticDanger
        rawBudgetRatio >= 0.75f -> colors.semanticWarning
        else -> colors.progressCalm
    }

    val todayExpense = remember(todayTransactions) {
        Money.safeSumCents(todayTransactions.filter { it.type == FlowType.EXPENSE }.map { it.amountCents })
    }
    val todayIncome = remember(todayTransactions) {
        Money.safeSumCents(todayTransactions.filter { it.type == FlowType.INCOME }.map { it.amountCents })
    }

    val weekDays = remember(selectedDate, allTransactions) {
        (6L downTo 0L).map { back ->
            val d = DateUtils.addDays(selectedDate, -back)
            val exp = Money.safeSumCents(
                allTransactions.filter { !it.isDeleted && it.type == FlowType.EXPENSE && it.date == d }.map { it.amountCents }
            )
            d to exp
        }
    }

    val categoryBudgets = remember(categoriesById, allTransactions, ymStr) {
        categoriesById.values
            .filter { !it.isDeleted && it.flow == CategoryFlow.EXPENSE && (it.monthlyBudgetCents ?: 0L) > 0L }
            .map { cat ->
                val used = Money.safeSumCents(
                    allTransactions.filter { !it.isDeleted && it.type == FlowType.EXPENSE && it.categoryId == cat.id && it.date.startsWith(ymStr) }.map { it.amountCents }
                )
                Triple(cat, used, cat.monthlyBudgetCents ?: 1L)
            }
            .sortedByDescending { it.second.toDouble() / it.third.toDouble() }
            .take(2)
    }

    val recentDays = remember(selectedDate, allTransactions) {
        val prevDates = allTransactions.asSequence()
            .filter { !it.isDeleted && it.date < selectedDate }
            .groupBy { it.date }
            .toSortedMap(compareByDescending { it })
            .entries
            .take(5)
            .map { (d, list) ->
                val exp = Money.safeSumCents(list.filter { it.type == FlowType.EXPENSE }.map { it.amountCents })
                val inc = Money.safeSumCents(list.filter { it.type == FlowType.INCOME }.map { it.amountCents })
                val firstNote = list.firstOrNull()?.note.orEmpty()
                RecentDaySummary(date = d, count = list.size, expenseCents = exp, incomeCents = inc, preview = firstNote)
            }
        prevDates
    }

    var quoteOffset by remember(selectedDate) { mutableIntStateOf(0) }
    var editingDayLine by remember { mutableStateOf(false) }

    val (lunarText, solarTermText) = remember(selectedDate) { LunarCalendarHelper.lunarAndTerm(selectedDate) }
    val dayNumber = selectedDate.takeLast(2).trimStart('0').ifEmpty { selectedDate.takeLast(2) }

    LazyColumn(
        state = listState,
        modifier = Modifier
            .fillMaxSize()
            .background(colors.canvas)
            .rishiHorizontalPageSwipe(onPrev = onPrevDay, onNext = onNextDay),
        contentPadding = PaddingValues(
            start = 16.dp,
            end = 16.dp,
            top = 8.dp,
            bottom = contentBottomPadding.calculateBottomPadding() + 18.dp,
        ),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        // 第 1 层：无框东方纸韵日期头（大号衬线日期 + 农历节气 + 极简无底箭头/搜索/切主题 + 五相月色 + 虚线手写行）
        item(key = "today-paper-head") {
            Column(modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.Top,
                ) {
                    AnimatedContent(
                        targetState = selectedDate,
                        transitionSpec = {
                            if (reducedMotion) {
                                fadeIn() togetherWith fadeOut()
                            } else {
                                val dir = if (targetState > initialState) 1 else -1
                                (slideInHorizontally { it / 6 * dir } + fadeIn()) togetherWith
                                    (slideOutHorizontally { -it / 6 * dir } + fadeOut())
                            }
                        },
                        label = "TodayDateSlide",
                        modifier = Modifier.weight(1f),
                    ) { d ->
                        val num = d.takeLast(2).trimStart('0').ifEmpty { d.takeLast(2) }
                        val (lunar, term) = LunarCalendarHelper.lunarAndTerm(d)
                        val wk = SolarTermsAndQuotes.longChineseWeekday(d)
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                text = num,
                                style = RishiTheme.typography.heroDateNumber,
                                color = colors.brandInk,
                                maxLines = 1,
                                softWrap = false,
                                modifier = Modifier.padding(end = 10.dp),
                            )
                            Column {
                                Text(
                                    text = wk,
                                    style = RishiTheme.typography.editorialTitle.copy(fontSize = 18.sp),
                                    color = colors.inkPrimary,
                                    maxLines = 1,
                                )
                                Spacer(Modifier.height(1.dp))
                                Text(
                                    text = DateUtils.formatChineseYearMonth(DateUtils.yearMonthOf(d)),
                                    style = RishiTheme.typography.caption,
                                    color = colors.inkSecondary,
                                    maxLines = 1,
                                )
                            }
                        }
                    }

                    // 右侧极简无底工具组
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (!isToday) {
                            RishiPill(
                                text = "今天",
                                selected = true,
                                onClick = {
                                    haptics.perform(RishiHapticTier.KEY_TAP)
                                    onResetToday()
                                },
                                modifier = Modifier.padding(end = 2.dp),
                            )
                        }
                        Box(
                            modifier = Modifier
                                .size(30.dp)
                                .clip(CircleShape)
                                .clickable {
                                    haptics.perform(RishiHapticTier.KEY_TAP)
                                    onPrevDay()
                                },
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(RishiIcons.Back, contentDescription = "前一天", tint = colors.inkSecondary, modifier = Modifier.size(16.dp))
                        }
                        Box(
                            modifier = Modifier
                                .size(30.dp)
                                .clip(CircleShape)
                                .clickable {
                                    haptics.perform(RishiHapticTier.KEY_TAP)
                                    onNextDay()
                                },
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(RishiIcons.ChevronRight, contentDescription = "后一天", tint = colors.inkSecondary, modifier = Modifier.size(16.dp))
                        }
                        Box(
                            modifier = Modifier
                                .size(30.dp)
                                .clip(CircleShape)
                                .clickable {
                                    haptics.perform(RishiHapticTier.KEY_TAP)
                                    onOpenSearch()
                                },
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(RishiIcons.Search, contentDescription = "搜索", tint = colors.inkSecondary, modifier = Modifier.size(17.dp))
                        }
                        Box(
                            modifier = Modifier
                                .size(30.dp)
                                .clip(CircleShape)
                                .clickable {
                                    haptics.perform(RishiHapticTier.KEY_TAP)
                                    onToggleTheme()
                                },
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                if (colors.isDark) RishiIcons.Sun else RishiIcons.Moon,
                                contentDescription = if (colors.isDark) "切到宣纸浅色" else "切到暖炭深色",
                                tint = colors.inkSecondary,
                                modifier = Modifier.size(16.dp),
                            )
                        }
                    }
                }

                // 独立全宽农历与节气行（即使 1.35x 极端字号也绝不截断）
                if (lunarText.isNotBlank() || !solarTermText.isNullOrBlank() || syncStatus.phase != SyncPhase.IDLE) {
                    Spacer(Modifier.height(2.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        if (lunarText.isNotBlank()) {
                            Text(
                                text = lunarText,
                                style = RishiTheme.typography.caption,
                                color = colors.inkSecondary,
                                maxLines = 1,
                            )
                        }
                        if (!solarTermText.isNullOrBlank()) {
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(4.dp))
                                    .background(colors.brandWash)
                                    .padding(horizontal = 5.dp, vertical = 1.dp),
                            ) {
                                Text(solarTermText, style = RishiTheme.typography.caption, color = colors.brandInk, maxLines = 1)
                            }
                        }
                        if (syncStatus.phase != SyncPhase.IDLE) {
                            val dotColor = when (syncStatus.phase) {
                                SyncPhase.SYNCING -> colors.brandInk
                                SyncPhase.OFFLINE -> colors.semanticWarning
                                SyncPhase.ERROR -> colors.semanticDanger
                                SyncPhase.IDLE -> colors.semanticIncome
                            }
                            Box(modifier = Modifier.size(6.dp).clip(CircleShape).background(dotColor))
                        }
                    }
                }

                Spacer(Modifier.height(6.dp))

                // 纸面虚线下划线「给这一天写一句话」（独立占满整行）
                val lineDashColor = colors.outlineStrong.copy(alpha = 0.65f)
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(4.dp))
                        .clickable {
                            haptics.perform(RishiHapticTier.KEY_TAP)
                            editingDayLine = true
                        }
                        .padding(vertical = 3.dp, horizontal = 1.dp),
                ) {
                    Text(
                        text = dayLine.ifBlank { "给这一天写一句话" },
                        style = RishiTheme.typography.editorialQuote.copy(fontSize = 13.sp, lineHeight = 18.sp),
                        color = if (dayLine.isNotBlank()) colors.inkPrimary else colors.inkTertiary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Spacer(Modifier.height(3.dp))
                    Canvas(modifier = Modifier.fillMaxWidth().height(1.dp)) {
                        drawLine(
                            color = lineDashColor,
                            start = Offset(0f, 0f),
                            end = Offset(size.width, 0f),
                            strokeWidth = 1.2f,
                            pathEffect = PathEffect.dashPathEffect(floatArrayOf(6f, 5f), 0f),
                        )
                    }
                }

                Spacer(Modifier.height(4.dp))

                // 独立五相月色心情行（带「很糟 / 很好」语义端标）
                MoonMoodSelector(
                    selectedMood = dayMood,
                    onSelectMood = onSetDayMood,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }

        // 第 2 层：签名级「随手记」微浮焦卡（#FFFFFF 浮层 + 顶部 2dp 朱印赤细眉，直达文字/键盘/拍小票/记事）
        item(key = "today-composer") {
            val shape = RoundedCornerShape(RishiRadius.card)
            RishiCard(
                modifier = Modifier.fillMaxWidth(),
                shape = shape,
                containerColor = colors.surfaceElevated,
                elevated = true,
                contentPadding = PaddingValues(0.dp),
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(2.dp)
                        .background(
                            Brush.horizontalGradient(
                                listOf(colors.brandPrimary, colors.brandPrimary.copy(alpha = 0.65f))
                            )
                        ),
                )
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable {
                            haptics.perform(RishiHapticTier.KEY_TAP)
                            onOpenQuickAddWithSample("")
                        }
                        .padding(start = 14.dp, end = 8.dp, top = 11.dp, bottom = 11.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text(
                        text = if (isToday) "记一笔或写一句…" else "补记${dayNumber}日的账或事…",
                        style = RishiTheme.typography.bodyMeta.copy(fontSize = 13.5.sp),
                        color = colors.inkTertiary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    ComposerQuickIconButton(RishiIcons.Keyboard, "数字速记", colors.brandInk) {
                        haptics.perform(RishiHapticTier.KEY_TAP)
                        onOpenQuickAdd()
                    }
                    ComposerQuickIconButton(RishiIcons.Camera, "拍小票", colors.inkSecondary) {
                        haptics.perform(RishiHapticTier.KEY_TAP)
                        onOpenQuickAddReceipt()
                    }
                    ComposerQuickIconButton(RishiIcons.Journal, "写记事", colors.inkSecondary) {
                        haptics.perform(RishiHapticTier.KEY_TAP)
                        onOpenQuickAddJournal()
                    }
                }
            }
        }

        // 第 3 层：极简紧凑「待确认入账」条（告别 25% 屏高粉红/泥褐大块）
        if (pendingAutoBook.isNotEmpty() || dueRecurring.isNotEmpty()) {
            item(key = "today-inbox") {
                RishiGroupedCard {
                    dueRecurring.take(3).forEachIndexed { idx, due ->
                        if (idx > 0) RishiHairlineDivider(insetStart = 14.dp)
                        CompactPendingRow(
                            badge = "固定",
                            title = due.rule.title,
                            meta = "${Money.formatPlain(due.rule.amountCents)} · ${due.dates.size}期",
                            onSkip = {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                onSkipRecurring(due)
                            },
                            onAccept = {
                                haptics.perform(RishiHapticTier.COMMIT)
                                onPostRecurring(due)
                            },
                        )
                    }
                    pendingAutoBook.take(3).forEachIndexed { idx, item ->
                        if (idx > 0 || dueRecurring.isNotEmpty()) RishiHairlineDivider(insetStart = 14.dp)
                        CompactPendingRow(
                            badge = "自动",
                            title = item.rawSummary.ifBlank { item.merchant },
                            meta = "${Money.formatSigned(item.amountCents, item.type)} · ${item.accountName}",
                            onSkip = {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                onDismissAutoBook(item)
                            },
                            onAccept = {
                                haptics.perform(RishiHapticTier.COMMIT)
                                onAcceptAutoBook(item)
                            },
                        )
                    }
                }
            }
        }

        // 第 4 层：合并纸页「今日账单 & 记事」（告别单条独立白砖）
        if (todayTransactions.isEmpty() && todayJournals.isEmpty()) {
            item(key = "today-empty") {
                RishiCard(modifier = Modifier.fillMaxWidth(), contentPadding = PaddingValues(16.dp)) {
                    Text(
                        text = if (isToday) "这一页还空着" else "这一天没有记账",
                        style = RishiTheme.typography.editorialTitle.copy(fontSize = 16.sp),
                        color = colors.inkPrimary,
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = "点下方一句试试快速入账，或直接点上方随手记：",
                        style = RishiTheme.typography.bodyMeta,
                        color = colors.inkSecondary,
                    )
                    Spacer(Modifier.height(10.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf("午饭 24 微信", "咖啡 18", "地铁 4").forEach { sample ->
                            RishiPill(text = sample) {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                onOpenQuickAddWithSample(sample)
                            }
                        }
                    }
                }
            }
        } else {
            if (todayTransactions.isNotEmpty()) {
                item(key = "today-tx-group") {
                    RishiGroupedCard(
                        header = {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Text(
                                        text = if (isToday) "今日的账" else "${DateUtils.formatChineseMonthDay(selectedDate).substringBefore(" · ")}的账",
                                        style = RishiTheme.typography.sectionEyebrow.copy(fontWeight = FontWeight.SemiBold),
                                        color = colors.inkPrimary,
                                    )
                                    Text(
                                        text = "${todayTransactions.size} 笔",
                                        style = RishiTheme.typography.caption,
                                        color = colors.inkTertiary,
                                    )
                                }
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                    if (todayIncome > 0L) {
                                        Text(
                                            text = "+${Money.formatPlain(todayIncome)}",
                                            style = RishiTheme.typography.numericMeta.copy(fontWeight = FontWeight.SemiBold),
                                            color = colors.semanticIncome,
                                            maxLines = 1,
                                        )
                                    }
                                    if (todayExpense > 0L) {
                                        Text(
                                            text = Money.formatPlain(todayExpense),
                                            style = RishiTheme.typography.numericMeta.copy(fontWeight = FontWeight.SemiBold),
                                            color = colors.inkPrimary,
                                            maxLines = 1,
                                        )
                                    } else if (todayIncome == 0L) {
                                        Text("内部划转", style = RishiTheme.typography.caption, color = colors.inkTertiary)
                                    }
                                }
                            }
                        },
                    ) {
                        todayTransactions.forEachIndexed { idx, tx ->
                            if (idx > 0) RishiHairlineDivider(insetStart = 59.dp)
                            val cat = categoriesById[tx.categoryId]
                            val acc = accountsById[tx.accountId]
                            val targetAcc = tx.targetAccountId?.let { accountsById[it]?.name }
                            SwipeableTransactionRow(
                                tx = tx,
                                category = cat,
                                accountName = acc?.name ?: "默认账户",
                                targetAccountName = targetAcc,
                                grouped = true,
                                onEdit = { onEditTx(tx) },
                                onToggleWorthy = { onToggleWorthy(tx.id) },
                                onDelete = { onDeleteTx(tx.id) },
                            )
                        }
                    }
                }
            }

            if (todayJournals.isNotEmpty()) {
                item(key = "today-journal-group") {
                    RishiGroupedCard(
                        header = {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    text = "记事",
                                    style = RishiTheme.typography.sectionEyebrow.copy(fontWeight = FontWeight.SemiBold),
                                    color = colors.inkPrimary,
                                )
                                Text("${todayJournals.size} 条", style = RishiTheme.typography.caption, color = colors.inkTertiary)
                            }
                        },
                    ) {
                        todayJournals.forEachIndexed { idx, j ->
                            if (idx > 0) RishiHairlineDivider(insetStart = 14.dp)
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { onEditJournal(j) }
                                    .padding(horizontal = 14.dp, vertical = 12.dp),
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        text = j.title.ifBlank { "今日记事" },
                                        style = RishiTheme.typography.editorialTitle.copy(fontSize = 15.sp, lineHeight = 20.sp),
                                        color = colors.inkPrimary,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f),
                                    )
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        val phase = LunarCalendarHelper.moodPhaseFromText(j.mood)
                                        if (phase > 0) {
                                            MoonPhaseIcon(phase = phase, active = j.highlight, size = 14.dp)
                                        }
                                        j.mood?.let {
                                            Text(it, style = RishiTheme.typography.caption, color = if (j.highlight) colors.brandInk else colors.inkTertiary)
                                        }
                                        Icon(RishiIcons.ChevronRight, contentDescription = "编辑记事", tint = colors.inkTertiary.copy(alpha = 0.65f), modifier = Modifier.size(14.dp))
                                    }
                                }
                                if (j.body.isNotBlank()) {
                                    Spacer(Modifier.height(4.dp))
                                    Text(
                                        text = j.body,
                                        style = RishiTheme.typography.editorialQuote.copy(fontSize = 13.sp, lineHeight = 20.sp),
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

        // 第 5 层：无框宣纸直排分区（「本月预算」→「最近七天」→「攒钱罐速览」→「今日一句」→「近期每日明细」）
        item(key = "today-budget-flat") {
            Column(modifier = Modifier.fillMaxWidth().padding(top = 6.dp)) {
                RishiHairlineDivider()
                Spacer(Modifier.height(14.dp))
                val mLabel = "${ym.monthValue}月"
                val usedPct = if (monthlyBudgetCents > 0L) ((monthExpenseCents * 100.0) / monthlyBudgetCents).roundToInt() else 0
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = if (overBudget) "${mLabel}超支" else "${mLabel}还能花",
                        style = RishiTheme.typography.sectionEyebrow,
                        color = if (overBudget) colors.semanticDanger else colors.inkSecondary,
                    )
                    Text(
                        text = "已用 $usedPct% · 预算 ${Money.formatPlain(monthlyBudgetCents)}",
                        style = RishiTheme.typography.numericMeta.copy(fontSize = 11.5.sp),
                        color = colors.inkTertiary,
                    )
                }
                Spacer(Modifier.height(6.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.Bottom,
                ) {
                    DualWeightAmount(
                        cents = if (overBudget) -remainingBudget else remainingBudget,
                        color = if (overBudget) colors.semanticDanger else colors.inkPrimary,
                        integerFontSize = 26.sp,
                        integerWeight = FontWeight.SemiBold,
                    )
                    val dailyTip = when {
                        monthlyBudgetCents <= 0L -> "未设预算"
                        overBudget && daysLeft > 0 -> "还剩 ${daysLeft} 天"
                        daysLeft > 0 -> "剩 ${daysLeft} 天 · 约 ${Money.formatPlain((remainingBudget / daysLeft).coerceAtLeast(0L))}/天"
                        else -> "已支出 ${Money.formatPlain(monthExpenseCents)}"
                    }
                    Text(
                        text = dailyTip,
                        style = RishiTheme.typography.caption,
                        color = colors.inkSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Spacer(Modifier.height(10.dp))
                // 进度条 + 按日期进度刻度竖标（pace mark）
                Box(modifier = Modifier.fillMaxWidth().height(10.dp), contentAlignment = Alignment.CenterStart) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(4.dp)
                            .clip(RoundedCornerShape(999.dp))
                            .background(colors.surfaceTinted),
                    ) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth(animatedRatio)
                                .height(4.dp)
                                .clip(RoundedCornerShape(999.dp))
                                .background(budgetBarColor),
                        )
                    }
                    if (!overBudget && paceRatio != null && paceRatio in 0.02f..0.98f) {
                        Canvas(modifier = Modifier.fillMaxWidth().height(10.dp)) {
                            val mx = size.width * paceRatio
                            drawLine(
                                color = colors.inkPrimary.copy(alpha = 0.55f),
                                start = Offset(mx, 0f),
                                end = Offset(mx, size.height),
                                strokeWidth = 2.5f,
                            )
                        }
                    }
                }
                if (categoryBudgets.isNotEmpty()) {
                    Spacer(Modifier.height(12.dp))
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        categoryBudgets.forEach { (cat, used, limit) ->
                            val r = (used.toFloat() / limit.toFloat()).coerceIn(0f, 1f)
                            val catOver = used > limit
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                CategoryBadge(iconKey = cat.icon, colorToken = cat.colorToken, size = 24.dp, iconSize = 13.dp)
                                Column(modifier = Modifier.weight(1f)) {
                                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                        Text(cat.name, style = RishiTheme.typography.caption, color = colors.inkPrimary)
                                        Text(
                                            text = if (catOver) "超 ${Money.formatPlain(used - limit)}" else "${Money.formatPlain(used)} / ${Money.formatPlain(limit)}",
                                            style = RishiTheme.typography.numericMeta.copy(fontSize = 11.sp),
                                            color = if (catOver) colors.semanticDanger else colors.inkTertiary,
                                        )
                                    }
                                    Spacer(Modifier.height(3.dp))
                                    Box(modifier = Modifier.fillMaxWidth().height(3.dp).clip(RoundedCornerShape(999.dp)).background(colors.surfaceTinted)) {
                                        Box(
                                            modifier = Modifier
                                                .fillMaxWidth(r)
                                                .height(3.dp)
                                                .clip(RoundedCornerShape(999.dp))
                                                .background(if (catOver) colors.semanticDanger else colors.categoryColor(cat.colorToken)),
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
                Spacer(Modifier.height(8.dp))
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("本月支出 ${Money.formatPlain(monthExpenseCents)}", style = RishiTheme.typography.caption, color = colors.inkTertiary)
                    Text("本月收入 +${Money.formatPlain(monthIncomeCents)}", style = RishiTheme.typography.caption, color = colors.semanticIncome)
                }
            }
        }

        // 最近七天极简墨痕柱图（直接铺纸面，点任意柱跳到那一天）
        item(key = "today-week-chart") {
            val weekTotal = Money.safeSumCents(weekDays.map { it.second })
            val topCents = (weekDays.maxOfOrNull { it.second } ?: 0L).coerceAtLeast(1L)
            Column(modifier = Modifier.fillMaxWidth().padding(top = 4.dp)) {
                RishiHairlineDivider()
                Spacer(Modifier.height(14.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("最近七天", style = RishiTheme.typography.sectionEyebrow, color = colors.inkSecondary)
                    Text(Money.formatPlain(weekTotal), style = RishiTheme.typography.numericMeta, color = colors.inkPrimary)
                }
                Spacer(Modifier.height(10.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.Bottom,
                ) {
                    weekDays.forEach { (d, exp) ->
                        val isSel = d == selectedDate
                        val ratio = if (exp > 0L) (exp.toFloat() / topCents.toFloat()).coerceIn(0.08f, 1f) else 0f
                        val barDp = if (exp > 0L) (52f * ratio).dp.coerceAtLeast(4.dp) else 3.dp
                        val wkLabel = SolarTermsAndQuotes.longChineseWeekday(d).takeLast(1)
                        Column(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(8.dp))
                                .clickable {
                                    haptics.perform(RishiHapticTier.KEY_TAP)
                                    onSelectDate(d)
                                }
                                .padding(vertical = 4.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.Bottom,
                        ) {
                            Text(
                                text = if (exp > 0L) "${(exp + 50L) / 100L}" else "",
                                style = RishiTheme.typography.numericMeta.copy(fontSize = 10.sp),
                                color = if (isSel) colors.brandInk else colors.inkTertiary,
                                maxLines = 1,
                            )
                            Spacer(Modifier.height(4.dp))
                            Box(
                                modifier = Modifier.height(54.dp),
                                contentAlignment = Alignment.BottomCenter,
                            ) {
                                Box(
                                    modifier = Modifier
                                        .width(12.dp)
                                        .height(barDp)
                                        .clip(RoundedCornerShape(topStart = 4.dp, topEnd = 4.dp, bottomStart = 2.dp, bottomEnd = 2.dp))
                                        .background(
                                            when {
                                                isSel -> colors.brandPrimary
                                                exp > 0L -> colors.inkPrimary.copy(alpha = if (colors.isDark) 0.36f else 0.24f)
                                                else -> colors.outlineSubtle
                                            }
                                        ),
                                )
                            }
                            Spacer(Modifier.height(4.dp))
                            Text(
                                text = wkLabel,
                                style = RishiTheme.typography.caption.copy(
                                    fontWeight = if (isSel) FontWeight.SemiBold else FontWeight.Normal,
                                ),
                                color = if (isSel) colors.brandInk else colors.inkTertiary,
                            )
                        }
                    }
                }
            }
        }

        // 攒钱目标速览（有目标才出现）
        if (savingsGoals.isNotEmpty()) {
            item(key = "today-savings-strip") {
                val activeGoals = savingsGoals.filter { it.boughtAt == null }.take(2)
                if (activeGoals.isNotEmpty()) {
                    Column(modifier = Modifier.fillMaxWidth().padding(top = 2.dp)) {
                        RishiHairlineDivider()
                        Spacer(Modifier.height(14.dp))
                        Row(
                            modifier = Modifier.fillMaxWidth().clickable { onOpenSavings() },
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text("攒钱罐", style = RishiTheme.typography.sectionEyebrow, color = colors.inkSecondary)
                            Text("查看全部", style = RishiTheme.typography.caption, color = colors.brandInk)
                        }
                        Spacer(Modifier.height(8.dp))
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            activeGoals.forEach { goal ->
                                val ratio = if (goal.targetCents > 0L) (goal.currentCents.toFloat() / goal.targetCents.toFloat()).coerceIn(0f, 1f) else 0f
                                Column(modifier = Modifier.fillMaxWidth().clickable { onOpenSavings() }) {
                                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                        Text(goal.name, style = RishiTheme.typography.bodyMeta, color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                                        Text("${Money.formatPlain(goal.currentCents)} / ${Money.formatPlain(goal.targetCents)}", style = RishiTheme.typography.numericMeta.copy(fontSize = 11.5.sp), color = colors.semanticIncome)
                                    }
                                    Spacer(Modifier.height(4.dp))
                                    Box(modifier = Modifier.fillMaxWidth().height(3.dp).clip(RoundedCornerShape(999.dp)).background(colors.surfaceTinted)) {
                                        Box(modifier = Modifier.fillMaxWidth(ratio).height(3.dp).clip(RoundedCornerShape(999.dp)).background(colors.semanticIncome))
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // 今日一句（思源宋体离线温暖语录）
        item(key = "today-daily-quote") {
            val quote = SolarTermsAndQuotes.dailyQuoteOf(selectedDate, quoteOffset)
            Column(modifier = Modifier.fillMaxWidth().padding(top = 2.dp)) {
                RishiHairlineDivider()
                Spacer(Modifier.height(14.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("今日一句", style = RishiTheme.typography.sectionEyebrow, color = colors.inkSecondary)
                    Text(
                        text = "换一句",
                        style = RishiTheme.typography.caption,
                        color = colors.brandInk,
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .clickable {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                quoteOffset += 1
                            }
                            .padding(horizontal = 6.dp, vertical = 2.dp),
                    )
                }
                Spacer(Modifier.height(6.dp))
                Text(
                    text = quote,
                    style = RishiTheme.typography.editorialQuote,
                    color = colors.inkPrimary,
                )
            }
        }

        // 近期每日明细（紧凑直达对应日期）
        if (recentDays.isNotEmpty()) {
            item(key = "today-recent-days") {
                Column(modifier = Modifier.fillMaxWidth().padding(top = 2.dp)) {
                    RishiHairlineDivider()
                    Spacer(Modifier.height(14.dp))
                    Text("近期每日明细", style = RishiTheme.typography.sectionEyebrow, color = colors.inkSecondary)
                    Spacer(Modifier.height(8.dp))
                    RishiGroupedCard {
                        recentDays.forEachIndexed { idx, row ->
                            if (idx > 0) RishiHairlineDivider(insetStart = 14.dp)
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable {
                                        haptics.perform(RishiHapticTier.KEY_TAP)
                                        onSelectDate(row.date)
                                    }
                                    .padding(horizontal = 14.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.width(56.dp)) {
                                    Text(
                                        text = row.date.takeLast(5).replace("-", "/"),
                                        style = RishiTheme.typography.numericMeta.copy(fontWeight = FontWeight.SemiBold),
                                        color = colors.inkPrimary,
                                    )
                                    Text(
                                        text = SolarTermsAndQuotes.longChineseWeekday(row.date).replace("星期", "周"),
                                        style = RishiTheme.typography.caption,
                                        color = colors.inkTertiary,
                                    )
                                }
                                Column(modifier = Modifier.weight(1f).padding(horizontal = 6.dp)) {
                                    Text(
                                        text = row.preview.ifBlank { "${row.count} 笔记录" },
                                        style = RishiTheme.typography.bodyMeta,
                                        color = colors.inkPrimary,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    Text(
                                        text = "${row.count} 笔",
                                        style = RishiTheme.typography.caption,
                                        color = colors.inkTertiary,
                                    )
                                }
                                Column(horizontalAlignment = Alignment.End) {
                                    if (row.expenseCents > 0L) {
                                        Text(
                                            text = "-${Money.formatPlain(row.expenseCents)}",
                                            style = RishiTheme.typography.numericMeta.copy(fontWeight = FontWeight.SemiBold),
                                            color = colors.inkPrimary,
                                        )
                                    }
                                    if (row.incomeCents > 0L) {
                                        Text(
                                            text = "+${Money.formatPlain(row.incomeCents)}",
                                            style = RishiTheme.typography.numericMeta,
                                            color = colors.semanticIncome,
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

    if (editingDayLine) {
        var input by remember(dayLine) { mutableStateOf(dayLine) }
        RishiDialogShell(
            title = "给这一天写一句话",
            subtitle = "${DateUtils.formatChineseMonthDay(selectedDate)}${if (lunarText.isNotBlank()) " · $lunarText" else ""}${if (!solarTermText.isNullOrBlank()) " · $solarTermText" else ""}",
            onDismiss = { editingDayLine = false },
            confirmButton = {
                Button(
                    onClick = {
                        haptics.perform(RishiHapticTier.COMMIT)
                        onSetDayLine(input)
                        editingDayLine = false
                    },
                    shape = RoundedCornerShape(RishiRadius.pill),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                ) { Text("保存") }
            },
            dismissButton = {
                TextButton(onClick = { editingDayLine = false }) {
                    Text("取消", color = colors.inkSecondary)
                }
            },
        ) {
            RishiTextField(
                value = input,
                onValueChange = { if (it.length <= 80) input = it },
                placeholder = "例如：把积压的事理清，晚上喝了碗热汤",
                singleLine = false,
                minLines = 2,
                minHeight = 72.dp,
                containerColor = colors.surface,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = {
                    onSetDayLine(input)
                    editingDayLine = false
                }),
            )
        }
    }
}

private data class RecentDaySummary(
    val date: String,
    val count: Int,
    val expenseCents: Long,
    val incomeCents: Long,
    val preview: String,
)

@Composable
private fun ComposerQuickIconButton(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    contentDescription: String,
    tint: Color,
    onClick: () -> Unit,
) {
    Box(
        modifier = Modifier
            .size(34.dp)
            .clip(CircleShape)
            .clickable(
                interactionSource = remember(contentDescription) { MutableInteractionSource() },
                indication = null,
                onClick = onClick,
            ),
        contentAlignment = Alignment.Center,
    ) {
        Icon(icon, contentDescription = contentDescription, tint = tint, modifier = Modifier.size(18.dp))
    }
}

@Composable
private fun CompactPendingRow(
    badge: String,
    title: String,
    meta: String,
    onSkip: () -> Unit,
    onAccept: () -> Unit,
) {
    val colors = RishiTheme.colors
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Box(
            modifier = Modifier
                .width(3.dp)
                .height(28.dp)
                .clip(RoundedCornerShape(999.dp))
                .background(colors.brandPrimary),
        )
        Column(modifier = Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                Text(
                    text = badge,
                    style = RishiTheme.typography.caption.copy(fontSize = 10.sp, fontWeight = FontWeight.SemiBold),
                    color = colors.brandInk,
                )
                Text(
                    text = title,
                    style = RishiTheme.typography.itemTitle.copy(fontSize = 13.5.sp),
                    color = colors.inkPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Text(
                text = meta,
                style = RishiTheme.typography.caption,
                color = colors.inkTertiary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Text(
            text = "跳过",
            style = RishiTheme.typography.caption,
            color = colors.inkTertiary,
            modifier = Modifier
                .clip(RoundedCornerShape(RishiRadius.pill))
                .clickable(onClick = onSkip)
                .padding(horizontal = 8.dp, vertical = 6.dp),
        )
        Surface(
            onClick = onAccept,
            shape = RoundedCornerShape(RishiRadius.pill),
            color = colors.brandPrimary,
        ) {
            Text(
                text = "入账",
                style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.SemiBold),
                color = colors.brandOnPrimary,
                modifier = Modifier.padding(horizontal = 11.dp, vertical = 5.dp),
            )
        }
    }
}
