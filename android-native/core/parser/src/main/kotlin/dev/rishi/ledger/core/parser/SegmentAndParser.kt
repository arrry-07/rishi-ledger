package dev.rishi.ledger.core.parser

import dev.rishi.ledger.core.model.CategoryFlow
import dev.rishi.ledger.core.model.DateUtils
import dev.rishi.ledger.core.model.FlowType
import dev.rishi.ledger.core.model.ProtocolConstants
import dev.rishi.ledger.core.model.Transaction
import java.time.LocalDate
import java.time.temporal.ChronoUnit
import java.util.UUID
import kotlin.math.roundToLong

sealed class SplitPart {
    data class MoneyPart(
        var text: String,
        var note: String,
        var cents: Long,
        var account: String? = null,
        var worthy: Boolean = false,
        var check: String? = null,
        var amountOptions: List<AmountOption> = emptyList(),
    ) : SplitPart()

    data class NotePart(
        val text: String,
        val after: MoneyPart? = null,
        val pendingNotice: String? = null,
    ) : SplitPart()
}

private data class PayPatterns(
    val anywhere: Regex,
    val edge: Regex,
    val only: Regex,
    val after: Regex,
)

object LocalNlpParser {
    private val JOINER = Regex("^(?:[\\s，,、]|和(?!朋友|同学|室友|家人|他|她|我)|跟(?!朋友|同学|室友|家人|他|她|我)|然后|接着|还有|另外|以及|加上|再|又)+")
    private val LEAD = Regex("^(?:[\\s，,、]|今天|刚刚|刚才|早上|上午|中午|下午(?!茶)|晚上|傍晚|凌晨|(?:\\d{1,2}|[一二两三四五六七八九十]{1,3})点(?:半|钟|\\d{1,2}分?)?|我(?!们)|花了|花费|花(?=买)|支出|消费|买了|支付(?!宝)|付了|付款|收到|收入|到账|记一笔|记账|一共|总共|合计|共(?!享|同)|人均|每人|的|钱)+")
    private val TRAIL = Regex("(?:[\\s，,、]|花了|花费|消费|支付|付了|付款|付|收入|收到|买了|只要|人均|每人|一共|总共|合计|共|整|左右|的|钱|用了?)+$")
    private val TOTAL = Regex("^(?:一共|总共|合计|共|总计)")
    private val WORTH_ONLY = Regex("^(?:很|真|超|挺|非常|特别|太)?(?:值得|值|划算)[了的啊！!]*$")
    private val FEELING = Regex("开心|高兴|快乐|难过|伤心|累|烦|感动|满足|值得|难忘|好吃|难吃|聊|幸福|舒服")
    private val HALF = Regex("一半")
    private val SPLIT = Regex("平摊|各\\s*\\d|每人")
    private val PRICE_MOD = Regex("原价|满\\d+减")
    private val SKIP_BUY = Regex("没买|没舍得|忍住")
    private val BARE_SPLIT = Regex("^(?:[\\s了的只就也都]|(?:[一二两三四五六七八九十\\d]+个?人)?(?:平摊|均摊)|每人|各|[出付分摊]|一半)*$")
    private val BUYING = Regex("买|吃|喝|点了|下单")

    private const val CHECK_UNSURE = "这个数字不确定是不是金额"
    private const val CHECK_TRICKY = "这句话要自己算一下实付多少"
    private const val CHECK_DISCOUNT = "只看到优惠，没看到实付金额"
    private const val CHECK_ROUGH = "口吻偏估算，入账前请核对金额"
    private val PENDING_REFUND = Regex("(?:申请(?:了)?退款|退款(?:申请|处理中|审核中|未到账|还没到账)|退(?:款|货|费|钱|押金|了|回|掉).{0,12}(?:还没到账|未到账|处理中|审核中|待入账|待到账))")
    private val REFUND_WORD = Regex("退款|退货|退费|退钱|退押金|退回|退掉|退我|退给我")
    private val UNSETTLED_FUTURE = Regex("还没|尚未|未到账|没到账|待到账|待入账|处理中|审核中|预计|明天|后天|稍后|等待|即将|将会|几天内|\\d+天内")
    private val SETTLED_REFUND = Regex("(?<!没|未|待|不)(?:(?:已|已经|刚|刚刚|实际|终于)(?:到账|退款成功|退回|入账|退到)|到账了|退款成功了?)")
    private val SETTLED_ONLY = Regex("^(?:都|也|现在|刚刚|刚)?(?:已经|已)?(?:到账|退款成功|退回|入账)(?:了)?$")
    private val TOTAL_WORD = Regex("一共|总共|合计|总计|共付|实付")
    private val ROUGH_WORD = Regex("大概|大约|好像|估算|差不多")
    private val UNIT_QTY_BEFORE = Regex("(\\d+|[一二两三四五六七八九十])\\s*(杯|斤|件|份|张|瓶|盒|本|个|袋|碗|盘|支|双|套|箱).{0,10}?(?:每(?:杯|斤|件|份|张|瓶|盒|本|个|袋|碗|盘|支|双|套|箱)|单价)\\s*(?:¥|￥)?\\d")
    private val UNIT_QTY_AFTER = Regex("(?:¥|￥)?\\d+(?:\\.\\d{1,2})?\\s*(?:元|块钱?)\\s*(?:买了?|点了?|拿了?|要了?|各|×|\\*)\\s*(\\d+|[一二两三四五六七八九十])\\s*(杯|斤|件|份|张|瓶|盒|本|个|袋|碗|盘|支|双|套|箱)")
    private val ROUND_TRIP = Regex("(?:来回|往返)\\s*各")
    private val AA_MULTI = Regex("(?:每人|人均)\\s*(?:¥|￥)?\\d+(?:\\.\\d{1,2})?\\s*(?:元|块钱?)?.{0,4}?(?:共|一共)?\\s*(\\d+|[一二两三四五六七八九十])\\s*(?:个?人|位)")
    private val EACH_QTY = Regex("(\\d+|[一二两三四五六七八九十])\\s*(杯|斤|件|份|张|瓶|盒|本|个|袋|碗|盘|支|双|套|箱)[^，,。]{0,6}?各\\s*(?:¥|￥)?\\d")

