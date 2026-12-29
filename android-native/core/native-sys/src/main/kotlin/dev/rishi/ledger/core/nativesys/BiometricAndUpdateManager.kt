package dev.rishi.ledger.core.nativesys

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.fragment.app.FragmentActivity
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.net.URI
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

object BiometricLockManager {
    fun canAuthenticate(context: Context): Boolean = runCatching {
        val manager = BiometricManager.from(context)
        val res = manager.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK or BiometricManager.Authenticators.DEVICE_CREDENTIAL)
        res == BiometricManager.BIOMETRIC_SUCCESS
    }.getOrDefault(false)

    fun authenticate(
        activity: FragmentActivity,
        title: String = "验证身份以解锁日拾",
        subtitle: String = "保护本机账本与隐私设置",
        onSuccess: () -> Unit,
        onError: (String) -> Unit,
    ) {
        runCatching {
            val executor = ContextCompat.getMainExecutor(activity)
            val prompt = BiometricPrompt(
                activity,
                executor,
                object : BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                        onSuccess()
                    }

                    override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                        onError(errString.toString())
                    }
                },
            )
            val info = BiometricPrompt.PromptInfo.Builder()
                .setTitle(title)
                .setSubtitle(subtitle)
                .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_WEAK or BiometricManager.Authenticators.DEVICE_CREDENTIAL)
                .build()
            prompt.authenticate(info)
        }.onFailure { err ->
            onError(err.message?.takeIf { it.isNotBlank() } ?: "无法调起系统身份验证，请检查系统锁屏设置")
        }
    }
}

data class ReleaseUpdateInfo(
    val tag: String,
    val version: String,
    val apkName: String,
    val apkDownloadUrl: String,
    val expectedSha256: String?,
)

/**
 * GitHub Release 应用内安全更新器：
 * - 强限制仅允许 https://github.com / *.github.com / *.githubusercontent.com（逐跳重定向复验）；
 * - 流式计算 SHA-256 与 SHA256SUMS.txt 严格比对，不一致立即删包；
 * - 使用动态 ${applicationId}.fileprovider 仅开放 cacheDir/updates/。
 */
