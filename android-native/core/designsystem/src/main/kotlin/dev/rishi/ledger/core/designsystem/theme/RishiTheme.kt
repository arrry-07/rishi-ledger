package dev.rishi.ledger.core.designsystem.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rishi.ledger.core.designsystem.motion.LocalReducedMotion
import dev.rishi.ledger.core.designsystem.motion.RishiMotion
import dev.rishi.ledger.core.model.ThemeMode

/**
 * 方案 A「克制东方纸韵 · 升级版」一等空间节奏令牌（4dp 基准网格）。
 */
object RishiSpacing {
    val xxs = 4.dp
    val xs = 8.dp
    val sm = 12.dp
    val md = 16.dp
    val lg = 20.dp
    val xl = 24.dp
    val touchMin = 48.dp
}

/**
 * 圆角层级纪律：控件 < 卡片 < 抽屉/弹窗，拒绝千篇一律大圆角。
 */
object RishiRadius {
    val xs = 8.dp
    val control = 12.dp
    val input = 14.dp
    val card = 16.dp
    val nav = 22.dp
    val sheet = 24.dp
    val pill = 999.dp
}

/**
 * 极细描边纪律：零阴影平面升层依靠 0.5dp 精细边界而非厚重投影。
 */
object RishiStroke {
    val hairline = 0.5.dp
    val standard = 1.dp
    val focus = 1.5.dp
}

@Immutable
data class RishiColorTokens(
    val isDark: Boolean,
    val canvas: Color,
    val surface: Color,
    val surfaceElevated: Color,
    val surfaceTinted: Color,
    val outlineSubtle: Color,
    val outlineStrong: Color,
    val surfaceTopEdge: Color,
    val scrim: Color,
    val inkPrimary: Color,
    val inkSecondary: Color,
    val inkTertiary: Color,
    val brandPrimary: Color,
    val brandOnPrimary: Color,
    val brandWash: Color,
    val semanticIncome: Color,
    val semanticIncomeWash: Color,
    val semanticDanger: Color,
    val semanticDangerWash: Color,
    val semanticWarning: Color,
    val semanticWarningWash: Color,
    val catFood: Color,
    val catMove: Color,
    val catDigital: Color,
    val catHome: Color,
    val catFun: Color,
    val catSocial: Color,
    val catLearn: Color,
    val catOther: Color,
) {
    fun categoryColor(token: String?): Color = when (token?.lowercase()) {
        "food", "coral" -> catFood
        "move", "clay" -> catMove
        "digital", "slate" -> catDigital
        "home", "sand" -> catHome
        "fun" -> catFun
        "social", "ochre" -> catSocial
        "learn", "pine" -> catLearn
        else -> catOther
    }
}

val PaperColors = RishiColorTokens(
    isDark = false,
    canvas = Color(0xFFF6F3EC),
    surface = Color(0xFFFFFFFF),
    surfaceElevated = Color(0xFFFCFBF8),
    surfaceTinted = Color(0xFFEFECE4),
    outlineSubtle = Color(0xFFE6E0D4),
    outlineStrong = Color(0xFFCFC6B8),
    surfaceTopEdge = Color.Transparent,
    scrim = Color(0x521F1C18),
    inkPrimary = Color(0xFF1F1C18),
    inkSecondary = Color(0xFF635D54),
    inkTertiary = Color(0xFF8C8478),
    brandPrimary = Color(0xFFB83B28),
    brandOnPrimary = Color(0xFFFFFFFF),
    brandWash = Color(0xFFF9EBE8),
    semanticIncome = Color(0xFF1C7C54),
    semanticIncomeWash = Color(0xFFE8F5EE),
    semanticDanger = Color(0xFFC62828),
    semanticDangerWash = Color(0xFFFCEAEA),
    semanticWarning = Color(0xFFB86E14),
    semanticWarningWash = Color(0xFFFDF3E3),
    catFood = Color(0xFFC46835),
    catMove = Color(0xFF2B7A9B),
    catDigital = Color(0xFF5663A8),
    catHome = Color(0xFF9C7A2F),
    catFun = Color(0xFF8C4E8A),
    catSocial = Color(0xFFB54B6B),
    catLearn = Color(0xFF3D7A5A),
    catOther = Color(0xFF787166),
)

val CharcoalColors = RishiColorTokens(
    isDark = true,
    canvas = Color(0xFF121110),
    surface = Color(0xFF1C1A18),
    surfaceElevated = Color(0xFF25221F),
    surfaceTinted = Color(0xFF2A2622),
    outlineSubtle = Color(0xFF2E2A25),
    outlineStrong = Color(0xFF464039),
    surfaceTopEdge = Color(0x14F3EFE8),
    scrim = Color(0x88000000),
    inkPrimary = Color(0xFFF3EFE8),
    inkSecondary = Color(0xFFA69E92),
    inkTertiary = Color(0xFF7E756A),
    brandPrimary = Color(0xFFC84632),
    brandOnPrimary = Color(0xFFFFFFFF),
    brandWash = Color(0xFF34201C),
    semanticIncome = Color(0xFF62C393),
    semanticIncomeWash = Color(0xFF1B3126),
    semanticDanger = Color(0xFFF06A64),
    semanticDangerWash = Color(0xFF381F1E),
    semanticWarning = Color(0xFFE5A94C),
    semanticWarningWash = Color(0xFF352A18),
    catFood = Color(0xFFDE8857),
    catMove = Color(0xFF56A7C8),
    catDigital = Color(0xFF8390D4),
    catHome = Color(0xFFC7A658),
    catFun = Color(0xFFB87BB6),
    catSocial = Color(0xFFDC7896),
    catLearn = Color(0xFF69AC88),
    catOther = Color(0xFFA29B90),
)

