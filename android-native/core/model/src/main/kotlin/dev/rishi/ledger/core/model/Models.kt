package dev.rishi.ledger.core.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.Transient
import kotlinx.serialization.json.JsonElement
import java.math.BigInteger

object ProtocolConstants {
    const val JS_MAX_SAFE_INTEGER: Long = 9_007_199_254_740_991L
    const val JS_MIN_SAFE_INTEGER: Long = -9_007_199_254_740_991L
    const val JS_MAX_TIMESTAMP: Long = 8_640_000_000_000_000L

    fun isSafeJsInt(value: Long): Boolean = value in JS_MIN_SAFE_INTEGER..JS_MAX_SAFE_INTEGER
    fun isValidTimestamp(value: Long): Boolean = value in 0L..JS_MAX_TIMESTAMP
    fun clampSafeCents(value: Long): Long = value.coerceIn(JS_MIN_SAFE_INTEGER, JS_MAX_SAFE_INTEGER)
    fun clampTimestamp(value: Long): Long = value.coerceIn(0L, JS_MAX_TIMESTAMP)
    fun positiveDeletedAt(nowMs: Long): Long = clampTimestamp(if (nowMs > 0L) nowMs else 1L)
}

interface SyncEntity {
    val id: String
    val updatedAt: Long
    val deletedAt: Long?

    val isDeleted: Boolean
        get() = deletedAt != null && deletedAt!! > 0L
}

@Serializable
enum class FlowType {
    @SerialName("income") INCOME,
    @SerialName("expense") EXPENSE,
    @SerialName("transfer") TRANSFER;

    fun wireName(): String = when (this) {
        INCOME -> "income"
        EXPENSE -> "expense"
        TRANSFER -> "transfer"
    }

    companion object {
        fun fromWire(value: String): FlowType = when (value) {
            "income" -> INCOME
            "transfer" -> TRANSFER
            else -> EXPENSE
        }
    }
}

@Serializable
enum class CategoryFlow {
    @SerialName("expense") EXPENSE,
    @SerialName("income") INCOME;

    fun wireName(): String = when (this) {
        EXPENSE -> "expense"
        INCOME -> "income"
    }

    companion object {
        fun fromWire(value: String): CategoryFlow = if (value == "income") INCOME else EXPENSE
    }
}

@Serializable
enum class AccountKind {
    @SerialName("wechat") WECHAT,
    @SerialName("alipay") ALIPAY,
    @SerialName("bank") BANK,
    @SerialName("cash") CASH,
    @SerialName("other") OTHER;

    fun wireName(): String = when (this) {
        WECHAT -> "wechat"
        ALIPAY -> "alipay"
        BANK -> "bank"
        CASH -> "cash"
        OTHER -> "other"
    }

    companion object {
        fun fromWire(value: String): AccountKind = when (value) {
            "wechat" -> WECHAT
            "alipay" -> ALIPAY
            "bank" -> BANK
            "cash" -> CASH
            else -> OTHER
        }
    }
}

@Serializable
enum class RecordSource {
    @SerialName("manual") MANUAL,
    @SerialName("nlp_local") NLP_LOCAL,
    @SerialName("nlp_ai") NLP_AI,
    @SerialName("csv_wechat") CSV_WECHAT,
    @SerialName("csv_alipay") CSV_ALIPAY,
    @SerialName("recurring") RECURRING,
    @SerialName("file_local") FILE_LOCAL,
    @SerialName("file_ai") FILE_AI,
    @SerialName("auto_notify") AUTO_NOTIFY;

    fun wireName(): String = when (this) {
        MANUAL -> "manual"
        NLP_LOCAL -> "nlp_local"
        NLP_AI -> "nlp_ai"
        CSV_WECHAT -> "csv_wechat"
        CSV_ALIPAY -> "csv_alipay"
        RECURRING -> "recurring"
        FILE_LOCAL -> "file_local"
        FILE_AI -> "file_ai"
        AUTO_NOTIFY -> "auto_notify"
    }

    companion object {
        fun fromWire(value: String): RecordSource = entries.firstOrNull { it.wireName() == value } ?: MANUAL
    }
}

@Serializable
enum class RecurringCadence {
    @SerialName("daily") DAILY,
    @SerialName("weekly") WEEKLY,
    @SerialName("monthly") MONTHLY;

    fun wireName(): String = when (this) {
        DAILY -> "daily"
        WEEKLY -> "weekly"
        MONTHLY -> "monthly"
    }

    companion object {
        fun fromWire(value: String): RecurringCadence = when (value) {
            "daily" -> DAILY
            "weekly" -> WEEKLY
            else -> MONTHLY
        }
    }
}

@Serializable
data class Account(
    override val id: String,
    val name: String,
    val kind: AccountKind,
    val initialBalanceCents: Long,
    val includeInNetWorth: Boolean,
    val sortOrder: Int,
    override val updatedAt: Long,
    override val deletedAt: Long? = null,
) : SyncEntity

