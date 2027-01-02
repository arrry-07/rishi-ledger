package dev.rishi.ledger.feature.insights

import dev.rishi.ledger.core.model.FlowType
import dev.rishi.ledger.core.model.Transaction
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class InsightsAvgBadgeLayoutTest {

    @Test
    fun normalWidth_placesBadgeOnOppositeSideOfAnchor() {
        val leftLayout = computeAvgBadgeHorizontalLayout(
            canvasWidth = 360f,
            chartLeft = 46f,
            rawBadgeWidth = 72f,
            preferLeft = true,
            leftInset = 4f,
        )
        assertNotNull(leftLayout)
        assertEquals(50f, leftLayout!!.x, 0.001f)
        assertEquals(72f, leftLayout.width, 0.001f)

        val rightLayout = computeAvgBadgeHorizontalLayout(
            canvasWidth = 360f,
            chartLeft = 46f,
            rawBadgeWidth = 72f,
            preferLeft = false,
            leftInset = 4f,
        )
        assertNotNull(rightLayout)
        assertEquals(288f, rightLayout!!.x, 0.001f)
        assertEquals(72f, rightLayout.width, 0.001f)
    }

    @Test
    fun narrowCanvas_anchorOnRight_clampsRightEdgeWithinCanvas() {
        // 对应 L2 复审反例 1：画布宽 160px、chartLeft=32px、badgeW=126px、锚点在右半区
        val layout = computeAvgBadgeHorizontalLayout(
            canvasWidth = 160f,
            chartLeft = 32f,
            rawBadgeWidth = 126f,
            preferLeft = true,
            leftInset = 4f,
        )
        assertNotNull(layout)
        assertEquals(34f, layout!!.x, 0.001f)
        assertEquals(126f, layout.width, 0.001f)
        assertTrue(layout.x >= 32f)
        assertTrue(layout.x + layout.width <= 160f)
    }

    @Test
    fun badgeWiderThanPlotArea_clampsWidthAndStaysInsideBounds() {
        // 对应 L2 复审反例 2：画布宽 160px、chartLeft=32px、badgeW=136px
        listOf(true, false).forEach { preferLeft ->
            val layout = computeAvgBadgeHorizontalLayout(
                canvasWidth = 160f,
                chartLeft = 32f,
                rawBadgeWidth = 136f,
                preferLeft = preferLeft,
                leftInset = 4f,
            )
            assertNotNull(layout)
            assertEquals(32f, layout!!.x, 0.001f)
            assertEquals(128f, layout.width, 0.001f)
            assertTrue(layout.x >= 32f)
            assertTrue(layout.x + layout.width <= 160f)
        }
    }

    @Test
    fun degenerateOrNonFiniteInputs_returnNullSafely() {
        assertNull(computeAvgBadgeHorizontalLayout(0f, 32f, 60f, true, 4f))
        assertNull(computeAvgBadgeHorizontalLayout(32f, 32f, 60f, true, 4f))
        assertNull(computeAvgBadgeHorizontalLayout(20f, 32f, 60f, false, 4f))
        assertNull(computeAvgBadgeHorizontalLayout(160f, 32f, 0f, true, 4f))
        assertNull(computeAvgBadgeHorizontalLayout(Float.NaN, 32f, 60f, true, 4f))
    }

    @Test
    fun yearViewActivityMetrics_countsDistinctExpenseDaysInsteadOfActiveMonths() {
        // 对应 L2 复审反例：同月两天各支出 100 元，活跃天数应为 2、活跃日均 100 元、月均 200 元
        val txs = listOf(
            sampleTx(id = "t1", date = "2026-01-05", type = FlowType.EXPENSE, amountCents = 10_000L),
            sampleTx(id = "t2", date = "2026-01-18", type = FlowType.EXPENSE, amountCents = 10_000L),
            sampleTx(id = "t3", date = "2026-01-19", type = FlowType.INCOME, amountCents = 50_000L),
            sampleTx(id = "t4", date = "2026-01-20", type = FlowType.EXPENSE, amountCents = 0L),
        )
        val yearBuckets = listOf("1月" to 20_000L) + (2..12).map { "${it}月" to 0L }
        val metrics = computeInsightsActivityMetrics(txs, yearBuckets, totalExpenseCents = 20_000L)

        assertEquals(2, metrics.activeDayCount)
        assertEquals(10_000L, metrics.activeDayAvgCents)
        assertEquals(1, metrics.chartActiveBucketCount)
        assertEquals(20_000L, metrics.chartBucketAvgCents)
    }

    @Test
    fun last6MonthsSummary_zeroPeakDoesNotFabricateOneYuan() {
        val zeroSummary = formatLast6MonthsSummary(0L)
        assertEquals("近六个月暂无收支记录", zeroSummary)
        assertFalse(zeroSummary.contains("¥1"))

        val nonZeroSummary = formatLast6MonthsSummary(125_000L)
        assertTrue(nonZeroSummary.startsWith("单月峰值 ¥"))
    }

    private fun sampleTx(
        id: String,
        date: String,
        type: FlowType,
        amountCents: Long,
    ): Transaction = Transaction(
        id = id,
        date = date,
        time = "12:00",
        type = type,
        amountCents = amountCents,
        categoryId = "cat-food",
        accountId = "acc-cash",
        note = "",
        updatedAt = 1_700_000_000_000L,
    )
}
