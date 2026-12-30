package dev.rishi.ledger.feature.quickadd

import dev.rishi.ledger.core.model.FlowType
import dev.rishi.ledger.core.model.ProtocolConstants
import dev.rishi.ledger.core.parser.ParseResult
import dev.rishi.ledger.core.parser.TransactionDraft
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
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
        assertEquals(-1500L, evaluateSimpleExpressionSignedCents("5-20"))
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

    @Test
    fun `draft hasContent ignores pristine empty fields`() {
        assertFalse(QuickAddDraft().hasContent)
        assertFalse(QuickAddDraft(txDate = "2026-12-29").hasContent)
        assertTrue(QuickAddDraft(expr = "12").hasContent)
        assertTrue(QuickAddDraft(note = "午饭").hasContent)
    }

    @Test
    fun `commitParseResult rejects transactions with zero amount`() {
        var saveCalled = false
        var finishedResult: Boolean? = null
        val invalid = ParseResult(
            kind = "entry",
            source = "local",
            rawText = "test",
            transactions = listOf(
                TransactionDraft(
                    id = "tx-zero",
                    date = "2026-12-29",
                    time = "12:00",
                    type = FlowType.EXPENSE,
                    amountCents = 0L,
                    category = "餐饮",
                    account = "微信",
                    note = "清空测试",
                    source = "local",
                )
            ),
            journals = emptyList(),
        )
        commitParseResult(
            result = invalid,
            accounts = emptyList(),
            categories = emptyList(),
            assetIds = emptyList(),
            onSaveTransactions = { _, _, _ -> saveCalled = true },
            onSaveJournals = { _, _, _ -> saveCalled = true },
            onFinished = { finishedResult = it },
        )
        assertFalse(saveCalled)
        assertEquals(false, finishedResult)
    }

    @Test
    fun `commitParseResult rejects transactions with negative amount`() {
        var saveCalled = false
        var finishedResult: Boolean? = null
        val invalid = ParseResult(
            kind = "entry",
            source = "local",
            rawText = "test",
            transactions = listOf(
                TransactionDraft(
                    id = "tx-neg",
                    date = "2026-12-29",
                    time = "12:01",
                    type = FlowType.EXPENSE,
                    amountCents = -100L,
                    category = "餐饮",
                    account = "微信",
                    note = "负数测试",
                    source = "local",
                )
            ),
            journals = emptyList(),
        )
        commitParseResult(
            result = invalid,
            accounts = emptyList(),
            categories = emptyList(),
            assetIds = emptyList(),
            onSaveTransactions = { _, _, _ -> saveCalled = true },
            onSaveJournals = { _, _, _ -> saveCalled = true },
            onFinished = { finishedResult = it },
        )
        assertFalse(saveCalled)
        assertEquals(false, finishedResult)
    }
}
