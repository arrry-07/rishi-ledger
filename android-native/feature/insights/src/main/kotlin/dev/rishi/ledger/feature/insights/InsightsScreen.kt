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
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.FileProvider
import dev.rishi.ledger.core.designsystem.components.CategoryBadge
import dev.rishi.ledger.core.designsystem.components.DualWeightAmount
import dev.rishi.ledger.core.designsystem.components.RishiCard
import dev.rishi.ledger.core.designsystem.components.RishiEmptyState
import dev.rishi.ledger.core.designsystem.components.RishiHairlineDivider
import dev.rishi.ledger.core.designsystem.components.RishiPill
import dev.rishi.ledger.core.designsystem.components.RishiSectionHeader
import dev.rishi.ledger.core.designsystem.icons.RishiIcons
import dev.rishi.ledger.core.designsystem.motion.LocalReducedMotion
import dev.rishi.ledger.core.designsystem.motion.LocalRishiHaptics
import dev.rishi.ledger.core.designsystem.motion.RishiHapticTier
import dev.rishi.ledger.core.designsystem.motion.RishiMotion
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
import java.time.LocalDate
import java.time.YearMonth

enum class InsightPeriod(val label: String) {
    WEEK("周报"),
    MONTH("月报"),
    YEAR("年报"),
}

