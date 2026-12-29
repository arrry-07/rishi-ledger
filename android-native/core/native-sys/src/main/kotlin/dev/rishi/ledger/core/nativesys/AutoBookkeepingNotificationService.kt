package dev.rishi.ledger.core.nativesys

import android.app.Notification
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import dev.rishi.ledger.core.model.AutoBookPendingItem
import dev.rishi.ledger.core.model.DefaultSeedData
import dev.rishi.ledger.core.parser.PaymentNotificationInput
import dev.rishi.ledger.core.parser.PaymentNotificationParser
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import java.util.concurrent.Executors

/**
 * 11 应用消费通知自动记账服务（Kotlin 原生化，替代旧 Capacitor AutoBookkeepingNotificationService）：
 * - 忽略群汇总、聊天会话通知与非支付消息；
 * - 使用与 TS 字节级一致的 PaymentNotificationParser 与 FNV-1a fingerprint 去重；
 * - 队列落盘至 AndroidKeyStore AES-256-GCM 密封存储，绝不打印任何明文通知内容或包名。
 */
class AutoBookkeepingNotificationService : NotificationListenerService() {
    private val writer = Executors.newSingleThreadExecutor()
    private val json = Json { ignoreUnknownKeys = true }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        val pkg = sbn.packageName ?: return
        if (pkg !in PaymentNotificationParser.PAYMENT_PLATFORMS) return

        val notification = sbn.notification ?: return
        if ((notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return
        if (notification.category == Notification.CATEGORY_MESSAGE) return
        val extras = notification.extras ?: return
        if (extras.containsKey(Notification.EXTRA_MESSAGES) || extras.containsKey(Notification.EXTRA_CONVERSATION_TITLE)) return

        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.take(120).orEmpty()
        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.take(1024).orEmpty()
        val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.take(1024).orEmpty()
        val body = bigText.ifBlank { text }
        if (body.isBlank()) return

        val postedAt = sbn.postTime.takeIf { it > 0L } ?: System.currentTimeMillis()
        val key = sbn.key.orEmpty()

        writer.execute {
            runCatching {
                val vault = KeystoreVault(applicationContext, prefsName = "rishi_autobook_sealed", keyAlias = "rishi_autobook_queue_v1")
                if (vault.getSecret("enabled") == "false") return@execute
                val categories = DefaultSeedData.defaultCategories(postedAt)
                val parsed = PaymentNotificationParser.parse(
                    PaymentNotificationInput(key = key, packageName = pkg, title = title, text = body, postedAt = postedAt),
                    categories,
                ) ?: return@execute

                val existing = vault.getSecret("queue_v1")?.let {
                    runCatching { json.decodeFromString(ListSerializer(AutoBookPendingItem.serializer()), it) }.getOrDefault(emptyList())
                }.orEmpty()

                val duplicate = existing.any {
                    it.fingerprint == parsed.fingerprint ||
                        (it.platform == parsed.platform && it.type == parsed.type && it.amountCents == parsed.amountCents && kotlin.math.abs(it.postedAt - postedAt) <= 120_000L)
                }
                if (duplicate) return@execute

                val item = AutoBookPendingItem(
                    id = "notify-${parsed.fingerprint}",
                    fingerprint = parsed.fingerprint,
                    platform = parsed.platform,
                    type = parsed.type,
                    amountCents = parsed.amountCents,
                    date = parsed.date,
                    time = parsed.time,
                    merchant = parsed.merchant,
                    accountName = parsed.accountName,
                    categoryName = parsed.categoryName,
                    rawSummary = parsed.rawSummary,
                    postedAt = postedAt,
                )
                val next = (listOf(item) + existing).take(200)
                vault.putSecret("queue_v1", json.encodeToString(ListSerializer(AutoBookPendingItem.serializer()), next))
            }
        }
    }

    override fun onDestroy() {
        writer.shutdownNow()
        super.onDestroy()
    }

    companion object {
        fun isPermissionGranted(context: Context): Boolean {
            val cn = ComponentName(context, AutoBookkeepingNotificationService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                if (nm != null) return nm.isNotificationListenerAccessGranted(cn)
            }
            val enabled = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners").orEmpty()
            return enabled.contains(cn.flattenToString())
        }

        fun openPermissionSettings(context: Context) {
            val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
        }

        fun drainQueuedItems(context: Context): List<AutoBookPendingItem> {
            val vault = KeystoreVault(context.applicationContext, prefsName = "rishi_autobook_sealed", keyAlias = "rishi_autobook_queue_v1")
            val raw = vault.getSecret("queue_v1") ?: return emptyList()
            val items = runCatching {
                Json { ignoreUnknownKeys = true }.decodeFromString(ListSerializer(AutoBookPendingItem.serializer()), raw)
            }.getOrDefault(emptyList())
            if (items.isNotEmpty()) vault.removeSecret("queue_v1")
            return items
        }

        fun setCaptureEnabled(context: Context, enabled: Boolean) {
            val vault = KeystoreVault(context.applicationContext, prefsName = "rishi_autobook_sealed", keyAlias = "rishi_autobook_queue_v1")
            vault.putSecret("enabled", enabled.toString())
        }
    }
}
