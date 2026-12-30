package dev.rishi.ledger.core.nativesys

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import java.security.UnrecoverableKeyException
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * AndroidKeyStore AES-256-GCM 密封本机敏感凭据（同步码、API Key、自动记账密封队列）。
 * AndroidKeyStore 按 UID 天然隔离 dev.rishi.ledger.next 与 dev.rishi.ledger。
 */
class KeystoreVault(
    private val context: Context,
    private val prefsName: String = "rishi_sealed_vault",
    private val keyAlias: String = "rishi_native_vault_aes256_v1",
) {
    private val prefs by lazy { context.applicationContext.getSharedPreferences(prefsName, Context.MODE_PRIVATE) }

    private fun getOrCreateKey(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(keyAlias, null) as? SecretKey)?.let { return it }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(
                keyAlias,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return gen.generateKey()
    }

    fun putSecret(key: String, value: String) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val iv = cipher.iv
        val enc = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
        val packed = ByteArray(iv.size + enc.size)
        System.arraycopy(iv, 0, packed, 0, iv.size)
        System.arraycopy(enc, 0, packed, iv.size, enc.size)
        prefs.edit().putString(key, Base64.encodeToString(packed, Base64.NO_WRAP)).commit()
    }

    fun getSecret(key: String): String? {
        val encoded = prefs.getString(key, null) ?: return null
        return runCatching {
            val packed = Base64.decode(encoded, Base64.NO_WRAP)
            if (packed.size < 12 + 16) {
                prefs.edit().remove(key).commit()
                return null
            }
            val iv = packed.copyOfRange(0, 12)
            val body = packed.copyOfRange(12, packed.size)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(128, iv))
            cipher.doFinal(body).toString(Charsets.UTF_8)
        }.getOrElse { err ->
            // 仅对确定不可恢复的损坏/密钥永久失效条目清理，避免开机早期或 OEM Keystore 临时抖动误删同步码与 API Key
            if (err is AEADBadTagException || err is KeyPermanentlyInvalidatedException || err is UnrecoverableKeyException || err is IllegalArgumentException) {
                prefs.edit().remove(key).commit()
            }
            null
        }
    }

    fun removeSecret(key: String) {
        prefs.edit().remove(key).commit()
    }
}
