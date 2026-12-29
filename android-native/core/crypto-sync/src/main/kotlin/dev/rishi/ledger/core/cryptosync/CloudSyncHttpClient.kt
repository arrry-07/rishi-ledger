package dev.rishi.ledger.core.cryptosync

import dev.rishi.ledger.core.model.LedgerSnapshot
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

sealed class CloudApiResult<out T> {
    data class Success<T>(val data: T, val revision: Long? = null, val serverTimeMs: Long? = null) : CloudApiResult<T>()
    data object NotModified : CloudApiResult<Nothing>()
    data object NotFound : CloudApiResult<Nothing>()
    data object Conflict : CloudApiResult<Nothing>()
    data class Error(val code: String, val httpStatus: Int? = null, val retryAfterSec: Int? = null) : CloudApiResult<Nothing>()
}

@Serializable
private data class ErrorBody(val error: String? = null, val retryAfter: Int? = null)

@Serializable
private data class AccountUsernameResponse(val username: String)

@Serializable
private data class AccountLoginResponse(val wrappedCode: String)

@Serializable
private data class AccountRegisterBody(val username: String, val authKey: String, val wrappedCode: String)

@Serializable
private data class AccountLoginBody(val username: String, val authKey: String)

/**
 * 复用 Cloudflare Workers + D1（/api/ledger 与 /api/account*）的原生 OkHttp 同步客户端：
 * - 覆盖响应头 + 正文读取全链路 25s 超时，杜绝同步卡死；
 * - POST /api/account/login 严禁对 5xx 自动重试（防止误累计 failed_count 锁号）；
 * - PUT /api/ledger 强校验返回合法 ETag 后才算同步成功。
 */
