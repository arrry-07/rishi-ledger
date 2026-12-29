package dev.rishi.ledger.core.parser

import dev.rishi.ledger.core.model.DateUtils
import dev.rishi.ledger.core.model.FlowType
import dev.rishi.ledger.core.model.Money
import dev.rishi.ledger.core.model.RecordSource
import dev.rishi.ledger.core.model.RecurringCadence
import dev.rishi.ledger.core.model.RecurringRule
import dev.rishi.ledger.core.model.Transaction
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.Charset
import java.nio.charset.CodingErrorAction
import java.security.MessageDigest
import java.time.LocalDate
import java.util.UUID

data class ImportedBillRow(
    val id: String,
    val platform: String,
    val date: String,
    val time: String,
    val type: FlowType,
    val amountCents: Long,
    val category: String,
    val account: String,
    val targetAccount: String? = null,
    val note: String,
    val counterparty: String,
    val status: String,
    val fingerprint: String,
    val source: RecordSource,
)

object BillCsvImporter {
    private val CLOSED_RE = Regex("交易关闭|已全额退款|不计收支|失败|撤销")
    private val INTERNAL_TRANSFER_NOTE = Regex("零钱(?:通)?(?:提现|充值|转入|转出|申购|赎回)|微信提现|余额提现|支付宝提现|提现(?:到|至|[-—\\s]*)[^，,；;]*银行|(?:余额宝|余利宝).{0,8}(?:转入|转出|自动转|申购|赎回)|(?:转入|转出|申购|赎回).{0,8}(?:余额宝|余利宝)|(?:信用卡|花呗).{0,8}还款|内部转账|本人.{0,8}(?:互转|划转)|小荷包.{0,8}(?:自动攒|转出)|(?:银行卡|余额)充值")
    private val TARGET_BANK_RE = Regex("(?:零钱(?:通)?提现|微信提现|余额提现|支付宝提现|提现(?:到|至|[-—\\s]*)[^，,；;]*银行|银行卡充值|(?:零钱|支付宝余额|账户余额|钱包|余额)充值)")

