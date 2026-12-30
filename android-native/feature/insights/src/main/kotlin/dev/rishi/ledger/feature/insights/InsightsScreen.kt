package dev.rishi.ledger.feature.insights

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Paint
import android.graphics.Typeface
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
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
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.FileProvider
import androidx.core.content.res.ResourcesCompat
import dev.rishi.ledger.core.designsystem.R
import dev.rishi.ledger.core.designsystem.components.CategoryBadge
import dev.rishi.ledger.core.designsystem.components.RishiCard
import dev.rishi.ledger.core.designsystem.components.RishiEmptyState
import dev.rishi.ledger.core.designsystem.components.RishiGroupedCard
import dev.rishi.ledger.core.designsystem.components.RishiHairlineDivider
import dev.rishi.ledger.core.designsystem.components.RishiPill
import dev.rishi.ledger.core.designsystem.components.RishiSectionHeader
import dev.rishi.ledger.core.designsystem.components.RishiSegmentedControl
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
import java.time.LocalDate
import java.time.YearMonth
import kotlin.math.abs
import kotlin.math.roundToInt

enum class InsightPeriod(val label: String) {
    WEEK("周"),
    MONTH("月"),
    YEAR("年"),
}

/**
 * 洞察与报告海报页（真实日粒度精细趋势图 + 首屏可见圆环分类结构 + 无框三栏环比看板 + 近 6 月双柱 + 最大 5 笔 + 宣纸/暖炭编辑级海报）。
 */
