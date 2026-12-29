package dev.rishi.ledger.core.cryptosync

import dev.rishi.ledger.core.model.Account
import dev.rishi.ledger.core.model.AccountKind
import dev.rishi.ledger.core.model.AppMetaRecord
import dev.rishi.ledger.core.model.Category
import dev.rishi.ledger.core.model.CategoryFlow
import dev.rishi.ledger.core.model.FlowType
import dev.rishi.ledger.core.model.JournalEntry
import dev.rishi.ledger.core.model.LedgerSnapshot
import dev.rishi.ledger.core.model.MediaAsset
import dev.rishi.ledger.core.model.ProtocolConstants
import dev.rishi.ledger.core.model.RecordSource
import dev.rishi.ledger.core.model.RecurringCadence
import dev.rishi.ledger.core.model.RecurringRule
import dev.rishi.ledger.core.model.SavingsDeposit
import dev.rishi.ledger.core.model.SavingsGoal
import dev.rishi.ledger.core.model.SyncEntity
import dev.rishi.ledger.core.model.Transaction
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put

/**
 * 严格按 src/domain/types.ts 声明键序序列化与反序列化，确保 winsTie 与双端 RSH1 JSON 字节级一致。
 */
object LedgerCanonicalJson {
    val json = Json {
        ignoreUnknownKeys = true
        explicitNulls = true
        encodeDefaults = true
    }

    fun encodeAccount(row: Account): JsonObject = buildJsonObject {
        put("id", row.id)
        put("name", row.name)
        put("kind", row.kind.wireName())
        put("initialBalanceCents", row.initialBalanceCents)
        put("includeInNetWorth", row.includeInNetWorth)
        put("sortOrder", row.sortOrder)
        put("updatedAt", row.updatedAt)
        put("deletedAt", row.deletedAt?.let(::JsonPrimitive) ?: JsonNull)
    }

    fun encodeCategory(row: Category): JsonObject = buildJsonObject {
        put("id", row.id)
        put("name", row.name)
        put("flow", row.flow.wireName())
        put("icon", row.icon)
        put("colorToken", row.colorToken)
        put("monthlyBudgetCents", row.monthlyBudgetCents?.let(::JsonPrimitive) ?: JsonNull)
        put("sortOrder", row.sortOrder)
        put("updatedAt", row.updatedAt)
        put("deletedAt", row.deletedAt?.let(::JsonPrimitive) ?: JsonNull)
    }

    fun encodeTransaction(row: Transaction): JsonObject = buildJsonObject {
        put("id", row.id)
        put("date", row.date)
        put("time", row.time)
        put("type", row.type.wireName())
        put("amountCents", row.amountCents)
        put("categoryId", row.categoryId)
        put("accountId", row.accountId)
        row.targetAccountId?.let { put("targetAccountId", it) }
        put("note", row.note)
        put("tags", buildJsonArray { row.tags.forEach { add(JsonPrimitive(it)) } })
        put("worthy", row.worthy)
        row.linkedJournalId?.let { put("linkedJournalId", it) }
        row.assetIds?.let { ids -> put("assetIds", buildJsonArray { ids.forEach { add(JsonPrimitive(it)) } }) }
        put("source", row.source.wireName())
        row.fingerprint?.let { put("fingerprint", it) }
        row.importBatchId?.let { put("importBatchId", it) }
        put("updatedAt", row.updatedAt)
        put("deletedAt", row.deletedAt?.let(::JsonPrimitive) ?: JsonNull)
    }

    fun encodeJournalEntry(row: JournalEntry): JsonObject = buildJsonObject {
        put("id", row.id)
        put("date", row.date)
        put("title", row.title)
        put("body", row.body)
        row.mood?.let { put("mood", it) }
        put("tags", buildJsonArray { row.tags.forEach { add(JsonPrimitive(it)) } })
        put("assetIds", buildJsonArray { row.assetIds.forEach { add(JsonPrimitive(it)) } })
        put("linkedTxIds", buildJsonArray { row.linkedTxIds.forEach { add(JsonPrimitive(it)) } })
        put("highlight", row.highlight)
        put("updatedAt", row.updatedAt)
        put("deletedAt", row.deletedAt?.let(::JsonPrimitive) ?: JsonNull)
    }

