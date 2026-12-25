package dev.rishi.ledger;

import android.app.ActivityManager;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.os.Build;
import android.os.UserManager;
import android.provider.Settings;
import android.util.Log;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.lang.ref.WeakReference;
import java.security.GeneralSecurityException;
import org.json.JSONException;
import org.json.JSONObject;

@CapacitorPlugin(name = "AutoBookkeeping")
public class AutoBookkeepingPlugin extends Plugin {

    private static volatile WeakReference<AutoBookkeepingPlugin> foreground = new WeakReference<>(null);

    @Override
    protected void handleOnResume() {
        foreground = new WeakReference<>(this);
    }

    @Override
    protected void handleOnPause() {
        if (foreground.get() == this) foreground.clear();
    }

    @Override
    protected void handleOnDestroy() {
        if (foreground.get() == this) foreground.clear();
    }

    static void onQueued(JSONObject item, int pendingCount) {
        AutoBookkeepingPlugin plugin = foreground.get();
        if (plugin == null) return;
        plugin.getBridge().executeOnMainThread(() -> {
            if (foreground.get() == plugin) {
                JSObject event = new JSObject();
                event.put("item", item);
                event.put("pendingCount", pendingCount);
                plugin.notifyListeners("notificationReceived", event);
            }
        });
    }

    private boolean supported() {
        UserManager users = getContext().getSystemService(UserManager.class);
        ActivityManager activity = getContext().getSystemService(ActivityManager.class);
        boolean managed = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && users != null && users.isManagedProfile();
        boolean unsupportedLowRam = Build.VERSION.SDK_INT <= Build.VERSION_CODES.Q && activity != null && activity.isLowRamDevice();
        return !managed && !unsupportedLowRam;
    }

    private boolean granted() {
        ComponentName service = new ComponentName(getContext(), AutoBookkeepingNotificationService.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            return getContext().getSystemService(NotificationManager.class).isNotificationListenerAccessGranted(service);
        }
        String components = Settings.Secure.getString(getContext().getContentResolver(), "enabled_notification_listeners");
        if (components == null) return false;
        for (String component : components.split(":")) {
            if (service.equals(ComponentName.unflattenFromString(component))) return true;
        }
        return false;
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        try {
            JSObject status = JSObject.fromJSONObject(AutoBookkeepingNotificationService.readStatus(getContext()));
            boolean supported = supported();
            status.put("supported", supported);
            status.put("granted", supported && granted());
            call.resolve(status);
        } catch (GeneralSecurityException | IOException | JSONException error) {
            rejectQueueError(call, "read status", error);
        }
    }

    @PluginMethod
    public void openPermissionSettings(PluginCall call) {
        if (!supported()) {
            call.unavailable("Notification access is unavailable on this device");
            return;
        }
        getBridge().executeOnMainThread(() -> {
            try {
                getActivity().startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS));
                call.resolve();
            } catch (ActivityNotFoundException unavailable) {
                call.unavailable("Notification access settings are unavailable on this device");
            }
        });
    }

    @PluginMethod
    public void configure(PluginCall call) {
        Boolean enabled = call.getBoolean("enabled");
        JSArray packages = call.getArray("packages");
        JSArray keywords = call.getArray("ignoreKeywords");
        if (enabled == null || packages == null || keywords == null) {
            call.reject("enabled, packages and ignoreKeywords are required");
            return;
        }
        try {
            AutoBookkeepingNotificationService.configure(getContext(), enabled, packages, keywords);
            call.resolve();
        } catch (GeneralSecurityException | IOException | JSONException error) {
            rejectQueueError(call, "configure", error);
        }
    }

    @PluginMethod
    public void drainPending(PluginCall call) {
        try {
            JSObject result = new JSObject();
            result.put("items", AutoBookkeepingNotificationService.drainPending(getContext()));
            call.resolve(result);
        } catch (GeneralSecurityException | IOException | JSONException error) {
            rejectQueueError(call, "drain", error);
        }
    }

    @PluginMethod
    public void clearPending(PluginCall call) {
        try {
            AutoBookkeepingNotificationService.clearPending(getContext());
            call.resolve();
        } catch (GeneralSecurityException | IOException | JSONException error) {
            rejectQueueError(call, "clear", error);
        }
    }

    private static void rejectQueueError(PluginCall call, String operation, Exception error) {
        Log.e("RishiAutoBook", "Could not " + operation + " payment queue: " + error.getClass().getSimpleName());
        call.reject("Could not " + operation + " payment queue", "AUTO_BOOK_QUEUE_ERROR");
    }
}
