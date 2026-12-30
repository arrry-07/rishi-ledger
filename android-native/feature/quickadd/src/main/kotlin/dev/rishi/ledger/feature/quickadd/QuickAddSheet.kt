package dev.rishi.ledger.feature.quickadd

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import dev.rishi.ledger.core.designsystem.components.CategoryBadge
import dev.rishi.ledger.core.designsystem.components.RishiBannerTone
import dev.rishi.ledger.core.designsystem.components.RishiCard
import dev.rishi.ledger.core.designsystem.components.RishiGroupedCard
import dev.rishi.ledger.core.designsystem.components.RishiHairlineDivider
import dev.rishi.ledger.core.designsystem.components.RishiPill
import dev.rishi.ledger.core.designsystem.components.RishiSegmentedControl
import dev.rishi.ledger.core.designsystem.components.RishiStateBanner
import dev.rishi.ledger.core.designsystem.components.RishiTextField
import dev.rishi.ledger.core.designsystem.components.fullBleedHorizontal
import dev.rishi.ledger.core.designsystem.components.horizontalFadingEdge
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
import dev.rishi.ledger.core.parser.TransactionDraft
import dev.rishi.ledger.core.parser.QueryDSL
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.math.BigDecimal
import java.math.RoundingMode
import java.time.ZoneOffset
import java.util.UUID

enum class QuickAddTab(val label: String) {
    QUICK("速记"),
    NLP("一段话"),
    RECEIPT("拍小票"),
    JOURNAL("记事"),
}

data class QuickAddDraft(
    val activeTab: QuickAddTab? = null,
    val flow: FlowType? = null,
    val txDate: String? = null,
    val selectedCatId: String? = null,
    val selectedAccountId: String? = null,
    val targetAccountId: String? = null,
    val note: String = "",
    val worthy: Boolean = false,
    val expr: String = "",
    val nlpInput: String = "",
    val receiptHint: String = "",
    val journalDate: String? = null,
    val journalTitle: String = "",
    val journalBody: String = "",
    val journalMood: String = "平静",
    val journalHighlight: Boolean = false,
) {
    val hasContent: Boolean
        get() = expr.isNotBlank() || note.isNotBlank() || nlpInput.isNotBlank() ||
            receiptHint.isNotBlank() || journalTitle.isNotBlank() || journalBody.isNotBlank()
}

data class LocalQueryAnswer(
    val totalCents: Long,
    val count: Int,
    val topCategories: List<Pair<String, Long>>,
    val recentItems: List<Transaction>,
)

