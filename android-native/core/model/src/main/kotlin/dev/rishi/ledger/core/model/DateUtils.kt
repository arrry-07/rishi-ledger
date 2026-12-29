package dev.rishi.ledger.core.model

import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.YearMonth
import java.time.ZoneId
import java.time.format.DateTimeFormatter

object DateUtils {
    private val isoDateFormatter: DateTimeFormatter = DateTimeFormatter.ISO_LOCAL_DATE
    private val hmFormatter: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")

    fun todayIso(zoneId: ZoneId = ZoneId.systemDefault()): String =
        LocalDate.now(zoneId).format(isoDateFormatter)

    fun nowTimeHm(zoneId: ZoneId = ZoneId.systemDefault()): String =
        LocalTime.now(zoneId).format(hmFormatter)

    fun toLocalDate(iso: String): LocalDate? = runCatching { LocalDate.parse(iso, isoDateFormatter) }.getOrNull()

    fun isValidIsoDate(iso: String): Boolean = toLocalDate(iso) != null

    fun addDays(iso: String, delta: Long): String {
        val parsed = toLocalDate(iso) ?: return iso
        return parsed.plusDays(delta).format(isoDateFormatter)
    }

    fun daysInMonth(yearMonth: String): Int {
        val ym = runCatching { YearMonth.parse(yearMonth) }.getOrNull() ?: return 30
        return ym.lengthOfMonth()
    }

    fun yearMonthOf(iso: String): String = iso.take(7)

    fun shiftMonth(yearMonth: String, deltaMonths: Long): String {
        val ym = runCatching { YearMonth.parse(yearMonth) }.getOrNull() ?: YearMonth.now()
        return ym.plusMonths(deltaMonths).toString()
    }

    fun isoWeekday(iso: String): Int {
        val parsed = toLocalDate(iso) ?: return 1
        return parsed.dayOfWeek.value // 1=Mon..7=Sun
    }

    fun epochMsToLocalDate(epochMs: Long, zoneId: ZoneId = ZoneId.systemDefault()): String =
        Instant.ofEpochMilli(epochMs).atZone(zoneId).toLocalDate().format(isoDateFormatter)

    fun epochMsToLocalTimeHm(epochMs: Long, zoneId: ZoneId = ZoneId.systemDefault()): String =
        Instant.ofEpochMilli(epochMs).atZone(zoneId).toLocalTime().format(hmFormatter)

    fun formatChineseMonthDay(iso: String): String {
        val d = toLocalDate(iso) ?: return iso
        val week = when (d.dayOfWeek.value) {
            1 -> "周一"
            2 -> "周二"
            3 -> "周三"
            4 -> "周四"
            5 -> "周五"
            6 -> "周六"
            else -> "周日"
        }
        return "${d.monthValue}月${d.dayOfMonth}日 · $week"
    }

    fun formatChineseYearMonth(yearMonth: String): String {
        val ym = runCatching { YearMonth.parse(yearMonth) }.getOrNull() ?: return yearMonth
        return "${ym.year}年${ym.monthValue}月"
    }
}
