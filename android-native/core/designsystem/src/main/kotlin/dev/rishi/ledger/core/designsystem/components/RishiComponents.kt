package dev.rishi.ledger.core.designsystem.components

import android.graphics.Color as AndroidColor
import android.os.Build
import android.view.WindowManager
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat
import dev.rishi.ledger.core.designsystem.icons.RishiIcons
import dev.rishi.ledger.core.designsystem.motion.LocalReducedMotion
import dev.rishi.ledger.core.designsystem.motion.LocalRishiHaptics
import dev.rishi.ledger.core.designsystem.motion.RishiHapticTier
import dev.rishi.ledger.core.designsystem.motion.RishiMotion
import dev.rishi.ledger.core.designsystem.theme.RishiRadius
import dev.rishi.ledger.core.designsystem.theme.RishiStroke
import dev.rishi.ledger.core.designsystem.theme.RishiTheme
import dev.rishi.ledger.core.model.Category
import dev.rishi.ledger.core.model.FlowType
import dev.rishi.ledger.core.model.Money
import dev.rishi.ledger.core.model.Transaction
import kotlin.math.abs
import kotlin.math.roundToInt

enum class RishiBannerTone {
    INFO,
    INCOME,
    WARNING,
    DANGER,
}

/**
 * 双权金额排版组件（Newsreader 衬线等宽数字）：
 * 货币符号与小数位适度缩档至 0.78x（alpha 0.84），既保持主次韵律又不把数字劈成三截。
 */
