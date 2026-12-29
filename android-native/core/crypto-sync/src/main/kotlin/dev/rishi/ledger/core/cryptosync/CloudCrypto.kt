package dev.rishi.ledger.core.cryptosync

import dev.rishi.ledger.core.model.LedgerSnapshot
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.ByteArrayOutputStream
import java.security.SecureRandom
import java.text.Normalizer
import java.util.Locale
import java.util.zip.Deflater
import java.util.zip.Inflater
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

data class SyncCredentials(
    val syncCode: String,
    val accessToken: String,
    val ledgerId: String,
    val encryptionKey: ByteArray,
    val secretsVaultKey: ByteArray,
)

@Serializable
data class ApiKeysVaultPayload(
    val keys: Map<String, String> = emptyMap(),
    val zhipuApiKey: String? = null,
)

data class AccountDerivedKeys(
    val username: String,
    val authKey: String,
    val wrapKey: ByteArray,
)

data class SealedAccountEnvelope(
    val username: String,
    val authKey: String,
    val wrappedCode: String,
)

class CryptoProtocolException(message: String, cause: Throwable? = null) : RuntimeException(message, cause)

object CloudCrypto {
    const val SYNC_CODE_BYTES = 32
    const val IV_BYTES = 12
    const val AUTH_TAG_BITS = 128
    const val AUTH_TAG_BYTES = 16
    const val MAX_CLOUD_PAYLOAD_BYTES = 1_800_000
    const val MAX_LEDGER_BYTES = 32 * 1024 * 1024
    const val PBKDF2_ITERATIONS = 600_000

    private val RSH1_MAGIC = "RSH1".toByteArray(Charsets.US_ASCII)
    private val RSV1_MAGIC = "RSV1".toByteArray(Charsets.US_ASCII)
    private val RSA1_MAGIC = "RSA1".toByteArray(Charsets.US_ASCII)

    private val SYNC_SALT = "rishi-ledger-sync-v1".toByteArray(Charsets.UTF_8)
    private val ACCESS_INFO = "rishi-ledger-access-token-v1".toByteArray(Charsets.UTF_8)
    private val ENCRYPTION_INFO = "rishi-ledger-encryption-key-v1".toByteArray(Charsets.UTF_8)
    private val VAULT_INFO = "rishi-ledger-secrets-vault-v1".toByteArray(Charsets.UTF_8)
    private val ACCOUNT_AUTH_INFO = "rishi-ledger-account-auth-v1".toByteArray(Charsets.UTF_8)
    private val ACCOUNT_WRAP_INFO = "rishi-ledger-account-wrap-v1".toByteArray(Charsets.UTF_8)

    private val USERNAME_REGEX = Regex("^[\\p{L}\\p{N}_-]{2,32}$")
    private val secureRandom = SecureRandom()
    private val vaultJson = Json { ignoreUnknownKeys = true; explicitNulls = false }

    fun generateSyncCode(): String {
        val raw = ByteArray(SYNC_CODE_BYTES)
        secureRandom.nextBytes(raw)
        return Base64Url.encode(raw)
    }

    fun normalizeSyncCode(raw: String): String = raw.replace(Regex("\\s+"), "")

    fun decodeSyncCode(raw: String): ByteArray {
        val cleaned = normalizeSyncCode(raw)
        return Base64Url.decodeStrict(cleaned, SYNC_CODE_BYTES)
            ?: throw CryptoProtocolException("Invalid sync code")
    }

    fun deriveSyncCredentials(syncCode: String): SyncCredentials {
        val cleaned = normalizeSyncCode(syncCode)
        val raw = decodeSyncCode(cleaned)
        val accessBytes = CryptoPrimitives.hkdfSha256(raw, SYNC_SALT, ACCESS_INFO, 32)
        val accessToken = Base64Url.encode(accessBytes)
        val ledgerId = CryptoPrimitives.sha256Hex(accessToken)
        val encryptionKey = CryptoPrimitives.hkdfSha256(raw, SYNC_SALT, ENCRYPTION_INFO, 32)
        val secretsVaultKey = CryptoPrimitives.hkdfSha256(raw, SYNC_SALT, VAULT_INFO, 32)
        return SyncCredentials(
            syncCode = cleaned,
            accessToken = accessToken,
            ledgerId = ledgerId,
            encryptionKey = encryptionKey,
            secretsVaultKey = secretsVaultKey,
        )
    }

