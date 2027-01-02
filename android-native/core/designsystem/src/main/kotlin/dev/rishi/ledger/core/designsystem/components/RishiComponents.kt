package dev.rishi.ledger.core.designsystem.components

import android.graphics.Color as AndroidColor
import android.os.Build
import android.view.WindowManager
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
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
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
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
import dev.rishi.ledger.core.designsystem.motion.rishiPressScale
import dev.rishi.ledger.core.designsystem.theme.RishiHeroNumFont
import dev.rishi.ledger.core.designsystem.theme.RishiRadius
import dev.rishi.ledger.core.designsystem.theme.RishiSpacing
import dev.rishi.ledger.core.designsystem.theme.RishiStroke
import dev.rishi.ledger.core.designsystem.theme.RishiTheme
import dev.rishi.ledger.core.model.Category
import dev.rishi.ledger.core.model.FlowType
import dev.rishi.ledger.core.model.Money
import dev.rishi.ledger.core.model.Transaction
import kotlinx.coroutines.delay
import kotlin.math.abs
import kotlin.math.roundToInt

enum class RishiBannerTone {
    INFO,
    INCOME,
    WARNING,
    DANGER,
}

enum class RishiActionState {
    IDLE,
    LOADING,
    SUCCESS,
}

/**
 * 旗舰主屏氛围光幕背景（对标 Apple iOS 26 Native / Gemini / Stripe）：
 * 顶部 260dp 极轻矿雾垂直渐隐入画布 + 右上角低饱和暖丝微光，彻底告别死板平灰底；
 * 仅作用于画布背景层，确保前景文字对比度零受损。
 */
@Composable
fun RishiAtmosphereBackdrop(
    modifier: Modifier = Modifier,
    scenic: Boolean = false,
) {
    val colors = RishiTheme.colors
    Canvas(modifier = modifier.fillMaxSize()) {
        drawRect(color = colors.canvas)
        val mistHeight = (if (scenic) 340.dp else 230.dp).toPx().coerceAtMost(size.height)
        drawRect(
            brush = Brush.verticalGradient(
                0.0f to colors.atmosphereTop.copy(alpha = if (colors.isDark) 0.52f else 0.78f),
                0.58f to colors.atmosphereTop.copy(alpha = if (colors.isDark) 0.16f else 0.24f),
                1.0f to Color.Transparent,
                startY = 0f,
                endY = mistHeight,
            ),
            size = androidx.compose.ui.geometry.Size(size.width, mistHeight),
        )
        if (!colors.isDark) {
            val glowCenter = Offset(size.width * 0.88f, (if (scenic) 110.dp else 72.dp).toPx())
            val glowRadius = size.width * (if (scenic) 0.62f else 0.48f)
            drawCircle(
                brush = Brush.radialGradient(
                    0.0f to colors.atmosphereGlow.copy(alpha = if (scenic) 0.58f else 0.36f),
                    0.55f to colors.atmosphereGlow.copy(alpha = 0.14f),
                    1.0f to Color.Transparent,
                    center = glowCenter,
                    radius = glowRadius,
                ),
                radius = glowRadius,
                center = glowCenter,
            )
        }
    }
}

/**
 * 双权金额排版组件（Inter 可变光学数字 `tnum, lnum, cv05, ss01`）：
 * 大号主角金额（≥32sp）采用 0.58x 货币符与 0.64x 小数位自然降级，营造 Apple Wallet / iOS Native 雕塑比例；
 * 常规列表金额采用 0.78x 适度缩档，兼顾易读与精致韵律。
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
    val isHeroScale = integerFontSize.value >= 32f
    val currencySize = (integerFontSize.value * if (isHeroScale) 0.56f else 0.78f).sp
    val fracSize = (integerFontSize.value * if (isHeroScale) 0.62f else 0.78f).sp
    val minorColor = color.copy(alpha = if (isHeroScale) 0.74f else 0.82f)
    val baseStyle = if (isHeroScale) {
        RishiTheme.typography.heroFigure.copy(
            fontFamily = RishiHeroNumFont,
            fontSize = integerFontSize,
            lineHeight = (integerFontSize.value * 1.20f).sp,
        )
    } else {
        RishiTheme.typography.displayAmount.copy(
            fontSize = integerFontSize,
            lineHeight = (integerFontSize.value * 1.20f).sp,
        )
    }
    val text = buildAnnotatedString {
        if (parts.sign.isNotEmpty()) {
            withStyle(SpanStyle(fontSize = currencySize, fontWeight = FontWeight.Medium, color = color)) {
                append(parts.sign)
                append("\u200A")
            }
        }
        if (parts.currency.isNotEmpty()) {
            withStyle(SpanStyle(fontSize = currencySize, fontWeight = FontWeight.Medium, color = minorColor)) {
                append(parts.currency)
                if (isHeroScale) append("\u200A")
            }
        }
        withStyle(SpanStyle(fontSize = integerFontSize, fontWeight = integerWeight, color = color)) {
            append(parts.integerPart)
        }
        withStyle(SpanStyle(fontSize = fracSize, fontWeight = FontWeight.Normal, color = minorColor)) {
            append(parts.fractionPart)
        }
    }
    Text(
        text = text,
        modifier = modifier,
        style = baseStyle,
        maxLines = 1,
        softWrap = false,
        overflow = TextOverflow.Ellipsis,
    )
}

/**
 * 逐位垂直滚动双权金额（纯 Compose + Inter 可变等宽数字 `tnum, lnum, cv05, ss01`）：
 * - 符号、货币符、逗号、小数点锁宽静止；仅发生变化的数字位平滑纵滚；
 * - 遵循 `LocalReducedMotion`（减弱动效时零动画直出）与超长数字自动安全回退；
 * - 仅用于汇总结果展示（预算、看板、洞察），3 秒速记键盘输入严禁使用。
 */