    private fun parseQty(raw: String): Int? {
        val n = raw.toIntOrNull() ?: AmountParser.parseChineseNumber(raw)?.let { d ->
            if (d % 1.0 == 0.0) d.toInt() else null
        }
        return if (n != null && n in 2..99) n else null
    }

    private fun applyUnitAndAmbiguity(bill: SplitPart.MoneyPart) {
        if (bill.cents <= 0L) return
        val text = bill.text
        val single = bill.cents
        val maxSafe = ProtocolConstants.JS_MAX_SAFE_INTEGER
        val hasTotal = TOTAL_WORD.containsMatchIn(text)
        val aa = AA_MULTI.find(text)
        if (aa != null) {
            val qty = parseQty(aa.groupValues[1])
            if (qty != null && single <= maxSafe / qty) {
                bill.check = "每人/人均存在 AA 与整单代付歧义，请确认入账金额"
                bill.amountOptions = listOf(
                    AmountOption("AA仅记自己", single),
                    AmountOption("整单代付(${qty}人)", single * qty),
                )
                return
            }
        }
        if (!hasTotal) {
            val mBefore = UNIT_QTY_BEFORE.find(text)
            if (mBefore != null) {
                val qty = parseQty(mBefore.groupValues[1])
                if (qty != null && single <= maxSafe / qty) {
                    val total = single * qty
                    val unit = mBefore.groupValues[2]
                    bill.cents = total
                    bill.check = "已按单价×${qty}${unit}计算合计，入账前请核对"
                    bill.amountOptions = listOf(
                        AmountOption("按总价(${qty}${unit})", total),
                        AmountOption("仅记单价", single),
                    )
                    return
                }
            }
            val mAfter = UNIT_QTY_AFTER.find(text)
            if (mAfter != null) {
                val qty = parseQty(mAfter.groupValues[1])
                if (qty != null && single <= maxSafe / qty) {
                    val total = single * qty
                    val unit = mAfter.groupValues[2]
                    bill.cents = total
                    bill.check = "已按单价×${qty}${unit}计算合计，入账前请核对"
                    bill.amountOptions = listOf(
                        AmountOption("按总价(${qty}${unit})", total),
                        AmountOption("仅记单价", single),
                    )
                    return
                }
            }
            if (ROUND_TRIP.containsMatchIn(text) && single <= maxSafe / 2) {
                val total = single * 2
                bill.cents = total
                bill.check = "检测到「来回/往返各」，已按两程合计，入账前请核对"
                bill.amountOptions = listOf(
                    AmountOption("两程合计", total),
                    AmountOption("仅记单程", single),
                )
                return
            }
            val mEach = EACH_QTY.find(text)
            if (mEach != null) {
                val qty = parseQty(mEach.groupValues[1])
                if (qty != null && single <= maxSafe / qty) {
                    val unit = mEach.groupValues[2]
                    if (bill.check == null) bill.check = CHECK_TRICKY
                    bill.amountOptions = listOf(
                        AmountOption("按总价(${qty}${unit})", single * qty),
                        AmountOption("仅记单件", single),
                    )
                }
            }
        }
        if (bill.check == null && ROUGH_WORD.containsMatchIn(text)) {
            bill.check = CHECK_ROUGH
        }
    }

