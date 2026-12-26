package dev.rishi.ledger;

import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final String PREFS_NAME = "rishi_system_bars";
    private static final String KEY_STATUS_COLOR = "status_color";
    private static final String KEY_NAV_COLOR = "nav_color";
    private static final String KEY_DARK = "dark";

    // 默认与纸本主题一致，避免冷启动瞬间闪出系统默认底色
    private static final int DEFAULT_STATUS_COLOR = Color.parseColor("#faf7f2");
    private static final int DEFAULT_NAV_COLOR = Color.parseColor("#faf7f2");

    private int lastStatusColor = DEFAULT_STATUS_COLOR;
    private int lastNavColor = DEFAULT_NAV_COLOR;
    private boolean lastDark = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SystemBarThemePlugin.class);
        registerPlugin(ExternalBrowserPlugin.class);
        registerPlugin(InteractionFeedbackPlugin.class);
        registerPlugin(AutoBookkeepingPlugin.class);
        registerPlugin(AppUpdatePlugin.class);
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        lastStatusColor = prefs.getInt(KEY_STATUS_COLOR, DEFAULT_STATUS_COLOR);
        lastNavColor = prefs.getInt(KEY_NAV_COLOR, DEFAULT_NAV_COLOR);
        lastDark = prefs.getBoolean(KEY_DARK, false);
        super.onCreate(savedInstanceState);
        configureNativeWebView();
        applyNativeSystemBars(lastStatusColor, lastNavColor, lastDark);
    }

    @Override
    public void onConfigurationChanged(@NonNull Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        configureNativeWebView();
        // Capacitor SystemBars 会在配置变化时将 DecorView 重置为系统 windowBackground，这里立刻恢复当前主题色
        applyNativeSystemBars(lastStatusColor, lastNavColor, lastDark);
    }

    private void configureNativeWebView() {
        if (bridge == null) return;
        WebView webView = bridge.getWebView();
        if (webView == null) return;
        WebSettings settings = webView.getSettings();
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setTextZoom(100);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
    }

    public void applySystemBarTheme(int statusColor, int navColor, boolean dark) {
        lastStatusColor = statusColor;
        lastNavColor = navColor;
        lastDark = dark;
        getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
            .edit()
            .putInt(KEY_STATUS_COLOR, statusColor)
            .putInt(KEY_NAV_COLOR, navColor)
            .putBoolean(KEY_DARK, dark)
            .apply();
        applyNativeSystemBars(statusColor, navColor, dark);
    }

    @SuppressWarnings("deprecation")
    private void applyNativeSystemBars(int statusColor, int navColor, boolean dark) {
        Window window = getWindow();
        if (window == null) return;
        View decorView = window.getDecorView();

        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decorView);
        if (controller != null) {
            controller.setAppearanceLightStatusBars(!dark);
            controller.setAppearanceLightNavigationBars(!dark);
        }

        decorView.setBackground(new SplitSystemBarsDrawable(statusColor, navColor));

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            window.clearFlags(
                WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS | WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION
            );
            window.setStatusBarColor(statusColor);
            window.setNavigationBarColor(navColor);
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setNavigationBarContrastEnforced(false);
            window.setStatusBarContrastEnforced(false);
        }

        if (bridge != null) {
            WebView webView = bridge.getWebView();
            if (webView != null) {
                webView.setBackgroundColor(statusColor);
            }
        }
    }

    /** 上半绘制状态栏背景色（--bg），下半绘制导航条背景色（--sf），兼容 WebView 内边距与全屏过渡。 */
    private static final class SplitSystemBarsDrawable extends Drawable {
        private final Paint topPaint = new Paint();
        private final Paint bottomPaint = new Paint();

        SplitSystemBarsDrawable(int statusColor, int navColor) {
            topPaint.setColor(statusColor);
            bottomPaint.setColor(navColor);
        }

        @Override
        public void draw(@NonNull Canvas canvas) {
            Rect bounds = getBounds();
            int midY = bounds.top + bounds.height() / 2;
            canvas.drawRect(bounds.left, bounds.top, bounds.right, midY, topPaint);
            canvas.drawRect(bounds.left, midY, bounds.right, bounds.bottom, bottomPaint);
        }

        @Override
        public void setAlpha(int alpha) {
            topPaint.setAlpha(alpha);
            bottomPaint.setAlpha(alpha);
        }

        @Override
        public void setColorFilter(@Nullable ColorFilter colorFilter) {
            topPaint.setColorFilter(colorFilter);
            bottomPaint.setColorFilter(colorFilter);
        }

        @Override
        public int getOpacity() {
            return PixelFormat.OPAQUE;
        }
    }
}