@Composable
fun RollingDigitAmount(
    cents: Long,
    modifier: Modifier = Modifier,
    color: Color = RishiTheme.colors.inkPrimary,
    integerFontSize: TextUnit = 30.sp,
    integerWeight: FontWeight = FontWeight.SemiBold,
    showPlusSign: Boolean = false,
    showCurrency: Boolean = true,
) {
    val reducedMotion = LocalReducedMotion.current
    val parts = Money.formatDualWeight(cents, showPlusSign = showPlusSign, showCurrency = showCurrency)
    val fullLen = parts.sign.length + parts.currency.length + parts.integerPart.length + parts.fractionPart.length

    if (reducedMotion || fullLen > 14) {
        DualWeightAmount(
            cents = cents,
            modifier = modifier,
            color = color,
            integerFontSize = integerFontSize,
            integerWeight = integerWeight,
            showPlusSign = showPlusSign,
            showCurrency = showCurrency,
        )
        return
    }

    var prevCents by remember { mutableLongStateOf(cents) }
    val goingUp = cents >= prevCents
    SideEffect { prevCents = cents }

    val animatedColor by animateColorAsState(
        targetValue = color,
        animationSpec = RishiMotion.tweenPaper(false, RishiMotion.STANDARD_MS),
        label = "RollingAmountColor",
    )
    val isHeroScale = integerFontSize.value >= 32f
    val currencySize = (integerFontSize.value * if (isHeroScale) 0.56f else 0.78f).sp
    val fracSize = (integerFontSize.value * if (isHeroScale) 0.62f else 0.78f).sp
    val minorColor = animatedColor.copy(alpha = if (isHeroScale) 0.74f else 0.82f)
    val baseFont = if (isHeroScale) RishiHeroNumFont else RishiTheme.typography.displayAmount.fontFamily
    val majorStyle = (if (isHeroScale) RishiTheme.typography.heroFigure else RishiTheme.typography.displayAmount).copy(
        fontFamily = baseFont,
        fontSize = integerFontSize,
        fontWeight = integerWeight,
        lineHeight = (integerFontSize.value * 1.20f).sp,
    )
    val currencyStyle = majorStyle.copy(
        fontSize = currencySize,
        fontWeight = FontWeight.Medium,
    )
    val fracStyle = majorStyle.copy(
        fontSize = fracSize,
        fontWeight = FontWeight.Normal,
    )

    Row(
        modifier = modifier,
        verticalAlignment = Alignment.Bottom,
    ) {
        if (parts.sign.isNotEmpty()) {
            Text(
                text = "${parts.sign}\u200A",
                style = currencyStyle,
                color = animatedColor,
                maxLines = 1,
                softWrap = false,
            )
        }
        if (parts.currency.isNotEmpty()) {
            Text(
                text = if (isHeroScale) "${parts.currency}\u200A" else parts.currency,
                style = currencyStyle,
                color = minorColor,
                maxLines = 1,
                softWrap = false,
            )
        }
        parts.integerPart.forEachIndexed { idx, ch ->
            if (ch.isDigit()) {
                val posKey = parts.integerPart.length - idx
                RollingGlyphSlot(
                    char = ch,
                    goingUp = goingUp,
                    style = majorStyle,
                    color = animatedColor,
                    label = "IntDigit-$posKey",
                )
            } else {
                Text(
                    text = ch.toString(),
                    style = majorStyle,
                    color = animatedColor,
                    maxLines = 1,
                    softWrap = false,
                )
            }
        }
        parts.fractionPart.forEachIndexed { idx, ch ->
            if (ch.isDigit()) {
                RollingGlyphSlot(
                    char = ch,
                    goingUp = goingUp,
                    style = fracStyle,
                    color = minorColor,
                    label = "FracDigit-$idx",
                )
            } else {
                Text(
                    text = ch.toString(),
                    style = fracStyle,
                    color = minorColor,
                    maxLines = 1,
                    softWrap = false,
                )
            }
        }
    }
}