    private const val PERIOD = "(?:今天|今日|昨天|昨日|前天|本周|这周|这个?星期|这个?礼拜|上周|上个?星期|上个?礼拜|本月|这个?月|当月|上个?月|今年|去年|全年|\\d{1,2}月(?:\\d{1,2}[日号])?|[一二三四五六七八九十]{1,2}月|(?:最近|近|过去)\\s*(?:\\d+|[一二两三四五六七八九十]+)?\\s*个?(?:天|日|周|星期|礼拜|月))"
    private const val FLOW = "(?:支出|收入|花费|开销|开支|消费|结余|花销|进账|账单)"
    private val QUESTIONS = listOf(
        Regex("(?:花|用|赚|付|收|存|进账|支出|收入|消费|花费|开销|结余|余额|转|充)(?:了|掉|出去|入)?(?:多少|几块|几笔)"),
        Regex("多少(?:钱|笔)|几笔|每[天日笔月](?:大概|大约)?(?:花|用)?多少"),
        Regex("$FLOW(?:一共|总共|合计|大概)?(?:是|有)?多少"),
        Regex("^(?:对比|比较|看看|查一?下|查查)?(?:$PERIOD(?:和|跟|与|比)?){1,2}的?.{0,6}$FLOW(?:合计|总计|总额|总共|对比|比较|结构|情况|明细)?[?？]?$"),
        Regex("$PERIOD.{0,8}(?:多少|花销几块)[?？]?$"),
    )
    private val NARRATIVE = Regex("(?:没|没有|不用|花不了|用不了|要不了)(?:花|用|吃|喝|赚)?(?:了)?多少|不知道花|不记得花|忘了花|忘记花")

    private fun isWorthy(text: String): Boolean =
        Regex("值得|高光|难忘|开心|朋友(?!圈)|家人").containsMatchIn(MoodParser.withoutNegated(text))

    private fun payment(accounts: List<String>?): PayPatterns {
        val name = AccountParser.accountPattern(accounts)
        val phrase = "(?:(?:用|刷|走|通过|拿)(?:的)?$name(?:里的?钱)?(?:支付|付款|付|扫码|结账|买单)?|$name(?:支付|付款|付|扫码|结账|买单)|付$name)(?:的|了)?"
        return PayPatterns(
            anywhere = Regex(phrase),
            edge = Regex("^\\s*$name(?!转|提现|到账|收|充|还)|$name\\s*$"),
            only = Regex("^(?:都|全部?|均|也)?是?(?:$phrase|$name)(?:的|了)*$"),
            after = Regex("^\\s*(?:整|左右)?\\s*(?:$phrase)?"),
        )
    }

    private fun tidy(text: String, pay: PayPatterns): String = text
        .replace(Regex("满\\d*减\\d*"), "")
        .replace(pay.anywhere, "")
        .replace(pay.edge, "")
        .replace(LEAD, "")
        .replace(TRAIL, "")
        .replace(Regex("[，,]{2,}"), "，")
        .replace(Regex("\\s+"), " ")
        .trim()

    private fun pick(text: String): List<AmountHit> {
        val hits = AmountParser.findAmounts(text)
        val real = hits.filter { !it.discount }
        if (real.none { it.kind != "unsure" }) return if (real.isNotEmpty()) real else hits.take(1)
        return real.filterIndexed { index, hit ->
            hit.kind != "unsure" || (index + 1 < real.size &&
                Regex("^(?![的花打买付])[\\u4e00-\\u9fff]{1,4}$").matches(text.substring(hit.end, real[index + 1].start)))
        }
    }

    private fun cut(text: String, hits: List<AmountHit>, pay: PayPatterns): List<Pair<String, AmountHit>> {
        val moneyFirst = tidy(text.substring(0, hits[0].start), pay).isEmpty()
        var from = 0
        return hits.mapIndexed { index, hit ->
            val next = hits.getOrNull(index + 1)
            val to = when {
                next != null && moneyFirst -> next.start - (Regex("(?:又|再|然后|和)?(?:花了|付了|用了)?\\s*$").find(text.substring(hit.end, next.start))?.value?.length ?: 0)
                next != null -> hit.end + (pay.after.find(text.substring(hit.end, next.start))?.value?.length ?: 0)
                else -> text.length
            }
            val raw = text.substring(from, to)
            val skip = if (index > 0) JOINER.find(raw)?.value?.length ?: 0 else 0
            val seg = raw.substring(skip) to hit.copy(start = hit.start - from - skip, end = hit.end - from - skip)
            from = to
            seg
        }
    }

    private fun pieces(sentence: String): List<String> {
        val out = mutableListOf<String>()
        val held = StringBuilder()
        for (ch in sentence) {
            if (ch == '，' || ch == ',') {
                val s = held.toString().trim()
                if (s.isNotEmpty()) out.add(s)
                held.clear()
            } else if (ch == '、') {
                val cur = held.toString()
                if (AmountParser.findAmounts(cur).isNotEmpty()) {
                    out.add(cur.trim())
                    held.clear()
                } else if (cur.trim().isNotEmpty()) {
                    held.append(ch)
                }
            } else {
                held.append(ch)
            }
        }
        val rem = held.toString().trim().removeSuffix("、")
        if (rem.isNotEmpty()) out.add(rem)
        return out
    }

