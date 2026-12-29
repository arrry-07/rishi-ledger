package dev.rishi.ledger.core.parser

import dev.rishi.ledger.core.model.Money
import java.time.LocalDate
import java.time.temporal.ChronoUnit

data class AmountHit(
    val start: Int,
    val end: Int,
    val cents: Long,
    val kind: String, // "unit" | "bare" | "unsure"
    val discount: Boolean = false,
)

object AmountParser {
    private val DIGITS = mapOf(
        '零' to 0, '〇' to 0, '一' to 1, '二' to 2, '两' to 2,
        '三' to 3, '四' to 4, '五' to 5, '六' to 6, '七' to 7, '八' to 8, '九' to 9,
    )
    private val UNITS = mapOf('十' to 10, '百' to 100, '千' to 1000, '万' to 10000)
    private const val CD = "零〇一二两三四五六七八九"
    private const val CN = "${CD}十百千万"

    private val FULLWIDTH = Regex("[０-９Ａ-Ｚａ-ｚ．％]")
    private val THOUSAND_COMMA = Regex("(^|[^\\d.])(\\d{1,3}(?:,\\d{3})+)(?!\\d)")
    private val THOUSAND_CN_COMMA = Regex("(^|[^\\d.])(\\d{1,3}(?:，\\d{3})+)(?=\\s*[元块])")

    private val COUNTER = Regex(
        "^\\s*(?:" + listOf(
            "小时", "分钟", "公里", "厘米", "毫米", "千米", "公斤", "千克", "毫升", "单词", "世纪", "学分", "星期", "礼拜",
            "点(?!外卖|餐|单)", "分(?!期|享|给)", "天(?!猫|津)", "月(?!卡|票|饼)", "日(?!用|常|料)", "周(?!末|边)", "米(?!饭|线|粉)", "度(?!假)", "本(?!来|月|周|子)", "人(?!参|民)",
            "只(?!有|是|花|要|能)", "双(?!十)", "包(?!子|装|邮|月|车|间)", "盒(?!饭|马)", "支(?!付|出|持)", "楼(?!下|上)", "门(?!口|票)", "节(?!日|省)", "道(?!具)", "首(?!饰|付|先)", "部(?!分|门)", "台(?!灯)",
            "排(?!骨)", "场(?!地)", "回(?!家|来|去|学|宿|校|到|寝)", "班(?!长)", "晚(?!饭|餐|上|安)", "夜(?!宵)", "代(?!购|付|买|驾)", "期(?!末|中|待)", "行(?!李)", "星(?!巴)", "套(?!餐|装)", "项(?!链)", "口(?!红|罩|香)",
            "手(?!机|表|套|办|工|续)", "路(?!上|边|过)", "平(?!时|安)", "头(?!发|盔)", "对(?!象|了)",
            "[个次号年页里斤克吨升折杯件位条张瓶袋根把碗份顿趟站层岁届课题集章篇辆间室列步秒刻倍遍级组寸字词颗串箱桶罐种款段胎线区栋名群粒滴朵棵匹句声轮局关副卷枚片]"
        ).joinToString("|") + ")"
    )
    private val PIECE = Regex("^(?:面包|蛋糕|饼|橡皮|肉|糖|巧克力|布|手表|石头|木|肥皂|香皂|地|豆腐|屏|电池|硬盘|砖|披萨|西瓜|排骨|鸡)")
    private val LABEL_BEFORE = Regex("(?:第|单号|手机号|电话|号码|尾号|学号|编号|房间|密码|验证码|账号|考了?|得分|体重|身高|气温|温度|心率|血压|排名|名次|版本|步数|倒计时|还有|跑了?)\\s*(?:是|为|:|：)?\\s*[A-Za-z]*\\s*$")
    private val SPEND_BEFORE = Regex("(?:花了?|花费|付了?|赚了?|共|合计|总计|收到|收入|支出|消费|到账|充了?|充值|交了?|(?:给|转|还|发|借)(?:了|给)?我?|退了?|卖了?|中了|红包|人均|工资|奖金|生活费|价格|价钱|只要|垫付|提现|存了?|取了?|还了?)\\s*$")
    private val BALANCE_BEFORE = Regex("(?:还剩|剩下?|余额(?:是|还有)?)\\s*$")
    private val DISCOUNT_BEFORE = Regex("(?:满|减|立减|优惠了?|便宜了?|省了?)\\s*$")
    private val END_AFTER = Regex("^\\s*(?:$|[，,、。；;！!？?）)…~/]|(?:整|左右|吧|啊|了|呢)\\s*$|(?:和|跟|与|然后|再|又|还有|另外|以及|加上)|(?:用|刷)?(?:微信|支付宝|银行卡|现金|花呗|信用卡))")
    private val IDLE = Regex("^(?:旦|宵|素|气|年|件|神|老|首|月)")

