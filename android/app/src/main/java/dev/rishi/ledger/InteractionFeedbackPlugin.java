package dev.rishi.ledger;

import android.content.Context;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.view.HapticFeedbackConstants;
import android.view.SoundEffectConstants;
import android.view.View;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "InteractionFeedback")
public class InteractionFeedbackPlugin extends Plugin {

    @PluginMethod
    public void feedback(PluginCall call) {
        String kind = call.getString("kind");
        Boolean sound = call.getBoolean("sound");
        Boolean haptics = call.getBoolean("haptics");
        if (kind == null || sound == null || haptics == null) {
            call.reject("kind, sound and haptics are required");
            return;
        }

        getBridge().executeOnMainThread(() -> {
            View view = getBridge().getWebView();
            if (haptics) {
                boolean vibrated = vibrateDirect(kind);
                if (!vibrated) {
                    view.performHapticFeedback(hapticFor(kind), HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING);
                }
            }
            if (sound) {
                view.playSoundEffect(soundFor(kind));
            }
            call.resolve();
        });
    }

    private boolean vibrateDirect(String kind) {
        try {
            Context context = getContext();
            if (context == null) return false;
            Vibrator vibrator = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager manager = (VibratorManager) context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                if (manager != null) vibrator = manager.getDefaultVibrator();
            } else {
                vibrator = (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (vibrator == null || !vibrator.hasVibrator()) return false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                int effectId = switch (kind) {
                    case "stamp", "shibaoCombo3", "shibaoGrab", "shibaoLand", "delete" -> VibrationEffect.EFFECT_HEAVY_CLICK;
                    case "complete", "syncDone", "coin", "shibaoCheer" -> VibrationEffect.EFFECT_DOUBLE_CLICK;
                    case "swipeThreshold" -> VibrationEffect.EFFECT_TICK;
                    default -> VibrationEffect.EFFECT_TICK;
                };
                vibrator.vibrate(VibrationEffect.createPredefined(effectId));
                return true;
            }
            long ms = switch (kind) {
                case "stamp", "shibaoCombo3", "shibaoGrab", "shibaoLand", "delete" -> 22L;
                case "complete", "syncDone", "coin", "shibaoCheer" -> 18L;
                case "swipeThreshold" -> 14L;
                default -> 10L;
            };
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE));
            } else {
                vibrator.vibrate(ms);
            }
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static int hapticFor(String kind) {
        return switch (kind) {
            case "delete" -> Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                ? HapticFeedbackConstants.REJECT : HapticFeedbackConstants.LONG_PRESS;
            case "complete", "syncDone", "coin", "shibaoCheer" -> Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.VIRTUAL_KEY;
            case "swipeThreshold" -> Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE
                ? HapticFeedbackConstants.GESTURE_THRESHOLD_ACTIVATE : HapticFeedbackConstants.VIRTUAL_KEY;
            case "stamp", "shibaoCombo3", "shibaoGrab", "shibaoLand" -> HapticFeedbackConstants.LONG_PRESS;
            default -> HapticFeedbackConstants.KEYBOARD_TAP;
        };
    }

    private static int soundFor(String kind) {
        return switch (kind) {
            case "coin", "complete", "shibaoCheer", "shibaoCombo3" -> SoundEffectConstants.NAVIGATION_UP;
            case "delete", "shibaoLand" -> SoundEffectConstants.NAVIGATION_DOWN;
            default -> SoundEffectConstants.CLICK;
        };
    }
}
