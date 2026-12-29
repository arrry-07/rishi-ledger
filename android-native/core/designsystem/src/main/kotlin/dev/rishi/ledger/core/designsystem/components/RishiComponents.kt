package dev.rishi.ledger.core.designsystem.components

import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.layout
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import android.graphics.Color as AndroidColor
import android.os.Build
import android.view.WindowManager
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat
import dev.rishi.ledger.core.designsystem.icons.RishiIcons
import dev.rishi.ledger.core.designsystem.motion.LocalRishiHaptics
import dev.rishi.ledger.core.designsystem.motion.RishiHapticTier
import dev.rishi.ledger.core.designsystem.theme.RishiRadius
import dev.rishi.ledger.core.designsystem.theme.RishiStroke
import dev.rishi.ledger.core.designsystem.theme.RishiTheme
import dev.rishi.ledger.core.model.Category
import dev.rishi.ledger.core.model.FlowType
import dev.rishi.ledger.core.model.Money
import dev.rishi.ledger.core.model.Transaction

enum class RishiBannerTone {
    INFO,
    INCOME,
    WARNING,
    DANGER,
}

/**
 * 双权金额排版组件：整数位更醒目（SemiBold/Bold），货币符号 ¥ 与小数位（.50）缩档降权，
 * 全局强制启用等宽数字（tnum, lnum），单行防断行防挤压。
 */
@Composable
fun DualWeightAmount(
    cents: Long,
    modifier: Modifier = Modifier,
    color: Color = RishiTheme.colors.inkPrimary,
    integerFontSize: TextUnit = 32.sp,
    integerWeight: FontWeight = FontWeight.Bold,
    showPlusSign: Boolean = false,
    showCurrency: Boolean = true,
) {
    val parts = Money.formatDualWeight(cents, showPlusSign = showPlusSign, showCurrency = showCurrency)
    val minorSize = (integerFontSize.value * 0.62f).sp
    val minorColor = color.copy(alpha = 0.72f)
    val text = buildAnnotatedString {
        if (parts.sign.isNotEmpty()) {
            withStyle(SpanStyle(fontSize = minorSize, fontWeight = FontWeight.Medium, color = color)) {
                append(parts.sign)
                append("\u200A")
            }
        }
        if (parts.currency.isNotEmpty()) {
            withStyle(SpanStyle(fontSize = minorSize, fontWeight = FontWeight.Medium, color = minorColor)) {
                append(parts.currency)
            }
        }
        withStyle(SpanStyle(fontSize = integerFontSize, fontWeight = integerWeight, color = color)) {
            append(parts.integerPart)
        }
        withStyle(SpanStyle(fontSize = minorSize, fontWeight = FontWeight.Normal, color = minorColor)) {
            append(parts.fractionPart)
        }
    }
    Text(
        text = text,
        modifier = modifier,
        style = RishiTheme.typography.displayAmount.copy(
            fontSize = integerFontSize,
            lineHeight = (integerFontSize.value * 1.18f).sp,
        ),
        maxLines = 1,
        softWrap = false,
        overflow = TextOverflow.Ellipsis,
    )
}

/**
 * 方案 A 前景舞台卡片：双主题零投影（shadowElevation = 0.dp）；
 * 浅色纯净白 + 0.5dp 暖细线；深色暖炭升层 + 0.5dp 顶部微光细边渐变（影消层升）。
 */