    private val CLOCK = listOf(
        Regex("\\d{2,4}\\s*年"),
        Regex("\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}"),
        Regex("\\d{1,2}[:：]\\d{2}"),
        Regex("(?:\\d{1,2}|[$CN]{1,3})月(?:(?:\\d{1,2}|[$CN]{1,3})[日号])?(?:\\s*[到至~-]\\s*(?:\\d{1,2}月)?\\d{1,2}[日号])?"),
        Regex("(?:\\d{1,2}|[$CN]{1,3})点(?!外卖|餐|单|[$CN]+\\s*[元块万千])(?:半|钟|整|[一三]刻|(?:\\d{1,2}|[$CN]{1,3})分?(?![\\d.元块毛]))?"),
        Regex("(?:周|星期|礼拜)[一二三四五六日天1-7]"),
    )

    private val NUMBER = Regex("\\d+(?:\\.\\d+)?|[$CN]+点[$CD]+(?=\\s*[元块万千kK])|[$CN]+")
    private val SCALE_RE = Regex("^\\s*(万|千(?![米克瓦])|百|[kKwW](?![a-zA-Z]))")
    private val ABOUT_RE = Regex("^\\s*(?:多(?![喝吃睡点])|(?:来|几|余)(?=\\s*(?:元|块|$|[，,、。])))")
    private val PREFIX_CUR = Regex("(?:¥|RMB|人民币)\\s*$", RegexOption.IGNORE_CASE)
    private val YUAN_RE = Regex("^\\s*(元|圆|块钱|块|RMB|人民币)", RegexOption.IGNORE_CASE)
    private val MAO_RE = Regex("^\\s*[毛角](?![衣巾病孩笔毯线豆度形落色])(?:(\\d|[$CD])分?)?")
    private val TAIL_MAO = Regex("^\\s*(\\d|[$CD])\\s*[毛角](?:(\\d|[$CD])分?)?")
    private val TAIL_SHORT = Regex("^(\\d{1,2}|[$CD])(?![\\d.${CN}元块毛角])")
    private val TOGETHER_HAN = Regex("^(?![$CD])[\\u4e00-\\u9fff]")

    fun normalizeText(input: String): String {
        val half = FULLWIDTH.replace(input) { (it.value[0].code - 0xfee0).toChar().toString() }
            .replace('￥', '¥')
        val noComma = THOUSAND_COMMA.replace(half) { it.groupValues[1] + it.groupValues[2].replace(",", "") }
        return THOUSAND_CN_COMMA.replace(noComma) { it.groupValues[1] + it.groupValues[2].replace("，", "") }.trim()
    }

