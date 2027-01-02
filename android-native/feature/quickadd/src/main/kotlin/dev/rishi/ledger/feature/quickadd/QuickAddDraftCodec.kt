package dev.rishi.ledger.feature.quickadd

import dev.rishi.ledger.core.model.FlowType
import dev.rishi.ledger.core.model.ProtocolConstants
import dev.rishi.ledger.core.parser.AmountOption
import dev.rishi.ledger.core.parser.JournalDraft
import dev.rishi.ledger.core.parser.ParseResult
import dev.rishi.ledger.core.parser.TransactionDraft
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.util.concurrent.atomic.AtomicLong

/**
 * 纯本地速记草稿编解码器（永不进入云同步队列）：
 * 负责将未提交的速记/一段话（含用户在预览卡内已微调的金额、备注与歧义选项）无损落盘，
 * 抵御切后台/锁屏后的 Android Process Death，并在输入损坏或版本升级时安全降级为空草稿。
 */
object QuickAddDraftCodec {
    private const val SCHEMA_VERSION = 1
    private const val MAX_SHORT_LEN = 200
    private const val MAX_LONG_LEN = 2000

    private val json = Json { ignoreUnknownKeys = true }

    fun encode(draft: QuickAddDraft): String {
        val root = buildJsonObject {
            put("v", SCHEMA_VERSION)
            draft.activeTab?.let { put("activeTab", it.name) }
            draft.flow?.let { put("flow", it.wireName()) }
            draft.txDate?.let { put("txDate", it.take(MAX_SHORT_LEN)) }
            draft.selectedCatId?.let { put("selectedCatId", it.take(MAX_SHORT_LEN)) }
            draft.selectedAccountId?.let { put("selectedAccountId", it.take(MAX_SHORT_LEN)) }
            draft.targetAccountId?.let { put("targetAccountId", it.take(MAX_SHORT_LEN)) }
            put("note", draft.note.take(MAX_LONG_LEN))
            put("worthy", draft.worthy)
            put("expr", draft.expr.take(MAX_SHORT_LEN))
            put("nlpInput", draft.nlpInput.take(MAX_LONG_LEN))
            put("receiptHint", draft.receiptHint.take(MAX_LONG_LEN))
            draft.journalDate?.let { put("journalDate", it.take(MAX_SHORT_LEN)) }
            put("journalTitle", draft.journalTitle.take(MAX_SHORT_LEN))
            put("journalBody", draft.journalBody.take(MAX_LONG_LEN))
            put("journalMood", draft.journalMood.take(MAX_SHORT_LEN))
            put("journalHighlight", draft.journalHighlight)
            put("keepOpenForContinuous", draft.keepOpenForContinuous)
            put("hasReceiptImage", draft.hasReceiptImage)
            put("hasJournalImage", draft.hasJournalImage)
            draft.nlpPreview?.takeIf { it.kind == "entry" }?.let { preview ->
                put("nlpPreview", encodeParseResult(preview))
            }
        }
        return root.toString()
    }

