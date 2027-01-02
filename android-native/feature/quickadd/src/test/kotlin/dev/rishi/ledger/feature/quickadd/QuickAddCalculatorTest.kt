package dev.rishi.ledger.feature.quickadd

import dev.rishi.ledger.core.model.FlowType
import dev.rishi.ledger.core.model.ProtocolConstants
import dev.rishi.ledger.core.parser.AmountOption
import dev.rishi.ledger.core.parser.JournalDraft
import dev.rishi.ledger.core.parser.ParseResult
import dev.rishi.ledger.core.parser.TransactionDraft
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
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

    @Test
    fun `draft codec round-trips nlpPreview edits, amountOptions and continuous flag`() {
        val original = QuickAddDraft(
            activeTab = QuickAddTab.NLP,
            flow = FlowType.EXPENSE,
            txDate = "2026-12-30",
            note = "手工备注",
            worthy = true,
            expr = "19.5+10",
            nlpInput = "买了3杯瑞幸每杯19.5",
            keepOpenForContinuous = true,
            nlpPreview = ParseResult(
                kind = "entry",
                source = "local",
                rawText = "买了3杯瑞幸每杯19.5",
                hint = "有金额拿不准，入账前请核对",
                notices = listOf("测试提示"),
                transactions = listOf(
                    TransactionDraft(
                        id = "tx-1",
                        date = "2026-12-30",
                        time = "12:00",
                        type = FlowType.EXPENSE,
                        amountCents = 5850L,
                        category = "餐饮",
                        account = "微信",
                        note = "给团队带的3杯瑞幸",
                        worthy = true,
                        check = "已按单价×3杯计算合计，入账前请核对",
                        amountOptions = listOf(
                            AmountOption("按总价(3杯)", 5850L),
                            AmountOption("仅记单价", 1950L),
                        ),
                    )
                ),
                journals = listOf(
                    JournalDraft(
                        id = "j-1",
                        date = "2026-12-30",
                        title = "随记",
                        body = "很暖",
                        mood = "开心",
                        highlight = true,
                    )
                ),
            ),
        )
        val encoded = QuickAddDraftCodec.encode(original)
        val restored = QuickAddDraftCodec.decode(encoded)
        assertEquals(original, restored)
        assertTrue(restored.hasContent)
        assertEquals("买了3杯瑞幸每杯19.5", restored.previewSummary)
        assertNotNull(restored.nlpPreview)
        assertEquals(5850L, restored.nlpPreview!!.transactions.first().amountCents)
        assertEquals("给团队带的3杯瑞幸", restored.nlpPreview!!.transactions.first().note)
        assertEquals(2, restored.nlpPreview!!.transactions.first().amountOptions.size)
        assertTrue(restored.keepOpenForContinuous)
    }

    @Test
    fun `commitParseResult rejects transfer with identical source and target accounts`() {
        var saveCalled = false
        var finishedResult: Boolean? = null
        val invalid = ParseResult(
            kind = "entry",
            source = "local",
            rawText = "微信转微信100",
            transactions = listOf(
                TransactionDraft(
                    id = "tx-self-transfer",
                    date = "2026-12-30",
                    time = "12:02",
                    type = FlowType.TRANSFER,
                    amountCents = 10000L,
                    category = "内部转账",
                    account = "微信",
                    targetAccount = "微信",
                    note = "自转测试",
                    source = "local",
                )
            ),
            journals = emptyList(),
        )
        val accounts = listOf(
            dev.rishi.ledger.core.model.Account("account-wechat", "微信", dev.rishi.ledger.core.model.AccountKind.WECHAT, 0L, true, 0, 1L, null),
            dev.rishi.ledger.core.model.Account("account-alipay", "支付宝", dev.rishi.ledger.core.model.AccountKind.ALIPAY, 0L, true, 1, 1L, null),
        )
        commitParseResult(
            result = invalid,
            accounts = accounts,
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
    fun `isInvalidTransferDraft rejects single-account self transfer and nonexistent target account`() {
        val singleAccount = listOf(
            dev.rishi.ledger.core.model.Account("account-wechat", "微信", dev.rishi.ledger.core.model.AccountKind.WECHAT, 0L, true, 0, 1L, null),
        )
        val twoAccounts = listOf(
            dev.rishi.ledger.core.model.Account("account-wechat", "微信", dev.rishi.ledger.core.model.AccountKind.WECHAT, 0L, true, 0, 1L, null),
            dev.rishi.ledger.core.model.Account("account-alipay", "支付宝", dev.rishi.ledger.core.model.AccountKind.ALIPAY, 0L, true, 1, 1L, null),
        )
        val selfTx = TransactionDraft("t1", "2026-12-30", "12:00", FlowType.TRANSFER, 1000L, "内部转账", "微信", "微信", "自转")
        val ghostTargetTx = TransactionDraft("t2", "2026-12-30", "12:00", FlowType.TRANSFER, 1000L, "内部转账", "微信", "不存在的账户", "幽灵目标")
        val validTx = TransactionDraft("t3", "2026-12-30", "12:00", FlowType.TRANSFER, 1000L, "内部转账", "微信", "支付宝", "正常互转")

        assertTrue(isInvalidTransferDraft(selfTx, singleAccount))
        assertTrue(isInvalidTransferDraft(ghostTargetTx, twoAccounts))
        assertFalse(isInvalidTransferDraft(validTx, twoAccounts))
    }

    @Test
    fun `image-only receipt draft reports hasContent and round-trips via codec`() {
        val imgDraft = QuickAddDraft(activeTab = QuickAddTab.RECEIPT, hasReceiptImage = true)
        assertTrue(imgDraft.hasContent)
        assertEquals("待识别小票图片", imgDraft.previewSummary)
        assertEquals(imgDraft, QuickAddDraftCodec.decode(QuickAddDraftCodec.encode(imgDraft)))
    }

    @Test
    fun `draft codec degrades safely on malformed or blank json`() {
        assertEquals(QuickAddDraft(), QuickAddDraftCodec.decode(null))
        assertEquals(QuickAddDraft(), QuickAddDraftCodec.decode(""))
        assertEquals(QuickAddDraft(), QuickAddDraftCodec.decode("{not-valid-json"))
        assertEquals(QuickAddDraft(), QuickAddDraftCodec.decode("[]"))
    }

    @Test
    fun `validatePreviewCommit blocks zero amount, single-account transfer and ghost target for receipt and nlp paths`() {
        val singleAcc = listOf(
            dev.rishi.ledger.core.model.Account("a1", "微信", dev.rishi.ledger.core.model.AccountKind.WECHAT, 0L, true, 0, 1L, null),
        )
        val twoAccs = listOf(
            dev.rishi.ledger.core.model.Account("a1", "微信", dev.rishi.ledger.core.model.AccountKind.WECHAT, 0L, true, 0, 1L, null),
            dev.rishi.ledger.core.model.Account("a2", "支付宝", dev.rishi.ledger.core.model.AccountKind.ALIPAY, 0L, true, 1, 1L, null),
        )
        val zeroAmt = ParseResult(
            kind = "entry",
            source = "ai",
            rawText = "小票",
            transactions = listOf(TransactionDraft("z1", "2026-12-30", "12:00", FlowType.EXPENSE, 0L, "餐饮", "微信", null, "零元")),
            journals = emptyList(),
        )
        val selfTransfer = ParseResult(
            kind = "entry",
            source = "ai",
            rawText = "小票转账",
            transactions = listOf(TransactionDraft("t1", "2026-12-30", "12:00", FlowType.TRANSFER, 5000L, "内部转账", "微信", "微信", "自转")),
            journals = emptyList(),
        )
        val ghostTransfer = ParseResult(
            kind = "entry",
            source = "ai",
            rawText = "小票转账",
            transactions = listOf(TransactionDraft("t2", "2026-12-30", "12:00", FlowType.TRANSFER, 5000L, "内部转账", "微信", "不存在银行", "幽灵目标")),
            journals = emptyList(),
        )
        val validTransfer = ParseResult(
            kind = "entry",
            source = "ai",
            rawText = "小票转账",
            transactions = listOf(TransactionDraft("t3", "2026-12-30", "12:00", FlowType.TRANSFER, 5000L, "内部转账", "微信", "支付宝", "互转")),
            journals = emptyList(),
        )

        assertNotNull(validatePreviewCommit(zeroAmt, twoAccs))
        assertNotNull(validatePreviewCommit(selfTransfer, singleAcc))
        assertNotNull(validatePreviewCommit(selfTransfer, twoAccs))
        assertNotNull(validatePreviewCommit(ghostTransfer, twoAccs))
        assertNull(validatePreviewCommit(validTransfer, twoAccs))
    }

    @Test
    fun `draft image cache store enforces size limit, epoch ordering and clear cleanup`() {
        assertEquals(10L * 1024L * 1024L, DraftImageCacheStore.MAX_DRAFT_IMAGE_BYTES)
        val dir = java.nio.file.Files.createTempDirectory("rishi-draft-img-test").toFile()
        try {
            val store = DraftImageCacheStore(dir, maxBytes = 16L)
            val recBytes = byteArrayOf(1, 2, 3, 4)
            val jrnBytes = byteArrayOf(9, 8, 7)

            val ep1 = store.nextReceiptEpoch()
            assertTrue(store.persistReceiptBlocking(ep1, recBytes))
            val jep1 = store.nextJournalEpoch()
            assertTrue(store.persistJournalBlocking(jep1, jrnBytes))
            assertTrue(store.hasReceipt())
            assertTrue(store.hasJournal())
            assertArrayEquals(recBytes, store.readReceipt())
            assertArrayEquals(jrnBytes, store.readJournal())

            // Oversized payload is rejected by sanitize and deletes stale cached file
            val oversized = ByteArray(17) { 1 }
            assertNull(store.sanitize(oversized))
            val epOver = store.nextReceiptEpoch()
            assertTrue(store.persistReceiptBlocking(epOver, oversized))
            assertFalse(store.hasReceipt())
            assertNull(store.readReceipt())

            // Stale write arriving after a newer clear epoch must be dropped and never resurrect deleted files
            val staleWriteEpoch = store.nextReceiptEpoch()
            val (clearRecEp, clearJrnEp) = store.bumpAllEpochs()
            assertTrue(store.persistReceiptBlocking(clearRecEp, null))
            assertTrue(store.persistJournalBlocking(clearJrnEp, null))
            assertFalse(store.persistReceiptBlocking(staleWriteEpoch, recBytes))
            assertFalse(store.hasReceipt())
            assertFalse(store.hasJournal())
            assertNull(store.readReceipt())
            assertNull(store.readJournal())
        } finally {
            dir.deleteRecursively()
        }
    }
}
