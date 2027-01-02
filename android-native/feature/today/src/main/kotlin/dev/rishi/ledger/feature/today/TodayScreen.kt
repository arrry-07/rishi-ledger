package dev.rishi.ledger.feature.today

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rishi.ledger.core.database.CloudSyncStatus
import dev.rishi.ledger.core.database.SyncPhase
import dev.rishi.ledger.core.designsystem.components.CategoryBadge
import dev.rishi.ledger.core.designsystem.components.LunarCalendarHelper
import dev.rishi.ledger.core.designsystem.components.MoonMoodSelector
import dev.rishi.ledger.core.designsystem.components.MoonPhaseIcon
import dev.rishi.ledger.core.designsystem.components.RishiBannerTone
import dev.rishi.ledger.core.designsystem.components.RishiCard
import dev.rishi.ledger.core.designsystem.components.RishiDialogShell
import dev.rishi.ledger.core.designsystem.components.RishiGroupedCard
import dev.rishi.ledger.core.designsystem.components.RishiHairlineDivider
import dev.rishi.ledger.core.designsystem.components.RishiIconButton
import dev.rishi.ledger.core.designsystem.components.RishiPill
import dev.rishi.ledger.core.designsystem.components.RishiStateBanner
import dev.rishi.ledger.core.designsystem.components.RishiTextField
import dev.rishi.ledger.core.designsystem.components.RollingDigitAmount
import dev.rishi.ledger.core.designsystem.components.SwipeableTransactionRow
import dev.rishi.ledger.core.designsystem.components.horizontalFadingEdge
import dev.rishi.ledger.core.designsystem.components.rishiHorizontalPageSwipe
import dev.rishi.ledger.core.designsystem.icons.RishiIcons
import dev.rishi.ledger.core.designsystem.motion.LocalReducedMotion
import dev.rishi.ledger.core.designsystem.motion.LocalRishiHaptics
import dev.rishi.ledger.core.designsystem.motion.RishiHapticTier
import dev.rishi.ledger.core.designsystem.motion.RishiMotion
import dev.rishi.ledger.core.designsystem.motion.rishiPressScale
import dev.rishi.ledger.core.designsystem.theme.RishiRadius
import dev.rishi.ledger.core.designsystem.theme.RishiSpacing
import dev.rishi.ledger.core.designsystem.theme.RishiStroke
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
import kotlin.math.sqrt