    fun encodeMediaAsset(row: MediaAsset): JsonObject = buildJsonObject {
        put("id", row.id)
        put("sha256", row.sha256)
        put("mimeType", row.mimeType)
        put("width", row.width)
        put("height", row.height)
        put("sizeBytes", row.sizeBytes)
        put("createdAt", row.createdAt)
        put("updatedAt", row.updatedAt)
        put("deletedAt", row.deletedAt?.let(::JsonPrimitive) ?: JsonNull)
    }

    fun encodeRecurringRule(row: RecurringRule): JsonObject = buildJsonObject {
        put("id", row.id)
        put("title", row.title)
        put("type", row.type.wireName())
        put("amountCents", row.amountCents)
        put("categoryId", row.categoryId)
        put("accountId", row.accountId)
        put("cadence", row.cadence.wireName())
        put("dayOfPeriod", row.dayOfPeriod?.let(::JsonPrimitive) ?: JsonNull)
        put("autoPost", row.autoPost)
        put("enabled", row.enabled)
        row.startDate?.let { put("startDate", it) }
        put("lastTriggeredDate", row.lastTriggeredDate?.let(::JsonPrimitive) ?: JsonNull)
        put("updatedAt", row.updatedAt)
        put("deletedAt", row.deletedAt?.let(::JsonPrimitive) ?: JsonNull)
    }

    fun encodeSavingsDeposit(row: SavingsDeposit): JsonObject = buildJsonObject {
        put("id", row.id)
        put("date", row.date)
        put("amountCents", row.amountCents)
        row.note?.let { put("note", it) }
        row.updatedAt?.let { put("updatedAt", it) }
        if (row.deletedAt != null) put("deletedAt", row.deletedAt) else put("deletedAt", JsonNull)
    }

    fun encodeSavingsGoal(row: SavingsGoal, omitDepositsForTieBreak: Boolean = false): JsonObject = buildJsonObject {
        put("id", row.id)
        put("name", row.name)
        put("targetCents", row.targetCents)
        put("currentCents", if (omitDepositsForTieBreak) row.baseCents() else row.currentCents)
        put("deadline", row.deadline)
        row.linkedAccountId?.let { put("linkedAccountId", it) }
        if (!omitDepositsForTieBreak) {
            put("deposits", buildJsonArray { row.deposits.forEach { add(encodeSavingsDeposit(it)) } })
        }
        row.boughtAt?.let { put("boughtAt", it) }
        put("updatedAt", row.updatedAt)
        put("deletedAt", row.deletedAt?.let(::JsonPrimitive) ?: JsonNull)
    }

    fun encodeMeta(row: AppMetaRecord): JsonObject = buildJsonObject {
        put("key", row.key)
        put("value", row.value)
        put("updatedAt", row.updatedAt)
    }

    fun encodeSnapshotObject(snapshot: LedgerSnapshot): JsonObject = buildJsonObject {
        put("accounts", buildJsonArray { snapshot.accounts.forEach { add(encodeAccount(it)) } })
        put("categories", buildJsonArray { snapshot.categories.forEach { add(encodeCategory(it)) } })
        put("transactions", buildJsonArray { snapshot.transactions.forEach { add(encodeTransaction(it)) } })
        put("journalEntries", buildJsonArray { snapshot.journalEntries.forEach { add(encodeJournalEntry(it)) } })
        put("assets", buildJsonArray { snapshot.assets.forEach { add(encodeMediaAsset(it)) } })
        put("recurringRules", buildJsonArray { snapshot.recurringRules.forEach { add(encodeRecurringRule(it)) } })
        put("savingsGoals", buildJsonArray { snapshot.savingsGoals.forEach { add(encodeSavingsGoal(it)) } })
        put("meta", buildJsonArray { snapshot.meta.forEach { add(encodeMeta(it)) } })
    }

    fun encodeSnapshot(snapshot: LedgerSnapshot): String =
        json.encodeToString(JsonObject.serializer(), encodeSnapshotObject(snapshot))

    fun tieKey(entity: SyncEntity): String {
        val obj = when (entity) {
            is Account -> encodeAccount(entity)
            is Category -> encodeCategory(entity)
            is Transaction -> encodeTransaction(entity)
            is JournalEntry -> encodeJournalEntry(entity)
            is MediaAsset -> encodeMediaAsset(entity)
            is RecurringRule -> encodeRecurringRule(entity)
            is SavingsGoal -> encodeSavingsGoal(entity, omitDepositsForTieBreak = true)
            else -> throw IllegalArgumentException("Unsupported SyncEntity: ${entity::class}")
        }
        return json.encodeToString(JsonObject.serializer(), obj)
    }

