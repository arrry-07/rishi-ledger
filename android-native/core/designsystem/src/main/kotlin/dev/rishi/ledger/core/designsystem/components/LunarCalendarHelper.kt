package dev.rishi.ledger.core.designsystem.components

import android.icu.util.ChineseCalendar
import android.icu.util.TimeZone as IcuTimeZone
import dev.rishi.ledger.core.model.DateUtils
import dev.rishi.ledger.core.model.SolarTermsAndQuotes
import java.util.Calendar
import java.util.TimeZone

/**
 * 离线农历与 24 节气助手（基于 Android API 26+ 内置 ICU ChineseCalendar，零联网零外部库）。
 */
object LunarCalendarHelper {
    private val digits = charArrayOf('一', '二', '三', '四', '五', '六', '七', '八', '九', '十')
    private val months = arrayOf("正", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二")

    private fun lunarDayText(day: Int): String = when {
        day in 1..10 -> "初${digits[day - 1]}"
        day in 11..19 -> "十${digits[day - 11]}"
        day == 20 -> "二十"
        day in 21..29 -> "廿${digits[day - 21]}"
        day == 30 -> "三十"
        else -> ""
    }

    /**
     * 返回 Pair(农历文案如 "农历十一月廿一", 可选节气如 "冬至")。
     */
    fun lunarAndTerm(isoDate: String): Pair<String, String?> {
        val term = SolarTermsAndQuotes.solarTerm(isoDate)
        val localDate = DateUtils.toLocalDate(isoDate) ?: return "" to term
        val lunar = runCatching {
            val tz = TimeZone.getTimeZone("Asia/Shanghai")
            val icuTz = IcuTimeZone.getTimeZone("Asia/Shanghai")
            val greg = Calendar.getInstance(tz).apply {
                clear()
                set(localDate.year, localDate.monthValue - 1, localDate.dayOfMonth, 12, 0, 0)
            }
            val cc = ChineseCalendar(icuTz).apply { timeInMillis = greg.timeInMillis }
            val isLeap = cc.get(ChineseCalendar.IS_LEAP_MONTH) == 1
            val m = cc.get(ChineseCalendar.MONTH) // 0..11
            val d = cc.get(ChineseCalendar.DAY_OF_MONTH) // 1..30
            val mName = months.getOrNull(m) ?: return@runCatching ""
            val dName = lunarDayText(d)
            if (dName.isEmpty()) "" else "农历${if (isLeap) "闰" else ""}${mName}月$dName"
        }.getOrDefault("")
        return lunar to term
    }

    val MOOD_LABELS = listOf("低落", "略累", "平静", "不错", "充实")

    fun moodLabel(mood: Int): String? = MOOD_LABELS.getOrNull(mood - 1)

    fun moodPhaseFromText(text: String?): Int = when (text?.trim()) {
        "低落", "焦虑" -> 1
        "累", "略累" -> 2
        "平静" -> 3
        "不错", "开心" -> 4
        "充实" -> 5
        else -> 0
    }
}