/**
 * 3 秒速记 / 编辑账目 / 一段话查账与记账 / 拍小票读图（含缩略图） / 记事 Sheet（彻底重排紧凑人体工学版）。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun QuickAddSheetContent(
    initialTab: QuickAddTab = QuickAddTab.QUICK,
    initialNlpText: String = "",
    initialSharedImageBytes: ByteArray? = null,
    autoFocusInput: Boolean = false,
    draft: QuickAddDraft = QuickAddDraft(),
    draftReceiptBytes: ByteArray? = null,
    draftJournalImageBytes: ByteArray? = null,
    onDraftChange: (QuickAddDraft) -> Unit = {},
    onDraftReceiptBytesChange: (ByteArray?) -> Unit = {},
    onDraftJournalImageBytesChange: (ByteArray?) -> Unit = {},
    onClearDraft: () -> Unit = {},
    onBeforeSystemPickerLaunch: () -> Unit = {},
    editingTransaction: Transaction? = null,
    editingJournal: JournalEntry? = null,
    selectedDate: String,
    accounts: List<Account>,
    categories: List<Category>,
    allTransactions: List<Transaction> = emptyList(),
    aiConfig: AiEndpointConfig,
    aiClient: DirectAiClient = remember { DirectAiClient() },
    onSaveTransactions: (List<Transaction>, Boolean, (Boolean) -> Unit) -> Unit,
    onSaveJournals: (List<JournalEntry>, Boolean, (Boolean) -> Unit) -> Unit,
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

    // --- 速记 / 编辑状态 ---
    var flow by remember(editingTransaction?.id) {
        mutableStateOf(editingTransaction?.type ?: draft.flow ?: FlowType.EXPENSE)
    }
    var txDate by remember(editingTransaction?.id, selectedDate) {
        mutableStateOf(editingTransaction?.date ?: draft.txDate ?: selectedDate)
    }
    val allFlowCats = remember(categories, flow) {
        val targetFlow = if (flow == FlowType.INCOME) CategoryFlow.INCOME else CategoryFlow.EXPENSE
        categories.filter { !it.isDeleted && it.flow == targetFlow && it.id != "cat-transfer" }
    }
    var showAllCategories by remember { mutableStateOf(false) }
    val visibleCats = remember(allFlowCats, showAllCategories) {
        if (showAllCategories || allFlowCats.size <= 8) allFlowCats else allFlowCats.take(8)
    }
    var selectedCatId by remember(editingTransaction?.id, allFlowCats) {
        val preferred = editingTransaction?.categoryId ?: draft.selectedCatId
        mutableStateOf(
            if (preferred != null && allFlowCats.any { it.id == preferred }) preferred
            else allFlowCats.firstOrNull()?.id ?: "cat-food"
        )
    }
    var selectedAccountId by remember(editingTransaction?.id, accounts) {
        val preferred = editingTransaction?.accountId ?: draft.selectedAccountId
        mutableStateOf(
            if (preferred != null && accounts.any { it.id == preferred }) preferred
            else accounts.firstOrNull()?.id ?: "account-wechat"
        )
    }
    var targetAccountId by remember(editingTransaction?.id, accounts) {
        val preferred = editingTransaction?.targetAccountId ?: draft.targetAccountId
        mutableStateOf(
            if (preferred != null && accounts.any { it.id == preferred }) preferred
            else accounts.firstOrNull { it.id != selectedAccountId }?.id
                ?: accounts.firstOrNull()?.id
                ?: "account-alipay"
        )
    }
    var note by remember(editingTransaction?.id) { mutableStateOf(editingTransaction?.note ?: draft.note) }
    var worthy by remember(editingTransaction?.id) { mutableStateOf(editingTransaction?.worthy ?: draft.worthy) }
    var expr by remember(editingTransaction?.id) {
        mutableStateOf(
            editingTransaction?.let { formatCentsAsEditableExpr(it.amountCents) } ?: draft.expr
        )
    }
    var quickError by remember { mutableStateOf<String?>(null) }
    var isSubmitting by remember { mutableStateOf(false) }
    var isSheetActive by remember { mutableStateOf(true) }
    var submitEpoch by remember { mutableIntStateOf(0) }
    var draftRevision by remember { mutableIntStateOf(0) }
    DisposableEffect(Unit) {
        onDispose { isSheetActive = false }
    }
    var showDatePickerForTx by remember { mutableStateOf(false) }
    var showDatePickerForJournal by remember { mutableStateOf(false) }
    var previewFullImage by remember { mutableStateOf<Bitmap?>(null) }
    val nlpFocusRequester = remember { FocusRequester() }
    val journalFocusRequester = remember { FocusRequester() }

    // --- 一段话独立状态 ---
    val seedNlp = remember(initialNlpText) { initialNlpText.ifBlank { draft.nlpInput } }
    var nlpInput by remember(initialNlpText) { mutableStateOf(seedNlp) }
    var nlpPreview by remember(initialNlpText) {
        mutableStateOf(
            if (seedNlp.isNotBlank()) {
                LocalNlpParser.parseNaturalLanguage(
                    seedNlp,
                    NLPContext(date = selectedDate, accounts = accounts.map { it.name }, categoryRows = categories),
                )
            } else null
        )
    }
    var nlpAiBusy by remember { mutableStateOf(false) }
    var nlpAiNotice by remember { mutableStateOf<String?>(null) }

    // --- 拍小票独立状态 ---
    var receiptBytes by remember(initialSharedImageBytes) { mutableStateOf(initialSharedImageBytes ?: draftReceiptBytes) }
    var receiptHint by remember { mutableStateOf(draft.receiptHint) }
    var receiptPreview by remember { mutableStateOf<ParseResult?>(null) }
    var receiptBusy by remember { mutableStateOf(false) }
    var receiptNotice by remember { mutableStateOf<String?>(null) }
    val receiptThumb = remember(receiptBytes) { decodeSampledBitmap(receiptBytes, 480) }

    val receiptPhotoPicker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) {
            scope.launch {
                val bytes = withContext(Dispatchers.IO) {
                    runCatching { context.contentResolver.openInputStream(uri)?.use { it.readBytes() } }.getOrNull()
                }
                if (bytes != null) {
                    draftRevision += 1
                    receiptBytes = bytes
                    onDraftReceiptBytesChange(bytes)
                    receiptNotice = "已载入待识别图片，点击「开始 AI 读图」识别"
                }
            }
        }
    }

    // --- 记事 / 编辑状态 ---
    var journalDate by remember(editingJournal?.id, selectedDate) {
        mutableStateOf(editingJournal?.date ?: draft.journalDate ?: selectedDate)
    }
    var journalTitle by remember(editingJournal?.id) { mutableStateOf(editingJournal?.title ?: draft.journalTitle) }
    var journalBody by remember(editingJournal?.id) { mutableStateOf(editingJournal?.body ?: draft.journalBody) }
    var journalMood by remember(editingJournal?.id) { mutableStateOf(editingJournal?.mood ?: draft.journalMood) }
    var journalHighlight by remember(editingJournal?.id) { mutableStateOf(editingJournal?.highlight ?: draft.journalHighlight) }
    var journalImageBytes by remember(editingJournal?.id) {
        mutableStateOf(if (editingJournal == null) draftJournalImageBytes else null)
    }
    val journalThumb = remember(journalImageBytes) { decodeSampledBitmap(journalImageBytes, 420) }

    val journalPhotoPicker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) {
            scope.launch {
                val bytes = withContext(Dispatchers.IO) {
                    runCatching { context.contentResolver.openInputStream(uri)?.use { it.readBytes() } }.getOrNull()
                }
                if (bytes != null) {
                    journalImageBytes = bytes
                    if (!isEditingJournal) onDraftJournalImageBytesChange(bytes)
                }
            }
        }
    }

    LaunchedEffect(
        isEditingTx, isEditingJournal, activeTab, flow, txDate, selectedCatId,
        selectedAccountId, targetAccountId, note, worthy, expr, nlpInput,
        nlpPreview, receiptHint, receiptBytes, receiptPreview, journalDate,
        journalTitle, journalBody, journalMood, journalHighlight, journalImageBytes,
    ) {
        draftRevision += 1
        if (!isEditingTx && !isEditingJournal) {
            val candidate = QuickAddDraft(
                activeTab = activeTab,
                flow = flow,
                txDate = txDate,
                selectedCatId = selectedCatId,
                selectedAccountId = selectedAccountId,
                targetAccountId = targetAccountId,
                note = note,
                worthy = worthy,
                expr = expr,
                nlpInput = nlpInput,
                receiptHint = receiptHint,
                journalDate = journalDate,
                journalTitle = journalTitle,
                journalBody = journalBody,
                journalMood = journalMood,
                journalHighlight = journalHighlight,
            )
            if (candidate.hasContent || candidate.worthy || candidate.journalHighlight) {
                onDraftChange(candidate)
            } else if (draft.hasContent || draft.worthy || draft.journalHighlight) {
                onClearDraft()
            }
        }
    }

    LaunchedEffect(activeTab, autoFocusInput, isEditingTx, isEditingJournal) {
        if (!autoFocusInput || isEditingTx || isEditingJournal) return@LaunchedEffect
        delay(140L)
        when (activeTab) {
            QuickAddTab.NLP -> runCatching { nlpFocusRequester.requestFocus() }
            QuickAddTab.JOURNAL -> runCatching { journalFocusRequester.requestFocus() }
            else -> Unit
        }
    }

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
                top = 4.dp,
                bottom = 14.dp,
            ),
    ) {
        // 顶部单层紧凑滑块分段（36dp，替代 56dp 笨重灰框）
        if (isEditingTx || isEditingJournal) {
            Row(
                modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp),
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
                    Text("删除", color = colors.semanticDanger, fontSize = 13.sp)
                }
            }
        } else {
            RishiSegmentedControl(
                options = QuickAddTab.entries.map { it to it.label },
                selected = activeTab,
                onSelect = { activeTab = it },
                modifier = Modifier.fillMaxWidth(),
                height = 36.dp,
            )
            Spacer(Modifier.height(10.dp))
        }

        when (activeTab) {
            QuickAddTab.QUICK -> {
                val hasOperator = expr.contains('+') || expr.contains('-')
                val signedCents = evaluateSimpleExpressionSignedCents(expr)
                val isNegativeResult = hasOperator && signedCents < 0L
                val isValidAmount = signedCents > 0L
                val displayAmountText = when {
                    expr.isEmpty() -> "¥0.00"
                    isNegativeResult -> "-${Money.formatPlain(-signedCents)}"
                    !hasOperator -> "¥$expr"
                    else -> Money.formatPlain(signedCents)
                }

                // 去表单框金额主角行：左侧轻量文字式三态（支出 / 收入 / 转账），右侧大号 Newsreader 金额
                Row(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.Bottom,
                ) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(2.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.padding(bottom = 4.dp),
                    ) {
                        listOf(FlowType.EXPENSE to "支出", FlowType.INCOME to "收入", FlowType.TRANSFER to "转账").forEach { (f, label) ->
                            val isSel = flow == f
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(6.dp))
                                    .clickable {
                                        haptics.perform(RishiHapticTier.KEY_TAP)
                                        flow = f
                                        quickError = null
                                    }
                                    .padding(horizontal = 8.dp, vertical = 4.dp),
                            ) {
                                Text(
                                    text = label,
                                    style = RishiTheme.typography.bodyMeta.copy(
                                        fontSize = 13.sp,
                                        fontWeight = if (isSel) FontWeight.SemiBold else FontWeight.Normal,
                                    ),
                                    color = when {
                                        isSel && f == FlowType.INCOME -> colors.semanticIncome
                                        isSel -> colors.brandInk
                                        else -> colors.inkSecondary
                                    },
                                    maxLines = 1,
                                )
                                Spacer(Modifier.height(2.dp))
                                Box(
                                    modifier = Modifier
                                        .width(16.dp)
                                        .height(2.dp)
                                        .clip(CircleShape)
                                        .background(
                                            when {
                                                isSel && f == FlowType.INCOME -> colors.semanticIncome
                                                isSel -> colors.brandInk
                                                else -> Color.Transparent
                                            }
                                        ),
                                )
                            }
                        }
                    }

                    Column(horizontalAlignment = Alignment.End, modifier = Modifier.weight(1f)) {
                        if (hasOperator || isNegativeResult) {
                            Text(
                                text = if (isNegativeResult) "$expr（需 > 0）" else "$expr =",
                                style = RishiTheme.typography.numericMeta.copy(fontSize = 11.sp),
                                color = if (isNegativeResult) colors.semanticDanger else colors.inkTertiary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        val amountDensity = LocalDensity.current
                        val amountHeroFontSize = with(amountDensity) {
                            val fs = amountDensity.fontScale
                            if (fs > 1.15f) (32.dp * (1f + (fs - 1f) * 0.55f)).toSp() else 32.sp
                        }
                        Text(
                            text = displayAmountText,
                            style = RishiTheme.typography.displayAmount.copy(fontSize = amountHeroFontSize),
                            color = when {
                                isNegativeResult -> colors.semanticDanger
                                expr.isEmpty() -> colors.inkTertiary
                                flow == FlowType.INCOME -> colors.semanticIncome
                                else -> colors.inkPrimary
                            },
                            maxLines = 1,
                            softWrap = false,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                RishiHairlineDivider()
                Spacer(Modifier.height(10.dp))

                // 分类 4×2 高对比网格（浅/深均清晰可辨，选中态带 1.5dp brandInk 描边）
                if (flow != FlowType.TRANSFER) {
                    val tileBgDefault = if (colors.isDark) Color(0xFF2F2B26) else Color(0xFFF5F0E7)
                    val tileBorderDefault = if (colors.isDark) colors.outlineStrong.copy(alpha = 0.55f) else colors.outlineSubtle
                    val rows = visibleCats.chunked(4)
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        rows.forEach { rowCats ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(7.dp),
                            ) {
                                rowCats.forEach { cat ->
                                    val isSel = cat.id == selectedCatId
                                    val shape = RoundedCornerShape(RishiRadius.control)
                                    Column(
                                        modifier = Modifier
                                            .weight(1f)
                                            .clip(shape)
                                            .background(if (isSel) colors.brandWash else tileBgDefault)
                                            .border(
                                                width = if (isSel) RishiStroke.focus else RishiStroke.hairline,
                                                color = if (isSel) colors.brandInk else tileBorderDefault,
                                                shape = shape,
                                            )
                                            .clickable {
                                                haptics.perform(RishiHapticTier.KEY_TAP)
                                                selectedCatId = cat.id
                                            }
                                            .padding(vertical = if (largeFont) 5.dp else 7.dp, horizontal = 2.dp),
                                        horizontalAlignment = Alignment.CenterHorizontally,
                                    ) {
                                        CategoryBadge(
                                            iconKey = cat.icon,
                                            colorToken = cat.colorToken,
                                            size = if (largeFont) 28.dp else 30.dp,
                                            iconSize = if (largeFont) 15.dp else 16.dp,
                                            selected = isSel,
                                        )
                                        Spacer(Modifier.height(3.dp))
                                        Text(
                                            text = cat.name,
                                            style = RishiTheme.typography.caption.copy(
                                                fontWeight = if (isSel) FontWeight.SemiBold else FontWeight.Normal,
                                            ),
                                            color = if (isSel) colors.brandInk else colors.inkPrimary,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                    }
                                }
                                repeat(4 - rowCats.size) { Spacer(Modifier.weight(1f)) }
                            }
                        }
                        if (allFlowCats.size > 8) {
                            Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                                RishiPill(
                                    text = if (showAllCategories) "收起分类" else "展开全部 ${allFlowCats.size} 个分类",
                                    onClick = { showAllCategories = !showAllCategories },
                                )
                            }
                        }
                    }
                } else {
                    Text("转入目标账户", style = RishiTheme.typography.caption, color = colors.inkSecondary)
                    Spacer(Modifier.height(6.dp))
                    LazyRow(
                        modifier = Modifier.fullBleedHorizontal(16.dp).horizontalFadingEdge(endFade = 28.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        contentPadding = PaddingValues(start = 16.dp, end = 32.dp),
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

                Spacer(Modifier.height(9.dp))

                // 日期 + 紧凑备注 + 值得 同行（彻底拆开日期与账户语义，且干掉 64dp 大空框）
                val todayIso = remember { DateUtils.todayIso() }
                val yesterdayIso = remember { DateUtils.addDays(todayIso, -1) }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(7.dp),
                ) {
                    RishiPill(
                        text = when (txDate) {
                            todayIso -> "今天 ▾"
                            yesterdayIso -> "昨天 ▾"
                            else -> "${txDate.takeLast(5)} ▾"
                        },
                        selected = txDate != todayIso,
                        onClick = {
                            haptics.perform(RishiHapticTier.KEY_TAP)
                            showDatePickerForTx = true
                        },
                    )
                    RishiTextField(
                        value = note,
                        onValueChange = { note = it },
                        placeholder = "写备注…",
                        singleLine = true,
                        minHeight = 36.dp,
                        containerColor = if (colors.isDark) Color(0xFF2F2B26) else Color(0xFFF5F0E7),
                        modifier = Modifier.weight(1f),
                    )
                    Surface(
                        onClick = {
                            haptics.perform(RishiHapticTier.KEY_TAP)
                            worthy = !worthy
                        },
                        shape = RoundedCornerShape(RishiRadius.pill),
                        color = if (worthy) colors.brandWash else colors.surfaceTinted,
                        border = if (worthy) BorderStroke(if (colors.isDark) RishiStroke.standard else RishiStroke.hairline, colors.brandInk.copy(alpha = 0.55f)) else null,
                        modifier = Modifier.heightIn(min = 34.dp),
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(3.dp),
                        ) {
                            Icon(
                                if (worthy) RishiIcons.StarFilled else RishiIcons.Star,
                                contentDescription = "值得",
                                tint = if (worthy) colors.brandInk else colors.inkSecondary,
                                modifier = Modifier.size(13.dp),
                            )
                            Text(
                                text = "值得",
                                style = RishiTheme.typography.caption.copy(fontWeight = if (worthy) FontWeight.SemiBold else FontWeight.Normal),
                                color = if (worthy) colors.brandInk else colors.inkSecondary,
                                maxLines = 1,
                            )
                        }
                    }
                }

                Spacer(Modifier.height(8.dp))

                // 账户独立一行 + 右缘渐隐遮罩（彻底修复右侧削半字 P0 缺陷）
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        text = if (flow == FlowType.TRANSFER) "转出" else "账户",
                        style = RishiTheme.typography.caption,
                        color = colors.inkTertiary,
                        maxLines = 1,
                    )
                    LazyRow(
                        modifier = Modifier.weight(1f).horizontalFadingEdge(endFade = 28.dp),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        contentPadding = PaddingValues(end = 28.dp),
                    ) {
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
                    }
                }

                quickError?.let { err ->
                    Spacer(Modifier.height(6.dp))
                    RishiStateBanner(tone = RishiBannerTone.DANGER, title = err)
                }

                Spacer(Modifier.height(9.dp))

                // 精调键盘：宽敞的「记一笔」主按钮 + 清晰的深浅色键位层次 + 无效金额禁用态
                NativeCalcKeypad(
                    confirmLabel = if (isEditingTx) "保存修改" else "记一笔",
                    confirmEnabled = isValidAmount && !isSubmitting,
                    compact = largeFont,
                    onKey = { k ->
                        if (isSubmitting) return@NativeCalcKeypad
                        haptics.perform(RishiHapticTier.KEY_TAP)
                        quickError = null
                        expr = appendCalcKey(expr, k)
                    },
                    onBackspace = {
                        if (isSubmitting) return@NativeCalcKeypad
                        haptics.perform(RishiHapticTier.KEY_TAP)
                        if (expr.isNotEmpty()) expr = expr.dropLast(1)
                    },
                    onConfirm = {
                        if (isSubmitting) return@NativeCalcKeypad
                        val signedResult = evaluateSimpleExpressionSignedCents(expr)
                        if (signedResult < 0L) {
                            haptics.perform(RishiHapticTier.WARNING)
                            quickError = "计算结果为负数，请调整表达式后再记账"
                            return@NativeCalcKeypad
                        }
                        if (signedResult <= 0L) {
                            haptics.perform(RishiHapticTier.WARNING)
                            quickError = "请先输入大于 0 的金额"
                            return@NativeCalcKeypad
                        }
                        if (flow == FlowType.TRANSFER && selectedAccountId == targetAccountId && accounts.size > 1) {
                            haptics.perform(RishiHapticTier.WARNING)
                            quickError = "转出账户与转入账户不能相同"
                            return@NativeCalcKeypad
                        }
                        isSubmitting = true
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
                            amountCents = signedResult,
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
                        val token = ++submitEpoch
                        val submittedRev = draftRevision
                        onSaveTransactions(listOf(tx), isEditingTx) { ok ->
                            if (!isSheetActive || token != submitEpoch) return@onSaveTransactions
                            if (ok) {
                                if (draftRevision == submittedRev) {
                                    if (!isEditingTx) onClearDraft()
                                    onDismiss()
                                } else {
                                    isSubmitting = false
                                }
                            } else {
                                isSubmitting = false
                            }
                        }
                    },
                )
            }

            QuickAddTab.NLP -> {
                RishiTextField(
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
                    placeholder = "例如：午饭 26.5 微信，打车 18 支付宝；或问：本月餐饮花了多少",
                    singleLine = false,
                    minLines = 3,
                    minHeight = 92.dp,
                    containerColor = if (colors.isDark) Color(0xFF2F2B26) else Color(0xFFF5F0E7),
                    modifier = Modifier.fillMaxWidth().focusRequester(nlpFocusRequester),
                )
                Spacer(Modifier.height(10.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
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
                                        nlpAiNotice = "AI 识别完成，请点开核对或修改后入账"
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
                        shape = RoundedCornerShape(RishiRadius.pill),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = colors.brandPrimary,
                            contentColor = colors.brandOnPrimary,
                        ),
                    ) {
                        Text("立即解析", maxLines = 1, fontSize = 13.sp)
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
                    EditableParsePreviewCard(
                        result = preview,
                        allTransactions = allTransactions,
                        categories = categories,
                        accounts = accounts,
                        onUpdateResult = {
                            draftRevision += 1
                            nlpPreview = it
                        },
                        onCommit = {
                            val current = nlpPreview ?: return@EditableParsePreviewCard
                            if (isSubmitting) return@EditableParsePreviewCard
                            isSubmitting = true
                            haptics.perform(RishiHapticTier.COMMIT)
                            val token = ++submitEpoch
                            val submittedRev = draftRevision
                            commitParseResult(
                                current, accounts, categories, emptyList(),
                                onSaveTransactions = onSaveTransactions,
                                onSaveJournals = onSaveJournals,
                                onFinished = { ok ->
                                    if (!isSheetActive || token != submitEpoch) return@commitParseResult
                                    if (ok) {
                                        if (draftRevision == submittedRev) {
                                            onClearDraft()
                                            onDismiss()
                                        } else {
                                            isSubmitting = false
                                        }
                                    } else {
                                        isSubmitting = false
                                    }
                                },
                            )
                        },
                    )
                }
            }

            QuickAddTab.RECEIPT -> {
                RishiCard(modifier = Modifier.fillMaxWidth()) {
                    Text("拍小票 / 支付截图读图", style = RishiTheme.typography.itemTitle, color = colors.inkPrimary)
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = if (receiptBytes != null) "已载入待识别图片，入账时自动归档至照片墙" else "选择小票、外卖订单或微信/支付宝账单截图",
                        style = RishiTheme.typography.caption,
                        color = colors.inkSecondary,
                    )
                    if (receiptThumb != null) {
                        Spacer(Modifier.height(10.dp))
                        Box(modifier = Modifier.size(112.dp)) {
                            Image(
                                bitmap = receiptThumb.asImageBitmap(),
                                contentDescription = "小票缩略图",
                                contentScale = ContentScale.Crop,
                                modifier = Modifier
                                    .fillMaxSize()
                                    .clip(RoundedCornerShape(RishiRadius.control))
                                    .border(RishiStroke.hairline, colors.outlineSubtle, RoundedCornerShape(RishiRadius.control))
                                    .clickable { previewFullImage = receiptThumb },
                            )
                            Box(
                                modifier = Modifier
                                    .align(Alignment.TopEnd)
                                    .padding(4.dp)
                                    .size(22.dp)
                                    .clip(CircleShape)
                                    .background(Color.Black.copy(alpha = 0.62f))
                                    .clickable {
                                        draftRevision += 1
                                        receiptBytes = null
                                        receiptPreview = null
                                        receiptNotice = null
                                        onDraftReceiptBytesChange(null)
                                    },
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(RishiIcons.Close, contentDescription = "移除图片", tint = Color.White, modifier = Modifier.size(13.dp))
                            }
                        }
                    }
                    Spacer(Modifier.height(10.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        RishiPill(
                            text = if (receiptBytes == null) "选择图片" else "重新选图",
                            onClick = {
                                onBeforeSystemPickerLaunch()
                                receiptPhotoPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                            },
                        )
                        if (receiptBytes != null) {
                            Button(
                                enabled = !receiptBusy,
                                onClick = {
                                    receiptBusy = true
                                    receiptNotice = null
                                    scope.launch {
                                        val ctx = NLPContext(date = selectedDate, accounts = accounts.map { it.name }, categoryRows = categories)
                                        when (val out = aiClient.parseReceiptImages(listOf(receiptBytes!!), receiptHint, aiConfig, ctx)) {
                                            is AiParseOutcome.Parsed -> {
                                                draftRevision += 1
                                                receiptPreview = out.result
                                                receiptNotice = "读图成功，请核对后确认入账"
                                            }
                                            is AiParseOutcome.Error -> {
                                                draftRevision += 1
                                                receiptNotice = out.message
                                            }
                                            is AiParseOutcome.FallbackToLocal -> {
                                                draftRevision += 1
                                                receiptNotice = out.reason
                                            }
                                        }
                                        receiptBusy = false
                                    }
                                },
                                shape = RoundedCornerShape(RishiRadius.pill),
                                colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp),
                                modifier = Modifier.heightIn(min = 34.dp),
                            ) {
                                Text(if (receiptBusy) "读图中…" else "开始 AI 读图", fontSize = 12.5.sp)
                            }
                        }
                    }
                    Spacer(Modifier.height(8.dp))
                    RishiTextField(
                        value = receiptHint,
                        onValueChange = {
                            draftRevision += 1
                            receiptHint = it
                        },
                        placeholder = "补充说明（选填，如：晚餐 AA 我付的一半）",
                        singleLine = true,
                        minHeight = 38.dp,
                        containerColor = if (colors.isDark) Color(0xFF2F2B26) else Color(0xFFF5F0E7),
                        modifier = Modifier.fillMaxWidth(),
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
                    EditableParsePreviewCard(
                        result = preview,
                        allTransactions = allTransactions,
                        categories = categories,
                        accounts = accounts,
                        onUpdateResult = {
                            draftRevision += 1
                            receiptPreview = it
                        },
                        onCommit = {
                            val current = receiptPreview ?: return@EditableParsePreviewCard
                            if (isSubmitting) return@EditableParsePreviewCard
                            if (current.transactions.any { it.amountCents <= 0L }) {
                                receiptNotice = "存在无效金额（须 > 0），请先修正"
                                return@EditableParsePreviewCard
                            }
                            val snapshotNow = ProtocolConstants.clampTimestamp(System.currentTimeMillis())
                            val (snapshotTxs, snapshotJournals) = buildParseEntities(current, accounts, categories, emptyList(), snapshotNow)
                            if (snapshotTxs.isEmpty() && snapshotJournals.isEmpty()) return@EditableParsePreviewCard
                            isSubmitting = true
                            val token = ++submitEpoch
                            val submittedRev = draftRevision
                            val snapshotReceiptBytes = receiptBytes
                            haptics.perform(RishiHapticTier.COMMIT)
                            scope.launch {
                                try {
                                    val assetIds = snapshotReceiptBytes?.let { bytes ->
                                        listOf(onSaveMediaAsset(bytes, "image/jpeg").id)
                                    }.orEmpty()
                                    val finalTxs = if (assetIds.isEmpty()) snapshotTxs else snapshotTxs.map { it.copy(assetIds = assetIds) }
                                    val finalJournals = if (assetIds.isEmpty()) snapshotJournals else snapshotJournals.map { it.copy(assetIds = assetIds) }
                                    val pending = (if (finalTxs.isNotEmpty()) 1 else 0) + (if (finalJournals.isNotEmpty()) 1 else 0)
                                    var remaining = pending
                                    var allOk = true
                                    val doneOne: (Boolean) -> Unit = { ok ->
                                        if (!ok) allOk = false
                                        remaining -= 1
                                        if (remaining <= 0) {
                                            if (isSheetActive && token == submitEpoch) {
                                                if (allOk) {
                                                    if (draftRevision == submittedRev) {
                                                        onClearDraft()
                                                        onDismiss()
                                                    } else {
                                                        isSubmitting = false
                                                    }
                                                } else {
                                                    isSubmitting = false
                                                }
                                            }
                                        }
                                    }
                                    if (finalTxs.isNotEmpty()) onSaveTransactions(finalTxs, false, doneOne)
                                    if (finalJournals.isNotEmpty()) onSaveJournals(finalJournals, false, doneOne)
                                } catch (err: Exception) {
                                    if (err is CancellationException) throw err
                                    if (isSheetActive && token == submitEpoch) {
                                        isSubmitting = false
                                        if (draftRevision == submittedRev) {
                                            receiptNotice = "保存失败：${err.message ?: "未知错误"}"
                                        }
                                    }
                                }
                            }
                        },
                    )
                }
            }

            QuickAddTab.JOURNAL -> {
                val fieldBg = if (colors.isDark) Color(0xFF2F2B26) else Color(0xFFF5F0E7)
                RishiTextField(
                    value = journalTitle,
                    onValueChange = { journalTitle = it },
                    placeholder = "标题（选填）",
                    singleLine = true,
                    minHeight = 38.dp,
                    containerColor = fieldBg,
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(8.dp))
                RishiTextField(
                    value = journalBody,
                    onValueChange = { journalBody = it },
                    placeholder = "记下今天的一件小事、想法或值得记住的瞬间…",
                    singleLine = false,
                    minLines = 4,
                    minHeight = 104.dp,
                    containerColor = fieldBg,
                    modifier = Modifier.fillMaxWidth().focusRequester(journalFocusRequester),
                )
                if (journalThumb != null) {
                    Spacer(Modifier.height(8.dp))
                    Box(modifier = Modifier.size(84.dp)) {
                        Image(
                            bitmap = journalThumb.asImageBitmap(),
                            contentDescription = "记事附照",
                            contentScale = ContentScale.Crop,
                            modifier = Modifier
                                .fillMaxSize()
                                .clip(RoundedCornerShape(RishiRadius.control))
                                .clickable { previewFullImage = journalThumb },
                        )
                        Box(
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .padding(3.dp)
                                .size(20.dp)
                                .clip(CircleShape)
                                .background(Color.Black.copy(alpha = 0.62f))
                                .clickable {
                                    journalImageBytes = null
                                    if (!isEditingJournal) onDraftJournalImageBytesChange(null)
                                },
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(RishiIcons.Close, contentDescription = "移除照片", tint = Color.White, modifier = Modifier.size(12.dp))
                        }
                    }
                }
                Spacer(Modifier.height(10.dp))
                LazyRow(
                    modifier = Modifier.horizontalFadingEdge(endFade = 24.dp),
                    horizontalArrangement = Arrangement.spacedBy(7.dp),
                    contentPadding = PaddingValues(end = 24.dp),
                ) {
                    item {
                        val todayIso = remember { DateUtils.todayIso() }
                        val yesterdayIso = remember { DateUtils.addDays(todayIso, -1) }
                        RishiPill(
                            text = when (journalDate) {
                                todayIso -> "今天 ▾"
                                yesterdayIso -> "昨天 ▾"
                                else -> "${journalDate.takeLast(5)} ▾"
                            },
                            selected = journalDate != todayIso,
                            onClick = {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                showDatePickerForJournal = true
                            },
                        )
                    }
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
                            text = if (journalImageBytes != null) "换照片" else "+ 附照片",
                            selected = journalImageBytes != null,
                            onClick = {
                                onBeforeSystemPickerLaunch()
                                journalPhotoPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                            },
                        )
                    }
                }
                Spacer(Modifier.height(12.dp))
                val canSaveJournal = !isSubmitting && (journalBody.isNotBlank() || journalTitle.isNotBlank())
                Button(
                    enabled = canSaveJournal,
                    onClick = {
                        if (!canSaveJournal) return@Button
                        isSubmitting = true
                        val token = ++submitEpoch
                        val submittedRev = draftRevision
                        val snapshotIsEdit = isEditingJournal
                        val snapshotExistingAssets = editingJournal?.assetIds.orEmpty()
                        val snapshotImageBytes = journalImageBytes
                        val snapshotNow = ProtocolConstants.clampTimestamp(System.currentTimeMillis())
                        val snapshotEntry = JournalEntry(
                            id = editingJournal?.id ?: "journal-${UUID.randomUUID()}",
                            date = journalDate,
                            title = journalTitle.trim().ifEmpty { journalBody.trim().take(18) },
                            body = journalBody.trim(),
                            mood = journalMood,
                            tags = if (journalHighlight) listOf("值得") else emptyList(),
                            assetIds = snapshotExistingAssets,
                            linkedTxIds = editingJournal?.linkedTxIds.orEmpty(),
                            highlight = journalHighlight,
                            updatedAt = snapshotNow,
                            deletedAt = null,
                        )
                        haptics.perform(RishiHapticTier.COMMIT)
                        scope.launch {
                            try {
                                val addedAssetIds = snapshotImageBytes?.let { bytes ->
                                    listOf(onSaveMediaAsset(bytes, "image/jpeg").id)
                                }.orEmpty()
                                val finalEntry = snapshotEntry.copy(
                                    assetIds = (snapshotExistingAssets + addedAssetIds).distinct(),
                                )
                                onSaveJournals(
                                    listOf(finalEntry),
                                    snapshotIsEdit,
                                ) { ok ->
                                    if (!isSheetActive || token != submitEpoch) return@onSaveJournals
                                    if (ok) {
                                        if (draftRevision == submittedRev) {
                                            if (!snapshotIsEdit) onClearDraft()
                                            onDismiss()
                                        } else {
                                            isSubmitting = false
                                        }
                                    } else {
                                        isSubmitting = false
                                    }
                                }
                            } catch (err: Exception) {
                                if (err is CancellationException) throw err
                                if (isSheetActive && token == submitEpoch) isSubmitting = false
                            }
                        }
                    },
                    modifier = Modifier.fillMaxWidth().height(44.dp),
                    shape = RoundedCornerShape(RishiRadius.pill),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                ) {
                    Text(
                        when {
                            isSubmitting -> "正在保存…"
                            isEditingJournal -> "保存记事修改"
                            else -> "保存记事"
                        },
                        fontWeight = FontWeight.SemiBold,
                    )
                }
            }
        }
    }

    previewFullImage?.let { bmp ->
        Dialog(
            onDismissRequest = { previewFullImage = null },
            properties = DialogProperties(usePlatformDefaultWidth = false),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = 0.92f))
                    .clickable { previewFullImage = null },
                contentAlignment = Alignment.Center,
            ) {
                Image(
                    bitmap = bmp.asImageBitmap(),
                    contentDescription = "图片大图",
                    contentScale = ContentScale.Fit,
                    modifier = Modifier.fillMaxWidth().padding(16.dp),
                )
            }
        }
    }

    if (showDatePickerForTx || showDatePickerForJournal) {
        val currentIso = if (showDatePickerForTx) txDate else journalDate
        val initialMillis = remember(currentIso) {
            DateUtils.toLocalDate(currentIso)?.atStartOfDay(ZoneOffset.UTC)?.toInstant()?.toEpochMilli()
        }
        val pickerState = rememberDatePickerState(initialSelectedDateMillis = initialMillis)
        DatePickerDialog(
            onDismissRequest = {
                showDatePickerForTx = false
                showDatePickerForJournal = false
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        pickerState.selectedDateMillis?.let { millis ->
                            val picked = DateUtils.epochMsToLocalDate(millis, ZoneOffset.UTC)
                            if (showDatePickerForTx) txDate = picked else journalDate = picked
                        }
                        showDatePickerForTx = false
                        showDatePickerForJournal = false
                    },
                ) {
                    Text("确定", color = colors.brandInk, fontWeight = FontWeight.SemiBold)
                }
            },
            dismissButton = {
                TextButton(
                    onClick = {
                        showDatePickerForTx = false
                        showDatePickerForJournal = false
                    },
                ) {
                    Text("取消", color = colors.inkSecondary)
                }
            },
        ) {
            DatePicker(state = pickerState)
        }
    }
}

private fun decodeSampledBitmap(bytes: ByteArray?, reqSize: Int): Bitmap? {
    if (bytes == null || bytes.isEmpty()) return null
    return runCatching {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        var sample = 1
        while (bounds.outWidth / sample > reqSize * 2 || bounds.outHeight / sample > reqSize * 2) {
            sample *= 2
        }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
    }.getOrNull()
}

/**
 * 可编辑解析预览卡片：支持点击展开单条修改金额、备注、分类、账户，或点击 ✕ 删除误识别条。
 */