    fun tieKeyDeposit(deposit: SavingsDeposit): String =
        json.encodeToString(JsonObject.serializer(), encodeSavingsDeposit(deposit))

    fun encodeJsonElement(element: JsonElement): String =
        json.encodeToString(JsonElement.serializer(), element)

    fun decodeSnapshot(rawJson: String): LedgerSnapshot {
        val root = json.parseToJsonElement(rawJson).jsonObject
        return decodeSnapshotObject(root)
    }

    fun decodeSnapshotObject(root: JsonObject): LedgerSnapshot {
        val accounts = root["accounts"]?.jsonArray?.map { decodeAccount(it.jsonObject) } ?: emptyList()
        val categories = root["categories"]?.jsonArray?.map { decodeCategory(it.jsonObject) } ?: emptyList()
        val transactions = root["transactions"]?.jsonArray?.map { decodeTransaction(it.jsonObject) } ?: emptyList()
        val journals = root["journalEntries"]?.jsonArray?.map { decodeJournal(it.jsonObject) } ?: emptyList()
        val assets = root["assets"]?.jsonArray?.map { decodeMediaAsset(it.jsonObject) } ?: emptyList()
        val rules = root["recurringRules"]?.jsonArray?.map { decodeRecurringRule(it.jsonObject) } ?: emptyList()
        val goals = root["savingsGoals"]?.jsonArray?.map { decodeSavingsGoal(it.jsonObject) } ?: emptyList()
        val meta = root["meta"]?.jsonArray?.map { decodeMeta(it.jsonObject) } ?: emptyList()
        return LedgerSnapshot(accounts, categories, transactions, journals, assets, rules, goals, meta)
    }

    private fun reqString(obj: JsonObject, key: String): String =
        obj[key]?.jsonPrimitive?.contentOrNull ?: throw CryptoProtocolException("Missing string field: $key")

    private fun optString(obj: JsonObject, key: String): String? =
        obj[key]?.takeUnless { it is JsonNull }?.jsonPrimitive?.contentOrNull

    private fun reqLong(obj: JsonObject, key: String): Long =
        obj[key]?.jsonPrimitive?.longOrNull ?: throw CryptoProtocolException("Missing integer field: $key")

    private fun optLong(obj: JsonObject, key: String): Long? =
        obj[key]?.takeUnless { it is JsonNull }?.jsonPrimitive?.longOrNull

    private fun stringList(obj: JsonObject, key: String): List<String> =
        obj[key]?.takeUnless { it is JsonNull }?.jsonArray?.mapNotNull { it.jsonPrimitive.contentOrNull } ?: emptyList()

    private fun decodeAccount(o: JsonObject) = Account(
        id = reqString(o, "id"),
        name = reqString(o, "name"),
        kind = AccountKind.fromWire(reqString(o, "kind")),
        initialBalanceCents = reqLong(o, "initialBalanceCents"),
        includeInNetWorth = o["includeInNetWorth"]?.jsonPrimitive?.booleanOrNull ?: true,
        sortOrder = o["sortOrder"]?.jsonPrimitive?.intOrNull ?: 0,
        updatedAt = reqLong(o, "updatedAt"),
        deletedAt = optLong(o, "deletedAt"),
    )

    private fun decodeCategory(o: JsonObject) = Category(
        id = reqString(o, "id"),
        name = reqString(o, "name"),
        flow = CategoryFlow.fromWire(reqString(o, "flow")),
        icon = o["icon"]?.jsonPrimitive?.contentOrNull ?: "other",
        colorToken = o["colorToken"]?.jsonPrimitive?.contentOrNull ?: "other",
        monthlyBudgetCents = optLong(o, "monthlyBudgetCents"),
        sortOrder = o["sortOrder"]?.jsonPrimitive?.intOrNull ?: 0,
        updatedAt = reqLong(o, "updatedAt"),
        deletedAt = optLong(o, "deletedAt"),
    )