@Composable
private fun RollingGlyphSlot(
    char: Char,
    goingUp: Boolean,
    style: TextStyle,
    color: Color,
    label: String,
) {
    AnimatedContent(
        targetState = char,
        transitionSpec = {
            val dir = if (goingUp) 1 else -1
            (slideInVertically(tween(RishiMotion.STANDARD_MS, easing = RishiMotion.EmphasizedDecel)) { (it * 0.55f * dir).roundToInt() } +
                fadeIn(tween(RishiMotion.FAST_MS, easing = RishiMotion.StandardPaper))) togetherWith
                (slideOutVertically(tween(RishiMotion.EXIT_MS, easing = RishiMotion.ExitAccel)) { (-it * 0.55f * dir).roundToInt() } +
                    fadeOut(tween(RishiMotion.EXIT_MS, easing = RishiMotion.ExitAccel)))
        },
        label = label,
    ) { targetChar ->
        Text(
            text = targetChar.toString(),
            style = style,
            color = color,
            maxLines = 1,
            softWrap = false,
        )
    }
}

/**
 * 紧凑图标按钮：保持清爽视觉圆盘，同时强制保障 ≥ 48dp 触控热区、按压缩放与无障碍标签。
 */
@Composable
fun RishiIconButton(
    icon: ImageVector,
    contentDescription: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    tint: Color = RishiTheme.colors.inkSecondary,
    containerColor: Color = Color.Transparent,
    iconSize: Dp = 18.dp,
    visualSize: Dp = 36.dp,
    minTouchSize: Dp = 48.dp,
    enabled: Boolean = true,
) {
    val haptics = LocalRishiHaptics.current
    val interaction = remember { MutableInteractionSource() }
    Box(
        modifier = modifier
            .sizeIn(minWidth = minTouchSize, minHeight = minTouchSize)
            .rishiPressScale(interaction, pressedScale = 0.92f, enabled = enabled)
            .clickable(
                interactionSource = interaction,
                indication = null,
                enabled = enabled,
                role = Role.Button,
                onClickLabel = contentDescription,
            ) {
                haptics.perform(RishiHapticTier.KEY_TAP)
                onClick()
            }
            .semantics { this.contentDescription = contentDescription },
        contentAlignment = Alignment.Center,
    ) {
        Box(
            modifier = Modifier
                .size(visualSize)
                .clip(CircleShape)
                .background(containerColor),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = if (enabled) tint else tint.copy(alpha = 0.38f),
                modifier = Modifier.size(iconSize),
            )
        }
    }
}

/**
 * 三态锁宽异步主按钮（空闲 → 等待转圈 → 对勾完成），防连点重入且绝不因文案长度抖动。
 */