    fun decode(raw: String?): QuickAddDraft {
        if (raw.isNullOrBlank()) return QuickAddDraft()
        return runCatching {
            val obj = json.parseToJsonElement(raw) as? JsonObject ?: return QuickAddDraft()
            QuickAddDraft(
                activeTab = obj.str("activeTab")?.let { name -> QuickAddTab.entries.firstOrNull { it.name == name } },
                flow = obj.str("flow")?.let { wire -> runCatching { FlowType.fromWire(wire) }.getOrNull() },
                txDate = obj.str("txDate")?.take(MAX_SHORT_LEN),
                selectedCatId = obj.str("selectedCatId")?.take(MAX_SHORT_LEN),
                selectedAccountId = obj.str("selectedAccountId")?.take(MAX_SHORT_LEN),
                targetAccountId = obj.str("targetAccountId")?.take(MAX_SHORT_LEN),
                note = obj.str("note").orEmpty().take(MAX_LONG_LEN),
                worthy = obj.bool("worthy") ?: false,
                expr = obj.str("expr").orEmpty().take(MAX_SHORT_LEN),
                nlpInput = obj.str("nlpInput").orEmpty().take(MAX_LONG_LEN),
                nlpPreview = (obj["nlpPreview"] as? JsonObject)?.let(::decodeParseResult),
                keepOpenForContinuous = obj.bool("keepOpenForContinuous") ?: false,
                hasReceiptImage = obj.bool("hasReceiptImage") ?: false,
                hasJournalImage = obj.bool("hasJournalImage") ?: false,
                receiptHint = obj.str("receiptHint").orEmpty().take(MAX_LONG_LEN),
                journalDate = obj.str("journalDate")?.take(MAX_SHORT_LEN),
                journalTitle = obj.str("journalTitle").orEmpty().take(MAX_SHORT_LEN),
                journalBody = obj.str("journalBody").orEmpty().take(MAX_LONG_LEN),
                journalMood = obj.str("journalMood")?.take(MAX_SHORT_LEN) ?: "平静",
                journalHighlight = obj.bool("journalHighlight") ?: false,
            )
        }.getOrDefault(QuickAddDraft())
    }

    private fun encodeParseResult(res: ParseResult): JsonObject = buildJsonObject {
        put("kind", res.kind)
        put("source", res.source)
        put("rawText", res.rawText.take(MAX_LONG_LEN))
        res.hint?.let { put("hint", it.take(MAX_SHORT_LEN)) }
        res.notices?.takeIf { it.isNotEmpty() }?.let { list ->
            put("notices", buildJsonArray { list.take(10).forEach { add(JsonPrimitive(it.take(MAX_LONG_LEN))) } })
        }
        put(
            "transactions",
            buildJsonArray {
                res.transactions.take(50).forEach { tx ->
                    add(
                        buildJsonObject {
                            put("id", tx.id.take(MAX_SHORT_LEN))
                            put("date", tx.date.take(MAX_SHORT_LEN))
                            put("time", tx.time.take(MAX_SHORT_LEN))
                            put("type", tx.type.wireName())
                            put("amountCents", ProtocolConstants.clampSafeCents(tx.amountCents))
                            put("category", tx.category.take(MAX_SHORT_LEN))
                            put("account", tx.account.take(MAX_SHORT_LEN))
                            tx.targetAccount?.let { put("targetAccount", it.take(MAX_SHORT_LEN)) }
                            put("note", tx.note.take(MAX_LONG_LEN))
                            put("tags", buildJsonArray { tx.tags.take(12).forEach { add(JsonPrimitive(it.take(MAX_SHORT_LEN))) } })
                            put("worthy", tx.worthy)
                            tx.linkedJournalIndex?.let { put("linkedJournalIndex", it) }
                            put("source", tx.source.take(MAX_SHORT_LEN))
                            tx.check?.let { put("check", it.take(MAX_SHORT_LEN)) }
                            if (tx.amountOptions.isNotEmpty()) {
                                put(
                                    "amountOptions",
                                    buildJsonArray {
                                        tx.amountOptions.take(6).forEach { opt ->
                                            add(
                                                buildJsonObject {
                                                    put("label", opt.label.take(MAX_SHORT_LEN))
                                                    put("amountCents", ProtocolConstants.clampSafeCents(opt.amountCents))
                                                }
                                            )
                                        }
                                    },
                                )
                            }
                        }
                    )
                }
            },
        )
        put(
            "journals",
            buildJsonArray {
                res.journals.take(20).forEach { j ->
                    add(
                        buildJsonObject {
                            put("id", j.id.take(MAX_SHORT_LEN))
                            put("date", j.date.take(MAX_SHORT_LEN))
                            put("title", j.title.take(MAX_SHORT_LEN))
                            put("body", j.body.take(MAX_LONG_LEN))
                            j.mood?.let { put("mood", it.take(MAX_SHORT_LEN)) }
                            put("tags", buildJsonArray { j.tags.take(12).forEach { add(JsonPrimitive(it.take(MAX_SHORT_LEN))) } })
                            put("highlight", j.highlight)
                            put("linkedTransactionIndexes", buildJsonArray { j.linkedTransactionIndexes.take(20).forEach { add(JsonPrimitive(it)) } })
                            put("source", j.source.take(MAX_SHORT_LEN))
                        }
                    )
                }
            },
        )
    }