    private fun splitParts(text: String, accounts: List<String>?): List<SplitPart> {
        val pay = payment(accounts)
        val parts = mutableListOf<SplitPart>()
        for (sentence in text.split(Regex("[。；;！!？?\\n]+"))) {
            if (sentence.isBlank()) continue
            val bills = mutableListOf<SplitPart.MoneyPart>()
            val notes = mutableListOf<String>()
            var pending: String? = null
            fun flush() {
                val joined = notes.joinToString("，")
                notes.clear()
                if (joined.length < 2) return
                val last = bills.lastOrNull()
                if (last != null && isWorthy(joined)) last.worthy = true
                if (last != null && WORTH_ONLY.matches(joined)) return
                parts.add(
                    SplitPart.NotePart(
                        text = joined,
                        after = if (last != null && (last.worthy || FEELING.containsMatchIn(joined))) last else null,
                    )
                )
            }

            val list = pieces(sentence)
            val pieceBills = List(list.size) { mutableListOf<SplitPart.MoneyPart>() }
            list.forEachIndexed { index, piece ->
                var hits = pick(piece)
                val next = list.getOrNull(index + 1)
                if (hits.isNotEmpty() && next != null && hits.all { it.kind != "unit" }) {
                    val later = pick(next)
                    if (later.size == 1 && later[0].kind == "unit" && !TOTAL.containsMatchIn(next) &&
                        tidy(next.substring(0, later[0].start) + next.substring(later[0].end), pay).isEmpty()
                    ) {
                        hits = emptyList()
                    }
                }
                if (hits.isEmpty()) {
                    if (pay.only.matches(piece)) {
                        val acc = AccountParser.findAccounts(piece, accounts).firstOrNull()?.name
                        if (bills.isEmpty()) {
                            pending = acc
                        } else {
                            for (bill in bills) {
                                if (bill.account != null) continue
                                bill.account = acc
                                if (bills.size > 1 && !Regex("^(?:都|全|均)").containsMatchIn(piece)) {
                                    bill.check = bill.check ?: "请核对这几笔是否用了同一付款方式"
                                }
                            }
                        }
                        return@forEachIndexed
                    }
                    val words = tidy(piece, pay)
                    if (words.isEmpty()) return@forEachIndexed
                    val last = bills.lastOrNull()
                    if (last != null && SETTLED_ONLY.matches(piece.trim()) && !UNSETTLED_FUTURE.containsMatchIn(piece)) {
                        last.text += "，$piece"
                        return@forEachIndexed
                    }
                    val prevPart = parts.lastOrNull()
                    if (prevPart is SplitPart.NotePart && prevPart.pendingNotice != null && notes.isEmpty() && UNSETTLED_FUTURE.containsMatchIn(piece) && !FEELING.containsMatchIn(piece)) {
                        val merged = "${prevPart.text}，$piece"
                        parts[parts.lastIndex] = prevPart.copy(
                            text = merged,
                            pendingNotice = "「$merged」尚未到账，已拦截不计入收支，到账后再入账",
                        )
                        return@forEachIndexed
                    }
                    if (last != null && last.note.isEmpty() && notes.isEmpty() && parts.lastOrNull() === last && !FEELING.containsMatchIn(piece)) {
                        last.note = words
                        last.text += "，$piece"
                    } else {
                        notes.add(piece)
                    }
                    return@forEachIndexed
                }
                if (hits.size == 1 && TOTAL.containsMatchIn(piece) && bills.isNotEmpty() && bills.sumOf { it.cents } == hits[0].cents) {
                    return@forEachIndexed
                }
                val segments = cut(piece, hits, pay)
                segments.forEachIndexed { order, (segText, hit) ->
                    var body = segText
                    var rest = body.substring(hit.end)
                    val aside = if (order == segments.lastIndex && hit.kind == "unit" && tidy(body.substring(0, hit.start), pay).isNotEmpty()) {
                        Regex("^\\s+(\\S.{2,})$").find(rest)?.groupValues?.get(1)
                    } else null
                    val apart = aside?.trim()?.takeUnless { pay.only.matches(it) }
                    if (apart != null) {
                        rest = ""
                        body = body.substring(0, hit.end)
                    }
                    var note = tidy(body.substring(0, hit.start) + rest, pay)
                    val reason = if ((note.isEmpty() || note == "退款") && notes.isNotEmpty() && !FEELING.containsMatchIn(notes.last())) {
                        notes.removeAt(notes.lastIndex)
                    } else null
                    if (reason != null) {
                        note = tidy(reason, pay)
                        body = "$reason，$body"
                    }
                    flush()
                    val bodySettled = SETTLED_REFUND.containsMatchIn(body) && !UNSETTLED_FUTURE.containsMatchIn(body)
                    val nextSettled = next != null && pick(next).isEmpty() && SETTLED_REFUND.containsMatchIn(next) && !UNSETTLED_FUTURE.containsMatchIn(next)
                    val isSettledRefund = bodySettled || nextSettled
                    val isPendingRefund = PENDING_REFUND.containsMatchIn(body) || (REFUND_WORD.containsMatchIn(body) && next != null && pick(next).isEmpty() && UNSETTLED_FUTURE.containsMatchIn(next))
                    if (isPendingRefund && !isSettledRefund) {
                        parts.add(
                            SplitPart.NotePart(
                                text = body,
                                pendingNotice = "「$body」尚未到账，已拦截不计入收支，到账后再入账",
                            )
                        )
                        if (apart != null) notes.add(apart)
                        return@forEachIndexed
                    }
                    val bill = SplitPart.MoneyPart(
                        text = body,
                        note = note,
                        cents = if (hit.discount) 0L else hit.cents,
                        account = AccountParser.findAccounts(body, accounts).firstOrNull()?.name ?: pending,
                        worthy = isWorthy(body),
                        check = when {
                            hit.discount -> CHECK_DISCOUNT
                            hit.kind == "unsure" -> CHECK_UNSURE
                            else -> null
                        },
                    )
                    if (hit.discount && !BUYING.containsMatchIn(sentence)) {
                        notes.add(body)
                        return@forEachIndexed
                    }
                    applyUnitAndAmbiguity(bill)
                    pending = null
                    bills.add(bill)
                    pieceBills[index].add(bill)
                    parts.add(bill)
                    if (apart != null) notes.add(apart)
                }
            }

            fun markCheck(targets: List<SplitPart.MoneyPart>) {
                for (b in targets) if (b.check == null) b.check = CHECK_TRICKY
            }
            list.forEachIndexed { index, piece ->
                val own = pieceBills[index]
                if (!HALF.containsMatchIn(piece) && !SKIP_BUY.containsMatchIn(piece) && !SPLIT.containsMatchIn(piece) && !PRICE_MOD.containsMatchIn(piece)) return@forEachIndexed
                val prev = pieceBills.subList(0, index).flatten()
                val next = pieceBills.subList(index + 1, pieceBills.size).flatten()
                val neighbor = prev.lastOrNull() ?: next.firstOrNull()
                if (HALF.containsMatchIn(piece) || SKIP_BUY.containsMatchIn(piece)) {
                    if (own.isNotEmpty()) {
                        markCheck(own)
                        if (HALF.containsMatchIn(piece) && own.size == 1 && BARE_SPLIT.matches(own[0].note) && neighbor != null) markCheck(listOf(neighbor))
                    } else if (neighbor != null) markCheck(listOf(neighbor))
                }
                if (SPLIT.containsMatchIn(piece)) {
                    if (own.isNotEmpty()) {
                        markCheck(own)
                        if (own.size == 1 && BARE_SPLIT.matches(own[0].note) && neighbor != null) markCheck(listOf(neighbor))
                    } else markCheck(prev.ifEmpty { next })
                }
                if (PRICE_MOD.containsMatchIn(piece)) {
                    markCheck((pieceBills.getOrNull(index - 1) ?: emptyList()) + own + (pieceBills.getOrNull(index + 1) ?: emptyList()))
                }
            }
            flush()
        }
        return parts
    }