@Composable
fun RishiActionButton(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    state: RishiActionState = RishiActionState.IDLE,
    loadingLabel: String = "处理中…",
    successLabel: String = "已完成",
    enabled: Boolean = true,
    containerColor: Color = RishiTheme.colors.brandAccent,
    contentColor: Color = RishiTheme.colors.brandOnAccent,
    minWidth: Dp = 104.dp,
    minHeight: Dp = 38.dp,
) {
    val reducedMotion = LocalReducedMotion.current
    val interaction = remember { MutableInteractionSource() }
    val clickable = enabled && state == RishiActionState.IDLE
    Button(
        onClick = onClick,
        enabled = clickable,
        interactionSource = interaction,
        shape = RoundedCornerShape(RishiRadius.pill),
        colors = ButtonDefaults.buttonColors(
            containerColor = containerColor,
            contentColor = contentColor,
            disabledContainerColor = if (state != RishiActionState.IDLE) containerColor.copy(alpha = 0.85f) else RishiTheme.colors.disabledContainer,
            disabledContentColor = if (state != RishiActionState.IDLE) contentColor else RishiTheme.colors.disabledContent,
        ),
        contentPadding = PaddingValues(horizontal = RishiSpacing.md, vertical = RishiSpacing.xs),
        modifier = modifier
            .widthIn(min = minWidth)
            .heightIn(min = minHeight)
            .rishiPressScale(interaction, pressedScale = 0.97f, enabled = clickable),
    ) {
        AnimatedContent(
            targetState = state,
            transitionSpec = {
                if (reducedMotion) {
                    androidx.compose.animation.EnterTransition.None togetherWith androidx.compose.animation.ExitTransition.None
                } else {
                    fadeIn(tween(RishiMotion.FAST_MS, easing = RishiMotion.StandardPaper)) togetherWith
                        fadeOut(tween(RishiMotion.EXIT_MS, easing = RishiMotion.ExitAccel))
                }
            },
            label = "RishiActionButtonState",
        ) { target ->
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                when (target) {
                    RishiActionState.IDLE -> {
                        Text(
                            text = label,
                            style = RishiTheme.typography.bodyMeta.copy(fontWeight = FontWeight.SemiBold),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    RishiActionState.LOADING -> {
                        CircularProgressIndicator(
                            modifier = Modifier.size(14.dp),
                            strokeWidth = 2.dp,
                            color = contentColor,
                        )
                        Text(
                            text = loadingLabel,
                            style = RishiTheme.typography.bodyMeta.copy(fontWeight = FontWeight.Medium),
                            maxLines = 1,
                        )
                    }
                    RishiActionState.SUCCESS -> {
                        Icon(
                            imageVector = RishiIcons.Check,
                            contentDescription = null,
                            tint = contentColor,
                            modifier = Modifier.size(15.dp),
                        )
                        Text(
                            text = successLabel,
                            style = RishiTheme.typography.bodyMeta.copy(fontWeight = FontWeight.SemiBold),
                            maxLines = 1,
                        )
                    }
                }
            }
        }
    }
}

/**
 * 复制变形胶囊按钮（复制图标 → 对勾平滑切换 + 1.8 秒自动复原 + 轻触觉反馈）。
 */
@Composable
fun RishiCopyButton(
    label: String = "复制",
    copiedLabel: String = "已复制",
    onCopy: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    val reducedMotion = LocalReducedMotion.current
    var copied by remember { mutableStateOf(false) }

    LaunchedEffect(copied) {
        if (copied) {
            delay(1800L)
            copied = false
        }
    }

    val bg by animateColorAsState(
        targetValue = if (copied) colors.semanticIncomeWash else colors.brandWash,
        animationSpec = RishiMotion.tweenPaper(reducedMotion, RishiMotion.FAST_MS),
        label = "CopyBtnBg",
    )
    val fg by animateColorAsState(
        targetValue = if (copied) colors.semanticIncome else colors.brandInk,
        animationSpec = RishiMotion.tweenPaper(reducedMotion, RishiMotion.FAST_MS),
        label = "CopyBtnFg",
    )
    val interaction = remember { MutableInteractionSource() }

    Surface(
        onClick = {
            haptics.perform(RishiHapticTier.KEY_TAP)
            onCopy()
            copied = true
        },
        interactionSource = interaction,
        modifier = modifier
            .heightIn(min = 36.dp)
            .rishiPressScale(interaction, pressedScale = 0.96f),
        shape = RoundedCornerShape(RishiRadius.pill),
        color = bg,
        border = BorderStroke(RishiStroke.hairline, fg.copy(alpha = 0.42f)),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            AnimatedContent(
                targetState = copied,
                transitionSpec = {
                    if (reducedMotion) {
                        androidx.compose.animation.EnterTransition.None togetherWith androidx.compose.animation.ExitTransition.None
                    } else {
                        fadeIn(tween(RishiMotion.FAST_MS)) togetherWith fadeOut(tween(RishiMotion.EXIT_MS))
                    }
                },
                label = "CopyIconSwap",
            ) { isCopied ->
                Icon(
                    imageVector = if (isCopied) RishiIcons.Check else RishiIcons.Copy,
                    contentDescription = null,
                    tint = fg,
                    modifier = Modifier.size(14.dp),
                )
            }
            Text(
                text = if (copied) copiedLabel else label,
                style = RishiTheme.typography.bodyMeta.copy(fontSize = 12.sp, fontWeight = FontWeight.SemiBold),
                color = fg,
                maxLines = 1,
            )
        }
    }
}

/**
 * 霜瓷松曜卡片：浅色纯白大圆角卡片（24dp）浮于极微暖霜瓷底 #F5F5F2（0.5dp 暖灰细线或柔和抬升二选一），
 * 深色纯正炭黑阶梯 + 0.5dp 顶部微光细边。严格遵守投影/边框二选一，绝不叠四重边框。
 */
@Composable
fun RishiCard(
    modifier: Modifier = Modifier,
    shape: Shape = RoundedCornerShape(RishiRadius.card),
    containerColor: Color = RishiTheme.colors.surface,
    contentPadding: PaddingValues = PaddingValues(18.dp),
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
            elevation = 12.dp,
            shape = shape,
            ambientColor = colors.shadowAmbient,
            spotColor = colors.shadowSpot,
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
 * 柔和松雾焦点主卡（取代突兀生硬的黑蓝块）：
 * 浅色采用清透松雾渐变 #E9F4F0 → #F5FAF8 配深松墨（13.4:1），
 * 深色采用深曜松岩渐变 #132622 → #0F1D1A 配霜白（14.7:1），与周边纯白/纯炭卡片自然呼吸融为一体。
 */
@Composable
fun RishiHeroCard(
    modifier: Modifier = Modifier,
    shape: Shape = RoundedCornerShape(RishiRadius.hero),
    contentPadding: PaddingValues = PaddingValues(20.dp),
    onClick: (() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = RishiTheme.colors
    val border = BorderStroke(
        RishiStroke.hairline,
        Brush.verticalGradient(
            listOf(
                if (colors.isDark) colors.brandInk.copy(alpha = 0.34f) else Color.White.copy(alpha = 0.85f),
                colors.heroSurfaceBorder,
            ),
        ),
    )
    val heroGradient = Brush.linearGradient(
        colors = listOf(colors.heroSurface, colors.heroSurfaceEnd),
    )
    if (onClick != null) {
        Surface(
            onClick = onClick,
            modifier = modifier,
            shape = shape,
            color = Color.Transparent,
            border = border,
            shadowElevation = 0.dp,
            tonalElevation = 0.dp,
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(heroGradient)
                    .padding(contentPadding),
                content = content,
            )
        }
    } else {
        Surface(
            modifier = modifier,
            shape = shape,
            color = Color.Transparent,
            border = border,
            shadowElevation = 0.dp,
            tonalElevation = 0.dp,
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(heroGradient)
                    .padding(contentPadding),
                content = content,
            )
        }
    }
}