    fun parseChineseNumber(input: String): Double? {
        if (input.isEmpty()) return null
        if (Regex("^\\d+(?:\\.\\d+)?$").matches(input)) return input.toDoubleOrNull()
        val dotIdx = input.indexOf('点')
        if (dotIdx >= 0) {
            val whole = parseChineseNumber(input.substring(0, dotIdx)) ?: return null
            val decStr = input.substring(dotIdx + 1)
            if (decStr.isEmpty()) return null
            val tail = StringBuilder()
            for (ch in decStr) {
                val d = DIGITS[ch] ?: return null
                tail.append(d)
            }
            return "${whole.toLong()}.$tail".toDoubleOrNull()
        }
        if (input.all { it in DIGITS }) {
            return input.map { DIGITS[it]!! }.joinToString("").toDoubleOrNull()
        }
        var total = 0L
        var section = 0L
        var number = 0L
        var lastUnit = 1L
        for (ch in input) {
            val d = DIGITS[ch]
            if (d != null) {
                number = d.toLong()
                if (ch == '零' || ch == '〇') lastUnit = 1L
                continue
            }
            val unit = UNITS[ch]?.toLong() ?: return null
            if (unit == 10000L) {
                total += (if (section + number == 0L) 1L else section + number) * unit
                section = 0L
            } else {
                section += (if (number == 0L) 1L else number) * unit
            }
            number = 0L
            lastUnit = unit
        }
        val tail = number * if (lastUnit >= 100L) lastUnit / 10L else 1L
        return (total + section + tail).toDouble()
    }

    private fun readTail(after: String, scale: Int): Pair<Long, Int> {
        val mao = TAIL_MAO.find(after)
        if (mao != null) {
            val d1 = parseChineseNumber(mao.groupValues[1])?.toLong() ?: 0L
            val d2 = if (mao.groupValues[2].isNotEmpty()) parseChineseNumber(mao.groupValues[2])?.toLong() ?: 0L else 0L
            return (d1 * 10L + d2) to mao.value.length
        }
        val short = TAIL_SHORT.find(after) ?: return 0L to 0
        if (COUNTER.containsMatchIn(after.substring(short.value.length)) || scale != 1) return 0L to 0
        val digit = parseChineseNumber(short.groupValues[1])?.toLong() ?: 0L
        val mult = if (short.groupValues[1].length == 2) 1L else 10L
        return (digit * mult) to short.value.length
    }