    fun decodeBytes(bytes: ByteArray): Pair<String, String> {
        return try {
            val decoder = Charsets.UTF_8.newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT)
            val text = decoder.decode(ByteBuffer.wrap(bytes)).toString().removePrefix("\uFEFF")
            text to "utf-8"
        } catch (_: CharacterCodingException) {
            val text = String(bytes, Charset.forName("GB18030")).removePrefix("\uFEFF")
            text to "gb18030"
        }
    }

    fun parseCsvRows(text: String): List<List<String>> {
        val rows = mutableListOf<List<String>>()
        val currentRow = mutableListOf<String>()
        val cell = StringBuilder()
        var inQuotes = false
        var i = 0
        while (i < text.length) {
            val ch = text[i]
            if (inQuotes) {
                if (ch == '"') {
                    if (i + 1 < text.length && text[i + 1] == '"') {
                        cell.append('"')
                        i += 2
                        continue
                    } else {
                        inQuotes = false
                    }
                } else {
                    cell.append(ch)
                }
            } else {
                when (ch) {
                    '"' -> inQuotes = true
                    ',' -> {
                        currentRow.add(cell.toString().trim())
                        cell.clear()
                    }
                    '\r' -> {
                        if (i + 1 < text.length && text[i + 1] == '\n') i++
                        currentRow.add(cell.toString().trim())
                        cell.clear()
                        if (currentRow.any { it.isNotEmpty() }) rows.add(currentRow.toList())
                        currentRow.clear()
                    }
                    '\n' -> {
                        currentRow.add(cell.toString().trim())
                        cell.clear()
                        if (currentRow.any { it.isNotEmpty() }) rows.add(currentRow.toList())
                        currentRow.clear()
                    }
                    else -> cell.append(ch)
                }
            }
            i++
        }
        if (inQuotes) throw IllegalArgumentException("CSV 存在未闭合引号")
        if (cell.isNotEmpty() || currentRow.isNotEmpty()) {
            currentRow.add(cell.toString().trim())
            if (currentRow.any { it.isNotEmpty() }) rows.add(currentRow.toList())
        }
        return rows
    }

    fun parseWechatCsv(text: String): List<ImportedBillRow> = parseStandard(
        text = text,
        platform = "wechat",
        account = "微信",
        source = RecordSource.CSV_WECHAT,
        dateCols = listOf("交易时间"),
        typeCols = listOf("收/支", "收支"),
        amountCols = listOf("金额(元)", "金额"),
        noteCols = listOf("商品", "备注"),
        counterpartyCols = listOf("交易对方"),
        orderNoCols = listOf("交易单号", "商户单号"),
        statusCols = listOf("当前状态", "交易状态"),
    )

    fun parseAlipayCsv(text: String): List<ImportedBillRow> = parseStandard(
        text = text,
        platform = "alipay",
        account = "支付宝",
        source = RecordSource.CSV_ALIPAY,
        dateCols = listOf("交易时间", "交易创建时间", "付款时间"),
        typeCols = listOf("收/支", "收支"),
        amountCols = listOf("金额", "金额(元)"),
        noteCols = listOf("商品说明", "商品名称", "备注"),
        counterpartyCols = listOf("交易对方"),
        orderNoCols = listOf("交易订单号", "交易号", "商户订单号"),
        statusCols = listOf("交易状态", "状态"),
    )

    private fun indexOfColumn(header: List<String>, names: List<String>): Int {
        val cleaned = header.map { it.replace(Regex("\\s"), "") }
        for (name in names) {
            val exact = cleaned.indexOf(name)
            if (exact >= 0) return exact
        }
        return cleaned.indexOfFirst { cell -> names.any { cell.contains(it) } }
    }

    private fun parseStandard(
        text: String,
        platform: String,
        account: String,
        source: RecordSource,
        dateCols: List<String>,
        typeCols: List<String>,
        amountCols: List<String>,
        noteCols: List<String>,
        counterpartyCols: List<String>,
        orderNoCols: List<String>,
        statusCols: List<String>,
    ): List<ImportedBillRow> {
        val rows = parseCsvRows(text.removePrefix("\uFEFF"))
        val required = dateCols + amountCols + typeCols
        val headerIdx = rows.take(100).indexOfFirst { row ->
            val joined = row.map { it.replace(Regex("\\s"), "") }
            listOf(dateCols, amountCols, typeCols).count { group -> joined.any { c -> group.any { c.contains(it) } } } >= 3
        }
        if (headerIdx < 0) throw IllegalArgumentException("找不到账单表头（需包含交易时间、收支和金额）")
        val header = rows[headerIdx]
        val dateIdx = indexOfColumn(header, dateCols)
        val typeIdx = indexOfColumn(header, typeCols)
        val amountIdx = indexOfColumn(header, amountCols)
        val noteIdx = indexOfColumn(header, noteCols)
        val kindIdx = indexOfColumn(header, listOf("交易类型", "交易分类"))
        val partyIdx = indexOfColumn(header, counterpartyCols)
        val orderIdx = indexOfColumn(header, orderNoCols)
        val statusIdx = indexOfColumn(header, statusCols)

        val result = mutableListOf<ImportedBillRow>()
        for (row in rows.drop(headerIdx + 1)) {
            val dateVal = row.getOrElse(dateIdx) { "" }
            val amountVal = row.getOrElse(amountIdx) { "" }
            val statusVal = if (statusIdx >= 0) row.getOrElse(statusIdx) { "" } else ""
            val typeVal = row.getOrElse(typeIdx) { "" }
            if (dateVal.isEmpty() || amountVal.isEmpty() || CLOSED_RE.containsMatchIn("$statusVal$typeVal")) continue
            if (typeVal.isEmpty() || typeVal == "/" || typeVal == "-") continue
            val kindVal = if (kindIdx >= 0) row.getOrElse(kindIdx) { "" } else ""
            val dt = parseDateTime(dateVal) ?: throw IllegalArgumentException("交易日期无效：$dateVal")
            val numStr = amountVal.replace(Regex("[¥￥,\\s元]"), "")
            if (!Regex("^\\+?\\d+(?:\\.\\d{1,2})?$").matches(numStr)) throw IllegalArgumentException("交易金额无效：$amountVal")
            val amountCents = Money.parseToCents(numStr) ?: throw IllegalArgumentException("交易金额过大：$amountVal")
            if (amountCents <= 0L) continue
            val notePart = if (noteIdx >= 0) row.getOrElse(noteIdx) { "" } else ""
            val party = if (partyIdx >= 0) row.getOrElse(partyIdx) { "" } else ""
            val note = listOf(notePart, party).filter { it.isNotEmpty() }.joinToString(" · ")
            val refund = Regex("退款").containsMatchIn(typeVal) || (typeVal == "收入" && Regex("退款").containsMatchIn("$kindVal$statusVal"))
            val flow = if (refund) FlowType.INCOME else inferBillType(typeVal, "$kindVal$note")
            val orderNo = if (orderIdx >= 0) row.getOrElse(orderIdx) { "" }.takeIf { it.isNotEmpty() } else null
            val fpPlatform = if (refund) "$platform:refund" else platform
            val fpRaw = if (orderNo != null) {
                "$fpPlatform|order|$orderNo"
            } else {
                "$fpPlatform|${dt.first}|${dt.second}:${dt.third}|$amountCents|$party|$note"
            }
            val fingerprint = sha256Hex(fpRaw)
            val targetAcc = if (flow == FlowType.TRANSFER && TARGET_BANK_RE.containsMatchIn(note)) "银行卡" else null
            result.add(
                ImportedBillRow(
                    id = "import-${fingerprint.take(16)}",
                    platform = platform,
                    date = dt.first,
                    time = dt.second,
                    type = flow,
                    amountCents = amountCents,
                    category = inferBillCategory(note, flow),
                    account = account,
                    targetAccount = targetAcc,
                    note = note.ifEmpty { "账单导入" },
                    counterparty = party,
                    status = statusVal,
                    fingerprint = fingerprint,
                    source = source,
                )
            )
        }
        return result
    }

    private fun parseDateTime(value: String): Triple<String, String, String>? {
        val norm = value.replace('.', '-').replace('年', '-').replace('月', '-').replace('日', ' ').trim()
        val m = Regex("^(\\d{4})[-/](\\d{1,2})[-/](\\d{1,2})(?:\\s+(\\d{1,2}):(\\d{2})(?::(\\d{2}))?)?$").matchEntire(norm) ?: return null
        val y = m.groupValues[1].toInt()
        val mo = m.groupValues[2].toInt()
        val d = m.groupValues[3].toInt()
        val localDate = runCatching { LocalDate.of(y, mo, d) }.getOrNull() ?: return null
        val hh = m.groupValues[4].takeIf { it.isNotEmpty() }?.toInt() ?: 12
        val mm = m.groupValues[5].takeIf { it.isNotEmpty() }?.toInt() ?: 0
        val ss = m.groupValues[6].takeIf { it.isNotEmpty() }?.toInt() ?: 0
        if (hh > 23 || mm > 59 || ss > 59) return null
        return Triple(
            localDate.toString(),
            "${hh.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')}",
            ss.toString().padStart(2, '0'),
        )
    }

    private fun inferBillType(typeValue: String, note: String): FlowType {
        if (Regex("手续费|服务费").containsMatchIn(note)) return FlowType.EXPENSE
        if (Regex("退款").containsMatchIn(typeValue)) return FlowType.INCOME
        if (Regex("收益").containsMatchIn(note)) return FlowType.INCOME
        if (INTERNAL_TRANSFER_NOTE.containsMatchIn(note) || Regex("转账|提现|充值").containsMatchIn(typeValue)) return FlowType.TRANSFER
        return if (Regex("收入|收款|退款|转入").containsMatchIn(typeValue)) FlowType.INCOME else FlowType.EXPENSE
    }

    private fun inferBillCategory(note: String, type: FlowType): String {
        if (type == FlowType.TRANSFER) return "内部转账"
        if (type == FlowType.INCOME) return if (Regex("工资|生活费").containsMatchIn(note)) "生活费" else "其他收入"
        if (Regex("餐|饭|咖啡|奶茶|外卖|火锅").containsMatchIn(note)) return "餐饮"
        if (Regex("地铁|公交|打车|出行").containsMatchIn(note)) return "交通出行"
        if (Regex("课程|书|学习|打印").containsMatchIn(note)) return "学习成长"
        if (Regex("手机|耳机|电脑").containsMatchIn(note)) return "日用数码"
        return "其他"
    }

    private fun sha256Hex(raw: String): String =
        MessageDigest.getInstance("SHA-256").digest(raw.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }

    fun exportCsvUtf8Bom(
        transactions: List<Transaction>,
        categoriesById: Map<String, String>,
        accountsById: Map<String, String>,
    ): ByteArray {
        val sb = StringBuilder("\uFEFF")
        sb.appendLine("日期,时间,类型,金额(元),分类,账户,备注,标签,值得")
        for (tx in transactions.filter { !it.isDeleted }.sortedWith(compareByDescending<Transaction> { it.date }.thenByDescending { it.time })) {
            val typeCn = when (tx.type) {
                FlowType.INCOME -> "收入"
                FlowType.EXPENSE -> "支出"
                FlowType.TRANSFER -> "转账"
            }
            val yuan = Money.formatPlain(tx.amountCents, showCurrency = false).replace(",", "")
            val cols = listOf(
                tx.date,
                tx.time,
                typeCn,
                yuan,
                categoriesById[tx.categoryId] ?: "其他",
                accountsById[tx.accountId] ?: "",
                tx.note,
                tx.tags.joinToString(" "),
                if (tx.worthy) "是" else "否",
            )
            sb.appendLine(cols.joinToString(",") { escapeCsv(it) })
        }
        return sb.toString().toByteArray(Charsets.UTF_8)
    }

    private fun escapeCsv(value: String): String {
        val safe = if (value.firstOrNull() in setOf('=', '+', '-', '@', '\t', '\r')) "'$value" else value
        return if (safe.any { it == ',' || it == '"' || it == '\n' || it == '\r' }) {
            "\"${safe.replace("\"", "\"\"")}\""
        } else {
            safe
        }
    }
}

