package dev.rishi.ledger.core.database

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.RawQuery
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.sqlite.db.SimpleSQLiteQuery
import androidx.sqlite.db.SupportSQLiteDatabase
import androidx.sqlite.db.SupportSQLiteQuery
import kotlinx.coroutines.flow.Flow

@Dao
interface LedgerDao {
    // Accounts
    @Query("SELECT * FROM accounts WHERE deleted_at IS NULL OR deleted_at <= 0 ORDER BY sort_order ASC")
    fun observeLiveAccounts(): Flow<List<AccountEntity>>

    @Query("SELECT * FROM accounts")
    suspend fun getAllAccounts(): List<AccountEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAccounts(items: List<AccountEntity>)

    @Query("DELETE FROM accounts")
    suspend fun deleteAllAccounts()

    // Categories
    @Query("SELECT * FROM categories WHERE deleted_at IS NULL OR deleted_at <= 0 ORDER BY sort_order ASC")
    fun observeLiveCategories(): Flow<List<CategoryEntity>>

    @Query("SELECT * FROM categories")
    suspend fun getAllCategories(): List<CategoryEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertCategories(items: List<CategoryEntity>)

    @Query("DELETE FROM categories")
    suspend fun deleteAllCategories()

    // Transactions
    @Query("SELECT * FROM transactions WHERE (deleted_at IS NULL OR deleted_at <= 0) AND date = :date ORDER BY time DESC, updated_at DESC")
    fun observeTransactionsByDate(date: String): Flow<List<TransactionEntity>>

    @Query("SELECT * FROM transactions WHERE (deleted_at IS NULL OR deleted_at <= 0) AND date >= :fromDate AND date <= :toDate ORDER BY date DESC, time DESC, updated_at DESC")
    fun observeTransactionsInRange(fromDate: String, toDate: String): Flow<List<TransactionEntity>>

    @Query("SELECT * FROM transactions WHERE (deleted_at IS NULL OR deleted_at <= 0) ORDER BY date DESC, time DESC, updated_at DESC")
    fun observeAllLiveTransactions(): Flow<List<TransactionEntity>>

    @Query("SELECT * FROM transactions WHERE deleted_at IS NOT NULL AND deleted_at > 0 ORDER BY deleted_at DESC")
    fun observeDeletedTransactions(): Flow<List<TransactionEntity>>

    @Query("SELECT * FROM transactions WHERE id = :id LIMIT 1")
    suspend fun getTransactionById(id: String): TransactionEntity?

    @Query("SELECT * FROM transactions")
    suspend fun getAllTransactions(): List<TransactionEntity>

    @Query("SELECT COUNT(*) FROM transactions WHERE deleted_at IS NULL OR deleted_at <= 0")
    suspend fun countLiveTransactions(): Int

    @Query("SELECT amount_cents FROM transactions WHERE (deleted_at IS NULL OR deleted_at <= 0) AND type = 'expense' AND date >= :fromDate AND date <= :toDate")
    fun observeExpenseAmountsInRange(fromDate: String, toDate: String): Flow<List<Long>>

