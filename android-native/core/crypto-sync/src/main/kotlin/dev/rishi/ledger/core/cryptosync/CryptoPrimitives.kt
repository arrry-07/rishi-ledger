package dev.rishi.ledger.core.cryptosync

import java.security.MessageDigest
import java.util.Base64
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

object Base64Url {
    private val encoder = Base64.getUrlEncoder().withoutPadding()
    private val decoder = Base64.getUrlDecoder()
    private val validChars = Regex("^[A-Za-z0-9_-]+$")

    fun encode(bytes: ByteArray): String = encoder.encodeToString(bytes)

    /**
     * 严格规范解码：拒绝填充符、非法字符、非零尾位，与 TS accountProtocol.ts 字节级一致。
     */
    fun decodeStrict(value: String, expectedBytes: Int? = null): ByteArray? {
        if (value.isEmpty() || !validChars.matches(value)) return null
        if (expectedBytes != null) {
            val expectedLen = (expectedBytes * 4 + 2) / 3
            if (value.length != expectedLen) return null
        }
        val decoded = runCatching { decoder.decode(value) }.getOrNull() ?: return null
        if (expectedBytes != null && decoded.size != expectedBytes) return null
        if (encode(decoded) != value) return null
        return decoded
    }
}

object CryptoPrimitives {
    fun sha256(bytes: ByteArray): ByteArray = MessageDigest.getInstance("SHA-256").digest(bytes)

    fun sha256Hex(bytes: ByteArray): String =
        sha256(bytes).joinToString("") { "%02x".format(it) }

    fun sha256Hex(text: String): String = sha256Hex(text.toByteArray(Charsets.UTF_8))

    /**
     * RFC 5869 HKDF-SHA-256（空盐按规范使用 32 字节全 0 键）。
     */
    fun hkdfSha256(
        ikm: ByteArray,
        salt: ByteArray,
        info: ByteArray,
        length: Int,
    ): ByteArray {
        require(length in 1..(255 * 32)) { "Invalid HKDF output length: $length" }
        val effectiveSalt = if (salt.isEmpty()) ByteArray(32) else salt
        val prk = hmacSha256(effectiveSalt, ikm)
        val result = ByteArray(length)
        var t = ByteArray(0)
        var offset = 0
        var counter = 1
        while (offset < length) {
            val mac = Mac.getInstance("HmacSHA256")
            mac.init(SecretKeySpec(prk, "HmacSHA256"))
            mac.update(t)
            mac.update(info)
            mac.update(counter.toByte())
            t = mac.doFinal()
            val copyLen = minOf(t.size, length - offset)
            System.arraycopy(t, 0, result, offset, copyLen)
            offset += copyLen
            counter += 1
        }
        return result
    }

    private fun hmacSha256(key: ByteArray, data: ByteArray): ByteArray {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(key, "HmacSHA256"))
        return mac.doFinal(data)
    }
}
