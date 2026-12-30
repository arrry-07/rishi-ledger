package dev.rishi.ledger.core.designsystem.theme

import android.os.Build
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
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rishi.ledger.core.designsystem.R
import dev.rishi.ledger.core.designsystem.motion.LocalReducedMotion
import dev.rishi.ledger.core.designsystem.motion.rememberReducedMotionState
import dev.rishi.ledger.core.model.ThemeMode

/**
 * 方案 A「克制东方纸韵 · 彻底升级版」一等空间节奏令牌（4dp 基准网格）。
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
 * 圆角层级纪律：格 < 控件 < 卡片 < 抽屉/弹窗 < 胶囊导航。
 */
object RishiRadius {
    val xs = 6.dp
    val control = 10.dp
    val input = 12.dp
    val card = 14.dp
    val nav = 999.dp
    val sheet = 24.dp
    val pill = 999.dp
}

/**
 * 极细描边纪律：平面层次依靠温润宣纸阶梯与 0.5dp 精细墨线。
 */
object RishiStroke {
    val hairline = 0.5.dp
    val standard = 1.dp
    val focus = 1.5.dp
}

/**
 * SIL OFL 1.1 授权 Newsreader 可变衬线数字字体（400/500/600/700 字重 + 光学尺寸）。
 * Android API 26+ 原生支持 FontVariation；中文字符自动回退至系统 Serif/SansSerif。
 */
@OptIn(ExperimentalTextApi::class)
val RishiDisplayNumFont: FontFamily = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
    FontFamily(
        Font(
            resId = R.font.newsreader_var,
            weight = FontWeight.Normal,
            variationSettings = FontVariation.Settings(
                FontVariation.weight(400),
                FontVariation.Setting("opsz", 24f),
            ),
        ),
        Font(
            resId = R.font.newsreader_var,
            weight = FontWeight.Medium,
            variationSettings = FontVariation.Settings(
                FontVariation.weight(500),
                FontVariation.Setting("opsz", 24f),
            ),
        ),
        Font(
            resId = R.font.newsreader_var,
            weight = FontWeight.SemiBold,
            variationSettings = FontVariation.Settings(
                FontVariation.weight(600),
                FontVariation.Setting("opsz", 24f),
            ),
        ),
        Font(
            resId = R.font.newsreader_var,
            weight = FontWeight.Bold,
            variationSettings = FontVariation.Settings(
                FontVariation.weight(700),
                FontVariation.Setting("opsz", 24f),
            ),
        ),
    )
} else {
    FontFamily.Serif
}

/**
 * 中文与长文编辑衬线字体（直接复用系统 NotoSerifCJK-Regular.ttc 思源宋体，零 APK 体积负担）。
 */
val RishiEditorialSerifFont: FontFamily = FontFamily.Serif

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
    /** 实心主 CTA 底色（配 brandOnPrimary 白字） */
    val brandPrimary: Color,
    val brandOnPrimary: Color,
    /** 激活文字、图标、细边框色（深色显著提亮，彻底解决暗红字压暗红底不可读） */
    val brandInk: Color,
    val brandWash: Color,
    /** 预算低于 75% 时的平静墨绿进度色（不再误用警告大红） */
    val progressCalm: Color,
    val semanticIncome: Color,
    val semanticIncomeWash: Color,
    val semanticDanger: Color,
    val semanticDangerWash: Color,
    val semanticWarning: Color,
    val semanticWarningWash: Color,
    /** 设置页三色系温润引导图标色 */
    val toneGold: Color,
    val toneTeal: Color,
    val tonePlum: Color,
    /** 东方低饱和矿物八大分类色 */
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

/**
 * 宣纸浅色：严守 4 级温润纸色阶梯（canvas < surface < surfaceElevated），
 * 卡片不再刺眼惨白，#FFFFFF 仅留给悬浮底栏、速记浮卡与弹层。
 */
val PaperColors = RishiColorTokens(
    isDark = false,
    canvas = Color(0xFFF6F1E8),
    surface = Color(0xFFFDFBF7),
    surfaceElevated = Color(0xFFFFFFFF),
    surfaceTinted = Color(0xFFEDE6DA),
    outlineSubtle = Color(0xFFE4DBCD),
    outlineStrong = Color(0xFFCFC3B1),
    surfaceTopEdge = Color.Transparent,
    scrim = Color(0x521F1C18),
    inkPrimary = Color(0xFF231F1B),
    inkSecondary = Color(0xFF575046),
    inkTertiary = Color(0xFF6F675C),
    brandPrimary = Color(0xFFB83B28),
    brandOnPrimary = Color(0xFFFFFFFF),
    brandInk = Color(0xFFB83B28),
    brandWash = Color(0xFFF7E8E4),
    progressCalm = Color(0xFF5D6B5E),
    semanticIncome = Color(0xFF266F4D),
    semanticIncomeWash = Color(0xFFE7F2EC),
    semanticDanger = Color(0xFFBD342B),
    semanticDangerWash = Color(0xFFFAEAE8),
    semanticWarning = Color(0xFF8A4E0B),
    semanticWarningWash = Color(0xFFFBF1E1),
    toneGold = Color(0xFFA67838),
    toneTeal = Color(0xFF357380),
    tonePlum = Color(0xFF7E5580),
    catFood = Color(0xFFB86336),
    catMove = Color(0xFF33738E),
    catDigital = Color(0xFF546296),
    catHome = Color(0xFF947435),
    catFun = Color(0xFF835280),
    catSocial = Color(0xFFA64D68),
    catLearn = Color(0xFF3C7357),
    catOther = Color(0xFF736B60),
)

