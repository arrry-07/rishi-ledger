package dev.rishi.ledger.core.parser

import dev.rishi.ledger.core.model.Category
import dev.rishi.ledger.core.model.FlowType
import dev.rishi.ledger.core.model.Transaction

data class NLPContext(
    val date: String? = null,
    val time: String? = null,
    val accounts: List<String>? = null,
    val categories: List<String>? = null,
    val categoryRows: List<Category>? = null,
)

data class AmountOption(
    val label: String,
    val amountCents: Long,
)

data class TransactionDraft(
    val id: String,
    val date: String,
    val time: String,
    val type: FlowType,
    val amountCents: Long,
    val category: String,
    val account: String,
    val targetAccount: String? = null,
    val note: String,
    val tags: List<String> = emptyList(),
    val worthy: Boolean = false,
    val linkedJournalIndex: Int? = null,
    val source: String = "local",
    val check: String? = null,
    val amountOptions: List<AmountOption> = emptyList(),
)

data class JournalDraft(
    val id: String,
    val date: String,
    val title: String,
    val body: String,
    val mood: String? = null,
    val tags: List<String> = emptyList(),
    val highlight: Boolean = false,
    val linkedTransactionIndexes: List<Int> = emptyList(),
    val source: String = "local",
)

data class DateRange(val from: String, val to: String)

data class QueryDSL(
    val dateRange: DateRange,
    val flow: String, // "expense" | "income" | "transfer" | "net"
    val categoryNames: List<String>? = null,
    val accountNames: List<String>? = null,
    val worthyOnly: Boolean? = null,
    val aggregation: String, // "sum" | "count" | "avg" | "compare"
    val perDay: Boolean? = null,
    val compareRange: DateRange? = null,
)

data class ParseResult(
    val kind: String, // "entry" | "query"
    val source: String, // "local" | "ai"
    val rawText: String,
    val transactions: List<TransactionDraft> = emptyList(),
    val journals: List<JournalDraft> = emptyList(),
    val query: QueryDSL? = null,
    val hint: String? = null,
    val notices: List<String>? = null,
)

data class QueryResult(
    val totalCents: Long,
    val count: Int,
    val averageCents: Long,
    val compareTotalCents: Long? = null,
    val deltaCents: Long? = null,
    val matches: List<Transaction> = emptyList(),
)
