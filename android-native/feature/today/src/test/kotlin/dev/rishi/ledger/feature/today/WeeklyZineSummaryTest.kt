package dev.rishi.ledger.feature.today

import dev.rishi.ledger.core.model.FlowType
import dev.rishi.ledger.core.model.JournalEntry
import dev.rishi.ledger.core.model.RecordSource
import dev.rishi.ledger.core.model.Transaction
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class WeeklyZineSummaryTest {
    private fun tx(
        id: String,
        date: String,
        cents: Long,
        type: FlowType = FlowType.EXPENSE,
        note: String = "测试",
        worthy: Boolean = false,
        deletedAt: Long? = null,
    ) = Transaction(
        id = id,
        date = date,
        time = "12:00",
        type = type,
        amountCents = cents,
        categoryId = "cat-food",
        accountId = "account-wechat",
        note = note,
        worthy = worthy,
        source = RecordSource.MANUAL,
        updatedAt = 1L,
        deletedAt = deletedAt,
    )

    @Test
    fun `aggregates 7-day window strictly excluding out-of-range and deleted entries`() {
        val list = listOf(
            tx("t1", "2026-12-30", 2800L, note = "热栗子", worthy = true),
            tx("t2", "2026-12-24", 3200L, note = "咖啡"),
            tx("t3", "2026-12-23", 9900L, note = "窗口外"),
            tx("t4", "2026-12-28", 5000L, type = FlowType.INCOME, note = "退款"),
            tx("t5", "2026-12-29", 8800L, note = "已删除", deletedAt = 12345L),
        )
        val journals = listOf(
            JournalEntry(id = "j1", date = "2026-12-29", title = "标题", body = "正文", mood = "开心", highlight = true, updatedAt = 1L, deletedAt = null),
            JournalEntry(id = "j2", date = "2026-12-20", title = "旧记事", body = "窗口外", mood = null, highlight = false, updatedAt = 1L, deletedAt = null),
        )
        val meta = mapOf("2026-12-30" to (4 to "冬夜热栗子"))

        val summary = buildWeeklyZineSummary("2026-12-30", list, journals, meta)
        assertEquals("2026-12-24", summary.startDate)
        assertEquals("2026-12-30", summary.endDate)
        assertEquals(6000L, summary.totalExpenseCents)
        assertEquals(5000L, summary.totalIncomeCents)
        assertEquals(3, summary.totalTxCount)
        assertEquals(1, summary.worthyCount)
        assertEquals(1, summary.journalCount)
        assertEquals(7, summary.daysAsc.size)
        assertEquals("冬夜热栗子", summary.daysDesc.first().dayLine)
        assertTrue(summary.headline.contains("咖啡"))
    }

    @Test
    fun `empty week returns gentle blank headline`() {
        val summary = buildWeeklyZineSummary("2026-12-30", emptyList(), emptyList(), emptyMap())
        assertEquals(0L, summary.totalExpenseCents)
        assertEquals(0, summary.totalTxCount)
        assertTrue(summary.headline.contains("空白页"))
    }
}
