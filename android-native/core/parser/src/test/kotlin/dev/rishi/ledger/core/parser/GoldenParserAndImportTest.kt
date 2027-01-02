package dev.rishi.ledger.core.parser

import dev.rishi.ledger.core.model.Category
import dev.rishi.ledger.core.model.CategoryFlow
import dev.rishi.ledger.core.model.RecurringCadence
import dev.rishi.ledger.core.model.RecurringRule
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.io.File
import java.time.ZoneId

class GoldenParserAndImportTest {
    private val json = Json { ignoreUnknownKeys = true }

    private fun goldenFile(name: String): File {
        val repoRoot = System.getProperty("rishi.repo.root")
        val candidates = listOfNotNull(
            repoRoot?.let { File(it, "contracts/golden/$name") },
            File("../../../contracts/golden/$name"),
            File("../../contracts/golden/$name"),
            File("../contracts/golden/$name"),
            File("contracts/golden/$name"),
        )
        return candidates.firstOrNull { it.exists() }
            ?: error("Cannot find golden file $name from cwd=${File(".").absolutePath}")
    }

    @Test
    fun `payment notifications match 100 percent of TypeScript golden fingerprints and rejections`() {
        val root = json.parseToJsonElement(goldenFile("nlp-corpus.json").readText()).jsonObject
        val notif = root["notifications"]!!.jsonObject
        val postedAt = notif["postedAt"]!!.jsonPrimitive.long
        val categories = notif["categories"]!!.jsonArray.mapIndexed { idx, el ->
            val o = el.jsonObject
            Category(
                id = o["id"]!!.jsonPrimitive.content,
                name = o["name"]!!.jsonPrimitive.content,
                flow = CategoryFlow.fromWire(o["flow"]!!.jsonPrimitive.content),
                icon = "",
                colorToken = "",
                monthlyBudgetCents = null,
                sortOrder = idx,
                updatedAt = 1L,
                deletedAt = null,
            )
        }

        val positives = notif["positives"]!!.jsonArray
        for ((idx, el) in positives.withIndex()) {
            val item = el.jsonObject
            val exp = item["expected"]!!.jsonObject
            val parsed = PaymentNotificationParser.parse(
                PaymentNotificationInput(
                    key = "golden-$idx",
                    packageName = item["packageName"]!!.jsonPrimitive.content,
                    title = item["title"]!!.jsonPrimitive.content,
                    text = item["text"]!!.jsonPrimitive.content,
                    postedAt = postedAt,
                ),
                categories,
                zoneId = ZoneId.of("Asia/Shanghai"),
            )
            assertNotNull(parsed, "Expected notification #$idx to parse: ${item["text"]}")
            assertEquals(exp["type"]!!.jsonPrimitive.content, parsed!!.type.wireName(), "type mismatch #$idx")
            assertEquals(exp["amountCents"]!!.jsonPrimitive.long, parsed.amountCents, "amount mismatch #$idx")
            assertEquals(exp["accountName"]!!.jsonPrimitive.content, parsed.accountName, "account mismatch #$idx")
            assertEquals(exp["categoryName"]!!.jsonPrimitive.content, parsed.categoryName, "category mismatch #$idx")
            assertEquals(exp["fingerprint"]!!.jsonPrimitive.content, parsed.fingerprint, "fingerprint mismatch #$idx")
        }

        val negatives = notif["negatives"]!!.jsonArray
        for ((idx, el) in negatives.withIndex()) {
            val item = el.jsonObject
            val parsed = PaymentNotificationParser.parse(
                PaymentNotificationInput(
                    key = "neg-$idx",
                    packageName = item["packageName"]!!.jsonPrimitive.content,
                    title = item["title"]!!.jsonPrimitive.content,
                    text = item["text"]!!.jsonPrimitive.content,
                    postedAt = postedAt,
                ),
                categories,
                zoneId = ZoneId.of("Asia/Shanghai"),
            )
            assertNull(parsed, "Expected notification negative #$idx to be rejected: ${item["text"]}")
        }
    }

