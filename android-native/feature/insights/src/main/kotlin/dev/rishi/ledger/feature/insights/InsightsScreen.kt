package dev.rishi.ledger.feature.insights

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Paint
import android.graphics.Typeface
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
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
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.FileProvider
import androidx.core.content.res.ResourcesCompat
import dev.rishi.ledger.core.designsystem.R
import dev.rishi.ledger.core.designsystem.components.CategoryBadge
import dev.rishi.ledger.core.designsystem.components.RishiActionButton
import dev.rishi.ledger.core.designsystem.components.RishiActionState
import dev.rishi.ledger.core.designsystem.components.RishiCard
import dev.rishi.ledger.core.designsystem.components.RishiEmptyState
import dev.rishi.ledger.core.designsystem.components.RishiGroupedCard
import dev.rishi.ledger.core.designsystem.components.RishiHairlineDivider
import dev.rishi.ledger.core.designsystem.components.RishiHeroCard
import dev.rishi.ledger.core.designsystem.components.RishiIconButton
import dev.rishi.ledger.core.designsystem.components.RishiSegmentedControl
import dev.rishi.ledger.core.designsystem.components.RollingDigitAmount
import dev.rishi.ledger.core.designsystem.icons.RishiIcons
import dev.rishi.ledger.core.designsystem.motion.LocalReducedMotion
import dev.rishi.ledger.core.designsystem.motion.LocalRishiHaptics
import dev.rishi.ledger.core.designsystem.motion.RishiHapticTier
import dev.rishi.ledger.core.designsystem.motion.RishiMotion
import dev.rishi.ledger.core.designsystem.theme.RishiRadius
import dev.rishi.ledger.core.designsystem.theme.RishiTheme
import dev.rishi.ledger.core.model.Category
import dev.rishi.ledger.core.model.DateUtils
import dev.rishi.ledger.core.model.FlowType
import dev.rishi.ledger.core.model.Money
import dev.rishi.ledger.core.model.SavingsGoal
import dev.rishi.ledger.core.model.Transaction
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileOutputStream
import java.math.BigDecimal
import java.math.BigInteger
import java.math.RoundingMode
import java.text.NumberFormat
import java.time.LocalDate
import java.time.YearMonth
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt

enum class InsightPeriod(val label: String) {
    WEEK("周"),
    MONTH("月"),
    YEAR("年"),
}

/**
 * 洞察与报告海报页（v4「霜瓷松曜」编辑级财务报告重构）：
 * - 28sp 大标题 + 胶囊周期切换；
 * - 单一故事松雾主角卡（36sp 本期总支出 + 环比胶囊 + 预算进度）+ 2 列 Bento 副卡（总收入 / 净结余），彻底告别复刻账本三栏框；
 * - Apple Health 风格胶囊日粒度柱图（非零日保底 4dp 圆帽防单日极值压扁其余日子）；
 * - 莫兰迪矿物色 4dp 间隙环图 + 内嵌排行明细 + 近 6 月双柱 + `01–05` 序号 Top 5 分组卡 + 同步 Inter 字体与霜瓷松曜配色的离屏海报。
 */
