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
import kotlinx.coroutines.flow.first

/**
 * Jetpack Glance 桌面小组件：直读 Room SQLite 展示本月剩余预算 + 一键直达 3 秒速记。
 */
class RishiBudgetWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val db = RishiDatabase.build(context)
        val repo = LedgerRepository(context, db)
        val ym = DateUtils.yearMonthOf(DateUtils.todayIso())
        val budget = runCatching { repo.monthlyBudgetCentsFlow.first() }.getOrDefault(250_000L)
        val spent = runCatching { repo.observeMonthExpenseCents(ym).first() }.getOrDefault(0L)
        val remaining = budget - spent
        val overBudget = budget > 0L && spent > budget
        val uiNight = (context.resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK) ==
            android.content.res.Configuration.UI_MODE_NIGHT_YES

        provideContent {
            BudgetWidgetContent(
                context = context,
                remainingCents = remaining,
                spentCents = spent,
                overBudget = overBudget,
                isDark = uiNight,
            )
        }
    }
}

@Composable
private fun BudgetWidgetContent(
    context: Context,
    remainingCents: Long,
    spentCents: Long,
    overBudget: Boolean,
    isDark: Boolean,
) {
    val bg = if (isDark) Color(0xFF1C1A18) else Color(0xFFF6F3EC)
    val inkPrimary = if (isDark) Color(0xFFF3EFE8) else Color(0xFF1F1C18)
    val inkSecondary = if (isDark) Color(0xFFA69E92) else Color(0xFF635D54)
    val inkTertiary = if (isDark) Color(0xFF7E756A) else Color(0xFF8C8478)
    val brand = if (isDark) Color(0xFFC84632) else Color(0xFFB83B28)
    val danger = if (isDark) Color(0xFFF06A64) else Color(0xFFC62828)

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
            .padding(14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            modifier = GlanceModifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = if (overBudget) "日拾 · 已超预算" else "日拾 · 本月剩余",
                style = TextStyle(color = ColorProvider(if (overBudget) danger else inkSecondary), fontSize = 12.sp),
                modifier = GlanceModifier.defaultWeight(),
            )
            Text(
                text = "+ 记一笔",
                style = TextStyle(color = ColorProvider(Color(0xFFFFFFFF)), fontSize = 12.sp, fontWeight = FontWeight.Medium),
                modifier = GlanceModifier
                    .cornerRadius(999.dp)
                    .background(ColorProvider(brand))
                    .padding(horizontal = 10.dp, vertical = 5.dp)
                    .clickable(actionStartActivity(quickAddIntent)),
            )
        }
        Spacer(GlanceModifier.height(6.dp))
        Text(
            text = Money.formatPlain(if (overBudget) -remainingCents else remainingCents),
            style = TextStyle(color = ColorProvider(if (overBudget) danger else inkPrimary), fontSize = 24.sp, fontWeight = FontWeight.Bold),
        )
        Spacer(GlanceModifier.height(2.dp))
        Text(
            text = "已支出 ${Money.formatPlain(spentCents)}",
            style = TextStyle(color = ColorProvider(inkTertiary), fontSize = 11.sp),
        )
    }
}

class RishiBudgetWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = RishiBudgetWidget()
}

suspend fun refreshRishiWidgets(context: Context) {
    runCatching { RishiBudgetWidget().updateAll(context) }
}
