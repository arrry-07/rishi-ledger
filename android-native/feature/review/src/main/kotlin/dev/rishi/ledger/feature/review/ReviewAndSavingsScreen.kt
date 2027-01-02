package dev.rishi.ledger.feature.review

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import coil3.compose.AsyncImage
import dev.rishi.ledger.core.designsystem.components.LunarCalendarHelper
import dev.rishi.ledger.core.designsystem.components.MoonPhaseIcon
import dev.rishi.ledger.core.designsystem.components.RishiBannerTone
import dev.rishi.ledger.core.designsystem.components.RishiCard
import dev.rishi.ledger.core.designsystem.components.RishiDialogShell
import dev.rishi.ledger.core.designsystem.components.RishiEmptyState
import dev.rishi.ledger.core.designsystem.components.RishiGroupedCard
import dev.rishi.ledger.core.designsystem.components.RishiHairlineDivider
import dev.rishi.ledger.core.designsystem.components.RishiHeroCard
import dev.rishi.ledger.core.designsystem.components.RishiIconButton
import dev.rishi.ledger.core.designsystem.components.RishiPill
import dev.rishi.ledger.core.designsystem.components.RishiSectionHeader
import dev.rishi.ledger.core.designsystem.components.RishiSegmentedControl
import dev.rishi.ledger.core.designsystem.components.RishiStateBanner
import dev.rishi.ledger.core.designsystem.components.RishiSwitch
import dev.rishi.ledger.core.designsystem.components.RishiTextField
import dev.rishi.ledger.core.designsystem.components.RollingDigitAmount
import dev.rishi.ledger.core.designsystem.components.SyncDialogSystemBars
import dev.rishi.ledger.core.designsystem.components.horizontalFadingEdge
import dev.rishi.ledger.core.designsystem.icons.RishiIcons
import dev.rishi.ledger.core.designsystem.motion.LocalReducedMotion
import dev.rishi.ledger.core.designsystem.motion.LocalRishiHaptics
import dev.rishi.ledger.core.designsystem.motion.RishiHapticTier
import dev.rishi.ledger.core.designsystem.motion.RishiMotion
import dev.rishi.ledger.core.designsystem.theme.RishiRadius
import dev.rishi.ledger.core.designsystem.theme.RishiTheme
import dev.rishi.ledger.core.model.Account
import dev.rishi.ledger.core.model.DateUtils
import dev.rishi.ledger.core.model.FlowType
import dev.rishi.ledger.core.model.JournalEntry
import dev.rishi.ledger.core.model.MediaAsset
import dev.rishi.ledger.core.model.Money
import dev.rishi.ledger.core.model.SavingsGoal
import dev.rishi.ledger.core.model.Transaction
import kotlinx.coroutines.delay
import java.io.File
import java.time.ZoneOffset
import java.time.temporal.ChronoUnit
import kotlin.math.abs

enum class ReviewTab(val label: String) {
    REVIEW("生活回顾"),
    SAVINGS("攒钱罐"),
    PHOTOS("照片墙"),
}

