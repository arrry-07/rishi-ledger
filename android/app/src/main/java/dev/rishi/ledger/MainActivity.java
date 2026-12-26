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
import android.view.ViewTreeObserver;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import java.io.File;
import java.util.Collections;
import java.util.List;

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
    private Boolean lastImeOpen = null;
    private ViewTreeObserver.OnGlobalLayoutListener imeLayoutListener;
    private WebViewListener imeWebViewListener;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // 原生壳直接加载 APK 内置静态资源，在 Chromium WebView 初始化前清理旧版本遗留的 Service Worker，
        // 避免覆装升级后的首次冷启动被旧版 PWA 缓存劫持；绝不触碰 IndexedDB 与 Local Storage。
        purgeLegacyServiceWorkerCache();

        registerPlugin(SystemBarThemePlugin.class);
        registerPlugin(ExternalBrowserPlugin.class);
        registerPlugin(InteractionFeedbackPlugin.class);
        registerPlugin(AutoBookkeepingPlugin.class);
        registerPlugin(AppUpdatePlugin.class);
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        lastStatusColor = prefs.getInt(KEY_STATUS_COLOR, DEFAULT_STATUS_COLOR);
        lastNavColor = prefs.getInt(KEY_NAV_COLOR, DEFAULT_NAV_COLOR);
        lastDark = prefs.getBoolean(KEY_DARK, false);
        // v0.2.4 纸本主题曾把底部手势栏写入 #ffffff，升级后自动迁回纸本底色（瑞士主题状态栏为 #ffffff 不受影响）
        if (!lastDark && lastStatusColor == DEFAULT_STATUS_COLOR && lastNavColor == Color.WHITE) {
            lastNavColor = DEFAULT_NAV_COLOR;
            prefs.edit().putInt(KEY_NAV_COLOR, lastNavColor).apply();
        }
        super.onCreate(savedInstanceState);
        configureNativeWebView();
        installImeVisibilityBridge();
        applyNativeSystemBars(lastStatusColor, lastNavColor, lastDark);
        scheduleSystemBarsReapply();
    }

    @Override
    public void onResume() {
        super.onResume();
        scheduleSystemBarsReapply();
    }

    @Override
    public void onDestroy() {
        View decorView = getWindow() != null ? getWindow().getDecorView() : null;
        if (decorView != null && imeLayoutListener != null) {
            ViewTreeObserver observer = decorView.getViewTreeObserver();
            if (observer.isAlive()) {
                observer.removeOnGlobalLayoutListener(imeLayoutListener);
            }
            imeLayoutListener = null;
        }
        if (bridge != null && imeWebViewListener != null) {
            bridge.removeWebViewListener(imeWebViewListener);
            imeWebViewListener = null;
        }
        super.onDestroy();
    }

    @Override
    public void onConfigurationChanged(@NonNull Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        configureNativeWebView();
        // Capacitor SystemBars 会在配置变化时将 DecorView 重置为系统 windowBackground，这里立刻恢复当前主题色
        applyNativeSystemBars(lastStatusColor, lastNavColor, lastDark);
        scheduleSystemBarsReapply();
    }

    private void purgeLegacyServiceWorkerCache() {
        File dataDir = getApplicationContext().getDataDir();
        if (dataDir == null) return;
        File[] candidates = new File[] {
            new File(dataDir, "app_webview/Default/Service Worker"),
            new File(dataDir, "app_webview/Service Worker")
        };
        for (File dir : candidates) {
            if (dir.exists()) {
                deleteRecursively(dir);
            }
        }
    }

    private static void deleteRecursively(File target) {
        if (target == null || !target.exists()) return;
        if (target.isDirectory()) {
            File[] children = target.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursively(child);
                }
            }
        }
        //noinspection ResultOfMethodCallIgnored
        target.delete();
    }

    private void scheduleSystemBarsReapply() {
        Window window = getWindow();
        if (window == null) return;
        // 紧随 Capacitor SystemBars 的 executeOnMainThread(setStyle) 之后补刷 DecorView 背景，避免首帧闪白条
        window.getDecorView().post(() -> applyNativeSystemBars(lastStatusColor, lastNavColor, lastDark));
    }

    private void installImeVisibilityBridge() {
        Window window = getWindow();
        if (window == null) return;
        View decorView = window.getDecorView();
        imeLayoutListener = () -> dispatchNativeImeState(false);
        decorView.getViewTreeObserver().addOnGlobalLayoutListener(imeLayoutListener);
        if (bridge != null) {
            imeWebViewListener = new WebViewListener() {
                @Override
                public void onPageCommitVisible(WebView view, String url) {
                    super.onPageCommitVisible(view, url);
                    dispatchNativeImeState(true);
                }
            };
            bridge.addWebViewListener(imeWebViewListener);
        }
    }

    private void dispatchNativeImeState(boolean force) {
        Window window = getWindow();
        if (window == null || bridge == null) return;
        WebView webView = bridge.getWebView();
        if (webView == null) return;
        View decorView = window.getDecorView();
        WindowInsetsCompat rootInsets = ViewCompat.getRootWindowInsets(decorView);
        if (rootInsets == null) return;
        float density = getResources().getDisplayMetrics().density;
        int imeBottom = rootInsets.getInsets(WindowInsetsCompat.Type.ime()).bottom;
        boolean imeOpen = rootInsets.isVisible(WindowInsetsCompat.Type.ime()) || imeBottom > (int) (100f * density);
        if (!force && lastImeOpen != null && lastImeOpen == imeOpen) return;
        lastImeOpen = imeOpen;
        String script = "window.__rishiNativeImeOpen=" + imeOpen +
            ";window.dispatchEvent(new CustomEvent('rishi-native-ime',{detail:{open:" + imeOpen + "}}));";
        webView.evaluateJavascript(script, null);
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

    public void applySystemBarTheme(int statusColor, int navColor, boolean dark, boolean persist) {
        lastStatusColor = statusColor;
        lastNavColor = navColor;
        lastDark = dark;
        if (persist) {
            getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                .edit()
                .putInt(KEY_STATUS_COLOR, statusColor)
                .putInt(KEY_NAV_COLOR, navColor)
                .putBoolean(KEY_DARK, dark)
                .apply();
        }
        applyNativeSystemBars(statusColor, navColor, dark);
    }

    public void setGestureExclusionRects(@NonNull List<Rect> rects) {
        if (bridge == null) return;
        WebView webView = bridge.getWebView();
        if (webView == null) return;
        ViewCompat.setSystemGestureExclusionRects(webView, rects.isEmpty() ? Collections.emptyList() : rects);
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
