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
 * 「霜瓷松曜 · Alabaster & Carbon Spruce」一等空间节奏令牌（4dp 基准网格）。
 * 融合 Apple (iOS 26 Native)、Google Material 3 Expressive、Telegram 与 Claude 的克制比例与充沛留白。
 */
object RishiSpacing {
    val xxs = 4.dp
    val xs = 8.dp
    val sm = 12.dp
    val md = 16.dp
    val lg = 20.dp
    val xl = 24.dp
    val xxl = 28.dp
    val touchMin = 48.dp
}

/**
 * 大厂同心圆角层级：日历块 < 控件 < 输入/键盘 < Bento 副卡 < 主分组卡 < 焦点/图表大卡 < 抽屉 < 真胶囊。
 */
object RishiRadius {
    val xs = 10.dp
    val control = 14.dp
    val input = 16.dp
    val tile = 22.dp
    val card = 24.dp
    val hero = 28.dp
    val nav = 999.dp
    val sheet = 30.dp
    val pill = 999.dp
}

/**
 * 极细描边纪律：浅色以霜瓷画布 + 纯白大圆角卡片 + 极柔微影/0.5dp 暖灰细线（二选一）分层，
 * 深色以纯正中性炭黑四阶抬升 + 顶部微光细边界定，彻底杜绝笨重描边盒。
 */
object RishiStroke {
    val hairline = 0.5.dp
    val standard = 1.dp
    val focus = 1.5.dp
}

/**
 * 官方原版未修改 HarmonyOS Sans SC 三静态字重中文字体（Regular 400 / Medium 500 / Bold 700）。
 * 约定：中文标题与正文优先采用真实 Normal(400) / Medium(500) / Bold(700) 落差，消除伪粗体发糊。
 */
val RishiUiFont: FontFamily = FontFamily(
    Font(resId = R.font.harmonyos_sans_sc_regular, weight = FontWeight.Normal),
    Font(resId = R.font.harmonyos_sans_sc_medium, weight = FontWeight.Medium),
    Font(resId = R.font.harmonyos_sans_sc_bold, weight = FontWeight.SemiBold),
    Font(resId = R.font.harmonyos_sans_sc_bold, weight = FontWeight.Bold),
)

/**
 * 官方 SIL OFL 1.1 Inter 可变光学字号数字字体（minSdk=26 全量原生支持 opsz + wght + tnum/lnum/cv05/ss01）。
 * 专用于列表金额、日期、统计指标与键盘数字，替代偏宽厚的 Manrope，兼具瑞士精密与 Apple SF 比例感。
 */
@OptIn(ExperimentalTextApi::class)
val RishiDisplayNumFont: FontFamily = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
    FontFamily(
        Font(
            resId = R.font.inter_var,
            weight = FontWeight.Normal,
            variationSettings = FontVariation.Settings(
                FontVariation.weight(400),
                FontVariation.opticalSizing(18.sp),
            ),
        ),
        Font(
            resId = R.font.inter_var,
            weight = FontWeight.Medium,
            variationSettings = FontVariation.Settings(
                FontVariation.weight(500),
                FontVariation.opticalSizing(20.sp),
            ),
        ),
        Font(
            resId = R.font.inter_var,
            weight = FontWeight.SemiBold,
            variationSettings = FontVariation.Settings(
                FontVariation.weight(600),
                FontVariation.opticalSizing(22.sp),
            ),
        ),
        Font(
            resId = R.font.inter_var,
            weight = FontWeight.Bold,
            variationSettings = FontVariation.Settings(
                FontVariation.weight(700),
                FontVariation.opticalSizing(24.sp),
            ),
        ),
    )
} else {
    RishiUiFont
}

/**
 * 光学大号展示数字字体（Inter Display opsz=32）：
 * 专用于 36–46sp 首屏主角大数字，以克制 Medium(500) / SemiBold(600) 营造高定雕塑质感。
 */
