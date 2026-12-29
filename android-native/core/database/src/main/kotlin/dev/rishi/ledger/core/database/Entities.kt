package dev.rishi.ledger.core.database

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

@Entity(
    tableName = "accounts",
    indices = [Index(value = ["deleted_at", "sort_order"])],
)
data class AccountEntity(
    @PrimaryKey val id: String,
    val name: String,
    val kind: String,
    @ColumnInfo(name = "initial_balance_cents") val initialBalanceCents: Long,
    @ColumnInfo(name = "include_in_net_worth") val includeInNetWorth: Boolean,
    @ColumnInfo(name = "sort_order") val sortOrder: Int,
    @ColumnInfo(name = "updated_at") val updatedAt: Long,
    @ColumnInfo(name = "deleted_at") val deletedAt: Long?,
)

@Entity(
    tableName = "categories",
    indices = [Index(value = ["flow", "deleted_at", "sort_order"])],
)
data class CategoryEntity(
    @PrimaryKey val id: String,
    val name: String,
    val flow: String,
    val icon: String,
    @ColumnInfo(name = "color_token") val colorToken: String,
    @ColumnInfo(name = "monthly_budget_cents") val monthlyBudgetCents: Long?,
    @ColumnInfo(name = "sort_order") val sortOrder: Int,
    @ColumnInfo(name = "updated_at") val updatedAt: Long,
    @ColumnInfo(name = "deleted_at") val deletedAt: Long?,
)

@Entity(
    tableName = "transactions",
    indices = [
        Index(value = ["deleted_at", "date", "time"]),
        Index(value = ["fingerprint"]),
        Index(value = ["import_batch_id"]),
        Index(value = ["linked_journal_id"]),
    ],
)
data class TransactionEntity(
    @PrimaryKey val id: String,
    val date: String,
    val time: String,
    val type: String,
    @ColumnInfo(name = "amount_cents") val amountCents: Long,
    @ColumnInfo(name = "category_id") val categoryId: String,
    @ColumnInfo(name = "account_id") val accountId: String,
    @ColumnInfo(name = "target_account_id") val targetAccountId: String?,
    val note: String,
    @ColumnInfo(name = "tags_json") val tagsJson: String,
    val worthy: Boolean,
    @ColumnInfo(name = "linked_journal_id") val linkedJournalId: String?,
    @ColumnInfo(name = "asset_ids_json") val assetIdsJson: String,
    val source: String,
    val fingerprint: String?,
    @ColumnInfo(name = "import_batch_id") val importBatchId: String?,
    @ColumnInfo(name = "updated_at") val updatedAt: Long,
    @ColumnInfo(name = "deleted_at") val deletedAt: Long?,
)

@Entity(
    tableName = "journal_entries",
    indices = [Index(value = ["deleted_at", "date"])],
)
data class JournalEntity(
    @PrimaryKey val id: String,
    val date: String,
    val title: String,
    val body: String,
    val mood: String?,
    @ColumnInfo(name = "tags_json") val tagsJson: String,
    @ColumnInfo(name = "asset_ids_json") val assetIdsJson: String,
    @ColumnInfo(name = "linked_tx_ids_json") val linkedTxIdsJson: String,
    val highlight: Boolean,
    @ColumnInfo(name = "updated_at") val updatedAt: Long,
    @ColumnInfo(name = "deleted_at") val deletedAt: Long?,
)

@Entity(tableName = "media_assets")
data class MediaAssetEntity(
    @PrimaryKey val id: String,
    val sha256: String,
    @ColumnInfo(name = "mime_type") val mimeType: String,
    @ColumnInfo(name = "local_path") val localPath: String,
    @ColumnInfo(name = "thumb_path") val thumbPath: String,
    val width: Int,
    val height: Int,
    @ColumnInfo(name = "size_bytes") val sizeBytes: Long,
    @ColumnInfo(name = "created_at") val createdAt: Long,
    @ColumnInfo(name = "updated_at") val updatedAt: Long,
    @ColumnInfo(name = "deleted_at") val deletedAt: Long?,
)

@Entity(tableName = "recurring_rules")
data class RecurringRuleEntity(
    @PrimaryKey val id: String,
    val title: String,
    val type: String,
    @ColumnInfo(name = "amount_cents") val amountCents: Long,
    @ColumnInfo(name = "category_id") val categoryId: String,
    @ColumnInfo(name = "account_id") val accountId: String,
    val cadence: String,
    @ColumnInfo(name = "day_of_period") val dayOfPeriod: Int?,
    @ColumnInfo(name = "auto_post") val autoPost: Boolean,
    val enabled: Boolean,
    @ColumnInfo(name = "start_date") val startDate: String?,
    @ColumnInfo(name = "last_triggered_date") val lastTriggeredDate: String?,
    @ColumnInfo(name = "updated_at") val updatedAt: Long,
    @ColumnInfo(name = "deleted_at") val deletedAt: Long?,
)

@Entity(tableName = "savings_goals")
data class SavingsGoalEntity(
    @PrimaryKey val id: String,
    val name: String,
    @ColumnInfo(name = "target_cents") val targetCents: Long,
    @ColumnInfo(name = "current_cents") val currentCents: Long,
    @ColumnInfo(name = "base_cents") val baseCents: Long,
    val deadline: String,
    @ColumnInfo(name = "linked_account_id") val linkedAccountId: String?,
    @ColumnInfo(name = "bought_at") val boughtAt: String?,
    @ColumnInfo(name = "updated_at") val updatedAt: Long,
    @ColumnInfo(name = "deleted_at") val deletedAt: Long?,
)

@Entity(
    tableName = "savings_deposits",
    indices = [Index(value = ["goal_id"])],
)
data class SavingsDepositEntity(
    @PrimaryKey val id: String,
    @ColumnInfo(name = "goal_id") val goalId: String,
    val date: String,
    @ColumnInfo(name = "amount_cents") val amountCents: Long,
    val note: String?,
    @ColumnInfo(name = "updated_at") val updatedAt: Long?,
    @ColumnInfo(name = "deleted_at") val deletedAt: Long?,
)

@Entity(tableName = "ledger_meta")
data class LedgerMetaEntity(
    @PrimaryKey val key: String,
    @ColumnInfo(name = "value_json") val valueJson: String,
    @ColumnInfo(name = "updated_at") val updatedAt: Long,
)

@Entity(tableName = "local_state")
data class LocalStateEntity(
    @PrimaryKey val key: String,
    @ColumnInfo(name = "value_json") val valueJson: String,
    @ColumnInfo(name = "updated_at") val updatedAt: Long,
)