class AppUpdateManager(
    private val context: Context,
    private val githubRepo: String = "arrry-07/rishi-ledger",
) {
    private val json = Json { ignoreUnknownKeys = true }
    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .followRedirects(false)
        .followSslRedirects(false)
        .build()

    fun isAllowedDownloadUrl(rawUrl: String): Boolean = isAllowedDownloadUrlStatic(rawUrl)

    suspend fun checkLatestRelease(currentVersion: String): Result<ReleaseUpdateInfo?> = withContext(Dispatchers.IO) {
        runCatching {
            val req = Request.Builder()
                .url("https://api.github.com/repos/$githubRepo/releases/latest")
                .header("Accept", "application/vnd.github+json")
                .get()
                .build()
            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) error("检查更新失败（HTTP ${resp.code}）")
                val obj = json.parseToJsonElement(resp.body?.string().orEmpty()).jsonObject
                val tag = obj["tag_name"]?.jsonPrimitive?.content.orEmpty()
                val version = tag.removePrefix("v")
                if (version.isEmpty() || version == currentVersion) return@runCatching null
                val assets = obj["assets"]?.jsonArray.orEmpty()
                val apkAsset = assets.firstOrNull {
                    it.jsonObject["name"]?.jsonPrimitive?.content?.endsWith(".apk") == true
                }?.jsonObject ?: return@runCatching null
                val apkName = apkAsset["name"]!!.jsonPrimitive.content
                val apkUrl = apkAsset["browser_download_url"]!!.jsonPrimitive.content
                if (!isAllowedDownloadUrl(apkUrl)) error("下载域名不在白名单内")

                val sumsAsset = assets.firstOrNull {
                    it.jsonObject["name"]?.jsonPrimitive?.content == "SHA256SUMS.txt"
                }?.jsonObject
                val expectedSha = sumsAsset?.get("browser_download_url")?.jsonPrimitive?.content
                    ?.takeIf { isAllowedDownloadUrl(it) }
                    ?.let { fetchExpectedSha256(it, apkName) }

                ReleaseUpdateInfo(tag, version, apkName, apkUrl, expectedSha)
            }
        }
    }

    private fun fetchExpectedSha256(url: String, apkName: String): String? = runCatching {
        val text = executeWithSafeRedirects(url).use { resp ->
            if (!resp.isSuccessful) error("拉取 SHA256SUMS 失败（HTTP ${resp.code}）")
            resp.body?.string().orEmpty()
        }
        parseSha256FromSums(text, apkName)
    }.getOrNull()

    companion object {
        internal fun isAllowedDownloadUrlStatic(rawUrl: String): Boolean {
            val uri = runCatching { URI(rawUrl) }.getOrNull() ?: return false
            if (!uri.scheme.equals("https", ignoreCase = true)) return false
            val host = uri.host?.lowercase() ?: return false
            return host == "github.com" || host.endsWith(".github.com") || host.endsWith(".githubusercontent.com")
        }

        internal fun parseSha256FromSums(text: String, apkName: String): String? =
            text.lineSequence()
                .map { it.trim() }
                .filter { it.isNotEmpty() }
                .mapNotNull { line ->
                    val parts = line.split(Regex("\\s+"), limit = 2)
                    if (parts.size < 2) return@mapNotNull null
                    val hash = parts[0].lowercase()
                    val name = parts[1].trim().removePrefix("*").substringAfterLast('/')
                    if (name == apkName && Regex("^[0-9a-f]{64}$").matches(hash)) hash else null
                }
                .firstOrNull()
    }

    suspend fun downloadAndVerifyApk(
        info: ReleaseUpdateInfo,
        onProgress: (Int) -> Unit,
    ): Result<File> = withContext(Dispatchers.IO) {
        runCatching {
            val updatesDir = File(context.cacheDir, "updates").apply { mkdirs() }
            updatesDir.listFiles()?.forEach { it.delete() }
            val safeName = info.apkName.replace(Regex("[^A-Za-z0-9._-]"), "_")
            require(safeName.endsWith(".apk")) { "非法安装包文件名" }
            val partFile = File(updatesDir, "$safeName.part")
            val finalFile = File(updatesDir, safeName)

            executeWithSafeRedirects(info.apkDownloadUrl).use { resp ->
                if (!resp.isSuccessful) error("下载失败（HTTP ${resp.code}）")
                val body = resp.body ?: error("空响应体")
                val total = body.contentLength()
                val digest = MessageDigest.getInstance("SHA-256")
                var received = 0L
                val buf = ByteArray(32 * 1024)
                body.byteStream().use { input ->
                    FileOutputStream(partFile).use { out ->
                        while (true) {
                            val n = input.read(buf)
                            if (n < 0) break
                            out.write(buf, 0, n)
                            digest.update(buf, 0, n)
                            received += n
                            if (total > 0) onProgress(((received * 100) / total).toInt().coerceIn(0, 100))
                        }
                    }
                }
                val actualSha = digest.digest().joinToString("") { "%02x".format(it) }
                val expectedSha = info.expectedSha256?.lowercase()
                    ?.takeIf { Regex("^[0-9a-f]{64}$").matches(it) }
                if (expectedSha == null) {
                    partFile.delete()
                    error("MISSING_CHECKSUM")
                }
                if (actualSha != expectedSha) {
                    partFile.delete()
                    error("CHECKSUM_MISMATCH")
                }
                if (!partFile.renameTo(finalFile)) {
                    partFile.copyTo(finalFile, overwrite = true)
                    partFile.delete()
                }
                onProgress(100)
                finalFile
            }
        }
    }

    fun installApk(apkFile: File): Boolean {
        val updatesDir = File(context.cacheDir, "updates").canonicalFile
        val canonical = apkFile.canonicalFile
        require(canonical.parentFile == updatesDir && canonical.name.endsWith(".apk")) {
            "禁止安装更新目录外的文件"
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
            val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            return false
        }
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", canonical)
        val installIntent = Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(installIntent)
        return true
    }

    private fun executeWithSafeRedirects(startUrl: String): okhttp3.Response {
        var url = startUrl
        for (hop in 0..6) {
            if (!isAllowedDownloadUrl(url)) error("禁止跳转到非白名单域名")
            val resp = client.newCall(Request.Builder().url(url).get().build()).execute()
            if (resp.code in setOf(301, 302, 303, 307, 308)) {
                val loc = resp.header("Location")
                resp.close()
                if (loc.isNullOrBlank()) error("无效重定向")
                url = URI(url).resolve(loc).toString()
                continue
            }
            return resp
        }
        error("重定向次数过多")
    }
}