/**
 * 今日页（「霜瓷松曜 · 开放式财务脉冲 + Bento」v4 旗舰重构）：
 * - 透明顶栏集成日期胶囊与圆形工具盘，让顶部矿雾氛围光幕自由呼吸；
 * - 首屏开放式主角财务脉冲直接立于画布之上（42sp Inter Medium 雕塑级预算/收支主角 + 建筑感进度带），彻底取代折下突兀黑砖；
 * - 非对称双栏 Bento 脉搏行（左：今日账目大数，右：今日一念与东方月相，点开合二为一编辑）；
 * - 3 枚轻盈快捷记录胶囊（一句话 / 拍小票 / 写记事）+ 本周活页周刊卡片；
 * - Telegram/Apple 内嵌分组今日流水（24dp 圆角 + 66dp 缩进细线）与折下分类预算、7日柱图、攒钱与无框每日一句。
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
    allJournals: List<JournalEntry> = emptyList(),
    draftSummary: String = "",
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
    onOpenSettings: () -> Unit = {},
    onResumeDraft: () -> Unit = {},
    onOpenWeeklyZine: () -> Unit = {},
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
    val fontScale = LocalDensity.current.fontScale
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

    val hasBudget = monthlyBudgetCents > 0L
    val remainingBudget = monthlyBudgetCents - monthExpenseCents
    val rawBudgetRatio = if (hasBudget) (monthExpenseCents.toDouble() / monthlyBudgetCents.toDouble()).coerceIn(0.0, 1.0).toFloat() else 0f
    val overBudget = hasBudget && monthExpenseCents > monthlyBudgetCents
    val warningBudget = hasBudget && !overBudget && Money.isAtLeastRatio(monthExpenseCents, monthlyBudgetCents, 3L, 4L)
    val animatedRatio by animateFloatAsState(
        targetValue = rawBudgetRatio,
        animationSpec = RishiMotion.gentle(reducedMotion),
        label = "TodayBudgetProgress",
    )
    val budgetBarColor by animateColorAsState(
        targetValue = when {
            overBudget -> colors.semanticDanger
            warningBudget -> colors.semanticWarning
            else -> colors.progressCalm
        },
        animationSpec = RishiMotion.tweenPaper(reducedMotion, RishiMotion.STANDARD_MS),
        label = "TodayBudgetBarColor",
    )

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
        allTransactions.asSequence()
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
    }

    var quoteOffset by remember(selectedDate) { mutableIntStateOf(0) }
    var editingDayNoteAndMood by remember { mutableStateOf(false) }

    val (lunarText, solarTermText) = remember(selectedDate) { LunarCalendarHelper.lunarAndTerm(selectedDate) }
    val weekZineBrief = remember(selectedDate, allTransactions, allJournals) {
        buildWeeklyZineSummary(selectedDate, allTransactions, allJournals, emptyMap())
    }

    LazyColumn(
        state = listState,
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Transparent)
            .rishiHorizontalPageSwipe(onPrev = onPrevDay, onNext = onNextDay),
        contentPadding = PaddingValues(
            start = 18.dp,
            end = 18.dp,
            top = 8.dp,
            bottom = contentBottomPadding.calculateBottomPadding() + 36.dp,
        ),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        if (draftSummary.isNotBlank()) {
            item(key = "today-draft-resume") {
                RishiStateBanner(
                    tone = RishiBannerTone.WARNING,
                    title = "草稿已暂存：$draftSummary",
                    actionLabel = "继续",
                    onAction = {
                        haptics.perform(RishiHapticTier.KEY_TAP)
                        onResumeDraft()
                    },
                )
            }
        }

        if (syncStatus.phase == SyncPhase.OFFLINE || syncStatus.phase == SyncPhase.ERROR) {
            item(key = "today-sync-banner") {
                RishiStateBanner(
                    tone = if (syncStatus.phase == SyncPhase.ERROR) RishiBannerTone.DANGER else RishiBannerTone.WARNING,
                    title = if (syncStatus.phase == SyncPhase.ERROR) {
                        syncStatus.lastError ?: "云同步遇到异常，本地记账不受影响"
                    } else {
                        "当前处于离线模式，联网后将自动同步"
                    },
                    actionLabel = "查看",
                    onAction = {
                        haptics.perform(RishiHapticTier.KEY_TAP)
                        onOpenSettings()
                    },
                )
            }
        }

        // 第 1 层：透明顶栏 · 胶囊日期切换 + 圆形工具盘（让顶部氛围光幕透出，拒绝拥挤四连按钮）
        item(key = "today-top-bar") {
            val discBg = if (colors.isDark) colors.surfaceElevated.copy(alpha = 0.88f) else colors.surface.copy(alpha = 0.88f)
            val discBorder = BorderStroke(RishiStroke.hairline, if (colors.isDark) colors.outlineSubtle else Color.White.copy(alpha = 0.90f))
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Surface(
                        shape = CircleShape,
                        color = discBg,
                        border = discBorder,
                        shadowElevation = 0.dp,
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.padding(horizontal = 2.dp, vertical = 1.dp),
                        ) {
                            RishiIconButton(
                                icon = RishiIcons.Back,
                                contentDescription = "前一天",
                                onClick = onPrevDay,
                                tint = colors.inkSecondary,
                                iconSize = 14.dp,
                                visualSize = 30.dp,
                                minTouchSize = 38.dp,
                            )
                            AnimatedContent(
                                targetState = selectedDate,
                                transitionSpec = {
                                    if (reducedMotion) {
                                        EnterTransition.None togetherWith ExitTransition.None
                                    } else {
                                        val dir = if (targetState > initialState) 1 else -1
                                        (slideInHorizontally(tween(RishiMotion.FAST_MS, easing = RishiMotion.EmphasizedDecel)) { it / 5 * dir } +
                                            fadeIn(tween(RishiMotion.FAST_MS))) togetherWith
                                            (slideOutHorizontally(tween(RishiMotion.EXIT_MS, easing = RishiMotion.ExitAccel)) { -it / 5 * dir } +
                                                fadeOut(tween(RishiMotion.EXIT_MS)))
                                    }
                                },
                                label = "TodayPillDate",
                            ) { d ->
                                val shortLabel = DateUtils.formatChineseMonthDay(d)
                                Text(
                                    text = shortLabel,
                                    style = RishiTheme.typography.bodyMeta.copy(fontWeight = FontWeight.Medium),
                                    color = colors.inkPrimary,
                                    maxLines = 1,
                                    modifier = Modifier.padding(horizontal = 2.dp),
                                )
                            }
                            RishiIconButton(
                                icon = RishiIcons.ChevronRight,
                                contentDescription = "后一天",
                                onClick = onNextDay,
                                tint = colors.inkSecondary,
                                iconSize = 14.dp,
                                visualSize = 30.dp,
                                minTouchSize = 38.dp,
                            )
                        }
                    }

                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        if (!isToday) {
                            RishiPill(
                                text = "回今天",
                                selected = true,
                                onClick = {
                                    haptics.perform(RishiHapticTier.KEY_TAP)
                                    onResetToday()
                                },
                                modifier = Modifier.padding(end = 2.dp),
                            )
                        }
                        RishiIconButton(
                            icon = RishiIcons.Search,
                            contentDescription = "搜索账本",
                            onClick = onOpenSearch,
                            tint = colors.inkPrimary,
                            containerColor = discBg,
                            iconSize = 17.dp,
                            visualSize = 38.dp,
                            minTouchSize = 48.dp,
                        )
                        RishiIconButton(
                            icon = if (colors.isDark) RishiIcons.Sun else RishiIcons.Moon,
                            contentDescription = if (colors.isDark) "切到霜瓷浅色" else "切到炭曜暗色",
                            onClick = onToggleTheme,
                            tint = colors.inkPrimary,
                            containerColor = discBg,
                            iconSize = 17.dp,
                            visualSize = 38.dp,
                            minTouchSize = 48.dp,
                        )
                    }
                }

                // 轻量农历 / 节气 / 同步态副行
                if (lunarText.isNotBlank() || !solarTermText.isNullOrBlank() || syncStatus.phase == SyncPhase.SYNCING) {
                    Row(
                        modifier = Modifier.padding(start = 6.dp),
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
                            Surface(
                                shape = CircleShape,
                                color = colors.brandWash,
                            ) {
                                Text(
                                    text = solarTermText,
                                    style = RishiTheme.typography.caption.copy(fontSize = 10.5.sp, fontWeight = FontWeight.Medium),
                                    color = colors.brandInk,
                                    modifier = Modifier.padding(horizontal = 7.dp, vertical = 1.dp),
                                )
                            }
                        }
                        if (syncStatus.phase == SyncPhase.SYNCING) {
                            Text("同步中…", style = RishiTheme.typography.caption, color = colors.brandInk)
                        }
                    }
                }
            }
        }

        // 第 2 层：首屏开放式财务脉冲主角（直接呼吸在氛围光幕上，无笨重粘贴黑框！）
        item(key = "today-open-hero") {
            val mLabel = "${ym.monthValue}月"
            val usedPct = if (hasBudget) ((monthExpenseCents * 100.0) / monthlyBudgetCents).roundToInt() else 0
            val heroCents = when {
                !hasBudget -> monthExpenseCents
                overBudget -> -remainingBudget
                else -> remainingBudget
            }
            val heroLen = Money.formatPlain(heroCents).length
            val heroFontSp = when {
                fontScale > 1.22f && heroLen >= 9 -> 32.sp
                fontScale > 1.15f -> 36.sp
                heroLen >= 10 -> 36.sp
                else -> 42.sp
            }
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(RishiRadius.card))
                    .clickable {
                        haptics.perform(RishiHapticTier.KEY_TAP)
                        onOpenSettings()
                    }
                    .padding(horizontal = 4.dp, vertical = 6.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = when {
                            !hasBudget -> "${mLabel}累计支出"
                            overBudget -> "${mLabel}已超预算"
                            else -> "${mLabel}可用预算"
                        },
                        style = RishiTheme.typography.sectionEyebrow,
                        color = if (overBudget) colors.semanticDanger else colors.inkSecondary,
                    )
                    if (hasBudget) {
                        Surface(
                            shape = CircleShape,
                            color = when {
                                overBudget -> colors.semanticDangerWash
                                warningBudget -> colors.semanticWarningWash
                                else -> colors.brandWash
                            },
                        ) {
                            Text(
                                text = if (daysLeft > 0) "已用 ${usedPct}% · 剩 ${daysLeft} 天" else "已用 ${usedPct}%",
                                style = RishiTheme.typography.numericMeta.copy(fontSize = 11.sp),
                                color = when {
                                    overBudget -> colors.semanticDanger
                                    warningBudget -> colors.semanticWarning
                                    else -> colors.brandInk
                                },
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 3.dp),
                            )
                        }
                    } else {
                        RishiPill(text = "设月预算 →", selected = true) {
                            haptics.perform(RishiHapticTier.KEY_TAP)
                            onOpenSettings()
                        }
                    }
                }

                // 雕塑级 42sp Inter Medium 主角大数字
                RollingDigitAmount(
                    cents = heroCents,
                    color = if (overBudget) colors.semanticDanger else colors.inkPrimary,
                    integerFontSize = heroFontSp,
                    integerWeight = FontWeight.Medium,
                )

                // 建筑感 7dp 细长预算进度带 + 日期节奏刻度
                if (hasBudget) {
                    Box(modifier = Modifier.fillMaxWidth().height(14.dp), contentAlignment = Alignment.CenterStart) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(7.dp)
                                .clip(CircleShape)
                                .background(colors.surfaceTinted),
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth(animatedRatio)
                                    .height(7.dp)
                                    .clip(CircleShape)
                                    .background(budgetBarColor),
                            )
                        }
                        if (!overBudget && paceRatio != null && paceRatio in 0.03f..0.97f) {
                            Canvas(modifier = Modifier.fillMaxWidth().height(14.dp)) {
                                val mx = size.width * paceRatio
                                drawLine(
                                    color = colors.inkPrimary.copy(alpha = 0.55f),
                                    start = Offset(mx, 1f),
                                    end = Offset(mx, size.height - 1f),
                                    strokeWidth = 2.5f,
                                )
                            }
                        }
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    val leftSummary = when {
                        !hasBudget -> "暂未设定月度预算上限"
                        overBudget -> "本月已支 ${Money.formatPlain(monthExpenseCents)}"
                        daysLeft > 0 -> "日均可花 ${Money.formatPlain((remainingBudget / daysLeft).coerceAtLeast(0L))} · 已支 ${Money.formatPlain(monthExpenseCents)}"
                        else -> "本月已支 ${Money.formatPlain(monthExpenseCents)}"
                    }
                    Text(
                        text = leftSummary,
                        style = RishiTheme.typography.caption,
                        color = colors.inkSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    if (monthIncomeCents > 0L) {
                        Spacer(Modifier.width(8.dp))
                        Text(
                            text = "收入 +${Money.formatPlain(monthIncomeCents)}",
                            style = RishiTheme.typography.numericMeta.copy(fontSize = 11.5.sp),
                            color = colors.semanticIncome,
                            maxLines = 1,
                        )
                    }
                }
            }
        }

        // 第 3 层：非对称双栏 Bento 脉搏行（左：今日账目；右：今日一念与东方月相）
        item(key = "today-bento-row") {
            Row(
                modifier = Modifier.fillMaxWidth().height(IntrinsicSize.Min),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                // 左 Bento 卡：今日记账脉搏
                RishiCard(
                    modifier = Modifier.weight(1f).fillMaxHeight(),
                    shape = RoundedCornerShape(RishiRadius.tile),
                    contentPadding = PaddingValues(16.dp),
                    onClick = {
                        haptics.perform(RishiHapticTier.KEY_TAP)
                        onOpenQuickAdd()
                    },
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = if (isToday) "今日支出" else "当日支出",
                            style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.Medium),
                            color = colors.inkSecondary,
                        )
                        Text(
                            text = "${todayTransactions.size} 笔",
                            style = RishiTheme.typography.numericMeta.copy(fontSize = 11.sp),
                            color = colors.inkTertiary,
                        )
                    }
                    Spacer(Modifier.height(10.dp))
                    val bentoSize = if (fontScale > 1.2f) 18.sp else 21.sp
                    RollingDigitAmount(
                        cents = if (todayExpense > 0L || todayIncome == 0L) todayExpense else todayIncome,
                        showPlusSign = todayExpense == 0L && todayIncome > 0L,
                        color = if (todayExpense == 0L && todayIncome > 0L) colors.semanticIncome else colors.inkPrimary,
                        integerFontSize = bentoSize,
                        integerWeight = FontWeight.SemiBold,
                    )
                    Spacer(Modifier.height(8.dp))
                    Text(
                        text = when {
                            todayIncome > 0L && todayExpense > 0L -> "收 +${Money.formatPlain(todayIncome)}"
                            todayTransactions.isEmpty() -> "点此 3 秒记一笔"
                            else -> "点此继续记账"
                        },
                        style = RishiTheme.typography.caption,
                        color = if (todayIncome > 0L && todayExpense > 0L) colors.semanticIncome else colors.inkTertiary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }

                // 右 Bento 卡：今日一念 + 五相月色状态（一触打开合并编辑弹窗，免去首屏大块灰框占屏）
                RishiCard(
                    modifier = Modifier.weight(1f).fillMaxHeight(),
                    shape = RoundedCornerShape(RishiRadius.tile),
                    contentPadding = PaddingValues(16.dp),
                    onClick = {
                        haptics.perform(RishiHapticTier.KEY_TAP)
                        editingDayNoteAndMood = true
                    },
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = "今日一念",
                            style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.Medium),
                            color = colors.inkSecondary,
                        )
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            LunarCalendarHelper.moodLabel(dayMood)?.let { lbl ->
                                Text(lbl, style = RishiTheme.typography.caption.copy(fontSize = 10.5.sp), color = colors.brandInk)
                            }
                            MoonPhaseIcon(
                                phase = dayMood.coerceIn(0, 5),
                                active = dayMood > 0,
                                size = 16.dp,
                            )
                        }
                    }
                    Spacer(Modifier.height(8.dp))
                    Text(
                        text = dayLine.ifBlank { "记一句今日心情…" },
                        style = RishiTheme.typography.editorialQuote.copy(fontSize = 13.5.sp, lineHeight = 19.5.sp),
                        color = if (dayLine.isNotBlank()) colors.inkPrimary else colors.inkTertiary,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Spacer(Modifier.weight(1f, fill = true))
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = if (dayLine.isNotBlank() || dayMood > 0) "点击修改心情与短句" else "选个月相记录当下",
                        style = RishiTheme.typography.caption.copy(fontSize = 10.5.sp),
                        color = colors.brandInk,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }

        // 第 4 层：轻盈 3 捷径胶囊带（一句话 / 拍小票 / 写记事）+ 活页周刊条
        item(key = "today-quick-actions-and-zine") {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    QuickActionTile(
                        icon = RishiIcons.Sparkle,
                        label = "一句话",
                        accent = true,
                        onClick = {
                            haptics.perform(RishiHapticTier.KEY_TAP)
                            onOpenQuickAddWithSample("")
                        },
                        modifier = Modifier.weight(1f),
                    )
                    QuickActionTile(
                        icon = RishiIcons.Camera,
                        label = "拍小票",
                        accent = false,
                        onClick = {
                            haptics.perform(RishiHapticTier.KEY_TAP)
                            onOpenQuickAddReceipt()
                        },
                        modifier = Modifier.weight(1f),
                    )
                    QuickActionTile(
                        icon = RishiIcons.Journal,
                        label = "写记事",
                        accent = false,
                        onClick = {
                            haptics.perform(RishiHapticTier.KEY_TAP)
                            onOpenQuickAddJournal()
                        },
                        modifier = Modifier.weight(1f),
                    )
                }

                // 本周活页周刊轻卡片（保留完整交互与自动化节点文案）
                RishiCard(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(RishiRadius.tile),
                    contentPadding = PaddingValues(horizontal = 16.dp, vertical = 13.dp),
                    onClick = {
                        haptics.perform(RishiHapticTier.KEY_TAP)
                        onOpenWeeklyZine()
                    },
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Surface(
                                    shape = CircleShape,
                                    color = colors.brandWash,
                                ) {
                                    Text(
                                        text = "第${weekZineBrief.issueNumber}期",
                                        style = RishiTheme.typography.caption.copy(fontSize = 10.5.sp, fontWeight = FontWeight.Medium),
                                        color = colors.brandInk,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                                    )
                                }
                                Text(
                                    text = "本周活页周刊",
                                    style = RishiTheme.typography.itemTitle,
                                    color = colors.inkPrimary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                            Text(
                                text = if (weekZineBrief.totalTxCount > 0 || weekZineBrief.journalCount > 0) {
                                    "近7日 ${weekZineBrief.totalTxCount} 笔 · ${weekZineBrief.worthyCount} 处值得 · 支 ${Money.formatPlain(weekZineBrief.totalExpenseCents)}"
                                } else {
                                    "记下本周第一笔，私人活页周刊会自动成形"
                                },
                                style = RishiTheme.typography.caption,
                                color = colors.inkSecondary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        Spacer(Modifier.width(8.dp))
                        Icon(
                            imageVector = RishiIcons.ChevronRight,
                            contentDescription = "翻看周刊",
                            tint = colors.brandInk,
                            modifier = Modifier.size(16.dp),
                        )
                    }
                }
            }
        }

        // 第 5 层：待确认入账（仅当存在固定收支或通知自动记账时出现）
        if (pendingAutoBook.isNotEmpty() || dueRecurring.isNotEmpty()) {
            item(key = "today-inbox") {
                val extraPending = (dueRecurring.size - 3).coerceAtLeast(0) + (pendingAutoBook.size - 3).coerceAtLeast(0)
                RishiGroupedCard {
                    dueRecurring.take(3).forEachIndexed { idx, due ->
                        if (idx > 0) RishiHairlineDivider(insetStart = 16.dp)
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
                        if (idx > 0 || dueRecurring.isNotEmpty()) RishiHairlineDivider(insetStart = 16.dp)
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
                    if (extraPending > 0) {
                        RishiHairlineDivider(insetStart = 16.dp)
                        Text(
                            text = "还有 $extraPending 条待确认入账，处理完当前条目将自动浮现",
                            style = RishiTheme.typography.caption,
                            color = colors.inkTertiary,
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
                        )
                    }
                }
            }
        }

        // 第 6 层：内嵌分组「今日明细 & 记事」（Telegram / Apple 分组列表，66dp 缩进细线）
        if (todayTransactions.isEmpty() && todayJournals.isEmpty()) {
            item(key = "today-empty") {
                RishiCard(modifier = Modifier.fillMaxWidth(), contentPadding = PaddingValues(18.dp)) {
                    Text(
                        text = if (isToday) "这一页还空着" else "这一天没有记账",
                        style = RishiTheme.typography.sectionTitle,
                        color = colors.inkPrimary,
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = "点下方一句试试智能记账，或点击右下角「+」随手记：",
                        style = RishiTheme.typography.bodyMeta,
                        color = colors.inkSecondary,
                    )
                    Spacer(Modifier.height(12.dp))
                    LazyRow(
                        modifier = Modifier.fillMaxWidth().horizontalFadingEdge(endFade = 24.dp),
                        horizontalArrangement = Arrangement.spacedBy(RishiSpacing.xs),
                        contentPadding = PaddingValues(end = 24.dp),
                    ) {
                        items(listOf("午饭 24 微信", "咖啡 18", "地铁 4")) { sample ->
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
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text(
                                    text = if (isToday) "今日的账" else "${DateUtils.formatChineseMonthDay(selectedDate).substringBefore(" · ")}的账",
                                    style = RishiTheme.typography.sectionTitle,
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
                                    )
                                }
                                if (todayExpense > 0L) {
                                    Text(
                                        text = "-${Money.formatPlain(todayExpense)}",
                                        style = RishiTheme.typography.numericMeta.copy(fontWeight = FontWeight.SemiBold),
                                        color = colors.inkSecondary,
                                    )
                                }
                            }
                        }
                        RishiGroupedCard {
                            todayTransactions.forEachIndexed { idx, tx ->
                                if (idx > 0) RishiHairlineDivider(insetStart = 66.dp)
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
            }

            if (todayJournals.isNotEmpty()) {
                item(key = "today-journal-group") {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text("生活记事", style = RishiTheme.typography.sectionTitle, color = colors.inkPrimary)
                            Text("${todayJournals.size} 条", style = RishiTheme.typography.caption, color = colors.inkTertiary)
                        }
                        RishiGroupedCard {
                            todayJournals.forEachIndexed { idx, j ->
                                if (idx > 0) RishiHairlineDivider(insetStart = 16.dp)
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clickable { onEditJournal(j) }
                                        .padding(horizontal = 16.dp, vertical = 14.dp),
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Text(
                                            text = j.title.ifBlank { "今日记事" },
                                            style = RishiTheme.typography.itemTitle,
                                            color = colors.inkPrimary,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f),
                                        )
                                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                            val phase = LunarCalendarHelper.moodPhaseFromText(j.mood)
                                            if (phase > 0) MoonPhaseIcon(phase = phase, active = j.highlight, size = 14.dp)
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
                                            style = RishiTheme.typography.editorialQuote.copy(fontSize = 13.5.sp, lineHeight = 20.sp),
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

        // 第 7 层：分类预算追踪（仅设置了分类预算时展现，双列紧凑 Bento）
        if (categoryBudgets.isNotEmpty()) {
            item(key = "today-cat-budgets") {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("分类预算", style = RishiTheme.typography.sectionTitle, color = colors.inkPrimary, modifier = Modifier.padding(horizontal = 4.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth().height(IntrinsicSize.Min),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        categoryBudgets.forEach { (cat, used, limit) ->
                            val targetR = (used.toFloat() / limit.toFloat()).coerceIn(0f, 1f)
                            val animR by animateFloatAsState(targetR, RishiMotion.gentle(reducedMotion), label = "CatB-${cat.id}")
                            val catOver = used > limit
                            RishiCard(
                                modifier = Modifier.weight(1f).fillMaxHeight(),
                                shape = RoundedCornerShape(RishiRadius.tile),
                                contentPadding = PaddingValues(14.dp),
                                onClick = onOpenSettings,
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    CategoryBadge(iconKey = cat.icon, colorToken = cat.colorToken, size = 28.dp, iconSize = 14.dp)
                                    Text(
                                        text = if (catOver) "超支" else "${(targetR * 100f).roundToInt()}%",
                                        style = RishiTheme.typography.numericMeta.copy(fontSize = 11.sp),
                                        color = if (catOver) colors.semanticDanger else colors.inkTertiary,
                                    )
                                }
                                Spacer(Modifier.height(10.dp))
                                Text(cat.name, style = RishiTheme.typography.itemTitle.copy(fontSize = 14.sp), color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Spacer(Modifier.height(2.dp))
                                Text(
                                    text = if (catOver) "超 ${Money.formatPlain(used - limit)}" else "${Money.formatPlain(used)} / ${Money.formatPlain(limit)}",
                                    style = RishiTheme.typography.numericMeta.copy(fontSize = 11.sp),
                                    color = if (catOver) colors.semanticDanger else colors.inkSecondary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Spacer(Modifier.height(8.dp))
                                Box(modifier = Modifier.fillMaxWidth().height(5.dp).clip(CircleShape).background(colors.surfaceTinted)) {
                                    Box(
                                        modifier = Modifier
                                            .fillMaxWidth(animR)
                                            .height(5.dp)
                                            .clip(CircleShape)
                                            .background(if (catOver) colors.semanticDanger else colors.categoryColor(cat.colorToken)),
                                    )
                                }
                            }
                        }
                        if (categoryBudgets.size == 1) Spacer(Modifier.weight(1f))
                    }
                }
            }
        }

        // 第 8 层：最近七天极简松青柱图
        item(key = "today-week-chart") {
            val weekTotal = Money.safeSumCents(weekDays.map { it.second })
            val topCents = (weekDays.maxOfOrNull { it.second } ?: 0L).coerceAtLeast(1L)
            RishiCard(modifier = Modifier.fillMaxWidth(), contentPadding = PaddingValues(18.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("最近七天", style = RishiTheme.typography.sectionTitle, color = colors.inkPrimary)
                    Text(Money.formatPlain(weekTotal), style = RishiTheme.typography.numericMeta, color = colors.inkSecondary)
                }
                Spacer(Modifier.height(14.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.Bottom,
                ) {
                    weekDays.forEach { (d, exp) ->
                        val isSel = d == selectedDate
                        val linearRatio = if (exp > 0L) (exp.toFloat() / topCents.toFloat()).coerceIn(0f, 1f) else 0f
                        val visualRatio = if (exp > 0L) (0.55f * sqrt(linearRatio) + 0.45f * linearRatio).coerceIn(0.18f, 1f) else 0f
                        val targetBarDp = if (exp > 0L) (56f * visualRatio).dp.coerceAtLeast(10.dp) else 4.dp
                        val animBarDp by animateDpAsState(targetBarDp, RishiMotion.gentle(reducedMotion), label = "WeekBar-$d")
                        val wkLabel = SolarTermsAndQuotes.longChineseWeekday(d).takeLast(1)
                        val barLabel = formatCompactTodayYuan(exp)
                        Column(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(RishiRadius.xs))
                                .clickable {
                                    haptics.perform(RishiHapticTier.KEY_TAP)
                                    onSelectDate(d)
                                }
                                .semantics {
                                    contentDescription = "$d 周$wkLabel 支出 ${Money.formatPlain(exp)}"
                                    selected = isSel
                                }
                                .padding(vertical = 4.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.Bottom,
                        ) {
                            Text(
                                text = barLabel,
                                style = RishiTheme.typography.numericMeta.copy(fontSize = 10.sp),
                                color = if (isSel) colors.brandInk else colors.inkTertiary,
                                maxLines = 1,
                                softWrap = false,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Spacer(Modifier.height(5.dp))
                            Box(modifier = Modifier.height(58.dp), contentAlignment = Alignment.BottomCenter) {
                                Box(
                                    modifier = Modifier
                                        .width(14.dp)
                                        .height(animBarDp)
                                        .clip(CircleShape)
                                        .background(
                                            when {
                                                isSel -> colors.brandAccent
                                                exp > 0L -> colors.brandAccent.copy(alpha = if (colors.isDark) 0.40f else 0.28f)
                                                else -> colors.outlineSubtle
                                            }
                                        ),
                                )
                            }
                            Spacer(Modifier.height(5.dp))
                            Text(
                                text = wkLabel,
                                style = RishiTheme.typography.caption.copy(
                                    fontWeight = if (isSel) FontWeight.Medium else FontWeight.Normal,
                                ),
                                color = if (isSel) colors.brandInk else colors.inkTertiary,
                            )
                        }
                    }
                }
            }
        }

        // 第 9 层：攒钱目标速览（有进行中目标才出现）
        if (savingsGoals.isNotEmpty()) {
            val activeGoals = savingsGoals.filter { it.boughtAt == null }.take(2)
            if (activeGoals.isNotEmpty()) {
                item(key = "today-savings-strip") {
                    RishiCard(modifier = Modifier.fillMaxWidth(), contentPadding = PaddingValues(18.dp), onClick = onOpenSavings) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text("攒钱罐", style = RishiTheme.typography.sectionTitle, color = colors.inkPrimary)
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text("查看全部", style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.Medium), color = colors.brandInk)
                                Icon(RishiIcons.ChevronRight, contentDescription = null, tint = colors.brandInk, modifier = Modifier.size(13.dp))
                            }
                        }
                        Spacer(Modifier.height(12.dp))
                        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            activeGoals.forEach { goal ->
                                val targetRatio = if (goal.targetCents > 0L) (goal.currentCents.toFloat() / goal.targetCents.toFloat()).coerceIn(0f, 1f) else 0f
                                val animGoalRatio by animateFloatAsState(targetRatio, RishiMotion.gentle(reducedMotion), label = "TodayGoal-${goal.id}")
                                Column {
                                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                        Text(goal.name, style = RishiTheme.typography.bodyMeta, color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                                        Text("${Money.formatPlain(goal.currentCents)} / ${Money.formatPlain(goal.targetCents)}", style = RishiTheme.typography.numericMeta.copy(fontSize = 11.5.sp), color = colors.semanticIncome)
                                    }
                                    Spacer(Modifier.height(6.dp))
                                    Box(modifier = Modifier.fillMaxWidth().height(5.dp).clip(CircleShape).background(colors.surfaceTinted)) {
                                        Box(modifier = Modifier.fillMaxWidth(animGoalRatio).height(5.dp).clip(CircleShape).background(colors.semanticIncome))
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // 第 10 层：近期每日明细
        if (recentDays.isNotEmpty()) {
            item(key = "today-recent-days") {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("近期每日明细", style = RishiTheme.typography.sectionTitle, color = colors.inkPrimary, modifier = Modifier.padding(horizontal = 4.dp))
                    RishiGroupedCard {
                        recentDays.forEachIndexed { idx, row ->
                            if (idx > 0) RishiHairlineDivider(insetStart = 16.dp)
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable {
                                        haptics.perform(RishiHapticTier.KEY_TAP)
                                        onSelectDate(row.date)
                                    }
                                    .padding(horizontal = 16.dp, vertical = 12.dp),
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
                                    Text("${row.count} 笔", style = RishiTheme.typography.caption, color = colors.inkTertiary)
                                }
                                Column(horizontalAlignment = Alignment.End) {
                                    if (row.expenseCents > 0L) {
                                        Text("-${Money.formatPlain(row.expenseCents)}", style = RishiTheme.typography.numericMeta.copy(fontWeight = FontWeight.SemiBold), color = colors.inkPrimary)
                                    }
                                    if (row.incomeCents > 0L) {
                                        Text("+${Money.formatPlain(row.incomeCents)}", style = RishiTheme.typography.numericMeta, color = colors.semanticIncome)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // 第 11 层：无框编辑体每日一句（轻柔落款，避免最后又叠一块卡片）
        item(key = "today-daily-quote") {
            val quote = SolarTermsAndQuotes.dailyQuoteOf(selectedDate, quoteOffset)
            Column(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("今日一句", style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.Medium), color = colors.inkTertiary)
                    Row(
                        modifier = Modifier
                            .heightIn(min = 34.dp)
                            .clip(CircleShape)
                            .clickable {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                quoteOffset += 1
                            }
                            .padding(horizontal = 8.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Icon(RishiIcons.Refresh, contentDescription = null, tint = colors.brandInk, modifier = Modifier.size(13.dp))
                        Text("换一句", style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.Medium), color = colors.brandInk)
                    }
                }
                AnimatedContent(
                    targetState = quote,
                    transitionSpec = {
                        if (reducedMotion) EnterTransition.None togetherWith ExitTransition.None
                        else fadeIn(tween(RishiMotion.STANDARD_MS)) togetherWith fadeOut(tween(RishiMotion.EXIT_MS))
                    },
                    label = "DailyQuoteCrossfade",
                ) { targetQuote ->
                    Text(
                        text = targetQuote,
                        style = RishiTheme.typography.editorialQuote,
                        color = colors.inkSecondary,
                    )
                }
            }
        }
    }

    // 合并「今日心情与一句话」轻盈弹窗
    if (editingDayNoteAndMood) {
        var input by remember(dayLine) { mutableStateOf(dayLine) }
        RishiDialogShell(
            title = "今日一念",
            subtitle = "${DateUtils.formatChineseMonthDay(selectedDate)}${if (lunarText.isNotBlank()) " · $lunarText" else ""}${if (!solarTermText.isNullOrBlank()) " · $solarTermText" else ""}",
            scrollableContent = true,
            onDismiss = { editingDayNoteAndMood = false },
            confirmButton = {
                Button(
                    onClick = {
                        haptics.perform(RishiHapticTier.COMMIT)
                        onSetDayLine(input)
                        editingDayNoteAndMood = false
                    },
                    shape = RoundedCornerShape(RishiRadius.pill),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandAccent, contentColor = colors.brandOnAccent),
                ) { Text("保存") }
            },
            dismissButton = {
                TextButton(onClick = { editingDayNoteAndMood = false }) {
                    Text("取消", color = colors.inkSecondary)
                }
            },
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("今日月相心情", style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.Medium), color = colors.inkSecondary)
                    MoonMoodSelector(
                        selectedMood = dayMood,
                        onSelectMood = onSetDayMood,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    RishiTextField(
                        value = input,
                        onValueChange = { if (it.length <= 80) input = it },
                        placeholder = "例如：把积压的事理清，晚上喝了碗热汤",
                        singleLine = false,
                        minLines = 2,
                        minHeight = 76.dp,
                        containerColor = colors.surfaceControl,
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                        keyboardActions = KeyboardActions(onDone = {
                            onSetDayLine(input)
                            editingDayNoteAndMood = false
                        }),
                    )
                    Text(
                        text = "${input.length}/80",
                        style = RishiTheme.typography.caption,
                        color = colors.inkTertiary,
                        modifier = Modifier.align(Alignment.End),
                    )
                }
            }
        }
    }
}

@Composable
private fun QuickActionTile(
    icon: ImageVector,
    label: String,
    accent: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = RishiTheme.colors
    val interaction = remember(label) { MutableInteractionSource() }
    val shape = CircleShape
    Surface(
        onClick = onClick,
        interactionSource = interaction,
        modifier = modifier
            .heightIn(min = 44.dp)
            .rishiPressScale(interaction, pressedScale = 0.96f),
        shape = shape,
        color = if (accent) colors.brandWash else colors.surface,
        border = if (accent) {
            BorderStroke(RishiStroke.hairline, colors.brandInk.copy(alpha = 0.25f))
        } else {
            BorderStroke(RishiStroke.hairline, colors.outlineSubtle)
        },
        shadowElevation = 0.dp,
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = if (accent) colors.brandInk else colors.inkSecondary,
                modifier = Modifier.size(16.dp),
            )
            Text(
                text = label,
                style = RishiTheme.typography.bodyMeta.copy(fontSize = 13.sp, fontWeight = FontWeight.Medium),
                color = if (accent) colors.brandInk else colors.inkPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

private fun formatCompactTodayYuan(cents: Long): String {
    if (cents <= 0L) return ""
    val yuan = cents / 100.0
    return when {
        yuan >= 10_000 -> "${String.format("%.1f", yuan / 10_000.0)}w"
        yuan >= 1_000 -> "${String.format("%.1f", yuan / 1_000.0)}k"
        else -> "${Math.round(yuan.coerceAtLeast(1.0))}"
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
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Surface(
            shape = CircleShape,
            color = colors.brandWash,
        ) {
            Text(
                text = badge,
                style = RishiTheme.typography.caption.copy(fontSize = 10.5.sp, fontWeight = FontWeight.Medium),
                color = colors.brandInk,
                modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
            )
        }
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = title,
                style = RishiTheme.typography.itemTitle.copy(fontSize = 14.sp),
                color = colors.inkPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = meta,
                style = RishiTheme.typography.caption,
                color = colors.inkTertiary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Box(
            modifier = Modifier
                .heightIn(min = 38.dp)
                .clip(CircleShape)
                .clickable(onClick = onSkip)
                .padding(horizontal = 10.dp, vertical = 6.dp),
            contentAlignment = Alignment.Center,
        ) {
            Text("跳过", style = RishiTheme.typography.caption, color = colors.inkSecondary)
        }
        Surface(
            onClick = onAccept,
            shape = CircleShape,
            color = colors.brandPrimary,
            modifier = Modifier.heightIn(min = 36.dp),
        ) {
            Box(
                modifier = Modifier.padding(horizontal = 14.dp, vertical = 7.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = "入账",
                    style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.Medium),
                    color = colors.brandOnPrimary,
                )
            }
        }
    }
}
