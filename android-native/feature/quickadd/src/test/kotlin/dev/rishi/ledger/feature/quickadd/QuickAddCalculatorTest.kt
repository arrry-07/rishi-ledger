package dev.rishi.ledger.feature.quickadd

import dev.rishi.ledger.core.model.ProtocolConstants
import org.junit.Assert.assertEquals
import org.junit.Test

class QuickAddCalculatorTest {
    @Test
    fun `appendCalcKey prevents triple decimals and leading double zeros`() {
        assertEquals("0", appendCalcKey("", "00"))
        assertEquals("0", appendCalcKey("0", "00"))
        assertEquals("5", appendCalcKey("0", "5"))
        assertEquals("12.50", appendCalcKey("12.5", "00"))
        assertEquals("12.50", appendCalcKey("12.50", "9"))
        assertEquals("12.5+8.5", appendCalcKey("12.5+8.", "5"))
    }

    @Test
    fun `evaluateSimpleExpressionCents handles arithmetic and clamps huge overflow safely`() {
        assertEquals(2050L, evaluateSimpleExpressionCents("12+8.5"))
        assertEquals(950L, evaluateSimpleExpressionCents("12.5-3"))
        assertEquals(0L, evaluateSimpleExpressionCents("5-20"))
        // 24-char huge number must never throw ArithmeticException
        val huge = evaluateSimpleExpressionCents("999999999999999999999999")
        assertEquals(ProtocolConstants.JS_MAX_SAFE_INTEGER, huge)
    }

    @Test
    fun `formatCentsAsEditableExpr formats cleanly for editing`() {
        assertEquals("24", formatCentsAsEditableExpr(2400L))
        assertEquals("24.5", formatCentsAsEditableExpr(2450L))
        assertEquals("24.05", formatCentsAsEditableExpr(2405L))
    }
}
