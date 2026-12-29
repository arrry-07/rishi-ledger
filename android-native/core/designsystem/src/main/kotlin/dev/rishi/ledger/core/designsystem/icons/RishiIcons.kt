package dev.rishi.ledger.core.designsystem.icons

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathBuilder
import androidx.compose.ui.graphics.vector.path
import androidx.compose.ui.unit.dp

/**
 * 24dp 光学网格、1.75dp 等宽圆头线性图标体系（Round Cap / Round Join），
 * 彻底替代旧版笨重实心剪影。
 */
object RishiIcons {
    private const val STROKE = 1.75f

    private fun strokeIcon(
        name: String,
        duotoneTint: Color? = null,
        duotonePath: (PathBuilder.() -> Unit)? = null,
        block: PathBuilder.() -> Unit,
    ): ImageVector = ImageVector.Builder(
        name = name,
        defaultWidth = 24.dp,
        defaultHeight = 24.dp,
        viewportWidth = 24f,
        viewportHeight = 24f,
    ).apply {
        if (duotoneTint != null && duotonePath != null) {
            path(
                fill = SolidColor(duotoneTint.copy(alpha = 0.20f)),
                pathFillType = PathFillType.NonZero,
                pathBuilder = duotonePath,
            )
        }
        path(
            fill = null,
            stroke = SolidColor(Color.Black),
            strokeLineWidth = STROKE,
            strokeLineCap = StrokeCap.Round,
            strokeLineJoin = StrokeJoin.Round,
            pathBuilder = block,
        )
    }.build()

    private val navIconCache = java.util.concurrent.ConcurrentHashMap<String, ImageVector>()

    // --- 4+1 导航图标（按颜色缓存，避免 Compose 重组重复分配 ImageVector） ---
    fun navToday(duotone: Color? = null): ImageVector = navIconCache.getOrPut("NavToday:${duotone?.value ?: 0UL}") {
        strokeIcon(
            name = "NavToday",
            duotoneTint = duotone,
            duotonePath = {
                moveTo(12f, 7f)
                arcTo(5f, 5f, 0f, true, true, 11.99f, 7f)
                close()
            },
        ) {
            moveTo(12f, 7f)
            arcTo(5f, 5f, 0f, true, true, 11.99f, 7f)
            close()
            moveTo(12f, 2.5f); lineTo(12f, 4f)
            moveTo(12f, 20f); lineTo(12f, 21.5f)
            moveTo(2.5f, 12f); lineTo(4f, 12f)
            moveTo(20f, 12f); lineTo(21.5f, 12f)
            moveTo(5.3f, 5.3f); lineTo(6.4f, 6.4f)
            moveTo(17.6f, 17.6f); lineTo(18.7f, 18.7f)
            moveTo(18.7f, 5.3f); lineTo(17.6f, 6.4f)
            moveTo(6.4f, 17.6f); lineTo(5.3f, 18.7f)
        }
    }

    fun navLedger(duotone: Color? = null): ImageVector = navIconCache.getOrPut("NavLedger:${duotone?.value ?: 0UL}") {
        strokeIcon(
            name = "NavLedger",
            duotoneTint = duotone,
            duotonePath = {
                moveTo(5f, 4.5f); lineTo(19f, 4.5f); lineTo(19f, 19.5f); lineTo(5f, 19.5f); close()
            },
        ) {
            moveTo(6f, 4f); lineTo(18f, 4f); quadTo(20f, 4f, 20f, 6f); lineTo(20f, 18f)
            quadTo(20f, 20f, 18f, 20f); lineTo(6f, 20f); quadTo(4f, 20f, 4f, 18f); lineTo(4f, 6f)
            quadTo(4f, 4f, 6f, 4f)
            moveTo(4f, 9f); lineTo(20f, 9f)
            moveTo(9f, 9f); lineTo(9f, 20f)
        }
    }

    fun navInsights(duotone: Color? = null): ImageVector = navIconCache.getOrPut("NavInsights:${duotone?.value ?: 0UL}") {
        strokeIcon(
            name = "NavInsights",
            duotoneTint = duotone,
            duotonePath = {
                moveTo(4f, 19f); lineTo(4f, 13f); lineTo(9f, 9f); lineTo(14f, 13f); lineTo(20f, 6f); lineTo(20f, 19f); close()
            },
        ) {
            moveTo(4f, 19f); lineTo(20f, 19f)
            moveTo(5f, 15f); lineTo(9.5f, 10.5f); lineTo(13.5f, 13.5f); lineTo(19f, 7f)
            moveTo(15.5f, 7f); lineTo(19f, 7f); lineTo(19f, 10.5f)
        }
    }