    fun isQuery(text: String): Boolean =
        !NARRATIVE.containsMatchIn(text) && QUESTIONS.any { it.containsMatchIn(text) } && AmountParser.findAmounts(text).none { it.kind == "unit" }

    private fun readPeriod(text: String, todayDate: LocalDate): Triple<DateRange, DateRange?, String>? {
        val today = todayDate.toString()
        fun span(back: Long, end: Long = 0L) = DateRange(todayDate.minusDays(back).toString(), todayDate.minusDays(end).toString())
        val monday = (todayDate.dayOfWeek.value - 1).toLong()
        val thisMonth = DateRange(todayDate.withDayOfMonth(1).toString(), today)
        val lastMonthEnd = todayDate.withDayOfMonth(1).minusDays(1)
        val lastMonth = DateRange(lastMonthEnd.withDayOfMonth(1).toString(), lastMonthEnd.toString())
        val thisWeek = span(monday)
        val lastWeek = span(monday + 7, monday + 1)
        val thisYear = DateRange(todayDate.withDayOfYear(1).toString(), today)
        val lastYear = DateRange(LocalDate.of(todayDate.year - 1, 1, 1).toString(), LocalDate.of(todayDate.year - 1, 12, 31).toString())

        val fixed = listOf(
            Triple(Regex("今天|今日"), span(0), span(1, 1)),
            Triple(Regex("昨天|昨日"), span(1, 1), span(2, 2)),
            Triple(Regex("前天"), span(2, 2), span(3, 3)),
            Triple(Regex("本周|这周|这个?(?:星期|礼拜)"), thisWeek, lastWeek),
            Triple(Regex("上周|上个?(?:星期|礼拜)"), lastWeek, null),
            Triple(Regex("本月|这个?月|当月"), thisMonth, lastMonth),
            Triple(Regex("上个?月"), lastMonth, null),
            Triple(Regex("今年|全年"), thisYear, lastYear),
            Triple(Regex("去年"), lastYear, null),
        )
        val found = fixed.mapNotNull { (pat, range, prev) -> pat.find(text)?.let { Triple(it.value, range, prev) } }
        if (Regex("对比|比较|相比|比").containsMatchIn(text) && found.isNotEmpty()) {
            val current = found.firstOrNull { it.third != null }
                ?: fixed.firstOrNull { it.third == found[0].second }?.let { Triple(found[0].first, it.second, it.third) }
            if (current != null) return Triple(current.second, current.third, found.joinToString("") { it.first })
        }
        if (found.isNotEmpty()) return Triple(found[0].second, found[0].third, found[0].first)

        val recent = Regex("(?:最近|近|过去)\\s*(\\d+|[一二两三四五六七八九十]+)?\\s*个?(天|日|周|星期|礼拜|月)").find(text)
        if (recent != null) {
            val count = recent.groupValues[1].takeIf { it.isNotEmpty() }?.let { AmountParser.parseChineseNumber(it)?.toLong() } ?: 1L
            return if (recent.groupValues[2] == "月") {
                Triple(DateRange(todayDate.minusMonths(count).plusDays(1).toString(), today), null, recent.value)
            } else {
                val days = maxOf(1L, count * if (recent.groupValues[2] in setOf("天", "日")) 1L else 7L) - 1L
                Triple(span(days), null, recent.value)
            }
        }
        val named = Regex("(\\d{1,2}|[一二三四五六七八九十]{1,2})月(?:(\\d{1,2})[日号])?").find(text)
        if (named != null) {
            val m = AmountParser.parseChineseNumber(named.groupValues[1])?.toInt() ?: 0
            if (m in 1..12) {
                val y = if (m > todayDate.monthValue) todayDate.year - 1 else todayDate.year
                if (named.groupValues[2].isNotEmpty()) {
                    val d = runCatching { LocalDate.of(y, m, named.groupValues[2].toInt()) }.getOrNull() ?: return null
                    return Triple(DateRange(d.toString(), d.toString()), null, named.value)
                }
                val start = LocalDate.of(y, m, 1)
                val end = start.plusMonths(1).minusDays(1)
                val clampedEnd = if (end.isAfter(todayDate)) todayDate else end
                val prevStart = start.minusMonths(1)
                val prevEnd = start.minusDays(1)
                return Triple(DateRange(start.toString(), clampedEnd.toString()), DateRange(prevStart.toString(), prevEnd.toString()), named.value)
            }
        }
        return null
    }

