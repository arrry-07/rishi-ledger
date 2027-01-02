package dev.rishi.ledger.core.model

import java.math.BigDecimal
import java.math.BigInteger
import java.math.RoundingMode
import kotlin.math.abs

data class DualWeightMoney(
    val sign: String,
    val currency: String,
    val integerPart: String,
    val fractionPart: String,
)

object Money {
    fun toCents(yuan: Double): Long {
        if (!yuan.isFinite()) return 0L
        val cents = BigDecimal.valueOf(yuan)
            .multiply(BigDecimal(100))
            .setScale(0, RoundingMode.HALF_UP)
            .longValueExact()
        return ProtocolConstants.clampSafeCents(cents)
    }

    fun parseToCents(raw: String): Long? {
        val cleaned = raw.trim().replace(",", "").replace("¥", "").replace("￥", "")
        if (cleaned.isEmpty()) return null
        return try {
            val bd = BigDecimal(cleaned)
            val cents = bd.multiply(BigDecimal(100)).setScale(0, RoundingMode.HALF_UP).longValueExact()
            if (ProtocolConstants.isSafeJsInt(cents)) cents else null
        } catch (_: Exception) {
            null
        }
    }

    private val MAX_SAFE_BI = BigInteger.valueOf(ProtocolConstants.JS_MAX_SAFE_INTEGER)
    private val MIN_SAFE_BI = MAX_SAFE_BI.negate()

    fun clampSafeBigInt(value: BigInteger): Long = when {
        value > MAX_SAFE_BI -> ProtocolConstants.JS_MAX_SAFE_INTEGER
        value < MIN_SAFE_BI -> -ProtocolConstants.JS_MAX_SAFE_INTEGER
        else -> value.toLong()
    }

    /** 精确中间值求和（不提前钳制，供净结余/存款变化量/占比计算使用）。 */
    fun exactSumCents(values: Iterable<Long>): BigInteger {
        var acc = BigInteger.ZERO
        for (v in values) acc = acc.add(BigInteger.valueOf(v))
        return acc
    }

    /** 溢出安全整数分加法，始终钳制在 JS 安全整数范围内。 */
    fun safeAddCents(a: Long, b: Long): Long = clampSafeBigInt(BigInteger.valueOf(a).add(BigInteger.valueOf(b)))

    /** 溢出安全整数分减法，始终钳制在 JS 安全整数范围内。 */
    fun safeSubCents(a: Long, b: Long): Long = clampSafeBigInt(BigInteger.valueOf(a).subtract(BigInteger.valueOf(b)))

    /** 溢出安全整数分求和（1025+ 笔 MAX_SAFE_INTEGER 也不会溢出变负）。 */
    fun safeSumCents(values: Iterable<Long>): Long = clampSafeBigInt(exactSumCents(values))

    /** 精确整分比例阈值比较（spent / budget >= numerator / denominator），采用 BigInteger 交叉乘法杜绝 Float 大额舍入误判。 */
    fun isAtLeastRatio(spentCents: Long, budgetCents: Long, numerator: Long, denominator: Long): Boolean {
        if (spentCents <= 0L || budgetCents <= 0L || numerator <= 0L || denominator <= 0L) return false
        return BigInteger.valueOf(spentCents).multiply(BigInteger.valueOf(denominator)) >=
            BigInteger.valueOf(budgetCents).multiply(BigInteger.valueOf(numerator))
    }

    /**
     * 三栏汇总看板连续单调自适应字号（单位 sp）：
     * 确保等效渲染字号 `sp * fontScale` 在 `0.85x–1.35x`（含 115% 标准档）全程单调非减，同时按字符长度平滑封顶防撞线溢出。
     */
    fun boardMetricFontSizeSp(cents: Long, showPlusSign: Boolean, fontScale: Float): Float {
        val parts = formatDualWeight(cents, showPlusSign = showPlusSign)
        val formattedLen = parts.sign.length + parts.currency.length + parts.integerPart.length + parts.fractionPart.length
        val (baseSp, maxEffectiveDp) = when {
            formattedLen >= 12 -> 13.0f to 14.6f
            formattedLen >= 11 -> 14.0f to 15.4f
            formattedLen >= 9 -> 15.0f to 16.6f
            else -> 15.0f to 18.0f
        }
        val safeScale = fontScale.coerceIn(0.85f, 1.35f)
        val cappedSp = if (safeScale > 1f) minOf(baseSp, maxEffectiveDp / safeScale) else baseSp
        return cappedSp.coerceAtLeast(10.5f)
    }

