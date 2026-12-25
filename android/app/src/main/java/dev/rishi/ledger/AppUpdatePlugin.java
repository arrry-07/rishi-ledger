package dev.rishi.ledger;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.MalformedURLException;
import java.net.URL;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {

    private static final int MAX_REDIRECTS = 6;
    private static final int BUFFER_SIZE = 32 * 1024;
    private static final String DEFAULT_FILE_NAME = "rishi-update.apk";

    private final ExecutorService downloadExecutor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean cancelRequested = new AtomicBoolean(false);
    private final AtomicBoolean downloadRunning = new AtomicBoolean(false);
    private volatile HttpURLConnection activeConnection;
    private volatile InputStream activeInput;

    @PluginMethod
    public void downloadApk(PluginCall call) {
        String urlValue = call.getString("url");
        if (!isAllowedUrl(urlValue)) {
            call.reject("仅支持 GitHub HTTPS 下载地址", "INVALID_URL");
            return;
        }

        String fileName = safeFileName(call.getString("fileName"));
        String expectedSha256 = call.getString("sha256");
        if (expectedSha256 != null) {
            expectedSha256 = expectedSha256.trim().toLowerCase(Locale.ROOT);
            if (!expectedSha256.matches("[0-9a-f]{64}")) {
                expectedSha256 = null;
            }
        }
        final String checksum = expectedSha256;
        if (!downloadRunning.compareAndSet(false, true)) {
            call.reject("已有下载正在进行", "DOWNLOAD_IN_PROGRESS");
            return;
        }
        cancelRequested.set(false);
        downloadExecutor.execute(() -> performDownload(call, urlValue, fileName, checksum));
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        cancelRequested.set(true);
        HttpURLConnection connection = activeConnection;
        if (connection != null) connection.disconnect();
        InputStream input = activeInput;
        if (input != null) {
            try {
                input.close();
            } catch (IOException ignored) {
                // The download thread will report cancellation and clean up the partial file.
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void canInstallPackages(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", Build.VERSION.SDK_INT < Build.VERSION_CODES.O
            || getContext().getPackageManager().canRequestPackageInstalls());
        call.resolve(result);
    }

    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            call.resolve();
            return;
        }
        try {
            Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
            intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException error) {
            call.reject("无法打开安装权限设置", "SETTINGS_UNAVAILABLE", error);
        }
    }

    @PluginMethod
    public void installApk(PluginCall call) {
        String pathValue = call.getString("filePath");
        if (pathValue == null || pathValue.trim().isEmpty()) {
            call.reject("安装包路径无效", "INVALID_PATH");
            return;
        }

        try {
            File updatesDir = new File(getContext().getCacheDir(), "updates");
            String updatesPath = updatesDir.getCanonicalPath();
            File apkFile = new File(pathValue).getCanonicalFile();
            String apkPath = apkFile.getPath();
            if (!apkPath.startsWith(updatesPath + File.separator)
                || !apkFile.isFile()
                || !apkFile.getName().toLowerCase(Locale.ROOT).endsWith(".apk")) {
                call.reject("安装包路径无效", "INVALID_PATH");
                return;
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !getContext().getPackageManager().canRequestPackageInstalls()) {
                JSObject result = new JSObject();
                result.put("status", "permission-required");
                call.resolve(result);
                return;
            }

            Uri uri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                apkFile
            );
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getContext().startActivity(intent);
            JSObject result = new JSObject();
            result.put("status", "installer-launched");
            call.resolve(result);
        } catch (IOException error) {
            call.reject("安装包路径无效", "INVALID_PATH", error);
        } catch (ActivityNotFoundException error) {
            call.reject("无法启动系统安装器", "INSTALLER_UNAVAILABLE", error);
        }
    }

    private void performDownload(PluginCall call, String initialUrl, String fileName, String expectedSha256) {
        File updatesDir = new File(getContext().getCacheDir(), "updates");
        File targetFile = new File(updatesDir, fileName);
        File partialFile = new File(updatesDir, fileName + ".part");
        try {
            if (!updatesDir.exists() && !updatesDir.mkdirs()) {
                throw new IOException("无法创建更新目录");
            }
            cleanOldDownloads(updatesDir);
            if (!partialFile.delete() && partialFile.exists()) {
                throw new IOException("无法清理旧的临时安装包");
            }

            DownloadResult result = streamDownload(initialUrl, partialFile, expectedSha256);
            if (cancelRequested.get()) throw new DownloadCancelledException();
            if (targetFile.exists() && !targetFile.delete()) {
                throw new IOException("无法替换旧安装包");
            }
            if (!partialFile.renameTo(targetFile)) {
                throw new IOException("无法保存安装包");
            }

            JSObject response = new JSObject();
            response.put("filePath", targetFile.getCanonicalPath());
            response.put("size", result.size);
            response.put("sha256", result.sha256);
            call.resolve(response);
        } catch (DownloadCancelledException error) {
            partialFile.delete();
            call.reject("已取消下载", "CANCELLED");
        } catch (ChecksumMismatchException error) {
            partialFile.delete();
            call.reject("安装包完整性校验失败，请重新下载", "CHECKSUM_MISMATCH");
        } catch (Exception error) {
            partialFile.delete();
            if (cancelRequested.get()) {
                call.reject("已取消下载", "CANCELLED");
            } else {
                call.reject("下载安装包失败，请稍后重试", "DOWNLOAD_FAILED", error);
            }
        } finally {
            activeInput = null;
            activeConnection = null;
            downloadRunning.set(false);
        }
    }

    private DownloadResult streamDownload(String initialUrl, File partialFile, String expectedSha256)
        throws IOException, NoSuchAlgorithmException, DownloadCancelledException, ChecksumMismatchException {
        URL url = new URL(initialUrl);
        HttpURLConnection connection = null;
        InputStream input = null;
        long received = 0;
        long total = -1;
        try (OutputStream output = new FileOutputStream(partialFile)) {
            for (int redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
                if (!isAllowedUrl(url.toString())) throw new IOException("下载地址不在允许的 GitHub 域名内");
                connection = (HttpURLConnection) url.openConnection();
                activeConnection = connection;
                connection.setInstanceFollowRedirects(false);
                connection.setRequestMethod("GET");
                connection.setConnectTimeout(15_000);
                connection.setReadTimeout(30_000);
                connection.setRequestProperty("Accept", "application/vnd.android.package-archive");
                int status = connection.getResponseCode();
                if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                    if (redirects == MAX_REDIRECTS) throw new IOException("下载重定向次数过多");
                    String location = connection.getHeaderField("Location");
                    if (location == null || location.trim().isEmpty()) throw new IOException("下载重定向地址缺失");
                    url = new URL(url, location);
                    connection.disconnect();
                    activeConnection = null;
                    continue;
                }
                if (status < 200 || status >= 300) throw new IOException("下载请求失败，状态码 " + status);
                total = connection.getContentLengthLong();
                input = new BufferedInputStream(connection.getInputStream());
                activeInput = input;
                break;
            }

            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] buffer = new byte[BUFFER_SIZE];
            long lastProgressAt = 0;
            int read;
            while ((read = input.read(buffer)) != -1) {
                if (cancelRequested.get()) throw new DownloadCancelledException();
                output.write(buffer, 0, read);
                digest.update(buffer, 0, read);
                received += read;
                long now = System.currentTimeMillis();
                if (lastProgressAt == 0 || now - lastProgressAt >= 100 || (total > 0 && received >= total)) {
                    notifyProgress(received, total);
                    lastProgressAt = now;
                }
            }
            output.flush();
            if (cancelRequested.get()) throw new DownloadCancelledException();
            String computed = toHex(digest.digest());
            if (expectedSha256 != null && !expectedSha256.equalsIgnoreCase(computed)) {
                throw new ChecksumMismatchException();
            }
            notifyProgress(received, total);
            return new DownloadResult(received, computed);
        } finally {
            if (input != null) {
                try {
                    input.close();
                } catch (IOException ignored) {
                    // Cleanup is best effort after the download has ended.
                }
            }
            if (connection != null) connection.disconnect();
            activeInput = null;
            activeConnection = null;
        }
    }

    private void notifyProgress(long received, long total) {
        JSObject data = new JSObject();
        data.put("receivedBytes", received);
        data.put("totalBytes", total > 0 ? total : 0);
        if (total > 0) {
            data.put("percent", (int) Math.max(0, Math.min(100, (received * 100) / total)));
        } else {
            data.put("percent", null);
        }
        notifyListeners("downloadProgress", data);
    }

    private static void cleanOldDownloads(File updatesDir) {
        File[] files = updatesDir.listFiles();
        if (files == null) return;
        for (File file : files) {
            String name = file.getName().toLowerCase(Locale.ROOT);
            if ((name.endsWith(".apk") || name.endsWith(".part")) && file.isFile()) file.delete();
        }
    }

    private static String safeFileName(String value) {
        if (value == null) return DEFAULT_FILE_NAME;
        String candidate = value.trim();
        if (candidate.isEmpty() || candidate.contains("..") || candidate.contains("/")
            || candidate.contains("\\") || !candidate.toLowerCase(Locale.ROOT).endsWith(".apk")) {
            return DEFAULT_FILE_NAME;
        }
        return candidate;
    }

    private static boolean isAllowedUrl(String value) {
        if (value == null || !value.regionMatches(true, 0, "https://", 0, 8)) return false;
        try {
            String host = new URL(value).getHost().toLowerCase(Locale.ROOT);
            return host.equals("github.com") || host.endsWith(".github.com") || host.endsWith(".githubusercontent.com");
        } catch (MalformedURLException error) {
            return false;
        }
    }

    private static String toHex(byte[] bytes) {
        StringBuilder result = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) result.append(String.format(Locale.ROOT, "%02x", value & 0xff));
        return result.toString();
    }

    private static final class DownloadResult {
        final long size;
        final String sha256;

        DownloadResult(long size, String sha256) {
            this.size = size;
            this.sha256 = sha256;
        }
    }

    private static final class DownloadCancelledException extends Exception {
    }

    private static final class ChecksumMismatchException extends Exception {
    }
}
