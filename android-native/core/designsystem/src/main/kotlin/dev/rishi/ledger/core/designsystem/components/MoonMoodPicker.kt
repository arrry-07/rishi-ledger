package dev.rishi.ledger.core.designsystem.components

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
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rishi.ledger.core.designsystem.motion.LocalRishiHaptics
import dev.rishi.ledger.core.designsystem.motion.RishiHapticTier
import dev.rishi.ledger.core.designsystem.theme.RishiRadius
import dev.rishi.ledger.core.designsystem.theme.RishiTheme

/**
 * 东方五相月色图标（1 新月 · 2 蛾眉 · 3 上弦 · 4 盈凸 · 5 满月），零 Emoji 纯几何矢量。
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
    val tint by animateColorAsState(
        targetValue = if (active) activeColor else inactiveColor,
        label = "MoonPhaseTint",
    )
    Canvas(modifier = modifier.size(size)) {
        val r = (this.size.minDimension / 2f) * 0.80f
        val cx = this.size.width / 2f
        val cy = this.size.height / 2f
        val strokeW = (this.size.minDimension * 0.08f).coerceAtLeast(1.4f)
        val circlePath = Path().apply {
            addOval(Rect(cx - r, cy - r, cx + r, cy + r))
        }
        drawCircle(
            color = tint.copy(alpha = if (active) 0.96f else 0.65f),
            radius = r,
            center = Offset(cx, cy),
            style = Stroke(width = strokeW),
        )
        val fillColor = tint.copy(alpha = if (active) 0.92f else 0.28f)
        clipPath(circlePath) {
            when (phase.coerceIn(1, 5)) {
                1 -> Unit // 晦/新月：空轮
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
 * 紧凑横排五相月色心情选择器（直接铺在宣纸画布上，带克制两端语义提示「很糟 / 很好」）。
 */
@Composable
fun MoonMoodSelector(
    selectedMood: Int,
    onSelectMood: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    Row(
        modifier = modifier,
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text(
            text = "很糟",
            style = RishiTheme.typography.caption.copy(fontSize = 10.5.sp),
            color = colors.inkTertiary,
            maxLines = 1,
            modifier = Modifier.padding(end = 3.dp),
        )
        (1..5).forEach { phase ->
            val label = LunarCalendarHelper.moodLabel(phase).orEmpty()
            val isSelected = selectedMood == phase
            Box(
                modifier = Modifier
                    .size(30.dp)
                    .clip(CircleShape)
                    .background(if (isSelected) colors.brandWash else Color.Transparent)
                    .clickable(
                        interactionSource = remember(phase) { MutableInteractionSource() },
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
                MoonPhaseIcon(
                    phase = phase,
                    active = isSelected,
                    size = 16.dp,
                )
            }
        }
        Text(
            text = "很好",
            style = RishiTheme.typography.caption.copy(fontSize = 10.5.sp),
            color = colors.inkTertiary,
            maxLines = 1,
            modifier = Modifier.padding(start = 3.dp),
        )
        val activeLabel = LunarCalendarHelper.moodLabel(selectedMood)
        if (activeLabel != null) {
            Box(
                modifier = Modifier
                    .padding(start = 6.dp)
                    .clip(RoundedCornerShape(RishiRadius.pill))
                    .background(colors.brandWash)
                    .padding(horizontal = 7.dp, vertical = 2.dp),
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