    fun readQuery(input: String, todayDate: LocalDate = LocalDate.now(), context: NLPContext = NLPContext()): Triple<QueryDSL, String?, String?> {
        val period = readPeriod(input, todayDate)
        val dateRange = period?.first ?: DateRange(todayDate.withDayOfMonth(1).toString(), todayDate.toString())
        val aggregation = when {
            Regex("几笔|多少笔|笔数").containsMatchIn(input) -> "count"
            Regex("平均|每[天日笔]").containsMatchIn(input) -> "avg"
            Regex("对比|比较|相比|比(?:上|去|昨)").containsMatchIn(input) -> "compare"
            else -> "sum"
        }
        val baseFlow = when {
            Regex("结余").containsMatchIn(input) -> "net"
            Regex("收入|进账|赚").containsMatchIn(input) -> "income"
            Regex("转账|提现").containsMatchIn(input) -> "transfer"
            else -> "expense"
        }
        val byCategory = baseFlow == "income" || baseFlow == "expense"
        val words = input.replace(period?.third ?: "", "")
        val askIdx = Regex("多少|几块|几笔").find(words)?.range?.first ?: -1
        val dirRegex = Regex("(收入|进账|赚)|(支出|花费|开销|开支|消费|花销|红包.{0,3}发了|发了.{0,4}红包)|(收(?:了|到)?(?=多少|几块|几笔))|([花付用](?:了|掉|出去)?(?=(?:一共|总共|合计|大概)?(?:多少|几块|几笔)))")
        val hits = dirRegex.findAll(words).toList()
        val closest = (if (askIdx >= 0) hits.filter { it.range.first < askIdx }.lastOrNull() else hits.lastOrNull()) ?: hits.firstOrNull()
        val direction = when {
            closest != null -> if (closest.groupValues[1].isNotEmpty() || closest.groupValues[3].isNotEmpty()) CategoryFlow.INCOME else CategoryFlow.EXPENSE
            else -> FlowParser.inferFlow(words)
        }
        val custom = if (byCategory) CategoryParser.customCategory(words, direction, context, history = true) else null
        val rest = if (custom != null) input.replace(custom.second, "") else input
        val accounts = AccountParser.findAccounts(rest, context.accounts).map { it.name }.distinct()
        val topic = rest.replace(period?.third ?: "", "").replace(Regex(AccountParser.accountPattern(context.accounts)), "")
        val selected = if (byCategory) (direction?.wireName() ?: custom?.first?.wireName() ?: baseFlow) else baseFlow
        val selectedFlow = if (selected == "income") CategoryFlow.INCOME else if (selected == "expense") CategoryFlow.EXPENSE else null
        val category = custom?.second ?: selectedFlow?.let { CategoryParser.matchCategory(topic, it, context, history = true) }
        val compareRange = if (aggregation == "compare") {
            period?.second ?: run {
                val start = LocalDate.parse(dateRange.from)
                val len = ChronoUnit.DAYS.between(start, LocalDate.parse(dateRange.to)) + 1
                DateRange(start.minusDays(len).toString(), start.minusDays(1).toString())
            }
        } else null
        val query = QueryDSL(
            dateRange = dateRange,
            flow = selected,
            categoryNames = category?.let { listOf(it) },
            accountNames = accounts.ifEmpty { null },
            worthyOnly = if (Regex("值得|高光").containsMatchIn(input)) true else null,
            aggregation = aggregation,
            perDay = if (aggregation == "avg" && Regex("每[天日]").containsMatchIn(input)) true else null,
            compareRange = compareRange,
        )
        val check = if (direction == null && custom?.first == CategoryFlow.INCOME) CategoryParser.CHECK_INCOME else null
        return Triple(query, null, check)
    }