    fun encryptLedgerSnapshot(snapshot: LedgerSnapshot, encryptionKey: ByteArray): ByteArray {
        val prepared = LedgerNormalize.normalizeLedger(LedgerNormalize.prepareCloudSnapshot(snapshot))
        val plain = LedgerCanonicalJson.encodeSnapshot(prepared).toByteArray(Charsets.UTF_8)
        if (plain.size > MAX_LEDGER_BYTES) {
            throw CryptoProtocolException("Plaintext ledger exceeds 32 MiB limit")
        }
        val compressed = rawDeflate(plain)
        val iv = randomIv()
        val cipherBytes = aesGcmEncrypt(encryptionKey, iv, compressed, aad = RSH1_MAGIC)
        val out = ByteArray(4 + IV_BYTES + cipherBytes.size)
        System.arraycopy(RSH1_MAGIC, 0, out, 0, 4)
        System.arraycopy(iv, 0, out, 4, IV_BYTES)
        System.arraycopy(cipherBytes, 0, out, 4 + IV_BYTES, cipherBytes.size)
        if (out.size > MAX_CLOUD_PAYLOAD_BYTES) {
            throw CryptoProtocolException("Encrypted cloud payload exceeds 1,800,000 bytes")
        }
        return out
    }

    fun decryptLedgerSnapshot(payload: ByteArray, encryptionKey: ByteArray): LedgerSnapshot {
        if (payload.size < 4 + IV_BYTES + AUTH_TAG_BYTES) {
            throw CryptoProtocolException("RSH1 payload too short")
        }
        if (!payload.copyOfRange(0, 4).contentEquals(RSH1_MAGIC)) {
            throw CryptoProtocolException("Invalid RSH1 magic header")
        }
        val iv = payload.copyOfRange(4, 4 + IV_BYTES)
        val cipherBytes = payload.copyOfRange(4 + IV_BYTES, payload.size)
        val compressed = aesGcmDecrypt(encryptionKey, iv, cipherBytes, aad = RSH1_MAGIC)
        val plain = rawInflate(compressed, MAX_LEDGER_BYTES)
        val parsed = LedgerCanonicalJson.decodeSnapshot(plain.toString(Charsets.UTF_8))
        return LedgerNormalize.normalizeLedger(parsed)
    }

    fun encryptApiKeysVault(payload: ApiKeysVaultPayload, secretsVaultKey: ByteArray): String {
        val plain = vaultJson.encodeToString(ApiKeysVaultPayload.serializer(), payload).toByteArray(Charsets.UTF_8)
        val iv = randomIv()
        val cipherBytes = aesGcmEncrypt(secretsVaultKey, iv, plain, aad = RSV1_MAGIC)
        val out = ByteArray(4 + IV_BYTES + cipherBytes.size)
        System.arraycopy(RSV1_MAGIC, 0, out, 0, 4)
        System.arraycopy(iv, 0, out, 4, IV_BYTES)
        System.arraycopy(cipherBytes, 0, out, 4 + IV_BYTES, cipherBytes.size)
        return Base64Url.encode(out)
    }

    fun decryptApiKeysVault(cipherBase64Url: String, secretsVaultKey: ByteArray): ApiKeysVaultPayload {
        val packet = Base64Url.decodeStrict(cipherBase64Url)
            ?: throw CryptoProtocolException("Invalid RSV1 base64url")
        if (packet.size < 4 + IV_BYTES + AUTH_TAG_BYTES || !packet.copyOfRange(0, 4).contentEquals(RSV1_MAGIC)) {
            throw CryptoProtocolException("Invalid RSV1 envelope")
        }
        val iv = packet.copyOfRange(4, 4 + IV_BYTES)
        val cipherBytes = packet.copyOfRange(4 + IV_BYTES, packet.size)
        val plain = aesGcmDecrypt(secretsVaultKey, iv, cipherBytes, aad = RSV1_MAGIC)
        return vaultJson.decodeFromString(ApiKeysVaultPayload.serializer(), plain.toString(Charsets.UTF_8))
    }

    fun normalizeUsername(raw: String): String? {
        val normalized = Normalizer.normalize(raw, Normalizer.Form.NFKC).trim().lowercase(Locale.ROOT)
        return if (USERNAME_REGEX.matches(normalized)) normalized else null
    }

    fun deriveAccountKeys(rawUsername: String, rawPassword: String): AccountDerivedKeys {
        val username = normalizeUsername(rawUsername)
            ?: throw CryptoProtocolException("invalid_username")
        val normalizedPassword = Normalizer.normalize(rawPassword, Normalizer.Form.NFKC)
        val codePoints = normalizedPassword.codePointCount(0, normalizedPassword.length)
        if (codePoints < 10 || codePoints > 1024) {
            throw CryptoProtocolException("weak_password")
        }
        val salt = CryptoPrimitives.sha256("rishi-ledger-account-v1:$username".toByteArray(Charsets.UTF_8))
        val master = pbkdf2HmacSha256(normalizedPassword, salt, PBKDF2_ITERATIONS, 256)
        val authBytes = CryptoPrimitives.hkdfSha256(master, ByteArray(0), ACCOUNT_AUTH_INFO, 32)
        val wrapKey = CryptoPrimitives.hkdfSha256(master, ByteArray(0), ACCOUNT_WRAP_INFO, 32)
        return AccountDerivedKeys(
            username = username,
            authKey = Base64Url.encode(authBytes),
            wrapKey = wrapKey,
        )
    }