    fun navSettings(duotone: Color? = null): ImageVector = navIconCache.getOrPut("NavSettings:${duotone?.value ?: 0UL}") {
        strokeIcon(
            name = "NavSettings",
            duotoneTint = duotone,
            duotonePath = {
                moveTo(12f, 5f); arcTo(3.5f, 3.5f, 0f, true, true, 11.99f, 5f); close()
            },
        ) {
            moveTo(12f, 5f); arcTo(3.5f, 3.5f, 0f, true, true, 11.99f, 5f); close()
            moveTo(5f, 19.5f); quadTo(5f, 15f, 12f, 15f); quadTo(19f, 15f, 19f, 19.5f)
        }
    }

    val StarFilled: ImageVector by lazy {
        ImageVector.Builder(
            name = "StarFilled",
            defaultWidth = 24.dp,
            defaultHeight = 24.dp,
            viewportWidth = 24f,
            viewportHeight = 24f,
        ).apply {
            path(fill = SolidColor(Color.Black)) {
                moveTo(12f, 3.2f)
                lineTo(14.7f, 8.7f)
                lineTo(20.8f, 9.5f)
                lineTo(16.3f, 13.8f)
                lineTo(17.4f, 19.9f)
                lineTo(12f, 17f)
                lineTo(6.6f, 19.9f)
                lineTo(7.7f, 13.8f)
                lineTo(3.2f, 9.5f)
                lineTo(9.3f, 8.7f)
                close()
            }
        }.build()
    }

    val Plus: ImageVector by lazy {
        strokeIcon("Plus") {
            moveTo(12f, 5f); lineTo(12f, 19f)
            moveTo(5f, 12f); lineTo(19f, 12f)
        }
    }

    val Search: ImageVector by lazy {
        strokeIcon("Search") {
            moveTo(10.5f, 4.5f); arcTo(6f, 6f, 0f, true, true, 10.49f, 4.5f); close()
            moveTo(15.2f, 15.2f); lineTo(20f, 20f)
        }
    }

    val Close: ImageVector by lazy {
        strokeIcon("Close") {
            moveTo(6f, 6f); lineTo(18f, 18f)
            moveTo(18f, 6f); lineTo(6f, 18f)
        }
    }

    val Back: ImageVector by lazy {
        strokeIcon("Back") {
            moveTo(15f, 5f); lineTo(8f, 12f); lineTo(15f, 19f)
        }
    }

    val ChevronRight: ImageVector by lazy {
        strokeIcon("ChevronRight") {
            moveTo(9f, 6f); lineTo(15f, 12f); lineTo(9f, 18f)
        }
    }

    val ChevronDown: ImageVector by lazy {
        strokeIcon("ChevronDown") {
            moveTo(6f, 9f); lineTo(12f, 15f); lineTo(18f, 9f)
        }
    }

    val Check: ImageVector by lazy {
        strokeIcon("Check") {
            moveTo(5f, 12.5f); lineTo(9.5f, 17f); lineTo(19f, 7.5f)
        }
    }

    val Star: ImageVector by lazy {
        strokeIcon("Star") {
            moveTo(12f, 3.5f); lineTo(14.6f, 8.8f); lineTo(20.4f, 9.6f)
            lineTo(16.2f, 13.7f); lineTo(17.2f, 19.5f); lineTo(12f, 16.7f)
            lineTo(6.8f, 19.5f); lineTo(7.8f, 13.7f); lineTo(3.6f, 9.6f)
            lineTo(9.4f, 8.8f); close()
        }
    }

    val Trash: ImageVector by lazy {
        strokeIcon("Trash") {
            moveTo(4f, 7f); lineTo(20f, 7f)
            moveTo(9f, 7f); lineTo(9.5f, 4.5f); lineTo(14.5f, 4.5f); lineTo(15f, 7f)
            moveTo(6.5f, 7f); lineTo(7.5f, 19.5f); lineTo(16.5f, 19.5f); lineTo(17.5f, 7f)
            moveTo(10f, 11f); lineTo(10f, 16f)
            moveTo(14f, 11f); lineTo(14f, 16f)
        }
    }

    val CloudSync: ImageVector by lazy {
        strokeIcon("CloudSync") {
            moveTo(7f, 17.5f); lineTo(17.5f, 17.5f)
            quadTo(20.5f, 17.5f, 20.5f, 14.5f)
            quadTo(20.5f, 11.8f, 18f, 11.4f)
            quadTo(17.4f, 7f, 12.8f, 6.5f)
            quadTo(8.5f, 6.2f, 7.2f, 10.5f)
            quadTo(4f, 10.8f, 4f, 14.2f)
            quadTo(4f, 17.5f, 7f, 17.5f)
        }
    }