    private fun decodeTransaction(o: JsonObject) = Transaction(
        id = reqString(o, "id"),
        date = reqString(o, "date"),
        time = o["time"]?.jsonPrimitive?.contentOrNull ?: "00:00",
        type = FlowType.fromWire(reqString(o, "type")),
        amountCents = reqLong(o, "amountCents"),
        categoryId = o["categoryId"]?.jsonPrimitive?.contentOrNull ?: "cat-other",
        accountId = o["accountId"]?.jsonPrimitive?.contentOrNull ?: "account-wechat",
        targetAccountId = optString(o, "targetAccountId"),
        note = o["note"]?.jsonPrimitive?.contentOrNull ?: "",
        tags = stringList(o, "tags"),
        worthy = o["worthy"]?.jsonPrimitive?.booleanOrNull ?: false,
        linkedJournalId = optString(o, "linkedJournalId"),
        assetIds = o["assetIds"]?.takeUnless { it is JsonNull }?.jsonArray?.mapNotNull { it.jsonPrimitive.contentOrNull },
        source = RecordSource.fromWire(o["source"]?.jsonPrimitive?.contentOrNull ?: "manual"),
        fingerprint = optString(o, "fingerprint"),
        importBatchId = optString(o, "importBatchId"),
        updatedAt = reqLong(o, "updatedAt"),
        deletedAt = optLong(o, "deletedAt"),
    )

    private fun decodeJournal(o: JsonObject) = JournalEntry(
        id = reqString(o, "id"),
        date = reqString(o, "date"),
        title = o["title"]?.jsonPrimitive?.contentOrNull ?: "",
        body = o["body"]?.jsonPrimitive?.contentOrNull ?: "",
        mood = optString(o, "mood"),
        tags = stringList(o, "tags"),
        assetIds = stringList(o, "assetIds"),
        linkedTxIds = stringList(o, "linkedTxIds"),
        highlight = o["highlight"]?.jsonPrimitive?.booleanOrNull ?: false,
        updatedAt = reqLong(o, "updatedAt"),
        deletedAt = optLong(o, "deletedAt"),
    )

    private fun decodeMediaAsset(o: JsonObject) = MediaAsset(
        id = reqString(o, "id"),
        sha256 = o["sha256"]?.jsonPrimitive?.contentOrNull ?: "",
        mimeType = o["mimeType"]?.jsonPrimitive?.contentOrNull ?: "image/webp",
        width = o["width"]?.jsonPrimitive?.intOrNull ?: 0,
        height = o["height"]?.jsonPrimitive?.intOrNull ?: 0,
        sizeBytes = o["sizeBytes"]?.jsonPrimitive?.longOrNull ?: 0L,
        createdAt = o["createdAt"]?.jsonPrimitive?.longOrNull ?: 0L,
        updatedAt = reqLong(o, "updatedAt"),
        deletedAt = optLong(o, "deletedAt"),
    )

    private fun decodeRecurringRule(o: JsonObject) = RecurringRule(
        id = reqString(o, "id"),
        title = reqString(o, "title"),
        type = CategoryFlow.fromWire(reqString(o, "type")),
        amountCents = reqLong(o, "amountCents"),
        categoryId = o["categoryId"]?.jsonPrimitive?.contentOrNull ?: "cat-other",
        accountId = o["accountId"]?.jsonPrimitive?.contentOrNull ?: "account-wechat",
        cadence = RecurringCadence.fromWire(o["cadence"]?.jsonPrimitive?.contentOrNull ?: "monthly"),
        dayOfPeriod = o["dayOfPeriod"]?.takeUnless { it is JsonNull }?.jsonPrimitive?.intOrNull,
        autoPost = o["autoPost"]?.jsonPrimitive?.booleanOrNull ?: false,
        enabled = o["enabled"]?.jsonPrimitive?.booleanOrNull ?: true,
        startDate = optString(o, "startDate"),
        lastTriggeredDate = optString(o, "lastTriggeredDate"),
        updatedAt = reqLong(o, "updatedAt"),
        deletedAt = optLong(o, "deletedAt"),
    )

    private fun decodeSavingsDeposit(o: JsonObject) = SavingsDeposit(
        id = reqString(o, "id"),
        date = o["date"]?.jsonPrimitive?.contentOrNull ?: "",
        amountCents = reqLong(o, "amountCents"),
        note = optString(o, "note"),
        updatedAt = optLong(o, "updatedAt"),
        deletedAt = optLong(o, "deletedAt"),
    )