@OptIn(ExperimentalTextApi::class)
val RishiHeroNumFont: FontFamily = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
    FontFamily(
        Font(
            resId = R.font.inter_var,
            weight = FontWeight.Normal,
            variationSettings = FontVariation.Settings(
                FontVariation.weight(400),
                FontVariation.opticalSizing(32.sp),
            ),
        ),
        Font(
            resId = R.font.inter_var,
            weight = FontWeight.Medium,
            variationSettings = FontVariation.Settings(
                FontVariation.weight(500),
                FontVariation.opticalSizing(32.sp),
            ),
        ),
        Font(
            resId = R.font.inter_var,
            weight = FontWeight.SemiBold,
            variationSettings = FontVariation.Settings(
                FontVariation.weight(600),
                FontVariation.opticalSizing(32.sp),
            ),
        ),
        Font(
            resId = R.font.inter_var,
            weight = FontWeight.Bold,
            variationSettings = FontVariation.Settings(
                FontVariation.weight(700),
                FontVariation.opticalSizing(32.sp),
            ),
        ),
    )
} else {
    RishiUiFont
}

/**
 * 兼容别名：标题与寄语统一收口至现代几何人文中文体 RishiUiFont。
 */
val RishiEditorialSerifFont: FontFamily = RishiUiFont

@Immutable
data class RishiColorTokens(
    val isDark: Boolean,
    val canvas: Color,
    /** 主屏顶部氛围矿雾与右上角暖丝微光（仅作用于画布背景层，绝不充当控件填色） */
    val atmosphereTop: Color,
    val atmosphereGlow: Color,
    val surface: Color,
    val surfaceElevated: Color,
    /** 悬浮底栏毛玻璃感半透表层 */
    val navSurface: Color,
    val surfaceTinted: Color,
    /** 次级控件与分类圆标柔面底 */
    val surfaceControl: Color,
    /** 计算器运算键、深色分段滑块等柔和中层表面 */
    val surfaceControlMuted: Color,
    /** 无边框数字触感键面 */
    val surfaceKey: Color,
    /** 开关关闭态轨道与滑块 */
    val surfaceSwitchTrackOff: Color,
    val surfaceSwitchThumbOff: Color,
    val outlineSubtle: Color,
    val outlineStrong: Color,
    val surfaceTopEdge: Color,
    val scrim: Color,
    val scrimDark: Color,
    val shadowAmbient: Color,
    val shadowSpot: Color,
    val inkPrimary: Color,
    val inkSecondary: Color,
    val inkTertiary: Color,
    /** 极简高定单色主操作锚点（浅色丝绒炭 #181816 配纯白字，深色霜白 #F3F3EF 配深墨字） */
    val brandPrimary: Color,
    val brandOnPrimary: Color,
    /** 唯一核心高级点睛色：深岭松青 Alpine Spruce（浅 #0E6B5C） / 荧玉松绿（暗 #4CD1B4） */
    val brandAccent: Color,
    /** 贴合 brandAccent 实底的高对比前景（浅纯白 / 暗深松墨） */
    val brandOnAccent: Color,
    /** 激活文字、图标、聚焦描边色（双主题高对比） */
    val brandInk: Color,
    val brandWash: Color,
    /** 恒定纯白前景（用于实心语义红/绿按钮、深黑灯箱遮罩控件，绝不随主题反转） */
    val onSolidLight: Color,
    /** 柔和松雾焦点主卡令牌（告别突兀黑砖，浅色为丝雾浅松渐变配深松墨，深色为深曜松岩渐变配霜白） */
    val heroSurface: Color,
    val heroSurfaceEnd: Color,
    val heroSurfaceBorder: Color,
    val heroInkPrimary: Color,
    val heroInkSecondary: Color,
    val heroTrack: Color,
    val heroAccent: Color,
    val heroIncome: Color,
    val heroWarning: Color,
    val heroDanger: Color,
    /** 悬浮底栏激活柔底胶囊 */
    val navPillSelected: Color,
    /** 禁用按钮容器与前景 */
    val disabledContainer: Color,
    val disabledContent: Color,
    /** Snackbar 浮条色对 */
    val snackbarContainer: Color,
    val snackbarContent: Color,
    val snackbarAction: Color,
    /** 预算低于 75% 时的沉静松青进度色 */
    val progressCalm: Color,
    val semanticIncome: Color,
    /** 实心收入/存入按钮底色（配 onSolidLight 纯白字双主题均 ≥ 5.1:1） */
    val semanticIncomeSolid: Color,
    val semanticIncomeWash: Color,
    val semanticDanger: Color,
    /** 实心危险删除按钮底色（配 onSolidLight 纯白字双主题均 ≥ 5.3:1） */
    val semanticDangerSolid: Color,
    val semanticDangerWash: Color,
    val semanticWarning: Color,
    val semanticWarningWash: Color,
    /** 克制三色系辅助引导色（仅用于图表/轻徽章，不用于设置列表彩虹方块） */
    val toneGold: Color,
    val toneTeal: Color,
    val tonePlum: Color,
    /** 莫兰迪矿物八大分类色盘（去彩虹糖果噪音，低饱和高雅致） */
    val catFood: Color,
    val catMove: Color,
    val catDigital: Color,
    val catHome: Color,
    val catFun: Color,
    val catSocial: Color,
    val catLearn: Color,
    val catOther: Color,
    /** 月历四阶矿青热力色盘与高阶语义前景（零硬编码，全量纳入 WCAG 单测） */
    val heatTier1: Color,
    val heatTier2: Color,
    val heatTier3: Color,
    val heatTier4: Color,
    val heatTier3OnInk: Color,
    val heatTier4OnInk: Color,
    val heatPeakIncomeDot: Color,
    val heatPeakJournalDot: Color,
) {
    /**
     * 完整兼容历史 6 枚旧分类标识（coral/clay/slate/sand/ochre/pine），未知/空值显式回落至 catOther。
     */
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

    fun heatColor(level: Int): Color = when (level) {
        1 -> heatTier1
        2 -> heatTier2
        3 -> heatTier3
        else -> heatTier4
    }

    fun heatIncomeDot(level: Int): Color = if (level >= 4) heatPeakIncomeDot else semanticIncome

    fun heatJournalDot(level: Int): Color = if (level >= 4) heatPeakJournalDot else toneGold
}