    val Backspace: ImageVector by lazy {
        strokeIcon("Backspace") {
            moveTo(9f, 6f); lineTo(20f, 6f); lineTo(20f, 18f); lineTo(9f, 18f); lineTo(4f, 12f); close()
            moveTo(12f, 9.5f); lineTo(16.5f, 14.5f)
            moveTo(16.5f, 9.5f); lineTo(12f, 14.5f)
        }
    }

    val Sparkle: ImageVector by lazy {
        strokeIcon("Sparkle") {
            moveTo(12f, 3f); quadTo(12.5f, 11.5f, 21f, 12f); quadTo(12.5f, 12.5f, 12f, 21f)
            quadTo(11.5f, 12.5f, 3f, 12f); quadTo(11.5f, 11.5f, 12f, 3f); close()
        }
    }

    val Camera: ImageVector by lazy {
        strokeIcon("Camera") {
            moveTo(4f, 8.5f); lineTo(7.5f, 8.5f); lineTo(9f, 6f); lineTo(15f, 6f); lineTo(16.5f, 8.5f)
            lineTo(20f, 8.5f); lineTo(20f, 18.5f); lineTo(4f, 18.5f); close()
            moveTo(12f, 10.5f); arcTo(3f, 3f, 0f, true, true, 11.99f, 10.5f); close()
        }
    }

    val Journal: ImageVector by lazy {
        strokeIcon("Journal") {
            moveTo(5f, 4f); lineTo(17f, 4f); quadTo(19f, 4f, 19f, 6f); lineTo(19f, 18f)
            quadTo(19f, 20f, 17f, 20f); lineTo(5f, 20f); close()
            moveTo(8.5f, 8.5f); lineTo(15.5f, 8.5f)
            moveTo(8.5f, 12.5f); lineTo(15.5f, 12.5f)
            moveTo(8.5f, 16.5f); lineTo(12.5f, 16.5f)
        }
    }

    val Lock: ImageVector by lazy {
        strokeIcon("Lock") {
            moveTo(6f, 11f); lineTo(18f, 11f); lineTo(18f, 20f); lineTo(6f, 20f); close()
            moveTo(8.5f, 11f); lineTo(8.5f, 8f); arcTo(3.5f, 3.5f, 0f, false, true, 15.5f, 8f); lineTo(15.5f, 11f)
        }
    }

    val Bell: ImageVector by lazy {
        strokeIcon("Bell") {
            moveTo(6f, 16f); lineTo(18f, 16f)
            moveTo(7.5f, 16f); lineTo(7.5f, 11f); arcTo(4.5f, 4.5f, 0f, false, true, 16.5f, 11f); lineTo(16.5f, 16f)
            moveTo(10.5f, 19f); arcTo(1.5f, 1.5f, 0f, false, false, 13.5f, 19f)
        }
    }

    val Savings: ImageVector by lazy {
        strokeIcon("Savings") {
            moveTo(5f, 13f); quadTo(5f, 7.5f, 12f, 7.5f); quadTo(18f, 7.5f, 19f, 12f)
            lineTo(20.5f, 12.5f); lineTo(20f, 15f); lineTo(18.5f, 15f)
            quadTo(17.5f, 18.5f, 12f, 18.5f); quadTo(5f, 18.5f, 5f, 13f)
            moveTo(10f, 10.5f); lineTo(13.5f, 10.5f)
        }
    }

    val Share: ImageVector by lazy {
        strokeIcon("Share") {
            moveTo(12f, 4f); lineTo(12f, 14f)
            moveTo(8.5f, 7.5f); lineTo(12f, 4f); lineTo(15.5f, 7.5f)
            moveTo(5f, 14f); lineTo(5f, 19f); lineTo(19f, 19f); lineTo(19f, 14f)
        }
    }

    // --- 分类精炼生活符号 ---
    val CatFood: ImageVector by lazy {
        strokeIcon("CatFood") {
            moveTo(5f, 11f); lineTo(19f, 11f)
            moveTo(6f, 11f); quadTo(6f, 18.5f, 12f, 18.5f); quadTo(18f, 18.5f, 18f, 11f)
            moveTo(9f, 19.5f); lineTo(15f, 19.5f)
            moveTo(9.5f, 5.5f); lineTo(9.5f, 8.2f)
            moveTo(14.5f, 5.5f); lineTo(14.5f, 8.2f)
        }
    }

