package dev.rishi.ledger.feature.quickadd

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rishi.ledger.core.designsystem.components.CategoryBadge
import dev.rishi.ledger.core.designsystem.components.RishiBannerTone
import dev.rishi.ledger.core.designsystem.components.RishiCard
import dev.rishi.ledger.core.designsystem.components.RishiPill
import dev.rishi.ledger.core.designsystem.components.RishiStateBanner
import dev.rishi.ledger.core.designsystem.components.fullBleedHorizontal
import dev.rishi.ledger.core.designsystem.icons.RishiIcons
import dev.rishi.ledger.core.designsystem.motion.LocalRishiHaptics
import dev.rishi.ledger.core.designsystem.motion.RishiHapticTier
import dev.rishi.ledger.core.designsystem.motion.rishiPressScale
import dev.rishi.ledger.core.designsystem.theme.RishiRadius
import dev.rishi.ledger.core.designsystem.theme.RishiStroke
import dev.rishi.ledger.core.designsystem.theme.RishiTheme
import dev.rishi.ledger.core.model.Account
import dev.rishi.ledger.core.model.Category
import dev.rishi.ledger.core.model.CategoryFlow
import dev.rishi.ledger.core.model.DateUtils
import dev.rishi.ledger.core.model.FlowType
import dev.rishi.ledger.core.model.JournalEntry
import dev.rishi.ledger.core.model.MediaAsset
import dev.rishi.ledger.core.model.Money
import dev.rishi.ledger.core.model.ProtocolConstants
import dev.rishi.ledger.core.model.RecordSource
import dev.rishi.ledger.core.model.Transaction
import dev.rishi.ledger.core.parser.AiEndpointConfig
import dev.rishi.ledger.core.parser.AiParseOutcome
import dev.rishi.ledger.core.parser.DirectAiClient
import dev.rishi.ledger.core.parser.LocalNlpParser
import dev.rishi.ledger.core.parser.NLPContext
import dev.rishi.ledger.core.parser.ParseResult
import dev.rishi.ledger.core.parser.QueryDSL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.math.BigDecimal
import java.math.RoundingMode
import java.util.UUID

enum class QuickAddTab(val label: String) {
    QUICK("速记"),
    NLP("一段话"),
    RECEIPT("拍小票"),
    JOURNAL("记事"),
}

data class LocalQueryAnswer(
    val totalCents: Long,
    val count: Int,
    val topCategories: List<Pair<String, Long>>,
    val recentItems: List<Transaction>,
)

/**
 * 3 秒速记 / 编辑账目 / 一段话查账与记账 / 拍小票读图 / 记事 Sheet。
 */