@Immutable
data class RishiTypographyTokens(
    val displayAmount: TextStyle = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Bold,
        fontSize = 32.sp,
        lineHeight = 38.sp,
        letterSpacing = (-0.6).sp,
        fontFeatureSettings = "tnum, lnum",
    ),
    val pageTitle: TextStyle = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 22.sp,
        lineHeight = 28.sp,
        letterSpacing = (-0.3).sp,
    ),
    val sectionEyebrow: TextStyle = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 12.sp,
        lineHeight = 16.sp,
        letterSpacing = 0.4.sp,
    ),
    val itemTitle: TextStyle = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Medium,
        fontSize = 15.5.sp,
        lineHeight = 21.sp,
    ),
    val bodyMeta: TextStyle = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 13.sp,
        lineHeight = 18.sp,
    ),
    val caption: TextStyle = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Medium,
        fontSize = 11.5.sp,
        lineHeight = 15.sp,
        fontFeatureSettings = "tnum, lnum",
    ),
    val numericMeta: TextStyle = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Medium,
        fontSize = 12.sp,
        lineHeight = 16.sp,
        fontFeatureSettings = "tnum, lnum",
    ),
    val numericItem: TextStyle = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 15.5.sp,
        lineHeight = 21.sp,
        fontFeatureSettings = "tnum, lnum",
    ),
)

val DefaultRishiTypography = RishiTypographyTokens()

val LocalRishiColors = staticCompositionLocalOf { PaperColors }
val LocalRishiTypography = staticCompositionLocalOf { DefaultRishiTypography }

object RishiTheme {
    val colors: RishiColorTokens
        @Composable get() = LocalRishiColors.current

    val typography: RishiTypographyTokens
        @Composable get() = LocalRishiTypography.current
}

private val RishiShapes = Shapes(
    small = RoundedCornerShape(RishiRadius.control),
    medium = RoundedCornerShape(RishiRadius.card),
    large = RoundedCornerShape(RishiRadius.sheet),
)

@Composable
fun RishiAppTheme(
    themeMode: ThemeMode = ThemeMode.SYSTEM,
    content: @Composable () -> Unit,
) {
    val useDark = when (themeMode) {
        ThemeMode.SYSTEM -> isSystemInDarkTheme()
        ThemeMode.PAPER -> false
        ThemeMode.CHARCOAL -> true
    }
    val tokens = if (useDark) CharcoalColors else PaperColors
    val typographyTokens = DefaultRishiTypography

    val materialScheme = if (useDark) {
        darkColorScheme(
            primary = tokens.brandPrimary,
            onPrimary = tokens.brandOnPrimary,
            primaryContainer = tokens.brandWash,
            onPrimaryContainer = tokens.brandPrimary,
            background = tokens.canvas,
            onBackground = tokens.inkPrimary,
            surface = tokens.surface,
            onSurface = tokens.inkPrimary,
            surfaceVariant = tokens.surfaceTinted,
            onSurfaceVariant = tokens.inkSecondary,
            outline = tokens.outlineStrong,
            outlineVariant = tokens.outlineSubtle,
            error = tokens.semanticDanger,
            onError = Color.White,
        )
    } else {
        lightColorScheme(
            primary = tokens.brandPrimary,
            onPrimary = tokens.brandOnPrimary,
            primaryContainer = tokens.brandWash,
            onPrimaryContainer = tokens.brandPrimary,
            background = tokens.canvas,
            onBackground = tokens.inkPrimary,
            surface = tokens.surface,
            onSurface = tokens.inkPrimary,
            surfaceVariant = tokens.surfaceTinted,
            onSurfaceVariant = tokens.inkSecondary,
            outline = tokens.outlineStrong,
            outlineVariant = tokens.outlineSubtle,
            error = tokens.semanticDanger,
            onError = Color.White,
        )
    }

    val m3Typography = Typography(
        headlineMedium = typographyTokens.pageTitle,
        titleMedium = typographyTokens.itemTitle,
        bodyMedium = typographyTokens.bodyMeta,
        labelSmall = typographyTokens.caption,
    )

    val context = LocalContext.current
    val reducedMotion = RishiMotion.isReducedMotion(context)
    val currentDensity = LocalDensity.current
    val clampedDensity = Density(
        density = currentDensity.density,
        fontScale = currentDensity.fontScale.coerceIn(0.85f, 1.35f),
    )

    CompositionLocalProvider(
        LocalDensity provides clampedDensity,
        LocalReducedMotion provides reducedMotion,
        LocalRishiColors provides tokens,
        LocalRishiTypography provides typographyTokens,
    ) {
        MaterialTheme(
            colorScheme = materialScheme,
            typography = m3Typography,
            shapes = RishiShapes,
            content = content,
        )
    }
}