@Composable
fun InsightsScreen(
    allTransactions: List<Transaction>,
    categoriesById: Map<String, Category>,
    savingsGoals: List<SavingsGoal>,
    monthlyBudgetCents: Long,
    listState: LazyListState = rememberLazyListState(),
    onOpenSavings: () -> Unit = {},
    onPosterMessage: (String) -> Unit,
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    val reducedMotion = LocalReducedMotion.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var period by remember { mutableStateOf(InsightPeriod.MONTH) }
    var periodOffset by remember(period) { mutableIntStateOf(0) }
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
                Triple(ym.atDay(1).toString(), ym.atEndOfMonth().toString(), "${ym.year % 100}年${ym.monthValue}月")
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

    // 真实日粒度桶（月报展示全部 28–31 天，彻底淘汰 5 天粗香肠柱！）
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
                    "${day}" to (byDay[iso] ?: 0L)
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
    val activeDayCount = remember(buckets) { buckets.count { it.second > 0L } }
    val activeAvg = if (activeDayCount > 0) totalExpense / activeDayCount else 0L

    var focusedBarIndex by remember(period, periodOffset) { mutableStateOf<Int?>(null) }

    LazyColumn(
        state = listState,
        modifier = Modifier
            .fillMaxSize()
            .background(colors.canvas),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 122.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        // 合并单行顶栏：左紧凑分段（周/月/年） + 右周期翻页与导出海报（省下 56dp 垂直空间！）
        item(key = "insights-top") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                RishiSegmentedControl(
                    options = InsightPeriod.entries.map { it to it.label },
                    selected = period,
                    onSelect = { period = it },
                    modifier = Modifier.width(132.dp),
                    height = 34.dp,
                )
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                    Box(
                        modifier = Modifier
                            .size(30.dp)
                            .clip(CircleShape)
                            .clickable {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                periodOffset -= 1
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(RishiIcons.Back, contentDescription = "上一期", tint = colors.inkSecondary, modifier = Modifier.size(15.dp))
                    }
                    Text(
                        text = shortTitle,
                        style = RishiTheme.typography.editorialTitle.copy(fontSize = 15.5.sp),
                        color = colors.inkPrimary,
                        maxLines = 1,
                    )
                    Box(
                        modifier = Modifier
                            .size(30.dp)
                            .clip(CircleShape)
                            .clickable(enabled = periodOffset < 0) {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                periodOffset += 1
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            RishiIcons.ChevronRight,
                            contentDescription = "下一期",
                            tint = if (periodOffset < 0) colors.inkSecondary else colors.inkSecondary.copy(alpha = 0.40f),
                            modifier = Modifier.size(15.dp),
                        )
                    }
                    Spacer(Modifier.width(2.dp))
                    RishiPill(
                        text = if (exportingPoster) "生成…" else "海报",
                        onClick = {
                            if (exportingPoster) return@RishiPill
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
            }
        }

        // 无框 3 栏收支环比看板 + 紧凑平静预算条
        item(key = "insights-board") {
            Column(modifier = Modifier.fillMaxWidth()) {
                RishiHairlineDivider()
                Row(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    InsightBoardCol(
                        label = "收入",
                        amount = if (totalIncome > 0L) "+${Money.formatPlain(totalIncome)}" else Money.formatPlain(0L),
                        delta = formatDeltaText(totalIncome, prevIncome),
                        color = if (totalIncome > 0L) colors.semanticIncome else colors.inkPrimary,
                        modifier = Modifier.weight(1f),
                    )
                    Box(modifier = Modifier.width(0.5.dp).height(34.dp).background(colors.outlineSubtle))
                    InsightBoardCol(
                        label = "支出",
                        amount = Money.formatPlain(totalExpense),
                        delta = formatDeltaText(totalExpense, prevExpense),
                        color = colors.inkPrimary,
                        modifier = Modifier.weight(1f),
                    )
                    Box(modifier = Modifier.width(0.5.dp).height(34.dp).background(colors.outlineSubtle))
                    InsightBoardCol(
                        label = "结余",
                        amount = if (netCents > 0L) "+${Money.formatPlain(netCents)}" else Money.formatPlain(netCents),
                        delta = "${scoped.size} 笔",
                        color = if (netCents > 0L) colors.semanticIncome else colors.inkPrimary,
                        modifier = Modifier.weight(1f),
                    )
                }
                if (period == InsightPeriod.MONTH && monthlyBudgetCents > 0L) {
                    val ratio by animateFloatAsState(
                        targetValue = (totalExpense.toFloat() / monthlyBudgetCents.toFloat()).coerceIn(0f, 1f),
                        animationSpec = RishiMotion.gentle(reducedMotion),
                        label = "InsightBudgetRatio",
                    )
                    val over = totalExpense > monthlyBudgetCents
                    val barColor = when {
                        over -> colors.semanticDanger
                        ratio >= 0.75f -> colors.semanticWarning
                        else -> colors.progressCalm
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        val usedPct = ((totalExpense.toDouble() * 100.0) / monthlyBudgetCents.toDouble()).roundToInt()
                        Text(
                            text = "本月预算 · ${usedPct}%",
                            style = RishiTheme.typography.caption.copy(fontSize = 10.5.sp),
                            color = colors.inkTertiary,
                            maxLines = 1,
                        )
                        Box(modifier = Modifier.weight(1f).height(3.dp).clip(RoundedCornerShape(999.dp)).background(colors.surfaceTinted)) {
                            Box(modifier = Modifier.fillMaxWidth(ratio).height(3.dp).clip(RoundedCornerShape(999.dp)).background(barColor))
                        }
                        Text(
                            text = if (over) "超支 ${Money.formatPlain(totalExpense - monthlyBudgetCents)}" else "余量 ${Money.formatPlain(monthlyBudgetCents - totalExpense)}",
                            style = RishiTheme.typography.caption.copy(fontSize = 10.5.sp),
                            color = if (over) colors.semanticDanger else colors.inkTertiary,
                            maxLines = 1,
                        )
                    }
                }
                RishiHairlineDivider()
            }
        }

        // 真实日粒度精细趋势柱图（月报 28–31 细柱 + 虚线均值线 + 统一坐标系 Y 轴标签与网格线）
        item(key = "insights-chart") {
            val activeBucket = focusedBarIndex?.let { buckets.getOrNull(it) }
            val maxVal = buckets.maxOfOrNull { it.second } ?: 0L
            val scaleMax = maxVal.coerceAtLeast(100L)
            val avgVal = if (activeDayCount > 0 && maxVal > 0L) activeAvg else 0L
            val textMeasurer = rememberTextMeasurer()
            val yLabelStyle = RishiTheme.typography.numericMeta.copy(
                fontSize = 9.5.sp,
                color = colors.inkTertiary,
            )

            RishiCard(modifier = Modifier.fillMaxWidth(), contentPadding = PaddingValues(14.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = if (period == InsightPeriod.MONTH) "每日支出趋势" else "支出趋势",
                        style = RishiTheme.typography.sectionEyebrow.copy(fontWeight = FontWeight.SemiBold),
                        color = colors.inkPrimary,
                    )
                    Text(
                        text = activeBucket?.let {
                            val lbl = if (period == InsightPeriod.MONTH) "${it.first}日" else it.first
                            "$lbl · ${Money.formatPlain(it.second)}"
                        } ?: if (maxVal > 0L) "活跃 ${activeDayCount} 天 · 活跃日均 ${Money.formatPlain(avgVal)}" else "暂无支出",
                        style = RishiTheme.typography.numericMeta.copy(fontSize = 11.sp),
                        color = if (activeBucket != null) colors.brandInk else colors.inkTertiary,
                    )
                }
                Spacer(Modifier.height(10.dp))

                val barColor = colors.brandPrimary
                val barIdleColor = if (colors.isDark) colors.brandInk.copy(alpha = 0.78f) else colors.brandPrimary.copy(alpha = 0.72f)
                val zeroColor = colors.outlineSubtle.copy(alpha = 0.6f)
                val guideColor = colors.brandInk
                val gridColor = colors.outlineSubtle
                val avgLineColor = colors.toneGold
                val yMaxLabel = formatCompactYAxis(maxVal)
                val yMidLabel = formatCompactYAxis(maxVal / 2L)

                Canvas(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(132.dp)
                        .pointerInput(buckets) {
                            detectTapGestures { offset ->
                                if (buckets.isNotEmpty()) {
                                    val chartLeft = 46.dp.toPx()
                                    val chartW = (size.width - chartLeft).coerceAtLeast(1f)
                                    val idx = (((offset.x - chartLeft).coerceIn(0f, chartW) / chartW) * buckets.size).toInt().coerceIn(0, buckets.lastIndex)
                                    focusedBarIndex = idx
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
                    val topPad = 12.dp.toPx()
                    val bottomPad = 10.dp.toPx()
                    val chartH = (size.height - topPad - bottomPad).coerceAtLeast(1f)
                    val baseY = size.height - bottomPad
                    val midY = topPad + chartH * 0.5f
                    val dash = PathEffect.dashPathEffect(floatArrayOf(6f, 6f), 0f)

                    // 参考网格与精确对齐的 Y 轴标签（同坐标原点，零偏移）
                    drawLine(gridColor, Offset(chartLeft, topPad), Offset(size.width, topPad), strokeWidth = 1f, pathEffect = dash)
                    drawLine(gridColor, Offset(chartLeft, midY), Offset(size.width, midY), strokeWidth = 1f, pathEffect = dash)
                    drawLine(gridColor, Offset(chartLeft, baseY), Offset(size.width, baseY), strokeWidth = 1.2f)

                    listOf(topPad to yMaxLabel, midY to yMidLabel, baseY to "0").forEach { (lineY, label) ->
                        val measured = textMeasurer.measure(label, style = yLabelStyle)
                        drawText(
                            textLayoutResult = measured,
                            topLeft = Offset(
                                x = (leftAxisPx - measured.size.width).coerceAtLeast(0f),
                                y = lineY - measured.size.height / 2f,
                            ),
                        )
                    }

                    // 均值虚线标尺（严格使用 scaleMax = maxVal，确保 63.21 位于 59 上方）
                    if (avgVal > 0L) {
                        val avgRatio = (avgVal.toFloat() / scaleMax.toFloat()).coerceIn(0f, 1f)
                        val avgY = baseY - chartH * avgRatio
                        drawLine(
                            color = avgLineColor.copy(alpha = 0.85f),
                            start = Offset(chartLeft, avgY),
                            end = Offset(size.width, avgY),
                            strokeWidth = 1.8f,
                            pathEffect = PathEffect.dashPathEffect(floatArrayOf(8f, 6f), 0f),
                        )
                    }

                    val step = chartW / buckets.size
                    val barWidth = (step * if (buckets.size > 15) 0.58f else 0.44f).coerceIn(4f, 30f)
                    val radius = (barWidth / 2f).coerceAtMost(8f)

                    buckets.forEachIndexed { idx, (_, cents) ->
                        val ratio = if (cents > 0L) (cents.toFloat() / scaleMax.toFloat()).coerceIn(0f, 1f) else 0f
                        val barH = if (cents > 0L) maxOf(4f, chartH * ratio) else 2.5f
                        val x = chartLeft + idx * step + (step - barWidth) / 2f
                        val y = baseY - barH
                        val isFocused = focusedBarIndex == idx
                        if (isFocused) {
                            drawLine(guideColor.copy(alpha = 0.55f), Offset(x + barWidth / 2f, topPad), Offset(x + barWidth / 2f, baseY), strokeWidth = 1.5f)
                        }
                        drawRoundRect(
                            color = when {
                                isFocused -> barColor
                                cents > 0L -> barIdleColor
                                else -> zeroColor
                            },
                            topLeft = Offset(x, y),
                            size = Size(barWidth, barH),
                            cornerRadius = CornerRadius(radius, radius),
                        )
                    }
                }
                Spacer(Modifier.height(4.dp))
                Row(
                    modifier = Modifier.fillMaxWidth().padding(start = 46.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    val labelIndices = when {
                        buckets.size <= 7 -> buckets.indices.toList()
                        buckets.size <= 12 -> listOf(0, 2, 4, 6, 8, 10, 11)
                        else -> listOf(0, 4, 9, 14, 19, 24, buckets.lastIndex)
                    }.distinct().filter { it in buckets.indices }
                    labelIndices.forEach { idx ->
                        val raw = buckets[idx].first
                        val txt = if (period == InsightPeriod.MONTH) "${raw}日" else raw
                        Text(
                            text = txt,
                            style = RishiTheme.typography.numericMeta.copy(fontSize = 9.5.sp),
                            color = if (focusedBarIndex == idx) colors.brandInk else colors.inkTertiary,
                            maxLines = 1,
                        )
                    }
                }
            }
        }

        // 分类占比环形图 + Top 排行（紧跟趋势图，标准 1080×2400 首屏清晰可见！）
        item(key = "insights-categories") {
            if (categoryRanking.isEmpty()) {
                RishiEmptyState(
                    icon = RishiIcons.Journal,
                    title = "该时段暂无支出记录",
                    subtitle = "切换至其他周期，或记一笔后查看分类占比与趋势。",
                )
            } else {
                RishiCard(modifier = Modifier.fillMaxWidth(), contentPadding = PaddingValues(14.dp)) {
                    RishiSectionHeader(
                        title = "钱花在哪里",
                        trailingText = "${categoryRanking.size} 项分类",
                    )
                    Spacer(Modifier.height(10.dp))
                    val exactDenomBd = exactTotalExpense.max(BigInteger.ONE).toBigDecimal()
                    val topSlices = exactCategoryRanking.take(5).map { (catId, exactBi) ->
                        val cat = categoriesById[catId]
                        Triple(cat?.name ?: "其他", exactBi, colors.categoryColor(cat?.colorToken))
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        Box(modifier = Modifier.size(96.dp), contentAlignment = Alignment.Center) {
                            val trackColor = colors.surfaceTinted
                            Canvas(modifier = Modifier.fillMaxSize().padding(6.dp)) {
                                val strokePx = 11.dp.toPx()
                                drawArc(
                                    color = trackColor,
                                    startAngle = 0f,
                                    sweepAngle = 360f,
                                    useCenter = false,
                                    style = Stroke(width = strokePx),
                                )
                                var startAngle = -90f
                                topSlices.forEach { (_, exactBi, sliceColor) ->
                                    val sweep = exactBi.toBigDecimal().multiply(BigDecimal(360))
                                        .divide(exactDenomBd, 4, RoundingMode.HALF_UP).toFloat()
                                    if (sweep > 1.5f) {
                                        drawArc(
                                            color = sliceColor,
                                            startAngle = startAngle,
                                            sweepAngle = (sweep - 2.5f).coerceAtLeast(1f),
                                            useCenter = false,
                                            style = Stroke(width = strokePx, cap = StrokeCap.Butt),
                                        )
                                        startAngle += sweep
                                    }
                                }
                            }
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text("总计", style = RishiTheme.typography.caption.copy(fontSize = 9.5.sp), color = colors.inkTertiary)
                                Text("¥${formatCompactYAxis(totalExpense)}", style = RishiTheme.typography.numericMeta.copy(fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold), color = colors.inkPrimary)
                            }
                        }
                        val slicePercents = computeNormalizedPercents(topSlices.map { it.second }, exactTotalExpense)
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                            topSlices.forEachIndexed { idx, (name, exactBi, sliceColor) ->
                                val cents = Money.clampSafeBigInt(exactBi)
                                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                                    Box(modifier = Modifier.size(7.dp).clip(CircleShape).background(sliceColor))
                                    Spacer(Modifier.width(7.dp))
                                    Text(name, style = RishiTheme.typography.caption.copy(color = colors.inkPrimary), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                                    Text("${Money.formatPlain(cents)} · ${slicePercents[idx]}%", style = RishiTheme.typography.numericMeta.copy(fontSize = 10.5.sp), color = colors.inkSecondary)
                                }
                            }
                        }
                    }

                    Spacer(Modifier.height(12.dp))
                    RishiHairlineDivider()
                    Spacer(Modifier.height(10.dp))
                    val barItemsExact = exactCategoryRanking.take(8)
                    val barPercents = computeNormalizedPercents(barItemsExact.map { it.second }, exactTotalExpense)
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        barItemsExact.forEachIndexed { idx, (catId, exactBi) ->
                            val cents = Money.clampSafeBigInt(exactBi)
                            val cat = categoriesById[catId]
                            val pct = exactBi.toBigDecimal()
                                .divide(exactDenomBd, 6, RoundingMode.HALF_UP)
                                .toFloat()
                                .coerceIn(0f, 1f)
                            val tint = colors.categoryColor(cat?.colorToken)
                            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                                CategoryBadge(iconKey = cat?.icon, colorToken = cat?.colorToken, size = 30.dp, iconSize = 15.dp)
                                Spacer(Modifier.width(10.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                        Text(cat?.name ?: "其他", style = RishiTheme.typography.bodyMeta.copy(fontWeight = FontWeight.Medium), color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                                        Text("${Money.formatPlain(cents)} · ${barPercents[idx]}%", style = RishiTheme.typography.numericMeta.copy(fontSize = 11.5.sp), color = colors.inkSecondary)
                                    }
                                    Spacer(Modifier.height(4.dp))
                                    Box(modifier = Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(999.dp)).background(colors.surfaceTinted)) {
                                        Box(modifier = Modifier.fillMaxWidth(pct).height(4.dp).clip(RoundedCornerShape(999.dp)).background(tint))
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // 近 6 个月收支双柱对比图
        item(key = "insights-6m") {
            val max6m = (last6Months.maxOfOrNull { maxOf(it.second, it.third) } ?: 1L).coerceAtLeast(100L)
            RishiCard(modifier = Modifier.fillMaxWidth(), contentPadding = PaddingValues(14.dp)) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("近六个月收支对照", style = RishiTheme.typography.sectionEyebrow.copy(fontWeight = FontWeight.SemiBold), color = colors.inkPrimary)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        LegendDot(colors.semanticIncome, "收入")
                        LegendDot(colors.brandPrimary, "支出")
                    }
                }
                Spacer(Modifier.height(12.dp))
                Row(
                    modifier = Modifier.fillMaxWidth().height(92.dp),
                    horizontalArrangement = Arrangement.SpaceAround,
                    verticalAlignment = Alignment.Bottom,
                ) {
                    last6Months.forEach { (label, inc, exp) ->
                        val incH = if (inc > 0L) (64f * (inc.toFloat() / max6m.toFloat())).dp.coerceAtLeast(4.dp) else 2.dp
                        val expH = if (exp > 0L) (64f * (exp.toFloat() / max6m.toFloat())).dp.coerceAtLeast(4.dp) else 2.dp
                        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Bottom) {
                            Row(
                                modifier = Modifier.height(66.dp),
                                horizontalArrangement = Arrangement.spacedBy(3.dp),
                                verticalAlignment = Alignment.Bottom,
                            ) {
                                Box(modifier = Modifier.width(8.dp).height(incH).clip(RoundedCornerShape(topStart = 3.dp, topEnd = 3.dp)).background(if (inc > 0L) colors.semanticIncome else colors.outlineSubtle))
                                Box(modifier = Modifier.width(8.dp).height(expH).clip(RoundedCornerShape(topStart = 3.dp, topEnd = 3.dp)).background(if (exp > 0L) colors.brandPrimary else colors.outlineSubtle))
                            }
                            Spacer(Modifier.height(4.dp))
                            Text(label, style = RishiTheme.typography.caption.copy(fontSize = 10.sp), color = colors.inkTertiary)
                        }
                    }
                }
            }
        }

        // 本期最大 5 笔支出
        if (topExpenses.isNotEmpty()) {
            item(key = "insights-top5") {
                RishiGroupedCard(
                    header = {
                        RishiSectionHeader(title = "最大五笔支出", trailingText = "${topExpenses.size} 笔")
                    },
                ) {
                    topExpenses.forEachIndexed { idx, tx ->
                        if (idx > 0) RishiHairlineDivider(insetStart = 54.dp)
                        val cat = categoriesById[tx.categoryId]
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 9.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            CategoryBadge(iconKey = cat?.icon, colorToken = cat?.colorToken, size = 30.dp, iconSize = 15.dp)
                            Spacer(Modifier.width(10.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(tx.note.ifBlank { cat?.name ?: "支出" }, style = RishiTheme.typography.itemTitle.copy(fontSize = 13.5.sp), color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text("${tx.date} · ${cat?.name ?: "其他"}", style = RishiTheme.typography.caption, color = colors.inkTertiary)
                            }
                            Text(Money.formatPlain(tx.amountCents), style = RishiTheme.typography.numericItem.copy(fontSize = 14.sp), color = colors.inkPrimary)
                        }
                    }
                }
            }
        }

        // 攒钱进度总览
        if (savingsGoals.isNotEmpty()) {
            item(key = "insights-goals") {
                RishiCard(modifier = Modifier.fillMaxWidth(), contentPadding = PaddingValues(14.dp), onClick = onOpenSavings) {
                    RishiSectionHeader(title = "攒钱目标进度", trailingText = "去管理")
                    Spacer(Modifier.height(10.dp))
                    Column(verticalArrangement = Arrangement.spacedBy(9.dp)) {
                        savingsGoals.take(3).forEach { goal ->
                            val ratio = if (goal.targetCents > 0L) (goal.currentCents.toFloat() / goal.targetCents.toFloat()).coerceIn(0f, 1f) else 0f
                            Column {
                                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                    Text(goal.name, style = RishiTheme.typography.bodyMeta, color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                                    Text("${Money.formatPlain(goal.currentCents)} / ${Money.formatPlain(goal.targetCents)}", style = RishiTheme.typography.numericMeta.copy(fontSize = 11.5.sp), color = colors.semanticIncome)
                                }
                                Spacer(Modifier.height(4.dp))
                                Box(modifier = Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(999.dp)).background(colors.surfaceTinted)) {
                                    Box(modifier = Modifier.fillMaxWidth(ratio).height(4.dp).clip(RoundedCornerShape(999.dp)).background(colors.semanticIncome))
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
private fun InsightBoardCol(
    label: String,
    amount: String,
    delta: String,
    color: Color,
    modifier: Modifier = Modifier,
) {
    val colors = RishiTheme.colors
    Column(modifier = modifier, horizontalAlignment = Alignment.CenterHorizontally) {
        Text(label, style = RishiTheme.typography.caption, color = colors.inkTertiary, maxLines = 1)
        Spacer(Modifier.height(2.dp))
        Text(
            text = amount,
            style = RishiTheme.typography.numericItem.copy(fontSize = 14.5.sp),
            color = color,
            maxLines = 1,
            softWrap = false,
            overflow = TextOverflow.Ellipsis,
        )
        Spacer(Modifier.height(1.dp))
        Text(delta, style = RishiTheme.typography.caption.copy(fontSize = 10.sp), color = colors.inkTertiary, maxLines = 1)
    }
}

@Composable
private fun LegendDot(color: Color, label: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        Box(modifier = Modifier.size(6.dp).clip(CircleShape).background(color))
        Text(label, style = RishiTheme.typography.caption.copy(fontSize = 10.sp), color = RishiTheme.colors.inkTertiary)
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
        y >= 10_000 -> "${String.format("%.1f", y / 10_000.0)}w"
        y >= 1_000 -> "${String.format("%.1f", y / 1_000.0)}k"
        else -> "${Math.round(y)}"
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
    val bgColor = if (isDark) 0xFF141311.toInt() else 0xFFF6F1E8.toInt()
    val cardColor = if (isDark) 0xFF1E1C19.toInt() else 0xFFFDFBF7.toInt()
    val lineColor = if (isDark) 0xFF36312B.toInt() else 0xFFE4DBCD.toInt()
    val inkPrimary = if (isDark) 0xFFF3EEE6.toInt() else 0xFF231F1B.toInt()
    val inkSecondary = if (isDark) 0xFFB0A79A.toInt() else 0xFF615A50.toInt()
    val brand = if (isDark) 0xFFF28B79.toInt() else 0xFFB83B28.toInt()
    val stampBg = if (isDark) 0xFFC84632.toInt() else 0xFFB83B28.toInt()
    val incomeColor = if (isDark) 0xFF6BC798.toInt() else 0xFF266F4D.toInt()

    val numTypeface = runCatching { ResourcesCompat.getFont(context, R.font.newsreader_var) }.getOrNull() ?: Typeface.SERIF
    val serifTypeface = Typeface.SERIF

    canvas.drawColor(bgColor)
    val cardPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = cardColor }
    val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = lineColor
        style = Paint.Style.STROKE
        strokeWidth = 2f
    }
    canvas.drawRoundRect(68f, 92f, width - 68f, height - 92f, 36f, 36f, cardPaint)
    canvas.drawRoundRect(68f, 92f, width - 68f, height - 92f, 36f, 36f, strokePaint)

    // 顶部朱印双线眉
    val brandLine = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = stampBg }
    canvas.drawRect(68f, 92f, width - 68f, 102f, brandLine)

    // 右上角日拾方印章
    canvas.drawRoundRect(width - 210f, 152f, width - 128f, 234f, 14f, 14f, brandLine)
    val sealText = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = 0xFFFFFFFF.toInt()
        textSize = 36f
        textAlign = Paint.Align.CENTER
        typeface = Typeface.create(serifTypeface, Typeface.BOLD)
    }
    canvas.drawText("日拾", width - 169f, 206f, sealText)

    val titlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = inkPrimary
        textSize = 46f
        typeface = Typeface.create(serifTypeface, Typeface.BOLD)
    }
    val subPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = inkSecondary
        textSize = 30f
    }
    val heroNumPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = brand
        textSize = 96f
        typeface = numTypeface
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
        canvas.drawText("${idx + 1}. $safeName", 128f, y, subPaint.apply { color = inkPrimary; textSize = 36f; typeface = serifTypeface })
        canvas.drawText(Money.formatPlain(cents), width - 128f, y, amountRightPaint)
        val barW = ((width - 256f) * (cents.toFloat() / maxAmt.toFloat())).coerceAtLeast(24f)
        canvas.drawRoundRect(128f, y + 20f, width - 128f, y + 32f, 6f, 6f, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = lineColor })
        canvas.drawRoundRect(128f, y + 20f, 128f + barW, y + 32f, 6f, 6f, brandLine)
        y += 108f
    }

    canvas.drawLine(128f, height - 220f, width - 128f, height - 220f, strokePaint)
    canvas.drawText("日拾 · 离线加密账本 · ${DateUtils.todayIso()}", 128f, height - 156f, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = inkSecondary; textSize = 26f; typeface = serifTypeface })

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