@Composable
fun QuickAddSheetContent(
    initialTab: QuickAddTab = QuickAddTab.QUICK,
    initialNlpText: String = "",
    initialSharedImageBytes: ByteArray? = null,
    editingTransaction: Transaction? = null,
    editingJournal: JournalEntry? = null,
    selectedDate: String,
    accounts: List<Account>,
    categories: List<Category>,
    allTransactions: List<Transaction> = emptyList(),
    aiConfig: AiEndpointConfig,
    aiClient: DirectAiClient = remember { DirectAiClient() },
    onSaveTransactions: (List<Transaction>, Boolean) -> Unit,
    onSaveJournals: (List<JournalEntry>, Boolean) -> Unit,
    onSaveMediaAsset: suspend (ByteArray, String) -> MediaAsset,
    onDeleteTransaction: ((String) -> Unit)? = null,
    onDeleteJournal: ((String) -> Unit)? = null,
    onDismiss: () -> Unit,
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val largeFont = LocalDensity.current.fontScale >= 1.2f

    val isEditingTx = editingTransaction != null
    val isEditingJournal = editingJournal != null

    var activeTab by remember(initialTab, editingTransaction?.id, editingJournal?.id) {
        mutableStateOf(
            when {
                editingTransaction != null -> QuickAddTab.QUICK
                editingJournal != null -> QuickAddTab.JOURNAL
                else -> initialTab
            }
        )
    }

    // --- 速记 / 编辑账目状态 ---
    var flow by remember(editingTransaction?.id) { mutableStateOf(editingTransaction?.type ?: FlowType.EXPENSE) }
    var txDate by remember(editingTransaction?.id, selectedDate) { mutableStateOf(editingTransaction?.date ?: selectedDate) }
    val allFlowCats = remember(categories, flow) {
        val targetFlow = if (flow == FlowType.INCOME) CategoryFlow.INCOME else CategoryFlow.EXPENSE
        categories.filter { !it.isDeleted && it.flow == targetFlow && it.id != "cat-transfer" }
    }
    var showAllCategories by remember { mutableStateOf(false) }
    val visibleCats = remember(allFlowCats, showAllCategories) {
        if (showAllCategories || allFlowCats.size <= 8) allFlowCats else allFlowCats.take(8)
    }
    var selectedCatId by remember(editingTransaction?.id, allFlowCats) {
        val preferred = editingTransaction?.categoryId
        mutableStateOf(
            if (preferred != null && allFlowCats.any { it.id == preferred }) preferred
            else allFlowCats.firstOrNull()?.id ?: "cat-food"
        )
    }
    var selectedAccountId by remember(editingTransaction?.id, accounts) {
        mutableStateOf(editingTransaction?.accountId ?: accounts.firstOrNull()?.id ?: "account-wechat")
    }
    var targetAccountId by remember(editingTransaction?.id, accounts) {
        mutableStateOf(
            editingTransaction?.targetAccountId
                ?: accounts.firstOrNull { it.id != selectedAccountId }?.id
                ?: accounts.firstOrNull()?.id
                ?: "account-alipay"
        )
    }
    var note by remember(editingTransaction?.id) { mutableStateOf(editingTransaction?.note.orEmpty()) }
    var worthy by remember(editingTransaction?.id) { mutableStateOf(editingTransaction?.worthy ?: false) }
    var expr by remember(editingTransaction?.id) {
        mutableStateOf(
            editingTransaction?.let { formatCentsAsEditableExpr(it.amountCents) }.orEmpty()
        )
    }
    var quickError by remember { mutableStateOf<String?>(null) }
    var quickSubmitting by remember { mutableStateOf(false) }

    // --- 一段话独立状态 ---
    var nlpInput by remember(initialNlpText) { mutableStateOf(initialNlpText) }
    var nlpPreview by remember(initialNlpText) {
        mutableStateOf(
            if (initialNlpText.isNotBlank()) {
                LocalNlpParser.parseNaturalLanguage(
                    initialNlpText,
                    NLPContext(date = selectedDate, accounts = accounts.map { it.name }, categoryRows = categories),
                )
            } else null
        )
    }
    var nlpAiBusy by remember { mutableStateOf(false) }
    var nlpAiNotice by remember { mutableStateOf<String?>(null) }

    // --- 拍小票独立状态 ---
    var receiptBytes by remember(initialSharedImageBytes) { mutableStateOf(initialSharedImageBytes) }
    var receiptHint by remember { mutableStateOf("") }
    var receiptPreview by remember { mutableStateOf<ParseResult?>(null) }
    var receiptBusy by remember { mutableStateOf(false) }
    var receiptNotice by remember { mutableStateOf<String?>(null) }

    val receiptPhotoPicker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) {
            scope.launch {
                val bytes = withContext(Dispatchers.IO) {
                    runCatching { context.contentResolver.openInputStream(uri)?.use { it.readBytes() } }.getOrNull()
                }
                if (bytes != null) {
                    receiptBytes = bytes
                    receiptNotice = "已载入图片（${bytes.size / 1024} KB），点击「开始 AI 读图」识别"
                }
            }
        }
    }

    // --- 记事 / 编辑记事状态 ---
    var journalDate by remember(editingJournal?.id, selectedDate) { mutableStateOf(editingJournal?.date ?: selectedDate) }
    var journalTitle by remember(editingJournal?.id) { mutableStateOf(editingJournal?.title.orEmpty()) }
    var journalBody by remember(editingJournal?.id) { mutableStateOf(editingJournal?.body.orEmpty()) }
    var journalMood by remember(editingJournal?.id) { mutableStateOf(editingJournal?.mood ?: "平静") }
    var journalHighlight by remember(editingJournal?.id) { mutableStateOf(editingJournal?.highlight ?: false) }
    var journalImageBytes by remember(editingJournal?.id) { mutableStateOf<ByteArray?>(null) }

    val journalPhotoPicker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) {
            scope.launch {
                val bytes = withContext(Dispatchers.IO) {
                    runCatching { context.contentResolver.openInputStream(uri)?.use { it.readBytes() } }.getOrNull()
                }
                if (bytes != null) journalImageBytes = bytes
            }
        }
    }

    val fieldColors = OutlinedTextFieldDefaults.colors(
        focusedBorderColor = colors.brandPrimary,
        unfocusedBorderColor = colors.outlineSubtle,
        focusedContainerColor = colors.surface,
        unfocusedContainerColor = colors.surface,
    )

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(colors.surfaceElevated)
            .navigationBarsPadding()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(
                start = 16.dp,
                end = 16.dp,
                top = if (largeFont) 6.dp else 12.dp,
                bottom = if (largeFont) 20.dp else 16.dp,
            ),
    ) {
        // 顶部模式切换胶囊（编辑态仅显示标题与删除按钮）
        if (isEditingTx || isEditingJournal) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = if (isEditingTx) "编辑账目" else "编辑记事",
                    style = RishiTheme.typography.pageTitle,
                    color = colors.inkPrimary,
                )
                TextButton(
                    onClick = {
                        haptics.perform(RishiHapticTier.WARNING)
                        editingTransaction?.let { onDeleteTransaction?.invoke(it.id) }
                        editingJournal?.let { onDeleteJournal?.invoke(it.id) }
                        onDismiss()
                    },
                ) {
                    Text("删除", color = colors.semanticDanger)
                }
            }
        } else {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(RishiRadius.input),
                color = colors.surfaceTinted,
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(4.dp),
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    QuickAddTab.entries.forEach { tab ->
                        val isSel = activeTab == tab
                        Surface(
                            onClick = {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                activeTab = tab
                            },
                            modifier = Modifier.weight(1f).heightIn(min = 38.dp),
                            shape = RoundedCornerShape(10.dp),
                            color = if (isSel) colors.surface else androidx.compose.ui.graphics.Color.Transparent,
                            border = if (isSel) BorderStroke(RishiStroke.hairline, colors.outlineSubtle) else null,
                            shadowElevation = 0.dp,
                        ) {
                            Box(
                                modifier = Modifier.padding(vertical = 8.dp, horizontal = 4.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    text = tab.label,
                                    style = RishiTheme.typography.bodyMeta.copy(
                                        fontWeight = if (isSel) FontWeight.SemiBold else FontWeight.Normal,
                                    ),
                                    // Linear 纪律：顶部模式分段用中性表面抬升，把朱印赤留给唯一主 CTA「记一笔」
                                    color = if (isSel) colors.inkPrimary else colors.inkSecondary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }
            }
        }
        Spacer(Modifier.height(14.dp))

        when (activeTab) {
            QuickAddTab.QUICK -> {
                // 收支切换（独立行，1.35x 不与大金额挤压）
                LazyRow(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    val flows = listOf(FlowType.EXPENSE to "支出", FlowType.INCOME to "收入", FlowType.TRANSFER to "转账")
                    items(flows) { (f, label) ->
                        RishiPill(
                            text = label,
                            selected = flow == f,
                            onClick = {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                flow = f
                                quickError = null
                            },
                        )
                    }
                }
                Spacer(Modifier.height(10.dp))

                // 金额计算器主显示区（克制纸韵内嵌框）
                val evaluated = evaluateSimpleExpressionCents(expr)
                val displayAmountText = when {
                    expr.isEmpty() -> "¥0.00"
                    expr.contains('+') || expr.contains('-') -> Money.formatPlain(evaluated)
                    expr.endsWith('.') -> "¥$expr"
                    else -> Money.formatPlain(evaluated)
                }
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(RishiRadius.input),
                    color = colors.surface,
                    border = BorderStroke(RishiStroke.hairline, colors.outlineSubtle),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = if (largeFont) 7.dp else 10.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.Bottom,
                    ) {
                        Text(
                            text = if (expr.contains('+') || expr.contains('-')) "$expr =" else "金额",
                            style = RishiTheme.typography.numericMeta,
                            color = colors.inkTertiary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                        Text(
                            text = displayAmountText,
                            style = RishiTheme.typography.displayAmount.copy(fontSize = if (largeFont) 24.sp else 28.sp),
                            color = if (flow == FlowType.INCOME) colors.semanticIncome else colors.inkPrimary,
                            maxLines = 1,
                            softWrap = false,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }

                Spacer(Modifier.height(if (largeFont) 8.dp else 12.dp))

                // 高频分类网格（支持展开全部分类；转账显示转入账户）
                if (flow != FlowType.TRANSFER) {
                    val rows = visibleCats.chunked(4)
                    Column(verticalArrangement = Arrangement.spacedBy(if (largeFont) 5.dp else 8.dp)) {
                        rows.forEach { rowCats ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                rowCats.forEach { cat ->
                                    val isSel = cat.id == selectedCatId
                                    Column(
                                        modifier = Modifier
                                            .weight(1f)
                                            .clip(RoundedCornerShape(12.dp))
                                            .background(if (isSel) colors.brandWash else colors.surface)
                                            .clickable {
                                                haptics.perform(RishiHapticTier.KEY_TAP)
                                                selectedCatId = cat.id
                                            }
                                            .padding(vertical = if (largeFont) 5.dp else 8.dp, horizontal = 2.dp),
                                        horizontalAlignment = Alignment.CenterHorizontally,
                                    ) {
                                        CategoryBadge(
                                            iconKey = cat.icon,
                                            colorToken = cat.colorToken,
                                            size = if (largeFont) 30.dp else 34.dp,
                                            iconSize = if (largeFont) 16.dp else 18.dp,
                                            selected = isSel,
                                        )
                                        Spacer(Modifier.height(4.dp))
                                        Text(
                                            text = cat.name,
                                            style = RishiTheme.typography.caption,
                                            color = if (isSel) colors.brandPrimary else colors.inkSecondary,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                    }
                                }
                                repeat(4 - rowCats.size) { Spacer(Modifier.weight(1f)) }
                            }
                        }
                        if (allFlowCats.size > 8) {
                            RishiPill(
                                text = if (showAllCategories) "收起更多分类" else "展开全部 ${allFlowCats.size} 个分类",
                                onClick = { showAllCategories = !showAllCategories },
                            )
                        }
                    }
                } else {
                    Text("转入目标账户", style = RishiTheme.typography.caption, color = colors.inkSecondary)
                    Spacer(Modifier.height(6.dp))
                        LazyRow(
                        modifier = Modifier.fullBleedHorizontal(16.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        contentPadding = PaddingValues(horizontal = 16.dp),
                    ) {
                        items(accounts, key = { "target-${it.id}" }) { acc ->
                            RishiPill(
                                text = acc.name,
                                selected = acc.id == targetAccountId,
                                onClick = {
                                    haptics.perform(RishiHapticTier.KEY_TAP)
                                    targetAccountId = acc.id
                                    quickError = null
                                },
                            )
                        }
                    }
                }

                Spacer(Modifier.height(10.dp))

                // 快捷日期胶囊 + 账户 + 值得胶囊
                val todayIso = remember { DateUtils.todayIso() }
                val yesterdayIso = remember { DateUtils.addDays(todayIso, -1) }
                LazyRow(
                    modifier = Modifier.fullBleedHorizontal(16.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    contentPadding = PaddingValues(horizontal = 16.dp),
                ) {
                    item {
                        RishiPill(
                            text = when (txDate) {
                                todayIso -> "今天"
                                yesterdayIso -> "昨天"
                                else -> txDate.takeLast(5)
                            },
                            selected = txDate != todayIso,
                            onClick = {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                txDate = when (txDate) {
                                    todayIso -> yesterdayIso
                                    yesterdayIso -> DateUtils.addDays(todayIso, -2)
                                    else -> todayIso
                                }
                            },
                        )
                    }
                    items(accounts, key = { it.id }) { acc ->
                        RishiPill(
                            text = acc.name,
                            selected = acc.id == selectedAccountId,
                            onClick = {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                selectedAccountId = acc.id
                                quickError = null
                            },
                        )
                    }
                    item {
                        RishiPill(
                            text = if (worthy) "★ 值得" else "值得",
                            selected = worthy,
                            onClick = {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                worthy = !worthy
                            },
                        )
                    }
                }

                Spacer(Modifier.height(8.dp))
                OutlinedTextField(
                    value = note,
                    onValueChange = { note = it },
                    placeholder = { Text("写一句备注（选填）", style = RishiTheme.typography.bodyMeta, color = colors.inkSecondary.copy(alpha = 0.72f)) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp),
                    colors = fieldColors,
                )

                quickError?.let { err ->
                    Spacer(Modifier.height(6.dp))
                    RishiStateBanner(tone = RishiBannerTone.DANGER, title = err)
                }

                Spacer(Modifier.height(10.dp))

                NativeCalcKeypad(
                    confirmLabel = if (isEditingTx) "保存修改" else "记一笔",
                    compact = largeFont,
                    onKey = { k ->
                        haptics.perform(RishiHapticTier.KEY_TAP)
                        quickError = null
                        expr = appendCalcKey(expr, k)
                    },
                    onBackspace = {
                        haptics.perform(RishiHapticTier.KEY_TAP)
                        if (expr.isNotEmpty()) expr = expr.dropLast(1)
                    },
                    onConfirm = {
                        if (quickSubmitting) return@NativeCalcKeypad
                        val cents = evaluateSimpleExpressionCents(expr)
                        if (cents <= 0L) {
                            haptics.perform(RishiHapticTier.WARNING)
                            quickError = "请先输入大于 0 的金额"
                            return@NativeCalcKeypad
                        }
                        if (flow == FlowType.TRANSFER && selectedAccountId == targetAccountId && accounts.size > 1) {
                            haptics.perform(RishiHapticTier.WARNING)
                            quickError = "转出账户与转入账户不能相同"
                            return@NativeCalcKeypad
                        }
                        quickSubmitting = true
                        haptics.perform(RishiHapticTier.COMMIT)
                        val now = ProtocolConstants.clampTimestamp(System.currentTimeMillis())
                        val defaultNote = if (flow == FlowType.TRANSFER) {
                            "转账"
                        } else {
                            categories.firstOrNull { it.id == selectedCatId }?.name ?: "记账"
                        }
                        val tx = Transaction(
                            id = editingTransaction?.id ?: "tx-${UUID.randomUUID()}",
                            date = txDate,
                            time = editingTransaction?.time ?: DateUtils.nowTimeHm(),
                            type = flow,
                            amountCents = cents,
                            categoryId = if (flow == FlowType.TRANSFER) "cat-transfer" else selectedCatId,
                            accountId = selectedAccountId,
                            targetAccountId = if (flow == FlowType.TRANSFER) targetAccountId else null,
                            note = note.trim().ifEmpty { defaultNote },
                            tags = if (worthy) (editingTransaction?.tags.orEmpty() + "值得").distinct() else editingTransaction?.tags.orEmpty().filterNot { it == "值得" },
                            worthy = worthy,
                            linkedJournalId = editingTransaction?.linkedJournalId,
                            assetIds = editingTransaction?.assetIds.orEmpty(),
                            source = editingTransaction?.source ?: RecordSource.MANUAL,
                            fingerprint = editingTransaction?.fingerprint,
                            importBatchId = editingTransaction?.importBatchId,
                            updatedAt = now,
                            deletedAt = null,
                        )
                        onSaveTransactions(listOf(tx), isEditingTx)
                        onDismiss()
                    },
                )
            }

            QuickAddTab.NLP -> {
                OutlinedTextField(
                    value = nlpInput,
                    onValueChange = {
                        nlpInput = it
                        nlpPreview = if (it.isNotBlank()) {
                            LocalNlpParser.parseNaturalLanguage(
                                it,
                                NLPContext(date = selectedDate, accounts = accounts.map { a -> a.name }, categoryRows = categories),
                            )
                        } else null
                    },
                    placeholder = { Text("例如：午饭 26.5 微信，打车 18 支付宝；或问：本月餐饮花了多少", style = RishiTheme.typography.bodyMeta, color = colors.inkTertiary) },
                    minLines = 3,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    colors = fieldColors,
                )
                Spacer(Modifier.height(10.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    RishiPill(
                        text = if (nlpAiBusy) "AI 识别中…" else "AI 精细识别",
                        selected = aiConfig.apiKey.isNotBlank(),
                        onClick = {
                            if (nlpAiBusy || nlpInput.isBlank()) return@RishiPill
                            haptics.perform(RishiHapticTier.KEY_TAP)
                            nlpAiBusy = true
                            nlpAiNotice = null
                            scope.launch {
                                val ctx = NLPContext(date = selectedDate, accounts = accounts.map { it.name }, categoryRows = categories)
                                when (val out = aiClient.parseText(nlpInput, aiConfig, ctx)) {
                                    is AiParseOutcome.Parsed -> {
                                        nlpPreview = out.result
                                        nlpAiNotice = "AI 识别完成，请核对后确认入账"
                                    }
                                    is AiParseOutcome.FallbackToLocal -> {
                                        nlpPreview = out.localResult
                                        nlpAiNotice = out.reason
                                    }
                                    is AiParseOutcome.Error -> nlpAiNotice = out.message
                                }
                                nlpAiBusy = false
                            }
                        },
                    )
                    Spacer(Modifier.weight(1f))
                    Button(
                        enabled = nlpInput.isNotBlank() && !nlpAiBusy,
                        onClick = {
                            haptics.perform(RishiHapticTier.KEY_TAP)
                            nlpPreview = LocalNlpParser.parseNaturalLanguage(
                                nlpInput,
                                NLPContext(date = selectedDate, accounts = accounts.map { a -> a.name }, categoryRows = categories),
                            )
                        },
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = colors.brandPrimary,
                            contentColor = colors.brandOnPrimary,
                        ),
                    ) {
                        Text("立即解析", maxLines = 1)
                    }
                }
                if (nlpInput.isBlank()) {
                    Spacer(Modifier.height(6.dp))
                    Text("本地规则实时解析，支持一句话多笔记账、记事与查账。", style = RishiTheme.typography.caption, color = colors.inkTertiary)
                }
                nlpAiNotice?.let {
                    Spacer(Modifier.height(8.dp))
                    RishiStateBanner(
                        tone = if (it.contains("完成")) RishiBannerTone.INCOME else RishiBannerTone.WARNING,
                        title = it,
                    )
                }
                nlpPreview?.let { preview ->
                    Spacer(Modifier.height(10.dp))
                    ParsePreviewCard(
                        result = preview,
                        allTransactions = allTransactions,
                        categories = categories,
                        accounts = accounts,
                        onCommit = {
                            haptics.perform(RishiHapticTier.COMMIT)
                            commitParseResult(preview, accounts, categories, emptyList(), onSaveTransactions, onSaveJournals)
                            onDismiss()
                        },
                    )
                }
            }

            QuickAddTab.RECEIPT -> {
                RishiCard(modifier = Modifier.fillMaxWidth()) {
                    Text("拍小票 / 分享支付截图读图", style = RishiTheme.typography.itemTitle, color = colors.inkPrimary)
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = if (receiptBytes != null) "已载入待识别图片（${receiptBytes!!.size / 1024} KB），确认入账时将自动归档至照片墙" else "点击选择小票、外卖订单或微信/支付宝账单截图（直连智谱/OpenAI 视觉模型）",
                        style = RishiTheme.typography.bodyMeta,
                        color = colors.inkSecondary,
                    )
                    Spacer(Modifier.height(10.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        RishiPill(
                            text = if (receiptBytes == null) "选择图片" else "重新选图",
                            onClick = {
                                receiptPhotoPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                            },
                        )
                        if (receiptBytes != null) {
                            RishiPill(
                                text = if (receiptBusy) "读图中…" else "开始 AI 读图",
                                selected = true,
                                onClick = {
                                    if (receiptBusy) return@RishiPill
                                    receiptBusy = true
                                    receiptNotice = null
                                    scope.launch {
                                        val ctx = NLPContext(date = selectedDate, accounts = accounts.map { it.name }, categoryRows = categories)
                                        when (val out = aiClient.parseReceiptImages(listOf(receiptBytes!!), receiptHint, aiConfig, ctx)) {
                                            is AiParseOutcome.Parsed -> {
                                                receiptPreview = out.result
                                                receiptNotice = "读图成功，请对照原图核对金额与分类"
                                            }
                                            is AiParseOutcome.Error -> receiptNotice = out.message
                                            is AiParseOutcome.FallbackToLocal -> receiptNotice = out.reason
                                        }
                                        receiptBusy = false
                                    }
                                },
                            )
                        }
                    }
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(
                        value = receiptHint,
                        onValueChange = { receiptHint = it },
                        placeholder = { Text("补充说明（选填，如：晚餐 AA 我付的一半）", style = RishiTheme.typography.bodyMeta, color = colors.inkTertiary) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp),
                        colors = fieldColors,
                    )
                    receiptNotice?.let {
                        Spacer(Modifier.height(8.dp))
                        RishiStateBanner(
                            tone = if (it.contains("成功") || it.contains("已载入")) RishiBannerTone.INCOME else RishiBannerTone.WARNING,
                            title = it,
                        )
                    }
                }
                receiptPreview?.let { preview ->
                    Spacer(Modifier.height(10.dp))
                    ParsePreviewCard(
                        result = preview,
                        allTransactions = allTransactions,
                        categories = categories,
                        accounts = accounts,
                        onCommit = {
                            haptics.perform(RishiHapticTier.COMMIT)
                            scope.launch {
                                val assetIds = receiptBytes?.let { bytes ->
                                    listOf(onSaveMediaAsset(bytes, "image/jpeg").id)
                                }.orEmpty()
                                commitParseResult(preview, accounts, categories, assetIds, onSaveTransactions, onSaveJournals)
                                onDismiss()
                            }
                        },
                    )
                }
            }

            QuickAddTab.JOURNAL -> {
                OutlinedTextField(
                    value = journalTitle,
                    onValueChange = { journalTitle = it },
                    placeholder = { Text("标题（选填）", style = RishiTheme.typography.bodyMeta, color = colors.inkTertiary) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp),
                    colors = fieldColors,
                )
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(
                    value = journalBody,
                    onValueChange = { journalBody = it },
                    placeholder = { Text("记下今天的一件小事、想法或值得记住的瞬间…", style = RishiTheme.typography.bodyMeta, color = colors.inkTertiary) },
                    minLines = 4,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    colors = fieldColors,
                )
                Spacer(Modifier.height(10.dp))
                LazyRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    contentPadding = PaddingValues(end = 16.dp),
                ) {
                    items(listOf("开心", "充实", "平静", "累", "低落", "焦虑")) { mood ->
                        RishiPill(
                            text = mood,
                            selected = journalMood == mood,
                            onClick = {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                journalMood = mood
                            },
                        )
                    }
                    item {
                        RishiPill(
                            text = if (journalHighlight) "★ 高光" else "标高光",
                            selected = journalHighlight,
                            onClick = { journalHighlight = !journalHighlight },
                        )
                    }
                    item {
                        RishiPill(
                            text = if (journalImageBytes != null) "已附照片 ✓" else "+ 附照片",
                            selected = journalImageBytes != null,
                            onClick = {
                                journalPhotoPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                            },
                        )
                    }
                }
                Spacer(Modifier.height(12.dp))
                Button(
                    onClick = {
                        if (journalBody.isBlank() && journalTitle.isBlank()) return@Button
                        haptics.perform(RishiHapticTier.COMMIT)
                        scope.launch {
                            val existingAssets = editingJournal?.assetIds.orEmpty()
                            val addedAssetIds = journalImageBytes?.let { bytes ->
                                listOf(onSaveMediaAsset(bytes, "image/jpeg").id)
                            }.orEmpty()
                            val now = ProtocolConstants.clampTimestamp(System.currentTimeMillis())
                            onSaveJournals(
                                listOf(
                                    JournalEntry(
                                        id = editingJournal?.id ?: "journal-${UUID.randomUUID()}",
                                        date = journalDate,
                                        title = journalTitle.trim().ifEmpty { journalBody.trim().take(18) },
                                        body = journalBody.trim(),
                                        mood = journalMood,
                                        tags = if (journalHighlight) listOf("值得") else emptyList(),
                                        assetIds = (existingAssets + addedAssetIds).distinct(),
                                        linkedTxIds = editingJournal?.linkedTxIds.orEmpty(),
                                        highlight = journalHighlight,
                                        updatedAt = now,
                                        deletedAt = null,
                                    )
                                ),
                                isEditingJournal,
                            )
                            onDismiss()
                        }
                    },
                    modifier = Modifier.fillMaxWidth().height(48.dp),
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                ) {
                    Text(if (isEditingJournal) "保存记事修改" else "保存记事", fontWeight = FontWeight.SemiBold)
                }
            }
        }
    }
}

@Composable
private fun ParsePreviewCard(
    result: ParseResult,
    allTransactions: List<Transaction>,
    categories: List<Category>,
    accounts: List<Account>,
    onCommit: () -> Unit,
) {
    val colors = RishiTheme.colors
    val queryAnswer = remember(result, allTransactions, categories, accounts) {
        if (result.kind == "query" && result.query != null) {
            executeLocalQuery(result.query!!, allTransactions, categories, accounts)
        } else null
    }
    RishiCard(modifier = Modifier.fillMaxWidth()) {
        Text(result.hint ?: "识别结果预览", style = RishiTheme.typography.caption, color = colors.brandPrimary)
        result.notices?.forEach {
            Spacer(Modifier.height(6.dp))
            RishiStateBanner(tone = RishiBannerTone.WARNING, title = it)
        }
        Spacer(Modifier.height(8.dp))
        result.transactions.forEach { tx ->
            Row(
                modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("${tx.category} · ${tx.note}", style = RishiTheme.typography.itemTitle, color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text("${tx.account} · ${tx.date}${tx.check?.let { " · ⚠ $it" } ?: ""}", style = RishiTheme.typography.caption, color = colors.inkSecondary)
                }
                Text(Money.formatSigned(tx.amountCents, tx.type), style = RishiTheme.typography.numericItem, color = colors.inkPrimary)
            }
        }
        result.journals.forEach { j ->
            Spacer(Modifier.height(4.dp))
            Text("记事：${j.body}", style = RishiTheme.typography.bodyMeta, color = colors.inkSecondary)
        }
        if (queryAnswer != null && result.query != null) {
            val q = result.query!!
            Text(
                text = "查账结果（${q.dateRange.from} ~ ${q.dateRange.to}）",
                style = RishiTheme.typography.caption,
                color = colors.inkSecondary,
            )
            Spacer(Modifier.height(4.dp))
            Text(
                text = "${Money.formatPlain(queryAnswer.totalCents)}（共 ${queryAnswer.count} 笔）",
                style = RishiTheme.typography.pageTitle,
                color = colors.brandPrimary,
            )
            if (queryAnswer.topCategories.isNotEmpty()) {
                Spacer(Modifier.height(6.dp))
                Text(
                    text = "主要分类：" + queryAnswer.topCategories.joinToString(" · ") { "${it.first} ${Money.formatPlain(it.second)}" },
                    style = RishiTheme.typography.caption,
                    color = colors.inkSecondary,
                )
            }
            queryAnswer.recentItems.forEach { tx ->
                Row(
                    modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text("${tx.date} · ${tx.note}", style = RishiTheme.typography.caption, color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                    Text(Money.formatPlain(tx.amountCents), style = RishiTheme.typography.caption, color = colors.inkSecondary)
                }
            }
        }
        if (result.transactions.isNotEmpty() || result.journals.isNotEmpty()) {
            Spacer(Modifier.height(10.dp))
            Button(
                onClick = onCommit,
                modifier = Modifier.fillMaxWidth().height(46.dp),
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
            ) {
                Text("确认入账（${result.transactions.size} 笔账 / ${result.journals.size} 记事）", fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

internal fun executeLocalQuery(
    query: QueryDSL,
    allTransactions: List<Transaction>,
    categories: List<Category>,
    accounts: List<Account>,
): LocalQueryAnswer {
    val catsById = categories.associateBy { it.id }
    val accsById = accounts.associateBy { it.id }
    val matched = allTransactions.filter { tx ->
        if (tx.isDeleted) return@filter false
        if (tx.date < query.dateRange.from || tx.date > query.dateRange.to) return@filter false
        val flowOk = when (query.flow) {
            "expense" -> tx.type == FlowType.EXPENSE
            "income" -> tx.type == FlowType.INCOME
            "transfer" -> tx.type == FlowType.TRANSFER
            else -> true
        }
        if (!flowOk) return@filter false
        if (query.worthyOnly == true && !tx.worthy) return@filter false
        val catName = catsById[tx.categoryId]?.name.orEmpty()
        val accName = accsById[tx.accountId]?.name.orEmpty()
        if (!query.categoryNames.isNullOrEmpty() && catName !in query.categoryNames!!) return@filter false
        if (!query.accountNames.isNullOrEmpty() && accName !in query.accountNames!!) return@filter false
        true
    }
    val total = when (query.flow) {
        "net" -> matched.sumOf {
            when (it.type) {
                FlowType.INCOME -> it.amountCents
                FlowType.EXPENSE -> -it.amountCents
                FlowType.TRANSFER -> 0L
            }
        }
        else -> matched.sumOf { it.amountCents }
    }
    val topCats = matched
        .groupBy { catsById[it.categoryId]?.name ?: "其他" }
        .map { (name, list) -> name to list.sumOf { it.amountCents } }
        .sortedByDescending { it.second }
        .take(3)
    return LocalQueryAnswer(
        totalCents = total,
        count = matched.size,
        topCategories = topCats,
        recentItems = matched.take(3),
    )
}

private fun commitParseResult(
    result: ParseResult,
    accounts: List<Account>,
    categories: List<Category>,
    assetIds: List<String>,
    onSaveTransactions: (List<Transaction>, Boolean) -> Unit,
    onSaveJournals: (List<JournalEntry>, Boolean) -> Unit,
) {
    val now = ProtocolConstants.clampTimestamp(System.currentTimeMillis())
    val defaultAccId = accounts.firstOrNull()?.id ?: "account-wechat"
    val txs = result.transactions.map { d ->
        val catId = categories.firstOrNull { it.name == d.category }?.id
            ?: if (d.type == FlowType.INCOME) "cat-other-income" else if (d.type == FlowType.TRANSFER) "cat-transfer" else "cat-other"
        val accId = accounts.firstOrNull { it.name == d.account }?.id ?: defaultAccId
        val targetId = d.targetAccount?.let { name -> accounts.firstOrNull { it.name == name }?.id }
        Transaction(
            id = d.id,
            date = d.date,
            time = d.time,
            type = d.type,
            amountCents = d.amountCents,
            categoryId = catId,
            accountId = accId,
            targetAccountId = targetId,
            note = d.note,
            tags = d.tags,
            worthy = d.worthy,
            assetIds = assetIds,
            source = if (d.source == "ai") RecordSource.NLP_AI else RecordSource.NLP_LOCAL,
            updatedAt = now,
            deletedAt = null,
        )
    }
    val journals = result.journals.map { j ->
        JournalEntry(
            id = j.id,
            date = j.date,
            title = j.title,
            body = j.body,
            mood = j.mood,
            tags = j.tags,
            assetIds = assetIds,
            highlight = j.highlight,
            updatedAt = now,
            deletedAt = null,
        )
    }
    if (txs.isNotEmpty()) onSaveTransactions(txs, false)
    if (journals.isNotEmpty()) onSaveJournals(journals, false)
}

@Composable
private fun NativeCalcKeypad(
    confirmLabel: String,
    compact: Boolean = false,
    onKey: (String) -> Unit,
    onBackspace: () -> Unit,
    onConfirm: () -> Unit,
) {
    val colors = RishiTheme.colors
    val rows = listOf(
        listOf("7", "8", "9", "DEL"),
        listOf("4", "5", "6", "+"),
        listOf("1", "2", "3", "-"),
        listOf("00", "0", ".", "OK"),
    )
    Column(verticalArrangement = Arrangement.spacedBy(if (compact) 6.dp else 8.dp)) {
        rows.forEach { row ->
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                row.forEach { key ->
                    val isOk = key == "OK"
                    val isOp = key == "+" || key == "-" || key == "DEL"
                    val keyInteraction = remember(key) { MutableInteractionSource() }
                    Surface(
                        onClick = {
                            when (key) {
                                "DEL" -> onBackspace()
                                "OK" -> onConfirm()
                                else -> onKey(key)
                            }
                        },
                        interactionSource = keyInteraction,
                        modifier = Modifier
                            .weight(1f)
                            .heightIn(min = if (compact) 44.dp else 50.dp)
                            .rishiPressScale(keyInteraction, pressedScale = 0.96f),
                        shape = RoundedCornerShape(RishiRadius.control),
                        color = when {
                            isOk -> colors.brandPrimary
                            isOp -> colors.surfaceTinted
                            else -> colors.surface
                        },
                        border = if (!isOk) BorderStroke(RishiStroke.hairline, colors.outlineSubtle) else null,
                        shadowElevation = 0.dp,
                    ) {
                        Box(
                            modifier = Modifier.padding(horizontal = 4.dp, vertical = if (compact) 8.dp else 12.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            when (key) {
                                "DEL" -> Icon(RishiIcons.Backspace, contentDescription = "退格", tint = colors.inkPrimary, modifier = Modifier.size(20.dp))
                                "OK" -> Text(
                                    text = confirmLabel,
                                    style = RishiTheme.typography.itemTitle.copy(fontWeight = FontWeight.SemiBold),
                                    color = colors.brandOnPrimary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                else -> Text(
                                    text = key,
                                    style = RishiTheme.typography.numericItem.copy(fontSize = 18.sp),
                                    color = if (isOp) colors.brandPrimary else colors.inkPrimary,
                                    textAlign = TextAlign.Center,
                                    maxLines = 1,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

internal fun formatCentsAsEditableExpr(cents: Long): String {
    val abs = kotlin.math.abs(cents)
    val yuan = abs / 100L
    val rem = abs % 100L
    return when {
        rem == 0L -> yuan.toString()
        rem % 10L == 0L -> "$yuan.${rem / 10L}"
        else -> "$yuan.${rem.toString().padStart(2, '0')}"
    }
}

internal fun appendCalcKey(current: String, key: String): String {
    if (current.length >= 24) return current
    if (key == "+" || key == "-") {
        if (current.isEmpty() || current.last() in setOf('+', '-', '.')) return current
        return current + key
    }
    val lastSeg = current.substringAfterLast('+').substringAfterLast('-')
    if (key == ".") {
        if (lastSeg.contains('.')) return current
        return if (lastSeg.isEmpty()) "${current}0." else "$current."
    }
    val dotIdx = lastSeg.indexOf('.')
    if (dotIdx >= 0) {
        val fracLen = lastSeg.length - dotIdx - 1
        if (fracLen >= 2) return current
        if (key == "00") {
            return if (fracLen == 1) "${current}0" else "${current}00"
        }
        return current + key
    }
    // 整数部分：避免重复前导 "00" / "000"
    if (key == "00" && (lastSeg.isEmpty() || lastSeg == "0")) {
        return if (lastSeg.isEmpty()) "${current}0" else current
    }
    if (lastSeg == "0" && key != "0") {
        return current.dropLast(1) + key
    }
    if (lastSeg == "0" && key == "0") {
        return current
    }
    // 单段整数最多 10 位（约百亿元级），杜绝无意义巨长数字
    if (lastSeg.length + key.length > 10) return current
    return current + key
}

private val MAX_SAFE_BD = BigDecimal.valueOf(ProtocolConstants.JS_MAX_SAFE_INTEGER)

internal fun evaluateSimpleExpressionCents(expr: String): Long {
    if (expr.isBlank()) return 0L
    var total = BigDecimal.ZERO
    var sign = 1
    var buf = StringBuilder()
    fun flush() {
        val s = buf.toString().trim()
        buf = StringBuilder()
        if (s.isNotEmpty()) {
            val v = s.toBigDecimalOrNull() ?: BigDecimal.ZERO
            total = if (sign >= 0) total.add(v) else total.subtract(v)
        }
    }
    for (ch in expr) {
        if (ch == '+' || ch == '-') {
            flush()
            sign = if (ch == '+') 1 else -1
        } else {
            buf.append(ch)
        }
    }
    flush()
    val scaled = total.multiply(BigDecimal(100)).setScale(0, RoundingMode.HALF_UP)
    if (scaled <= BigDecimal.ZERO) return 0L
    if (scaled >= MAX_SAFE_BD) return ProtocolConstants.JS_MAX_SAFE_INTEGER
    return ProtocolConstants.clampSafeCents(scaled.toLong())
}