/**
 * 霜瓷浅色（Alabaster Silk）：
 * 汲取 Apple (#F5F5F7) + Claude (#FAF9F5) + iOS Native (#F6F6F4) 的极微暖霜瓷白 #F5F5F2，
 * 顶部叠加极轻矿雾渐变 #E4EEEA 与暖丝微光，托起纯白 #FFFFFF 大圆角卡片；
 * 以丝绒炭墨 #161614 与唯一深岭松青 #0E6B5C 点睛，彻底告别冷蓝 B 端工具感与旧版发黄米色。
 */
val AlabasterColors = RishiColorTokens(
    isDark = false,
    canvas = Color(0xFFF5F5F2),
    atmosphereTop = Color(0xFFE4EEEA),
    atmosphereGlow = Color(0xFFF6EEDC),
    surface = Color(0xFFFFFFFF),
    surfaceElevated = Color(0xFFFFFFFF),
    navSurface = Color(0xFAFCFCFA),
    surfaceTinted = Color(0xFFEEEDE8),
    surfaceControl = Color(0xFFF3F2EE),
    surfaceControlMuted = Color(0xFFE7E5DE),
    surfaceKey = Color(0xFFF4F3EF),
    surfaceSwitchTrackOff = Color(0xFFD4D2CA),
    surfaceSwitchThumbOff = Color(0xFFFFFFFF),
    outlineSubtle = Color(0xFFE8E6E0),
    outlineStrong = Color(0xFFCFCBC2),
    surfaceTopEdge = Color(0xE6FFFFFF),
    scrim = Color(0x52141412),
    scrimDark = Color(0xF20A0A0C),
    shadowAmbient = Color(0x10161614),
    shadowSpot = Color(0x1A161614),
    inkPrimary = Color(0xFF161614),
    inkSecondary = Color(0xFF5C5A54),
    inkTertiary = Color(0xFF6C6962),
    brandPrimary = Color(0xFF181816),
    brandOnPrimary = Color(0xFFFFFFFF),
    brandAccent = Color(0xFF0E6B5C),
    brandOnAccent = Color(0xFFFFFFFF),
    brandInk = Color(0xFF0D6658),
    brandWash = Color(0xFFE7F4F0),
    onSolidLight = Color(0xFFFFFFFF),
    heroSurface = Color(0xFFE9F4F0),
    heroSurfaceEnd = Color(0xFFF5FAF8),
    heroSurfaceBorder = Color(0xFFC9E2DA),
    heroInkPrimary = Color(0xFF112A25),
    heroInkSecondary = Color(0xFF3A5E56),
    heroTrack = Color(0xFFD4E9E2),
    heroAccent = Color(0xFF0E6B5C),
    heroIncome = Color(0xFF16754A),
    heroWarning = Color(0xFF9A5708),
    heroDanger = Color(0xFFC42E2E),
    navPillSelected = Color(0xFFE7F4F0),
    disabledContainer = Color(0xFFE6EFEA),
    disabledContent = Color(0xFF4F6B64),
    snackbarContainer = Color(0xFF1C1C1A),
    snackbarContent = Color(0xFFF6F5F2),
    snackbarAction = Color(0xFF5CE0C4),
    progressCalm = Color(0xFF0E6B5C),
    semanticIncome = Color(0xFF16754A),
    semanticIncomeSolid = Color(0xFF137248),
    semanticIncomeWash = Color(0xFFE7F5ED),
    semanticDanger = Color(0xFFC42E2E),
    semanticDangerSolid = Color(0xFFBF2626),
    semanticDangerWash = Color(0xFFFCEFEE),
    semanticWarning = Color(0xFF9A5708),
    semanticWarningWash = Color(0xFFFBF3E4),
    toneGold = Color(0xFF8F5B12),
    toneTeal = Color(0xFF0E6B5C),
    tonePlum = Color(0xFF6C4B8E),
    catFood = Color(0xFFB35836),
    catMove = Color(0xFF2D6F96),
    catDigital = Color(0xFF5658A8),
    catHome = Color(0xFF237A67),
    catFun = Color(0xFF854D8E),
    catSocial = Color(0xFFB84A62),
    catLearn = Color(0xFF467836),
    catOther = Color(0xFF64635E),
    heatTier1 = Color(0xFFEAF4F1),
    heatTier2 = Color(0xFFCDE7DF),
    heatTier3 = Color(0xFFA6D7CA),
    heatTier4 = Color(0xFF156E5D),
    heatTier3OnInk = Color(0xFF102C26),
    heatTier4OnInk = Color(0xFFFFFFFF),
    heatPeakIncomeDot = Color(0xFF86EFAC),
    heatPeakJournalDot = Color(0xFFFCD34D),
)

