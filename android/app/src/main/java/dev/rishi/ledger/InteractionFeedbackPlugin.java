package dev.rishi.ledger;

import android.os.Build;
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
            // View 使用系统的触觉与按键音设置，无需申请 VIBRATE 权限。
            View view = getBridge().getWebView();
            if (haptics) view.performHapticFeedback(hapticFor(kind));
            if (sound) view.playSoundEffect(soundFor(kind));
            call.resolve();
        });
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