    @Test
    fun `Chinese NLP corpus achieves parity with TypeScript golden corpus`() {
        val root = json.parseToJsonElement(goldenFile("nlp-corpus.json").readText()).jsonObject
        val today = root["today"]!!.jsonPrimitive.content
        val cases = root["nlpCases"]!!.jsonArray
        var passed = 0
        val failures = mutableListOf<String>()

        for (el in cases) {
            val c = el.jsonObject
            val input = c["input"]!!.jsonPrimitive.content
            val expectedKind = c["expectedKind"]!!.jsonPrimitive.content
            val expectedDate = c["expectedDate"]!!.jsonPrimitive.content
            val expectedTx = c["expectedTx"]!!.jsonArray
            val expectedJournalCount = c["expectedJournalCount"]?.takeUnless { it is JsonNull }?.jsonPrimitive?.int

            val actual = LocalNlpParser.parseNaturalLanguage(input, NLPContext(date = today))
            var ok = actual.kind == expectedKind
            if (ok && expectedKind == "entry") {
                if (actual.transactions.size != expectedTx.size) ok = false
                if (ok) {
                    expectedTx.forEachIndexed { idx, txEl ->
                        val etx = txEl.jsonObject
                        val atx = actual.transactions[idx]
                        if (atx.type.wireName() != etx["type"]!!.jsonPrimitive.content) ok = false
                        if (atx.amountCents != etx["amountCents"]!!.jsonPrimitive.long) ok = false
                        val expCat = etx["category"]?.takeUnless { it is JsonNull }?.jsonPrimitive?.content
                        if (expCat != null && atx.category != expCat) ok = false
                        val expAcc = etx["account"]?.takeUnless { it is JsonNull }?.jsonPrimitive?.content
                        if (expAcc != null && atx.account != expAcc) ok = false
                        val expHasCheck = etx["hasCheck"]?.takeUnless { it is JsonNull }?.jsonPrimitive?.boolean
                        if (expHasCheck != null && (atx.check != null) != expHasCheck) ok = false
                        val expOpts = etx["amountOptionCents"]?.takeUnless { it is JsonNull }?.jsonArray?.map { it.jsonPrimitive.long }
                        if (expOpts != null && atx.amountOptions.map { it.amountCents } != expOpts) ok = false
                        if (atx.date != expectedDate) ok = false
                    }
                }
                val expNoticeCount = c["expectedNoticeCount"]?.takeUnless { it is JsonNull }?.jsonPrimitive?.int
                if (ok && expNoticeCount != null && (actual.notices?.size ?: 0) != expNoticeCount) ok = false
                if (ok && expectedJournalCount != null && actual.journals.size != expectedJournalCount) ok = false
            }
            if (ok) {
                passed++
            } else {
                failures.add("[$input] actual=$actual")
            }
        }
        assertEquals(cases.size, passed, "NLP parity failures (${failures.size}/${cases.size}):\n${failures.take(10).joinToString("\n")}")
    }

    @Test
    fun `WeChat Alipay CSV and RecurringScheduler match TypeScript golden import-samples`() {
        val root = json.parseToJsonElement(goldenFile("import-samples.json").readText()).jsonObject
        val wxObj = root["wechat"]!!.jsonObject
        val wxRows = BillCsvImporter.parseWechatCsv(wxObj["csv"]!!.jsonPrimitive.content)
        val expWx = wxObj["rows"]!!.jsonArray
        assertEquals(expWx.size, wxRows.size)
        wxRows.forEachIndexed { idx, row ->
            val e = expWx[idx].jsonObject
            assertEquals(e["fingerprint"]!!.jsonPrimitive.content, row.fingerprint)
            assertEquals(e["amountCents"]!!.jsonPrimitive.long, row.amountCents)
            assertEquals(e["type"]!!.jsonPrimitive.content, row.type.wireName())
        }

        val aliObj = root["alipay"]!!.jsonObject
        val aliRows = BillCsvImporter.parseAlipayCsv(aliObj["csv"]!!.jsonPrimitive.content)
        val expAli = aliObj["rows"]!!.jsonArray
        assertEquals(expAli.size, aliRows.size)
        aliRows.forEachIndexed { idx, row ->
            val e = expAli[idx].jsonObject
            assertEquals(e["fingerprint"]!!.jsonPrimitive.content, row.fingerprint)
            assertEquals(e["amountCents"]!!.jsonPrimitive.long, row.amountCents)
            assertEquals(e["type"]!!.jsonPrimitive.content, row.type.wireName())
        }

        val recObj = root["recurring"]!!.jsonObject
        val rules = recObj["rules"]!!.jsonArray.map { el ->
            val o = el.jsonObject
            RecurringRule(
                id = o["id"]!!.jsonPrimitive.content,
                title = o["title"]!!.jsonPrimitive.content,
                type = CategoryFlow.fromWire(o["type"]!!.jsonPrimitive.content),
                amountCents = o["amountCents"]!!.jsonPrimitive.long,
                categoryId = o["categoryId"]!!.jsonPrimitive.content,
                accountId = o["accountId"]!!.jsonPrimitive.content,
                cadence = RecurringCadence.fromWire(o["cadence"]!!.jsonPrimitive.content),
                dayOfPeriod = o["dayOfPeriod"]?.takeUnless { it is JsonNull }?.jsonPrimitive?.int,
                autoPost = o["autoPost"]!!.jsonPrimitive.boolean,
                enabled = o["enabled"]!!.jsonPrimitive.boolean,
                startDate = o["startDate"]?.takeUnless { it is JsonNull }?.jsonPrimitive?.content,
                lastTriggeredDate = o["lastTriggeredDate"]?.takeUnless { it is JsonNull }?.jsonPrimitive?.content,
                updatedAt = o["updatedAt"]!!.jsonPrimitive.long,
                deletedAt = null,
            )
        }
        val feb = RecurringScheduler.planRecurring(rules, "2026-02-28", "ready")
        assertEquals(1, feb.post.size)
        assertEquals("rec-monthly-clamp", feb.post[0].rule.id)
        assertEquals(listOf("2026-02-28"), feb.post[0].dates)

        val dec = RecurringScheduler.planRecurring(rules, "2026-12-20", "ready")
        assertTrue(dec.ask.any { it.rule.id == "rec-weekly" && it.dates == listOf("2026-12-20") })
    }
}