/**
 * 炭曜暗色（Carbon Obsidian）：
 * 汲取 Apple / Linear / Revolut 纯正中性 OLED 炭黑四阶梯（#0C0C0E → #161618 → #1F1F23 → #27272C），
 * 彻底告别泥浊蓝黑模板暗色，辅以荧玉松绿 #4CD1B4 点睛与 0.5dp 顶部微光细边。
 */
val CarbonColors = RishiColorTokens(
    isDark = true,
    canvas = Color(0xFF0C0C0E),
    atmosphereTop = Color(0xFF102420),
    atmosphereGlow = Color(0xFF1B2320),
    surface = Color(0xFF161618),
    surfaceElevated = Color(0xFF1F1F23),
    navSurface = Color(0xFA18181C),
    surfaceTinted = Color(0xFF27272C),
    surfaceControl = Color(0xFF212126),
    surfaceControlMuted = Color(0xFF2D2D33),
    surfaceKey = Color(0xFF232328),
    surfaceSwitchTrackOff = Color(0xFF35353C),
    surfaceSwitchThumbOff = Color(0xFFE2E1DC),
    outlineSubtle = Color(0xFF26262B),
    outlineStrong = Color(0xFF3B3B42),
    surfaceTopEdge = Color(0x22FFFFFF),
    scrim = Color(0xA8050507),
    scrimDark = Color(0xF5050507),
    shadowAmbient = Color.Transparent,
    shadowSpot = Color.Transparent,
    inkPrimary = Color(0xFFF3F3EF),
    inkSecondary = Color(0xFFA2A09A),
    inkTertiary = Color(0xFF8F8D86),
    brandPrimary = Color(0xFFF3F3EF),
    brandOnPrimary = Color(0xFF141412),
    brandAccent = Color(0xFF4CD1B4),
    brandOnAccent = Color(0xFF0A1C18),
    brandInk = Color(0xFF56D8BC),
    brandWash = Color(0xFF142D28),
    onSolidLight = Color(0xFFFFFFFF),
    heroSurface = Color(0xFF132622),
    heroSurfaceEnd = Color(0xFF0F1D1A),
    heroSurfaceBorder = Color(0xFF274B42),
    heroInkPrimary = Color(0xFFF3F6F5),
    heroInkSecondary = Color(0xFF94B3AC),
    heroTrack = Color(0xFF1E3B35),
    heroAccent = Color(0xFF4CD1B4),
    heroIncome = Color(0xFF4AD696),
    heroWarning = Color(0xFFF2BE58),
    heroDanger = Color(0xFFF57A7A),
    navPillSelected = Color(0xFF15302A),
    disabledContainer = Color(0xFF1B2825),
    disabledContent = Color(0xFF7D9A92),
    snackbarContainer = Color(0xFF242429),
    snackbarContent = Color(0xFFF3F3EF),
    snackbarAction = Color(0xFF56D8BC),
    progressCalm = Color(0xFF4CD1B4),
    semanticIncome = Color(0xFF4AD696),
    semanticIncomeSolid = Color(0xFF167D50),
    semanticIncomeWash = Color(0xFF112A21),
    semanticDanger = Color(0xFFF57A7A),
    semanticDangerSolid = Color(0xFFC93030),
    semanticDangerWash = Color(0xFF33181B),
    semanticWarning = Color(0xFFF2BE58),
    semanticWarningWash = Color(0xFF2E2414),
    toneGold = Color(0xFFE6B55C),
    toneTeal = Color(0xFF56D8BC),
    tonePlum = Color(0xFFB992E6),
    catFood = Color(0xFFE59473),
    catMove = Color(0xFF6CB4DB),
    catDigital = Color(0xFF979AE8),
    catHome = Color(0xFF5CC7AE),
    catFun = Color(0xFFC48FD0),
    catSocial = Color(0xFFE8879C),
    catLearn = Color(0xFF86C473),
    catOther = Color(0xFFA2A09A),
    heatTier1 = Color(0xFF12231F),
    heatTier2 = Color(0xFF193730),
    heatTier3 = Color(0xFF1F4E43),
    heatTier4 = Color(0xFF1E6B59),
    heatTier3OnInk = Color(0xFFF3F6F5),
    heatTier4OnInk = Color(0xFFF3F6F5),
    heatPeakIncomeDot = Color(0xFF6EE7B7),
    heatPeakJournalDot = Color(0xFFFCD34D),
)

