package dev.rishi.ledger.core.designsystem

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import dev.rishi.ledger.core.designsystem.theme.AlabasterColors
import dev.rishi.ledger.core.designsystem.theme.CarbonColors
import dev.rishi.ledger.core.designsystem.theme.CharcoalColors
import dev.rishi.ledger.core.designsystem.theme.ObsidianColors
import dev.rishi.ledger.core.designsystem.theme.PaperColors
import dev.rishi.ledger.core.designsystem.theme.PorcelainColors
import dev.rishi.ledger.core.designsystem.theme.RishiColorTokens
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

/**
 * 纯 JVM 回归单测：验证 v4「霜瓷松曜」双主题别名兼容、历史 6 枚分类标识兼容，
 * 以及包含透明渐变/半透底栏/分类洗色最终合成背景在内的全矩阵 WCAG AA 对比度门禁。
 */
class RishiThemeContrastAndAliasTest {

    private fun linearize(channel: Float): Double {
        val c = channel.toDouble()
        return if (c <= 0.04045) c / 12.92 else ((c + 0.055) / 1.055).pow(2.4)
    }

    private fun relativeLuminance(color: Color): Double =
        0.2126 * linearize(color.red) + 0.7152 * linearize(color.green) + 0.0722 * linearize(color.blue)

    private fun contrastRatio(fg: Color, bg: Color): Double {
        val opaqueBg = if (bg.alpha < 1f) bg.compositeOver(Color.White) else bg
        val opaqueFg = if (fg.alpha < 1f) fg.compositeOver(opaqueBg) else fg
        val l1 = relativeLuminance(opaqueFg)
        val l2 = relativeLuminance(opaqueBg)
        return (max(l1, l2) + 0.05) / (min(l1, l2) + 0.05)
    }

    private fun assertContrast(label: String, fg: Color, bg: Color, minRatio: Double = 4.5) {
        val ratio = contrastRatio(fg, bg)
        assertTrue(
            "$label contrast=${String.format("%.2f", ratio)}:1 < $minRatio:1",
            ratio >= minRatio,
        )
    }

    @Test
    fun legacyThemeAliasesRemainIntact() {
        assertEquals(AlabasterColors, PorcelainColors)
        assertEquals(AlabasterColors, PaperColors)
        assertEquals(CarbonColors, ObsidianColors)
        assertEquals(CarbonColors, CharcoalColors)
    }

    @Test
    fun legacyAndModernCategoryColorAliasesMapAccurately() {
        listOf(AlabasterColors, CarbonColors).forEach { tokens ->
            assertEquals(tokens.catFood, tokens.categoryColor("food"))
            assertEquals(tokens.catFood, tokens.categoryColor("CORAL"))
            assertEquals(tokens.catMove, tokens.categoryColor("move"))
            assertEquals(tokens.catMove, tokens.categoryColor("clay"))
            assertEquals(tokens.catDigital, tokens.categoryColor("digital"))
            assertEquals(tokens.catDigital, tokens.categoryColor("Slate"))
            assertEquals(tokens.catHome, tokens.categoryColor("home"))
            assertEquals(tokens.catHome, tokens.categoryColor("sand"))
            assertEquals(tokens.catFun, tokens.categoryColor("fun"))
            assertEquals(tokens.catSocial, tokens.categoryColor("social"))
            assertEquals(tokens.catSocial, tokens.categoryColor("ochre"))
            assertEquals(tokens.catLearn, tokens.categoryColor("learn"))
            assertEquals(tokens.catLearn, tokens.categoryColor("pine"))
            assertEquals(tokens.catOther, tokens.categoryColor("other"))
            assertEquals(tokens.catOther, tokens.categoryColor(null))
            assertEquals(tokens.catOther, tokens.categoryColor("unknown-legacy-tag"))
        }
    }

    @Test
    fun lightAndDarkThemesPassWcagContrastMatrixIncludingCompositedSurfaces() {
        verifyThemeMatrix("Light", AlabasterColors)
        verifyThemeMatrix("Dark", CarbonColors)
    }

