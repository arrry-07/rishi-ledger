package dev.rishi.ledger;

import android.graphics.Color;
import android.graphics.Rect;
import com.getcapacitor.JSArray;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

@CapacitorPlugin(name = "SystemBarTheme")
public class SystemBarThemePlugin extends Plugin {

    @PluginMethod
    public void apply(PluginCall call) {
        String statusHex = call.getString("statusBarColor");
        String navHex = call.getString("navigationBarColor");
        Boolean dark = call.getBoolean("dark");
        boolean persist = call.getBoolean("persist", true);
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
                activity.applySystemBarTheme(statusColor, navColor, dark, persist);
                call.resolve();
            });
        } else {
            call.resolve();
        }
    }

    @PluginMethod
    public void setGestureExclusionRects(PluginCall call) {
        if (!(getActivity() instanceof MainActivity)) {
            call.resolve();
            return;
        }
        MainActivity activity = (MainActivity) getActivity();
        float density = activity.getResources().getDisplayMetrics().density;
        JSArray rawRects = call.getArray("rects");
        List<Rect> rects = new ArrayList<>();
        if (rawRects != null) {
            for (int i = 0; i < rawRects.length(); i++) {
                JSONObject item = rawRects.optJSONObject(i);
                if (item == null) continue;
                int left = Math.max(0, Math.round((float) item.optDouble("left", 0) * density));
                int top = Math.max(0, Math.round((float) item.optDouble("top", 0) * density));
                int right = Math.max(left, Math.round((float) item.optDouble("right", 0) * density));
                int bottom = Math.max(top, Math.round((float) item.optDouble("bottom", 0) * density));
                if (right > left && bottom > top) {
                    rects.add(new Rect(left, top, right, bottom));
                }
            }
        }
        getBridge().executeOnMainThread(() -> {
            activity.setGestureExclusionRects(rects);
            call.resolve();
        });
    }
}
