package dev.rishi.ledger.widget

import android.content.Context
import android.content.Intent
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.LinearProgressIndicator
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.appwidget.updateAll
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import dev.rishi.ledger.core.database.LedgerRepository
import dev.rishi.ledger.core.database.RishiDatabase
import dev.rishi.ledger.core.model.DateUtils
import dev.rishi.ledger.core.model.Money
import dev.rishi.ledger.core.model.ThemeMode
import kotlinx.coroutines.flow.first

/**
 * Jetpack Glance 桌面小组件：直读 Room SQLite 展示本月剩余预算（或未设预算时展示本月支出）+ 一键直达 3 秒速记。
 * 严格对齐「霜瓷浅色 / 炭曜暗色」v4 设计令牌并尊重用户主题偏好。
 */
class RishiBudgetWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val db = RishiDatabase.build(context)
        val repo = LedgerRepository(context, db)
        val ym = DateUtils.yearMonthOf(DateUtils.todayIso())
        val budget = runCatching { repo.monthlyBudgetCentsFlow.first() }.getOrDefault(250_000L)
        val spent = runCatching { repo.observeMonthExpenseCents(ym).first() }.getOrDefault(0L)
        val themeMode = runCatching { repo.themeModeFlow.first() }.getOrDefault(ThemeMode.SYSTEM)
        val uiNight = (context.resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK) ==
            android.content.res.Configuration.UI_MODE_NIGHT_YES
        val isDark = when (themeMode) {
            ThemeMode.PAPER -> false
            ThemeMode.CHARCOAL -> true
            ThemeMode.SYSTEM -> uiNight
        }

        provideContent {
            BudgetWidgetContent(
                context = context,
                budgetCents = budget,
                spentCents = spent,
                isDark = isDark,
            )
        }
    }
}

@Composable
private fun BudgetWidgetContent(
    context: Context,
    budgetCents: Long,
    spentCents: Long,
    isDark: Boolean,
) {
    // 与 AlabasterColors / CarbonColors 100% 对齐
    val bg = if (isDark) Color(0xFF161618) else Color(0xFFFFFFFF)
    val trackBg = if (isDark) Color(0xFF27272C) else Color(0xFFEEEDE8)
    val inkPrimary = if (isDark) Color(0xFFF3F3EF) else Color(0xFF161614)
    val inkSecondary = if (isDark) Color(0xFFA2A09A) else Color(0xFF5C5A54)
    val inkTertiary = if (isDark) Color(0xFF8F8D86) else Color(0xFF6C6962)
    val ctaBg = if (isDark) Color(0xFF4CD1B4) else Color(0xFF0E6B5C)
    val ctaFg = if (isDark) Color(0xFF0A1C18) else Color(0xFFFFFFFF)
    val danger = if (isDark) Color(0xFFF57A7A) else Color(0xFFC42E2E)
    val warning = if (isDark) Color(0xFFF2BE58) else Color(0xFF9A5708)
    val calm = if (isDark) Color(0xFF4CD1B4) else Color(0xFF0E6B5C)

    val hasBudget = budgetCents > 0L
    val remaining = if (hasBudget) budgetCents - spentCents else 0L
    val overBudget = hasBudget && spentCents > budgetCents
    val warningBudget = hasBudget && !overBudget && Money.isAtLeastRatio(spentCents, budgetCents, 3L, 4L)
    val ratio = if (hasBudget) (spentCents.toDouble() / budgetCents.toDouble()).coerceIn(0.0, 1.0).toFloat() else 0f
    val barColor = when {
        overBudget -> danger
        warningBudget -> warning
        else -> calm
    }

    val openAppIntent = Intent().apply {
        setClassName(context.packageName, "dev.rishi.ledger.app.MainActivity")
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    }
    val quickAddIntent = Intent().apply {
        setClassName(context.packageName, "dev.rishi.ledger.app.MainActivity")
        putExtra("open_quick_add", true)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    }
    Column(
        modifier = GlanceModifier
            .fillMaxSize()
            .cornerRadius(20.dp)
            .background(ColorProvider(bg))
            .clickable(actionStartActivity(openAppIntent))
            .padding(14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            modifier = GlanceModifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = when {
                    !hasBudget -> "日拾 · 本月支出"
                    overBudget -> "日拾 · 已超预算"
                    else -> "日拾 · 本月剩余"
                },
                style = TextStyle(color = ColorProvider(if (overBudget) danger else inkSecondary), fontSize = 12.sp),
                modifier = GlanceModifier.defaultWeight(),
            )
            Text(
                text = "+ 记一笔",
                style = TextStyle(color = ColorProvider(ctaFg), fontSize = 12.sp, fontWeight = FontWeight.Medium),
                modifier = GlanceModifier
                    .cornerRadius(999.dp)
                    .background(ColorProvider(ctaBg))
                    .padding(horizontal = 12.dp, vertical = 6.dp)
                    .clickable(actionStartActivity(quickAddIntent)),
            )
        }
        Spacer(GlanceModifier.height(6.dp))
        Text(
            text = when {
                !hasBudget -> Money.formatPlain(spentCents)
                overBudget -> Money.formatPlain(-remaining)
                else -> Money.formatPlain(remaining)
            },
            style = TextStyle(color = ColorProvider(if (overBudget) danger else inkPrimary), fontSize = 24.sp, fontWeight = FontWeight.Bold),
        )
        if (hasBudget) {
            Spacer(GlanceModifier.height(6.dp))
            LinearProgressIndicator(
                progress = ratio,
                modifier = GlanceModifier.fillMaxWidth().height(5.dp).cornerRadius(999.dp),
                color = ColorProvider(barColor),
                backgroundColor = ColorProvider(trackBg),
            )
            Spacer(GlanceModifier.height(4.dp))
            Text(
                text = "已支出 ${Money.formatPlain(spentCents)} / 预算 ${Money.formatPlain(budgetCents)}",
                style = TextStyle(color = ColorProvider(inkTertiary), fontSize = 11.sp),
            )
        } else {
            Spacer(GlanceModifier.height(4.dp))
            Text(
                text = "未设月预算 · 点击进入账本",
                style = TextStyle(color = ColorProvider(inkTertiary), fontSize = 11.sp),
            )
        }
    }
}

class RishiBudgetWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = RishiBudgetWidget()
}

suspend fun refreshRishiWidgets(context: Context) {
    runCatching { RishiBudgetWidget().updateAll(context) }
}
