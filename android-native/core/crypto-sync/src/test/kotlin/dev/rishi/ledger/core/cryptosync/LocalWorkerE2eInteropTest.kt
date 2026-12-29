package dev.rishi.ledger.core.cryptosync

import dev.rishi.ledger.core.model.Account
import dev.rishi.ledger.core.model.AccountKind
import dev.rishi.ledger.core.model.Category
import dev.rishi.ledger.core.model.CategoryFlow
import dev.rishi.ledger.core.model.FlowType
import dev.rishi.ledger.core.model.LedgerSnapshot
import dev.rishi.ledger.core.model.RecordSource
import dev.rishi.ledger.core.model.Transaction
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test

/**
 * 面向本地临时 Cloudflare Worker + D1 的真实端到端 E2EE 互操作测试。
 * 仅在设置环境变量 RISHI_LOCAL_WORKER_URL 与 RISHI_LOCAL_SETUP_CODE 时运行（CI 离线默认跳过）。
 */
class LocalWorkerE2eInteropTest {
    @Test
    fun `full account register, login, RSH1 sync, 412 conflict merge, 304 etag, password reset and delete`() = runBlocking {
        val baseUrl = System.getenv("RISHI_LOCAL_WORKER_URL")?.trim().orEmpty()
        val setupCode = System.getenv("RISHI_LOCAL_SETUP_CODE")?.trim().orEmpty()
        assumeTrue(baseUrl.isNotEmpty() && setupCode.isNotEmpty(), "Set RISHI_LOCAL_WORKER_URL & RISHI_LOCAL_SETUP_CODE to run local Worker E2E")

        val client = CloudSyncHttpClient(baseUrlProvider = { baseUrl })
        val syncCode = CloudCrypto.generateSyncCode()
        val creds = CloudCrypto.deriveSyncCredentials(syncCode)
        val username = "e2e_user_${System.currentTimeMillis() % 100000}"
        val pass1 = "RishiStrongPass!2026"
        val pass2 = "RishiNewResetPass#2026"

        val now = System.currentTimeMillis()
        val baseAccount = Account("acc-wx", "微信", AccountKind.WECHAT, 0L, true, 1, now, null)
        val baseCat = Category("cat-food", "餐饮", CategoryFlow.EXPENSE, "food", "food", null, 1, now, null)
        val tx1 = Transaction("tx-1", "2026-12-29", "12:15", FlowType.EXPENSE, 2450L, "cat-food", "acc-wx", note = "午饭牛肉面", source = RecordSource.MANUAL, updatedAt = now)
        val snap1 = LedgerSnapshot(accounts = listOf(baseAccount), categories = listOf(baseCat), transactions = listOf(tx1))

        // 1. 错误 SETUP_CODE 必须被拒 (403)
        val badCreate = client.putLedger(creds.accessToken, creds.encryptionKey, snap1, expectedRevision = null, setupCode = "wrong-code")
        assertTrue(badCreate is CloudApiResult.Error && badCreate.httpStatus == 403, "Expected 403 for bad setup code, got $badCreate")

        // 2. 正确 SETUP_CODE 首次建账 (201, revision=1)
        val created = client.putLedger(creds.accessToken, creds.encryptionKey, snap1, expectedRevision = null, setupCode = setupCode)
        assertTrue(created is CloudApiResult.Success && created.data == 1L, "Expected revision=1, got $created")

        // 3. 注册 RSA1 账号
        val keys1 = CloudCrypto.deriveAccountKeys(username, pass1)
        val env1 = CloudCrypto.sealAccountEnvelope(keys1, syncCode)
        val reg = client.registerAccount(creds.accessToken, env1)
        assertTrue(reg is CloudApiResult.Success, "Register failed: $reg")

        // 4. 错误密码登录必须失败，正确密码登录可解封出原同步码
        val badKeys = CloudCrypto.deriveAccountKeys(username, "WrongPassword12345")
        val badLogin = client.loginAccount(badKeys.username, badKeys.authKey)
        assertTrue(badLogin is CloudApiResult.Error && badLogin.httpStatus == 401, "Expected 401 for wrong password, got $badLogin")

        val goodLogin = client.loginAccount(keys1.username, keys1.authKey)
        assertTrue(goodLogin is CloudApiResult.Success, "Good login failed: $goodLogin")
        val unsealedCode = CloudCrypto.unsealAccountEnvelope(keys1, (goodLogin as CloudApiResult.Success).data)
        assertEquals(syncCode, unsealedCode)

        // 5. 拉取并核对 ETag 304 NotModified
        val pulled1 = client.getLedger(creds.accessToken, creds.encryptionKey, ifNoneMatchRevision = null)
        assertTrue(pulled1 is CloudApiResult.Success && pulled1.revision == 1L, "Expected rev 1 pull, got $pulled1")
        assertEquals(2450L, (pulled1 as CloudApiResult.Success).data.transactions.single().amountCents)

        val notMod = client.getLedger(creds.accessToken, creds.encryptionKey, ifNoneMatchRevision = 1L)
        assertTrue(notMod is CloudApiResult.NotModified, "Expected 304 NotModified, got $notMod")

        // 6. 模拟双设备并发写入触发 412 Conflict + MergeEngine 合并收敛
        val tx2 = Transaction("tx-2", "2026-12-29", "18:30", FlowType.EXPENSE, 1800L, "cat-food", "acc-wx", note = "晚饭盖饭", source = RecordSource.MANUAL, updatedAt = now + 1000)
        val tx3 = Transaction("tx-3", "2026-12-29", "19:00", FlowType.INCOME, 50000L, "cat-food", "acc-wx", note = "兼职收入", source = RecordSource.MANUAL, updatedAt = now + 2000)

        val devAPush = client.putLedger(creds.accessToken, creds.encryptionKey, snap1.copy(transactions = listOf(tx1, tx2)), expectedRevision = 1L)
        assertTrue(devAPush is CloudApiResult.Success && devAPush.data == 2L, "Dev A push failed: $devAPush")

        val devBStalePush = client.putLedger(creds.accessToken, creds.encryptionKey, snap1.copy(transactions = listOf(tx1, tx3)), expectedRevision = 1L)
        assertTrue(devBStalePush is CloudApiResult.Conflict, "Expected 412 Conflict for stale rev 1, got $devBStalePush")

        val latestRemote = client.getLedger(creds.accessToken, creds.encryptionKey, ifNoneMatchRevision = null) as CloudApiResult.Success
        val merged = MergeEngine.mergeLedgers(snap1.copy(transactions = listOf(tx1, tx3)), latestRemote.data).snapshot
        assertEquals(3, merged.transactions.size)

        val devBMergedPush = client.putLedger(creds.accessToken, creds.encryptionKey, merged, expectedRevision = latestRemote.revision)
        assertTrue(devBMergedPush is CloudApiResult.Success && devBMergedPush.data == 3L, "Merged push failed: $devBMergedPush")

        // 7. 使用同步恢复码重设密码，旧密码立即失效，新密码登录并解密成功
        val keys2 = CloudCrypto.deriveAccountKeys(username, pass2)
        val env2 = CloudCrypto.sealAccountEnvelope(keys2, syncCode)
        val resetRes = client.resetPassword(creds.accessToken, env2)
        assertTrue(resetRes is CloudApiResult.Success, "Password reset failed: $resetRes")

        val oldPassLogin = client.loginAccount(keys1.username, keys1.authKey)
        assertTrue(oldPassLogin is CloudApiResult.Error && oldPassLogin.httpStatus == 401, "Old password should fail after reset, got $oldPassLogin")

        val newPassLogin = client.loginAccount(keys2.username, keys2.authKey) as CloudApiResult.Success
        assertEquals(syncCode, CloudCrypto.unsealAccountEnvelope(keys2, newPassLogin.data))

        // 8. 联删账本与账号（带 If-Match 乐观锁）
        val deleted = client.deleteLedger(creds.accessToken, expectedRevision = 3L)
        assertTrue(deleted is CloudApiResult.Success, "Delete ledger failed: $deleted")
        val afterDel = client.getLedger(creds.accessToken, creds.encryptionKey, ifNoneMatchRevision = null)
        assertTrue(afterDel is CloudApiResult.NotFound, "Expected 404 after delete, got $afterDel")
    }
}