/**
 * Telegram / Apple 风格内嵌分组卡片（24dp 大圆角）：把同日流水或同组设置放进同一纯白/纯炭容器内，
 * 行间用缩进 0.5dp 极细线分隔，彻底根治碎卡片堆砌疲劳。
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
            Box(modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp)) {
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
            Spacer(Modifier.width(RishiSpacing.xs))
            if (trailingAction != null) {
                Box(
                    modifier = Modifier
                        .heightIn(min = 36.dp)
                        .clip(RoundedCornerShape(RishiRadius.xs))
                        .clickable(onClick = trailingAction)
                        .padding(horizontal = 8.dp, vertical = 6.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = trailingText,
                        style = RishiTheme.typography.numericMeta,
                        color = colors.brandInk,
                        maxLines = 1,
                    )
                }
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
 * 胶囊弹簧滑块分段控件（对标 iOS 26 / Apple Health 同心真胶囊轨道）。
 */
@Composable
fun <T> RishiSegmentedControl(
    options: List<Pair<T, String>>,
    selected: T,
    onSelect: (T) -> Unit,
    modifier: Modifier = Modifier,
    height: Dp = 38.dp,
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    val reducedMotion = LocalReducedMotion.current
    val fontScale = androidx.compose.ui.platform.LocalDensity.current.fontScale
    val effectiveHeight = if (fontScale > 1.15f) height * (1f + (fontScale - 1f) * 0.65f) else height
    val selectedIndex = options.indexOfFirst { it.first == selected }.coerceAtLeast(0)
    val shape = CircleShape

    BoxWithConstraints(
        modifier = modifier
            .heightIn(min = effectiveHeight)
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
        val thumbShape = CircleShape
        Box(
            modifier = Modifier
                .offset(x = thumbOffset)
                .width(segWidth)
                .fillMaxHeight()
                .then(
                    if (!colors.isDark) {
                        Modifier.shadow(2.dp, thumbShape, ambientColor = colors.shadowAmbient, spotColor = colors.shadowSpot)
                    } else Modifier
                )
                .clip(thumbShape)
                .background(if (colors.isDark) colors.surfaceControlMuted else colors.surfaceElevated)
                .then(
                    if (colors.isDark) {
                        Modifier.border(RishiStroke.hairline, colors.outlineStrong.copy(alpha = 0.65f), thumbShape)
                    } else Modifier
                ),
        )
        Row(modifier = Modifier.fillMaxSize()) {
            options.forEach { (value, label) ->
                val isSel = value == selected
                val textColor by animateColorAsState(
                    targetValue = if (isSel) colors.inkPrimary else colors.inkSecondary,
                    animationSpec = RishiMotion.tweenPaper(reducedMotion, RishiMotion.FAST_MS),
                    label = "SegTextColor",
                )
                val segInteraction = remember(label) { MutableInteractionSource() }
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight()
                        .rishiPressScale(segInteraction, pressedScale = 0.97f)
                        .clip(thumbShape)
                        .clickable(
                            interactionSource = segInteraction,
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
                            fontWeight = if (isSel) FontWeight.Medium else FontWeight.Normal,
                            fontSize = 13.sp,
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
 * 自定义暖纸/暖炭高对比开关：
 * - 外部保证 48dp 达标触控热区，视觉保持精致 44×26dp 胶囊；
 * - 按压时滑块轻弹拉伸（20dp → 23dp），颜色与位移动画均尊重 LocalReducedMotion。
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
    val interactionSource = remember { MutableInteractionSource() }
    val pressed by interactionSource.collectIsPressedAsState()
    val trackW = 44.dp
    val trackH = 26.dp
    val thumbH = 20.dp

    val trackColor by animateColorAsState(
        targetValue = when {
            !checked -> colors.surfaceSwitchTrackOff
            colors.isDark -> colors.semanticIncomeSolid
            else -> colors.brandAccent
        },
        animationSpec = RishiMotion.tweenPaper(reducedMotion, RishiMotion.FAST_MS),
        label = "SwitchTrack",
    )
    val thumbColor by animateColorAsState(
        targetValue = if (checked) colors.onSolidLight else colors.surfaceSwitchThumbOff,
        animationSpec = RishiMotion.tweenPaper(reducedMotion, RishiMotion.FAST_MS),
        label = "SwitchThumb",
    )
    val thumbW by animateDpAsState(
        targetValue = if (pressed && enabled && !reducedMotion) 23.dp else thumbH,
        animationSpec = RishiMotion.snappy(reducedMotion),
        label = "SwitchThumbStretch",
    )
    val thumbOffset by animateDpAsState(
        targetValue = if (checked) trackW - thumbW - 3.dp else 3.dp,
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
            .sizeIn(minWidth = RishiSpacing.touchMin, minHeight = RishiSpacing.touchMin)
            .toggleable(
                value = checked,
                interactionSource = interactionSource,
                indication = null,
                enabled = enabled,
                role = Role.Switch,
            ) { next ->
                haptics.perform(RishiHapticTier.KEY_TAP)
                onCheckedChange(next)
            },
        contentAlignment = Alignment.Center,
    ) {
        Box(
            modifier = Modifier
                .size(width = trackW, height = trackH)
                .clip(CircleShape)
                .background(if (enabled) trackColor else trackColor.copy(alpha = 0.45f))
                .border(RishiStroke.hairline, borderColor, CircleShape),
            contentAlignment = Alignment.CenterStart,
        ) {
            Box(
                modifier = Modifier
                    .offset(x = thumbOffset)
                    .size(width = thumbW, height = thumbH)
                    .then(
                        if (!colors.isDark) {
                            Modifier.shadow(1.5.dp, CircleShape, ambientColor = colors.shadowAmbient, spotColor = colors.shadowSpot)
                        } else Modifier
                    )
                    .clip(CircleShape)
                    .background(thumbColor),
            )
        }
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
    minHeight: Dp = 42.dp,
    containerColor: Color = RishiTheme.colors.surfaceControl,
    shape: Shape = RoundedCornerShape(RishiRadius.input),
    leadingIcon: (@Composable () -> Unit)? = null,
    trailingIcon: (@Composable () -> Unit)? = null,
    visualTransformation: VisualTransformation = VisualTransformation.None,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
    enabled: Boolean = true,
    textStyle: TextStyle = RishiTheme.typography.bodyMeta.copy(fontSize = 13.5.sp),
) {
    val colors = RishiTheme.colors
    val reducedMotion = LocalReducedMotion.current
    var focused by remember { mutableStateOf(false) }
    val borderColor by animateColorAsState(
        targetValue = when {
            focused -> colors.brandInk
            colors.isDark -> colors.outlineStrong.copy(alpha = 0.72f)
            else -> colors.outlineSubtle.copy(alpha = 0.75f)
        },
        animationSpec = RishiMotion.tweenPaper(reducedMotion, RishiMotion.FAST_MS),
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
                    .border(if (focused) RishiStroke.focus else RishiStroke.hairline, borderColor, shape)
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
 * 统一非阻断状态提示条（遵循无障碍规范：图标 + 文字双重语义，永不单靠颜色表达）。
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
    val (bg, fg, toneIcon) = when (tone) {
        RishiBannerTone.INFO -> Triple(colors.brandWash, colors.brandInk, RishiIcons.InfoCircle)
        RishiBannerTone.INCOME -> Triple(colors.semanticIncomeWash, colors.semanticIncome, RishiIcons.CheckCircle)
        RishiBannerTone.WARNING -> Triple(colors.semanticWarningWash, colors.semanticWarning, RishiIcons.AlertTriangle)
        RishiBannerTone.DANGER -> Triple(colors.semanticDangerWash, colors.semanticDanger, RishiIcons.AlertTriangle)
    }
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(RishiRadius.control),
        color = bg,
        border = BorderStroke(RishiStroke.hairline, fg.copy(alpha = 0.28f)),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = RishiSpacing.sm, vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Icon(
                imageVector = toneIcon,
                contentDescription = null,
                tint = fg,
                modifier = Modifier.size(16.dp),
            )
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
                val actInteraction = remember { MutableInteractionSource() }
                Surface(
                    onClick = onAction,
                    interactionSource = actInteraction,
                    modifier = Modifier
                        .heightIn(min = 34.dp)
                        .rishiPressScale(actInteraction, pressedScale = 0.96f),
                    shape = RoundedCornerShape(RishiRadius.pill),
                    color = colors.surface,
                    border = BorderStroke(RishiStroke.hairline, fg.copy(alpha = 0.35f)),
                ) {
                    Box(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = actionLabel,
                            style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.SemiBold),
                            color = fg,
                            maxLines = 1,
                        )
                    }
                }
            }
        }
    }
}

/**
 * 统一光学居中温和行动空态（告别左上角贴顶干瘪小卡）。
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
    RishiCard(
        modifier = modifier.fillMaxWidth(),
        contentPadding = PaddingValues(horizontal = 24.dp, vertical = 36.dp),
    ) {
        Column(
            modifier = Modifier.fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            if (icon != null) {
                Box(
                    modifier = Modifier
                        .size(52.dp)
                        .clip(CircleShape)
                        .background(colors.brandWash),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(icon, contentDescription = null, tint = colors.brandInk, modifier = Modifier.size(24.dp))
                }
                Spacer(Modifier.height(14.dp))
            }
            Text(
                text = title,
                style = RishiTheme.typography.sectionTitle,
                color = colors.inkPrimary,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(6.dp))
            Text(
                text = subtitle,
                style = RishiTheme.typography.bodyMeta,
                color = colors.inkSecondary,
                textAlign = TextAlign.Center,
            )
            if (content != null) {
                Spacer(Modifier.height(16.dp))
                content()
            }
        }
    }
}

/**
 * 统一克制弹窗壳（全屏透明窗口 + 自定义暖色 scrim + 0.95→1.0 缓动进场 + 键盘/大字号防裁切滚动）。
 */
@Composable
fun RishiDialogShell(
    title: String,
    onDismiss: () -> Unit,
    confirmButton: @Composable () -> Unit,
    subtitle: String? = null,
    dismissButton: (@Composable () -> Unit)? = null,
    scrollableContent: Boolean = false,
    content: @Composable () -> Unit,
) {
    val colors = RishiTheme.colors
    val reducedMotion = LocalReducedMotion.current
    val hostDensity = LocalDensity.current
    val backdropInteraction = remember { MutableInteractionSource() }
    val cardInteraction = remember { MutableInteractionSource() }
    var visible by remember { mutableStateOf(reducedMotion) }
    LaunchedEffect(Unit) { visible = true }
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
                    .padding(horizontal = RishiSpacing.xl, vertical = RishiSpacing.lg),
                contentAlignment = Alignment.Center,
            ) {
                AnimatedVisibility(
                    visible = visible,
                    enter = RishiMotion.dialogEnter(reducedMotion),
                    exit = RishiMotion.dialogExit(reducedMotion),
                ) {
                    Surface(
                        modifier = Modifier
                            .fillMaxWidth()
                            .widthIn(max = 420.dp)
                            .then(
                                if (!colors.isDark) Modifier.shadow(16.dp, shape, ambientColor = colors.shadowAmbient, spotColor = colors.shadowSpot) else Modifier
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
                            modifier = Modifier.fillMaxWidth().padding(RishiSpacing.lg),
                            verticalArrangement = Arrangement.spacedBy(RishiSpacing.sm),
                        ) {
                            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(
                                    text = title,
                                    style = RishiTheme.typography.dialogTitle,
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
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .weight(1f, fill = false)
                                    .then(if (scrollableContent) Modifier.verticalScroll(rememberScrollState()) else Modifier),
                            ) {
                                content()
                            }
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.End,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                if (dismissButton != null) {
                                    dismissButton()
                                    Spacer(Modifier.width(RishiSpacing.xs))
                                }
                                confirmButton()
                            }
                        }
                    }
                }
            }
        }
    }
}

