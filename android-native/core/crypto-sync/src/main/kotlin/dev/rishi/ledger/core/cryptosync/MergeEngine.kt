package dev.rishi.ledger.core.cryptosync

import dev.rishi.ledger.core.model.AppMetaRecord
import dev.rishi.ledger.core.model.LedgerSnapshot
import dev.rishi.ledger.core.model.Money
import dev.rishi.ledger.core.model.SavingsDeposit
import dev.rishi.ledger.core.model.SavingsGoal
import dev.rishi.ledger.core.model.SyncEntity
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.jsonPrimitive

data class MergeStats(
    val inserted: Int = 0,
    val updated: Int = 0,
    val keptLocal: Int = 0,
)

data class MergeResult(
    val snapshot: LedgerSnapshot,
    val stats: Map<String, MergeStats>,
)

/**
 * 确定性 LWW 冲突裁决引擎：与 src/domain/sync/mergeEngine.ts 100% 字节级一致。
 */
object MergeEngine {
    private fun <T : SyncEntity> winsTie(local: T, remote: T): Boolean {
        if (local.isDeleted != remote.isDeleted) return remote.isDeleted
        return LedgerCanonicalJson.tieKey(remote) > LedgerCanonicalJson.tieKey(local)
    }

    private fun winsDepositTie(local: SavingsDeposit, remote: SavingsDeposit): Boolean {
        if (local.isDeleted != remote.isDeleted) return remote.isDeleted
        return LedgerCanonicalJson.tieKeyDeposit(remote) > LedgerCanonicalJson.tieKeyDeposit(local)
    }

    private fun <T : SyncEntity> mergeCollection(local: List<T>, remote: List<T>): Pair<List<T>, MergeStats> {
        val byId = LinkedHashMap<String, T>(local.size + remote.size)
        for (item in local) byId[item.id] = item
        var inserted = 0
        var updated = 0
        var keptLocal = 0
        for (incoming in remote) {
            val current = byId[incoming.id]
            if (current == null) {
                byId[incoming.id] = incoming
                inserted++
            } else if (incoming.updatedAt > current.updatedAt || (incoming.updatedAt == current.updatedAt && winsTie(current, incoming))) {
                byId[incoming.id] = incoming
                updated++
            } else {
                keptLocal++
            }
        }
        return byId.values.toList() to MergeStats(inserted, updated, keptLocal)
    }

    fun mergeGoalDeposits(winner: SavingsGoal, local: SavingsGoal?, remote: SavingsGoal?): SavingsGoal {
        val byId = LinkedHashMap<String, SavingsDeposit>()
        for (d in winner.deposits) byId[d.id] = d
        var changed = false
        for (src in listOfNotNull(local, remote)) {
            for (incoming in src.deposits) {
                val existing = byId[incoming.id]
                val incomingWins = existing == null ||
                    incoming.effectiveUpdatedAt() > existing.effectiveUpdatedAt() ||
                    (incoming.effectiveUpdatedAt() == existing.effectiveUpdatedAt() && winsDepositTie(existing, incoming))
                if (incomingWins && incoming != existing) {
                    byId[incoming.id] = incoming
                    changed = true
                }
            }
        }
        if (!changed) return winner
        val sortedDeposits = byId.values.sortedWith(
            compareBy<SavingsDeposit> { it.effectiveUpdatedAt() }.thenBy { it.id }
        )
        val baseBi = winner.exactBaseCents()
        val liveBi = Money.exactSumCents(sortedDeposits.filter { !it.isDeleted }.map { it.amountCents })
        return winner.copy(deposits = sortedDeposits, currentCents = Money.clampSafeBigInt(baseBi.add(liveBi)))
    }

    private fun winsMetaTie(local: AppMetaRecord, remote: AppMetaRecord): Boolean {
        if (local.key == LedgerNormalize.SYNC_OPTIONS_KEY) {
            val localOn = (local.value as? JsonObject)?.get("syncApiKeys")?.jsonPrimitive?.booleanOrNull == true
            val remoteOn = (remote.value as? JsonObject)?.get("syncApiKeys")?.jsonPrimitive?.booleanOrNull == true
            if (localOn != remoteOn) return !remoteOn // false beats true
        }
        if (local.key == LedgerNormalize.API_KEYS_VAULT_KEY) {
            val localCleared = (local.value as? JsonObject)?.get("cleared")?.jsonPrimitive?.booleanOrNull == true
            val remoteCleared = (remote.value as? JsonObject)?.get("cleared")?.jsonPrimitive?.booleanOrNull == true
            if (localCleared != remoteCleared) return remoteCleared // cleared beats cipher
        }
        return LedgerCanonicalJson.encodeJsonElement(remote.value) > LedgerCanonicalJson.encodeJsonElement(local.value)
    }

    private fun mergeMeta(local: List<AppMetaRecord>, remote: List<AppMetaRecord>): List<AppMetaRecord> {
        val byKey = LinkedHashMap<String, AppMetaRecord>()
        for (row in local) byKey[row.key] = row
        for (raw in remote) {
            if (!LedgerNormalize.isSyncableMetaKey(raw.key)) continue
            val incoming = if (LedgerNormalize.isSettingsMetaKey(raw.key)) {
                LedgerNormalize.normalizeSettingsMeta(raw)
            } else {
                raw
            }
            val current = byKey[incoming.key]
            if (current == null || incoming.updatedAt > current.updatedAt || (incoming.updatedAt == current.updatedAt && winsMetaTie(current, incoming))) {
                byKey[incoming.key] = incoming
            }
        }
        return byKey.values.toList()
    }

    fun mergeLedgers(local: LedgerSnapshot, remote: LedgerSnapshot): MergeResult {
        val (accounts, sAcc) = mergeCollection(local.accounts, remote.accounts)
        val (categories, sCat) = mergeCollection(local.categories, remote.categories)
        val (transactions, sTx) = mergeCollection(local.transactions, remote.transactions)
        val (journals, sJour) = mergeCollection(local.journalEntries, remote.journalEntries)
        val (rules, sRule) = mergeCollection(local.recurringRules, remote.recurringRules)
        val (rawGoals, sGoal) = mergeCollection(local.savingsGoals, remote.savingsGoals)
        val (assets, sAsset) = mergeCollection(local.assets, remote.assets)

        val localGoals = local.savingsGoals.associateBy { it.id }
        val remoteGoals = remote.savingsGoals.associateBy { it.id }
        val mergedGoals = rawGoals.map { goal ->
            mergeGoalDeposits(goal, localGoals[goal.id], remoteGoals[goal.id])
        }
        val mergedMeta = mergeMeta(local.meta, remote.meta)

        val snapshot = LedgerSnapshot(
            accounts = accounts,
            categories = categories,
            transactions = transactions,
            journalEntries = journals,
            assets = assets,
            recurringRules = rules,
            savingsGoals = mergedGoals,
            meta = mergedMeta,
        )
        return MergeResult(
            snapshot = snapshot,
            stats = mapOf(
                "accounts" to sAcc,
                "categories" to sCat,
                "transactions" to sTx,
                "journalEntries" to sJour,
                "recurringRules" to sRule,
                "savingsGoals" to sGoal,
                "assets" to sAsset,
            ),
        )
    }
}
