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
import java.util.concurrent.ConcurrentHashMap

/**
 * 24dp 光学网格、1.75dp 等宽圆头线性图标体系（Round Cap / Round Join）+ 双色柔底激活态。
 * 涵盖：4 枚体量均衡底栏图标、精雕分类图标、五相月色、日拾方印章、进出口区分箭头与全套设置引导图标。
 */
object RishiIcons {
    private const val STROKE = 1.75f
    private val cache = ConcurrentHashMap<String, ImageVector>()

    private fun strokeIcon(
        name: String,
        strokeWidth: Float = STROKE,
        duotoneTint: Color? = null,
        duotoneAlpha: Float = 0.22f,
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
                fill = SolidColor(duotoneTint.copy(alpha = duotoneAlpha)),
                pathFillType = PathFillType.NonZero,
                pathBuilder = duotonePath,
            )
        }
        path(
            fill = null,
            stroke = SolidColor(Color.Black),
            strokeLineWidth = strokeWidth,
            strokeLineCap = StrokeCap.Round,
            strokeLineJoin = StrokeJoin.Round,
            pathBuilder = block,
        )
    }.build()

    // --- 4 枚光学体量均衡的底栏导航图标（均约占 16×16 视觉包络） ---

    /** 今日：地平线上的朝阳 */
    fun navToday(duotone: Color? = null): ImageVector = cache.getOrPut("NavToday:${duotone?.value ?: 0UL}") {
        strokeIcon(
            name = "NavToday",
            duotoneTint = duotone,
            duotonePath = {
                moveTo(7.2f, 15.5f)
                arcTo(4.8f, 4.8f, 0f, false, true, 16.8f, 15.5f)
                close()
            },
        ) {
            moveTo(3.5f, 17.5f); lineTo(20.5f, 17.5f)
            moveTo(7.2f, 15.5f); arcTo(4.8f, 4.8f, 0f, false, true, 16.8f, 15.5f)
            moveTo(12f, 5.2f); lineTo(12f, 7.6f)
            moveTo(5.8f, 9.2f); lineTo(7.4f, 10.8f)
            moveTo(18.2f, 9.2f); lineTo(16.6f, 10.8f)
            moveTo(8f, 20f); lineTo(16f, 20f)
        }
    }

    /** 账本：圆角月历册页（顶眉装订环 + 对称日期圆点） */
    fun navLedger(duotone: Color? = null): ImageVector = cache.getOrPut("NavLedger:${duotone?.value ?: 0UL}") {
        strokeIcon(
            name = "NavLedger",
            duotoneTint = duotone,
            duotonePath = {
                moveTo(4f, 9.5f); lineTo(20f, 9.5f); lineTo(20f, 18.2f)
                quadTo(20f, 20f, 18.2f, 20f); lineTo(5.8f, 20f)
                quadTo(4f, 20f, 4f, 18.2f); close()
            },
        ) {
            moveTo(6f, 5.2f); lineTo(18f, 5.2f); quadTo(20f, 5.2f, 20f, 7.2f); lineTo(20f, 18f)
            quadTo(20f, 20f, 18f, 20f); lineTo(6f, 20f); quadTo(4f, 20f, 4f, 18f); lineTo(4f, 7.2f)
            quadTo(4f, 5.2f, 6f, 5.2f); close()
            moveTo(8.5f, 3.5f); lineTo(8.5f, 6.8f)
            moveTo(15.5f, 3.5f); lineTo(15.5f, 6.8f)
            moveTo(4f, 9.5f); lineTo(20f, 9.5f)
            moveTo(8.2f, 13.2f); lineTo(9.8f, 13.2f)
            moveTo(14.2f, 13.2f); lineTo(15.8f, 13.2f)
            moveTo(8.2f, 16.6f); lineTo(11.2f, 16.6f)
        }
    }

    /** 洞察：体量扎实的圆角三柱阶梯柱图 + 底座（替代干瘦折线） */
    fun navInsights(duotone: Color? = null): ImageVector = cache.getOrPut("NavInsights:${duotone?.value ?: 0UL}") {
        strokeIcon(
            name = "NavInsights",
            duotoneTint = duotone,
            duotonePath = {
                moveTo(5.2f, 13.2f); lineTo(8.8f, 13.2f); lineTo(8.8f, 19f); lineTo(5.2f, 19f); close()
                moveTo(10.2f, 8.8f); lineTo(13.8f, 8.8f); lineTo(13.8f, 19f); lineTo(10.2f, 19f); close()
                moveTo(15.2f, 5.2f); lineTo(18.8f, 5.2f); lineTo(18.8f, 19f); lineTo(15.2f, 19f); close()
            },
        ) {
            moveTo(3.8f, 19.2f); lineTo(20.2f, 19.2f)
            moveTo(5.8f, 19.2f); lineTo(5.8f, 13.6f); quadTo(5.8f, 12.6f, 6.8f, 12.6f); lineTo(7.4f, 12.6f); quadTo(8.4f, 12.6f, 8.4f, 13.6f); lineTo(8.4f, 19.2f)
            moveTo(10.7f, 19.2f); lineTo(10.7f, 9.6f); quadTo(10.7f, 8.6f, 11.7f, 8.6f); lineTo(12.3f, 8.6f); quadTo(13.3f, 8.6f, 13.3f, 9.6f); lineTo(13.3f, 19.2f)
            moveTo(15.6f, 19.2f); lineTo(15.6f, 6.0f); quadTo(15.6f, 5.0f, 16.6f, 5.0f); lineTo(17.2f, 5.0f); quadTo(18.2f, 5.0f, 18.2f, 6.0f); lineTo(18.2f, 19.2f)
        }
    }

    /** 我的 / 设置：圆润三轨滑块（东方窗格器物感，替代通用人形） */
    fun navSettings(duotone: Color? = null): ImageVector = cache.getOrPut("NavSettings:${duotone?.value ?: 0UL}") {
        strokeIcon(
            name = "NavSettings",
            duotoneTint = duotone,
            duotonePath = {
                moveTo(9f, 5.5f); arcTo(2.1f, 2.1f, 0f, true, true, 8.99f, 5.5f); close()
                moveTo(15f, 10f); arcTo(2.1f, 2.1f, 0f, true, true, 14.99f, 10f); close()
                moveTo(10.2f, 14.5f); arcTo(2.1f, 2.1f, 0f, true, true, 10.19f, 14.5f); close()
            },
        ) {
            moveTo(4f, 7.6f); lineTo(6.9f, 7.6f)
            moveTo(11.1f, 7.6f); lineTo(20f, 7.6f)
            moveTo(9f, 5.5f); arcTo(2.1f, 2.1f, 0f, true, true, 8.99f, 5.5f); close()

            moveTo(4f, 12.1f); lineTo(12.9f, 12.1f)
            moveTo(17.1f, 12.1f); lineTo(20f, 12.1f)
            moveTo(15f, 10f); arcTo(2.1f, 2.1f, 0f, true, true, 14.99f, 10f); close()

            moveTo(4f, 16.6f); lineTo(8.1f, 16.6f)
            moveTo(12.3f, 16.6f); lineTo(20f, 16.6f)
            moveTo(10.2f, 14.5f); arcTo(2.1f, 2.1f, 0f, true, true, 10.19f, 14.5f); close()
        }
    }

    // --- 品牌印章 & 五相月色 ---

    /** 日拾方圆印章几何图标（可用于空态、海报、关于页） */
    val RishiSeal: ImageVector by lazy {
        ImageVector.Builder("RishiSeal", 24.dp, 24.dp, 24f, 24f).apply {
            path(
                fill = null,
                stroke = SolidColor(Color.Black),
                strokeLineWidth = 1.65f,
                strokeLineCap = StrokeCap.Round,
                strokeLineJoin = StrokeJoin.Round,
            ) {
                moveTo(6.5f, 3.5f); lineTo(17.5f, 3.5f); quadTo(20.5f, 3.5f, 20.5f, 6.5f)
                lineTo(20.5f, 17.5f); quadTo(20.5f, 20.5f, 17.5f, 20.5f)
                lineTo(6.5f, 20.5f); quadTo(3.5f, 20.5f, 3.5f, 17.5f)
                lineTo(3.5f, 6.5f); quadTo(3.5f, 3.5f, 6.5f, 3.5f); close()
                moveTo(8f, 8.2f); lineTo(16f, 8.2f)
                moveTo(8f, 12f); lineTo(16f, 12f)
                moveTo(8f, 15.8f); lineTo(16f, 15.8f)
                moveTo(8f, 8.2f); lineTo(8f, 15.8f)
                moveTo(16f, 8.2f); lineTo(16f, 15.8f)
            }
        }.build()
    }

    // --- 通用操作图标 ---

    val StarFilled: ImageVector by lazy {
        ImageVector.Builder("StarFilled", 24.dp, 24.dp, 24f, 24f).apply {
            path(fill = SolidColor(Color.Black)) {
                moveTo(12f, 3.2f); lineTo(14.7f, 8.7f); lineTo(20.8f, 9.5f)
                lineTo(16.3f, 13.8f); lineTo(17.4f, 19.9f); lineTo(12f, 17f)
                lineTo(6.6f, 19.9f); lineTo(7.7f, 13.8f); lineTo(3.2f, 9.5f)
                lineTo(9.3f, 8.7f); close()
            }
        }.build()
    }

    val Plus: ImageVector by lazy {
        strokeIcon("Plus", strokeWidth = 2.15f) {
            moveTo(12f, 5.2f); lineTo(12f, 18.8f)
            moveTo(5.2f, 12f); lineTo(18.8f, 12f)
        }
    }

    val Search: ImageVector by lazy {
        strokeIcon("Search") {
            moveTo(10.8f, 4.8f); arcTo(6f, 6f, 0f, true, true, 10.79f, 4.8f); close()
            moveTo(15.2f, 15.2f); lineTo(19.6f, 19.6f)
        }
    }

    val Close: ImageVector by lazy {
        strokeIcon("Close") {
            moveTo(6.5f, 6.5f); lineTo(17.5f, 17.5f)
            moveTo(17.5f, 6.5f); lineTo(6.5f, 17.5f)
        }
    }

    val Back: ImageVector by lazy {
        strokeIcon("Back") {
            moveTo(14.5f, 5.5f); lineTo(8f, 12f); lineTo(14.5f, 18.5f)
        }
    }

    val ChevronRight: ImageVector by lazy {
        strokeIcon("ChevronRight") {
            moveTo(9.5f, 5.5f); lineTo(16f, 12f); lineTo(9.5f, 18.5f)
        }
    }

    val ChevronDown: ImageVector by lazy {
        strokeIcon("ChevronDown") {
            moveTo(6.5f, 9.5f); lineTo(12f, 15f); lineTo(17.5f, 9.5f)
        }
    }

    val ChevronUp: ImageVector by lazy {
        strokeIcon("ChevronUp") {
            moveTo(6.5f, 14.5f); lineTo(12f, 9f); lineTo(17.5f, 14.5f)
        }
    }

    val ArrowRight: ImageVector by lazy {
        strokeIcon("ArrowRight") {
            moveTo(5.5f, 12f); lineTo(18.5f, 12f)
            moveTo(13.5f, 7f); lineTo(18.5f, 12f); lineTo(13.5f, 17f)
        }
    }

    val Copy: ImageVector by lazy {
        strokeIcon("Copy") {
            moveTo(9.2f, 8.2f); lineTo(18f, 8.2f); quadTo(19.5f, 8.2f, 19.5f, 9.7f)
            lineTo(19.5f, 18.5f); quadTo(19.5f, 20f, 18f, 20f); lineTo(9.2f, 20f)
            quadTo(7.7f, 20f, 7.7f, 18.5f); lineTo(7.7f, 9.7f); quadTo(7.7f, 8.2f, 9.2f, 8.2f); close()
            moveTo(16.2f, 8.2f); lineTo(16.2f, 5.7f); quadTo(16.2f, 4.2f, 14.7f, 4.2f)
            lineTo(6f, 4.2f); quadTo(4.5f, 4.2f, 4.5f, 5.7f); lineTo(4.5f, 14.5f)
            quadTo(4.5f, 16f, 6f, 16f); lineTo(7.7f, 16f)
        }
    }

    val AlertTriangle: ImageVector by lazy {
        strokeIcon("AlertTriangle") {
            moveTo(10.6f, 5.2f); lineTo(4.1f, 16.8f); quadTo(3.4f, 18.1f, 4.9f, 19f)
            lineTo(19.1f, 19f); quadTo(20.6f, 18.1f, 19.9f, 16.8f); lineTo(13.4f, 5.2f)
            quadTo(12f, 3.6f, 10.6f, 5.2f); close()
            moveTo(12f, 9.8f); lineTo(12f, 13.6f)
            moveTo(12f, 16.4f); lineTo(12.05f, 16.4f)
        }
    }

    val InfoCircle: ImageVector by lazy {
        strokeIcon("InfoCircle") {
            moveTo(12f, 4.2f); arcTo(7.8f, 7.8f, 0f, true, true, 11.99f, 4.2f); close()
            moveTo(12f, 11f); lineTo(12f, 16f)
            moveTo(12f, 8.2f); lineTo(12.05f, 8.2f)
        }
    }

    val CheckCircle: ImageVector by lazy {
        strokeIcon("CheckCircle") {
            moveTo(12f, 4.2f); arcTo(7.8f, 7.8f, 0f, true, true, 11.99f, 4.2f); close()
            moveTo(8.5f, 12.2f); lineTo(10.9f, 14.6f); lineTo(15.7f, 9.6f)
        }
    }

    val Eye: ImageVector by lazy {
        strokeIcon("Eye") {
            moveTo(3.2f, 12f); quadTo(7.5f, 6.2f, 12f, 6.2f); quadTo(16.5f, 6.2f, 20.8f, 12f)
            quadTo(16.5f, 17.8f, 12f, 17.8f); quadTo(7.5f, 17.8f, 3.2f, 12f); close()
            moveTo(12f, 9.5f); arcTo(2.5f, 2.5f, 0f, true, true, 11.99f, 9.5f); close()
        }
    }

    val EyeOff: ImageVector by lazy {
        strokeIcon("EyeOff") {
            moveTo(4.2f, 4.2f); lineTo(19.8f, 19.8f)
            moveTo(9.8f, 6.5f); quadTo(10.9f, 6.2f, 12f, 6.2f); quadTo(16.5f, 6.2f, 20.8f, 12f)
            quadTo(19.4f, 13.9f, 17.7f, 15.2f)
            moveTo(14.5f, 17.2f); quadTo(13.3f, 17.8f, 12f, 17.8f); quadTo(7.5f, 17.8f, 3.2f, 12f)
            quadTo(4.8f, 9.8f, 6.8f, 8.4f)
        }
    }

    val Calendar: ImageVector by lazy {
        strokeIcon("Calendar") {
            moveTo(6f, 5.5f); lineTo(18f, 5.5f); quadTo(19.8f, 5.5f, 19.8f, 7.3f)
            lineTo(19.8f, 18f); quadTo(19.8f, 19.8f, 18f, 19.8f); lineTo(6f, 19.8f)
            quadTo(4.2f, 19.8f, 4.2f, 18f); lineTo(4.2f, 7.3f); quadTo(4.2f, 5.5f, 6f, 5.5f); close()
            moveTo(8.5f, 3.6f); lineTo(8.5f, 6.8f)
            moveTo(15.5f, 3.6f); lineTo(15.5f, 6.8f)
            moveTo(4.2f, 9.8f); lineTo(19.8f, 9.8f)
        }
    }

    val Refresh: ImageVector by lazy {
        strokeIcon("Refresh") {
            moveTo(19.2f, 12f); arcTo(7.2f, 7.2f, 0f, true, true, 16.9f, 6.7f)
            moveTo(19.5f, 4.5f); lineTo(19.5f, 8.6f); lineTo(15.4f, 8.6f)
        }
    }

    val DragHandle: ImageVector by lazy {
        strokeIcon("DragHandle") {
            moveTo(7f, 9.2f); lineTo(17f, 9.2f)
            moveTo(7f, 14.8f); lineTo(17f, 14.8f)
        }
    }

    val Check: ImageVector by lazy {
        strokeIcon("Check", strokeWidth = 2.0f) {
            moveTo(5.2f, 12.6f); lineTo(9.6f, 17f); lineTo(18.8f, 7.2f)
        }
    }

    val Star: ImageVector by lazy {
        strokeIcon("Star") {
            moveTo(12f, 3.6f); lineTo(14.6f, 8.8f); lineTo(20.4f, 9.6f)
            lineTo(16.2f, 13.7f); lineTo(17.2f, 19.4f); lineTo(12f, 16.7f)
            lineTo(6.8f, 19.4f); lineTo(7.8f, 13.7f); lineTo(3.6f, 9.6f)
            lineTo(9.4f, 8.8f); close()
        }
    }

    val Trash: ImageVector by lazy {
        strokeIcon("Trash") {
            moveTo(4.5f, 7f); lineTo(19.5f, 7f)
            moveTo(9f, 7f); lineTo(9.5f, 4.8f); quadTo(9.7f, 4.2f, 10.4f, 4.2f)
            lineTo(13.6f, 4.2f); quadTo(14.3f, 4.2f, 14.5f, 4.8f); lineTo(15f, 7f)
            moveTo(6.5f, 7f); lineTo(7.3f, 18.2f); quadTo(7.4f, 19.8f, 9f, 19.8f)
            lineTo(15f, 19.8f); quadTo(16.6f, 19.8f, 16.7f, 18.2f); lineTo(17.5f, 7f)
            moveTo(10.2f, 11f); lineTo(10.2f, 15.8f)
            moveTo(13.8f, 11f); lineTo(13.8f, 15.8f)
        }
    }

    val Edit: ImageVector by lazy {
        strokeIcon("Edit") {
            moveTo(4.5f, 19.5f); lineTo(8.5f, 18.7f); lineTo(18.6f, 8.6f)
            quadTo(19.5f, 7.7f, 18.6f, 6.8f); lineTo(17.2f, 5.4f)
            quadTo(16.3f, 4.5f, 15.4f, 5.4f); lineTo(5.3f, 15.5f); close()
            moveTo(13.8f, 7f); lineTo(17f, 10.2f)
        }
    }

    val CloudSync: ImageVector by lazy {
        strokeIcon("CloudSync") {
            moveTo(7.2f, 17.5f); lineTo(17.2f, 17.5f)
            quadTo(20.2f, 17.5f, 20.2f, 14.6f)
            quadTo(20.2f, 12f, 17.8f, 11.5f)
            quadTo(17.2f, 7f, 12.8f, 6.6f)
            quadTo(8.8f, 6.3f, 7.4f, 10.4f)
            quadTo(4.2f, 10.8f, 4.2f, 14.1f)
            quadTo(4.2f, 17.5f, 7.2f, 17.5f)
        }
    }

    val Backspace: ImageVector by lazy {
        strokeIcon("Backspace") {
            moveTo(9.2f, 6.2f); lineTo(18.5f, 6.2f); quadTo(20.2f, 6.2f, 20.2f, 7.9f)
            lineTo(20.2f, 16.1f); quadTo(20.2f, 17.8f, 18.5f, 17.8f)
            lineTo(9.2f, 17.8f); lineTo(3.8f, 12f); close()
            moveTo(12.2f, 9.8f); lineTo(16.4f, 14.2f)
            moveTo(16.4f, 9.8f); lineTo(12.2f, 14.2f)
        }
    }

    val Sparkle: ImageVector by lazy {
        strokeIcon("Sparkle") {
            moveTo(12f, 3.5f); quadTo(12.6f, 11.4f, 20.5f, 12f); quadTo(12.6f, 12.6f, 12f, 20.5f)
            quadTo(11.4f, 12.6f, 3.5f, 12f); quadTo(11.4f, 11.4f, 12f, 3.5f); close()
        }
    }

    val Camera: ImageVector by lazy {
        strokeIcon("Camera") {
            moveTo(5.5f, 8.2f); lineTo(7.8f, 8.2f); lineTo(9.2f, 5.8f); lineTo(14.8f, 5.8f); lineTo(16.2f, 8.2f)
            lineTo(18.5f, 8.2f); quadTo(20.2f, 8.2f, 20.2f, 9.9f)
            lineTo(20.2f, 17f); quadTo(20.2f, 18.7f, 18.5f, 18.7f)
            lineTo(5.5f, 18.7f); quadTo(3.8f, 18.7f, 3.8f, 17f)
            lineTo(3.8f, 9.9f); quadTo(3.8f, 8.2f, 5.5f, 8.2f); close()
            moveTo(12f, 10.6f); arcTo(2.9f, 2.9f, 0f, true, true, 11.99f, 10.6f); close()
        }
    }

    val Journal: ImageVector by lazy {
        strokeIcon("Journal") {
            moveTo(6.8f, 4f); lineTo(17.2f, 4f); quadTo(19f, 4f, 19f, 5.8f)
            lineTo(19f, 18.2f); quadTo(19f, 20f, 17.2f, 20f)
            lineTo(6.8f, 20f); quadTo(5f, 20f, 5f, 18.2f); lineTo(5f, 5.8f)
            quadTo(5f, 4f, 6.8f, 4f); close()
            moveTo(8.6f, 8.8f); lineTo(15.4f, 8.8f)
            moveTo(8.6f, 12.6f); lineTo(15.4f, 12.6f)
            moveTo(8.6f, 16.2f); lineTo(12.6f, 16.2f)
        }
    }

    /** 生活回顾书册 */
    val TimelineBook: ImageVector by lazy {
        strokeIcon("TimelineBook") {
            moveTo(4.2f, 6.2f); quadTo(8.2f, 4.8f, 12f, 6.8f); quadTo(15.8f, 4.8f, 19.8f, 6.2f)
            lineTo(19.8f, 17.8f); quadTo(15.8f, 16.4f, 12f, 18.4f); quadTo(8.2f, 16.4f, 4.2f, 17.8f); close()
            moveTo(12f, 6.8f); lineTo(12f, 18.4f)
            moveTo(7.2f, 10.4f); lineTo(9.8f, 10.4f)
            moveTo(7.2f, 13.6f); lineTo(9.4f, 13.6f)
        }
    }

    val Lock: ImageVector by lazy {
        strokeIcon("Lock") {
            moveTo(7.2f, 11f); lineTo(16.8f, 11f); quadTo(18.5f, 11f, 18.5f, 12.7f)
            lineTo(18.5f, 18.2f); quadTo(18.5f, 19.9f, 16.8f, 19.9f)
            lineTo(7.2f, 19.9f); quadTo(5.5f, 19.9f, 5.5f, 18.2f)
            lineTo(5.5f, 12.7f); quadTo(5.5f, 11f, 7.2f, 11f); close()
            moveTo(8.6f, 11f); lineTo(8.6f, 8.1f)
            arcTo(3.4f, 3.4f, 0f, false, true, 15.4f, 8.1f); lineTo(15.4f, 11f)
        }
    }

    val Bell: ImageVector by lazy {
        strokeIcon("Bell") {
            moveTo(5.5f, 16.2f); lineTo(18.5f, 16.2f)
            moveTo(7.2f, 16.2f); lineTo(7.2f, 11.2f); arcTo(4.8f, 4.8f, 0f, false, true, 16.8f, 11.2f); lineTo(16.8f, 16.2f)
            moveTo(10.2f, 18.8f); arcTo(1.8f, 1.8f, 0f, false, false, 13.8f, 18.8f)
        }
    }

    val Savings: ImageVector by lazy {
        strokeIcon("Savings") {
            // 清晰易辨的钱罐/储蓄匣轮廓 + 顶口投币纹
            moveTo(9.5f, 4.6f); lineTo(14.5f, 4.6f)
            moveTo(12f, 4.6f); lineTo(12f, 8.2f)
            moveTo(7.4f, 8.6f); lineTo(16.6f, 8.6f)
            quadTo(19.6f, 8.6f, 19.6f, 12.2f); lineTo(19.6f, 16.4f)
            quadTo(19.6f, 19.6f, 16.4f, 19.6f); lineTo(7.6f, 19.6f)
            quadTo(4.4f, 19.6f, 4.4f, 16.4f); lineTo(4.4f, 12.2f)
            quadTo(4.4f, 8.6f, 7.4f, 8.6f); close()
            moveTo(9.2f, 13.8f); lineTo(14.8f, 13.8f)
            moveTo(12f, 11.4f); lineTo(12f, 16.2f)
        }
    }

    /** 向上导出/分享 */
    val ExportUp: ImageVector by lazy {
        strokeIcon("ExportUp") {
            moveTo(12f, 14.5f); lineTo(12f, 4.5f)
            moveTo(8.2f, 8.2f); lineTo(12f, 4.5f); lineTo(15.8f, 8.2f)
            moveTo(5f, 14f); lineTo(5f, 17.8f); quadTo(5f, 19.5f, 6.7f, 19.5f)
            lineTo(17.3f, 19.5f); quadTo(19f, 19.5f, 19f, 17.8f); lineTo(19f, 14f)
        }
    }

    /** 向下导入（修复账单导入箭头方向错反） */
    val ImportDown: ImageVector by lazy {
        strokeIcon("ImportDown") {
            moveTo(12f, 4.5f); lineTo(12f, 14.5f)
            moveTo(8.2f, 10.8f); lineTo(12f, 14.5f); lineTo(15.8f, 10.8f)
            moveTo(5f, 14f); lineTo(5f, 17.8f); quadTo(5f, 19.5f, 6.7f, 19.5f)
            lineTo(17.3f, 19.5f); quadTo(19f, 19.5f, 19f, 17.8f); lineTo(19f, 14f)
        }
    }

    val Sun: ImageVector by lazy {
        strokeIcon("Sun") {
            moveTo(12f, 8f); arcTo(4f, 4f, 0f, true, true, 11.99f, 8f); close()
            moveTo(12f, 3.2f); lineTo(12f, 4.8f)
            moveTo(12f, 19.2f); lineTo(12f, 20.8f)
            moveTo(3.2f, 12f); lineTo(4.8f, 12f)
            moveTo(19.2f, 12f); lineTo(20.8f, 12f)
            moveTo(5.8f, 5.8f); lineTo(7f, 7f)
            moveTo(17f, 17f); lineTo(18.2f, 18.2f)
            moveTo(18.2f, 5.8f); lineTo(17f, 7f)
            moveTo(7f, 17f); lineTo(5.8f, 18.2f)
        }
    }

    val Moon: ImageVector by lazy {
        strokeIcon("Moon") {
            moveTo(18.8f, 14.6f)
            arcTo(7.2f, 7.2f, 0f, true, true, 9.4f, 5.2f)
            arcTo(5.6f, 5.6f, 0f, false, false, 18.8f, 14.6f)
            close()
        }
    }

    val Wallet: ImageVector by lazy {
        strokeIcon("Wallet") {
            moveTo(5.5f, 6.2f); lineTo(18.5f, 6.2f); quadTo(20f, 6.2f, 20f, 7.7f)
            lineTo(20f, 17.3f); quadTo(20f, 18.8f, 18.5f, 18.8f)
            lineTo(5.5f, 18.8f); quadTo(4f, 18.8f, 4f, 17.3f)
            lineTo(4f, 7.7f); quadTo(4f, 6.2f, 5.5f, 6.2f); close()
            moveTo(15f, 11.2f); lineTo(20f, 11.2f); lineTo(20f, 14.6f); lineTo(15f, 14.6f)
            quadTo(13.8f, 14.6f, 13.8f, 12.9f); quadTo(13.8f, 11.2f, 15f, 11.2f); close()
        }
    }

    val Tag: ImageVector by lazy {
        strokeIcon("Tag") {
            moveTo(4.2f, 12f); lineTo(11.4f, 4.8f); quadTo(12.2f, 4f, 13.4f, 4f)
            lineTo(18.2f, 4f); quadTo(19.8f, 4f, 19.8f, 5.6f); lineTo(19.8f, 10.4f)
            quadTo(19.8f, 11.6f, 19f, 12.4f); lineTo(11.8f, 19.6f)
            quadTo(10.8f, 20.6f, 9.8f, 19.6f); lineTo(4.2f, 14f)
            quadTo(3.2f, 13f, 4.2f, 12f); close()
            moveTo(15.5f, 8.5f); lineTo(15.6f, 8.5f)
        }
    }

    val Repeat: ImageVector by lazy {
        strokeIcon("Repeat") {
            moveTo(6.2f, 9.5f); lineTo(18.5f, 9.5f)
            moveTo(15.5f, 6.5f); lineTo(18.5f, 9.5f); lineTo(15.5f, 12.5f)
            moveTo(17.8f, 14.5f); lineTo(5.5f, 14.5f)
            moveTo(8.5f, 11.5f); lineTo(5.5f, 14.5f); lineTo(8.5f, 17.5f)
        }
    }

    val BudgetGauge: ImageVector by lazy {
        strokeIcon("BudgetGauge") {
            moveTo(4.5f, 16.5f); arcTo(7.5f, 7.5f, 0f, true, true, 19.5f, 16.5f)
            moveTo(12f, 15.5f); lineTo(15.8f, 10.8f)
            moveTo(12f, 15.5f); arcTo(1.2f, 1.2f, 0f, true, true, 11.99f, 15.5f); close()
            moveTo(6.2f, 19.2f); lineTo(17.8f, 19.2f)
        }
    }

    val Palette: ImageVector by lazy {
        strokeIcon("Palette") {
            moveTo(12f, 4f); arcTo(8f, 8f, 0f, true, false, 19.6f, 14.5f)
            quadTo(19.9f, 13f, 18.2f, 13f); lineTo(16f, 13f)
            quadTo(14.5f, 13f, 14.5f, 11.4f); quadTo(14.5f, 10f, 15.8f, 9.4f)
            arcTo(8f, 8f, 0f, false, false, 12f, 4f); close()
            moveTo(8.5f, 10.2f); lineTo(8.6f, 10.2f)
            moveTo(11.8f, 8f); lineTo(11.9f, 8f)
            moveTo(8.2f, 14.2f); lineTo(8.3f, 14.2f)
        }
    }

    val Shield: ImageVector by lazy {
        strokeIcon("Shield") {
            moveTo(12f, 3.8f); lineTo(18.8f, 6.4f); lineTo(18.8f, 11.8f)
            quadTo(18.8f, 17.2f, 12f, 20.2f); quadTo(5.2f, 17.2f, 5.2f, 11.8f)
            lineTo(5.2f, 6.4f); close()
            moveTo(9.2f, 12.1f); lineTo(11.2f, 14.1f); lineTo(15f, 10f)
        }
    }

    val Vibrate: ImageVector by lazy {
        strokeIcon("Vibrate") {
            moveTo(9f, 5.2f); lineTo(15f, 5.2f); quadTo(16.2f, 5.2f, 16.2f, 6.4f)
            lineTo(16.2f, 17.6f); quadTo(16.2f, 18.8f, 15f, 18.8f)
            lineTo(9f, 18.8f); quadTo(7.8f, 18.8f, 7.8f, 17.6f)
            lineTo(7.8f, 6.4f); quadTo(7.8f, 5.2f, 9f, 5.2f); close()
            moveTo(4.8f, 8.8f); lineTo(4.8f, 15.2f)
            moveTo(19.2f, 8.8f); lineTo(19.2f, 15.2f)
        }
    }

    val ArchiveZip: ImageVector by lazy {
        strokeIcon("ArchiveZip") {
            moveTo(5.2f, 5f); lineTo(18.8f, 5f); quadTo(20f, 5f, 20f, 6.2f)
            lineTo(20f, 8.6f); lineTo(4f, 8.6f); lineTo(4f, 6.2f)
            quadTo(4f, 5f, 5.2f, 5f); close()
            moveTo(5.5f, 8.6f); lineTo(5.5f, 17.8f); quadTo(5.5f, 19.2f, 6.9f, 19.2f)
            lineTo(17.1f, 19.2f); quadTo(18.5f, 19.2f, 18.5f, 17.8f); lineTo(18.5f, 8.6f)
            moveTo(10f, 12.6f); lineTo(14f, 12.6f)
        }
    }

    val FileSheet: ImageVector by lazy {
        strokeIcon("FileSheet") {
            moveTo(6.5f, 4f); lineTo(14f, 4f); lineTo(18.5f, 8.5f); lineTo(18.5f, 18.4f)
            quadTo(18.5f, 20f, 16.9f, 20f); lineTo(6.5f, 20f)
            quadTo(5f, 20f, 5f, 18.4f); lineTo(5f, 5.6f)
            quadTo(5f, 4f, 6.5f, 4f); close()
            moveTo(13.8f, 4.2f); lineTo(13.8f, 8.8f); lineTo(18.4f, 8.8f)
            moveTo(8.5f, 12.5f); lineTo(15.2f, 12.5f)
            moveTo(8.5f, 16f); lineTo(15.2f, 16f)
        }
    }

    val UpdateArrow: ImageVector by lazy {
        strokeIcon("UpdateArrow") {
            moveTo(12f, 4.5f); arcTo(7.5f, 7.5f, 0f, true, true, 5.6f, 8.1f)
            moveTo(4.5f, 4.5f); lineTo(5.4f, 8.4f); lineTo(9.3f, 7.5f)
            moveTo(12f, 8.8f); lineTo(12f, 14.5f)
            moveTo(9.5f, 12.2f); lineTo(12f, 14.7f); lineTo(14.5f, 12.2f)
        }
    }

    val LabFlask: ImageVector by lazy {
        strokeIcon("LabFlask") {
            moveTo(9.5f, 4.5f); lineTo(14.5f, 4.5f)
            moveTo(10.2f, 4.5f); lineTo(10.2f, 10.2f); lineTo(5.5f, 17.8f)
            quadTo(4.8f, 19.2f, 6.4f, 19.2f); lineTo(17.6f, 19.2f)
            quadTo(19.2f, 19.2f, 18.5f, 17.8f); lineTo(13.8f, 10.2f); lineTo(13.8f, 4.5f)
            moveTo(8f, 14.8f); lineTo(16f, 14.8f)
        }
    }

    val Keyboard: ImageVector by lazy {
        strokeIcon("Keyboard") {
            moveTo(4.5f, 6.5f); lineTo(19.5f, 6.5f); quadTo(20.8f, 6.5f, 20.8f, 7.8f)
            lineTo(20.8f, 16.2f); quadTo(20.8f, 17.5f, 19.5f, 17.5f)
            lineTo(4.5f, 17.5f); quadTo(3.2f, 17.5f, 3.2f, 16.2f)
            lineTo(3.2f, 7.8f); quadTo(3.2f, 6.5f, 4.5f, 6.5f); close()
            moveTo(7.2f, 10.2f); lineTo(8.2f, 10.2f)
            moveTo(11.5f, 10.2f); lineTo(12.5f, 10.2f)
            moveTo(15.8f, 10.2f); lineTo(16.8f, 10.2f)
            moveTo(8.5f, 14f); lineTo(15.5f, 14f)
        }
    }

    // --- 分类精雕生活符号（圆润几何，收束锋利直角） ---

    val CatFood: ImageVector by lazy {
        strokeIcon("CatFood") {
            moveTo(4.8f, 11.4f); lineTo(19.2f, 11.4f)
            moveTo(5.6f, 11.4f); quadTo(5.6f, 18.2f, 12f, 18.2f); quadTo(18.4f, 18.2f, 18.4f, 11.4f)
            moveTo(8.8f, 19.8f); lineTo(15.2f, 19.8f)
            moveTo(9f, 5.2f); quadTo(10.2f, 6.6f, 9f, 8f)
            moveTo(12.5f, 4.6f); quadTo(13.7f, 6.2f, 12.5f, 7.8f)
            moveTo(15.8f, 5.4f); quadTo(17f, 6.7f, 15.8f, 8f)
        }
    }

    val CatMove: ImageVector by lazy {
        strokeIcon("CatMove") {
            moveTo(7f, 4.6f); lineTo(17f, 4.6f); quadTo(19f, 4.6f, 19f, 6.6f)
            lineTo(19f, 14.8f); quadTo(19f, 16.6f, 17f, 16.6f); lineTo(7f, 16.6f)
            quadTo(5f, 16.6f, 5f, 14.8f); lineTo(5f, 6.6f); quadTo(5f, 4.6f, 7f, 4.6f); close()
            moveTo(5f, 11.2f); lineTo(19f, 11.2f)
            moveTo(8.4f, 14f); lineTo(8.6f, 14f)
            moveTo(15.4f, 14f); lineTo(15.6f, 14f)
            moveTo(7.8f, 19.8f); lineTo(9.4f, 16.6f)
            moveTo(16.2f, 19.8f); lineTo(14.6f, 16.6f)
        }
    }

    val CatDigital: ImageVector by lazy {
        strokeIcon("CatDigital") {
            moveTo(8.2f, 3.8f); lineTo(15.8f, 3.8f); quadTo(17.5f, 3.8f, 17.5f, 5.5f)
            lineTo(17.5f, 18.5f); quadTo(17.5f, 20.2f, 15.8f, 20.2f); lineTo(8.2f, 20.2f)
            quadTo(6.5f, 20.2f, 6.5f, 18.5f); lineTo(6.5f, 5.5f); quadTo(6.5f, 3.8f, 8.2f, 3.8f); close()
            moveTo(10.8f, 17.2f); lineTo(13.2f, 17.2f)
        }
    }

    val CatHome: ImageVector by lazy {
        strokeIcon("CatHome") {
            moveTo(3.8f, 11.2f); lineTo(12f, 4.5f); lineTo(20.2f, 11.2f)
            moveTo(6.2f, 9.8f); lineTo(6.2f, 18.2f); quadTo(6.2f, 19.6f, 7.6f, 19.6f)
            lineTo(16.4f, 19.6f); quadTo(17.8f, 19.6f, 17.8f, 18.2f); lineTo(17.8f, 9.8f)
            moveTo(10.2f, 19.6f); lineTo(10.2f, 14.8f); quadTo(10.2f, 13.8f, 11.2f, 13.8f)
            lineTo(12.8f, 13.8f); quadTo(13.8f, 13.8f, 13.8f, 14.8f); lineTo(13.8f, 19.6f)
        }
    }

    val CatFun: ImageVector by lazy {
        strokeIcon("CatFun") {
            moveTo(6f, 6.2f); lineTo(18f, 6.2f); quadTo(20f, 6.2f, 20f, 8.2f)
            lineTo(20f, 10.4f); arcTo(1.6f, 1.6f, 0f, false, false, 20f, 13.6f)
            lineTo(20f, 15.8f); quadTo(20f, 17.8f, 18f, 17.8f); lineTo(6f, 17.8f)
            quadTo(4f, 17.8f, 4f, 15.8f); lineTo(4f, 13.6f)
            arcTo(1.6f, 1.6f, 0f, false, false, 4f, 10.4f); lineTo(4f, 8.2f)
            quadTo(4f, 6.2f, 6f, 6.2f); close()
            moveTo(12f, 9.6f); lineTo(12.8f, 11.2f); lineTo(14.5f, 11.5f)
            lineTo(13.2f, 12.7f); lineTo(13.5f, 14.4f); lineTo(12f, 13.5f)
            lineTo(10.5f, 14.4f); lineTo(10.8f, 12.7f); lineTo(9.5f, 11.5f)
            lineTo(11.2f, 11.2f); close()
        }
    }

    val CatSocial: ImageVector by lazy {
        strokeIcon("CatSocial") {
            moveTo(5.8f, 9.5f); lineTo(13.8f, 9.5f); lineTo(13.2f, 15.6f)
            quadTo(12.9f, 18f, 9.8f, 18f); quadTo(6.7f, 18f, 6.4f, 15.6f); close()
            moveTo(13.8f, 11.2f); lineTo(15.6f, 11.2f); quadTo(17.5f, 11.2f, 17.5f, 13f)
            quadTo(17.5f, 14.8f, 15.4f, 14.8f); lineTo(13.4f, 14.8f)
            moveTo(8.4f, 5.2f); quadTo(9.4f, 6.4f, 8.4f, 7.6f)
            moveTo(11.4f, 5.2f); quadTo(12.4f, 6.4f, 11.4f, 7.6f)
        }
    }

    val CatLearn: ImageVector by lazy {
        strokeIcon("CatLearn") {
            moveTo(4.2f, 6f); quadTo(8.2f, 4.8f, 12f, 6.8f); quadTo(15.8f, 4.8f, 19.8f, 6f)
            lineTo(19.8f, 18.2f); quadTo(15.8f, 17f, 12f, 19f); quadTo(8.2f, 17f, 4.2f, 18.2f); close()
            moveTo(12f, 6.8f); lineTo(12f, 19f)
        }
    }

    val CatIncome: ImageVector by lazy {
        strokeIcon("CatIncome") {
            moveTo(12f, 4.5f); arcTo(7.5f, 7.5f, 0f, true, true, 11.99f, 4.5f); close()
            moveTo(15f, 9f); lineTo(9f, 15f)
            moveTo(9f, 10.6f); lineTo(9f, 15f); lineTo(13.4f, 15f)
        }
    }

    val CatTransfer: ImageVector by lazy {
        strokeIcon("CatTransfer") {
            moveTo(5f, 9.2f); lineTo(19f, 9.2f)
            moveTo(15.5f, 5.8f); lineTo(19f, 9.2f); lineTo(15.5f, 12.6f)
            moveTo(19f, 15.2f); lineTo(5f, 15.2f)
            moveTo(8.5f, 11.8f); lineTo(5f, 15.2f); lineTo(8.5f, 18.6f)
        }
    }

    /** 其他：温润玉石菱形 */
    val CatOther: ImageVector by lazy {
        strokeIcon("CatOther") {
            moveTo(12f, 4.8f); quadTo(12.8f, 4.8f, 13.4f, 5.4f); lineTo(18.6f, 10.6f)
            quadTo(19.2f, 11.2f, 19.2f, 12f); quadTo(19.2f, 12.8f, 18.6f, 13.4f)
            lineTo(13.4f, 18.6f); quadTo(12.8f, 19.2f, 12f, 19.2f)
            quadTo(11.2f, 19.2f, 10.6f, 18.6f); lineTo(5.4f, 13.4f)
            quadTo(4.8f, 12.8f, 4.8f, 12f); quadTo(4.8f, 11.2f, 5.4f, 10.6f)
            lineTo(10.6f, 5.4f); quadTo(11.2f, 4.8f, 12f, 4.8f); close()
            moveTo(12f, 10f); lineTo(12f, 14f)
            moveTo(10f, 12f); lineTo(14f, 12f)
        }
    }

    fun forCategory(iconKey: String?): ImageVector = when (iconKey?.lowercase()) {
        "food", "utensils" -> CatFood
        "move", "train-front" -> CatMove
        "digital", "smartphone" -> CatDigital
        "home" -> CatHome
        "fun", "ticket" -> CatFun
        "social", "users", "coffee" -> CatSocial
        "learn", "book-open" -> CatLearn
        "income", "arrow-down-left", "briefcase-business", "plus" -> CatIncome
        "swapmoney", "arrow-right-left" -> CatTransfer
        "savings" -> Savings
        "star" -> Star
        "tag" -> Tag
        "wallet" -> Wallet
        else -> CatOther
    }
}