// 保持既有模块常量别名兼容，零破坏外部引用与历史代码
val PorcelainColors: RishiColorTokens = AlabasterColors
val ObsidianColors: RishiColorTokens = CarbonColors
val PaperColors: RishiColorTokens = AlabasterColors
val CharcoalColors: RishiColorTokens = CarbonColors

@Immutable
data class RishiTypographyTokens(
    /** 首屏唯一雕塑感核心大数字（Medium 500 替代笨重 Bold，1.19x 宽松行高防 1.35x 裁切） */
    val heroFigure: TextStyle = TextStyle(
        fontFamily = RishiHeroNumFont,
        fontWeight = FontWeight.Medium,
        fontSize = 42.sp,
        lineHeight = 50.sp,
        letterSpacing = (-1.2).sp,
        fontFeatureSettings = "tnum, lnum, cv05, ss01",
    ),
    val heroDateNumber: TextStyle = TextStyle(
        fontFamily = RishiHeroNumFont,
        fontWeight = FontWeight.Medium,
        fontSize = 36.sp,
        lineHeight = 42.sp,
        letterSpacing = (-1.0).sp,
        fontFeatureSettings = "tnum, lnum, cv05, ss01",
    ),
    val displayAmount: TextStyle = TextStyle(
        fontFamily = RishiDisplayNumFont,
        fontWeight = FontWeight.SemiBold,
        fontSize = 32.sp,
        lineHeight = 38.sp,
        letterSpacing = (-0.8).sp,
        fontFeatureSettings = "tnum, lnum, cv05, ss01",
    ),
    /** Bento 副卡核心指标 */
    val bentoMetric: TextStyle = TextStyle(
        fontFamily = RishiDisplayNumFont,
        fontWeight = FontWeight.SemiBold,
        fontSize = 22.sp,
        lineHeight = 27.sp,
        letterSpacing = (-0.5).sp,
        fontFeatureSettings = "tnum, lnum, cv05, ss01",
    ),
    /** 主页大标题（对标 Apple iOS / Material 3 Expressive 28sp 自信层级） */
    val pageTitle: TextStyle = TextStyle(
        fontFamily = RishiUiFont,
        fontWeight = FontWeight.Bold,
        fontSize = 28.sp,
        lineHeight = 35.sp,
        letterSpacing = (-0.6).sp,
    ),
    /** 弹窗、抽屉与子页紧凑标题 */
    val dialogTitle: TextStyle = TextStyle(
        fontFamily = RishiUiFont,
        fontWeight = FontWeight.Bold,
        fontSize = 20.sp,
        lineHeight = 26.sp,
        letterSpacing = (-0.3).sp,
    ),
    val editorialTitle: TextStyle = TextStyle(
        fontFamily = RishiUiFont,
        fontWeight = FontWeight.Bold,
        fontSize = 23.sp,
        lineHeight = 30.sp,
        letterSpacing = (-0.4).sp,
    ),
    /** 分区中标题（采用 HarmonyOS Sans SC 真实 500 Medium 字重） */
    val sectionTitle: TextStyle = TextStyle(
        fontFamily = RishiUiFont,
        fontWeight = FontWeight.Medium,
        fontSize = 16.sp,
        lineHeight = 22.sp,
        letterSpacing = (-0.15).sp,
    ),
    val editorialQuote: TextStyle = TextStyle(
        fontFamily = RishiUiFont,
        fontWeight = FontWeight.Normal,
        fontSize = 14.5.sp,
        lineHeight = 22.sp,
    ),
    val sectionEyebrow: TextStyle = TextStyle(
        fontFamily = RishiUiFont,
        fontWeight = FontWeight.Medium,
        fontSize = 13.sp,
        lineHeight = 18.sp,
        letterSpacing = 0.15.sp,
    ),
    val itemTitle: TextStyle = TextStyle(
        fontFamily = RishiUiFont,
        fontWeight = FontWeight.Medium,
        fontSize = 15.5.sp,
        lineHeight = 21.5.sp,
        letterSpacing = (-0.1).sp,
    ),
    val bodyMeta: TextStyle = TextStyle(
        fontFamily = RishiUiFont,
        fontWeight = FontWeight.Normal,
        fontSize = 13.5.sp,
        lineHeight = 19.sp,
    ),
    val caption: TextStyle = TextStyle(
        fontFamily = RishiUiFont,
        fontWeight = FontWeight.Normal,
        fontSize = 12.sp,
        lineHeight = 16.5.sp,
        fontFeatureSettings = "tnum, lnum",
    ),
    val numericMeta: TextStyle = TextStyle(
        fontFamily = RishiDisplayNumFont,
        fontWeight = FontWeight.Medium,
        fontSize = 12.5.sp,
        lineHeight = 17.sp,
        fontFeatureSettings = "tnum, lnum, cv05",
    ),
    val numericItem: TextStyle = TextStyle(
        fontFamily = RishiDisplayNumFont,
        fontWeight = FontWeight.SemiBold,
        fontSize = 15.5.sp,
        lineHeight = 20.5.sp,
        letterSpacing = (-0.2).sp,
        fontFeatureSettings = "tnum, lnum, cv05",
    ),
)