data class DueRecurringRule(val rule: RecurringRule, val dates: List<String>)
data class RecurringPlan(val post: List<DueRecurringRule>, val ask: List<DueRecurringRule>)

object RecurringScheduler {
    private fun fallsOn(rule: RecurringRule, date: String): Boolean = when (rule.cadence) {
        RecurringCadence.DAILY -> true
        RecurringCadence.WEEKLY -> rule.dayOfPeriod == DateUtils.isoWeekday(date)
        RecurringCadence.MONTHLY -> {
            val maxDay = DateUtils.daysInMonth(date.take(7))
            val targetDay = minOf(rule.dayOfPeriod ?: 1, maxDay)
            targetDay == date.substring(8, 10).toInt()
        }
    }

    private fun startOf(rule: RecurringRule): String =
        rule.startDate
            ?: rule.lastTriggeredDate?.let { DateUtils.addDays(it, 1) }
            ?: DateUtils.epochMsToLocalDate(rule.updatedAt)

    fun pendingDates(rule: RecurringRule, today: String): List<String> {
        if (rule.isDeleted || !rule.enabled || rule.dayOfPeriod == null) return emptyList()
        var date = startOf(rule)
        if (rule.startDate == null && date > today && rule.lastTriggeredDate == null) date = today
        if (rule.lastTriggeredDate != null && rule.lastTriggeredDate!! >= date) {
            date = DateUtils.addDays(rule.lastTriggeredDate!!, 1)
        }
        val oldest = DateUtils.addDays(today, -366)
        if (date < oldest) date = oldest
        val dates = mutableListOf<String>()
        while (date <= today) {
            if (fallsOn(rule, date)) dates.add(date)
            date = DateUtils.addDays(date, 1)
        }
        return dates
    }