    fun sealAccountEnvelope(keys: AccountDerivedKeys, syncCode: String): SealedAccountEnvelope {
        val rawSync = decodeSyncCode(syncCode)
        val iv = randomIv()
        val aad = ("RSA1" + keys.username).toByteArray(Charsets.UTF_8)
        val encrypted = aesGcmEncrypt(keys.wrapKey, iv, rawSync, aad = aad)
        val packet = ByteArray(64)
        System.arraycopy(RSA1_MAGIC, 0, packet, 0, 4)
        System.arraycopy(iv, 0, packet, 4, IV_BYTES)
        System.arraycopy(encrypted, 0, packet, 16, 48)
        return SealedAccountEnvelope(
            username = keys.username,
            authKey = keys.authKey,
            wrappedCode = Base64Url.encode(packet),
        )
    }

    fun unsealAccountEnvelope(keys: AccountDerivedKeys, wrappedCode: String): String {
        val packet = Base64Url.decodeStrict(wrappedCode, 64)
            ?: throw CryptoProtocolException("corrupt_envelope")
        if (!packet.copyOfRange(0, 4).contentEquals(RSA1_MAGIC)) {
            throw CryptoProtocolException("corrupt_envelope")
        }
        val iv = packet.copyOfRange(4, 16)
        val cipherBytes = packet.copyOfRange(16, 64)
        val aad = ("RSA1" + keys.username).toByteArray(Charsets.UTF_8)
        val rawSync = try {
            aesGcmDecrypt(keys.wrapKey, iv, cipherBytes, aad = aad)
        } catch (e: Exception) {
            throw CryptoProtocolException("corrupt_envelope", e)
        }
        if (rawSync.size != SYNC_CODE_BYTES) {
            throw CryptoProtocolException("corrupt_envelope")
        }
        return Base64Url.encode(rawSync)
    }

    internal fun rawDeflate(input: ByteArray): ByteArray {
        val deflater = Deflater(Deflater.DEFAULT_COMPRESSION, true)
        return try {
            deflater.setInput(input)
            deflater.finish()
            val out = ByteArrayOutputStream(maxOf(64, input.size / 2))
            val buf = ByteArray(8192)
            while (!deflater.finished()) {
                val n = deflater.deflate(buf)
                if (n > 0) out.write(buf, 0, n)
            }
            out.toByteArray()
        } finally {
            deflater.end()
        }
    }

    internal fun rawInflate(input: ByteArray, maxBytes: Int): ByteArray {
        val inflater = Inflater(true)
        return try {
            inflater.setInput(input)
            val out = ByteArrayOutputStream(minOf(maxBytes, maxOf(256, input.size * 3)))
            val buf = ByteArray(8192)
            var total = 0
            while (!inflater.finished()) {
                val n = inflater.inflate(buf)
                if (n == 0) {
                    if (inflater.needsInput() || inflater.needsDictionary()) break
                } else {
                    total += n
                    if (total > maxBytes) {
                        throw CryptoProtocolException("Decompressed payload exceeds limit ($maxBytes)")
                    }
                    out.write(buf, 0, n)
                }
            }
            out.toByteArray()
        } finally {
            inflater.end()
        }
    }

    private fun pbkdf2HmacSha256(password: String, salt: ByteArray, iterations: Int, keyLengthBits: Int): ByteArray {
        val spec = PBEKeySpec(password.toCharArray(), salt, iterations, keyLengthBits)
        return try {
            SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
        } finally {
            spec.clearPassword()
        }
    }

    private fun aesGcmEncrypt(key: ByteArray, iv: ByteArray, plaintext: ByteArray, aad: ByteArray): ByteArray {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(AUTH_TAG_BITS, iv))
        cipher.updateAAD(aad)
        return cipher.doFinal(plaintext)
    }

    private fun aesGcmDecrypt(key: ByteArray, iv: ByteArray, ciphertext: ByteArray, aad: ByteArray): ByteArray {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(AUTH_TAG_BITS, iv))
        cipher.updateAAD(aad)
        return cipher.doFinal(ciphertext)
    }

    private fun randomIv(): ByteArray {
        val iv = ByteArray(IV_BYTES)
        secureRandom.nextBytes(iv)
        return iv
    }
}
