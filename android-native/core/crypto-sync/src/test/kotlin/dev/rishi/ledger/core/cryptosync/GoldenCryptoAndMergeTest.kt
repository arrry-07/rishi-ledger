package dev.rishi.ledger.core.cryptosync

import dev.rishi.ledger.core.model.MediaAsset
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.io.File
import java.util.Base64

class GoldenCryptoAndMergeTest {
    private val json = Json { ignoreUnknownKeys = true }

    private fun goldenFile(name: String): File {
        val repoRoot = System.getProperty("rishi.repo.root")
        val candidates = listOfNotNull(
            repoRoot?.let { File(it, "contracts/golden/$name") },
            File("../../../contracts/golden/$name"),
            File("../../contracts/golden/$name"),
            File("../contracts/golden/$name"),
            File("contracts/golden/$name"),
        )
        return candidates.firstOrNull { it.exists() }
            ?: error("Cannot find golden file $name from cwd=${File(".").absolutePath}")
    }

    @Test
    fun `RSH1 RSV1 RSA1 byte-for-byte interop with TypeScript golden vectors`() {
        val root = json.parseToJsonElement(goldenFile("crypto-vectors.json").readText()).jsonObject
        val syncCode = root["syncCode"]!!.jsonPrimitive.content
        val expectedAccessToken = root["accessToken"]!!.jsonPrimitive.content
        val expectedLedgerId = root["ledgerIdSha256Hex"]!!.jsonPrimitive.content

        val creds = CloudCrypto.deriveSyncCredentials(syncCode)
        assertEquals(expectedAccessToken, creds.accessToken)
        assertEquals(expectedLedgerId, creds.ledgerId)

        // RSV1 decrypt TS-generated cipher + round-trip
        val rsv1 = root["rsv1"]!!.jsonObject
        val rsv1Cipher = rsv1["cipherBase64Url"]!!.jsonPrimitive.content
        val vault = CloudCrypto.decryptApiKeysVault(rsv1Cipher, creds.secretsVaultKey)
        assertEquals("zp-demo-key-001", vault.zhipuApiKey)
        assertEquals("sk-demo-key-002", vault.keys["custom_ds"])
        val reEncryptedVault = CloudCrypto.encryptApiKeysVault(vault, creds.secretsVaultKey)
        assertEquals(vault, CloudCrypto.decryptApiKeysVault(reEncryptedVault, creds.secretsVaultKey))

        // RSH1 decrypt TS-generated cipher (raw DEFLATE + AES-256-GCM + AAD="RSH1") + round-trip
        val rsh1 = root["rsh1"]!!.jsonObject
        val rsh1Bytes = Base64.getDecoder().decode(rsh1["cipherBase64"]!!.jsonPrimitive.content)
        val snap = CloudCrypto.decryptLedgerSnapshot(rsh1Bytes, creds.encryptionKey)
        assertEquals(2, snap.transactions.size)
        assertEquals("2025-02-29", snap.transactions[1].date)
        assertEquals(0L, snap.transactions[1].amountCents)
        assertNotNull(snap.meta.find { it.key == "pref:look" })
        assertNotNull(snap.meta.find { it.key == "pref:shibao" })

        val reEncryptedRsh1 = CloudCrypto.encryptLedgerSnapshot(snap, creds.encryptionKey)
        val roundTripped = CloudCrypto.decryptLedgerSnapshot(reEncryptedRsh1, creds.encryptionKey)
        assertEquals(snap.transactions, roundTripped.transactions)
        assertEquals(snap.meta.size, roundTripped.meta.size)

        // RSA1 PBKDF2 600k + HKDF empty salt + AES-256-GCM AAD="RSA1"+normalizedUsername
        val rsa1 = root["rsa1"]!!.jsonObject
        val rawUsername = rsa1["rawUsername"]!!.jsonPrimitive.content
        val rawPassword = rsa1["rawPassword"]!!.jsonPrimitive.content
        val expectedNormUser = rsa1["normalizedUsername"]!!.jsonPrimitive.content
        val expectedAuthKey = rsa1["authKey"]!!.jsonPrimitive.content
        val wrappedCode = rsa1["wrappedCode"]!!.jsonPrimitive.content

        val accountKeys = CloudCrypto.deriveAccountKeys(rawUsername, rawPassword)
        assertEquals(expectedNormUser, accountKeys.username)
        assertEquals(expectedAuthKey, accountKeys.authKey)
        assertEquals(syncCode, CloudCrypto.unsealAccountEnvelope(accountKeys, wrappedCode))

        val reSealed = CloudCrypto.sealAccountEnvelope(accountKeys, syncCode)
        assertEquals(syncCode, CloudCrypto.unsealAccountEnvelope(accountKeys, reSealed.wrappedCode))

        // Tampered AAD / wrong username must fail
        val wrongKeys = CloudCrypto.deriveAccountKeys("other_user_99", rawPassword)
        assertThrows(CryptoProtocolException::class.java) {
            CloudCrypto.unsealAccountEnvelope(wrongKeys, wrappedCode)
        }
    }