    private fun verifyThemeMatrix(tag: String, t: RishiColorTokens) {
        val topAtmosBg = t.atmosphereTop.copy(alpha = if (t.isDark) 0.52f else 0.78f).compositeOver(t.canvas)
        val navBg = t.navSurface.compositeOver(t.canvas)
        val navSelectedBg = t.navPillSelected.compositeOver(navBg)

        // 主/次/弱墨在画布、顶部氛围渐变、卡片、浮层与导航条上均过 AA
        assertContrast("$tag inkPrimary on surface", t.inkPrimary, t.surface)
        assertContrast("$tag inkPrimary on canvas", t.inkPrimary, t.canvas)
        assertContrast("$tag inkPrimary on topAtmos", t.inkPrimary, topAtmosBg)
        assertContrast("$tag inkSecondary on surface", t.inkSecondary, t.surface)
        assertContrast("$tag inkSecondary on canvas", t.inkSecondary, t.canvas)
        assertContrast("$tag inkSecondary on topAtmos", t.inkSecondary, topAtmosBg)
        assertContrast("$tag inkSecondary on navBg", t.inkSecondary, navBg)
        assertContrast("$tag inkTertiary on surface", t.inkTertiary, t.surface)
        assertContrast("$tag inkTertiary on surfaceElevated", t.inkTertiary, t.surfaceElevated)
        assertContrast("$tag inkTertiary on canvas", t.inkTertiary, t.canvas)

        // 主操作锚点、唯一松青点睛色、导航选中胶囊与禁用态
        assertContrast("$tag brandOnPrimary on brandPrimary", t.brandOnPrimary, t.brandPrimary)
        assertContrast("$tag brandOnAccent on brandAccent", t.brandOnAccent, t.brandAccent)
        assertContrast("$tag brandInk on surface", t.brandInk, t.surface)
        assertContrast("$tag brandInk on brandWash", t.brandInk, t.brandWash)
        assertContrast("$tag brandInk on navSelected", t.brandInk, navSelectedBg)
        assertContrast("$tag disabledContent on disabledContainer", t.disabledContent, t.disabledContainer, 3.0)

        // 柔和松雾焦点主卡渐变两端
        assertContrast("$tag heroInkPrimary on heroStart", t.heroInkPrimary, t.heroSurface)
        assertContrast("$tag heroInkPrimary on heroEnd", t.heroInkPrimary, t.heroSurfaceEnd)
        assertContrast("$tag heroInkSecondary on heroStart", t.heroInkSecondary, t.heroSurface)
        assertContrast("$tag heroInkSecondary on heroEnd", t.heroInkSecondary, t.heroSurfaceEnd)

        // 语义色及实心红/绿按钮 + 浮条
        assertContrast("$tag income on surface", t.semanticIncome, t.surface)
        assertContrast("$tag income on wash", t.semanticIncome, t.semanticIncomeWash)
        assertContrast("$tag onSolidLight on incomeSolid", t.onSolidLight, t.semanticIncomeSolid)
        assertContrast("$tag danger on surface", t.semanticDanger, t.surface)
        assertContrast("$tag danger on wash", t.semanticDanger, t.semanticDangerWash)
        assertContrast("$tag onSolidLight on dangerSolid", t.onSolidLight, t.semanticDangerSolid)
        assertContrast("$tag warning on surface", t.semanticWarning, t.surface)
        assertContrast("$tag warning on wash", t.semanticWarning, t.semanticWarningWash)
        assertContrast("$tag snackbarContent on snackbarContainer", t.snackbarContent, t.snackbarContainer)
        assertContrast("$tag snackbarAction on snackbarContainer", t.snackbarAction, t.snackbarContainer)

        // 八大分类矿物色在合成洗色圆底上达标（图标/非文本 ≥ 3.0:1，实际均 ≥ 3.8:1）
        val washAlpha = if (t.isDark) 0.16f else 0.10f
        listOf(
            "food" to t.catFood,
            "move" to t.catMove,
            "digital" to t.catDigital,
            "home" to t.catHome,
            "fun" to t.catFun,
            "social" to t.catSocial,
            "learn" to t.catLearn,
            "other" to t.catOther,
        ).forEach { (name, c) ->
            val badgeBg = c.copy(alpha = washAlpha).compositeOver(t.surface)
            assertContrast("$tag cat-$name icon on badgeBg", c, badgeBg, 3.0)
        }

        // 月历四阶矿青热力色盘文字与 1..4 阶全量双语义点对比度门禁
        assertContrast("$tag heatTier1 inkPrimary", t.inkPrimary, t.heatTier1)
        assertContrast("$tag heatTier2 inkPrimary", t.inkPrimary, t.heatTier2)
        assertContrast("$tag heatTier3 onInk", t.heatTier3OnInk, t.heatTier3)
        assertContrast("$tag heatTier4 onInk", t.heatTier4OnInk, t.heatTier4)
        (1..4).forEach { lvl ->
            val cellBg = t.heatColor(lvl)
            assertContrast("$tag heatTier$lvl incomeDot", t.heatIncomeDot(lvl), cellBg, 3.0)
            assertContrast("$tag heatTier$lvl journalDot", t.heatJournalDot(lvl), cellBg, 3.0)
        }
        assertContrast("$tag toneGold on surface", t.toneGold, t.surface)
    }
}