/**
 * 回顾、攒钱罐与照片墙（三分栏独立子页）：
 * - 生活回顾：支持关键词检索、五相心情筛选、纵向细线时间轴与值得消费回响；
 * - 攒钱罐：自定义截止日、日均需攒计算、历史存入展开、一键「买到了」闭环（可选记为支出）；
 * - 照片墙：3 列宫格 + 双指/双击缩放灯箱。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ReviewAndSavingsScreen(
    initialTab: ReviewTab = ReviewTab.REVIEW,
    journals: List<JournalEntry>,
    worthyTransactions: List<Transaction>,
    assets: List<MediaAsset>,
    savingsGoals: List<SavingsGoal>,
    accounts: List<Account> = emptyList(),
    onCreateGoal: (name: String, targetCents: Long, initialCents: Long, deadline: String) -> Unit,
    onAddDeposit: (goalId: String, amountCents: Long, date: String, note: String) -> Unit,
    onMarkGoalBought: (goalId: String, recordExpense: Boolean, accountId: String) -> Unit = { _, _, _ -> },
    onDeleteGoal: (String) -> Unit,
    onEditTx: (Transaction) -> Unit = {},
    onEditJournal: (JournalEntry) -> Unit,
    onDeleteJournal: (String) -> Unit,
    onBack: () -> Unit,
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    val reducedMotion = LocalReducedMotion.current
    val hostDensity = LocalDensity.current
    var activeTabName by rememberSaveable(initialTab) { mutableStateOf(initialTab.name) }
    val activeTab = remember(activeTabName) {
        ReviewTab.entries.firstOrNull { it.name == activeTabName } ?: initialTab
    }
    var searchText by rememberSaveable { mutableStateOf("") }
    var moodFilter by rememberSaveable { mutableStateOf<String?>(null) }
    var worthyExpanded by rememberSaveable { mutableStateOf(false) }
    var showNewGoalDialog by remember { mutableStateOf(false) }
    var depositGoal by remember { mutableStateOf<SavingsGoal?>(null) }
    var boughtGoal by remember { mutableStateOf<SavingsGoal?>(null) }
    var deleteGoalConfirm by remember { mutableStateOf<SavingsGoal?>(null) }
    var lightboxAsset by remember { mutableStateOf<MediaAsset?>(null) }
    var expandedGoalId by remember { mutableStateOf<String?>(null) }

    val filteredJournals = remember(journals, searchText, moodFilter) {
        journals.filter { j ->
            val q = searchText.trim()
            val matchText = q.isEmpty() || j.title.contains(q, true) || j.body.contains(q, true) || j.tags.any { it.contains(q, true) }
            val matchMood = moodFilter == null || j.mood == moodFilter
            matchText && matchMood
        }
    }
    val totalSavedCents = remember(savingsGoals) { Money.safeSumCents(savingsGoals.map { it.currentCents }) }
    val activeGoalCount = remember(savingsGoals) { savingsGoals.count { it.boughtAt.isNullOrBlank() } }
    val boughtGoalCount = remember(savingsGoals) { savingsGoals.count { !it.boughtAt.isNullOrBlank() } }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Transparent),
    ) {
        // 统一总题「拾光集」，圆形返回钮 + 22sp 清晰标题 + 胶囊分段
        Row(
            modifier = Modifier.fillMaxWidth().padding(start = 8.dp, end = 18.dp, top = 6.dp, bottom = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            RishiIconButton(
                icon = RishiIcons.Back,
                contentDescription = "返回",
                tint = colors.inkPrimary,
                containerColor = if (colors.isDark) colors.surfaceElevated else colors.surface.copy(alpha = 0.92f),
                iconSize = 18.dp,
                visualSize = 38.dp,
                minTouchSize = 48.dp,
                onClick = onBack,
            )
            Spacer(Modifier.width(6.dp))
            Text(
                text = "拾光集",
                style = RishiTheme.typography.dialogTitle.copy(fontSize = 22.sp),
                color = colors.inkPrimary,
                modifier = Modifier.weight(1f),
            )
            if (activeTab == ReviewTab.SAVINGS) {
                RishiPill(text = "+ 新目标", selected = true, accentSelected = true) { showNewGoalDialog = true }
            }
        }
        Box(modifier = Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 4.dp)) {
            RishiSegmentedControl(
                options = ReviewTab.entries.map { it to it.label },
                selected = activeTab,
                onSelect = { activeTabName = it.name },
                modifier = Modifier.fillMaxWidth(),
                height = 38.dp,
            )
        }

        val navBottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 12.dp, bottom = 36.dp + navBottom),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            when (activeTab) {
                ReviewTab.REVIEW -> {
                    item(key = "review-search") {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            RishiTextField(
                                value = searchText,
                                onValueChange = { searchText = it },
                                placeholder = "搜索记事标题、正文或标签…",
                                singleLine = true,
                                minHeight = 40.dp,
                                containerColor = colors.surface,
                                leadingIcon = { Icon(RishiIcons.Search, contentDescription = null, tint = colors.inkTertiary, modifier = Modifier.size(16.dp)) },
                                trailingIcon = {
                                    if (searchText.isNotEmpty()) {
                                        RishiIconButton(
                                            icon = RishiIcons.Close,
                                            contentDescription = "清除搜索",
                                            tint = colors.inkSecondary,
                                            iconSize = 14.dp,
                                            visualSize = 26.dp,
                                            minTouchSize = 40.dp,
                                            onClick = { searchText = "" },
                                        )
                                    }
                                },
                            )
                            val moodOptions = remember(journals) {
                                buildList {
                                    addAll(listOf("开心", "充实", "平静", "累", "低落"))
                                    if (journals.any { it.mood == "焦虑" }) add("焦虑")
                                }
                            }
                            LazyRow(
                                modifier = Modifier.horizontalFadingEdge(endFade = 18.dp),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                contentPadding = PaddingValues(end = 24.dp),
                            ) {
                                item {
                                    RishiPill("全部心情", selected = moodFilter == null) { moodFilter = null }
                                }
                                items(moodOptions) { m ->
                                    RishiPill(m, selected = moodFilter == m) {
                                        moodFilter = if (moodFilter == m) null else m
                                    }
                                }
                            }
                        }
                    }

                    // 值得的花费回响（默认收束前 3 笔，可展开全部，点击直达编辑）
                    if (worthyTransactions.isNotEmpty() && searchText.isBlank() && moodFilter == null) {
                        item(key = "review-worthy") {
                            val visibleWorthy = if (worthyExpanded) worthyTransactions else worthyTransactions.take(3)
                            RishiGroupedCard(
                                modifier = Modifier.animateContentSize(RishiMotion.tweenPaper(reducedMotion)),
                                header = { RishiSectionHeader(title = "值得的花费", trailingText = "${worthyTransactions.size} 笔") },
                            ) {
                                visibleWorthy.forEachIndexed { idx, tx ->
                                    if (idx > 0) RishiHairlineDivider(insetStart = 14.dp)
                                    val amountPrefix = when (tx.type) {
                                        FlowType.EXPENSE -> "-"
                                        FlowType.INCOME -> "+"
                                        FlowType.TRANSFER -> ""
                                    }
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .heightIn(min = 46.dp)
                                            .clickable {
                                                haptics.perform(RishiHapticTier.KEY_TAP)
                                                onEditTx(tx)
                                            }
                                            .padding(horizontal = 14.dp, vertical = 9.dp),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.weight(1f)) {
                                            Text(
                                                text = tx.date.takeLast(5),
                                                style = RishiTheme.typography.numericMeta.copy(fontSize = 11.sp),
                                                color = colors.inkTertiary,
                                                modifier = Modifier.width(42.dp),
                                            )
                                            Icon(RishiIcons.StarFilled, contentDescription = null, tint = colors.toneGold, modifier = Modifier.size(12.dp))
                                            Text(
                                                text = tx.note.ifBlank { "值得的记录" },
                                                style = RishiTheme.typography.bodyMeta,
                                                color = colors.inkPrimary,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis,
                                                modifier = Modifier.weight(1f, fill = false),
                                            )
                                        }
                                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                            Text(
                                                text = "$amountPrefix${Money.formatPlain(tx.amountCents)}",
                                                style = RishiTheme.typography.numericMeta.copy(fontWeight = FontWeight.SemiBold),
                                                color = colors.inkPrimary,
                                            )
                                            Icon(RishiIcons.ChevronRight, contentDescription = "编辑", tint = colors.inkTertiary.copy(alpha = 0.65f), modifier = Modifier.size(13.dp))
                                        }
                                    }
                                }
                                if (worthyTransactions.size > 3) {
                                    RishiHairlineDivider(insetStart = 14.dp)
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .heightIn(min = 42.dp)
                                            .clickable {
                                                haptics.perform(RishiHapticTier.KEY_TAP)
                                                worthyExpanded = !worthyExpanded
                                            }
                                            .padding(horizontal = 14.dp, vertical = 8.dp),
                                        horizontalArrangement = Arrangement.Center,
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Text(
                                            text = if (worthyExpanded) "收起列表" else "展开全部 ${worthyTransactions.size} 笔",
                                            style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.Medium),
                                            color = colors.brandInk,
                                        )
                                        Spacer(Modifier.width(4.dp))
                                        Icon(
                                            imageVector = if (worthyExpanded) RishiIcons.ChevronUp else RishiIcons.ChevronDown,
                                            contentDescription = null,
                                            tint = colors.brandInk,
                                            modifier = Modifier.size(13.dp),
                                        )
                                    }
                                }
                            }
                        }
                    }

                    if (filteredJournals.isEmpty()) {
                        item(key = "review-empty") {
                            RishiEmptyState(
                                icon = RishiIcons.TimelineBook,
                                title = if (journals.isEmpty()) "还没有生活记事" else "没有匹配的记事",
                                subtitle = if (journals.isEmpty()) "在底部「+」切到「记事」，记下今天的小事或心情。" else "换个关键词或心情筛选试试。",
                            )
                        }
                    } else {
                        itemsIndexed(filteredJournals, key = { _, j -> j.id }) { idx, j ->
                            val isLastItem = idx == filteredJournals.lastIndex
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(IntrinsicSize.Min)
                                    .animateItem(),
                                verticalAlignment = Alignment.Top,
                            ) {
                                // 左侧衬线日期锚点 + 纵向墨线时间轴（末项自动收口无多余悬线）
                                Column(
                                    modifier = Modifier.width(46.dp).fillMaxHeight().padding(top = 6.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                ) {
                                    Text(
                                        text = j.date.takeLast(2).trimStart('0').ifEmpty { j.date.takeLast(2) },
                                        style = RishiTheme.typography.numericItem.copy(fontSize = 18.sp),
                                        color = if (j.highlight) colors.brandInk else colors.inkPrimary,
                                    )
                                    Text(
                                        text = "${j.date.substring(5, 7).trimStart('0')}月",
                                        style = RishiTheme.typography.caption.copy(fontSize = 10.sp),
                                        color = colors.inkTertiary,
                                    )
                                    Spacer(Modifier.height(6.dp))
                                    Box(
                                        modifier = Modifier
                                            .size(6.dp)
                                            .clip(CircleShape)
                                            .background(if (j.highlight) colors.brandInk else colors.outlineStrong),
                                    )
                                    if (!isLastItem) {
                                        Spacer(Modifier.height(4.dp))
                                        Box(
                                            modifier = Modifier
                                                .width(1.dp)
                                                .weight(1f)
                                                .background(colors.outlineSubtle),
                                        )
                                    }
                                }
                                Spacer(Modifier.width(6.dp))
                                RishiCard(
                                    modifier = Modifier.weight(1f),
                                    contentPadding = PaddingValues(13.dp),
                                    onClick = { onEditJournal(j) },
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Text(
                                            text = j.title.ifBlank { j.date },
                                            style = RishiTheme.typography.editorialTitle.copy(fontSize = 15.sp, lineHeight = 20.sp),
                                            color = colors.inkPrimary,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f),
                                        )
                                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                            val phase = LunarCalendarHelper.moodPhaseFromText(j.mood)
                                            if (phase > 0) MoonPhaseIcon(phase = phase, active = j.highlight, size = 13.dp)
                                            j.mood?.let {
                                                Text(
                                                    text = it,
                                                    style = RishiTheme.typography.caption,
                                                    color = if (j.highlight) colors.brandInk else colors.inkTertiary,
                                                )
                                            }
                                            Icon(RishiIcons.ChevronRight, contentDescription = "编辑记事", tint = colors.inkTertiary.copy(alpha = 0.65f), modifier = Modifier.size(14.dp))
                                        }
                                    }
                                    if (j.body.isNotBlank()) {
                                        Spacer(Modifier.height(5.dp))
                                        Text(
                                            text = j.body,
                                            style = RishiTheme.typography.editorialQuote.copy(fontSize = 13.sp, lineHeight = 20.sp),
                                            color = colors.inkSecondary,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                ReviewTab.SAVINGS -> {
                    item(key = "savings-hint") {
                        Text(
                            text = "攒钱目标独立记录，达成点「买到了」时可同步记入支出。",
                            style = RishiTheme.typography.caption,
                            color = colors.inkTertiary,
                        )
                    }
                    if (savingsGoals.isNotEmpty()) {
                        item(key = "savings-summary") {
                            RishiHeroCard(modifier = Modifier.fillMaxWidth()) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Column {
                                        Text("已累计攒下", style = RishiTheme.typography.sectionEyebrow, color = colors.heroInkSecondary)
                                        Spacer(Modifier.height(6.dp))
                                        RollingDigitAmount(
                                            cents = totalSavedCents,
                                            color = colors.heroInkPrimary,
                                            integerFontSize = 36.sp,
                                            integerWeight = FontWeight.Medium,
                                        )
                                    }
                                    Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Surface(
                                            shape = RoundedCornerShape(RishiRadius.pill),
                                            color = colors.heroTrack,
                                        ) {
                                            Text(
                                                text = "$activeGoalCount 个进行中",
                                                style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.Medium),
                                                color = colors.heroInkPrimary,
                                                modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp),
                                            )
                                        }
                                        if (boughtGoalCount > 0) {
                                            Text(
                                                text = "$boughtGoalCount 个已达成",
                                                style = RishiTheme.typography.caption,
                                                color = colors.heroIncome,
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                    if (savingsGoals.isEmpty()) {
                        item(key = "savings-empty") {
                            RishiEmptyState(
                                icon = RishiIcons.Savings,
                                title = "还没有攒钱目标",
                                subtitle = "设定一个温和的小目标，慢慢攒下期待。",
                            ) {
                                RishiPill(text = "+ 新建目标", selected = true) { showNewGoalDialog = true }
                            }
                        }
                    } else {
                        items(savingsGoals, key = { it.id }) { goal ->
                            val ratio = if (goal.targetCents > 0L) (goal.currentCents.toFloat() / goal.targetCents.toFloat()).coerceIn(0f, 1f) else 0f
                            val animRatio by animateFloatAsState(
                                targetValue = ratio,
                                animationSpec = RishiMotion.gentle(reducedMotion),
                                label = "GoalProgress_${goal.id}",
                            )
                            val remaining = (goal.targetCents - goal.currentCents).coerceAtLeast(0L)
                            val daysLeft = remember(goal.deadline) {
                                val today = DateUtils.toLocalDate(DateUtils.todayIso())
                                val dl = DateUtils.toLocalDate(goal.deadline)
                                if (today != null && dl != null) ChronoUnit.DAYS.between(today, dl).toInt() else null
                            }
                            val dailyNeed = if (remaining > 0L && daysLeft != null && daysLeft > 0) Math.round(remaining.toDouble() / daysLeft.toDouble()) else null
                            val pctRounded = Math.round(ratio * 100f)
                            val expanded = expandedGoalId == goal.id
                            val isBought = !goal.boughtAt.isNullOrBlank()

                            RishiCard(
                                modifier = Modifier.fillMaxWidth().animateItem(),
                                contentPadding = PaddingValues(18.dp),
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.Top,
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                            Text(
                                                text = goal.name,
                                                style = RishiTheme.typography.sectionTitle.copy(fontSize = 17.sp),
                                                color = colors.inkPrimary,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis,
                                                modifier = Modifier.weight(1f, fill = false),
                                            )
                                            if (isBought) {
                                                RishiPill("已达成", selected = true)
                                            }
                                        }
                                        Spacer(Modifier.height(4.dp))
                                        Text(
                                            text = "已攒 ${Money.formatPlain(goal.currentCents)} / ${Money.formatPlain(goal.targetCents)}",
                                            style = RishiTheme.typography.numericMeta,
                                            color = if (isBought) colors.semanticIncome else colors.inkSecondary,
                                        )
                                        if (!isBought && remaining > 0L) {
                                            Spacer(Modifier.height(3.dp))
                                            Text(
                                                text = buildString {
                                                    append("还差 ${Money.formatPlain(remaining)}")
                                                    if (daysLeft != null) append(if (daysLeft > 0) " · 剩 ${daysLeft} 天" else " · 已过目标日")
                                                    if (dailyNeed != null && dailyNeed > 0L) append(" · 约 ${Money.formatPlain(dailyNeed)}/天")
                                                },
                                                style = RishiTheme.typography.caption,
                                                color = colors.inkTertiary,
                                            )
                                        }
                                    }
                                    Spacer(Modifier.width(10.dp))
                                    Text(
                                        text = "${pctRounded}%",
                                        style = RishiTheme.typography.bentoMetric,
                                        color = if (isBought || pctRounded >= 100) colors.semanticIncome else colors.brandInk,
                                    )
                                }
                                Spacer(Modifier.height(12.dp))
                                Box(modifier = Modifier.fillMaxWidth().height(8.dp).clip(CircleShape).background(colors.surfaceTinted)) {
                                    Box(modifier = Modifier.fillMaxWidth(animRatio).height(8.dp).clip(CircleShape).background(colors.brandAccent))
                                }
                                Spacer(Modifier.height(14.dp))
                                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                    val liveDeps = goal.deposits.filter { !it.isDeleted }
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                                        modifier = Modifier
                                            .heightIn(min = 38.dp)
                                            .clip(RoundedCornerShape(RishiRadius.xs))
                                            .clickable {
                                                haptics.perform(RishiHapticTier.KEY_TAP)
                                                expandedGoalId = if (expanded) null else goal.id
                                            }
                                            .padding(horizontal = 4.dp, vertical = 6.dp),
                                    ) {
                                        Text(
                                            text = when {
                                                expanded -> "收起管理"
                                                liveDeps.isEmpty() -> "管理目标"
                                                else -> "存入明细 (${liveDeps.size})"
                                            },
                                            style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.Medium),
                                            color = colors.inkSecondary,
                                        )
                                        Icon(
                                            imageVector = if (expanded) RishiIcons.ChevronUp else RishiIcons.ChevronDown,
                                            contentDescription = null,
                                            tint = colors.inkSecondary,
                                            modifier = Modifier.size(13.dp),
                                        )
                                    }
                                    if (!isBought) {
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                            RishiPill("买到了") { boughtGoal = goal }
                                            Surface(
                                                onClick = { depositGoal = goal },
                                                shape = CircleShape,
                                                color = colors.brandAccent,
                                                modifier = Modifier.heightIn(min = 38.dp),
                                            ) {
                                                Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
                                                    Text("存入", style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.SemiBold), color = colors.brandOnAccent)
                                                }
                                            }
                                        }
                                    }
                                }
                                AnimatedVisibility(
                                    visible = expanded,
                                    enter = RishiMotion.expandEnter(reducedMotion),
                                    exit = RishiMotion.expandExit(reducedMotion),
                                ) {
                                    Column(modifier = Modifier.padding(top = 8.dp)) {
                                        RishiHairlineDivider()
                                        val liveDeps = goal.deposits.filter { !it.isDeleted }.sortedByDescending { it.date }
                                        if (liveDeps.isEmpty()) {
                                            Text(
                                                text = "暂无存入记录",
                                                style = RishiTheme.typography.caption,
                                                color = colors.inkTertiary,
                                                modifier = Modifier.padding(vertical = 8.dp),
                                            )
                                        } else {
                                            liveDeps.forEach { dep ->
                                                Row(modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                                                    Text("${dep.date}${dep.note?.let { " · $it" }.orEmpty()}", style = RishiTheme.typography.caption, color = colors.inkSecondary)
                                                    Text("+${Money.formatPlain(dep.amountCents)}", style = RishiTheme.typography.numericMeta, color = colors.semanticIncome)
                                                }
                                            }
                                        }
                                        RishiHairlineDivider()
                                        Row(
                                            modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
                                            horizontalArrangement = Arrangement.End,
                                        ) {
                                            Text(
                                                text = "删除目标",
                                                style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.Medium),
                                                color = colors.semanticDanger,
                                                modifier = Modifier
                                                    .clip(RoundedCornerShape(RishiRadius.xs))
                                                    .clickable { deleteGoalConfirm = goal }
                                                    .padding(horizontal = 10.dp, vertical = 6.dp),
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                ReviewTab.PHOTOS -> {
                    if (assets.isEmpty()) {
                        item(key = "photos-empty") {
                            RishiEmptyState(
                                icon = RishiIcons.Camera,
                                title = "照片墙还是空的",
                                subtitle = "拍小票或给记事附上照片后，会自动沉淀在这里。",
                            )
                        }
                    } else {
                        items(assets.chunked(3)) { rowAssets ->
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                rowAssets.forEach { asset ->
                                    val thumbFile = remember(asset.thumbPath, asset.localPath) {
                                        File(asset.thumbPath.ifEmpty { asset.localPath })
                                    }
                                    val exists = remember(thumbFile) { thumbFile.exists() && thumbFile.length() > 0L }
                                    if (exists) {
                                        AsyncImage(
                                            model = thumbFile,
                                            contentDescription = "账本照片",
                                            contentScale = ContentScale.Crop,
                                            modifier = Modifier
                                                .weight(1f)
                                                .aspectRatio(1f)
                                                .clip(RoundedCornerShape(RishiRadius.control))
                                                .background(colors.surfaceTinted)
                                                .clickable { lightboxAsset = asset },
                                        )
                                    } else {
                                        Box(
                                            modifier = Modifier
                                                .weight(1f)
                                                .aspectRatio(1f)
                                                .clip(RoundedCornerShape(RishiRadius.control))
                                                .background(colors.surfaceTinted),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                                Icon(RishiIcons.Camera, contentDescription = null, tint = colors.inkTertiary.copy(alpha = 0.6f), modifier = Modifier.size(20.dp))
                                                Text("待同步", style = RishiTheme.typography.caption.copy(fontSize = 10.sp), color = colors.inkTertiary)
                                            }
                                        }
                                    }
                                }
                                repeat(3 - rowAssets.size) { Spacer(Modifier.weight(1f)) }
                            }
                        }
                    }
                }
            }
        }
    }

    if (showNewGoalDialog) {
        var name by remember { mutableStateOf("") }
        var target by remember { mutableStateOf("3000") }
        var initial by remember { mutableStateOf("0") }
        var deadline by remember { mutableStateOf(DateUtils.addDays(DateUtils.todayIso(), 90)) }
        var pickDeadline by remember { mutableStateOf(false) }
        var formError by remember { mutableStateOf<String?>(null) }

        RishiDialogShell(
            title = "新建攒钱目标",
            onDismiss = { showNewGoalDialog = false },
            scrollableContent = true,
            confirmButton = {
                Button(
                    onClick = {
                        val tCents = Money.parseToCents(target) ?: 0L
                        val iCents = Money.parseToCents(initial) ?: 0L
                        when {
                            name.isBlank() -> formError = "请填写目标名称"
                            tCents <= 0L -> formError = "目标金额需大于 0"
                            else -> {
                                haptics.perform(RishiHapticTier.COMMIT)
                                onCreateGoal(name.trim(), tCents, iCents, deadline)
                                showNewGoalDialog = false
                            }
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                    shape = RoundedCornerShape(RishiRadius.pill),
                ) { Text("创建") }
            },
            dismissButton = { TextButton(onClick = { showNewGoalDialog = false }) { Text("取消", color = colors.inkSecondary) } },
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                RishiTextField(value = name, onValueChange = { name = it; formError = null }, placeholder = "目标名称（如：新耳机）")
                RishiTextField(value = target, onValueChange = { target = it; formError = null }, placeholder = "目标金额（元）")
                RishiTextField(value = initial, onValueChange = { initial = it; formError = null }, placeholder = "起始已有余额（元）")
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("预计达成日", style = RishiTheme.typography.caption, color = colors.inkSecondary)
                    RishiPill(
                        text = deadline,
                        leadingIcon = RishiIcons.Calendar,
                        trailingIcon = RishiIcons.ChevronDown,
                    ) { pickDeadline = true }
                }
                formError?.let { RishiStateBanner(tone = RishiBannerTone.DANGER, title = it) }
            }
        }
        if (pickDeadline) {
            val initMs = remember(deadline) { DateUtils.toLocalDate(deadline)?.atStartOfDay(ZoneOffset.UTC)?.toInstant()?.toEpochMilli() }
            val state = rememberDatePickerState(initialSelectedDateMillis = initMs)
            DatePickerDialog(
                onDismissRequest = { pickDeadline = false },
                confirmButton = {
                    TextButton(onClick = {
                        state.selectedDateMillis?.let { deadline = DateUtils.epochMsToLocalDate(it, ZoneOffset.UTC) }
                        pickDeadline = false
                    }) { Text("确定", color = colors.brandInk, fontWeight = FontWeight.SemiBold) }
                },
                dismissButton = { TextButton(onClick = { pickDeadline = false }) { Text("取消", color = colors.inkSecondary) } },
            ) {
                CompositionLocalProvider(LocalDensity provides hostDensity) {
                    SyncDialogSystemBars()
                    DatePicker(state = state)
                }
            }
        }
    }

    depositGoal?.let { goal ->
        var amount by remember { mutableStateOf("200") }
        var note by remember { mutableStateOf("") }
        var formError by remember { mutableStateOf<String?>(null) }
        RishiDialogShell(
            title = "存入 · ${goal.name}",
            onDismiss = { depositGoal = null },
            scrollableContent = true,
            confirmButton = {
                Button(
                    onClick = {
                        val cents = Money.parseToCents(amount) ?: 0L
                        if (cents <= 0L) {
                            formError = "请输入大于 0 的存入金额"
                        } else {
                            haptics.perform(RishiHapticTier.COMMIT)
                            onAddDeposit(goal.id, cents, DateUtils.todayIso(), note.trim())
                            depositGoal = null
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandAccent, contentColor = colors.brandOnAccent),
                    shape = RoundedCornerShape(RishiRadius.pill),
                ) { Text("确认存入") }
            },
            dismissButton = { TextButton(onClick = { depositGoal = null }) { Text("取消", color = colors.inkSecondary) } },
        ) {
            val amountFocusRequester = remember(goal.id) { FocusRequester() }
            val keyboardController = LocalSoftwareKeyboardController.current
            LaunchedEffect(goal.id) {
                delay(120)
                runCatching { amountFocusRequester.requestFocus() }
                keyboardController?.show()
            }
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                RishiTextField(
                    value = amount,
                    onValueChange = { amount = it; formError = null },
                    placeholder = "存入金额（元）",
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.focusRequester(amountFocusRequester),
                    leadingIcon = {
                        Text(
                            text = "¥",
                            style = RishiTheme.typography.numericItem,
                            color = colors.inkSecondary,
                        )
                    },
                )
                RishiTextField(value = note, onValueChange = { note = it }, placeholder = "备注（选填）")
                formError?.let { RishiStateBanner(tone = RishiBannerTone.DANGER, title = it) }
            }
        }
    }

    boughtGoal?.let { goal ->
        var recordTx by remember { mutableStateOf(true) }
        var accId by remember { mutableStateOf(accounts.firstOrNull()?.id ?: "account-wechat") }
        RishiDialogShell(
            title = "标记「${goal.name}」已买到",
            onDismiss = { boughtGoal = null },
            scrollableContent = true,
            confirmButton = {
                Button(
                    onClick = {
                        haptics.perform(RishiHapticTier.COMMIT)
                        onMarkGoalBought(goal.id, recordTx, accId)
                        boughtGoal = null
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                    shape = RoundedCornerShape(RishiRadius.pill),
                ) { Text("确认达成") }
            },
            dismissButton = { TextButton(onClick = { boughtGoal = null }) { Text("取消", color = colors.inkSecondary) } },
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        text = "同时记一笔 ${Money.formatPlain(goal.currentCents)} 支出",
                        style = RishiTheme.typography.bodyMeta,
                        color = colors.inkPrimary,
                        modifier = Modifier.weight(1f),
                    )
                    RishiSwitch(checked = recordTx, onCheckedChange = { recordTx = it })
                }
                if (recordTx && accounts.isNotEmpty()) {
                    LazyRow(
                        modifier = Modifier.horizontalFadingEdge(endFade = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        contentPadding = PaddingValues(end = 24.dp),
                    ) {
                        items(accounts, key = { it.id }) { acc ->
                            RishiPill(acc.name, selected = accId == acc.id) { accId = acc.id }
                        }
                    }
                }
            }
        }
    }

    deleteGoalConfirm?.let { goal ->
        RishiDialogShell(
            title = "删除攒钱目标？",
            onDismiss = { deleteGoalConfirm = null },
            confirmButton = {
                Button(
                    onClick = {
                        haptics.perform(RishiHapticTier.WARNING)
                        onDeleteGoal(goal.id)
                        deleteGoalConfirm = null
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = colors.semanticDangerSolid,
                        contentColor = colors.onSolidLight,
                    ),
                    shape = RoundedCornerShape(RishiRadius.pill),
                ) { Text("删除") }
            },
            dismissButton = { TextButton(onClick = { deleteGoalConfirm = null }) { Text("取消", color = colors.inkSecondary) } },
        ) {
            Text("确定删除「${goal.name}」吗？该操作会同步至云端。", style = RishiTheme.typography.bodyMeta, color = colors.inkSecondary)
        }
    }

    lightboxAsset?.let { asset ->
        var scale by remember { mutableFloatStateOf(1f) }
        var offsetX by remember { mutableFloatStateOf(0f) }
        var offsetY by remember { mutableFloatStateOf(0f) }
        var dragDismissY by remember { mutableFloatStateOf(0f) }
        val animatedDismissY by animateFloatAsState(
            targetValue = dragDismissY,
            animationSpec = RishiMotion.snappy(reducedMotion),
            label = "LightboxDismissY",
        )
        val dismissScale = (1f - (abs(animatedDismissY) / 1400f).coerceAtMost(0.18f))
        val scrimAlpha = (0.94f - abs(animatedDismissY) / 900f).coerceIn(0.35f, 0.94f)

        Dialog(
            onDismissRequest = { lightboxAsset = null },
            properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
        ) {
            SyncDialogSystemBars(useCustomScrim = true, forceLightStatusIcons = true)
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = scrimAlpha))
                    .pointerInput(Unit) {
                        detectTapGestures(onDoubleTap = {
                            if (scale > 1.2f) {
                                scale = 1f; offsetX = 0f; offsetY = 0f
                            } else {
                                scale = 2.5f
                            }
                        })
                    }
                    .pointerInput(Unit) {
                        detectTransformGestures { _, pan, zoom, _ ->
                            val nextScale = (scale * zoom).coerceIn(1f, 4f)
                            scale = nextScale
                            if (nextScale > 1.02f) {
                                dragDismissY = 0f
                                val maxO = (nextScale - 1f) * 600f
                                offsetX = (offsetX + pan.x).coerceIn(-maxO, maxO)
                                offsetY = (offsetY + pan.y).coerceIn(-maxO, maxO)
                            } else {
                                offsetX = 0f; offsetY = 0f
                            }
                        }
                    }
                    .pointerInput(scale <= 1.02f) {
                        if (scale <= 1.02f) {
                            detectVerticalDragGestures(
                                onVerticalDrag = { _, dragAmount ->
                                    dragDismissY = (dragDismissY + dragAmount).coerceIn(-360f, 360f)
                                },
                                onDragEnd = {
                                    if (abs(dragDismissY) > 150f) {
                                        haptics.perform(RishiHapticTier.KEY_TAP)
                                        lightboxAsset = null
                                    } else {
                                        dragDismissY = 0f
                                    }
                                },
                                onDragCancel = { dragDismissY = 0f },
                            )
                        }
                    },
                contentAlignment = Alignment.Center,
            ) {
                AsyncImage(
                    model = File(asset.localPath),
                    contentDescription = "高清大图",
                    contentScale = ContentScale.Fit,
                    modifier = Modifier
                        .fillMaxWidth()
                        .graphicsLayer(
                            scaleX = scale * dismissScale,
                            scaleY = scale * dismissScale,
                            translationX = offsetX,
                            translationY = offsetY + animatedDismissY,
                        ),
                )
                RishiIconButton(
                    icon = RishiIcons.Close,
                    contentDescription = "关闭大图",
                    tint = Color.White,
                    containerColor = Color.Black.copy(alpha = 0.55f),
                    iconSize = 20.dp,
                    visualSize = 40.dp,
                    minTouchSize = 48.dp,
                    onClick = { lightboxAsset = null },
                    modifier = Modifier.align(Alignment.TopEnd).statusBarsPadding().padding(12.dp),
                )
                Surface(
                    shape = RoundedCornerShape(RishiRadius.pill),
                    color = Color.Black.copy(alpha = 0.48f),
                    modifier = Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(bottom = 18.dp),
                ) {
                    Text(
                        text = "双指或双击缩放 · 上下滑关闭",
                        style = RishiTheme.typography.caption,
                        color = Color.White.copy(alpha = 0.86f),
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp),
                    )
                }
            }
        }
    }
}
