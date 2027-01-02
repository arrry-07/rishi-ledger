package dev.rishi.ledger.core.designsystem.motion

import android.content.Context
import android.database.ContentObserver
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.Settings
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.AnimationSpec
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.FiniteAnimationSpec
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.interaction.InteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext

val LocalReducedMotion = staticCompositionLocalOf { false }

object RishiMotion {
    // 命名三次贝塞尔缓动常量（对齐日拾宣纸物理质感与 Emil ease-out 纪律）
    val StandardPaper = CubicBezierEasing(0.20f, 0.70f, 0.20f, 1.00f)
    val EmphasizedDecel = CubicBezierEasing(0.23f, 1.00f, 0.32f, 1.00f)
    val ExitAccel = CubicBezierEasing(0.40f, 0.00f, 1.00f, 1.00f)
    val DrawerEase = CubicBezierEasing(0.32f, 0.72f, 0.00f, 1.00f)

    // 统一时长令牌（所有高频 UI 过渡 ≤ 280ms，退场快于进场）
    const val FAST_MS = 140
    const val STANDARD_MS = 200
    const val EXIT_MS = 130
    const val EMPHASIZED_MS = 260

    fun <T> snappy(reducedMotion: Boolean = false): FiniteAnimationSpec<T> =
        if (reducedMotion) snap() else spring(dampingRatio = 0.85f, stiffness = 550f)

    fun <T> expressive(reducedMotion: Boolean = false): FiniteAnimationSpec<T> =
        if (reducedMotion) snap() else spring(dampingRatio = 0.78f, stiffness = 380f)

    fun <T> gentle(reducedMotion: Boolean = false): FiniteAnimationSpec<T> =
        if (reducedMotion) snap() else spring(dampingRatio = 0.92f, stiffness = 240f)

    fun <T> tweenPaper(reducedMotion: Boolean = false, durationMs: Int = STANDARD_MS): FiniteAnimationSpec<T> =
        if (reducedMotion) snap() else tween(durationMillis = durationMs, easing = StandardPaper)

    fun <T> tweenDecel(reducedMotion: Boolean = false, durationMs: Int = STANDARD_MS): FiniteAnimationSpec<T> =
        if (reducedMotion) snap() else tween(durationMillis = durationMs, easing = EmphasizedDecel)

    fun <T> tweenExit(reducedMotion: Boolean = false, durationMs: Int = EXIT_MS): FiniteAnimationSpec<T> =
        if (reducedMotion) snap() else tween(durationMillis = durationMs, easing = ExitAccel)

    fun expandEnter(reducedMotion: Boolean): EnterTransition =
        if (reducedMotion) EnterTransition.None else {
            expandVertically(
                animationSpec = tween(EMPHASIZED_MS, easing = EmphasizedDecel),
                expandFrom = Alignment.Top,
            ) + fadeIn(animationSpec = tween(STANDARD_MS, easing = StandardPaper))
        }

    fun expandExit(reducedMotion: Boolean): ExitTransition =
        if (reducedMotion) ExitTransition.None else {
            shrinkVertically(
                animationSpec = tween(EXIT_MS + 40, easing = ExitAccel),
                shrinkTowards = Alignment.Top,
            ) + fadeOut(animationSpec = tween(EXIT_MS, easing = ExitAccel))
        }

    fun fadeEnter(reducedMotion: Boolean): EnterTransition =
        if (reducedMotion) EnterTransition.None else fadeIn(tween(STANDARD_MS, easing = StandardPaper))

    fun fadeExit(reducedMotion: Boolean): ExitTransition =
        if (reducedMotion) ExitTransition.None else fadeOut(tween(EXIT_MS, easing = ExitAccel))

    fun dialogEnter(reducedMotion: Boolean): EnterTransition =
        if (reducedMotion) EnterTransition.None else {
            scaleIn(
                initialScale = 0.95f,
                animationSpec = tween(STANDARD_MS, easing = EmphasizedDecel),
            ) + fadeIn(animationSpec = tween(FAST_MS, easing = StandardPaper))
        }

    fun dialogExit(reducedMotion: Boolean): ExitTransition =
        if (reducedMotion) ExitTransition.None else {
            scaleOut(
                targetScale = 0.96f,
                animationSpec = tween(EXIT_MS, easing = ExitAccel),
            ) + fadeOut(animationSpec = tween(EXIT_MS, easing = ExitAccel))
        }

    fun isReducedMotion(context: Context): Boolean = runCatching {
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    }.getOrDefault(false)
}

