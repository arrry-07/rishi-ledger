package dev.rishi.ledger.core.model

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class MoneyAndProtocolTest {
    @Test
    fun `safe integer and positive tombstone invariants`() {
        assertTrue(ProtocolConstants.isSafeJsInt(ProtocolConstants.JS_MAX_SAFE_INTEGER))
        assertFalse(ProtocolConstants.isSafeJsInt(ProtocolConstants.JS_MAX_SAFE_INTEGER + 1L))
        assertEquals(ProtocolConstants.JS_MAX_SAFE_INTEGER, ProtocolConstants.clampSafeCents(Long.MAX_VALUE))
        assertEquals(1L, ProtocolConstants.positiveDeletedAt(0L))
        assertEquals(1L, ProtocolConstants.positiveDeletedAt(-50L))
        assertEquals(1735000000000L, ProtocolConstants.positiveDeletedAt(1735000000000L))
    }

    @Test
    fun `dual weight formatting and integer cents parsing`() {
        val parts = Money.formatDualWeight(123456L)
        assertEquals("", parts.sign)
        assertEquals("¥", parts.currency)
        assertEquals("1,234", parts.integerPart)
        assertEquals(".56", parts.fractionPart)
        assertEquals(2650L, Money.parseToCents("¥26.5"))
        assertEquals(500000L, Money.parseToCents("5,000.00"))
    }

    @Test
    fun `benchmark dataset generates 5000 valid transactions`() {
        val list = DefaultSeedData.createBenchmarkTransactions(5_000)
        assertEquals(5_000, list.size)
        assertTrue(list.all { it.amountCents > 0L && ProtocolConstants.isSafeJsInt(it.amountCents) && !it.isDeleted })
    }

    @Test
    fun `formatEditableYuan preserves exact cents without truncation`() {
        assertEquals("123.45", Money.formatEditableYuan(12345L))
        assertEquals("0.99", Money.formatEditableYuan(99L))
        assertEquals("2500", Money.formatEditableYuan(250000L))
        assertEquals("24.5", Money.formatEditableYuan(2450L))
        assertEquals("0", Money.formatEditableYuan(0L))
    }

    @Test
    fun `safeSumCents and safeSubCents saturate cleanly without Long overflow`() {
        val hugeList = List(1025) { ProtocolConstants.JS_MAX_SAFE_INTEGER }
        assertEquals(ProtocolConstants.JS_MAX_SAFE_INTEGER, Money.safeSumCents(hugeList))
        assertEquals(-ProtocolConstants.JS_MAX_SAFE_INTEGER, Money.safeSubCents(-ProtocolConstants.JS_MAX_SAFE_INTEGER, ProtocolConstants.JS_MAX_SAFE_INTEGER))
        assertEquals(ProtocolConstants.JS_MAX_SAFE_INTEGER, Money.safeAddCents(ProtocolConstants.JS_MAX_SAFE_INTEGER, 100L))
        // Single-pass signed net must preserve 100 when income=[M, 100], expense=[M]
        val m = ProtocolConstants.JS_MAX_SAFE_INTEGER
        assertEquals(100L, Money.safeSumCents(listOf(m, 100L, -m)))
    }

    @Test
    fun `mergeDayMeta preserves web mood minus one when editing only line`() {
        assertEquals(-1 to "新的一句", SolarTermsAndQuotes.mergeDayMeta(-1, "旧的", null, "新的一句"))
        assertEquals(4 to "旧的", SolarTermsAndQuotes.mergeDayMeta(-1, "旧的", 4, null))
        assertEquals(-1 to "边界", SolarTermsAndQuotes.mergeDayMeta(0, "边界", -9, null))
        assertEquals(5 to "边界", SolarTermsAndQuotes.mergeDayMeta(0, "边界", 9, null))
    }

    @Test
    fun `parseBudgetInputToCents rejects malformed decimals commas and negatives`() {
        assertEquals(250050L, Money.parseBudgetInputToCents("2,500.50"))
        assertEquals(12345L, Money.parseBudgetInputToCents("¥123.45"))
        assertEquals(0L, Money.parseBudgetInputToCents("0"))
        assertEquals(null, Money.parseBudgetInputToCents("-0.001"))
        assertEquals(null, Money.parseBudgetInputToCents("1,2"))
        assertEquals(null, Money.parseBudgetInputToCents("1¥2"))
        assertEquals(null, Money.parseBudgetInputToCents("10.123"))
    }

    @Test
    fun `savings goal liveDepositSum saturates without Long wrap`() {
        val deps = List(1025) { idx ->
            SavingsDeposit(
                id = "d-$idx",
                date = "2026-12-29",
                amountCents = ProtocolConstants.JS_MAX_SAFE_INTEGER,
                updatedAt = 1L,
            )
        }
        val goal = SavingsGoal(
            id = "g-1",
            name = "溢出边界",
            targetCents = 100L,
            currentCents = ProtocolConstants.JS_MAX_SAFE_INTEGER,
            deposits = deps,
            updatedAt = 1L,
        )
        val m = ProtocolConstants.JS_MAX_SAFE_INTEGER
        assertEquals(m, goal.liveDepositSum())
        assertEquals(java.math.BigInteger.valueOf(m).multiply(java.math.BigInteger.valueOf(-1024L)), goal.exactBaseCents())
        assertEquals(-m, goal.baseCents())
    }

    @Test
    fun `isAtLeastRatio uses exact integer arithmetic without float rounding at billion cents`() {
        // 750,000,000 / 1,000,000,001 = 0.74999999925 < 0.75 (Float would round up to 0.75f!)
        assertFalse(Money.isAtLeastRatio(750_000_000L, 1_000_000_001L, 3L, 4L))
        assertTrue(Money.isAtLeastRatio(750_000_000L, 1_000_000_000L, 3L, 4L))
        assertFalse(Money.isAtLeastRatio(0L, 100L, 3L, 4L))
        assertFalse(Money.isAtLeastRatio(100L, 0L, 3L, 4L))
        assertTrue(Money.isAtLeastRatio(ProtocolConstants.JS_MAX_SAFE_INTEGER, ProtocolConstants.JS_MAX_SAFE_INTEGER, 3L, 4L))
    }

    @Test
    fun `boardMetricFontSizeSp keeps effective rendered size monotonic across standard scales including 115 percent`() {
        val scales = listOf(0.85f, 1.0f, 1.10f, 1.15f, 1.16f, 1.25f, 1.35f)
        val samples = listOf(0L to false, 657_780L to true, 1_298_097L to false, -1_520_316L to false, -12_345_678L to false)
        for ((cents, plus) in samples) {
            var prevEffective = 0f
            for (scale in scales) {
                val sp = Money.boardMetricFontSizeSp(cents, plus, scale)
                val effective = sp * scale
                assertTrue(effective + 1e-4f >= prevEffective, "Non-monotonic at cents=$cents scale=$scale: $effective < $prevEffective")
                prevEffective = effective
            }
        }
    }
}