    fun planRecurring(rules: List<RecurringRule>, today: String, cloud: String): RecurringPlan {
        val post = mutableListOf<DueRecurringRule>()
        val ask = mutableListOf<DueRecurringRule>()
        for (rule in rules) {
            val dates = pendingDates(rule, today)
            if (dates.isEmpty()) continue
            val late = dates[0] < today
            if (cloud == "waiting" && (late || rule.autoPost)) continue
            val sure = !late || (rule.startDate != null && cloud == "ready")
            if (rule.autoPost && sure) post.add(DueRecurringRule(rule, dates)) else ask.add(DueRecurringRule(rule, dates))
        }
        return RecurringPlan(post, ask)
    }

    fun toTransaction(rule: RecurringRule, date: String, today: String, nowMs: Long): Transaction = Transaction(
        id = "rec-${UUID.randomUUID()}",
        date = date,
        time = if (date == today) DateUtils.nowTimeHm() else "12:00",
        type = if (rule.type == dev.rishi.ledger.core.model.CategoryFlow.INCOME) FlowType.INCOME else FlowType.EXPENSE,
        amountCents = rule.amountCents,
        categoryId = rule.categoryId,
        accountId = rule.accountId,
        note = rule.title,
        tags = listOf("固定收支"),
        worthy = false,
        assetIds = emptyList(),
        source = RecordSource.RECURRING,
        updatedAt = nowMs,
        deletedAt = null,
    )
}