@Composable
fun InsightsScreen(
    allTransactions: List<Transaction>,
    categoriesById: Map<String, Category>,
    savingsGoals: List<SavingsGoal>,
    monthlyBudgetCents: Long,
    listState: LazyListState = rememberLazyListState(),
    onPosterMessage: (String) -> Unit,
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    val reducedMotion = LocalReducedMotion.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var period by remember { mutableStateOf(InsightPeriod.MONTH) }
    var periodOffset by remember(period) { mutableIntStateOf(0) } // 0 = 当期, -1 = 上一期
    var exportingPoster by remember { mutableStateOf(false) }
    val today = LocalDate.now()

    val rangeInfo = remember(period, periodOffset, today) {
        when (period) {
            InsightPeriod.WEEK -> {
                val end = today.plusWeeks(periodOffset.toLong())
                val start = end.minusDays(6)
                Triple(start.toString(), end.toString(), "${start.monthValue}/${start.dayOfMonth} - ${end.monthValue}/${end.dayOfMonth}")
            }
            InsightPeriod.MONTH -> {
                val ym = YearMonth.from(today).plusMonths(periodOffset.toLong())
                Triple(ym.atDay(1).toString(), ym.atEndOfMonth().toString(), "${ym.year}年${ym.monthValue}月")
            }
            InsightPeriod.YEAR -> {
                val y = today.year + periodOffset
                Triple("$y-01-01", "$y-12-31", "${y}年度")
            }
        }
    }
    val rangeFrom = rangeInfo.first
    val rangeTo = rangeInfo.second
    val periodTitle = rangeInfo.third

    val scoped = remember(allTransactions, rangeFrom, rangeTo) {
        allTransactions.filter { !it.isDeleted && it.date >= rangeFrom && it.date <= rangeTo }
    }
    val totalExpense = remember(scoped) { scoped.filter { it.type == FlowType.EXPENSE }.sumOf { it.amountCents } }
    val totalIncome = remember(scoped) { scoped.filter { it.type == FlowType.INCOME }.sumOf { it.amountCents } }
    val netCents = totalIncome - totalExpense

    val buckets: List<Pair<String, Long>> = remember(scoped, period, periodOffset, today) {
        when (period) {
            InsightPeriod.WEEK -> {
                val end = today.plusWeeks(periodOffset.toLong())
                (6L downTo 0L).map { back ->
                    val d = end.minusDays(back)
                    val iso = d.toString()
                    "${d.monthValue}/${d.dayOfMonth}" to scoped.filter { it.type == FlowType.EXPENSE && it.date == iso }.sumOf { it.amountCents }
                }
            }
            InsightPeriod.MONTH -> {
                val ym = YearMonth.from(today).plusMonths(periodOffset.toLong())
                val ymStr = ym.toString()
                (1..ym.lengthOfMonth()).chunked(5).map { days ->
                    val label = if (days.first() == days.last()) "${days.first()}日" else "${days.first()}-${days.last()}日"
                    val from = "$ymStr-${days.first().toString().padStart(2, '0')}"
                    val to = "$ymStr-${days.last().toString().padStart(2, '0')}"
                    label to scoped.filter { it.type == FlowType.EXPENSE && it.date in from..to }.sumOf { it.amountCents }
                }
            }
            InsightPeriod.YEAR -> {
                val y = today.year + periodOffset
                (1..12).map { m ->
                    val ym = "$y-${m.toString().padStart(2, '0')}"
                    "${m}月" to scoped.filter { it.type == FlowType.EXPENSE && it.date.startsWith(ym) }.sumOf { it.amountCents }
                }
            }
        }
    }

    val categoryRanking = remember(scoped) {
        scoped.filter { it.type == FlowType.EXPENSE }
            .groupBy { it.categoryId }
            .map { (catId, list) -> catId to list.sumOf { it.amountCents } }
            .sortedByDescending { it.second }
    }

    var focusedBarIndex by remember(period, periodOffset) { mutableStateOf<Int?>(null) }

    LazyColumn(
        state = listState,
        modifier = Modifier
            .fillMaxSize()
            .background(colors.canvas),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 116.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item(key = "insights-top") {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    InsightPeriod.entries.forEach { p ->
                        RishiPill(
                            text = p.label,
                            selected = period == p,
                            onClick = {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                period = p
                            },
                        )
                    }
                }
                // 周期前后翻页条 + 右侧导出海报操作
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
                                    periodOffset -= 1
                                },
                            contentAlignment = Alignment.Center,
                        ) {
                            Surface(shape = CircleShape, color = colors.surfaceTinted, modifier = Modifier.size(34.dp)) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(RishiIcons.Back, contentDescription = "上一期", tint = colors.inkSecondary, modifier = Modifier.size(16.dp))
                                }
                            }
                        }
                        Text(periodTitle, style = RishiTheme.typography.pageTitle, color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Box(
                            modifier = Modifier
                                .size(44.dp)
                                .clip(CircleShape)
                                .clickable(enabled = periodOffset < 0) {
                                    haptics.perform(RishiHapticTier.KEY_TAP)
                                    periodOffset += 1
                                },
                            contentAlignment = Alignment.Center,
                        ) {
                            Surface(
                                shape = CircleShape,
                                color = colors.surfaceTinted.copy(alpha = if (periodOffset < 0) 1f else 0.55f),
                                modifier = Modifier.size(34.dp),
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(
                                        RishiIcons.ChevronRight,
                                        contentDescription = "下一期",
                                        tint = if (periodOffset < 0) colors.inkSecondary else colors.inkSecondary.copy(alpha = 0.45f),
                                        modifier = Modifier.size(16.dp),
                                    )
                                }
                            }
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (periodOffset != 0) {
                            RishiPill("当期", selected = true) { periodOffset = 0 }
                        }
                        RishiPill(
                            text = if (exportingPoster) "生成中…" else "导出海报",
                            selected = false,
                            onClick = {
                                if (exportingPoster) return@RishiPill
                                haptics.perform(RishiHapticTier.COMMIT)
                                exportingPoster = true
                                scope.launch {
                                    val result = withContext(Dispatchers.IO) {
                                        exportReportPosterPng(
                                            context = context,
                                            title = "日拾 · ${period.label}（$periodTitle）",
                                            expenseCents = totalExpense,
                                            incomeCents = totalIncome,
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
        }

        // 净收支 + 月度预算对照大卡
        item(key = "insights-summary") {
            RishiCard(modifier = Modifier.fillMaxWidth()) {
                val compactRange = remember(rangeFrom, rangeTo) {
                    val f = if (rangeFrom.length == 10) "${rangeFrom.substring(5, 7)}.${rangeFrom.substring(8, 10)}" else rangeFrom
                    val t = if (rangeTo.length == 10) "${rangeTo.substring(5, 7)}.${rangeTo.substring(8, 10)}" else rangeTo
                    "$f – $t"
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("${period.label}净结余", style = RishiTheme.typography.caption, color = colors.inkSecondary)
                    Text(compactRange, style = RishiTheme.typography.numericMeta, color = colors.inkTertiary)
                }
                Spacer(Modifier.height(6.dp))
                DualWeightAmount(
                    cents = netCents,
                    color = if (netCents >= 0L) colors.semanticIncome else colors.inkPrimary,
                    integerFontSize = 32.sp,
                    showPlusSign = true,
                )
                Spacer(Modifier.height(12.dp))
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("总支出", style = RishiTheme.typography.caption, color = colors.inkTertiary)
                        DualWeightAmount(cents = totalExpense, integerFontSize = 18.sp, integerWeight = FontWeight.SemiBold)
                    }
                    Column(modifier = Modifier.weight(1f), horizontalAlignment = Alignment.End) {
                        Text("总收入", style = RishiTheme.typography.caption, color = colors.inkTertiary)
                        DualWeightAmount(cents = totalIncome, integerFontSize = 18.sp, integerWeight = FontWeight.SemiBold, color = colors.semanticIncome, showPlusSign = true)
                    }
                }
                if (period == InsightPeriod.MONTH && monthlyBudgetCents > 0L) {
                    val ratio by animateFloatAsState(
                        targetValue = (totalExpense.toFloat() / monthlyBudgetCents.toFloat()).coerceIn(0f, 1f),
                        animationSpec = RishiMotion.gentle(reducedMotion),
                        label = "InsightBudgetRatio",
                    )
                    val over = totalExpense > monthlyBudgetCents
                    Spacer(Modifier.height(12.dp))
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(
                            text = if (over) "超出月预算 ${Money.formatPlain(totalExpense - monthlyBudgetCents)}" else "预算余量 ${Money.formatPlain(monthlyBudgetCents - totalExpense)}",
                            style = RishiTheme.typography.caption,
                            color = if (over) colors.semanticDanger else colors.inkSecondary,
                        )
                        Text("已用 ${kotlin.math.round((totalExpense.toDouble() * 100.0) / monthlyBudgetCents.toDouble()).toInt()}%", style = RishiTheme.typography.numericMeta, color = colors.inkSecondary)
                    }
                    Spacer(Modifier.height(4.dp))
                    Box(modifier = Modifier.fillMaxWidth().height(5.dp).clip(RoundedCornerShape(999.dp)).background(colors.surfaceTinted)) {
                        Box(modifier = Modifier.fillMaxWidth(ratio).height(5.dp).clip(RoundedCornerShape(999.dp)).background(if (over) colors.semanticDanger else colors.brandPrimary))
                    }
                }
            }
        }

        // 原生 Canvas 交互式柱状趋势图（含虚线网格参考线 + 触碰准星 + 震动）
        item(key = "insights-chart") {
            RishiCard(modifier = Modifier.fillMaxWidth()) {
                val activeBucket = focusedBarIndex?.let { buckets.getOrNull(it) }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("支出趋势（按住滑过查看）", style = RishiTheme.typography.caption, color = colors.inkSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                    Text(
                        text = activeBucket?.let { "${it.first}：${Money.formatPlain(it.second)}" } ?: "共 ${scoped.size} 笔",
                        style = RishiTheme.typography.caption,
                        color = if (activeBucket != null) colors.brandPrimary else colors.inkTertiary,
                    )
                }
                Spacer(Modifier.height(10.dp))
                val maxVal = (buckets.maxOfOrNull { it.second } ?: 0L)
                val chartScaleMax = maxVal.coerceAtLeast(100L)
                val barColor = colors.brandPrimary
                val mutedColor = colors.surfaceTinted
                val guideColor = colors.outlineStrong
                val gridColor = if (colors.isDark) colors.outlineStrong.copy(alpha = 0.55f) else colors.outlineSubtle

                val avgVal = if (buckets.isNotEmpty() && maxVal > 0L) buckets.sumOf { it.second } / buckets.size else 0L
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(
                        text = if (maxVal > 0L) "峰值 ${Money.formatPlain(maxVal)}" else "暂无支出",
                        style = RishiTheme.typography.numericMeta,
                        color = colors.inkTertiary,
                    )
                    if (avgVal > 0L) {
                        Text(
                            text = "均值 ${Money.formatPlain(avgVal)}",
                            style = RishiTheme.typography.numericMeta,
                            color = colors.inkTertiary,
                        )
                    }
                }
                Spacer(Modifier.height(6.dp))

                Canvas(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(152.dp)
                        .pointerInput(buckets) {
                            detectTapGestures { offset ->
                                if (buckets.isNotEmpty()) {
                                    val idx = ((offset.x / size.width) * buckets.size).toInt().coerceIn(0, buckets.lastIndex)
                                    focusedBarIndex = idx
                                    haptics.perform(RishiHapticTier.KEY_TAP)
                                }
                            }
                        }
                        .pointerInput(buckets) {
                            detectHorizontalDragGestures(
                                onDragEnd = {},
                                onHorizontalDrag = { change, _ ->
                                    if (buckets.isNotEmpty()) {
                                        val idx = ((change.position.x / size.width) * buckets.size).toInt().coerceIn(0, buckets.lastIndex)
                                        if (focusedBarIndex != idx) {
                                            focusedBarIndex = idx
                                            haptics.perform(RishiHapticTier.KEY_TAP)
                                        }
                                    }
                                },
                            )
                        },
                ) {
                    if (buckets.isEmpty()) return@Canvas
                    val step = size.width / buckets.size
                    val barWidth = (step * 0.56f).coerceIn(10f, 44f)
                    val bottomPad = 12f
                    val topPad = 10f
                    val chartH = size.height - bottomPad - topPad
                    val dash = PathEffect.dashPathEffect(floatArrayOf(8f, 8f), 0f)

                    // 顶线与中位线虚线参考网格
                    drawLine(gridColor, Offset(0f, topPad), Offset(size.width, topPad), strokeWidth = 1f, pathEffect = dash)
                    drawLine(gridColor, Offset(0f, topPad + chartH * 0.5f), Offset(size.width, topPad + chartH * 0.5f), strokeWidth = 1f, pathEffect = dash)
                    drawLine(gridColor, Offset(0f, size.height - bottomPad), Offset(size.width, size.height - bottomPad), strokeWidth = 1f)

                    buckets.forEachIndexed { idx, (_, cents) ->
                        val ratio = (cents.toFloat() / chartScaleMax.toFloat()).coerceIn(0f, 1f)
                        val barH = maxOf(6f, chartH * ratio)
                        val x = idx * step + (step - barWidth) / 2f
                        val y = size.height - bottomPad - barH
                        val isFocused = focusedBarIndex == idx
                        if (isFocused) {
                            drawLine(
                                color = guideColor,
                                start = Offset(x + barWidth / 2f, topPad),
                                end = Offset(x + barWidth / 2f, size.height - bottomPad),
                                strokeWidth = 1.5f,
                            )
                        }
                        drawRoundRect(
                            color = if (isFocused) barColor else if (cents > 0L) barColor.copy(alpha = 0.78f) else mutedColor,
                            topLeft = Offset(x, y),
                            size = Size(barWidth, barH),
                            cornerRadius = CornerRadius(10f, 10f),
                        )
                    }
                }
                Spacer(Modifier.height(6.dp))
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    buckets.forEachIndexed { idx, (label, _) ->
                        val show = buckets.size <= 7 || idx == 0 || idx == buckets.lastIndex || idx % 2 == 0
                        if (show) {
                            val axisText = if (period == InsightPeriod.MONTH && label.contains('-')) {
                                "${label.substringBefore('-')}日"
                            } else {
                                label
                            }
                            Text(
                                text = axisText,
                                style = RishiTheme.typography.caption.copy(fontSize = 10.5.sp),
                                color = if (focusedBarIndex == idx) colors.brandPrimary else colors.inkTertiary,
                                maxLines = 1,
                            )
                        }
                    }
                }
            }
        }

        // 原生 Canvas 分类占比圆环图 + 排行
        item(key = "insights-categories") {
            if (categoryRanking.isEmpty()) {
                RishiEmptyState(
                    icon = RishiIcons.Journal,
                    title = "该时段暂无支出记录",
                    subtitle = "切换至其他周期，或记一笔后查看分类占比与趋势。",
                )
            } else {
                RishiCard(modifier = Modifier.fillMaxWidth()) {
                    RishiSectionHeader(
                        title = "分类支出结构与排行",
                        trailingText = "${categoryRanking.size} 项",
                    )
                    Spacer(Modifier.height(12.dp))
                    val denom = totalExpense.coerceAtLeast(1L).toFloat()
                    // 原生圆环图 + Top5 侧边图例
                    val topSlices = categoryRanking.take(5).map { (catId, cents) ->
                        val cat = categoriesById[catId]
                        Triple(cat?.name ?: "其他", cents, colors.categoryColor(cat?.colorToken))
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(16.dp),
                    ) {
                        Box(modifier = Modifier.size(112.dp), contentAlignment = Alignment.Center) {
                            val trackColor = colors.surfaceTinted
                            Canvas(modifier = Modifier.fillMaxSize().padding(8.dp)) {
                                val strokePx = 14.dp.toPx()
                                drawArc(
                                    color = trackColor,
                                    startAngle = 0f,
                                    sweepAngle = 360f,
                                    useCenter = false,
                                    style = Stroke(width = strokePx),
                                )
                                var startAngle = -90f
                                topSlices.forEach { (_, cents, sliceColor) ->
                                    val sweep = (cents.toFloat() / denom) * 360f
                                    if (sweep > 1f) {
                                        drawArc(
                                            color = sliceColor,
                                            startAngle = startAngle,
                                            sweepAngle = (sweep - 2f).coerceAtLeast(1f),
                                            useCenter = false,
                                            style = Stroke(width = strokePx, cap = StrokeCap.Butt),
                                        )
                                        startAngle += sweep
                                    }
                                }
                            }
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text("分类", style = RishiTheme.typography.caption, color = colors.inkTertiary)
                                Text("${categoryRanking.size}项", style = RishiTheme.typography.numericItem, color = colors.inkPrimary)
                            }
                        }
                        val slicePercents = computeNormalizedPercents(topSlices.map { it.second }, totalExpense)
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            topSlices.forEachIndexed { idx, (name, _, sliceColor) ->
                                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                                    Box(modifier = Modifier.size(8.dp).clip(CircleShape).background(sliceColor))
                                    Spacer(Modifier.width(8.dp))
                                    Text(name, style = RishiTheme.typography.caption, color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                                    Text("${slicePercents[idx]}%", style = RishiTheme.typography.numericMeta, color = colors.inkSecondary)
                                }
                            }
                        }
                    }

                    Spacer(Modifier.height(14.dp))
                    RishiHairlineDivider()
                    Spacer(Modifier.height(14.dp))
                    val barItems = categoryRanking.take(8)
                    val barPercents = computeNormalizedPercents(barItems.map { it.second }, totalExpense)
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        barItems.forEachIndexed { idx, (catId, cents) ->
                            val cat = categoriesById[catId]
                            val pct = (cents.toFloat() / denom).coerceIn(0f, 1f)
                            val tint = colors.categoryColor(cat?.colorToken)
                            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                                CategoryBadge(iconKey = cat?.icon, colorToken = cat?.colorToken, size = 34.dp, iconSize = 18.dp)
                                Spacer(Modifier.width(10.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                        Text(cat?.name ?: "其他", style = RishiTheme.typography.bodyMeta.copy(fontWeight = FontWeight.Medium), color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                                        Text("${Money.formatPlain(cents)} · ${barPercents[idx]}%", style = RishiTheme.typography.numericMeta, color = colors.inkSecondary)
                                    }
                                    Spacer(Modifier.height(4.dp))
                                    Box(
                                        modifier = Modifier.fillMaxWidth().height(5.dp).clip(RoundedCornerShape(999.dp)).background(colors.surfaceTinted),
                                    ) {
                                        Box(
                                            modifier = Modifier.fillMaxWidth(pct).height(5.dp).clip(RoundedCornerShape(999.dp)).background(tint),
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // 攒钱进度总览
        if (savingsGoals.isNotEmpty()) {
            item(key = "insights-goals") {
                RishiCard(modifier = Modifier.fillMaxWidth()) {
                    Text("攒钱目标进度", style = RishiTheme.typography.itemTitle, color = colors.inkPrimary)
                    Spacer(Modifier.height(10.dp))
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        savingsGoals.forEach { goal ->
                            val ratio = if (goal.targetCents > 0L) (goal.currentCents.toFloat() / goal.targetCents.toFloat()).coerceIn(0f, 1f) else 0f
                            Column {
                                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                    Text(goal.name, style = RishiTheme.typography.bodyMeta.copy(fontWeight = FontWeight.Medium), color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                                    Text("${Money.formatPlain(goal.currentCents)} / ${Money.formatPlain(goal.targetCents)}", style = RishiTheme.typography.caption, color = colors.semanticIncome)
                                }
                                Spacer(Modifier.height(4.dp))
                                Box(modifier = Modifier.fillMaxWidth().height(5.dp).clip(RoundedCornerShape(999.dp)).background(colors.surfaceTinted)) {
                                    Box(modifier = Modifier.fillMaxWidth(ratio).height(5.dp).clip(RoundedCornerShape(999.dp)).background(colors.semanticIncome))
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

private fun exportReportPosterPng(
    context: Context,
    title: String,
    expenseCents: Long,
    incomeCents: Long,
    topCategories: List<Pair<String, Long>>,
    isDark: Boolean,
): String = runCatching {
    val width = 1080
    val height = 1440
    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    val canvas = android.graphics.Canvas(bitmap)
    val bgColor = if (isDark) 0xFF121110.toInt() else 0xFFF6F3EC.toInt()
    val cardColor = if (isDark) 0xFF1C1A18.toInt() else 0xFFFFFFFF.toInt()
    val inkPrimary = if (isDark) 0xFFF3EFE8.toInt() else 0xFF1F1C18.toInt()
    val inkSecondary = if (isDark) 0xFFA69E92.toInt() else 0xFF635D54.toInt()
    val brand = if (isDark) 0xFFC84632.toInt() else 0xFFB83B28.toInt()

    canvas.drawColor(bgColor)
    val cardPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = cardColor }
    canvas.drawRoundRect(64f, 96f, width - 64f, height - 96f, 40f, 40f, cardPaint)

    val titlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = brand
        textSize = 42f
        typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
    }
    val bigPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = inkPrimary
        textSize = 84f
        typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
    }
    val subPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = inkSecondary
        textSize = 34f
    }
    val amountRightPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = brand
        textSize = 36f
        textAlign = Paint.Align.RIGHT
        typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
    }

    canvas.drawText(title, 120f, 210f, titlePaint)
    canvas.drawText("总支出", 120f, 320f, subPaint)
    canvas.drawText(Money.formatPlain(expenseCents), 120f, 420f, bigPaint)
    canvas.drawText("总收入  ${Money.formatPlain(incomeCents)}   ·   净结余  ${Money.formatPlain(incomeCents - expenseCents)}", 120f, 500f, subPaint)

    var y = 620f
    canvas.drawText("分类支出 Top 5", 120f, y, titlePaint.apply { color = inkPrimary; textSize = 40f })
    y += 76f
    topCategories.forEachIndexed { idx, (name, cents) ->
        val safeName = if (name.length > 14) name.take(14) + "…" else name
        canvas.drawText("${idx + 1}. $safeName", 120f, y, subPaint.apply { color = inkPrimary; textSize = 36f })
        canvas.drawText(Money.formatPlain(cents), width - 120f, y, amountRightPaint)
        y += 88f
    }
    canvas.drawText("由日拾 Android 原生端离线生成 · ${DateUtils.todayIso()}", 120f, height - 150f, subPaint.apply { color = inkSecondary; textSize = 28f })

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
    "已导出高清 PNG 报告海报：${outFile.name}"
}.getOrElse { "导出报告海报失败：${it.message}" }

private fun computeNormalizedPercents(values: List<Long>, total: Long): List<Int> {
    if (values.isEmpty() || total <= 0L) return values.map { 0 }
    val raw = values.map { (it.toDouble() * 100.0) / total.toDouble() }
    val floors = raw.map { kotlin.math.floor(it).toInt() }.toMutableList()
    val covered = values.sum()
    val targetSum = if (covered >= total) 100 else kotlin.math.round((covered.toDouble() * 100.0) / total.toDouble()).toInt()
    var remainder = (targetSum - floors.sum()).coerceAtLeast(0)
    val order = raw.indices.sortedByDescending { raw[it] - floors[it] }
    for (idx in order) {
        if (remainder <= 0) break
        floors[idx] += 1
        remainder -= 1
    }
    return floors
}