/**
 * 轻量按压微缩反馈：遵循 Emil 0.95–0.98 缩放纪律与系统减弱动效设置。
 */
fun Modifier.rishiPressScale(
    interactionSource: InteractionSource,
    pressedScale: Float = 0.96f,
    enabled: Boolean = true,
): Modifier = composed {
    val reducedMotion = LocalReducedMotion.current
    val pressed by interactionSource.collectIsPressedAsState()
    val scale by animateFloatAsState(
        targetValue = if (enabled && pressed && !reducedMotion) pressedScale else 1f,
        animationSpec = if (reducedMotion) snap() else tween(RishiMotion.FAST_MS, easing = RishiMotion.EmphasizedDecel),
        label = "RishiPressScale",
    )
    this.graphicsLayer(scaleX = scale, scaleY = scale)
}

enum class RishiHapticTier {
    KEY_TAP,
    THRESHOLD,
    COMMIT,
    WARNING,
}

@Immutable
class RishiHapticsController(
    private val context: Context?,
    val enabled: Boolean,
) {
    private val vibrator: Vibrator? by lazy {
        val ctx = context ?: return@lazy null
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            (ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            ctx.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }
    }

    fun perform(tier: RishiHapticTier) {
        if (!enabled) return
        val v = vibrator ?: return
        if (!v.hasVibrator()) return
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                when (tier) {
                    RishiHapticTier.KEY_TAP -> {
                        if (v.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_LOW_TICK)) {
                            v.vibrate(
                                VibrationEffect.startComposition()
                                    .addPrimitive(VibrationEffect.Composition.PRIMITIVE_LOW_TICK, 0.55f)
                                    .compose()
                            )
                        } else {
                            v.vibrate(VibrationEffect.createOneShot(8L, 45))
                        }
                    }
                    RishiHapticTier.THRESHOLD -> {
                        if (v.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_TICK)) {
                            v.vibrate(
                                VibrationEffect.startComposition()
                                    .addPrimitive(VibrationEffect.Composition.PRIMITIVE_TICK, 0.75f)
                                    .compose()
                            )
                        } else {
                            v.vibrate(VibrationEffect.createOneShot(14L, 90))
                        }
                    }
                    RishiHapticTier.COMMIT -> {
                        if (v.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_THUD)) {
                            v.vibrate(
                                VibrationEffect.startComposition()
                                    .addPrimitive(VibrationEffect.Composition.PRIMITIVE_THUD, 0.85f)
                                    .compose()
                            )
                        } else {
                            v.vibrate(VibrationEffect.createOneShot(22L, 140))
                        }
                    }
                    RishiHapticTier.WARNING -> {
                        v.vibrate(VibrationEffect.createWaveform(longArrayOf(0L, 18L, 45L, 24L), intArrayOf(0, 150, 0, 190), -1))
                    }
                }
            } else {
                val effect = when (tier) {
                    RishiHapticTier.KEY_TAP -> VibrationEffect.createOneShot(8L, 45)
                    RishiHapticTier.THRESHOLD -> VibrationEffect.createOneShot(14L, 90)
                    RishiHapticTier.COMMIT -> VibrationEffect.createOneShot(22L, 140)
                    RishiHapticTier.WARNING -> VibrationEffect.createWaveform(longArrayOf(0L, 18L, 45L, 24L), -1)
                }
                v.vibrate(effect)
            }
        }
    }
}

val LocalRishiHaptics = staticCompositionLocalOf { RishiHapticsController(null, false) }

@Composable
fun rememberReducedMotionState(): Boolean {
    val context = LocalContext.current
    var reduced by remember(context) { mutableStateOf(RishiMotion.isReducedMotion(context)) }
    DisposableEffect(context) {
        val resolver = context.contentResolver
        val uri = Settings.Global.getUriFor(Settings.Global.ANIMATOR_DURATION_SCALE)
        val observer = object : ContentObserver(Handler(Looper.getMainLooper())) {
            override fun onChange(selfChange: Boolean) {
                reduced = RishiMotion.isReducedMotion(context)
            }
        }
        if (uri != null) {
            runCatching { resolver.registerContentObserver(uri, false, observer) }
        }
        onDispose {
            runCatching { resolver.unregisterContentObserver(observer) }
        }
    }
    return reduced
}

@Composable
fun ProvideRishiHaptics(
    enabled: Boolean,
    content: @Composable () -> Unit,
) {
    val context = LocalContext.current
    val controller = remember(context, enabled) { RishiHapticsController(context.applicationContext, enabled) }
    CompositionLocalProvider(
        LocalRishiHaptics provides controller,
        content = content,
    )
}