@Composable
fun InsightsScreen(
    allTransactions: List<Transaction>,
    categoriesById: Map<String, Category>,
    savingsGoals: List<SavingsGoal>,
    monthlyBudgetCents: Long,
    listState: LazyListState = rememberLazyListState(),
    onEditTx: (Transaction) -> Unit = {},
    onOpenSavings: () -> Unit = {},
    onPosterMessage: (String) -> Unit,
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    val reducedMotion = LocalReducedMotion.current
    val fontScale = LocalDensity.current.fontScale
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var periodName by rememberSaveable { mutableStateOf(InsightPeriod.MONTH.name) }
    val period = remember(periodName) {
        InsightPeriod.entries.firstOrNull { it.name == periodName } ?: InsightPeriod.MONTH
    }
    var periodOffset by rememberSaveable { mutableIntStateOf(0) }
    var exportingPoster by remember { mutableStateOf(false) }
    val today = remember { LocalDate.now() }

    val rangeInfo = remember(period, periodOffset, today) {
        when (period) {
            InsightPeriod.WEEK -> {
                val end = today.plusWeeks(periodOffset.toLong())
                val start = end.minusDays(6)
                Triple(start.toString(), end.toString(), "${start.monthValue}/${start.dayOfMonth}–${end.monthValue}/${end.dayOfMonth}")
            }
            InsightPeriod.MONTH -> {
                val ym = YearMonth.from(today).plusMonths(periodOffset.toLong())
                Triple(ym.atDay(1).toString(), ym.atEndOfMonth().toString(), "${ym.year}年${ym.monthValue}月")
            }
            InsightPeriod.YEAR -> {
                val y = today.year + periodOffset
                Triple("$y-01-01", "$y-12-31", "${y}年")
            }
        }
    }
    val rangeFrom = rangeInfo.first
    val rangeTo = rangeInfo.second
    val shortTitle = rangeInfo.third

    val prevRangeInfo = remember(period, periodOffset, today) {
        when (period) {
            InsightPeriod.WEEK -> {
                val end = today.plusWeeks((periodOffset - 1).toLong())
                end.minusDays(6).toString() to end.toString()
            }
            InsightPeriod.MONTH -> {
                val ym = YearMonth.from(today).plusMonths((periodOffset - 1).toLong())
                ym.atDay(1).toString() to ym.atEndOfMonth().toString()
            }
            InsightPeriod.YEAR -> {
                val y = today.year + periodOffset - 1
                "$y-01-01" to "$y-12-31"
            }
        }
    }

    val scoped = remember(allTransactions, rangeFrom, rangeTo) {
        allTransactions.filter { !it.isDeleted && it.date in rangeFrom..rangeTo }
    }
    val prevScoped = remember(allTransactions, prevRangeInfo) {
        allTransactions.filter { !it.isDeleted && it.date in prevRangeInfo.first..prevRangeInfo.second }
    }
    val exactTotalExpense = remember(scoped) { Money.exactSumCents(scoped.filter { it.type == FlowType.EXPENSE }.map { it.amountCents }) }
    val totalExpense = remember(exactTotalExpense) { Money.clampSafeBigInt(exactTotalExpense) }
    val totalIncome = remember(scoped) { Money.safeSumCents(scoped.filter { it.type == FlowType.INCOME }.map { it.amountCents }) }
    val netCents = remember(scoped) {
        Money.safeSumCents(
            scoped.mapNotNull {
                when (it.type) {
                    FlowType.INCOME -> it.amountCents
                    FlowType.EXPENSE -> -it.amountCents
                    FlowType.TRANSFER -> null
                }
            }
        )
    }
    val prevExpense = remember(prevScoped) { Money.safeSumCents(prevScoped.filter { it.type == FlowType.EXPENSE }.map { it.amountCents }) }
    val prevIncome = remember(prevScoped) { Money.safeSumCents(prevScoped.filter { it.type == FlowType.INCOME }.map { it.amountCents }) }

    val buckets: List<Pair<String, Long>> = remember(scoped, period, periodOffset, today) {
        when (period) {
            InsightPeriod.WEEK -> {
                val end = today.plusWeeks(periodOffset.toLong())
                (6L downTo 0L).map { back ->
                    val d = end.minusDays(back)
                    val iso = d.toString()
                    "${d.monthValue}/${d.dayOfMonth}" to Money.safeSumCents(scoped.filter { it.type == FlowType.EXPENSE && it.date == iso }.map { it.amountCents })
                }
            }
            InsightPeriod.MONTH -> {
                val ym = YearMonth.from(today).plusMonths(periodOffset.toLong())
                val ymStr = ym.toString()
                val byDay = scoped.filter { it.type == FlowType.EXPENSE }.groupBy { it.date }.mapValues { (_, l) -> Money.safeSumCents(l.map { it.amountCents }) }
                (1..ym.lengthOfMonth()).map { day ->
                    val iso = "$ymStr-${day.toString().padStart(2, '0')}"
                    "$day" to (byDay[iso] ?: 0L)
                }
            }
            InsightPeriod.YEAR -> {
                val y = today.year + periodOffset
                (1..12).map { m ->
                    val ym = "$y-${m.toString().padStart(2, '0')}"
                    "${m}月" to Money.safeSumCents(scoped.filter { it.type == FlowType.EXPENSE && it.date.startsWith(ym) }.map { it.amountCents })
                }
            }
        }
    }

    val exactCategoryRanking = remember(scoped) {
        scoped.filter { it.type == FlowType.EXPENSE }
            .groupBy { it.categoryId }
            .map { (catId, list) -> catId to Money.exactSumCents(list.map { it.amountCents }) }
            .sortedByDescending { it.second }
    }
    val categoryRanking = remember(exactCategoryRanking) {
        exactCategoryRanking.map { (catId, bi) -> catId to Money.clampSafeBigInt(bi) }
    }
    val topExpenses = remember(scoped) {
        scoped.filter { it.type == FlowType.EXPENSE }.sortedByDescending { it.amountCents }.take(5)
    }
    val last6Months = remember(allTransactions, today, periodOffset) {
        val anchor = YearMonth.from(today).plusMonths(periodOffset.toLong())
        (5L downTo 0L).map { back ->
            val ym = anchor.minusMonths(back)
            val prefix = ym.toString()
            val inc = Money.safeSumCents(allTransactions.filter { !it.isDeleted && it.type == FlowType.INCOME && it.date.startsWith(prefix) }.map { it.amountCents })
            val exp = Money.safeSumCents(allTransactions.filter { !it.isDeleted && it.type == FlowType.EXPENSE && it.date.startsWith(prefix) }.map { it.amountCents })
            Triple("${ym.monthValue}月", inc, exp)
        }
    }
    val activityMetrics = remember(scoped, buckets, totalExpense) {
        computeInsightsActivityMetrics(scoped, buckets, totalExpense)
    }
    val activeDayCount = activityMetrics.activeDayCount

    var focusedBarIndex by remember(period, periodOffset) { mutableStateOf<Int?>(null) }
    var selectedSliceIdx by remember(period, periodOffset) { mutableStateOf<Int?>(null) }
    var focusedMonthIdx by remember(periodOffset) { mutableStateOf<Int?>(null) }

    LazyColumn(
        state = listState,
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Transparent),
        contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 12.dp, bottom = 148.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        // 1. 28sp 大标题 + 导出海报 + 胶囊周期分段
        item(key = "insights-top") {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "洞察",
                        style = RishiTheme.typography.pageTitle,
                        color = colors.inkPrimary,
                    )
                    RishiActionButton(
                        label = "导出海报",
                        loadingLabel = "生成中…",
                        state = if (exportingPoster) RishiActionState.LOADING else RishiActionState.IDLE,
                        containerColor = colors.brandWash,
                        contentColor = colors.brandInk,
                        minWidth = 92.dp,
                        minHeight = 36.dp,
                        onClick = {
                            if (exportingPoster) return@RishiActionButton
                            haptics.perform(RishiHapticTier.COMMIT)
                            exportingPoster = true
                            scope.launch {
                                val result = withContext(Dispatchers.IO) {
                                    exportReportPosterPng(
                                        context = context,
                                        title = "日拾 · ${period.label}报 · $shortTitle",
                                        subtitle = "$rangeFrom — $rangeTo",
                                        expenseCents = totalExpense,
                                        incomeCents = totalIncome,
                                        netCents = netCents,
                                        topCategories = categoryRanking.take(5).map { (id, amt) -> (categoriesById[id]?.name ?: "其他") to amt },
                                        isDark = colors.isDark,
                                    )
                                }
                                exportingPoster = false
                                onPosterMessage(result)
                            }
                        },
                    )
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    RishiSegmentedControl(
                        options = InsightPeriod.entries.map { it to it.label },
                        selected = period,
                        onSelect = {
                            if (it != period) {
                                periodName = it.name
                                periodOffset = 0
                            }
                        },
                        modifier = Modifier.width(136.dp),
                        height = 36.dp,
                    )
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(0.dp),
                    ) {
                        RishiIconButton(
                            icon = RishiIcons.Back,
                            contentDescription = "上一期",
                            tint = colors.inkSecondary,
                            iconSize = 15.dp,
                            visualSize = 30.dp,
                            minTouchSize = 42.dp,
                            onClick = {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                periodOffset -= 1
                            },
                        )
                        Text(
                            text = shortTitle,
                            style = RishiTheme.typography.itemTitle.copy(fontSize = 15.5.sp),
                            color = colors.inkPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        RishiIconButton(
                            icon = RishiIcons.ChevronRight,
                            contentDescription = "下一期",
                            tint = if (periodOffset < 0) colors.inkSecondary else colors.inkSecondary.copy(alpha = 0.35f),
                            iconSize = 15.dp,
                            visualSize = 30.dp,
                            minTouchSize = 42.dp,
                            enabled = periodOffset < 0,
                            onClick = {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                periodOffset += 1
                            },
                        )
                    }
                }
            }
        }

        // 2. 单一故事松雾主角卡（本期总支出）+ 下接 2 列 Bento 副卡（总收入 / 净结余）
        item(key = "insights-hero-bento") {
            val expDelta = formatDeltaText(totalExpense, prevExpense)
            val expIncreased = prevExpense > 0L && totalExpense > prevExpense
            val heroSize = if (fontScale > 1.18f) 30.sp else 36.sp
            val bentoIncSize = remember(totalIncome, fontScale) {
                (Money.boardMetricFontSizeSp(totalIncome, totalIncome > 0L, fontScale) * 1.15f).coerceIn(15f, 20f).sp
            }
            val bentoNetSize = remember(netCents, fontScale) {
                (Money.boardMetricFontSizeSp(netCents, netCents > 0L, fontScale) * 1.15f).coerceIn(15f, 20f).sp
            }
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                RishiHeroCard(modifier = Modifier.fillMaxWidth()) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = "${shortTitle}总支出",
                            style = RishiTheme.typography.sectionEyebrow,
                            color = colors.heroInkSecondary,
                        )
                        Surface(
                            shape = CircleShape,
                            color = if (expIncreased) colors.semanticDangerWash else colors.heroTrack,
                        ) {
                            Text(
                                text = expDelta,
                                style = RishiTheme.typography.numericMeta.copy(fontSize = 11.sp),
                                color = if (expIncreased) colors.semanticDanger else colors.heroInkPrimary,
                                modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp),
                            )
                        }
                    }
                    Spacer(Modifier.height(6.dp))
                    RollingDigitAmount(
                        cents = totalExpense,
                        color = colors.heroInkPrimary,
                        integerFontSize = heroSize,
                        integerWeight = FontWeight.Medium,
                    )
                    if (period == InsightPeriod.MONTH && monthlyBudgetCents > 0L) {
                        val ratio by animateFloatAsState(
                            targetValue = (totalExpense.toDouble() / monthlyBudgetCents.toDouble()).coerceIn(0.0, 1.0).toFloat(),
                            animationSpec = RishiMotion.gentle(reducedMotion),
                            label = "InsightBudgetRatio",
                        )
                        val over = totalExpense > monthlyBudgetCents
                        val warning = !over && Money.isAtLeastRatio(totalExpense, monthlyBudgetCents, 3L, 4L)
                        val barColor by animateColorAsState(
                            targetValue = when {
                                over -> colors.heroDanger
                                warning -> colors.heroWarning
                                else -> colors.heroAccent
                            },
                            animationSpec = RishiMotion.tweenPaper(reducedMotion),
                            label = "InsightBudgetColor",
                        )
                        val usedPct = ((totalExpense.toDouble() * 100.0) / monthlyBudgetCents.toDouble()).roundToInt()
                        Spacer(Modifier.height(14.dp))
                        Box(modifier = Modifier.fillMaxWidth().height(6.dp).clip(CircleShape).background(colors.heroTrack)) {
                            Box(modifier = Modifier.fillMaxWidth(ratio).height(6.dp).clip(CircleShape).background(barColor))
                        }
                        Spacer(Modifier.height(8.dp))
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = "月预算已用 ${usedPct}%",
                                style = RishiTheme.typography.caption,
                                color = colors.heroInkSecondary,
                            )
                            Text(
                                text = if (over) "超支 ${Money.formatPlain(totalExpense - monthlyBudgetCents)}" else "余量 ${Money.formatPlain(monthlyBudgetCents - totalExpense)}",
                                style = RishiTheme.typography.numericMeta.copy(fontSize = 11.5.sp),
                                color = if (over) colors.heroDanger else colors.heroInkPrimary,
                            )
                        }
                    }
                }

                // 下接 2 列 Bento 副卡
                Row(
                    modifier = Modifier.fillMaxWidth().height(IntrinsicSize.Min),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    RishiCard(
                        modifier = Modifier.weight(1f).fillMaxHeight(),
                        shape = RoundedCornerShape(RishiRadius.tile),
                        contentPadding = PaddingValues(15.dp),
                    ) {
                        Text("总收入", style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.Medium), color = colors.inkSecondary)
                        Spacer(Modifier.height(6.dp))
                        RollingDigitAmount(
                            cents = totalIncome,
                            showPlusSign = totalIncome > 0L,
                            color = if (totalIncome > 0L) colors.semanticIncome else colors.inkPrimary,
                            integerFontSize = bentoIncSize,
                            integerWeight = FontWeight.SemiBold,
                        )
                        Spacer(Modifier.height(4.dp))
                        Text(formatDeltaText(totalIncome, prevIncome), style = RishiTheme.typography.caption, color = colors.inkTertiary, maxLines = 1)
                    }
                    RishiCard(
                        modifier = Modifier.weight(1f).fillMaxHeight(),
                        shape = RoundedCornerShape(RishiRadius.tile),
                        contentPadding = PaddingValues(15.dp),
                    ) {
                        Text("净结余", style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.Medium), color = colors.inkSecondary)
                        Spacer(Modifier.height(6.dp))
                        RollingDigitAmount(
                            cents = netCents,
                            showPlusSign = netCents > 0L,
                            color = if (netCents > 0L) colors.semanticIncome else colors.inkPrimary,
                            integerFontSize = bentoNetSize,
                            integerWeight = FontWeight.SemiBold,
                        )
                        Spacer(Modifier.height(4.dp))
                        Text(
                            text = "${scoped.size} 笔 · 活跃 $activeDayCount 天",
                            style = RishiTheme.typography.caption,
                            color = colors.inkTertiary,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
        }

        // 3. Apple Health 风格胶囊日粒度趋势图（非零日保底 4dp 圆帽防异常大额压扁其余日子）
        item(key = "insights-chart") {
            val activeBucket = focusedBarIndex?.let { buckets.getOrNull(it) }
            val maxVal = buckets.maxOfOrNull { it.second } ?: 0L
            val peakIdx = remember(buckets) {
                if (buckets.none { it.second > 0L }) -1 else buckets.indices.maxByOrNull { buckets[it].second } ?: -1
            }
            val scaleMax = maxVal.coerceAtLeast(100L)
            val avgUnitLabel = if (period == InsightPeriod.YEAR) "月均" else "日均"
            val avgVal = if (maxVal > 0L) {
                if (period == InsightPeriod.YEAR) activityMetrics.chartBucketAvgCents else activityMetrics.activeDayAvgCents
            } else {
                0L
            }
            val textMeasurer = rememberTextMeasurer()
            val axisLabelStyle = RishiTheme.typography.numericMeta.copy(fontSize = 9.5.sp, color = colors.inkTertiary)
            val axisLabelFocusedStyle = axisLabelStyle.copy(color = colors.brandInk, fontWeight = FontWeight.SemiBold)
            val avgTagStyle = RishiTheme.typography.numericMeta.copy(fontSize = 9.5.sp, color = colors.toneGold, fontWeight = FontWeight.Medium)
            val labelIndices = remember(buckets.size) {
                when {
                    buckets.size <= 7 -> buckets.indices.toList()
                    buckets.size <= 12 -> listOf(0, 2, 4, 6, 8, 10, 11)
                    else -> listOf(0, 4, 9, 14, 19, 24, buckets.lastIndex)
                }.distinct().filter { it in buckets.indices }
            }

            RishiCard(modifier = Modifier.fillMaxWidth(), contentPadding = PaddingValues(18.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = when (period) {
                            InsightPeriod.MONTH -> "每日支出节奏"
                            InsightPeriod.YEAR -> "月度支出趋势"
                            InsightPeriod.WEEK -> "支出趋势"
                        },
                        style = RishiTheme.typography.sectionTitle,
                        color = colors.inkPrimary,
                    )
                    Text(
                        text = activeBucket?.let {
                            val lbl = if (period == InsightPeriod.MONTH) "${it.first}日" else it.first
                            "$lbl · ${Money.formatPlain(it.second)}"
                        } ?: if (maxVal > 0L) "$avgUnitLabel ${Money.formatPlain(avgVal)}" else "暂无支出",
                        style = RishiTheme.typography.numericMeta.copy(fontSize = 11.5.sp),
                        color = if (activeBucket != null) colors.brandInk else colors.inkTertiary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Spacer(Modifier.height(12.dp))

                val barPeakOrFocusedColor = colors.brandAccent
                val barAboveAvgColor = colors.brandAccent.copy(alpha = if (colors.isDark) 0.54f else 0.42f)
                val barNormalColor = colors.inkTertiary.copy(alpha = if (colors.isDark) 0.46f else 0.36f)
                val zeroColor = colors.outlineSubtle.copy(alpha = 0.45f)
                val guideColor = colors.brandInk
                val gridColor = colors.outlineSubtle
                val avgLineColor = colors.toneGold
                val avgBadgeBg = colors.surfaceTinted.copy(alpha = 0.94f)
                val yMaxLabel = formatCompactYAxis(maxVal)
                val yMidLabel = formatCompactYAxis(maxVal / 2L)
                val avgTagText = if (avgVal > 0L) "$avgUnitLabel ${formatCompactChineseYuan(avgVal)}" else ""

                Canvas(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(158.dp)
                        .pointerInput(buckets) {
                            detectTapGestures { offset ->
                                if (buckets.isNotEmpty()) {
                                    val chartLeft = 46.dp.toPx()
                                    val chartW = (size.width - chartLeft).coerceAtLeast(1f)
                                    val idx = (((offset.x - chartLeft).coerceIn(0f, chartW) / chartW) * buckets.size).toInt().coerceIn(0, buckets.lastIndex)
                                    focusedBarIndex = if (focusedBarIndex == idx) null else idx
                                    haptics.perform(RishiHapticTier.KEY_TAP)
                                }
                            }
                        }
                        .pointerInput(buckets) {
                            detectHorizontalDragGestures { change, _ ->
                                if (buckets.isNotEmpty()) {
                                    val chartLeft = 46.dp.toPx()
                                    val chartW = (size.width - chartLeft).coerceAtLeast(1f)
                                    val idx = (((change.position.x - chartLeft).coerceIn(0f, chartW) / chartW) * buckets.size).toInt().coerceIn(0, buckets.lastIndex)
                                    if (focusedBarIndex != idx) {
                                        focusedBarIndex = idx
                                        haptics.perform(RishiHapticTier.KEY_TAP)
                                    }
                                }
                            }
                        },
                ) {
                    if (buckets.isEmpty()) return@Canvas
                    val leftAxisPx = 40.dp.toPx()
                    val axisGapPx = 6.dp.toPx()
                    val chartLeft = leftAxisPx + axisGapPx
                    val chartW = (size.width - chartLeft).coerceAtLeast(1f)
                    val topPad = 14.dp.toPx()
                    val xAxisHeightPx = 22.dp.toPx()
                    val chartH = (size.height - topPad - xAxisHeightPx).coerceAtLeast(1f)
                    val baseY = size.height - xAxisHeightPx
                    val midY = topPad + chartH * 0.5f
                    val dash = PathEffect.dashPathEffect(floatArrayOf(5f, 7f), 0f)

                    drawLine(gridColor.copy(alpha = 0.65f), Offset(chartLeft, topPad), Offset(size.width, topPad), strokeWidth = 1f, pathEffect = dash)
                    drawLine(gridColor.copy(alpha = 0.65f), Offset(chartLeft, midY), Offset(size.width, midY), strokeWidth = 1f, pathEffect = dash)
                    drawLine(gridColor, Offset(chartLeft, baseY), Offset(size.width, baseY), strokeWidth = 1.2f)

                    listOf(topPad to yMaxLabel, midY to yMidLabel, baseY to "0").forEach { (lineY, label) ->
                        val measured = textMeasurer.measure(label, style = axisLabelStyle)
                        drawText(
                            textLayoutResult = measured,
                            topLeft = Offset(
                                x = (leftAxisPx - measured.size.width).coerceAtLeast(0f),
                                y = lineY - measured.size.height / 2f,
                            ),
                        )
                    }

                    val avgLineY = if (avgVal > 0L) {
                        val avgRatio = (avgVal.toFloat() / scaleMax.toFloat()).coerceIn(0f, 1f)
                        val avgY = baseY - chartH * avgRatio
                        drawLine(
                            color = avgLineColor.copy(alpha = 0.85f),
                            start = Offset(chartLeft, avgY),
                            end = Offset(size.width, avgY),
                            strokeWidth = 1.6f,
                            pathEffect = PathEffect.dashPathEffect(floatArrayOf(7f, 6f), 0f),
                        )
                        avgY
                    } else null

                    val step = chartW / buckets.size
                    val barWidth = (step * if (buckets.size > 15) 0.58f else 0.42f).coerceIn(4.5f, 26f)
                    val radius = (barWidth / 2f).coerceAtMost(9f)
                    val minNonZeroH = 6.dp.toPx()

                    buckets.forEachIndexed { idx, (_, cents) ->
                        val ratio = if (cents > 0L) (cents.toFloat() / scaleMax.toFloat()).coerceIn(0f, 1f) else 0f
                        val barH = if (cents > 0L) maxOf(minNonZeroH, chartH * ratio) else 2.5f
                        val x = chartLeft + idx * step + (step - barWidth) / 2f
                        val y = baseY - barH
                        val isFocused = focusedBarIndex == idx
                        val isHighlight = isFocused || (focusedBarIndex == null && idx == peakIdx)
                        if (isFocused) {
                            drawLine(guideColor.copy(alpha = 0.48f), Offset(x + barWidth / 2f, topPad), Offset(x + barWidth / 2f, baseY), strokeWidth = 1.4f)
                        }
                        drawRoundRect(
                            color = when {
                                cents <= 0L -> zeroColor
                                isHighlight -> barPeakOrFocusedColor
                                avgVal > 0L && cents > avgVal -> barAboveAvgColor
                                else -> barNormalColor
                            },
                            topLeft = Offset(x, y),
                            size = Size(barWidth, barH),
                            cornerRadius = CornerRadius(radius, radius),
                        )
                    }

                    if (avgLineY != null && avgTagText.isNotEmpty()) {
                        val padH = 6.dp.toPx()
                        val padV = 2.dp.toPx()
                        val availPlotW = (size.width - chartLeft).coerceAtLeast(0f)
                        val maxTextW = kotlin.math.floor((availPlotW - padH * 2f).toDouble()).toInt()
                        if (maxTextW > 0) {
                            val avgMeasured = textMeasurer.measure(
                                text = avgTagText,
                                style = avgTagStyle,
                                overflow = TextOverflow.Ellipsis,
                                softWrap = false,
                                maxLines = 1,
                                constraints = Constraints(maxWidth = maxTextW),
                            )
                            val badgeW = avgMeasured.size.width + padH * 2f
                            val badgeH = avgMeasured.size.height + padV * 2f
                            val anchorIdx = focusedBarIndex ?: peakIdx
                            val anchorOnRight = anchorIdx >= buckets.size / 2
                            val badgeLayout = computeAvgBadgeHorizontalLayout(
                                canvasWidth = size.width,
                                chartLeft = chartLeft,
                                rawBadgeWidth = badgeW,
                                preferLeft = anchorOnRight,
                                leftInset = 4.dp.toPx(),
                            )
                            if (badgeLayout != null) {
                                val badgeY = (avgLineY - badgeH - 3.dp.toPx())
                                    .coerceIn(0f, (size.height - badgeH).coerceAtLeast(0f))
                                drawRoundRect(
                                    color = avgBadgeBg,
                                    topLeft = Offset(badgeLayout.x, badgeY),
                                    size = Size(badgeLayout.width, badgeH),
                                    cornerRadius = CornerRadius(badgeH / 2f, badgeH / 2f),
                                )
                                drawText(
                                    textLayoutResult = avgMeasured,
                                    topLeft = Offset(badgeLayout.x + padH, badgeY + padV),
                                )
                            }
                        }
                    }

                    labelIndices.forEach { idx ->
                        val raw = buckets[idx].first
                        val txt = if (period == InsightPeriod.MONTH) "${raw}日" else raw
                        val measured = textMeasurer.measure(
                            text = txt,
                            style = if (focusedBarIndex == idx) axisLabelFocusedStyle else axisLabelStyle,
                        )
                        val cx = chartLeft + idx * step + step / 2f
                        val drawX = (cx - measured.size.width / 2f).coerceIn(chartLeft, (size.width - measured.size.width).coerceAtLeast(chartLeft))
                        drawText(textLayoutResult = measured, topLeft = Offset(drawX, baseY + 6.dp.toPx()))
                    }
                }
            }
        }

        // 4. 莫兰迪矿物色精雕环图 + 排行明细
        item(key = "insights-categories") {
            if (categoryRanking.isEmpty()) {
                RishiEmptyState(
                    icon = RishiIcons.Journal,
                    title = "该时段暂无支出记录",
                    subtitle = "切换至其他周期，或记一笔后查看分类占比与趋势。",
                )
            } else {
                RishiCard(modifier = Modifier.fillMaxWidth(), contentPadding = PaddingValues(18.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("支出构成", style = RishiTheme.typography.sectionTitle, color = colors.inkPrimary)
                        Text("${categoryRanking.size} 项分类", style = RishiTheme.typography.caption, color = colors.inkTertiary)
                    }
                    Spacer(Modifier.height(14.dp))
                    val exactDenomBd = exactTotalExpense.max(BigInteger.ONE).toBigDecimal()
                    val top5 = exactCategoryRanking.take(5)
                    val rest = exactCategoryRanking.drop(5)
                    val donutSlices = buildList {
                        top5.forEach { (catId, exactBi) ->
                            val cat = categoriesById[catId]
                            add(Triple(cat?.name ?: "其他", exactBi, colors.categoryColor(cat?.colorToken)))
                        }
                        if (rest.isNotEmpty()) {
                            val restSum = rest.fold(BigInteger.ZERO) { acc, pair -> acc.add(pair.second) }
                            add(Triple("其余 ${rest.size} 项", restSum, colors.inkTertiary))
                        }
                    }
                    val slicePercents = computeNormalizedPercents(donutSlices.map { it.second }, exactTotalExpense)
                    val activeSlice = selectedSliceIdx?.let { donutSlices.getOrNull(it) }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(16.dp),
                    ) {
                        Box(modifier = Modifier.size(112.dp), contentAlignment = Alignment.Center) {
                            val trackColor = colors.surfaceTinted
                            Canvas(modifier = Modifier.fillMaxSize().padding(7.dp)) {
                                val baseStrokePx = 11.dp.toPx()
                                val focusStrokePx = 13.5.dp.toPx()
                                drawArc(
                                    color = trackColor,
                                    startAngle = 0f,
                                    sweepAngle = 360f,
                                    useCenter = false,
                                    style = Stroke(width = baseStrokePx),
                                )
                                var startAngle = -90f
                                donutSlices.forEachIndexed { idx, (_, exactBi, sliceColor) ->
                                    val sweep = exactBi.toBigDecimal().multiply(BigDecimal(360))
                                        .divide(exactDenomBd, 4, RoundingMode.HALF_UP).toFloat()
                                    if (sweep > 1.5f) {
                                        val isSelected = selectedSliceIdx == idx
                                        val alpha = if (selectedSliceIdx == null || isSelected) 1f else 0.30f
                                        drawArc(
                                            color = sliceColor.copy(alpha = alpha),
                                            startAngle = startAngle,
                                            sweepAngle = (sweep - 3.6f).coerceAtLeast(1.2f),
                                            useCenter = false,
                                            style = Stroke(width = if (isSelected) focusStrokePx else baseStrokePx, cap = StrokeCap.Butt),
                                        )
                                        startAngle += sweep
                                    }
                                }
                            }
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                modifier = Modifier.padding(horizontal = 14.dp),
                            ) {
                                Text(
                                    text = activeSlice?.first ?: "总支出",
                                    style = RishiTheme.typography.caption.copy(fontSize = 10.sp),
                                    color = colors.inkTertiary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    text = formatCompactChineseYuan(activeSlice?.let { Money.clampSafeBigInt(it.second) } ?: totalExpense),
                                    style = RishiTheme.typography.numericMeta.copy(fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold),
                                    color = colors.inkPrimary,
                                    maxLines = 1,
                                )
                            }
                        }
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            donutSlices.forEachIndexed { idx, (name, _, sliceColor) ->
                                val isSelected = selectedSliceIdx == idx
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(RishiRadius.xs))
                                        .background(if (isSelected) colors.surfaceTinted else Color.Transparent)
                                        .clickable {
                                            haptics.perform(RishiHapticTier.KEY_TAP)
                                            selectedSliceIdx = if (isSelected) null else idx
                                        }
                                        .padding(horizontal = 7.dp, vertical = 4.dp),
                                ) {
                                    Box(modifier = Modifier.size(7.dp).clip(CircleShape).background(sliceColor))
                                    Spacer(Modifier.width(8.dp))
                                    Text(
                                        text = name,
                                        style = RishiTheme.typography.caption.copy(
                                            color = if (isSelected) colors.inkPrimary else colors.inkSecondary,
                                            fontWeight = if (isSelected) FontWeight.Medium else FontWeight.Normal,
                                        ),
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f),
                                    )
                                    Text(
                                        text = "${slicePercents[idx]}%",
                                        style = RishiTheme.typography.numericMeta.copy(
                                            fontSize = 11.5.sp,
                                            fontWeight = if (isSelected) FontWeight.SemiBold else FontWeight.Medium,
                                        ),
                                        color = if (isSelected) colors.inkPrimary else colors.inkTertiary,
                                    )
                                }
                            }
                        }
                    }

                    Spacer(Modifier.height(14.dp))
                    RishiHairlineDivider()
                    Spacer(Modifier.height(12.dp))
                    val barItemsExact = exactCategoryRanking.take(8)
                    val barPercents = computeNormalizedPercents(barItemsExact.map { it.second }, exactTotalExpense)
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        barItemsExact.forEachIndexed { idx, (catId, exactBi) ->
                            val cents = Money.clampSafeBigInt(exactBi)
                            val cat = categoriesById[catId]
                            val pct = exactBi.toBigDecimal().divide(exactDenomBd, 6, RoundingMode.HALF_UP).toFloat().coerceIn(0f, 1f)
                            val animatedPct by animateFloatAsState(pct, RishiMotion.gentle(reducedMotion), label = "InsightCatBar_$catId")
                            val tint = colors.categoryColor(cat?.colorToken)
                            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                                CategoryBadge(iconKey = cat?.icon, colorToken = cat?.colorToken, size = 32.dp, iconSize = 16.dp)
                                Spacer(Modifier.width(10.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                        Text(
                                            text = cat?.name ?: "其他",
                                            style = RishiTheme.typography.bodyMeta.copy(fontWeight = FontWeight.Medium),
                                            color = colors.inkPrimary,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f),
                                        )
                                        Text(
                                            text = "${Money.formatPlain(cents)} · ${barPercents[idx]}%",
                                            style = RishiTheme.typography.numericMeta.copy(fontSize = 11.5.sp),
                                            color = colors.inkSecondary,
                                        )
                                    }
                                    Spacer(Modifier.height(5.dp))
                                    Box(modifier = Modifier.fillMaxWidth().height(5.dp).clip(CircleShape).background(colors.surfaceTinted)) {
                                        Box(modifier = Modifier.fillMaxWidth(animatedPct).height(5.dp).clip(CircleShape).background(tint))
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // 5. 近 6 个月收支对照（圆角胶囊双柱）
        item(key = "insights-6m") {
            val rawMax6m = last6Months.maxOfOrNull { maxOf(it.second, it.third) } ?: 0L
            val scaleMax6m = rawMax6m.coerceAtLeast(100L)
            val focused6m = focusedMonthIdx?.let { last6Months.getOrNull(it) }
            RishiCard(modifier = Modifier.fillMaxWidth(), contentPadding = PaddingValues(18.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("近六个月收支对照", style = RishiTheme.typography.sectionTitle, color = colors.inkPrimary)
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                        LegendDot(colors.semanticIncome, "收入")
                        LegendDot(colors.catFood, "支出")
                    }
                }
                Spacer(Modifier.height(4.dp))
                Text(
                    text = focused6m?.let {
                        "${it.first} · 收入 +${Money.formatPlain(it.second)} · 支出 ${Money.formatPlain(it.third)}"
                    } ?: formatLast6MonthsSummary(rawMax6m),
                    style = RishiTheme.typography.numericMeta.copy(fontSize = 11.5.sp),
                    color = if (focused6m != null) colors.brandInk else colors.inkTertiary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(12.dp))
                Row(
                    modifier = Modifier.fillMaxWidth().height(102.dp),
                    horizontalArrangement = Arrangement.SpaceAround,
                    verticalAlignment = Alignment.Bottom,
                ) {
                    last6Months.forEachIndexed { idx, (label, inc, exp) ->
                        val isSelected = focusedMonthIdx == idx
                        val isLatest = idx == last6Months.lastIndex
                        val incTarget = if (inc > 0L) (68f * (inc.toFloat() / scaleMax6m.toFloat())).dp.coerceAtLeast(6.dp) else 3.dp
                        val expTarget = if (exp > 0L) (68f * (exp.toFloat() / scaleMax6m.toFloat())).dp.coerceAtLeast(6.dp) else 3.dp
                        val incH by animateDpAsState(incTarget, RishiMotion.gentle(reducedMotion), label = "6mInc_$idx")
                        val expH by animateDpAsState(expTarget, RishiMotion.gentle(reducedMotion), label = "6mExp_$idx")
                        val highlightMonth = isSelected || (focusedMonthIdx == null && isLatest)
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.Bottom,
                            modifier = Modifier
                                .clip(RoundedCornerShape(RishiRadius.xs))
                                .background(if (isSelected) colors.surfaceTinted else Color.Transparent)
                                .clickable {
                                    haptics.perform(RishiHapticTier.KEY_TAP)
                                    focusedMonthIdx = if (isSelected) null else idx
                                }
                                .padding(horizontal = 6.dp, vertical = 4.dp),
                        ) {
                            Row(
                                modifier = Modifier.height(70.dp),
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                                verticalAlignment = Alignment.Bottom,
                            ) {
                                Box(
                                    modifier = Modifier
                                        .width(10.dp)
                                        .height(incH)
                                        .clip(CircleShape)
                                        .background(if (inc > 0L) colors.semanticIncome.copy(alpha = if (highlightMonth) 1f else 0.56f) else colors.outlineSubtle),
                                )
                                Box(
                                    modifier = Modifier
                                        .width(10.dp)
                                        .height(expH)
                                        .clip(CircleShape)
                                        .background(
                                            when {
                                                exp <= 0L -> colors.outlineSubtle
                                                highlightMonth -> colors.catFood
                                                else -> colors.catFood.copy(alpha = if (colors.isDark) 0.52f else 0.44f)
                                            },
                                        ),
                                )
                            }
                            Spacer(Modifier.height(5.dp))
                            Text(
                                text = label,
                                style = RishiTheme.typography.caption.copy(
                                    fontSize = 10.5.sp,
                                    fontWeight = if (isSelected) FontWeight.Medium else FontWeight.Normal,
                                ),
                                color = if (isSelected) colors.brandInk else colors.inkTertiary,
                            )
                        }
                    }
                }
            }
        }

        // 6. 最大 5 笔支出（优雅 01–05 等宽序号排行，取代重复彩色图标堆叠）
        if (topExpenses.isNotEmpty()) {
            item(key = "insights-top5") {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("最大五笔支出", style = RishiTheme.typography.sectionTitle, color = colors.inkPrimary)
                        Text("${topExpenses.size} 笔", style = RishiTheme.typography.caption, color = colors.inkTertiary)
                    }
                    RishiGroupedCard {
                        topExpenses.forEachIndexed { idx, tx ->
                            if (idx > 0) RishiHairlineDivider(insetStart = 52.dp)
                            val cat = categoriesById[tx.categoryId]
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .heightIn(min = 56.dp)
                                    .clickable {
                                        haptics.perform(RishiHapticTier.KEY_TAP)
                                        onEditTx(tx)
                                    }
                                    .padding(horizontal = 16.dp, vertical = 11.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    text = "0${idx + 1}",
                                    style = RishiTheme.typography.numericMeta.copy(
                                        fontSize = 13.sp,
                                        fontWeight = FontWeight.SemiBold,
                                    ),
                                    color = if (idx == 0) colors.brandInk else colors.inkTertiary,
                                    modifier = Modifier.width(26.dp),
                                )
                                Spacer(Modifier.width(10.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = tx.note.ifBlank { cat?.name ?: "支出" },
                                        style = RishiTheme.typography.itemTitle.copy(fontSize = 14.5.sp),
                                        color = colors.inkPrimary,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    Text(
                                        text = "${tx.date} · ${cat?.name ?: "其他"}",
                                        style = RishiTheme.typography.caption,
                                        color = colors.inkTertiary,
                                    )
                                }
                                Text(
                                    text = "-${Money.formatPlain(tx.amountCents)}",
                                    style = RishiTheme.typography.numericItem.copy(fontSize = 14.5.sp),
                                    color = colors.inkPrimary,
                                )
                                Spacer(Modifier.width(4.dp))
                                Icon(
                                    imageVector = RishiIcons.ChevronRight,
                                    contentDescription = "编辑账目",
                                    tint = colors.inkTertiary.copy(alpha = 0.65f),
                                    modifier = Modifier.size(14.dp),
                                )
                            }
                        }
                    }
                }
            }
        }

        // 7. 攒钱进度总览
        if (savingsGoals.isNotEmpty()) {
            item(key = "insights-goals") {
                RishiCard(modifier = Modifier.fillMaxWidth(), contentPadding = PaddingValues(18.dp), onClick = onOpenSavings) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("攒钱目标进度", style = RishiTheme.typography.sectionTitle, color = colors.inkPrimary)
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text("去管理", style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.Medium), color = colors.brandInk)
                            Icon(RishiIcons.ChevronRight, contentDescription = null, tint = colors.brandInk, modifier = Modifier.size(13.dp))
                        }
                    }
                    Spacer(Modifier.height(12.dp))
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        savingsGoals.take(3).forEach { goal ->
                            val ratio = if (goal.targetCents > 0L) (goal.currentCents.toFloat() / goal.targetCents.toFloat()).coerceIn(0f, 1f) else 0f
                            val animRatio by animateFloatAsState(ratio, RishiMotion.gentle(reducedMotion), label = "InsightGoal_${goal.id}")
                            Column {
                                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                    Text(goal.name, style = RishiTheme.typography.bodyMeta, color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                                    Text("${Money.formatPlain(goal.currentCents)} / ${Money.formatPlain(goal.targetCents)}", style = RishiTheme.typography.numericMeta.copy(fontSize = 11.5.sp), color = colors.semanticIncome)
                                }
                                Spacer(Modifier.height(5.dp))
                                Box(modifier = Modifier.fillMaxWidth().height(5.dp).clip(CircleShape).background(colors.surfaceTinted)) {
                                    Box(modifier = Modifier.fillMaxWidth(animRatio).height(5.dp).clip(CircleShape).background(colors.semanticIncome))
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
private fun LegendDot(color: Color, label: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        Box(modifier = Modifier.size(7.dp).clip(CircleShape).background(color))
        Text(label, style = RishiTheme.typography.caption.copy(fontSize = 11.sp), color = RishiTheme.colors.inkTertiary)
    }
}

private fun formatDeltaText(current: Long, previous: Long): String {
    if (previous <= 0L) return if (current > 0L) "上期无" else "持平"
    val diff = current - previous
    if (diff == 0L) return "持平"
    val pct = ((abs(diff).toDouble() * 100.0) / previous.toDouble()).roundToInt()
    return if (diff > 0L) "较上期+$pct%" else "较上期-$pct%"
}

private fun formatCompactYAxis(cents: Long): String {
    if (cents <= 0L) return "0"
    val y = cents / 100.0
    return when {
        y >= 10_000 -> "${String.format(Locale.US, "%.1f", y / 10_000.0).removeSuffix(".0")}万"
        y >= 1_000 -> "${String.format(Locale.US, "%.1f", y / 1_000.0).removeSuffix(".0")}k"
        else -> "${Math.round(y)}"
    }
}

private fun formatCompactChineseYuan(cents: Long): String {
    if (cents <= 0L) return "¥0"
    val y = cents / 100.0
    return if (y >= 10_000.0) {
        "¥${String.format(Locale.US, "%.1f", y / 10_000.0).removeSuffix(".0")}万"
    } else {
        "¥${NumberFormat.getIntegerInstance(Locale.CHINA).format(Math.round(y))}"
    }
}

private fun exportReportPosterPng(
    context: Context,
    title: String,
    subtitle: String,
    expenseCents: Long,
    incomeCents: Long,
    netCents: Long,
    topCategories: List<Pair<String, Long>>,
    isDark: Boolean,
): String = runCatching {
    val width = 1080
    val height = 1480
    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    val canvas = android.graphics.Canvas(bitmap)
    // 与 v4 霜瓷浅色 / 炭曜暗色 100% 同源对齐
    val bgColor = if (isDark) 0xFF0C0C0E.toInt() else 0xFFF5F5F2.toInt()
    val cardColor = if (isDark) 0xFF161618.toInt() else 0xFFFFFFFF.toInt()
    val lineColor = if (isDark) 0xFF26262B.toInt() else 0xFFE8E6E0.toInt()
    val inkPrimary = if (isDark) 0xFFF3F3EF.toInt() else 0xFF161614.toInt()
    val inkSecondary = if (isDark) 0xFFA2A09A.toInt() else 0xFF5C5A54.toInt()
    val accent = if (isDark) 0xFF4CD1B4.toInt() else 0xFF0E6B5C.toInt()
    val stampBg = if (isDark) 0xFF132622.toInt() else 0xFF0E6B5C.toInt()
    val stampFg = if (isDark) 0xFF56D8BC.toInt() else 0xFFFFFFFF.toInt()
    val incomeColor = if (isDark) 0xFF4AD696.toInt() else 0xFF16754A.toInt()

    val numTypeface = runCatching { ResourcesCompat.getFont(context, R.font.inter_var) }.getOrNull() ?: Typeface.SANS_SERIF
    val uiBoldTypeface = runCatching { ResourcesCompat.getFont(context, R.font.harmonyos_sans_sc_bold) }.getOrNull() ?: Typeface.DEFAULT_BOLD
    val uiRegTypeface = runCatching { ResourcesCompat.getFont(context, R.font.harmonyos_sans_sc_regular) }.getOrNull() ?: Typeface.SANS_SERIF

    canvas.drawColor(bgColor)
    val cardPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = cardColor }
    val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = lineColor
        style = Paint.Style.STROKE
        strokeWidth = 2f
    }
    canvas.drawRoundRect(68f, 92f, width - 68f, height - 92f, 52f, 52f, cardPaint)
    canvas.drawRoundRect(68f, 92f, width - 68f, height - 92f, 52f, 52f, strokePaint)

    val accentPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = accent }
    val stampPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = stampBg }

    // 右上角松青印章
    canvas.drawRoundRect(width - 210f, 152f, width - 128f, 234f, 24f, 24f, stampPaint)
    val sealText = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = stampFg
        textSize = 34f
        textAlign = Paint.Align.CENTER
        typeface = uiBoldTypeface
    }
    canvas.drawText("日拾", width - 169f, 206f, sealText)

    val titlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = inkPrimary
        textSize = 46f
        typeface = uiBoldTypeface
    }
    val subPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = inkSecondary
        textSize = 30f
        typeface = uiRegTypeface
    }
    val heroNumPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = inkPrimary
        textSize = 96f
        typeface = Typeface.create(numTypeface, Typeface.NORMAL)
    }
    val amountRightPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = inkPrimary
        textSize = 38f
        textAlign = Paint.Align.RIGHT
        typeface = numTypeface
    }

    canvas.drawText(title, 128f, 198f, titlePaint)
    canvas.drawText(subtitle, 128f, 250f, subPaint)
    canvas.drawLine(128f, 294f, width - 128f, 294f, strokePaint)

    canvas.drawText("总支出", 128f, 366f, subPaint)
    canvas.drawText(Money.formatPlain(expenseCents), 128f, 470f, heroNumPaint)

    canvas.drawText("总收入", 128f, 558f, subPaint)
    canvas.drawText("+${Money.formatPlain(incomeCents)}", 250f, 558f, subPaint.apply { color = incomeColor; typeface = numTypeface })
    canvas.drawText("净结余  ${Money.formatPlain(netCents)}", 560f, 558f, subPaint.apply { color = inkSecondary; typeface = numTypeface })

    canvas.drawLine(128f, 616f, width - 128f, 616f, strokePaint)
    var y = 696f
    canvas.drawText("主要支出分类", 128f, y, titlePaint.apply { textSize = 38f })
    y += 82f
    val maxAmt = (topCategories.maxOfOrNull { it.second } ?: 1L).coerceAtLeast(1L)
    topCategories.forEachIndexed { idx, (name, cents) ->
        val safeName = if (name.length > 12) name.take(12) + "…" else name
        canvas.drawText("0${idx + 1}  $safeName", 128f, y, subPaint.apply { color = inkPrimary; textSize = 36f; typeface = uiRegTypeface })
        canvas.drawText(Money.formatPlain(cents), width - 128f, y, amountRightPaint)
        val barW = ((width - 256f) * (cents.toFloat() / maxAmt.toFloat())).coerceAtLeast(24f)
        canvas.drawRoundRect(128f, y + 20f, width - 128f, y + 34f, 7f, 7f, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = lineColor })
        canvas.drawRoundRect(128f, y + 20f, 128f + barW, y + 34f, 7f, 7f, accentPaint)
        y += 108f
    }

    canvas.drawLine(128f, height - 220f, width - 128f, height - 220f, strokePaint)
    canvas.drawText("日拾 · 离线加密账本 · ${DateUtils.todayIso()}", 128f, height - 156f, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = inkSecondary; textSize = 26f; typeface = uiRegTypeface })

    val exportsDir = File(context.filesDir, "exports").apply { mkdirs() }
    exportsDir.listFiles { f -> f.name.startsWith("rishi-report-") && f.name.endsWith(".png") }
        ?.sortedByDescending { it.lastModified() }
        ?.drop(3)
        ?.forEach { it.delete() }
    val outFile = File(exportsDir, "rishi-report-${System.currentTimeMillis()}.png")
    FileOutputStream(outFile).use { bitmap.compress(Bitmap.CompressFormat.PNG, 95, it) }
    bitmap.recycle()

    val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", outFile)
    val shareIntent = Intent(Intent.ACTION_SEND).apply {
        type = "image/png"
        putExtra(Intent.EXTRA_STREAM, uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    runCatching { context.startActivity(Intent.createChooser(shareIntent, "分享日拾报告海报").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    "已导出报告海报：${outFile.name}"
}.getOrElse { "导出报告海报失败：${it.message}" }

private fun computeNormalizedPercents(values: List<BigInteger>, total: BigInteger): List<Int> {
    if (values.isEmpty() || total <= BigInteger.ZERO) return values.map { 0 }
    val totalBd = total.toBigDecimal()
    val raw = values.map {
        it.toBigDecimal().multiply(BigDecimal(100)).divide(totalBd, 6, RoundingMode.HALF_UP).toDouble()
    }
    val floors = raw.map { kotlin.math.floor(it).toInt() }.toMutableList()
    val covered = values.fold(BigInteger.ZERO) { acc, v -> acc.add(v) }
    val targetSum = if (covered >= total) {
        100
    } else {
        covered.toBigDecimal().multiply(BigDecimal(100)).divide(totalBd, 0, RoundingMode.HALF_UP).toInt()
    }
    var remainder = (targetSum - floors.sum()).coerceAtLeast(0)
    val order = raw.indices.sortedByDescending { raw[it] - floors[it] }
    for (idx in order) {
        if (remainder <= 0) break
        floors[idx] += 1
        remainder -= 1
    }
    return floors
}

internal data class AvgBadgeHorizontalLayout(
    val x: Float,
    val width: Float,
)

/**
 * 计算均值标签在图表绘图区 `[chartLeft, canvasWidth]` 内的水平位置与宽度，
 * 严格保证 `x >= chartLeft` 且 `x + width <= canvasWidth`（可用绘图宽度不足时返回 null）。
 */
internal fun computeAvgBadgeHorizontalLayout(
    canvasWidth: Float,
    chartLeft: Float,
    rawBadgeWidth: Float,
    preferLeft: Boolean,
    leftInset: Float,
): AvgBadgeHorizontalLayout? {
    if (!canvasWidth.isFinite() || !chartLeft.isFinite() || !rawBadgeWidth.isFinite() || !leftInset.isFinite()) {
        return null
    }
    if (canvasWidth <= 0f || rawBadgeWidth <= 0f) return null
    val minX = chartLeft.coerceIn(0f, canvasWidth)
    val availW = canvasWidth - minX
    if (availW <= 0f) return null
    val clampedW = rawBadgeWidth.coerceAtMost(availW)
    val maxX = (canvasWidth - clampedW).coerceAtLeast(minX)
    val preferredX = if (preferLeft) {
        minX + leftInset.coerceAtLeast(0f)
    } else {
        canvasWidth - clampedW
    }
    val x = preferredX.coerceIn(minX, maxX)
    return AvgBadgeHorizontalLayout(x = x, width = clampedW)
}

internal data class InsightsActivityMetrics(
    val activeDayCount: Int,
    val chartActiveBucketCount: Int,
    val chartBucketAvgCents: Long,
    val activeDayAvgCents: Long,
)

/**
 * 统计周期内真实活跃支出天数与图表分桶均值：
 * - `activeDayCount` 恒按不重复支出日期计数（年度视图亦准确反映活跃天数，不以非零月数充当活跃天数）；
 * - `chartBucketAvgCents` 按图表非零分桶数（年度视图为活跃月数）计算，与柱图纵轴量纲一致。
 */
internal fun computeInsightsActivityMetrics(
    scoped: List<Transaction>,
    buckets: List<Pair<String, Long>>,
    totalExpenseCents: Long,
): InsightsActivityMetrics {
    val activeDayCount = scoped.asSequence()
        .filter { !it.isDeleted && it.type == FlowType.EXPENSE && it.amountCents > 0L }
        .map { it.date }
        .distinct()
        .count()
    val chartActiveBucketCount = buckets.count { it.second > 0L }
    val chartBucketAvgCents = if (chartActiveBucketCount > 0 && totalExpenseCents > 0L) {
        totalExpenseCents / chartActiveBucketCount
    } else {
        0L
    }
    val activeDayAvgCents = if (activeDayCount > 0 && totalExpenseCents > 0L) {
        totalExpenseCents / activeDayCount
    } else {
        0L
    }
    return InsightsActivityMetrics(
        activeDayCount = activeDayCount,
        chartActiveBucketCount = chartActiveBucketCount,
        chartBucketAvgCents = chartBucketAvgCents,
        activeDayAvgCents = activeDayAvgCents,
    )
}

internal fun formatLast6MonthsSummary(rawPeakCents: Long): String =
    if (rawPeakCents > 0L) {
        "单月峰值 ${formatCompactChineseYuan(rawPeakCents)} · 点击月份柱查看明细"
    } else {
        "近六个月暂无收支记录"
    }