    private fun extractTags(text: String): List<String> {
        val clause = MoodParser.withoutNegated(text)
        val tags = mutableListOf<String>()
        if (Regex("朋友(?!圈)|同学|家人").containsMatchIn(clause)) tags.add("人与人")
        if (Regex("学习|课程|考试|读书").containsMatchIn(clause)) tags.add("成长")
        if (Regex("旅行|出发|看海|日落").containsMatchIn(clause)) tags.add("远方")
        if (Regex("值得|开心|感动|高光|难忘").containsMatchIn(clause)) tags.add("值得")
        return tags.distinct()
    }

    fun parseNaturalLanguage(input: String, options: NLPContext = NLPContext()): ParseResult {
        val rawText = input.trim()
        if (rawText.isEmpty()) {
            return ParseResult(kind = "entry", source = "local", rawText = rawText, hint = "写下金额或一句今天发生的事")
        }
        val whole = AmountParser.normalizeText(rawText)
        val baseDateStr = options.date ?: DateUtils.todayIso()
        val todayStr = DateUtils.todayIso()
        if (isQuery(whole)) {
            val baseLocal = runCatching { LocalDate.parse(baseDateStr) }.getOrDefault(LocalDate.now())
            val (query, missed, check) = readQuery(whole, baseLocal, options)
            val notices = when {
                missed != null -> listOf("「$missed」没认出来，下面没有按它筛选")
                check != null -> listOf(check)
                else -> null
            }
            return ParseResult(kind = "query", source = "local", rawText = rawText, query = query, notices = notices)
        }

        val dateReading = DateParser.readDate(whole, baseDateStr, todayStr)
        val ctx = options.copy(date = dateReading.date)
        val txs = mutableListOf<TransactionDraft>()
        val journals = mutableListOf<JournalDraft>()
        val notices = mutableListOf<String>()
        dateReading.notice?.let(notices::add)
        val partIndexes = IdentityHashMap<SplitPart.MoneyPart, Int>()
        val time = ctx.time ?: DateUtils.nowTimeHm()

        for (part in splitParts(dateReading.text, ctx.accounts)) {
            when (part) {
                is SplitPart.MoneyPart -> {
                    partIndexes[part] = txs.size
                    val inferred = FlowParser.inferFlow(part.text)
                    val custom = CategoryParser.customCategory(part.text, inferred, ctx)
                    val catFlow = inferred ?: custom?.first ?: CategoryFlow.EXPENSE
                    val catName = custom?.second ?: CategoryParser.matchCategory(part.text, catFlow, ctx)
                        ?: if (catFlow == CategoryFlow.INCOME) "其他收入" else "其他"
                    var draft = TransactionDraft(
                        id = "tx-${UUID.randomUUID()}",
                        date = ctx.date ?: todayStr,
                        time = time,
                        type = if (catFlow == CategoryFlow.INCOME) FlowType.INCOME else FlowType.EXPENSE,
                        amountCents = part.cents,
                        category = catName,
                        account = part.account ?: AccountParser.defaultAccount(ctx.accounts),
                        note = part.note.ifEmpty { if (catFlow == CategoryFlow.INCOME) "收入" else "日常消费" },
                        tags = extractTags(part.text),
                        worthy = part.worthy,
                        check = if (inferred == null && catFlow == CategoryFlow.INCOME) CategoryParser.CHECK_INCOME else part.check,
                        amountOptions = part.amountOptions,
                    )
                    val transfer = FlowParser.readTransfer(part.text, ctx.accounts)
                    if (transfer != null) {
                        draft = draft.copy(
                            type = FlowType.TRANSFER,
                            category = "内部转账",
                            account = transfer.from,
                            targetAccount = transfer.to,
                            note = part.note.ifEmpty { "账户间转账" },
                            tags = listOf("账户整理"),
                            worthy = false,
                            check = draft.check ?: if (transfer.sure) null else "没说清从哪个账户转到哪个",
                        )
                    }
                    txs.add(draft)
                }
                is SplitPart.NotePart -> {
                    part.pendingNotice?.let(notices::add)
                    val linked = part.after?.let { partIndexes[it] }
                    if (linked != null && txs[linked].linkedJournalIndex == null) {
                        txs[linked] = txs[linked].copy(linkedJournalIndex = journals.size)
                    }
                    journals.add(narrativeDraft(part.text, ctx.date ?: todayStr, if (linked != null) listOf(linked) else emptyList()))
                }
            }
        }
        if (txs.isEmpty() && journals.isEmpty()) {
            journals.add(narrativeDraft(dateReading.text, ctx.date ?: todayStr, emptyList()))
        }
        val hint = when {
            txs.any { it.check != null } -> "有金额拿不准，入账前请核对"
            txs.isNotEmpty() && journals.isNotEmpty() -> "已拆成 ${txs.size} 笔账和 ${journals.size} 条记事"
            txs.isNotEmpty() -> "金额已识别，确认后才会写入账本"
            else -> "这段话会作为一条记事保存"
        }
        return ParseResult(
            kind = "entry",
            source = "local",
            rawText = rawText,
            transactions = txs,
            journals = journals,
            hint = hint,
            notices = notices.takeIf { it.isNotEmpty() },
        )
    }