/**
 * 克制莫兰迪矿物圆形微标（默认 38dp 柔圆 / 18dp 线性图标，彻底告别彩虹糖果方块）。
 */
@Composable
fun CategoryBadge(
    iconKey: String?,
    colorToken: String?,
    modifier: Modifier = Modifier,
    size: Dp = 38.dp,
    iconSize: Dp = 18.dp,
    selected: Boolean = false,
) {
    val colors = RishiTheme.colors
    val tint = if (selected) colors.brandOnAccent else colors.categoryColor(colorToken)
    val bgColor = if (selected) {
        colors.brandAccent
    } else {
        colors.categoryColor(colorToken).copy(alpha = if (colors.isDark) 0.16f else 0.10f)
    }
    Box(
        modifier = modifier
            .size(size)
            .clip(CircleShape)
            .background(bgColor),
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
 * 统一胶囊控件（支持柔和松青选中态或丝绒炭高对比实心选中态，杜绝 Unicode 充当图标）。
 */
@Composable
fun RishiPill(
    text: String,
    modifier: Modifier = Modifier,
    selected: Boolean = false,
    solidSelected: Boolean = false,
    accentSelected: Boolean = false,
    leadingIcon: ImageVector? = null,
    trailingIcon: ImageVector? = null,
    horizontalPadding: Dp = 11.dp,
    fontSize: TextUnit = 12.sp,
    onClick: (() -> Unit)? = null,
) {
    val colors = RishiTheme.colors
    val reducedMotion = LocalReducedMotion.current
    val bg by animateColorAsState(
        targetValue = when {
            selected && accentSelected -> colors.brandAccent
            selected && solidSelected -> colors.brandPrimary
            selected -> colors.brandWash
            else -> colors.surfaceTinted
        },
        animationSpec = RishiMotion.tweenPaper(reducedMotion, RishiMotion.FAST_MS),
        label = "PillBg",
    )
    val fg by animateColorAsState(
        targetValue = when {
            selected && accentSelected -> colors.brandOnAccent
            selected && solidSelected -> colors.brandOnPrimary
            selected -> colors.brandInk
            else -> colors.inkPrimary
        },
        animationSpec = RishiMotion.tweenPaper(reducedMotion, RishiMotion.FAST_MS),
        label = "PillFg",
    )
    val border = when {
        selected && (solidSelected || accentSelected) -> null
        selected && colors.isDark -> BorderStroke(RishiStroke.standard, colors.brandInk.copy(alpha = 0.55f))
        selected -> BorderStroke(RishiStroke.hairline, colors.brandInk.copy(alpha = 0.36f))
        colors.isDark -> BorderStroke(RishiStroke.hairline, colors.outlineSubtle)
        else -> null
    }
    val textStyle = RishiTheme.typography.bodyMeta.copy(
        fontSize = fontSize,
        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
    )
    if (onClick != null) {
        val interaction = remember { MutableInteractionSource() }
        Surface(
            onClick = onClick,
            interactionSource = interaction,
            modifier = modifier
                .heightIn(min = 34.dp)
                .semantics { this.selected = selected }
                .rishiPressScale(interaction, pressedScale = 0.96f),
            shape = RoundedCornerShape(RishiRadius.pill),
            color = bg,
            border = border,
        ) {
            Row(
                modifier = Modifier.padding(horizontal = horizontalPadding, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterHorizontally),
            ) {
                if (leadingIcon != null) {
                    Icon(leadingIcon, contentDescription = null, tint = fg, modifier = Modifier.size(13.dp))
                }
                Text(
                    text = text,
                    style = textStyle,
                    color = fg,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (trailingIcon != null) {
                    Icon(trailingIcon, contentDescription = null, tint = fg, modifier = Modifier.size(13.dp))
                }
            }
        }
    } else {
        Surface(
            modifier = modifier,
            shape = RoundedCornerShape(RishiRadius.pill),
            color = bg,
            border = border,
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(3.dp, Alignment.CenterHorizontally),
            ) {
                if (leadingIcon != null) {
                    Icon(leadingIcon, contentDescription = null, tint = fg, modifier = Modifier.size(12.dp))
                }
                Text(
                    text = text,
                    style = RishiTheme.typography.caption.copy(fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal),
                    color = fg,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (trailingIcon != null) {
                    Icon(trailingIcon, contentDescription = null, tint = fg, modifier = Modifier.size(12.dp))
                }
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
    val edgeGuardPx = with(density) { 28.dp.toPx() }

    var dragX by remember(tx.id) { mutableFloatStateOf(0f) }
    var armedDir by remember(tx.id) { mutableStateOf(0) } // -1 delete, +1 worthy
    var allowSwipe by remember(tx.id) { mutableStateOf(false) }
    val animatedOffset by animateDpAsState(
        targetValue = with(density) { dragX.toDp() },
        animationSpec = if (dragX == 0f) RishiMotion.snappy(reducedMotion) else snap(),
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
                    .pointerInput(tx.id, maxDragPx, armPx, edgeGuardPx) {
                        detectHorizontalDragGestures(
                            onDragStart = { start ->
                                // 礼让左右 28dp 系统预测性返回边缘手势，避免冲突
                                allowSwipe = start.x > edgeGuardPx && start.x < (size.width - edgeGuardPx)
                            },
                            onDragEnd = {
                                if (allowSwipe) {
                                    when (armedDir) {
                                        1 -> onToggleWorthy()
                                        -1 -> {
                                            haptics.perform(RishiHapticTier.WARNING)
                                            onDelete()
                                        }
                                    }
                                }
                                allowSwipe = false
                                dragX = 0f
                                armedDir = 0
                            },
                            onDragCancel = {
                                allowSwipe = false
                                dragX = 0f
                                armedDir = 0
                            },
                            onHorizontalDrag = { change, dragAmount ->
                                if (!allowSwipe) return@detectHorizontalDragGestures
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
                    .padding(horizontal = 16.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                CategoryBadge(
                    iconKey = if (tx.type == FlowType.TRANSFER) "swapmoney" else (category?.icon ?: "other"),
                    colorToken = if (tx.type == FlowType.TRANSFER) "move" else (category?.colorToken ?: "other"),
                    size = 38.dp,
                    iconSize = 18.dp,
                )
                Spacer(Modifier.width(12.dp))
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