@Serializable
data class Category(
    override val id: String,
    val name: String,
    val flow: CategoryFlow,
    val icon: String,
    val colorToken: String,
    val monthlyBudgetCents: Long? = null,
    val sortOrder: Int,
    override val updatedAt: Long,
    override val deletedAt: Long? = null,
) : SyncEntity

@Serializable
data class Transaction(
    override val id: String,
    val date: String,
    val time: String,
    val type: FlowType,
    val amountCents: Long,
    val categoryId: String,
    val accountId: String,
    val targetAccountId: String? = null,
    val note: String,
    val tags: List<String> = emptyList(),
    val worthy: Boolean = false,
    val linkedJournalId: String? = null,
    val assetIds: List<String>? = null,
    val source: RecordSource = RecordSource.MANUAL,
    val fingerprint: String? = null,
    val importBatchId: String? = null,
    override val updatedAt: Long,
    override val deletedAt: Long? = null,
) : SyncEntity

@Serializable
data class JournalEntry(
    override val id: String,
    val date: String,
    val title: String,
    val body: String,
    val mood: String? = null,
    val tags: List<String> = emptyList(),
    val assetIds: List<String> = emptyList(),
    val linkedTxIds: List<String> = emptyList(),
    val highlight: Boolean = false,
    override val updatedAt: Long,
    override val deletedAt: Long? = null,
) : SyncEntity

@Serializable
data class MediaAsset(
    override val id: String,
    val sha256: String,
    val mimeType: String,
    val width: Int,
    val height: Int,
    val sizeBytes: Long,
    val createdAt: Long,
    override val updatedAt: Long,
    override val deletedAt: Long? = null,
    @Transient val localPath: String = "",
    @Transient val thumbPath: String = "",
) : SyncEntity

@Serializable
data class RecurringRule(
    override val id: String,
    val title: String,
    val type: CategoryFlow,
    val amountCents: Long,
    val categoryId: String,
    val accountId: String,
    val cadence: RecurringCadence,
    val dayOfPeriod: Int? = null,
    val autoPost: Boolean = false,
    val enabled: Boolean = true,
    val startDate: String? = null,
    val lastTriggeredDate: String? = null,
    override val updatedAt: Long,
    override val deletedAt: Long? = null,
) : SyncEntity

@Serializable
data class SavingsDeposit(
    val id: String,
    val date: String,
    val amountCents: Long,
    val note: String? = null,
    val updatedAt: Long? = null,
    val deletedAt: Long? = null,
) {
    val isDeleted: Boolean
        get() = deletedAt != null && deletedAt > 0L

    fun effectiveUpdatedAt(): Long = updatedAt ?: deletedAt ?: 0L
}

@Serializable
data class SavingsGoal(
    override val id: String,
    val name: String,
    val targetCents: Long,
    val currentCents: Long,
    val deadline: String = "",
    val linkedAccountId: String? = null,
    val deposits: List<SavingsDeposit> = emptyList(),
    val boughtAt: String? = null,
    override val updatedAt: Long,
    override val deletedAt: Long? = null,
) : SyncEntity {
    fun exactLiveDepositSum(): BigInteger = Money.exactSumCents(deposits.filter { !it.isDeleted }.map { it.amountCents })
    fun exactBaseCents(): BigInteger = BigInteger.valueOf(currentCents).subtract(exactLiveDepositSum())
    fun liveDepositSum(): Long = Money.clampSafeBigInt(exactLiveDepositSum())
    fun baseCents(): Long = Money.clampSafeBigInt(exactBaseCents())
}

@Serializable
data class AppMetaRecord(
    val key: String,
    val value: JsonElement,
    val updatedAt: Long,
)

@Serializable
data class LedgerSnapshot(
    val accounts: List<Account> = emptyList(),
    val categories: List<Category> = emptyList(),
    val transactions: List<Transaction> = emptyList(),
    val journalEntries: List<JournalEntry> = emptyList(),
    val assets: List<MediaAsset> = emptyList(),
    val recurringRules: List<RecurringRule> = emptyList(),
    val savingsGoals: List<SavingsGoal> = emptyList(),
    val meta: List<AppMetaRecord> = emptyList(),
)

enum class ThemeMode {
    SYSTEM,
    PAPER,
    CHARCOAL,
}

@Serializable
data class FeedbackPreferences(
    val hapticsEnabled: Boolean = true,
    val soundEnabled: Boolean = false,
)

@Serializable
data class AIProfileModel(
    val id: String,
    val name: String,
    val providerKind: String, // "zhipu" | "openai_compatible" | "rules"
    val baseUrl: String,
    val model: String,
    val imageModel: String? = null,
    val effort: String? = null,
    val updatedAt: Long = 0L,
)

@Serializable
data class AutoBookPendingItem(
    val id: String,
    val fingerprint: String,
    val platform: String,
    val type: FlowType,
    val amountCents: Long,
    val date: String,
    val time: String,
    val merchant: String,
    val accountName: String,
    val categoryName: String,
    val rawSummary: String,
    val postedAt: Long,
)
