package dev.rishi.ledger.core.cryptosync

import dev.rishi.ledger.core.model.LedgerSnapshot
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class CloudSyncHttpClientTest {
    @Test
    fun `login does not retry on 5xx to protect failed_count lockout`() = runTest {
        val server = MockWebServer()
        server.enqueue(MockResponse().setResponseCode(500).setBody("""{"error":"internal_error"}"""))
        server.start()
        try {
            val client = CloudSyncHttpClient(baseUrlProvider = { server.url("").toString() })
            val res = client.loginAccount("rishi_user", "fake_auth_key")
            assertTrue(res is CloudApiResult.Error)
            assertEquals(1, server.requestCount)
        } finally {
            server.shutdown()
        }
    }

    @Test
    fun `putLedger requires valid ETag header and handles 412 conflict`() = runTest {
        val server = MockWebServer()
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"revision":2}""")) // missing ETag -> must fail
        server.enqueue(MockResponse().setResponseCode(412).setBody("""{"error":"precondition_failed"}"""))
        server.enqueue(MockResponse().setResponseCode(200).addHeader("ETag", "\"3\"").setBody("""{"revision":3}"""))
        server.start()
        try {
            val creds = CloudCrypto.deriveSyncCredentials(CloudCrypto.generateSyncCode())
            val client = CloudSyncHttpClient(baseUrlProvider = { server.url("").toString() })

            val missingEtag = client.putLedger(creds.accessToken, creds.encryptionKey, LedgerSnapshot(), expectedRevision = 1L)
            assertTrue(missingEtag is CloudApiResult.Error && missingEtag.code == "invalid_etag")

            val conflict = client.putLedger(creds.accessToken, creds.encryptionKey, LedgerSnapshot(), expectedRevision = 1L)
            assertTrue(conflict is CloudApiResult.Conflict)

            val ok = client.putLedger(creds.accessToken, creds.encryptionKey, LedgerSnapshot(), expectedRevision = 2L)
            assertEquals(CloudApiResult.Success(3L, revision = 3L, serverTimeMs = null), ok)
        } finally {
            server.shutdown()
        }
    }
}