    val CatMove: ImageVector by lazy {
        strokeIcon("CatMove") {
            moveTo(6.5f, 5f); lineTo(17.5f, 5f); quadTo(19f, 5f, 19f, 6.5f)
            lineTo(19f, 15f); quadTo(19f, 16.5f, 17.5f, 16.5f); lineTo(6.5f, 16.5f)
            quadTo(5f, 16.5f, 5f, 15f); lineTo(5f, 6.5f); quadTo(5f, 5f, 6.5f, 5f)
            moveTo(5f, 11f); lineTo(19f, 11f)
            moveTo(8f, 19.5f); lineTo(9.5f, 16.5f)
            moveTo(16f, 19.5f); lineTo(14.5f, 16.5f)
        }
    }

    val CatDigital: ImageVector by lazy {
        strokeIcon("CatDigital") {
            moveTo(8f, 3.5f); lineTo(16f, 3.5f); quadTo(17.5f, 3.5f, 17.5f, 5f)
            lineTo(17.5f, 19f); quadTo(17.5f, 20.5f, 16f, 20.5f); lineTo(8f, 20.5f)
            quadTo(6.5f, 20.5f, 6.5f, 19f); lineTo(6.5f, 5f); quadTo(6.5f, 3.5f, 8f, 3.5f)
            moveTo(10.5f, 17.5f); lineTo(13.5f, 17.5f)
        }
    }

    val CatHome: ImageVector by lazy {
        strokeIcon("CatHome") {
            moveTo(4f, 11f); lineTo(12f, 4.5f); lineTo(20f, 11f)
            moveTo(6.5f, 9.5f); lineTo(6.5f, 19.5f); lineTo(17.5f, 19.5f); lineTo(17.5f, 9.5f)
            moveTo(10.2f, 19.5f); lineTo(10.2f, 14.5f); lineTo(13.8f, 14.5f); lineTo(13.8f, 19.5f)
        }
    }

    val CatFun: ImageVector by lazy {
        strokeIcon("CatFun") {
            moveTo(4.5f, 8.5f); lineTo(19.5f, 8.5f); lineTo(19.5f, 16.5f); lineTo(4.5f, 16.5f); close()
            moveTo(10.5f, 10.5f); lineTo(14.5f, 12.5f); lineTo(10.5f, 14.5f); close()
        }
    }

    val CatSocial: ImageVector by lazy {
        strokeIcon("CatSocial") {
            moveTo(9f, 7f); arcTo(2.8f, 2.8f, 0f, true, true, 8.99f, 7f); close()
            moveTo(16f, 8f); arcTo(2.2f, 2.2f, 0f, true, true, 15.99f, 8f); close()
            moveTo(4f, 19f); quadTo(4f, 14.5f, 9f, 14.5f); quadTo(14f, 14.5f, 14f, 19f)
            moveTo(15.5f, 15f); quadTo(20f, 15.2f, 20f, 19f)
        }
    }

    val CatLearn: ImageVector by lazy {
        strokeIcon("CatLearn") {
            moveTo(4.5f, 6f); quadTo(8.5f, 5f, 12f, 7f); quadTo(15.5f, 5f, 19.5f, 6f)
            lineTo(19.5f, 18.5f); quadTo(15.5f, 17.5f, 12f, 19.5f); quadTo(8.5f, 17.5f, 4.5f, 18.5f); close()
            moveTo(12f, 7f); lineTo(12f, 19.5f)
        }
    }

    val CatIncome: ImageVector by lazy {
        strokeIcon("CatIncome") {
            moveTo(17f, 7f); lineTo(7f, 17f)
            moveTo(7f, 11f); lineTo(7f, 17f); lineTo(13f, 17f)
        }
    }

    val CatTransfer: ImageVector by lazy {
        strokeIcon("CatTransfer") {
            moveTo(5f, 9f); lineTo(19f, 9f); lineTo(15.5f, 5.5f)
            moveTo(19f, 15f); lineTo(5f, 15f); lineTo(8.5f, 18.5f)
        }
    }

    val CatOther: ImageVector by lazy {
        strokeIcon("CatOther") {
            moveTo(12f, 5f); arcTo(7f, 7f, 0f, true, true, 11.99f, 5f); close()
            moveTo(9.5f, 12f); lineTo(14.5f, 12f)
        }
    }

    fun forCategory(iconKey: String?): ImageVector = when (iconKey?.lowercase()) {
        "food", "utensils" -> CatFood
        "move", "train-front" -> CatMove
        "digital", "smartphone" -> CatDigital
        "home" -> CatHome
        "fun" -> CatFun
        "social", "users" -> CatSocial
        "learn", "book-open" -> CatLearn
        "income", "arrow-down-left", "briefcase-business", "plus" -> CatIncome
        "swapmoney", "arrow-right-left" -> CatTransfer
        "savings" -> Savings
        "star" -> Star
        else -> CatOther
    }
}