    private fun decodeParseResult(obj: JsonObject): ParseResult? {
        val kind = obj.str("kind") ?: return null
        if (kind != "entry") return null
        val txs = (obj["transactions"] as? JsonArray).orEmpty().mapNotNull { el ->
            val o = el as? JsonObject ?: return@mapNotNull null
            val id = o.str("id") ?: return@mapNotNull null
            val date = o.str("date") ?: return@mapNotNull null
            val time = o.str("time") ?: "00:00"
            val type = o.str("type")?.let { runCatching { FlowType.fromWire(it) }.getOrNull() } ?: FlowType.EXPENSE
            val cents = o.long("amountCents")?.let(ProtocolConstants::clampSafeCents) ?: 0L
            val opts = (o["amountOptions"] as? JsonArray).orEmpty().mapNotNull { optEl ->
                val optObj = optEl as? JsonObject ?: return@mapNotNull null
                val lbl = optObj.str("label") ?: return@mapNotNull null
                val amt = optObj.long("amountCents")?.let(ProtocolConstants::clampSafeCents) ?: return@mapNotNull null
                AmountOption(label = lbl.take(MAX_SHORT_LEN), amountCents = amt)
            }
            TransactionDraft(
                id = id.take(MAX_SHORT_LEN),
                date = date.take(MAX_SHORT_LEN),
                time = time.take(MAX_SHORT_LEN),
                type = type,
                amountCents = cents,
                category = o.str("category").orEmpty().ifBlank { "其他" }.take(MAX_SHORT_LEN),
                account = o.str("account").orEmpty().ifBlank { "微信" }.take(MAX_SHORT_LEN),
                targetAccount = o.str("targetAccount")?.take(MAX_SHORT_LEN),
                note = o.str("note").orEmpty().take(MAX_LONG_LEN),
                tags = o.strList("tags"),
                worthy = o.bool("worthy") ?: false,
                linkedJournalIndex = o.int("linkedJournalIndex"),
                source = o.str("source")?.take(MAX_SHORT_LEN) ?: "local",
                check = o.str("check")?.take(MAX_SHORT_LEN),
                amountOptions = opts,
            )
        }
        val journals = (obj["journals"] as? JsonArray).orEmpty().mapNotNull { el ->
            val o = el as? JsonObject ?: return@mapNotNull null
            val id = o.str("id") ?: return@mapNotNull null
            val date = o.str("date") ?: return@mapNotNull null
            JournalDraft(
                id = id.take(MAX_SHORT_LEN),
                date = date.take(MAX_SHORT_LEN),
                title = o.str("title").orEmpty().take(MAX_SHORT_LEN),
                body = o.str("body").orEmpty().take(MAX_LONG_LEN),
                mood = o.str("mood")?.take(MAX_SHORT_LEN),
                tags = o.strList("tags"),
                highlight = o.bool("highlight") ?: false,
                linkedTransactionIndexes = (o["linkedTransactionIndexes"] as? JsonArray).orEmpty()
                    .mapNotNull { (it as? JsonPrimitive)?.intOrNull },
                source = o.str("source")?.take(MAX_SHORT_LEN) ?: "local",
            )
        }
        val notices = obj.strList("notices").takeIf { it.isNotEmpty() }
        return ParseResult(
            kind = kind,
            source = obj.str("source")?.take(MAX_SHORT_LEN) ?: "local",
            rawText = obj.str("rawText").orEmpty().take(MAX_LONG_LEN),
            transactions = txs,
            journals = journals,
            hint = obj.str("hint")?.take(MAX_SHORT_LEN),
            notices = notices,
        )
    }