    private fun decodeSavingsGoal(o: JsonObject) = SavingsGoal(
        id = reqString(o, "id"),
        name = reqString(o, "name"),
        targetCents = reqLong(o, "targetCents"),
        currentCents = reqLong(o, "currentCents"),
        deadline = o["deadline"]?.jsonPrimitive?.contentOrNull ?: "",
        linkedAccountId = optString(o, "linkedAccountId"),
        deposits = o["deposits"]?.takeUnless { it is JsonNull }?.jsonArray?.map { decodeSavingsDeposit(it.jsonObject) } ?: emptyList(),
        boughtAt = optString(o, "boughtAt"),
        updatedAt = reqLong(o, "updatedAt"),
        deletedAt = optLong(o, "deletedAt"),
    )

    private fun decodeMeta(o: JsonObject) = AppMetaRecord(
        key = reqString(o, "key"),
        value = o["value"] ?: JsonNull,
        updatedAt = reqLong(o, "updatedAt"),
    )
}

object LedgerNormalize {
    const val SYNC_OPTIONS_KEY = "pref:syncOptions"
    const val API_KEYS_VAULT_KEY = "secret:aiKeys"
    const val AI_PROFILES_KEY = "pref:aiProfiles"

    private val SETTINGS_META_KEYS = setOf(
        "pref:look",
        "pref:feedback",
        "pref:shibao",
        "pref:autoBook",
        AI_PROFILES_KEY,
        SYNC_OPTIONS_KEY,
        API_KEYS_VAULT_KEY,
    )

    private val PRIVATE_META_KEYS = setOf(
        "aiConfig",
        "pinAuth",
        "cloudSync",
        "lastLedgerId",
        "lastClearEpoch",
        "pendingCloudClearAt",
        "cloudClearUndo",
        "localEpoch",
        "localWipeEpoch",
        "autoBookPending",
        API_KEYS_VAULT_KEY,
    )

    fun isLedgerMetaKey(key: String): Boolean = key == "monthlyBudgetCents" || key.startsWith("day:")

    fun isSettingsMetaKey(key: String): Boolean = key in SETTINGS_META_KEYS

    fun isSyncableMetaKey(key: String): Boolean = isLedgerMetaKey(key) || isSettingsMetaKey(key)

    fun withoutSecrets(snapshot: LedgerSnapshot): LedgerSnapshot = snapshot.copy(
        meta = snapshot.meta.filterNot { it.key in PRIVATE_META_KEYS }
    )

    fun prepareCloudSnapshot(snapshot: LedgerSnapshot): LedgerSnapshot {
        val syncOptions = snapshot.meta.find { it.key == SYNC_OPTIONS_KEY }?.value as? JsonObject
        val syncApiKeys = syncOptions?.get("syncApiKeys")?.jsonPrimitive?.booleanOrNull == true
        val vaultRow = snapshot.meta.find { it.key == API_KEYS_VAULT_KEY }
        val vaultObj = vaultRow?.value as? JsonObject
        val vaultCleared = vaultObj?.get("cleared")?.jsonPrimitive?.booleanOrNull == true

        val baseMeta = withoutSecrets(snapshot).meta.filter { isSyncableMetaKey(it.key) }.toMutableList()
        if (vaultRow != null && (vaultCleared || syncApiKeys)) {
            baseMeta.add(normalizeSettingsMeta(vaultRow))
        }
        return snapshot.copy(
            assets = emptyList(),
            meta = baseMeta,
        )
    }