@Composable
private fun EditableParsePreviewCard(
    result: ParseResult,
    allTransactions: List<Transaction>,
    categories: List<Category>,
    accounts: List<Account>,
    onUpdateResult: (ParseResult) -> Unit,
    onCommit: () -> Unit,
) {
    val colors = RishiTheme.colors
    var expandedTxId by remember(result.rawText) { mutableStateOf<String?>(null) }
    val queryAnswer = remember(result, allTransactions, categories, accounts) {
        if (result.kind == "query" && result.query != null) {
            executeLocalQuery(result.query!!, allTransactions, categories, accounts)
        } else null
    }
    RishiGroupedCard(
        header = {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(result.hint ?: "识别结果预览（点击条目可微调）", style = RishiTheme.typography.caption, color = colors.brandInk)
                Text("${result.transactions.size} 账 · ${result.journals.size} 记", style = RishiTheme.typography.caption, color = colors.inkTertiary)
            }
        },
    ) {
        result.notices?.forEach {
            Box(modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)) {
                RishiStateBanner(tone = RishiBannerTone.WARNING, title = it)
            }
        }
        result.transactions.forEachIndexed { idx, tx ->
            if (idx > 0) RishiHairlineDivider(insetStart = 14.dp)
            val expanded = expandedTxId == tx.id
            Column(modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { expandedTxId = if (expanded) null else tx.id }
                        .padding(horizontal = 14.dp, vertical = 10.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("${tx.category} · ${tx.note}", style = RishiTheme.typography.itemTitle, color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text("${tx.account} · ${tx.date}${tx.check?.let { " · ⚠ $it" } ?: ""}", style = RishiTheme.typography.caption, color = colors.inkSecondary)
                    }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(
                            text = if (tx.amountCents <= 0L) "金额无效" else Money.formatSigned(tx.amountCents, tx.type),
                            style = RishiTheme.typography.numericItem,
                            color = when {
                                tx.amountCents <= 0L -> colors.semanticDanger
                                tx.type == FlowType.INCOME -> colors.semanticIncome
                                else -> colors.inkPrimary
                            },
                        )
                        Icon(
                            RishiIcons.Close,
                            contentDescription = "删除此条",
                            tint = colors.inkTertiary,
                            modifier = Modifier
                                .size(18.dp)
                                .clickable {
                                    onUpdateResult(result.copy(transactions = result.transactions.filterNot { it.id == tx.id }))
                                },
                        )
                    }
                }
                AnimatedVisibility(visible = expanded) {
                    InlineDraftTxEditor(
                        tx = tx,
                        categories = categories,
                        accounts = accounts,
                        onChange = { updated ->
                            onUpdateResult(
                                result.copy(transactions = result.transactions.map { if (it.id == tx.id) updated else it })
                            )
                        },
                    )
                }
            }
        }
        result.journals.forEachIndexed { idx, j ->
            if (idx > 0 || result.transactions.isNotEmpty()) RishiHairlineDivider(insetStart = 14.dp)
            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("记事：${j.body}", style = RishiTheme.typography.bodyMeta, color = colors.inkSecondary, modifier = Modifier.weight(1f))
                Icon(
                    RishiIcons.Close,
                    contentDescription = "移除记事",
                    tint = colors.inkTertiary,
                    modifier = Modifier
                        .padding(start = 8.dp)
                        .size(18.dp)
                        .clickable {
                            onUpdateResult(result.copy(journals = result.journals.filterNot { it.id == j.id }))
                        },
                )
            }
        }
        if (queryAnswer != null && result.query != null) {
            val q = result.query!!
            Column(modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp)) {
                Text("查账结果（${q.dateRange.from} ~ ${q.dateRange.to}）", style = RishiTheme.typography.caption, color = colors.inkSecondary)
                Spacer(Modifier.height(4.dp))
                Text("${Money.formatPlain(queryAnswer.totalCents)}（共 ${queryAnswer.count} 笔）", style = RishiTheme.typography.pageTitle, color = colors.brandInk)
                if (queryAnswer.topCategories.isNotEmpty()) {
                    Spacer(Modifier.height(6.dp))
                    Text("主要分类：" + queryAnswer.topCategories.joinToString(" · ") { "${it.first} ${Money.formatPlain(it.second)}" }, style = RishiTheme.typography.caption, color = colors.inkSecondary)
                }
            }
        }
        if (result.transactions.isNotEmpty() || result.journals.isNotEmpty()) {
            val hasInvalidTx = result.transactions.any { it.amountCents <= 0L }
            Box(modifier = Modifier.fillMaxWidth().padding(12.dp)) {
                Button(
                    enabled = !hasInvalidTx,
                    onClick = onCommit,
                    modifier = Modifier.fillMaxWidth().height(42.dp),
                    shape = RoundedCornerShape(RishiRadius.pill),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                ) {
                    Text(
                        if (hasInvalidTx) "请修正无效金额（须 > 0）" else "确认入账（${result.transactions.size} 账 / ${result.journals.size} 记）",
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}

@Composable
private fun InlineDraftTxEditor(
    tx: TransactionDraft,
    categories: List<Category>,
    accounts: List<Account>,
    onChange: (TransactionDraft) -> Unit,
) {
    val colors = RishiTheme.colors
    var amountInput by remember(tx.id) { mutableStateOf(formatCentsAsEditableExpr(tx.amountCents)) }
    val matchingCats = remember(categories, tx.type) {
        val f = if (tx.type == FlowType.INCOME) CategoryFlow.INCOME else CategoryFlow.EXPENSE
        categories.filter { !it.isDeleted && it.flow == f }
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(colors.surfaceTinted.copy(alpha = 0.55f))
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            RishiTextField(
                value = amountInput,
                onValueChange = { raw ->
                    amountInput = raw
                    val parsed = Money.parseToCents(raw)?.takeIf { it > 0L } ?: 0L
                    onChange(tx.copy(amountCents = parsed))
                },
                placeholder = "金额",
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                minHeight = 36.dp,
                modifier = Modifier.weight(0.9f),
            )
            RishiTextField(
                value = tx.note,
                onValueChange = { onChange(tx.copy(note = it)) },
                placeholder = "备注",
                minHeight = 36.dp,
                modifier = Modifier.weight(1.4f),
            )
        }
        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            items(matchingCats, key = { "ed-cat-${it.id}" }) { cat ->
                RishiPill(text = cat.name, selected = tx.category == cat.name) {
                    onChange(tx.copy(category = cat.name))
                }
            }
        }
        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            items(accounts, key = { "ed-acc-${it.id}" }) { acc ->
                RishiPill(text = acc.name, selected = tx.account == acc.name) {
                    onChange(tx.copy(account = acc.name))
                }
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
        "net" -> Money.safeSumCents(
            matched.map {
                when (it.type) {
                    FlowType.INCOME -> it.amountCents
                    FlowType.EXPENSE -> -it.amountCents
                    FlowType.TRANSFER -> 0L
                }
            }
        )
        else -> Money.safeSumCents(matched.map { it.amountCents })
    }
    val topCats = matched
        .groupBy { catsById[it.categoryId]?.name ?: "其他" }
        .map { (name, list) -> name to Money.safeSumCents(list.map { it.amountCents }) }
        .sortedByDescending { it.second }
        .take(3)
    return LocalQueryAnswer(totalCents = total, count = matched.size, topCategories = topCats, recentItems = matched.take(3))
}

internal fun buildParseEntities(
    result: ParseResult,
    accounts: List<Account>,
    categories: List<Category>,
    assetIds: List<String>,
    now: Long = ProtocolConstants.clampTimestamp(System.currentTimeMillis()),
): Pair<List<Transaction>, List<JournalEntry>> {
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
    return txs to journals
}

internal fun commitParseResult(
    result: ParseResult,
    accounts: List<Account>,
    categories: List<Category>,
    assetIds: List<String>,
    onSaveTransactions: (List<Transaction>, Boolean, (Boolean) -> Unit) -> Unit,
    onSaveJournals: (List<JournalEntry>, Boolean, (Boolean) -> Unit) -> Unit,
    onFinished: (Boolean) -> Unit = {},
) {
    if (result.transactions.any { it.amountCents <= 0L }) {
        onFinished(false)
        return
    }
    val (txs, journals) = buildParseEntities(result, accounts, categories, assetIds)
    val pending = (if (txs.isNotEmpty()) 1 else 0) + (if (journals.isNotEmpty()) 1 else 0)
    if (pending == 0) {
        onFinished(false)
        return
    }
    var remaining = pending
    var allOk = true
    val doneOne: (Boolean) -> Unit = { ok ->
        if (!ok) allOk = false
        remaining -= 1
        if (remaining <= 0) onFinished(allOk)
    }
    if (txs.isNotEmpty()) onSaveTransactions(txs, false, doneOne)
    if (journals.isNotEmpty()) onSaveJournals(journals, false, doneOne)
}

@Composable
private fun NativeCalcKeypad(
    confirmLabel: String,
    confirmEnabled: Boolean,
    compact: Boolean = false,
    onKey: (String) -> Unit,
    onBackspace: () -> Unit,
    onConfirm: () -> Unit,
) {
    val colors = RishiTheme.colors
    val numBg = if (colors.isDark) Color(0xFF2E2A25) else Color(0xFFFAF6F0)
    val opBg = if (colors.isDark) Color(0xFF39342E) else Color(0xFFEDE6DA)
    val borderCol = if (colors.isDark) colors.outlineStrong.copy(alpha = 0.55f) else colors.outlineSubtle
    val okBg by animateColorAsState(
        targetValue = when {
            confirmEnabled -> colors.brandPrimary
            colors.isDark -> Color(0xFF2C2824)
            else -> Color(0xFFEAE3D7)
        },
        label = "CalcOkBg",
    )
    val okFg by animateColorAsState(
        targetValue = when {
            confirmEnabled -> colors.brandOnPrimary
            colors.isDark -> Color(0xFF9C9386)
            else -> Color(0xFF595248)
        },
        label = "CalcOkFg",
    )

    val rowHeight = 46.dp
    Column(verticalArrangement = Arrangement.spacedBy(if (compact) 6.dp else 7.dp)) {
        listOf(
            listOf("7", "8", "9", "DEL"),
            listOf("4", "5", "6", "+"),
            listOf("1", "2", "3", "-"),
        ).forEach { row ->
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                row.forEach { key ->
                    val isOp = key == "+" || key == "-" || key == "DEL"
                    val keyInteraction = remember(key) { MutableInteractionSource() }
                    Surface(
                        onClick = { if (key == "DEL") onBackspace() else onKey(key) },
                        interactionSource = keyInteraction,
                        modifier = Modifier
                            .weight(if (isOp) 1.22f else 1f)
                            .heightIn(min = rowHeight)
                            .rishiPressScale(keyInteraction, pressedScale = 0.96f),
                        shape = RoundedCornerShape(RishiRadius.control),
                        color = if (isOp) opBg else numBg,
                        border = BorderStroke(RishiStroke.hairline, borderCol),
                        shadowElevation = 0.dp,
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            if (key == "DEL") {
                                Icon(RishiIcons.Backspace, contentDescription = "退格", tint = colors.brandInk, modifier = Modifier.size(19.dp))
                            } else {
                                Text(
                                    text = key,
                                    style = RishiTheme.typography.numericItem.copy(
                                        fontSize = if (isOp) 20.sp else 18.sp,
                                        fontWeight = if (isOp && colors.isDark) FontWeight.Bold else FontWeight.SemiBold,
                                    ),
                                    color = if (isOp) colors.brandInk else colors.inkPrimary,
                                    textAlign = TextAlign.Center,
                                    maxLines = 1,
                                )
                            }
                        }
                    }
                }
            }
        }
        // 底部行：严格对齐上三列（前三列各 1f，第 4 列统一 1.22f），竖缝像素级工整
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(7.dp)) {
            listOf("00", "0", ".").forEach { key ->
                val keyInteraction = remember(key) { MutableInteractionSource() }
                Surface(
                    onClick = { onKey(key) },
                    interactionSource = keyInteraction,
                    modifier = Modifier
                        .weight(1f)
                        .heightIn(min = rowHeight)
                        .rishiPressScale(keyInteraction, pressedScale = 0.96f),
                    shape = RoundedCornerShape(RishiRadius.control),
                    color = numBg,
                    border = BorderStroke(RishiStroke.hairline, borderCol),
                    shadowElevation = 0.dp,
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Text(
                            text = key,
                            style = RishiTheme.typography.numericItem.copy(fontSize = 18.sp),
                            color = colors.inkPrimary,
                            maxLines = 1,
                        )
                    }
                }
            }
            val okInteraction = remember { MutableInteractionSource() }
            Surface(
                onClick = onConfirm,
                interactionSource = okInteraction,
                modifier = Modifier
                    .weight(1.22f)
                    .heightIn(min = rowHeight)
                    .rishiPressScale(okInteraction, pressedScale = 0.97f),
                shape = RoundedCornerShape(RishiRadius.control),
                color = okBg,
                shadowElevation = 0.dp,
            ) {
                Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(horizontal = 4.dp)) {
                    Text(
                        text = confirmLabel,
                        style = RishiTheme.typography.itemTitle.copy(fontSize = 14.sp, fontWeight = FontWeight.SemiBold),
                        color = okFg,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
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
    if (key == "00" && (lastSeg.isEmpty() || lastSeg == "0")) {
        return if (lastSeg.isEmpty()) "${current}0" else current
    }
    if (lastSeg == "0" && key != "0") {
        return current.dropLast(1) + key
    }
    if (lastSeg == "0" && key == "0") {
        return current
    }
    if (lastSeg.length + key.length > 10) return current
    return current + key
}

private val MAX_SAFE_BD = BigDecimal.valueOf(ProtocolConstants.JS_MAX_SAFE_INTEGER)

internal fun evaluateSimpleExpressionSignedCents(expr: String): Long {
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
    if (scaled >= MAX_SAFE_BD) return ProtocolConstants.JS_MAX_SAFE_INTEGER
    if (scaled <= MAX_SAFE_BD.negate()) return -ProtocolConstants.JS_MAX_SAFE_INTEGER
    return ProtocolConstants.clampSafeCents(scaled.toLong())
}

internal fun evaluateSimpleExpressionCents(expr: String): Long {
    val signed = evaluateSimpleExpressionSignedCents(expr)
    return if (signed <= 0L) 0L else signed
}
