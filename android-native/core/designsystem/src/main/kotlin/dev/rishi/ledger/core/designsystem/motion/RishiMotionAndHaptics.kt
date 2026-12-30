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
import androidx.compose.animation.core.AnimationSpec
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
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
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext

val LocalReducedMotion = staticCompositionLocalOf { false }

object RishiMotion {
    fun <T> snappy(reducedMotion: Boolean = false): AnimationSpec<T> =
        if (reducedMotion) snap() else spring(dampingRatio = 0.85f, stiffness = 550f)

    fun <T> expressive(reducedMotion: Boolean = false): AnimationSpec<T> =
        if (reducedMotion) snap() else spring(dampingRatio = 0.78f, stiffness = 380f)

    fun <T> gentle(reducedMotion: Boolean = false): AnimationSpec<T> =
        if (reducedMotion) snap() else spring(dampingRatio = 0.92f, stiffness = 240f)

    fun isReducedMotion(context: Context): Boolean = runCatching {
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    }.getOrDefault(false)
}

/**
 * 轻量按压微缩反馈：仅在显式按键/主按钮上使用，遵循系统减弱动效设置。
 */
fun Modifier.rishiPressScale(
    interactionSource: InteractionSource,
    pressedScale: Float = 0.96f,
): Modifier = composed {
    val reducedMotion = LocalReducedMotion.current
    val pressed by interactionSource.collectIsPressedAsState()
    val scale by animateFloatAsState(
        targetValue = if (pressed && !reducedMotion) pressedScale else 1f,
        animationSpec = RishiMotion.snappy(reducedMotion),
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