class CloudSyncHttpClient(
    private val baseUrlProvider: () -> String,
    private val httpClient: OkHttpClient = defaultOkHttpClient(),
) {
    private val json = Json { ignoreUnknownKeys = true }
    private val jsonMedia = "application/json; charset=utf-8".toMediaType()
    private val octetMedia = "application/octet-stream".toMediaType()

    private fun endpoint(path: String): String = baseUrlProvider().trimEnd('/') + path

    suspend fun getLedger(
        accessToken: String,
        encryptionKey: ByteArray,
        ifNoneMatchRevision: Long? = null,
    ): CloudApiResult<LedgerSnapshot> = withContext(Dispatchers.IO) {
        val reqBuilder = Request.Builder()
            .url(endpoint("/api/ledger"))
            .header("Authorization", "Bearer $accessToken")
            .get()
        if (ifNoneMatchRevision != null) {
            reqBuilder.header("If-None-Match", "\"$ifNoneMatchRevision\"")
        }
        execute(reqBuilder.build()) { status, bodyBytes, etag, serverTime, retryAfter ->
            when (status) {
                200 -> {
                    val rev = parseRevisionEtag(etag)
                        ?: return@execute CloudApiResult.Error("invalid_etag", status)
                    val snap = CloudCrypto.decryptLedgerSnapshot(bodyBytes, encryptionKey)
                    CloudApiResult.Success(snap, revision = rev, serverTimeMs = serverTime)
                }
                304 -> CloudApiResult.NotModified
                404 -> CloudApiResult.NotFound
                412 -> CloudApiResult.Conflict
                else -> CloudApiResult.Error(parseErrorCode(bodyBytes, status), status, retryAfter)
            }
        }
    }

    suspend fun putLedger(
        accessToken: String,
        encryptionKey: ByteArray,
        snapshot: LedgerSnapshot,
        expectedRevision: Long?,
        setupCode: String? = null,
    ): CloudApiResult<Long> = withContext(Dispatchers.IO) {
        val cipher = CloudCrypto.encryptLedgerSnapshot(snapshot, encryptionKey)
        val reqBuilder = Request.Builder()
            .url(endpoint("/api/ledger"))
            .header("Authorization", "Bearer $accessToken")
            .put(cipher.toRequestBody(octetMedia))
        if (expectedRevision == null) {
            reqBuilder.header("If-None-Match", "*")
            if (!setupCode.isNullOrBlank()) {
                reqBuilder.header("X-Setup-Code", setupCode.trim())
            }
        } else {
            reqBuilder.header("If-Match", "\"$expectedRevision\"")
        }
        execute(reqBuilder.build()) { status, bodyBytes, etag, serverTime, retryAfter ->
            when (status) {
                200, 201 -> {
                    val rev = parseRevisionEtag(etag)
                        ?: return@execute CloudApiResult.Error("invalid_etag", status)
                    CloudApiResult.Success(rev, revision = rev, serverTimeMs = serverTime)
                }
                412 -> CloudApiResult.Conflict
                else -> CloudApiResult.Error(parseErrorCode(bodyBytes, status), status, retryAfter)
            }
        }
    }

    suspend fun deleteLedger(accessToken: String, expectedRevision: Long? = null): CloudApiResult<Unit> =
        withContext(Dispatchers.IO) {
            val reqBuilder = Request.Builder()
                .url(endpoint("/api/ledger"))
                .header("Authorization", "Bearer $accessToken")
                .delete()
            if (expectedRevision != null) {
                reqBuilder.header("If-Match", "\"$expectedRevision\"")
            }
            execute(reqBuilder.build()) { status, bodyBytes, _, serverTime, retryAfter ->
                when (status) {
                    204 -> CloudApiResult.Success(Unit, serverTimeMs = serverTime)
                    412 -> CloudApiResult.Conflict
                    else -> CloudApiResult.Error(parseErrorCode(bodyBytes, status), status, retryAfter)
                }
            }
        }

    suspend fun getAccountUsername(accessToken: String): CloudApiResult<String> = withContext(Dispatchers.IO) {
        val req = Request.Builder()
            .url(endpoint("/api/account"))
            .header("Authorization", "Bearer $accessToken")
            .get()
            .build()
        execute(req) { status, bodyBytes, _, serverTime, retryAfter ->
            when (status) {
                200 -> {
                    val resp = json.decodeFromString(AccountUsernameResponse.serializer(), bodyBytes.toString(Charsets.UTF_8))
                    CloudApiResult.Success(resp.username, serverTimeMs = serverTime)
                }
                404 -> CloudApiResult.NotFound
                else -> CloudApiResult.Error(parseErrorCode(bodyBytes, status), status, retryAfter)
            }
        }
    }

    suspend fun registerAccount(accessToken: String, envelope: SealedAccountEnvelope): CloudApiResult<String> =
        withContext(Dispatchers.IO) {
            val bodyStr = json.encodeToString(
                AccountRegisterBody.serializer(),
                AccountRegisterBody(envelope.username, envelope.authKey, envelope.wrappedCode),
            )
            val req = Request.Builder()
                .url(endpoint("/api/account/register"))
                .header("Authorization", "Bearer $accessToken")
                .post(bodyStr.toRequestBody(jsonMedia))
                .build()
            execute(req) { status, bodyBytes, _, serverTime, retryAfter ->
                when (status) {
                    200, 201 -> CloudApiResult.Success(envelope.username, serverTimeMs = serverTime)
                    else -> CloudApiResult.Error(parseErrorCode(bodyBytes, status), status, retryAfter)
                }
            }
        }

    /** 严禁对 5xx 自动重试，避免误触发账号 10 次锁定。 */
    suspend fun loginAccount(username: String, authKey: String): CloudApiResult<String> =
        withContext(Dispatchers.IO) {
            val bodyStr = json.encodeToString(AccountLoginBody.serializer(), AccountLoginBody(username, authKey))
            val req = Request.Builder()
                .url(endpoint("/api/account/login"))
                .post(bodyStr.toRequestBody(jsonMedia))
                .build()
            execute(req) { status, bodyBytes, _, serverTime, retryAfter ->
                when (status) {
                    200 -> {
                        val resp = json.decodeFromString(AccountLoginResponse.serializer(), bodyBytes.toString(Charsets.UTF_8))
                        CloudApiResult.Success(resp.wrappedCode, serverTimeMs = serverTime)
                    }
                    else -> CloudApiResult.Error(parseErrorCode(bodyBytes, status), status, retryAfter)
                }
            }
        }

    suspend fun resetPassword(accessToken: String, envelope: SealedAccountEnvelope): CloudApiResult<String> =
        withContext(Dispatchers.IO) {
            val bodyStr = json.encodeToString(
                AccountRegisterBody.serializer(),
                AccountRegisterBody(envelope.username, envelope.authKey, envelope.wrappedCode),
            )
            val req = Request.Builder()
                .url(endpoint("/api/account/password"))
                .header("Authorization", "Bearer $accessToken")
                .post(bodyStr.toRequestBody(jsonMedia))
                .build()
            execute(req) { status, bodyBytes, _, serverTime, retryAfter ->
                when (status) {
                    200 -> CloudApiResult.Success(envelope.username, serverTimeMs = serverTime)
                    else -> CloudApiResult.Error(parseErrorCode(bodyBytes, status), status, retryAfter)
                }
            }
        }

    private inline fun <T> execute(
        request: Request,
        handle: (status: Int, body: ByteArray, etag: String?, serverTime: Long?, retryAfter: Int?) -> CloudApiResult<T>,
    ): CloudApiResult<T> = try {
        httpClient.newCall(request).execute().use { resp ->
            val bytes = resp.body?.bytes() ?: ByteArray(0)
            val etag = resp.header("ETag")
            val serverTime = resp.header("X-Server-Time")?.toLongOrNull()
            val retryAfter = resp.header("Retry-After")?.toIntOrNull()
            handle(resp.code, bytes, etag, serverTime, retryAfter)
        }
    } catch (_: IOException) {
        CloudApiResult.Error("offline")
    } catch (e: CryptoProtocolException) {
        CloudApiResult.Error(e.message ?: "crypto_error")
    }

    private fun parseErrorCode(bodyBytes: ByteArray, status: Int): String {
        val parsed = runCatching {
            json.decodeFromString(ErrorBody.serializer(), bodyBytes.toString(Charsets.UTF_8)).error
        }.getOrNull()
        return parsed ?: "http_$status"
    }

    companion object {
        private val ETAG_REGEX = Regex("^(?:W/)?\"(\\d+)\"$")

        fun parseRevisionEtag(etag: String?): Long? {
            if (etag == null) return null
            val match = ETAG_REGEX.matchEntire(etag.trim()) ?: return null
            return match.groupValues[1].toLongOrNull()
        }

        fun defaultOkHttpClient(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .writeTimeout(25, TimeUnit.SECONDS)
            .callTimeout(25, TimeUnit.SECONDS)
            .retryOnConnectionFailure(false)
            .followRedirects(false)
            .followSslRedirects(false)
            .build()
    }
}
