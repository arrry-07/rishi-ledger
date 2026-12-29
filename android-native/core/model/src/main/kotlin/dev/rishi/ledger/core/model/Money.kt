package dev.rishi.ledger.core.model

import java.math.BigDecimal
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
