package dev.rishi.ledger.core.designsystem.components

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rishi.ledger.core.designsystem.motion.LocalReducedMotion
import dev.rishi.ledger.core.designsystem.motion.LocalRishiHaptics
import dev.rishi.ledger.core.designsystem.motion.RishiHapticTier
import dev.rishi.ledger.core.designsystem.motion.RishiMotion
import dev.rishi.ledger.core.designsystem.motion.rishiPressScale
import dev.rishi.ledger.core.designsystem.theme.RishiRadius
import dev.rishi.ledger.core.designsystem.theme.RishiTheme

/**
 * 东方五相月色图标（0 未记录虚环 · 1 新月 · 2 蛾眉 · 3 上弦 · 4 盈凸 · 5 满月），零 Emoji 纯几何矢量。
 */
@Composable
fun MoonPhaseIcon(
    phase: Int,
    active: Boolean,
    modifier: Modifier = Modifier,
    size: Dp = 18.dp,
    activeColor: Color = RishiTheme.colors.brandInk,
    inactiveColor: Color = RishiTheme.colors.inkTertiary,
) {
    val isDark = RishiTheme.colors.isDark
    val reducedMotion = LocalReducedMotion.current
    val tint by animateColorAsState(
        targetValue = if (active && phase > 0) activeColor else inactiveColor,
        animationSpec = RishiMotion.tweenPaper(reducedMotion, RishiMotion.FAST_MS),
        label = "MoonPhaseTint",
    )
    Canvas(modifier = modifier.size(size)) {
        val r = (this.size.minDimension / 2f) * 0.80f
        val cx = this.size.width / 2f
        val cy = this.size.height / 2f
        val strokeW = (this.size.minDimension * 0.085f).coerceAtLeast(1.5f)
        if (phase <= 0) {
            drawCircle(
                color = tint.copy(alpha = if (isDark) 0.56f else 0.44f),
                radius = r,
                center = Offset(cx, cy),
                style = Stroke(
                    width = strokeW,
                    pathEffect = PathEffect.dashPathEffect(floatArrayOf(3.5f, 3.5f), 0f),
                ),
            )
            return@Canvas
        }
        val circlePath = Path().apply {
            addOval(Rect(cx - r, cy - r, cx + r, cy + r))
        }
        drawCircle(
            color = tint.copy(alpha = if (active) 0.98f else if (isDark) 0.90f else 0.84f),
            radius = r,
            center = Offset(cx, cy),
            style = Stroke(width = strokeW),
        )
        val fillColor = tint.copy(alpha = if (active) 0.96f else if (isDark) 0.62f else 0.52f)
        clipPath(circlePath) {
            when (phase.coerceIn(1, 5)) {
                1 -> Unit // 晦/新月：实线空轮（与未记录虚环清晰区分）
                2 -> { // 蛾眉：右侧弯月
                    val crescent = Path().apply {
                        addOval(Rect(cx - r * 0.15f, cy - r, cx + r * 1.15f, cy + r))
                    }
                    drawPath(crescent, color = fillColor)
                }
                3 -> { // 上弦：半轮盈满
                    drawRect(
                        color = fillColor,
                        topLeft = Offset(cx, cy - r),
                        size = androidx.compose.ui.geometry.Size(r, r * 2f),
                    )
                }
                4 -> { // 盈凸：大半盈满
                    drawCircle(
                        color = fillColor,
                        radius = r * 1.05f,
                        center = Offset(cx + r * 0.36f, cy),
                    )
                }
                5 -> { // 满月：全轮明亮
                    drawCircle(color = fillColor, radius = r, center = Offset(cx, cy))
                }
            }
        }
    }
}

/**
 * 紧凑横排五相月色心情选择器（直接铺在宣纸画布上，达标 44dp 触控热区 + 按压缩放 + 柔底过渡）。
 */
@Composable
fun MoonMoodSelector(
    selectedMood: Int,
    onSelectMood: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    val reducedMotion = LocalReducedMotion.current
    Row(
        modifier = modifier,
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text(
            text = "很糟",
            style = RishiTheme.typography.caption,
            color = colors.inkTertiary,
            maxLines = 1,
            modifier = Modifier.padding(end = 4.dp),
        )
        (1..5).forEach { phase ->
            val label = LunarCalendarHelper.moodLabel(phase).orEmpty()
            val isSelected = selectedMood == phase
            val interactionSource = remember(phase) { MutableInteractionSource() }
            val pillColor by animateColorAsState(
                targetValue = if (isSelected) colors.brandWash else Color.Transparent,
                animationSpec = RishiMotion.tweenPaper(reducedMotion, RishiMotion.FAST_MS),
                label = "MoonMoodBg",
            )
            Box(
                modifier = Modifier
                    .sizeIn(minWidth = 38.dp, minHeight = 44.dp)
                    .rishiPressScale(interactionSource, pressedScale = 0.92f)
                    .clickable(
                        interactionSource = interactionSource,
                        indication = null,
                    ) {
                        haptics.perform(RishiHapticTier.KEY_TAP)
                        onSelectMood(if (isSelected) -1 else phase)
                    }
                    .semantics {
                        contentDescription = "心情：$label"
                        selected = isSelected
                    },
                contentAlignment = Alignment.Center,
            ) {
                Box(
                    modifier = Modifier
                        .size(32.dp)
                        .clip(CircleShape)
                        .background(pillColor),
                    contentAlignment = Alignment.Center,
                ) {
                    MoonPhaseIcon(
                        phase = phase,
                        active = isSelected,
                        size = 17.dp,
                    )
                }
            }
        }
        Text(
            text = "很好",
            style = RishiTheme.typography.caption,
            color = colors.inkTertiary,
            maxLines = 1,
            modifier = Modifier.padding(start = 4.dp),
        )
        val activeLabel = LunarCalendarHelper.moodLabel(selectedMood)
        AnimatedVisibility(
            visible = activeLabel != null,
            enter = RishiMotion.fadeEnter(reducedMotion),
            exit = RishiMotion.fadeExit(reducedMotion),
        ) {
            if (activeLabel != null) {
                Box(
                    modifier = Modifier
                        .padding(start = 8.dp)
                        .clip(RoundedCornerShape(RishiRadius.pill))
                        .background(colors.brandWash)
                        .padding(horizontal = 8.dp, vertical = 3.dp),
                ) {
                    Text(
                        text = activeLabel,
                        style = RishiTheme.typography.caption,
                        color = colors.brandInk,
                        maxLines = 1,
                    )
                }
            }
        }
    }
}