    fun findAmounts(text: String): List<AmountHit> {
        val blocked = CLOCK.flatMap { pattern ->
            pattern.findAll(text).map { it.range.first to (it.range.last + 1) }.toList()
        }
        val hits = mutableListOf<AmountHit>()
        var cursor = 0
        for (match in NUMBER.findAll(text)) {
            val start = match.range.first
            if (start < cursor) continue
            var end = match.range.last + 1
            if (blocked.any { (from, to) -> start < to && end > from }) continue
            val before = text.substring(0, start)
            val raw = match.value
            val arabic = raw[0].isDigit()
            var value = parseChineseNumber(raw) ?: continue

            val scaled = if (arabic) SCALE_RE.find(text.substring(end)) else null
            if (scaled != null) {
                val factor = when (scaled.groupValues[1].lowercase()) {
                    "万", "w" -> 10000.0
                    "千", "k" -> 1000.0
                    "百" -> 100.0
                    else -> 1.0
                }
                value *= factor
                end += scaled.value.length
            }
            val about = ABOUT_RE.find(text.substring(end))
            if (about != null) end += about.value.length
            val after = text.substring(end)

            fun push(kind: String, cents: Long, from: Int = start, to: Int = end) {
                cursor = to
                if (cents > 0L) {
                    val effectiveKind = if (kind != "unsure" && (about != null || Regex("[几好]$").containsMatchIn(before) || BALANCE_BEFORE.containsMatchIn(before))) {
                        "unsure"
                    } else {
                        kind
                    }
                    hits.add(AmountHit(from, to, cents, effectiveKind, discount = DISCOUNT_BEFORE.containsMatchIn(before)))
                }
            }

            val prefix = PREFIX_CUR.find(before)
            if (prefix != null) {
                val unit = Regex("^\\s*(?:元|块钱?)").find(after)
                push("unit", Money.toCents(value), start - prefix.value.length, end + (unit?.value?.length ?: 0))
                continue
            }
            val yuan = YUAN_RE.find(after)
            if (yuan != null) {
                val rest = after.substring(yuan.value.length)
                val unitWord = yuan.groupValues[1]
                val together = unitWord == "块" && raw == "一" && TOGETHER_HAN.containsMatchIn(rest)
                if (together || (unitWord == "块" && PIECE.containsMatchIn(rest)) || (unitWord == "元" && IDLE.containsMatchIn(rest))) {
                    continue
                }
                val (tailCents, tailLen) = if (unitWord == "块钱") 0L to 0 else readTail(rest, if (about != null) 0 else 1)
                push("unit", Money.toCents(value) + tailCents, start, end + yuan.value.length + tailLen)
                continue
            }
            val mao = MAO_RE.find(after)
            if (mao != null) {
                val extra = if (mao.groupValues[1].isNotEmpty()) parseChineseNumber(mao.groupValues[1])?.toLong() ?: 0L else 0L
                push("unit", Money.toCents(value / 10.0) + extra, start, end + mao.value.length)
                continue
            }

            // No currency unit
            if (COUNTER.containsMatchIn(after) || Regex("^\\s*(?:[a-zA-Z%℃°]|[:：]\\d|[-~到至]\\s*\\d)").containsMatchIn(after)) continue
            if (scaled != null && (Regex("跑(?:了|步)?\\s*$").containsMatchIn(before) || Regex("^\\s*(?:屏|视频|电视|显示器)").containsMatchIn(after))) continue
            if (LABEL_BEFORE.containsMatchIn(before) || Regex("[\\d][.:：/-]$").containsMatchIn(before) || (Regex("月\\s*$").containsMatchIn(before) && value <= 31)) continue
            val letters = Regex("([A-Za-z]+)(\\s?)$").find(before)
            if (letters != null && !Regex("^(?:AA|KFC|KTV)$", RegexOption.IGNORE_CASE).matches(letters.groupValues[1]) && letters.groupValues[2].isEmpty()) continue
            if (arabic && raw.length >= 8) continue
            val triggered = SPEND_BEFORE.containsMatchIn(before)
            val ended = END_AFTER.containsMatchIn(after) || Regex("^\\s+[^\\d，,。]{1,8}\\d").containsMatchIn(after)
            if (!arabic) {
                if (!Regex("[十百千万]").containsMatchIn(raw) || Regex("^[百千万]").containsMatchIn(raw) || raw.length < 2 || Regex("[之初]$").containsMatchIn(before)) continue
                if (!triggered && !ended && raw.startsWith("十")) continue
            }
            val sequel = !raw.contains('.') && value <= 12 && Regex("(?:[看读][了完过]|追[了完到])\\s*[^，,。；;\\s][^，,。；;]*$").containsMatchIn(before)
            val score = value <= 150 && Regex("(?:高数|线代|大学物理|语文|数学|英语|物理|化学|生物|历史|政治|地理|成绩)\\s*[:：]?\\s*$").containsMatchIn(before) &&
                !Regex("买|交|报|补|花|充|付|消费|开销").containsMatchIn(before)
            val kind = if ((triggered || (ended && !sequel && !score)) && (letters == null || letters.groupValues[2].isEmpty())) "bare" else "unsure"
            push(kind, Money.toCents(value))
        }
        return hits
    }
}

data class DateReading(val date: String, val text: String, val notice: String? = null)

