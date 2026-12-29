package dev.rishi.ledger.core.nativesys

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AppUpdateSecurityTest {
    @Test
    fun `isAllowedDownloadUrlStatic only allows github https domains`() {
        assertTrue(AppUpdateManager.isAllowedDownloadUrlStatic("https://github.com/arrry-07/rishi-ledger/releases/download/v1.0.0/app.apk"))
        assertTrue(AppUpdateManager.isAllowedDownloadUrlStatic("https://objects.githubusercontent.com/abc/app.apk"))
        assertFalse(AppUpdateManager.isAllowedDownloadUrlStatic("http://github.com/arrry-07/rishi-ledger/app.apk"))
        assertFalse(AppUpdateManager.isAllowedDownloadUrlStatic("https://evilgithub.com/app.apk"))
        assertFalse(AppUpdateManager.isAllowedDownloadUrlStatic("https://github.com.evil.example/app.apk"))
    }

    @Test
    fun `parseSha256FromSums requires exact filename match`() {
        val goodHash = "a".repeat(64)
        val evilHash = "b".repeat(64)
        val text = """
            $evilHash  evil-rishi-android-v1.0.0.apk
            $goodHash  *rishi-android-v1.0.0.apk
        """.trimIndent()
        assertEquals(goodHash, AppUpdateManager.parseSha256FromSums(text, "rishi-android-v1.0.0.apk"))
        assertNull(AppUpdateManager.parseSha256FromSums(text, "other.apk"))
    }
}