/**
 * 暖炭深色：干净墨黑四级升层（#141311 → #1E1C19 → #272420 → #302C27），
 * 激活态采用高明度珊瑚朱砂 brandInk (#F28B79)，彻底根治暗红糊字。
 */
val CharcoalColors = RishiColorTokens(
    isDark = true,
    canvas = Color(0xFF141311),
    surface = Color(0xFF1E1C19),
    surfaceElevated = Color(0xFF272420),
    surfaceTinted = Color(0xFF302C27),
    outlineSubtle = Color(0xFF36312B),
    outlineStrong = Color(0xFF524B42),
    surfaceTopEdge = Color(0x20F5EFE6),
    scrim = Color(0x99000000),
    inkPrimary = Color(0xFFF3EEE6),
    inkSecondary = Color(0xFFB0A79A),
    inkTertiary = Color(0xFF968D80),
    brandPrimary = Color(0xFFC84632),
    brandOnPrimary = Color(0xFFFFFFFF),
    brandInk = Color(0xFFF28B79),
    brandWash = Color(0xFF38221E),
    progressCalm = Color(0xFF8AA08C),
    semanticIncome = Color(0xFF6BC798),
    semanticIncomeWash = Color(0xFF1C3328),
    semanticDanger = Color(0xFFF27871),
    semanticDangerWash = Color(0xFF3B2120),
    semanticWarning = Color(0xFFE8B058),
    semanticWarningWash = Color(0xFF382C19),
    toneGold = Color(0xFFD9AE66),
    toneTeal = Color(0xFF6FB3BE),
    tonePlum = Color(0xFFC194C4),
    catFood = Color(0xFFE59564),
    catMove = Color(0xFF6BB7D4),
    catDigital = Color(0xFF96A3E0),
    catHome = Color(0xFFD4B56A),
    catFun = Color(0xFFC88EC6),
    catSocial = Color(0xFFE589A6),
    catLearn = Color(0xFF74BC96),
    catOther = Color(0xFFB0A89C),
)

@Immutable
data class RishiTypographyTokens(
    val heroDateNumber: TextStyle = TextStyle(
        fontFamily = RishiDisplayNumFont,
        fontWeight = FontWeight.Medium,
        fontSize = 44.sp,
        lineHeight = 46.sp,
        letterSpacing = (-1.0).sp,
        fontFeatureSettings = "tnum, lnum",
    ),
    val displayAmount: TextStyle = TextStyle(
        fontFamily = RishiDisplayNumFont,
        fontWeight = FontWeight.SemiBold,
        fontSize = 30.sp,
        lineHeight = 36.sp,
        letterSpacing = (-0.5).sp,
        fontFeatureSettings = "tnum, lnum",
    ),
    val editorialTitle: TextStyle = TextStyle(
        fontFamily = RishiEditorialSerifFont,
        fontWeight = FontWeight.Medium,
        fontSize = 20.sp,
        lineHeight = 27.sp,
        letterSpacing = (-0.2).sp,
    ),
    val pageTitle: TextStyle = TextStyle(
        fontFamily = RishiEditorialSerifFont,
        fontWeight = FontWeight.Medium,
        fontSize = 19.sp,
        lineHeight = 25.sp,
        letterSpacing = (-0.2).sp,
    ),
    val editorialQuote: TextStyle = TextStyle(
        fontFamily = RishiEditorialSerifFont,
        fontWeight = FontWeight.Normal,
        fontSize = 14.sp,
        lineHeight = 22.sp,
    ),
    val sectionEyebrow: TextStyle = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Medium,
        fontSize = 12.sp,
        lineHeight = 16.sp,
        letterSpacing = 0.2.sp,
    ),
    val itemTitle: TextStyle = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Medium,
        fontSize = 14.5.sp,
        lineHeight = 20.sp,
    ),
    val bodyMeta: TextStyle = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 12.5.sp,
        lineHeight = 18.sp,
    ),
    val caption: TextStyle = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 11.sp,
        lineHeight = 15.sp,
        fontFeatureSettings = "tnum, lnum",
    ),
    val numericMeta: TextStyle = TextStyle(
        fontFamily = RishiDisplayNumFont,
        fontWeight = FontWeight.Medium,
        fontSize = 12.sp,
        lineHeight = 16.sp,
        fontFeatureSettings = "tnum, lnum",
    ),
    val numericItem: TextStyle = TextStyle(
        fontFamily = RishiDisplayNumFont,
        fontWeight = FontWeight.SemiBold,
        fontSize = 15.sp,
        lineHeight = 20.sp,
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
            onPrimaryContainer = tokens.brandInk,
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
            onPrimaryContainer = tokens.brandInk,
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

    val reducedMotion = rememberReducedMotionState()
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
