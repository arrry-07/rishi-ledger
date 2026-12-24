package dev.rishi.ledger;

import android.graphics.Color;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "SystemBarTheme")
public class SystemBarThemePlugin extends Plugin {

    @PluginMethod
    public void apply(PluginCall call) {
        String statusHex = call.getString("statusBarColor");
        String navHex = call.getString("navigationBarColor");
        Boolean dark = call.getBoolean("dark");
        if (statusHex == null || navHex == null || dark == null) {
            call.reject("statusBarColor, navigationBarColor, and dark are required");
            return;
        }
        final int statusColor;
        final int navColor;
        try {
            statusColor = Color.parseColor(statusHex);
            navColor = Color.parseColor(navHex);
        } catch (IllegalArgumentException e) {
            call.reject("Invalid color format", e);
            return;
        }

        if (getActivity() instanceof MainActivity) {
            MainActivity activity = (MainActivity) getActivity();
            getBridge().executeOnMainThread(() -> {
                activity.applySystemBarTheme(statusColor, navColor, dark);
                call.resolve();
            });
        } else {
            call.resolve();
        }
    }
}