    @Query("SELECT amount_cents FROM transactions WHERE (deleted_at IS NULL OR deleted_at <= 0) AND type = 'income' AND date >= :fromDate AND date <= :toDate")
    fun observeIncomeAmountsInRange(fromDate: String, toDate: String): Flow<List<Long>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertTransaction(item: TransactionEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertTransactions(items: List<TransactionEntity>)

    @Query("DELETE FROM transactions WHERE id = :id")
    suspend fun deleteTransactionById(id: String)

    @Query("DELETE FROM transactions WHERE deleted_at IS NOT NULL AND deleted_at > 0")
    suspend fun deleteAllDeletedTransactions()

    @Query("DELETE FROM transactions")
    suspend fun deleteAllTransactions()

    @RawQuery(observedEntities = [TransactionEntity::class])
    suspend fun searchTransactionsRaw(query: SupportSQLiteQuery): List<TransactionEntity>

    // Journals
    @Query("SELECT * FROM journal_entries WHERE (deleted_at IS NULL OR deleted_at <= 0) ORDER BY date DESC, updated_at DESC")
    fun observeLiveJournals(): Flow<List<JournalEntity>>

    @Query("SELECT * FROM journal_entries WHERE (deleted_at IS NULL OR deleted_at <= 0) AND date = :date ORDER BY updated_at DESC")
    fun observeJournalsByDate(date: String): Flow<List<JournalEntity>>

    @Query("SELECT * FROM journal_entries WHERE id = :id LIMIT 1")
    suspend fun getJournalById(id: String): JournalEntity?

    @Query("SELECT * FROM journal_entries")
    suspend fun getAllJournals(): List<JournalEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertJournal(item: JournalEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertJournals(items: List<JournalEntity>)

    @Query("DELETE FROM journal_entries")
    suspend fun deleteAllJournals()

    // Media Assets
    @Query("SELECT * FROM media_assets WHERE deleted_at IS NULL OR deleted_at <= 0 ORDER BY created_at DESC")
    fun observeLiveAssets(): Flow<List<MediaAssetEntity>>

    @Query("SELECT * FROM media_assets")
    suspend fun getAllAssets(): List<MediaAssetEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAssets(items: List<MediaAssetEntity>)

    @Query("DELETE FROM media_assets")
    suspend fun deleteAllAssets()

    // Recurring Rules
    @Query("SELECT * FROM recurring_rules WHERE deleted_at IS NULL OR deleted_at <= 0 ORDER BY updated_at DESC")
    fun observeLiveRecurringRules(): Flow<List<RecurringRuleEntity>>

    @Query("SELECT * FROM recurring_rules")
    suspend fun getAllRecurringRules(): List<RecurringRuleEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertRecurringRule(item: RecurringRuleEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertRecurringRules(items: List<RecurringRuleEntity>)

    @Query("DELETE FROM recurring_rules")
    suspend fun deleteAllRecurringRules()

    // Savings Goals & Deposits
    @Query("SELECT * FROM savings_goals WHERE deleted_at IS NULL OR deleted_at <= 0 ORDER BY updated_at DESC")
    fun observeLiveGoals(): Flow<List<SavingsGoalEntity>>

    @Query("SELECT * FROM savings_deposits")
    fun observeAllDeposits(): Flow<List<SavingsDepositEntity>>

    @Query("SELECT * FROM savings_goals")
    suspend fun getAllGoals(): List<SavingsGoalEntity>

    @Query("SELECT * FROM savings_deposits")
    suspend fun getAllDeposits(): List<SavingsDepositEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertGoals(items: List<SavingsGoalEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertDeposits(items: List<SavingsDepositEntity>)

    @Query("DELETE FROM savings_goals")
    suspend fun deleteAllGoals()

    @Query("DELETE FROM savings_deposits")
    suspend fun deleteAllDeposits()

    // Syncable Meta
    @Query("SELECT * FROM ledger_meta")
    fun observeAllMeta(): Flow<List<LedgerMetaEntity>>

    @Query("SELECT * FROM ledger_meta")
    suspend fun getAllMeta(): List<LedgerMetaEntity>

    @Query("SELECT * FROM ledger_meta WHERE key = :key LIMIT 1")
    suspend fun getMeta(key: String): LedgerMetaEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertMeta(item: LedgerMetaEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertMetaList(items: List<LedgerMetaEntity>)

    @Query("DELETE FROM ledger_meta")
    suspend fun deleteAllMeta()

    // Local-only Private State (never synced)
    @Query("SELECT * FROM local_state WHERE key = :key LIMIT 1")
    suspend fun getLocalState(key: String): LocalStateEntity?

    @Query("SELECT * FROM local_state")
    fun observeLocalState(): Flow<List<LocalStateEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertLocalState(item: LocalStateEntity)

    @Query("DELETE FROM local_state WHERE key = :key")
    suspend fun deleteLocalState(key: String)
}

@Database(
    entities = [
        AccountEntity::class,
        CategoryEntity::class,
        TransactionEntity::class,
        JournalEntity::class,
        MediaAssetEntity::class,
        RecurringRuleEntity::class,
        SavingsGoalEntity::class,
        SavingsDepositEntity::class,
        LedgerMetaEntity::class,
        LocalStateEntity::class,
    ],
    version = 1,
    exportSchema = true,
)
abstract class RishiDatabase : RoomDatabase() {
    abstract fun ledgerDao(): LedgerDao

    companion object {
        private const val DB_NAME = "rishi_ledger_native.db"

        @Volatile
        private var INSTANCE: RishiDatabase? = null

        fun build(context: Context): RishiDatabase = INSTANCE ?: synchronized(this) {
            INSTANCE ?: Room.databaseBuilder(
                context.applicationContext,
                RishiDatabase::class.java,
                DB_NAME,
            ).addCallback(object : Callback() {
                override fun onCreate(db: SupportSQLiteDatabase) {
                    super.onCreate(db)
                    setupFts5(db)
                }

                override fun onOpen(db: SupportSQLiteDatabase) {
                    super.onOpen(db)
                    setupFts5(db)
                }
            }).build().also { INSTANCE = it }
        }

        private fun isFts5CompiledIn(db: SupportSQLiteDatabase): Boolean = runCatching {
            db.query("PRAGMA compile_options").use { cursor ->
                while (cursor.moveToNext()) {
                    if (cursor.getString(0).equals("ENABLE_FTS5", ignoreCase = true)) {
                        return@runCatching true
                    }
                }
                false
            }
        }.getOrDefault(false)

        private fun readMasterSql(db: SupportSQLiteDatabase, name: String): String? = runCatching {
            db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", arrayOf(name)).use { c ->
                if (c.moveToFirst()) c.getString(0) else null
            }
        }.getOrNull()

        private fun purgeBrokenFts5Table(db: SupportSQLiteDatabase, tableName: String) {
            runCatching { db.execSQL("DROP TABLE IF EXISTS $tableName") }.onFailure {
                // 某些 OEM SQLite（如华为 EMUI/HarmonyOS API 29）在缺 fts5 模块时连 DROP VIRTUAL TABLE 也会失败，
                // 此时需要安全清理 sqlite_master 中的僵尸虚拟表定义后重建 FTS4。
                runCatching {
                    db.execSQL("PRAGMA writable_schema = ON")
                    db.execSQL("DELETE FROM sqlite_master WHERE type = 'table' AND name = ?", arrayOf(tableName))
                    runCatching { db.execSQL("PRAGMA writable_schema = RESET") }
                        .onFailure { db.execSQL("PRAGMA writable_schema = OFF") }
                }
            }
        }

        internal fun setupFts5(db: SupportSQLiteDatabase) {
            // 纯只读探测 ENABLE_FTS5，严禁在事务内盲执行 CREATE VIRTUAL TABLE USING fts5（部分 OEM SQLite 报错后会残留僵尸元数据）
            val useFts5 = isFts5CompiledIn(db)

            val existingTxFts = readMasterSql(db, "tx_fts")
            val existingJournalFts = readMasterSql(db, "journal_fts")
            var rebuiltTx = false
            var rebuiltJournal = false

            if (!useFts5 && existingTxFts?.contains("fts5", ignoreCase = true) == true) {
                db.execSQL("DROP TRIGGER IF EXISTS tx_fts_ai")
                db.execSQL("DROP TRIGGER IF EXISTS tx_fts_au")
                db.execSQL("DROP TRIGGER IF EXISTS tx_fts_ad")
                purgeBrokenFts5Table(db, "tx_fts")
                rebuiltTx = true
            }
            if (!useFts5 && existingJournalFts?.contains("fts5", ignoreCase = true) == true) {
                db.execSQL("DROP TRIGGER IF EXISTS journal_fts_ai")
                db.execSQL("DROP TRIGGER IF EXISTS journal_fts_au")
                db.execSQL("DROP TRIGGER IF EXISTS journal_fts_ad")
                purgeBrokenFts5Table(db, "journal_fts")
                rebuiltJournal = true
            }

            if (useFts5) {
                db.execSQL(
                    """
                    CREATE VIRTUAL TABLE IF NOT EXISTS tx_fts USING fts5(
                        tx_id UNINDEXED,
                        note,
                        tags,
                        tokenize='unicode61'
                    )
                    """.trimIndent()
                )
                db.execSQL(
                    """
                    CREATE VIRTUAL TABLE IF NOT EXISTS journal_fts USING fts5(
                        journal_id UNINDEXED,
                        title,
                        body,
                        tags,
                        tokenize='unicode61'
                    )
                    """.trimIndent()
                )
            } else {
                db.execSQL(
                    """
                    CREATE VIRTUAL TABLE IF NOT EXISTS tx_fts USING fts4(
                        tx_id,
                        note,
                        tags,
                        notindexed=tx_id,
                        tokenize=unicode61
                    )
                    """.trimIndent()
                )
                db.execSQL(
                    """
                    CREATE VIRTUAL TABLE IF NOT EXISTS journal_fts USING fts4(
                        journal_id,
                        title,
                        body,
                        tags,
                        notindexed=journal_id,
                        tokenize=unicode61
                    )
                    """.trimIndent()
                )
            }

            if (rebuiltTx) {
                runCatching {
                    db.execSQL("INSERT INTO tx_fts(tx_id, note, tags) SELECT id, note, tags_json FROM transactions")
                }
            }
            if (rebuiltJournal) {
                runCatching {
                    db.execSQL("INSERT INTO journal_fts(journal_id, title, body, tags) SELECT id, title, body, tags_json FROM journal_entries")
                }
            }

            db.execSQL(
                """
                CREATE TRIGGER IF NOT EXISTS tx_fts_ai AFTER INSERT ON transactions BEGIN
                    DELETE FROM tx_fts WHERE tx_id = new.id;
                    INSERT INTO tx_fts(tx_id, note, tags) VALUES (new.id, new.note, new.tags_json);
                END
                """.trimIndent()
            )
            db.execSQL(
                """
                CREATE TRIGGER IF NOT EXISTS tx_fts_au AFTER UPDATE ON transactions BEGIN
                    DELETE FROM tx_fts WHERE tx_id = old.id;
                    INSERT INTO tx_fts(tx_id, note, tags) VALUES (new.id, new.note, new.tags_json);
                END
                """.trimIndent()
            )
            db.execSQL(
                """
                CREATE TRIGGER IF NOT EXISTS tx_fts_ad AFTER DELETE ON transactions BEGIN
                    DELETE FROM tx_fts WHERE tx_id = old.id;
                END
                """.trimIndent()
            )
            db.execSQL(
                """
                CREATE TRIGGER IF NOT EXISTS journal_fts_ai AFTER INSERT ON journal_entries BEGIN
                    DELETE FROM journal_fts WHERE journal_id = new.id;
                    INSERT INTO journal_fts(journal_id, title, body, tags) VALUES (new.id, new.title, new.body, new.tags_json);
                END
                """.trimIndent()
            )
            db.execSQL(
                """
                CREATE TRIGGER IF NOT EXISTS journal_fts_au AFTER UPDATE ON journal_entries BEGIN
                    DELETE FROM journal_fts WHERE journal_id = old.id;
                    INSERT INTO journal_fts(journal_id, title, body, tags) VALUES (new.id, new.title, new.body, new.tags_json);
                END
                """.trimIndent()
            )
            db.execSQL(
                """
                CREATE TRIGGER IF NOT EXISTS journal_fts_ad AFTER DELETE ON journal_entries BEGIN
                    DELETE FROM journal_fts WHERE journal_id = old.id;
                END
                """.trimIndent()
            )
        }

        fun buildFtsTransactionQuery(keyword: String): SupportSQLiteQuery {
            val cleaned = keyword.trim()
            if (cleaned.isEmpty()) {
                return SimpleSQLiteQuery(
                    "SELECT * FROM transactions WHERE (deleted_at IS NULL OR deleted_at <= 0) ORDER BY date DESC, time DESC LIMIT 200"
                )
            }
            val escapedLike = cleaned.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            val likeArg = "%$escapedLike%"
            val ftsToken = cleaned
                .replace(Regex("[^\\p{L}\\p{N}\\s]"), " ")
                .split(Regex("\\s+"))
                .filter { it.isNotEmpty() }
                .joinToString(" ") { "$it*" }
            return if (ftsToken.isNotEmpty()) {
                SimpleSQLiteQuery(
                    """
                    SELECT t.* FROM transactions t
                    WHERE (t.deleted_at IS NULL OR t.deleted_at <= 0)
                      AND (
                        t.id IN (SELECT tx_id FROM tx_fts WHERE tx_fts MATCH ?)
                        OR t.note LIKE ? ESCAPE '\'
                        OR t.tags_json LIKE ? ESCAPE '\'
                      )
                    ORDER BY t.date DESC, t.time DESC
                    LIMIT 200
                    """.trimIndent(),
                    arrayOf(ftsToken, likeArg, likeArg),
                )
            } else {
                // 纯标点关键词（如 ¥ / ?）仅按 LIKE 精确匹配，绝不回退返回无关最新 200 笔
                SimpleSQLiteQuery(
                    """
                    SELECT t.* FROM transactions t
                    WHERE (t.deleted_at IS NULL OR t.deleted_at <= 0)
                      AND (
                        t.note LIKE ? ESCAPE '\'
                        OR t.tags_json LIKE ? ESCAPE '\'
                      )
                    ORDER BY t.date DESC, t.time DESC
                    LIMIT 200
                    """.trimIndent(),
                    arrayOf(likeArg, likeArg),
                )
            }
        }
    }
}