    fun normalizeSettingsMeta(row: AppMetaRecord): AppMetaRecord {
        if (!ProtocolConstants.isValidTimestamp(row.updatedAt)) {
            throw CryptoProtocolException("Invalid meta timestamp for ${row.key}")
        }
        val obj = row.value as? JsonObject ?: throw CryptoProtocolException("Invalid settings meta object: ${row.key}")
        val cleanObj = when (row.key) {
            "pref:look" -> {
                val skin = obj["skin"]?.jsonPrimitive?.contentOrNull
                val accent = obj["accent"]?.jsonPrimitive?.intOrNull
                val rs = obj["rs"]?.jsonPrimitive?.doubleOrNull
                val fs = obj["fs"]?.jsonPrimitive?.doubleOrNull
                val gap = obj["gap"]?.jsonPrimitive?.doubleOrNull
                val slim = obj["slim"]?.jsonPrimitive?.booleanOrNull
                if (skin !in setOf("paper", "swiss", "night", "auto") || accent == null || rs == null || !rs.isFinite()
                    || fs == null || !fs.isFinite() || gap == null || !gap.isFinite() || slim == null
                ) {
                    throw CryptoProtocolException("Invalid pref:look")
                }
                buildJsonObject {
                    put("skin", skin)
                    put("accent", accent)
                    put("rs", obj["rs"]!!)
                    put("fs", obj["fs"]!!)
                    put("gap", obj["gap"]!!)
                    put("slim", slim)
                }
            }
            "pref:feedback" -> {
                val sound = obj["soundEnabled"]?.jsonPrimitive?.booleanOrNull
                val haptics = obj["hapticsEnabled"]?.jsonPrimitive?.booleanOrNull
                if (sound == null || haptics == null) throw CryptoProtocolException("Invalid pref:feedback")
                buildJsonObject {
                    put("soundEnabled", sound)
                    put("hapticsEnabled", haptics)
                }
            }
            "pref:shibao" -> {
                val visible = obj["visible"]?.jsonPrimitive?.booleanOrNull
                val quiet = obj["quiet"]?.jsonPrimitive?.booleanOrNull
                if (visible == null || quiet == null) throw CryptoProtocolException("Invalid pref:shibao")
                buildJsonObject {
                    put("visible", visible)
                    put("quiet", quiet)
                }
            }
            "pref:autoBook" -> {
                val enabled = obj["enabled"]?.jsonPrimitive?.booleanOrNull
                val mode = obj["mode"]?.jsonPrimitive?.contentOrNull
                val useAi = obj["useAiEnrich"]?.jsonPrimitive?.booleanOrNull
                val packages = obj["packages"] as? JsonArray
                val ignoreKeywords = obj["ignoreKeywords"] as? JsonArray
                val changedAt = obj["updatedAt"]?.jsonPrimitive?.longOrNull
                if (enabled == null || mode !in setOf("auto", "review") || useAi == null || packages == null
                    || ignoreKeywords == null || changedAt == null || !ProtocolConstants.isValidTimestamp(changedAt)
                ) {
                    throw CryptoProtocolException("Invalid pref:autoBook")
                }
                buildJsonObject {
                    put("enabled", enabled)
                    put("mode", mode)
                    put("useAiEnrich", useAi)
                    put("packages", packages)
                    put("ignoreKeywords", ignoreKeywords)
                    put("updatedAt", changedAt)
                }
            }
            SYNC_OPTIONS_KEY -> {
                val syncApiKeys = obj["syncApiKeys"]?.jsonPrimitive?.booleanOrNull
                    ?: throw CryptoProtocolException("Invalid pref:syncOptions")
                buildJsonObject { put("syncApiKeys", syncApiKeys) }
            }
            API_KEYS_VAULT_KEY -> {
                val v = obj["v"]?.jsonPrimitive?.intOrNull
                if (v != 1) throw CryptoProtocolException("Invalid secret:aiKeys version")
                val cleared = obj["cleared"]?.jsonPrimitive?.booleanOrNull
                if (cleared == true) {
                    buildJsonObject {
                        put("v", 1)
                        put("cleared", true)
                    }
                } else {
                    val cipher = obj["cipher"]?.jsonPrimitive?.contentOrNull
                    if (cleared != null || cipher == null || !Regex("^[A-Za-z0-9_-]+$").matches(cipher)) {
                        throw CryptoProtocolException("Invalid secret:aiKeys cipher")
                    }
                    buildJsonObject {
                        put("v", 1)
                        put("cipher", cipher)
                    }
                }
            }
            AI_PROFILES_KEY -> {
                val activeId = obj["activeProfileId"]?.takeUnless { it is JsonNull }?.jsonPrimitive?.contentOrNull
                val profiles = obj["profiles"] as? JsonArray ?: throw CryptoProtocolException("Invalid pref:aiProfiles")
                val seen = HashSet<String>()
                val cleanProfiles = buildJsonArray {
                    for (el in profiles) {
                        val p = el as? JsonObject ?: throw CryptoProtocolException("Invalid profile entry")
                        val id = p["id"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotEmpty() && seen.add(it) }
                            ?: throw CryptoProtocolException("Invalid or duplicate profile id")
                        val name = p["name"]?.jsonPrimitive?.contentOrNull ?: throw CryptoProtocolException("Missing name")
                        val kind = p["providerKind"]?.jsonPrimitive?.contentOrNull
                        if (kind !in setOf("zhipu", "openai_compatible", "local_magpie", "local_model", "rules")) {
                            throw CryptoProtocolException("Invalid providerKind")
                        }
                        val baseUrl = p["baseUrl"]?.jsonPrimitive?.contentOrNull ?: ""
                        val model = p["model"]?.jsonPrimitive?.contentOrNull ?: ""
                        val changedAt = p["updatedAt"]?.jsonPrimitive?.longOrNull
                            ?.takeIf { ProtocolConstants.isValidTimestamp(it) }
                            ?: throw CryptoProtocolException("Invalid profile updatedAt")
                        add(buildJsonObject {
                            put("id", id)
                            put("name", name)
                            put("providerKind", kind)
                            put("baseUrl", baseUrl)
                            put("model", model)
                            p["imageModel"]?.takeUnless { it is JsonNull }?.jsonPrimitive?.contentOrNull?.let { put("imageModel", it) }
                            p["effort"]?.takeUnless { it is JsonNull }?.jsonPrimitive?.contentOrNull?.let { put("effort", it) }
                            put("updatedAt", changedAt)
                        })
                    }
                }
                if (activeId != null && activeId !in seen) throw CryptoProtocolException("activeProfileId missing")
                buildJsonObject {
                    put("activeProfileId", activeId?.let(::JsonPrimitive) ?: JsonNull)
                    put("profiles", cleanProfiles)
                }
            }
            else -> throw CryptoProtocolException("Unknown settings meta key: ${row.key}")
        }
        return AppMetaRecord(row.key, cleanObj, row.updatedAt)
    }