    private val STRICT_BUDGET_REGEX = Regex("""^(?:[¥￥]\s*)?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$""")

    /** 预算输入严格校验（拒绝 -0.001、1,2、1¥2、三位小数或负号，避免非法值四舍五入为 0 误清预算）。 */
    fun parseBudgetInputToCents(raw: String): Long? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty() || !STRICT_BUDGET_REGEX.matches(trimmed)) return null
        val cleaned = trimmed.replace(",", "").replace("¥", "").replace("￥", "").trim()
        return try {
            val bd = BigDecimal(cleaned)
            if (bd < BigDecimal.ZERO) return null
            val cents = bd.multiply(BigDecimal(100)).setScale(0, RoundingMode.UNNECESSARY).longValueExact()
            if (ProtocolConstants.isSafeJsInt(cents)) cents else null
        } catch (_: Exception) {
            null
        }
    }

    /** 预算/金额输入框精确小数回填（保留分位，避免 12345 分截断成 123 或 99 分变 0）。 */
    fun formatEditableYuan(cents: Long): String {
        val safe = ProtocolConstants.clampSafeCents(cents)
        val negative = safe < 0L
        val absCents = abs(safe)
        val yuan = absCents / 100L
        val fen = absCents % 100L
        val body = when {
            fen == 0L -> yuan.toString()
            fen % 10L == 0L -> "$yuan.${fen / 10L}"
            else -> "$yuan.${fen.toString().padStart(2, '0')}"
        }
        return if (negative && absCents > 0L) "-$body" else body
    }

    fun formatDualWeight(
        cents: Long,
        showPlusSign: Boolean = false,
        showCurrency: Boolean = true,
    ): DualWeightMoney {
        val negative = cents < 0L
        val absCents = if (cents == Long.MIN_VALUE) Long.MAX_VALUE else abs(cents)
        val yuan = absCents / 100L
        val fen = absCents % 100L
        val formattedInt = formatThousands(yuan)
        val frac = "." + fen.toString().padStart(2, '0')
        val sign = when {
            negative -> "-"
            showPlusSign && cents > 0L -> "+"
            else -> ""
        }
        return DualWeightMoney(
            sign = sign,
            currency = if (showCurrency) "¥" else "",
            integerPart = formattedInt,
            fractionPart = frac,
        )
    }

    fun formatPlain(cents: Long, showCurrency: Boolean = true): String {
        val parts = formatDualWeight(cents, showPlusSign = false, showCurrency = showCurrency)
        return "${parts.sign}${parts.currency}${parts.integerPart}${parts.fractionPart}"
    }

    fun formatSigned(cents: Long, flow: FlowType): String {
        val absVal = abs(cents)
        val parts = formatDualWeight(absVal, showPlusSign = false, showCurrency = true)
        val prefix = when (flow) {
            FlowType.INCOME -> "+"
            FlowType.EXPENSE -> "-"
            FlowType.TRANSFER -> ""
        }
        return "$prefix${parts.currency}${parts.integerPart}${parts.fractionPart}"
    }

    private fun formatThousands(value: Long): String {
        val raw = value.toString()
        if (raw.length <= 3) return raw
        val sb = StringBuilder(raw.length + raw.length / 3)
        val mod = raw.length % 3
        for (i in raw.indices) {
            if (i > 0 && (i - mod) % 3 == 0) sb.append(',')
            sb.append(raw[i])
        }
        return sb.toString()
    }
}