    @Test
    fun `mergeLedgers matches TypeScript golden merge-vectors`() {
        val root = json.parseToJsonElement(goldenFile("merge-vectors.json").readText()).jsonObject
        val cases = root["cases"]!!.jsonArray
        for (el in cases) {
            val c = el.jsonObject
            val name = c["name"]!!.jsonPrimitive.content
            val local = LedgerCanonicalJson.decodeSnapshotObject(c["local"]!!.jsonObject)
            val remote = LedgerCanonicalJson.decodeSnapshotObject(c["remote"]!!.jsonObject)
            val expected = LedgerCanonicalJson.decodeSnapshotObject(c["expected"]!!.jsonObject)

            val actual = MergeEngine.mergeLedgers(local, remote).snapshot
            assertEquals(expected.transactions, actual.transactions, "Failed transactions in $name")
            assertEquals(expected.savingsGoals, actual.savingsGoals, "Failed savingsGoals in $name")
            assertEquals(expected.meta, actual.meta, "Failed meta in $name")
        }
    }

    @Test
    fun `ArchiveZip preserves fixed webp path and verifies sha256`() {
        val root = json.parseToJsonElement(goldenFile("crypto-vectors.json").readText()).jsonObject
        val snap = LedgerCanonicalJson.decodeSnapshotObject(root["rsh1"]!!.jsonObject["snapshot"]!!.jsonObject)
        val fakeJpeg = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xE0.toByte(), 1, 2, 3, 4)
        val sha = CryptoPrimitives.sha256Hex(fakeJpeg)
        val withAsset = snap.copy(
            assets = listOf(
                MediaAsset(
                    id = "asset-1",
                    sha256 = sha,
                    mimeType = "image/jpeg",
                    width = 100,
                    height = 100,
                    sizeBytes = fakeJpeg.size.toLong(),
                    createdAt = 1735000000000L,
                    updatedAt = 1735000000000L,
                    deletedAt = null,
                )
            )
        )
        val zip = ArchiveZip.exportZip(withAsset) { fakeJpeg }
        val imported = ArchiveZip.importZip(zip)
        assertEquals(0, imported.skippedImages)
        assertEquals(1, imported.snapshot.assets.size)
        assertEquals(fakeJpeg.toList(), imported.imageBytesBySha256[sha]!!.toList())
    }

    @Test
    fun `ArchiveZip skips malformed sha256 asset metadata and blocks path traversal`() {
        val root = json.parseToJsonElement(goldenFile("crypto-vectors.json").readText()).jsonObject
        val snap = LedgerCanonicalJson.decodeSnapshotObject(root["rsh1"]!!.jsonObject["snapshot"]!!.jsonObject)
        val badAsset = MediaAsset(
            id = "asset-bad",
            sha256 = "../evil",
            mimeType = "image/webp",
            width = 10,
            height = 10,
            sizeBytes = 4,
            createdAt = 1735000000000L,
            updatedAt = 1735000000000L,
            deletedAt = null,
        )
        val zip = ArchiveZip.exportZip(snap.copy(assets = listOf(badAsset))) { byteArrayOf(1, 2, 3, 4) }
        val imported = ArchiveZip.importZip(zip)
        assertEquals(1, imported.skippedImages)
        assertEquals(0, imported.snapshot.assets.size)
    }

    @Test
    fun `mergeGoalDeposits matches web parity without premature clamping`() {
        val m = dev.rishi.ledger.core.model.ProtocolConstants.JS_MAX_SAFE_INTEGER
        val d1 = dev.rishi.ledger.core.model.SavingsDeposit(id = "d-1", date = "2026-12-28", amountCents = m, updatedAt = 10L)
        val d2Local = dev.rishi.ledger.core.model.SavingsDeposit(id = "d-2", date = "2026-12-29", amountCents = 1L, updatedAt = 10L)
        val d2RemoteDeleted = d2Local.copy(updatedAt = 20L, deletedAt = 20L)
        val goalLocal = dev.rishi.ledger.core.model.SavingsGoal(
            id = "g-parity",
            name = "Parity",
            targetCents = m,
            currentCents = m,
            deposits = listOf(d1, d2Local),
            updatedAt = 20L,
        )
        val goalRemote = goalLocal.copy(deposits = listOf(d1, d2RemoteDeleted), updatedAt = 10L)
        val root = json.parseToJsonElement(goldenFile("crypto-vectors.json").readText()).jsonObject
        val base = LedgerCanonicalJson.decodeSnapshotObject(root["rsh1"]!!.jsonObject["snapshot"]!!.jsonObject)
        val merged = MergeEngine.mergeLedgers(
            base.copy(savingsGoals = listOf(goalLocal)),
            base.copy(savingsGoals = listOf(goalRemote)),
        ).snapshot.savingsGoals.single { it.id == "g-parity" }
        assertEquals(m - 1L, merged.currentCents)
    }
}