    private fun narrativeDraft(text: String, date: String, linkedTxIndexes: List<Int>): JournalDraft {
        val clean = text.replace(Regex("^(?:今天|刚刚|刚才)(?!的)[\\s，,]*"), "").ifEmpty { text }
        return JournalDraft(
            id = "journal-${UUID.randomUUID()}",
            date = date,
            title = if (clean.length > 18) "${clean.take(18)}…" else clean,
            body = clean,
            mood = MoodParser.readMood(clean),
            tags = extractTags(clean),
            highlight = MoodParser.isHighlight(clean),
            linkedTransactionIndexes = linkedTxIndexes,
        )
    }

    fun queryTransactions(
        transactions: List<Transaction>,
        categoriesById: Map<String, String>,
        accountsById: Map<String, String>,
        query: QueryDSL,
    ): QueryResult {
        fun filterRange(range: DateRange): List<Transaction> = transactions.filter { tx ->
            if (tx.isDeleted) return@filter false
            if (tx.date < range.from || tx.date > range.to) return@filter false
            if (query.flow != "net" && tx.type.wireName() != query.flow) return@filter false
            if (query.worthyOnly == true && !tx.worthy) return@filter false
            if (!query.categoryNames.isNullOrEmpty()) {
                val catName = categoriesById[tx.categoryId]?.trim() ?: ""
                if (catName !in query.categoryNames) return@filter false
            }
            if (!query.accountNames.isNullOrEmpty()) {
                val accName = accountsById[tx.accountId]?.trim() ?: ""
                if (accName !in query.accountNames) return@filter false
            }
            true
        }

        fun sumOf(list: List<Transaction>): Long = list.sumOf { tx ->
            when {
                query.flow == "net" && tx.type == FlowType.INCOME -> tx.amountCents
                query.flow == "net" && tx.type == FlowType.EXPENSE -> -tx.amountCents
                query.flow == "net" -> 0L
                else -> tx.amountCents
            }
        }

        val matches = filterRange(query.dateRange)
        val total = sumOf(matches)
        val divisor = if (query.perDay == true) {
            val from = LocalDate.parse(query.dateRange.from)
            val to = LocalDate.parse(query.dateRange.to)
            maxOf(1L, ChronoUnit.DAYS.between(from, to) + 1L)
        } else {
            maxOf(1, matches.size).toLong()
        }
        val avg = if (matches.isEmpty() && query.perDay != true) 0L else (total.toDouble() / divisor).roundToLong()
        val compareTotal = query.compareRange?.let { sumOf(filterRange(it)) }
        return QueryResult(
            totalCents = total,
            count = matches.size,
            averageCents = avg,
            compareTotalCents = compareTotal,
            deltaCents = compareTotal?.let { total - it },
            matches = matches,
        )
    }

    private class IdentityHashMap<K, V> : java.util.IdentityHashMap<K, V>()
}