    fun normalizeLedger(snapshot: LedgerSnapshot): LedgerSnapshot {
        fun <T : SyncEntity> checkIds(list: List<T>, label: String) {
            val ids = HashSet<String>(list.size)
            for (row in list) {
                if (row.id.isEmpty() || !ids.add(row.id)) {
                    throw CryptoProtocolException("Duplicate or empty id in $label: ${row.id}")
                }
                if (!ProtocolConstants.isValidTimestamp(row.updatedAt)) {
                    throw CryptoProtocolException("Invalid updatedAt in $label: ${row.id}")
                }
                if (row.deletedAt != null && !ProtocolConstants.isValidTimestamp(row.deletedAt!!)) {
                    throw CryptoProtocolException("Invalid deletedAt in $label: ${row.id}")
                }
            }
        }
        checkIds(snapshot.accounts, "accounts")
        checkIds(snapshot.categories, "categories")
        checkIds(snapshot.transactions, "transactions")
        checkIds(snapshot.journalEntries, "journalEntries")
        checkIds(snapshot.recurringRules, "recurringRules")
        checkIds(snapshot.savingsGoals, "savingsGoals")
        checkIds(snapshot.assets, "assets")

        for (a in snapshot.accounts) {
            if (!ProtocolConstants.isSafeJsInt(a.initialBalanceCents)) {
                throw CryptoProtocolException("Unsafe account balance: ${a.id}")
            }
        }
        for (t in snapshot.transactions) {
            if (!ProtocolConstants.isSafeJsInt(t.amountCents)) {
                throw CryptoProtocolException("Unsafe transaction amount: ${t.id}")
            }
        }
        for (g in snapshot.savingsGoals) {
            if (!ProtocolConstants.isSafeJsInt(g.targetCents) || !ProtocolConstants.isSafeJsInt(g.currentCents)) {
                throw CryptoProtocolException("Unsafe goal amount: ${g.id}")
            }
            val depIds = HashSet<String>(g.deposits.size)
            for (d in g.deposits) {
                if (d.id.isEmpty() || !depIds.add(d.id)) throw CryptoProtocolException("Duplicate deposit id: ${d.id}")
                if (!ProtocolConstants.isSafeJsInt(d.amountCents)) throw CryptoProtocolException("Unsafe deposit amount: ${d.id}")
            }
        }

        val seenMeta = HashSet<String>()
        val cleanMeta = mutableListOf<AppMetaRecord>()
        for (m in snapshot.meta) {
            if (!isSyncableMetaKey(m.key)) continue
            if (!seenMeta.add(m.key)) throw CryptoProtocolException("Duplicate meta key: ${m.key}")
            cleanMeta.add(if (isSettingsMetaKey(m.key)) normalizeSettingsMeta(m) else m)
        }

        return snapshot.copy(
            transactions = snapshot.transactions.map { it.copy(assetIds = it.assetIds ?: emptyList()) },
            meta = cleanMeta,
        )
    }
}