    private fun JsonObject.str(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull
    private fun JsonObject.bool(key: String): Boolean? = (this[key] as? JsonPrimitive)?.booleanOrNull
    private fun JsonObject.long(key: String): Long? = (this[key] as? JsonPrimitive)?.longOrNull
    private fun JsonObject.int(key: String): Int? = (this[key] as? JsonPrimitive)?.intOrNull
    private fun JsonObject.strList(key: String): List<String> =
        (this[key] as? JsonArray).orEmpty().mapNotNull { (it as? JsonPrimitive)?.contentOrNull?.take(MAX_SHORT_LEN) }
}

/**
 * 纯本地草稿图片缓存仓库（落盘至应用私有 cacheDir，永不进云同步/ZIP）：
 * 通过串行锁 + 单调递增 Epoch 防止快速连续选图与清空之间的并发乱序，
 * 并强制限制单图体积上限（默认 10 MB），超限时拒绝写入并清理旧缓存。
 */
class DraftImageCacheStore(
    cacheDir: File,
    val maxBytes: Long = MAX_DRAFT_IMAGE_BYTES,
) {
    private val ioLock = Any()
    private val receiptEpoch = AtomicLong(0L)
    private val journalEpoch = AtomicLong(0L)
    val receiptFile: File = File(cacheDir, DRAFT_RECEIPT_FILENAME)
    val journalFile: File = File(cacheDir, DRAFT_JOURNAL_IMG_FILENAME)

    fun sanitize(bytes: ByteArray?): ByteArray? =
        bytes?.takeIf { it.isNotEmpty() && it.size.toLong() <= maxBytes }

    fun readReceipt(): ByteArray? = readFile(receiptFile)
    fun readJournal(): ByteArray? = readFile(journalFile)
    fun hasReceipt(): Boolean = hasValidFile(receiptFile)
    fun hasJournal(): Boolean = hasValidFile(journalFile)

    fun nextReceiptEpoch(): Long = receiptEpoch.incrementAndGet()
    fun nextJournalEpoch(): Long = journalEpoch.incrementAndGet()
    fun bumpAllEpochs(): Pair<Long, Long> = receiptEpoch.incrementAndGet() to journalEpoch.incrementAndGet()

    fun persistReceiptBlocking(epoch: Long, bytes: ByteArray?): Boolean =
        persistBlocking(receiptFile, receiptEpoch, epoch, bytes)

    fun persistJournalBlocking(epoch: Long, bytes: ByteArray?): Boolean =
        persistBlocking(journalFile, journalEpoch, epoch, bytes)

    private fun hasValidFile(file: File): Boolean = synchronized(ioLock) {
        file.exists() && file.isFile && file.length() in 1L..maxBytes
    }

    private fun readFile(file: File): ByteArray? = synchronized(ioLock) {
        runCatching {
            if (!file.exists() || !file.isFile) return@synchronized null
            val len = file.length()
            if (len <= 0L || len > maxBytes) return@synchronized null
            file.readBytes()
        }.getOrNull()
    }

    private fun persistBlocking(file: File, counter: AtomicLong, epoch: Long, bytes: ByteArray?): Boolean =
        synchronized(ioLock) {
            if (counter.get() != epoch) return@synchronized false
            val valid = sanitize(bytes)
            runCatching {
                if (valid == null) {
                    if (file.exists()) file.delete()
                } else {
                    file.parentFile?.mkdirs()
                    val tmp = File(file.parentFile, "${file.name}.tmp")
                    tmp.writeBytes(valid)
                    Files.move(tmp.toPath(), file.toPath(), StandardCopyOption.REPLACE_EXISTING)
                }
                true
            }.getOrDefault(false)
        }

    companion object {
        const val DRAFT_RECEIPT_FILENAME = "rishi_draft_receipt.bin"
        const val DRAFT_JOURNAL_IMG_FILENAME = "rishi_draft_journal.bin"
        const val MAX_DRAFT_IMAGE_BYTES = 10L * 1024L * 1024L
    }
}
