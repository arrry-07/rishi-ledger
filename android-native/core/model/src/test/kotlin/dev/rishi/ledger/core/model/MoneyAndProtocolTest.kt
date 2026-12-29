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
}