@Composable
fun RishiCard(
    modifier: Modifier = Modifier,
    shape: Shape = RoundedCornerShape(RishiRadius.card),
    containerColor: Color = RishiTheme.colors.surface,
    contentPadding: PaddingValues = PaddingValues(16.dp),
    onClick: (() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = RishiTheme.colors
    val border = if (colors.isDark) {
        BorderStroke(
            RishiStroke.hairline,
            Brush.verticalGradient(listOf(colors.surfaceTopEdge, colors.outlineSubtle)),
        )
    } else {
        BorderStroke(RishiStroke.hairline, colors.outlineSubtle)
    }
    if (onClick != null) {
        Surface(
            onClick = onClick,
            modifier = modifier,
            shape = shape,
            color = containerColor,
            border = border,
            shadowElevation = 0.dp,
            tonalElevation = 0.dp,
        ) {
            Column(modifier = Modifier.padding(contentPadding), content = content)
        }
    } else {
        Surface(
            modifier = modifier,
            shape = shape,
            color = containerColor,
            border = border,
            shadowElevation = 0.dp,
            tonalElevation = 0.dp,
        ) {
            Column(modifier = Modifier.padding(contentPadding), content = content)
        }
    }
}

/**
 * 极轻 0.5dp 暖纸分割线，统一替代粗重边框。
 */
@Composable
fun RishiHairlineDivider(
    modifier: Modifier = Modifier,
    insetStart: Dp = 0.dp,
) {
    HorizontalDivider(
        modifier = modifier.padding(start = insetStart),
        thickness = RishiStroke.hairline,
        color = RishiTheme.colors.outlineSubtle,
    )
}

/**
 * 安静克制的分区眉题（不滥用全大写英文口号，仅服务结构分组与次级统计/操作）。
 */
@Composable
fun RishiSectionHeader(
    title: String,
    modifier: Modifier = Modifier,
    trailingText: String? = null,
    trailingAction: (() -> Unit)? = null,
    accent: Boolean = false,
) {
    val colors = RishiTheme.colors
    Row(
        modifier = modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = title,
            style = RishiTheme.typography.sectionEyebrow,
            color = if (accent) colors.brandPrimary else colors.inkSecondary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        if (!trailingText.isNullOrBlank()) {
            Spacer(Modifier.width(8.dp))
            if (trailingAction != null) {
                Text(
                    text = trailingText,
                    style = RishiTheme.typography.numericMeta,
                    color = colors.brandPrimary,
                    maxLines = 1,
                    modifier = Modifier
                        .clip(RoundedCornerShape(RishiRadius.xs))
                        .clickable(onClick = trailingAction)
                        .padding(horizontal = 6.dp, vertical = 4.dp),
                )
            } else {
                Text(
                    text = trailingText,
                    style = RishiTheme.typography.numericMeta,
                    color = colors.inkTertiary,
                    maxLines = 1,
                )
            }
        }
    }
}

/**
 * 紧凑双权指标块（今日支出 / 本月支出 / 本月收入等），防 1.35x 字号折行挤压。
 */
@Composable
fun RishiMetricTile(
    label: String,
    cents: Long,
    modifier: Modifier = Modifier,
    color: Color = RishiTheme.colors.inkPrimary,
    alignment: Alignment.Horizontal = Alignment.Start,
    showPlusSign: Boolean = false,
    integerFontSize: TextUnit = 15.5.sp,
) {
    val colors = RishiTheme.colors
    Column(modifier = modifier, horizontalAlignment = alignment) {
        Text(
            text = label,
            style = RishiTheme.typography.caption,
            color = colors.inkTertiary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Spacer(Modifier.height(2.dp))
        DualWeightAmount(
            cents = cents,
            color = color,
            integerFontSize = integerFontSize,
            integerWeight = FontWeight.SemiBold,
            showPlusSign = showPlusSign,
        )
    }
}

/**
 * 统一非阻断状态提示条（离线 / 同步异常 / AI 429 限流 / 温和告知）。
 */
@Composable
fun RishiStateBanner(
    tone: RishiBannerTone,
    title: String,
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
) {
    val colors = RishiTheme.colors
    val (bg, fg) = when (tone) {
        RishiBannerTone.INFO -> colors.brandWash to colors.brandPrimary
        RishiBannerTone.INCOME -> colors.semanticIncomeWash to colors.semanticIncome
        RishiBannerTone.WARNING -> colors.semanticWarningWash to colors.semanticWarning
        RishiBannerTone.DANGER -> colors.semanticDangerWash to colors.semanticDanger
    }
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(RishiRadius.control),
        color = bg,
        border = BorderStroke(RishiStroke.hairline, fg.copy(alpha = 0.24f)),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = title,
                    style = RishiTheme.typography.bodyMeta.copy(fontWeight = FontWeight.Medium),
                    color = fg,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                if (!subtitle.isNullOrBlank()) {
                    Spacer(Modifier.height(2.dp))
                    Text(
                        text = subtitle,
                        style = RishiTheme.typography.caption,
                        color = colors.inkSecondary,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            if (!actionLabel.isNullOrBlank() && onAction != null) {
                Surface(
                    onClick = onAction,
                    shape = RoundedCornerShape(RishiRadius.pill),
                    color = colors.surface,
                    border = BorderStroke(RishiStroke.hairline, fg.copy(alpha = 0.3f)),
                ) {
                    Text(
                        text = actionLabel,
                        style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.SemiBold),
                        color = fg,
                        maxLines = 1,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                    )
                }
            }
        }
    }
}

/**
 * 统一温和行动空态卡（不写冰冷「暂无数据」，提供清晰下一步动作）。
 */
@Composable
fun RishiEmptyState(
    title: String,
    subtitle: String,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
    content: @Composable (ColumnScope.() -> Unit)? = null,
) {
    val colors = RishiTheme.colors
    RishiCard(modifier = modifier.fillMaxWidth(), contentPadding = PaddingValues(18.dp)) {
        if (icon != null) {
            Box(
                modifier = Modifier
                    .size(36.dp)
                    .clip(CircleShape)
                    .background(colors.surfaceTinted),
                contentAlignment = Alignment.Center,
            ) {
                Icon(icon, contentDescription = null, tint = colors.inkSecondary, modifier = Modifier.size(18.dp))
            }
            Spacer(Modifier.height(10.dp))
        }
        Text(text = title, style = RishiTheme.typography.itemTitle, color = colors.inkPrimary)
        Spacer(Modifier.height(4.dp))
        Text(text = subtitle, style = RishiTheme.typography.bodyMeta, color = colors.inkSecondary)
        if (content != null) {
            Spacer(Modifier.height(12.dp))
            content()
        }
    }
}

/**
 * 统一克制弹窗壳：全屏透明窗口 + 自定义暖色 scrim（彻底消除 Android 15 浮动 FLAG_DIM_BEHIND
 * 强行将浅色状态栏图标反白的缺陷）+ 24dp 圆角 + 0.5dp 细边 + 严格 1 主按钮 + 1 中性按钮配对。
 */
@Composable
fun RishiDialogShell(
    title: String,
    onDismiss: () -> Unit,
    confirmButton: @Composable () -> Unit,
    subtitle: String? = null,
    dismissButton: (@Composable () -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    val colors = RishiTheme.colors
    val backdropInteraction = remember { MutableInteractionSource() }
    val cardInteraction = remember { MutableInteractionSource() }
    val border = if (colors.isDark) {
        BorderStroke(
            RishiStroke.hairline,
            Brush.verticalGradient(listOf(colors.surfaceTopEdge, colors.outlineSubtle)),
        )
    } else {
        BorderStroke(RishiStroke.hairline, colors.outlineSubtle)
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(
            usePlatformDefaultWidth = false,
            decorFitsSystemWindows = false,
        ),
    ) {
        SyncDialogSystemBars(useCustomScrim = true)
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(colors.scrim)
                .clickable(
                    interactionSource = backdropInteraction,
                    indication = null,
                    onClick = onDismiss,
                )
                .statusBarsPadding()
                .navigationBarsPadding()
                .imePadding()
                .padding(horizontal = 24.dp, vertical = 20.dp),
            contentAlignment = Alignment.Center,
        ) {
            Surface(
                modifier = Modifier
                    .fillMaxWidth()
                    .widthIn(max = 420.dp)
                    .clickable(
                        interactionSource = cardInteraction,
                        indication = null,
                        onClick = {},
                    ),
                shape = RoundedCornerShape(RishiRadius.sheet),
                color = colors.surfaceElevated,
                border = border,
                shadowElevation = 0.dp,
                tonalElevation = 0.dp,
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(24.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(
                            text = title,
                            style = RishiTheme.typography.pageTitle.copy(fontSize = 19.sp, lineHeight = 25.sp),
                            color = colors.inkPrimary,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                        if (!subtitle.isNullOrBlank()) {
                            Text(
                                text = subtitle,
                                style = RishiTheme.typography.caption,
                                color = colors.inkTertiary,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                    Box(modifier = Modifier.fillMaxWidth().weight(1f, fill = false)) {
                        content()
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.End,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        if (dismissButton != null) {
                            dismissButton()
                            Spacer(Modifier.width(8.dp))
                        }
                        confirmButton()
                    }
                }
            }
        }
    }
}

/**
 * 38dp 正圆 11% Alpha 淡底盘 + 20dp 精炼实色图标。
 */
@Composable
fun CategoryBadge(
    iconKey: String?,
    colorToken: String?,
    modifier: Modifier = Modifier,
    size: Dp = 38.dp,
    iconSize: Dp = 20.dp,
    selected: Boolean = false,
) {
    val colors = RishiTheme.colors
    val tint = if (selected) colors.brandPrimary else colors.categoryColor(colorToken)
    val bgAlpha = if (selected) 0.16f else 0.11f
    Box(
        modifier = modifier
            .size(size)
            .clip(CircleShape)
            .background(tint.copy(alpha = bgAlpha)),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = RishiIcons.forCategory(iconKey),
            contentDescription = null,
            tint = tint,
            modifier = Modifier.size(iconSize),
        )
    }
}

@Composable
fun RishiPill(
    text: String,
    modifier: Modifier = Modifier,
    selected: Boolean = false,
    onClick: (() -> Unit)? = null,
) {
    val colors = RishiTheme.colors
    val bg = if (selected) colors.brandWash else colors.surfaceTinted
    val fg = if (selected) colors.brandPrimary else colors.inkSecondary
    val border = if (selected) BorderStroke(RishiStroke.hairline, colors.brandPrimary.copy(alpha = 0.35f)) else null
    if (onClick != null) {
        Surface(
            onClick = onClick,
            modifier = modifier.heightIn(min = 34.dp),
            shape = RoundedCornerShape(RishiRadius.pill),
            color = bg,
            border = border,
        ) {
            Box(
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = text,
                    style = RishiTheme.typography.bodyMeta.copy(fontWeight = if (selected) FontWeight.Medium else FontWeight.Normal),
                    color = fg,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    } else {
        Surface(
            modifier = modifier,
            shape = RoundedCornerShape(RishiRadius.pill),
            color = bg,
            border = border,
        ) {
            Box(
                modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = text,
                    style = RishiTheme.typography.caption,
                    color = fg,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

/**
 * 统一旗舰级可滑动流水行（今日页与账本页共用）：
 * - 右滑：朱印赤淡底 + 星标，切换「值得」并自动回弹归位；
 * - 左滑：警示红底 + 垃圾桶，软删除并触发底部撤销提示；
 * - 点击整行：打开编辑 Sheet；行尾干净双权对齐金额。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SwipeableTransactionRow(
    tx: Transaction,
    category: Category?,
    accountName: String,
    targetAccountName: String? = null,
    onEdit: () -> Unit,
    onToggleWorthy: () -> Unit,
    onDelete: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    val dismissState = rememberSwipeToDismissBoxState(
        confirmValueChange = { value ->
            when (value) {
                SwipeToDismissBoxValue.StartToEnd -> {
                    haptics.perform(RishiHapticTier.THRESHOLD)
                    onToggleWorthy()
                    false
                }
                SwipeToDismissBoxValue.EndToStart -> {
                    haptics.perform(RishiHapticTier.WARNING)
                    onDelete()
                    true
                }
                SwipeToDismissBoxValue.Settled -> false
            }
        },
        positionalThreshold = { it * 0.36f },
    )

    SwipeToDismissBox(
        state = dismissState,
        modifier = modifier.clip(RoundedCornerShape(RishiRadius.card)),
        backgroundContent = {
            val dir = dismissState.dismissDirection
            val bgColor by animateColorAsState(
                targetValue = when (dir) {
                    SwipeToDismissBoxValue.StartToEnd -> colors.brandWash
                    SwipeToDismissBoxValue.EndToStart -> colors.semanticDangerWash
                    SwipeToDismissBoxValue.Settled -> colors.surfaceTinted
                },
                label = "SwipeRowBg",
            )
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(bgColor, RoundedCornerShape(RishiRadius.card))
                    .padding(horizontal = 20.dp),
            ) {
                if (dir == SwipeToDismissBoxValue.StartToEnd) {
                    Row(
                        modifier = Modifier.align(Alignment.CenterStart),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Icon(RishiIcons.Star, contentDescription = null, tint = colors.brandPrimary, modifier = Modifier.size(18.dp))
                        Text(
                            text = if (tx.worthy) "取消值得" else "标为值得",
                            style = RishiTheme.typography.caption,
                            color = colors.brandPrimary,
                        )
                    }
                } else if (dir == SwipeToDismissBoxValue.EndToStart) {
                    Row(
                        modifier = Modifier.align(Alignment.CenterEnd),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Text("删除", style = RishiTheme.typography.caption, color = colors.semanticDanger)
                        Icon(RishiIcons.Trash, contentDescription = null, tint = colors.semanticDanger, modifier = Modifier.size(18.dp))
                    }
                }
            }
        },
    ) {
        val amountColor = when (tx.type) {
            FlowType.INCOME -> colors.semanticIncome
            FlowType.EXPENSE -> colors.inkPrimary
            FlowType.TRANSFER -> colors.inkSecondary
        }
        val subtitleMeta = buildString {
            append(if (tx.type == FlowType.TRANSFER) "转账" else (category?.name ?: "其他"))
            append(" · ")
            if (tx.type == FlowType.TRANSFER && !targetAccountName.isNullOrBlank()) {
                append("$accountName → $targetAccountName")
            } else {
                append(accountName)
            }
        }
        val timeSuffix = tx.time.takeIf { it.isNotBlank() }?.let { " · $it" }.orEmpty()
        RishiCard(
            modifier = Modifier.fillMaxWidth(),
            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 12.dp),
            onClick = {
                haptics.perform(RishiHapticTier.KEY_TAP)
                onEdit()
            },
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                CategoryBadge(
                    iconKey = if (tx.type == FlowType.TRANSFER) "swapmoney" else (category?.icon ?: "other"),
                    colorToken = if (tx.type == FlowType.TRANSFER) "move" else (category?.colorToken ?: "other"),
                    size = 38.dp,
                    iconSize = 19.dp,
                )
                Spacer(Modifier.width(12.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(5.dp),
                    ) {
                        Text(
                            text = tx.note.ifBlank { if (tx.type == FlowType.TRANSFER) "账户转账" else (category?.name ?: "记账") },
                            style = RishiTheme.typography.itemTitle,
                            color = colors.inkPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false),
                        )
                        if (tx.worthy) {
                            Icon(
                                RishiIcons.StarFilled,
                                contentDescription = "值得",
                                tint = colors.brandPrimary,
                                modifier = Modifier.size(13.dp),
                            )
                        }
                    }
                    Spacer(Modifier.height(2.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            text = subtitleMeta,
                            style = RishiTheme.typography.caption,
                            color = colors.inkSecondary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false),
                        )
                        if (timeSuffix.isNotEmpty()) {
                            Text(
                                text = timeSuffix,
                                style = RishiTheme.typography.caption,
                                color = colors.inkTertiary,
                                maxLines = 1,
                                softWrap = false,
                            )
                        }
                    }
                }
                Spacer(Modifier.width(10.dp))
                DualWeightAmount(
                    cents = when (tx.type) {
                        FlowType.EXPENSE -> -tx.amountCents
                        FlowType.INCOME -> tx.amountCents
                        FlowType.TRANSFER -> tx.amountCents
                    },
                    color = amountColor,
                    integerFontSize = 16.sp,
                    integerWeight = FontWeight.SemiBold,
                    showPlusSign = tx.type == FlowType.INCOME,
                )
            }
        }
    }
}

/**
 * 让处于水平 padding 容器内的横向滚动条（如 LazyRow Chip 行）破出左右留白直达屏幕物理边缘，
 * 配合 LazyRow 的 contentPadding = PaddingValues(horizontal = bleed) 实现自然边缘滚动，避免硬切半字。
 */
fun Modifier.fullBleedHorizontal(bleed: Dp = 16.dp): Modifier = this.layout { measurable, constraints ->
    val bleedPx = bleed.roundToPx()
    val looseMaxWidth = if (constraints.hasBoundedWidth) constraints.maxWidth + bleedPx * 2 else constraints.maxWidth
    val placeable = measurable.measure(constraints.copy(minWidth = 0, maxWidth = looseMaxWidth))
    layout(placeable.width - bleedPx * 2, placeable.height) {
        placeable.place(-bleedPx, 0)
    }
}

/**
 * 同步 Dialog / ModalBottomSheet 窗口的状态栏与导航栏图标亮暗对比度，
 * 防止宣纸浅色弹窗图标闪白或暖炭深色弹层图标翻黑不可读。
 */
@Composable
fun SyncDialogSystemBars(
    useCustomScrim: Boolean = false,
    forceLightStatusIcons: Boolean = false,
) {
    val isDark = RishiTheme.colors.isDark
    val view = LocalView.current
    SideEffect {
        val window = generateSequence(view.parent) { it.parent }
            .filterIsInstance<DialogWindowProvider>()
            .firstOrNull()?.window ?: return@SideEffect
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS)
        if (useCustomScrim) {
            window.clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
            window.setDimAmount(0f)
        } else {
            window.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
            window.setDimAmount(if (isDark) 0.56f else 0.36f)
        }
        @Suppress("DEPRECATION")
        window.statusBarColor = AndroidColor.TRANSPARENT
        @Suppress("DEPRECATION")
        window.navigationBarColor = AndroidColor.TRANSPARENT
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            @Suppress("DEPRECATION")
            window.isStatusBarContrastEnforced = false
            window.isNavigationBarContrastEnforced = false
        }
        val applyAppearance = {
            val controller = WindowInsetsControllerCompat(window, window.decorView)
            controller.isAppearanceLightStatusBars = if (forceLightStatusIcons) false else !isDark
            controller.isAppearanceLightNavigationBars = !isDark
        }
        applyAppearance()
        window.decorView.post(applyAppearance)
    }
}