object DateParser {
    private const val CN = "[一二三四五六七八九十]{1,3}"
    private val PATTERN = Regex(
        "大前天|前天|前晚|昨天|昨日|昨晚|昨夜|今天|今日|今早|今晚|(?:\\d{1,2}|[一二两三四五六七八九])天前|(?:上上|上|这|本)个?(?:周|星期|礼拜)[一二三四五六日天1-7]|(?:(\\d{4})年)?(\\d{1,2}|$CN)月(\\d{1,2}|$CN)(?:[日号]|(?=[^\\d.日号元块毛到至~-]))(?!\\s*[到至~-]\\s*\\d)"
    )

    private fun resolve(match: MatchResult, base: String, latest: String): String? {
        val word = match.value
        val baseDate = LocalDate.parse(base)
        val latestDate = LocalDate.parse(latest)
        val mStr = match.groupValues.getOrNull(2).orEmpty()
        if (mStr.isNotEmpty()) {
            val month = AmountParser.parseChineseNumber(mStr)?.toInt() ?: return null
            val day = AmountParser.parseChineseNumber(match.groupValues[3])?.toInt() ?: return null
            fun at(year: Int): LocalDate? = runCatching { LocalDate.of(year, month, day) }.getOrNull()
            val yStr = match.groupValues.getOrNull(1).orEmpty()
            if (yStr.isNotEmpty()) return at(yStr.toInt())?.toString()
            val year = latestDate.year
            val own = at(year) ?: return null
            return if (own.isAfter(latestDate) && ChronoUnit.DAYS.between(latestDate, own) > 180) {
                at(year - 1)?.toString()
            } else {
                own.toString()
            }
        }
        val week = Regex("^(上上|上|这|本).*([一二三四五六日天1-7])$").find(word)
        if (week != null) {
            val dayChar = week.groupValues[2]
            val target = if (dayChar in "日天7") 6 else ((dayChar.toIntOrNull() ?: AmountParser.parseChineseNumber(dayChar)?.toInt() ?: 1) - 1)
            val monday = baseDate.dayOfWeek.value - 1
            val back = when (week.groupValues[1]) {
                "上上" -> 14L
                "上" -> 7L
                else -> 0L
            }
            return baseDate.plusDays(target - monday - back).toString()
        }
        val ago = Regex("^(.+)天前$").find(word)
        if (ago != null) {
            val n = AmountParser.parseChineseNumber(ago.groupValues[1])?.toLong() ?: 0L
            return baseDate.minusDays(n).toString()
        }
        val delta = when {
            word.startsWith("大前") -> -3L
            word.startsWith("前") -> -2L
            word.startsWith("昨") -> -1L
            else -> 0L
        }
        return baseDate.plusDays(delta).toString()
    }

    fun readDate(text: String, base: String, today: String): DateReading {
        val latest = if (today > base) today else base
        data class Found(val word: String, val index: Int, val date: String)
        val found = PATTERN.findAll(text).mapNotNull { m ->
            val start = m.range.first
            val end = m.range.last + 1
            if (end < text.length && text[end] == '的') return@mapNotNull null
            if (start > 0 && text[start - 1] == '比') return@mapNotNull null
            val resolved = resolve(m, base, latest) ?: return@mapNotNull null
            if (resolved > latest) return@mapNotNull null
            Found(m.value, start, resolved)
        }.toList()
        if (found.isEmpty()) return DateReading(base, text)
        val chosen = found.first().date
        val other = found.firstOrNull { it.date != chosen }
        val rest = StringBuilder()
        var cursor = 0
        for (item in found.filter { it.date == chosen }) {
            val end = item.index + item.word.length
            if (end < text.length && text[end] == '是') continue
            rest.append(text, cursor, item.index)
            cursor = end
        }
        rest.append(text, cursor, text.length)
        val notice = other?.let {
            "这段话里有「${found.first().word}」和「${it.word}」两个日期，一次只能记一天，先都记到${chosen.substring(5, 7).toInt()}月${chosen.substring(8, 10).toInt()}日。另一天的请分开写。"
        }
        return DateReading(chosen, rest.toString().trim().ifEmpty { text }, notice)
    }
}