val DefaultRishiTypography = RishiTypographyTokens()

val LocalRishiColors = staticCompositionLocalOf { AlabasterColors }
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
    val tokens = if (useDark) CarbonColors else AlabasterColors
    val typographyTokens = DefaultRishiTypography

    val materialScheme = if (useDark) {
        darkColorScheme(
            primary = tokens.brandAccent,
            onPrimary = tokens.brandOnAccent,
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
            onError = tokens.onSolidLight,
        )
    } else {
        lightColorScheme(
            primary = tokens.brandAccent,
            onPrimary = tokens.brandOnAccent,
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
            onError = tokens.onSolidLight,
        )
    }

    val m3Typography = Typography(
        displayLarge = typographyTokens.heroFigure,
        displaySmall = typographyTokens.displayAmount,
        headlineLarge = typographyTokens.pageTitle,
        headlineMedium = typographyTokens.editorialTitle,
        headlineSmall = typographyTokens.dialogTitle,
        titleLarge = typographyTokens.editorialTitle,
        titleMedium = typographyTokens.itemTitle,
        titleSmall = typographyTokens.sectionEyebrow,
        bodyLarge = typographyTokens.editorialQuote,
        bodyMedium = typographyTokens.bodyMeta,
        bodySmall = typographyTokens.caption,
        labelLarge = typographyTokens.itemTitle,
        labelMedium = typographyTokens.sectionEyebrow,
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