@Composable
fun DualWeightAmount(
    cents: Long,
    modifier: Modifier = Modifier,
    color: Color = RishiTheme.colors.inkPrimary,
    integerFontSize: TextUnit = 30.sp,
    integerWeight: FontWeight = FontWeight.SemiBold,
    showPlusSign: Boolean = false,
    showCurrency: Boolean = true,
) {
    val parts = Money.formatDualWeight(cents, showPlusSign = showPlusSign, showCurrency = showCurrency)
    val minorSize = (integerFontSize.value * 0.78f).sp
    val minorColor = color.copy(alpha = 0.84f)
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
 * 方案 A 温润宣纸卡片：浅色使用宣纸面 #FDFBF7（不刺眼），深色使用暖炭升层 + 0.5dp 顶边微光。
 * 默认不叠重投影，如需悬浮感请使用 elevated = true（严格遵守投影/边框二选一）。
 */
@Composable
fun RishiCard(
    modifier: Modifier = Modifier,
    shape: Shape = RoundedCornerShape(RishiRadius.card),
    containerColor: Color = RishiTheme.colors.surface,
    contentPadding: PaddingValues = PaddingValues(14.dp),
    elevated: Boolean = false,
    onClick: (() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = RishiTheme.colors
    val border = if (elevated && !colors.isDark) {
        null
    } else if (colors.isDark) {
        BorderStroke(
            RishiStroke.hairline,
            Brush.verticalGradient(listOf(colors.surfaceTopEdge, colors.outlineSubtle)),
        )
    } else {
        BorderStroke(RishiStroke.hairline, colors.outlineSubtle)
    }
    val shadowMod = if (elevated && !colors.isDark) {
        Modifier.shadow(
            elevation = 8.dp,
            shape = shape,
            ambientColor = Color(0x202A2118),
            spotColor = Color(0x262A2118),
        )
    } else Modifier
    if (onClick != null) {
        Surface(
            onClick = onClick,
            modifier = modifier.then(shadowMod),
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
            modifier = modifier.then(shadowMod),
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
 * 合并纸页分组卡片：把同日流水或同组设置放进同一张宣纸卡片内，行间用 0.5dp 细线分隔，
 * 彻底根治“白砖堆砌”与吸顶硬切。
 */
@Composable
fun RishiGroupedCard(
    modifier: Modifier = Modifier,
    header: (@Composable () -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = RishiTheme.colors
    RishiCard(
        modifier = modifier.fillMaxWidth(),
        containerColor = colors.surface,
        contentPadding = PaddingValues(0.dp),
    ) {
        if (header != null) {
            Box(modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp)) {
                header()
            }
            RishiHairlineDivider()
        }
        content()
    }
}

/**
 * 极轻 0.5dp 暖纸分割线。
 */
@Composable
fun RishiHairlineDivider(
    modifier: Modifier = Modifier,
    insetStart: Dp = 0.dp,
    insetEnd: Dp = 0.dp,
) {
    HorizontalDivider(
        modifier = modifier.padding(start = insetStart, end = insetEnd),
        thickness = RishiStroke.hairline,
        color = RishiTheme.colors.outlineSubtle,
    )
}

/**
 * 安静克制的分区标题（不滥用全大写英文口号，仅服务结构分组与次级统计/操作）。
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
            color = if (accent) colors.brandInk else colors.inkSecondary,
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
                    color = colors.brandInk,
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
 * 弹簧滑块分段控件（替代粗糙笨重的 Stock Material 分段或散装胶囊）。
 */
@Composable
fun <T> RishiSegmentedControl(
    options: List<Pair<T, String>>,
    selected: T,
    onSelect: (T) -> Unit,
    modifier: Modifier = Modifier,
    height: Dp = 36.dp,
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    val reducedMotion = LocalReducedMotion.current
    val fontScale = androidx.compose.ui.platform.LocalDensity.current.fontScale
    val effectiveHeight = if (fontScale > 1.15f) height * (1f + (fontScale - 1f) * 0.65f) else height
    val selectedIndex = options.indexOfFirst { it.first == selected }.coerceAtLeast(0)
    val shape = RoundedCornerShape(RishiRadius.control)

    BoxWithConstraints(
        modifier = modifier
            .height(effectiveHeight)
            .clip(shape)
            .background(if (colors.isDark) colors.surface else colors.surfaceTinted)
            .then(
                if (colors.isDark) {
                    Modifier.border(RishiStroke.hairline, colors.outlineSubtle, shape)
                } else Modifier
            )
            .padding(3.dp),
    ) {
        val segWidth = maxWidth / options.size.coerceAtLeast(1)
        val thumbOffset by animateDpAsState(
            targetValue = segWidth * selectedIndex,
            animationSpec = RishiMotion.snappy(reducedMotion),
            label = "SegmentedThumbOffset",
        )
        val thumbShape = RoundedCornerShape(RishiRadius.control - 2.dp)
        Box(
            modifier = Modifier
                .offset(x = thumbOffset)
                .width(segWidth)
                .fillMaxHeight()
                .then(
                    if (!colors.isDark) {
                        Modifier.shadow(2.dp, thumbShape, ambientColor = Color(0x182A2118), spotColor = Color(0x1E2A2118))
                    } else Modifier
                )
                .clip(thumbShape)
                .background(if (colors.isDark) Color(0xFF38332D) else Color.White)
                .then(
                    if (colors.isDark) {
                        Modifier.border(RishiStroke.hairline, colors.outlineStrong.copy(alpha = 0.70f), thumbShape)
                    } else Modifier
                ),
        )
        Row(modifier = Modifier.fillMaxSize()) {
            options.forEach { (value, label) ->
                val isSel = value == selected
                val textColor by animateColorAsState(
                    targetValue = if (isSel) colors.inkPrimary else colors.inkSecondary,
                    label = "SegTextColor",
                )
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight()
                        .clip(thumbShape)
                        .clickable(
                            interactionSource = remember(label) { MutableInteractionSource() },
                            indication = null,
                        ) {
                            if (!isSel) {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                onSelect(value)
                            }
                        },
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = label,
                        style = RishiTheme.typography.bodyMeta.copy(
                            fontWeight = if (isSel) FontWeight.SemiBold else FontWeight.Normal,
                            fontSize = 12.5.sp,
                        ),
                        color = textColor,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}

/**
 * 自定义暖纸/暖炭高对比开关：彻底解决深色关闭态 Switch 糊成一团的 P0 可读性缺陷。
 */
@Composable
fun RishiSwitch(
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    val reducedMotion = LocalReducedMotion.current
    val trackW = 44.dp
    val trackH = 26.dp
    val thumbSize = 20.dp

    val trackColor by animateColorAsState(
        targetValue = when {
            checked -> colors.brandPrimary
            colors.isDark -> Color(0xFF3E3933)
            else -> Color(0xFFDDD5C7)
        },
        label = "SwitchTrack",
    )
    val thumbColor by animateColorAsState(
        targetValue = when {
            checked -> Color.White
            colors.isDark -> Color(0xFFD6CEC2)
            else -> Color.White
        },
        label = "SwitchThumb",
    )
    val thumbOffset by animateDpAsState(
        targetValue = if (checked) trackW - thumbSize - 3.dp else 3.dp,
        animationSpec = RishiMotion.snappy(reducedMotion),
        label = "SwitchOffset",
    )
    val borderColor = when {
        checked -> Color.Transparent
        colors.isDark -> colors.outlineStrong
        else -> colors.outlineStrong.copy(alpha = 0.5f)
    }

    Box(
        modifier = modifier
            .size(width = trackW, height = trackH)
            .clip(CircleShape)
            .background(if (enabled) trackColor else trackColor.copy(alpha = 0.45f))
            .border(RishiStroke.hairline, borderColor, CircleShape)
            .toggleable(
                value = checked,
                enabled = enabled,
                role = Role.Switch,
            ) { next ->
                haptics.perform(RishiHapticTier.KEY_TAP)
                onCheckedChange(next)
            },
        contentAlignment = Alignment.CenterStart,
    ) {
        Box(
            modifier = Modifier
                .offset(x = thumbOffset)
                .size(thumbSize)
                .shadow(1.5.dp, CircleShape, ambientColor = Color(0x28000000), spotColor = Color(0x28000000))
                .clip(CircleShape)
                .background(thumbColor),
        )
    }
}

/**
 * 紧凑纸韵输入框（替代笨重 54–64dp 的默认 OutlinedTextField）。
 */
@Composable
fun RishiTextField(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    placeholder: String = "",
    singleLine: Boolean = true,
    minLines: Int = 1,
    minHeight: Dp = 40.dp,
    containerColor: Color = RishiTheme.colors.surface,
    leadingIcon: (@Composable () -> Unit)? = null,
    trailingIcon: (@Composable () -> Unit)? = null,
    visualTransformation: VisualTransformation = VisualTransformation.None,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
    enabled: Boolean = true,
    textStyle: TextStyle = RishiTheme.typography.bodyMeta.copy(fontSize = 13.5.sp),
) {
    val colors = RishiTheme.colors
    var focused by remember { mutableStateOf(false) }
    val shape = RoundedCornerShape(RishiRadius.input)
    val borderColor by animateColorAsState(
        targetValue = if (focused) colors.brandInk else colors.outlineSubtle,
        label = "FieldBorder",
    )
    BasicTextField(
        value = value,
        onValueChange = onValueChange,
        enabled = enabled,
        singleLine = singleLine,
        minLines = minLines,
        textStyle = textStyle.copy(color = colors.inkPrimary),
        cursorBrush = SolidColor(colors.brandInk),
        visualTransformation = visualTransformation,
        keyboardOptions = keyboardOptions,
        keyboardActions = keyboardActions,
        modifier = modifier
            .heightIn(min = minHeight)
            .onFocusChanged { focused = it.isFocused },
        decorationBox = { innerTextField ->
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(shape)
                    .background(containerColor)
                    .border(if (focused) RishiStroke.standard else RishiStroke.hairline, borderColor, shape)
                    .padding(horizontal = 12.dp, vertical = if (singleLine) 8.dp else 10.dp),
                verticalAlignment = if (singleLine) Alignment.CenterVertically else Alignment.Top,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                if (leadingIcon != null) leadingIcon()
                Box(modifier = Modifier.weight(1f), contentAlignment = if (singleLine) Alignment.CenterStart else Alignment.TopStart) {
                    if (value.isEmpty() && placeholder.isNotEmpty()) {
                        Text(
                            text = placeholder,
                            style = textStyle,
                            color = colors.inkTertiary,
                            maxLines = if (singleLine) 1 else 3,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    innerTextField()
                }
                if (trailingIcon != null) trailingIcon()
            }
        },
    )
}

/**
 * 紧凑双权指标块。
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
 * 统一非阻断状态提示条。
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
        RishiBannerTone.INFO -> colors.brandWash to colors.brandInk
        RishiBannerTone.INCOME -> colors.semanticIncomeWash to colors.semanticIncome
        RishiBannerTone.WARNING -> colors.semanticWarningWash to colors.semanticWarning
        RishiBannerTone.DANGER -> colors.semanticDangerWash to colors.semanticDanger
    }
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(RishiRadius.control),
        color = bg,
        border = BorderStroke(RishiStroke.hairline, fg.copy(alpha = 0.28f)),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 9.dp),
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
                    border = BorderStroke(RishiStroke.hairline, fg.copy(alpha = 0.35f)),
                ) {
                    Text(
                        text = actionLabel,
                        style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.SemiBold),
                        color = fg,
                        maxLines = 1,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                    )
                }
            }
        }
    }
}

/**
 * 统一温和行动空态卡。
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
                    .size(34.dp)
                    .clip(CircleShape)
                    .background(colors.surfaceTinted),
                contentAlignment = Alignment.Center,
            ) {
                Icon(icon, contentDescription = null, tint = colors.inkSecondary, modifier = Modifier.size(17.dp))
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
 * 统一克制弹窗壳（全屏透明窗口 + 自定义暖色 scrim，防状态栏图标反白/翻黑）。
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
    val hostDensity = LocalDensity.current
    val backdropInteraction = remember { MutableInteractionSource() }
    val cardInteraction = remember { MutableInteractionSource() }
    val shape = RoundedCornerShape(RishiRadius.sheet)
    val border = if (colors.isDark) {
        BorderStroke(
            RishiStroke.hairline,
            Brush.verticalGradient(listOf(colors.surfaceTopEdge, colors.outlineSubtle)),
        )
    } else null

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(
            usePlatformDefaultWidth = false,
            decorFitsSystemWindows = false,
        ),
    ) {
        CompositionLocalProvider(LocalDensity provides hostDensity) {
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
                    .then(
                        if (!colors.isDark) Modifier.shadow(16.dp, shape, ambientColor = Color(0x282A2118), spotColor = Color(0x322A2118)) else Modifier
                    )
                    .clickable(
                        interactionSource = cardInteraction,
                        indication = null,
                        onClick = {},
                    ),
                shape = shape,
                color = colors.surfaceElevated,
                border = border,
                shadowElevation = 0.dp,
                tonalElevation = 0.dp,
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(22.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(
                            text = title,
                            style = RishiTheme.typography.pageTitle,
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
}

/**
 * 精致东方低饱和分类圆标（默认 34dp / 17dp 图标，柔和淡底）。
 */
@Composable
fun CategoryBadge(
    iconKey: String?,
    colorToken: String?,
    modifier: Modifier = Modifier,
    size: Dp = 34.dp,
    iconSize: Dp = 17.dp,
    selected: Boolean = false,
) {
    val colors = RishiTheme.colors
    val tint = if (selected) colors.brandInk else colors.categoryColor(colorToken)
    val bgAlpha = if (selected) {
        if (colors.isDark) 0.24f else 0.16f
    } else {
        if (colors.isDark) 0.19f else 0.11f
    }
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

/**
 * 统一胶囊控件（深色选中态采用高对比 brandInk #F28B79 文字 + 清晰 1dp 描边，绝不发暗模糊）。
 */
@Composable
fun RishiPill(
    text: String,
    modifier: Modifier = Modifier,
    selected: Boolean = false,
    onClick: (() -> Unit)? = null,
) {
    val colors = RishiTheme.colors
    val bg = when {
        selected -> colors.brandWash
        else -> colors.surfaceTinted
    }
    val fg = when {
        selected -> colors.brandInk
        else -> colors.inkSecondary
    }
    val border = when {
        selected && colors.isDark -> BorderStroke(RishiStroke.standard, colors.brandInk.copy(alpha = 0.60f))
        selected -> BorderStroke(RishiStroke.hairline, colors.brandInk.copy(alpha = 0.42f))
        colors.isDark -> BorderStroke(RishiStroke.hairline, colors.outlineSubtle)
        else -> null
    }
    val textStyle = RishiTheme.typography.bodyMeta.copy(
        fontSize = 12.sp,
        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
    )
    if (onClick != null) {
        Surface(
            onClick = onClick,
            modifier = modifier.heightIn(min = 32.dp),
            shape = RoundedCornerShape(RishiRadius.pill),
            color = bg,
            border = border,
        ) {
            Box(
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = text,
                    style = textStyle,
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
                modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = text,
                    style = RishiTheme.typography.caption.copy(fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal),
                    color = fg,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

/**
 * 可滑动流水行：
 * - 支持 grouped = true 嵌入 RishiGroupedCard（零独立边框、细线分隔）；
 * - 元信息行改用单 Text + buildAnnotatedString，彻底根治 3–5 位数金额下账户名被错误截断与空白断层 Bug；
 * - 受限阻尼位移（最大 ±96dp），阈值瞬间变色 + 触觉提示，避免与系统侧边返回手势打架。
 */
@Composable
fun SwipeableTransactionRow(
    tx: Transaction,
    category: Category?,
    accountName: String,
    targetAccountName: String? = null,
    onEdit: () -> Unit,
    onToggleWorthy: () -> Unit,
    onDelete: () -> Unit,
    grouped: Boolean = true,
    modifier: Modifier = Modifier,
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    val reducedMotion = LocalReducedMotion.current
    val density = androidx.compose.ui.platform.LocalDensity.current
    val maxDragPx = with(density) { 96.dp.toPx() }
    val armPx = with(density) { 64.dp.toPx() }

    var dragX by remember(tx.id) { mutableFloatStateOf(0f) }
    var armedDir by remember(tx.id) { mutableStateOf(0) } // -1 delete, +1 worthy
    val animatedOffset by animateDpAsState(
        targetValue = with(density) { dragX.toDp() },
        animationSpec = if (dragX == 0f) RishiMotion.snappy(reducedMotion) else androidx.compose.animation.core.snap(),
        label = "TxSwipeOffset",
    )

    val rowBgColor = when {
        dragX > 4f -> if (armedDir == 1) colors.brandWash else colors.brandWash.copy(alpha = 0.55f)
        dragX < -4f -> if (armedDir == -1) colors.semanticDangerWash else colors.semanticDangerWash.copy(alpha = 0.55f)
        else -> Color.Transparent
    }

    val amountColor = when (tx.type) {
        FlowType.INCOME -> colors.semanticIncome
        FlowType.EXPENSE -> colors.inkPrimary
        FlowType.TRANSFER -> colors.inkSecondary
    }
    val metaAnnotated = remember(tx, category?.name, accountName, targetAccountName, colors.inkSecondary, colors.inkTertiary) {
        buildAnnotatedString {
            withStyle(SpanStyle(color = colors.inkSecondary)) {
                append(if (tx.type == FlowType.TRANSFER) "转账" else (category?.name ?: "其他"))
                append(" · ")
                if (tx.type == FlowType.TRANSFER && !targetAccountName.isNullOrBlank()) {
                    append("$accountName→$targetAccountName")
                } else {
                    append(accountName)
                }
            }
            if (tx.time.isNotBlank()) {
                withStyle(SpanStyle(color = colors.inkTertiary)) {
                    append(" · ${tx.time}")
                }
            }
        }
    }

    val rowContent: @Composable () -> Unit = {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .background(rowBgColor),
        ) {
            if (dragX > 8f) {
                Row(
                    modifier = Modifier.align(Alignment.CenterStart).padding(start = 16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    Icon(
                        if (tx.worthy) RishiIcons.Star else RishiIcons.StarFilled,
                        contentDescription = null,
                        tint = colors.brandInk,
                        modifier = Modifier.size(16.dp),
                    )
                    Text(
                        text = if (tx.worthy) "取消" else "值得",
                        style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.SemiBold),
                        color = colors.brandInk,
                    )
                }
            } else if (dragX < -8f) {
                Row(
                    modifier = Modifier.align(Alignment.CenterEnd).padding(end = 16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    Text(
                        text = "删除",
                        style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.SemiBold),
                        color = colors.semanticDanger,
                    )
                    Icon(
                        RishiIcons.Trash,
                        contentDescription = null,
                        tint = colors.semanticDanger,
                        modifier = Modifier.size(16.dp),
                    )
                }
            }

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .offset { IntOffset(animatedOffset.roundToPx(), 0) }
                    .background(if (grouped) colors.surface else colors.surface)
                    .pointerInput(tx.id, maxDragPx, armPx) {
                        detectHorizontalDragGestures(
                            onDragEnd = {
                                when (armedDir) {
                                    1 -> onToggleWorthy()
                                    -1 -> {
                                        haptics.perform(RishiHapticTier.WARNING)
                                        onDelete()
                                    }
                                }
                                dragX = 0f
                                armedDir = 0
                            },
                            onDragCancel = {
                                dragX = 0f
                                armedDir = 0
                            },
                            onHorizontalDrag = { change, dragAmount ->
                                val next = (dragX + dragAmount * 0.85f).coerceIn(-maxDragPx, maxDragPx)
                                if (abs(next) > 2f) change.consume()
                                dragX = next
                                val nextDir = when {
                                    next >= armPx -> 1
                                    next <= -armPx -> -1
                                    else -> 0
                                }
                                if (nextDir != armedDir && nextDir != 0) {
                                    haptics.perform(RishiHapticTier.THRESHOLD)
                                }
                                armedDir = nextDir
                            },
                        )
                    }
                    .clickable {
                        haptics.perform(RishiHapticTier.KEY_TAP)
                        onEdit()
                    }
                    .padding(horizontal = 14.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                CategoryBadge(
                    iconKey = if (tx.type == FlowType.TRANSFER) "swapmoney" else (category?.icon ?: "other"),
                    colorToken = if (tx.type == FlowType.TRANSFER) "move" else (category?.colorToken ?: "other"),
                    size = 34.dp,
                    iconSize = 17.dp,
                )
                Spacer(Modifier.width(11.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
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
                                tint = colors.brandInk,
                                modifier = Modifier.size(12.dp),
                            )
                        }
                    }
                    Spacer(Modifier.height(1.dp))
                    Text(
                        text = metaAnnotated,
                        style = RishiTheme.typography.caption,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Spacer(Modifier.width(10.dp))
                DualWeightAmount(
                    cents = when (tx.type) {
                        FlowType.EXPENSE -> -tx.amountCents
                        FlowType.INCOME -> tx.amountCents
                        FlowType.TRANSFER -> tx.amountCents
                    },
                    color = amountColor,
                    integerFontSize = 15.5.sp,
                    integerWeight = FontWeight.SemiBold,
                    showPlusSign = tx.type == FlowType.INCOME,
                )
            }
        }
    }

    if (grouped) {
        Box(modifier = modifier.fillMaxWidth()) { rowContent() }
    } else {
        RishiCard(
            modifier = modifier.fillMaxWidth(),
            contentPadding = PaddingValues(0.dp),
        ) {
            rowContent()
        }
    }
}

/**
 * 横向滚动容器右侧平滑渐隐遮罩（消除芯片在 360dp 屏幕右边缘被硬削半字的 P0 缺陷）。
 */
fun Modifier.horizontalFadingEdge(
    endFade: Dp = 28.dp,
    startFade: Dp = 0.dp,
): Modifier = this
    .graphicsLayer(compositingStrategy = CompositingStrategy.Offscreen)
    .drawWithContent {
        drawContent()
        val endPx = endFade.toPx().coerceAtMost(size.width * 0.25f)
        val startPx = startFade.toPx().coerceAtMost(size.width * 0.15f)
        if (endPx > 1f) {
            drawRect(
                brush = Brush.horizontalGradient(
                    colors = listOf(Color.Black, Color.Transparent),
                    startX = size.width - endPx,
                    endX = size.width,
                ),
                blendMode = BlendMode.DstIn,
            )
        }
        if (startPx > 1f) {
            drawRect(
                brush = Brush.horizontalGradient(
                    colors = listOf(Color.Transparent, Color.Black),
                    startX = 0f,
                    endX = startPx,
                ),
                blendMode = BlendMode.DstIn,
            )
        }
    }

/**
 * 日/月视图水平滑动翻页检测（避免与子项小滑冲突，阈值 72dp）。
 */
fun Modifier.rishiHorizontalPageSwipe(
    onPrev: () -> Unit,
    onNext: () -> Unit,
): Modifier = composed {
    val haptics = LocalRishiHaptics.current
    val thresholdPx = with(androidx.compose.ui.platform.LocalDensity.current) { 72.dp.toPx() }
    var acc = remember { 0f }
    this.pointerInput(onPrev, onNext, thresholdPx) {
        detectHorizontalDragGestures(
            onDragStart = { acc = 0f },
            onDragCancel = { acc = 0f },
            onDragEnd = {
                when {
                    acc >= thresholdPx -> {
                        haptics.perform(RishiHapticTier.KEY_TAP)
                        onPrev()
                    }
                    acc <= -thresholdPx -> {
                        haptics.perform(RishiHapticTier.KEY_TAP)
                        onNext()
                    }
                }
                acc = 0f
            },
            onHorizontalDrag = { _, dragAmount ->
                acc += dragAmount
            },
        )
    }
}

/**
 * 让处于水平 padding 容器内的横向滚动条破出左右留白直达屏幕物理边缘。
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
 * 同步 Dialog / ModalBottomSheet 窗口的状态栏与导航栏图标亮暗对比度。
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
