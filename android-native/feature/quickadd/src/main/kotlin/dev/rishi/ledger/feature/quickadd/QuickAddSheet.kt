package dev.rishi.ledger.feature.quickadd

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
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
import androidx.compose.foundation.layout.statusBarsPadding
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
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import dev.rishi.ledger.core.designsystem.components.CategoryBadge
import dev.rishi.ledger.core.designsystem.components.RishiActionButton
import dev.rishi.ledger.core.designsystem.components.RishiActionState
import dev.rishi.ledger.core.designsystem.components.RishiBannerTone
import dev.rishi.ledger.core.designsystem.components.RishiGroupedCard
import dev.rishi.ledger.core.designsystem.components.RishiHairlineDivider
import dev.rishi.ledger.core.designsystem.components.RishiIconButton
import dev.rishi.ledger.core.designsystem.components.RishiPill
import dev.rishi.ledger.core.designsystem.components.RishiSegmentedControl
import dev.rishi.ledger.core.designsystem.components.RishiStateBanner
import dev.rishi.ledger.core.designsystem.components.RishiTextField
import dev.rishi.ledger.core.designsystem.components.SyncDialogSystemBars
import dev.rishi.ledger.core.designsystem.components.fullBleedHorizontal
import dev.rishi.ledger.core.designsystem.components.horizontalFadingEdge
import dev.rishi.ledger.core.designsystem.icons.RishiIcons
import dev.rishi.ledger.core.designsystem.motion.LocalReducedMotion
import dev.rishi.ledger.core.designsystem.motion.LocalRishiHaptics
import dev.rishi.ledger.core.designsystem.motion.RishiHapticTier
import dev.rishi.ledger.core.designsystem.motion.RishiMotion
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
    val nlpPreview: ParseResult? = null,
    val keepOpenForContinuous: Boolean = false,
    val hasReceiptImage: Boolean = false,
    val hasJournalImage: Boolean = false,
    val receiptHint: String = "",
    val journalDate: String? = null,
    val journalTitle: String = "",
    val journalBody: String = "",
    val journalMood: String = "平静",
    val journalHighlight: Boolean = false,
) {
    val hasContent: Boolean
        get() = expr.isNotBlank() || note.isNotBlank() || nlpInput.isNotBlank() ||
            (nlpPreview != null && (nlpPreview.transactions.isNotEmpty() || nlpPreview.journals.isNotEmpty())) ||
            hasReceiptImage || hasJournalImage ||
            receiptHint.isNotBlank() || journalTitle.isNotBlank() || journalBody.isNotBlank()

    val previewSummary: String
        get() {
            val raw = when {
                nlpInput.isNotBlank() -> nlpInput.trim()
                note.isNotBlank() -> note.trim()
                expr.isNotBlank() -> "速记 ¥${expr.trim()}"
                journalTitle.isNotBlank() -> journalTitle.trim()
                journalBody.isNotBlank() -> journalBody.trim()
                receiptHint.isNotBlank() -> receiptHint.trim()
                hasReceiptImage -> "待识别小票图片"
                hasJournalImage -> "待保存记事图片"
                nlpPreview?.transactions?.isNotEmpty() == true -> nlpPreview.transactions.first().note
                else -> ""
            }
            return if (raw.length > 18) "${raw.take(18)}…" else raw
        }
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
    val reducedMotion = LocalReducedMotion.current
    val hostDensity = LocalDensity.current
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val largeFont = hostDensity.fontScale >= 1.2f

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
    var keepOpenForContinuous by remember { mutableStateOf(draft.keepOpenForContinuous) }
    var continuousNotice by remember { mutableStateOf<String?>(null) }
    var isSubmitting by remember { mutableStateOf(false) }
    var isSheetActive by remember { mutableStateOf(true) }
    var submitEpoch by remember { mutableIntStateOf(0) }
    var draftRevision by remember { mutableIntStateOf(0) }
    DisposableEffect(Unit) {
        onDispose { isSheetActive = false }
    }
    LaunchedEffect(continuousNotice) {
        if (continuousNotice != null) {
            delay(2200L)
            continuousNotice = null
        }
    }
    var showDatePickerForTx by remember { mutableStateOf(false) }
    var showDatePickerForJournal by remember { mutableStateOf(false) }
    var previewFullImage by remember { mutableStateOf<Bitmap?>(null) }
    val nlpFocusRequester = remember { FocusRequester() }
    val journalFocusRequester = remember { FocusRequester() }

    // --- 一段话独立状态（优先恢复草稿中已手工微调过的预览结果） ---
    val seedNlp = remember(initialNlpText) { initialNlpText.ifBlank { draft.nlpInput } }
    var nlpInput by remember(initialNlpText) { mutableStateOf(seedNlp) }
    var nlpPreview by remember(initialNlpText) {
        mutableStateOf(
            when {
                initialNlpText.isBlank() && draft.nlpPreview != null && draft.nlpPreview.rawText.trim() == seedNlp.trim() ->
                    draft.nlpPreview
                seedNlp.isNotBlank() ->
                    LocalNlpParser.parseNaturalLanguage(
                        seedNlp,
                        NLPContext(date = selectedDate, accounts = accounts.map { it.name }, categoryRows = categories),
                    )
                else -> null
            }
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
    var journalError by remember { mutableStateOf<String?>(null) }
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
        nlpPreview, keepOpenForContinuous, receiptHint, receiptBytes, receiptPreview, journalDate,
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
                nlpPreview = nlpPreview?.takeIf { it.kind == "entry" },
                keepOpenForContinuous = keepOpenForContinuous,
                hasReceiptImage = receiptBytes != null,
                hasJournalImage = journalImageBytes != null,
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
                    style = RishiTheme.typography.dialogTitle,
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
            continuousNotice?.let { msg ->
                RishiStateBanner(tone = RishiBannerTone.INCOME, title = msg)
                Spacer(Modifier.height(8.dp))
            }
        }

        AnimatedContent(
            targetState = activeTab,
            modifier = Modifier
                .fillMaxWidth()
                .animateContentSize(RishiMotion.gentle(reducedMotion)),
            transitionSpec = {
                if (reducedMotion) {
                    EnterTransition.None togetherWith ExitTransition.None
                } else {
                    fadeIn(tween(RishiMotion.FAST_MS, easing = RishiMotion.StandardPaper)) togetherWith
                        fadeOut(tween(RishiMotion.EXIT_MS, easing = RishiMotion.ExitAccel))
                }
            },
            label = "QuickAddTabSwitch",
        ) { currentTab ->
            Column(modifier = Modifier.fillMaxWidth()) {
                when (currentTab) {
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

                // 胶囊流向切换 + 36sp 雕塑级实时双权金额
                Row(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        listOf(FlowType.EXPENSE to "支出", FlowType.INCOME to "收入", FlowType.TRANSFER to "转账").forEach { (f, label) ->
                            val isSel = flow == f
                            val bgColor = when {
                                isSel && f == FlowType.INCOME -> colors.semanticIncomeWash
                                isSel -> colors.brandPrimary
                                else -> Color.Transparent
                            }
                            val fgColor = when {
                                isSel && f == FlowType.INCOME -> colors.semanticIncome
                                isSel -> colors.brandOnPrimary
                                else -> colors.inkSecondary
                            }
                            Box(
                                contentAlignment = Alignment.Center,
                                modifier = Modifier
                                    .heightIn(min = 34.dp)
                                    .clip(CircleShape)
                                    .background(bgColor)
                                    .clickable {
                                        haptics.perform(RishiHapticTier.KEY_TAP)
                                        flow = f
                                        quickError = null
                                    }
                                    .padding(horizontal = 11.dp, vertical = 6.dp),
                            ) {
                                Text(
                                    text = label,
                                    style = RishiTheme.typography.bodyMeta.copy(
                                        fontSize = 13.sp,
                                        fontWeight = if (isSel) FontWeight.Medium else FontWeight.Normal,
                                    ),
                                    color = fgColor,
                                    maxLines = 1,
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
                        val amountHeroFontSize = with(hostDensity) {
                            val fs = hostDensity.fontScale
                            if (fs > 1.15f) (34.dp * (1f + (fs - 1f) * 0.45f)).toSp() else 36.sp
                        }
                        val heroColor = when {
                            isNegativeResult -> colors.semanticDanger
                            expr.isEmpty() -> colors.inkTertiary
                            flow == FlowType.INCOME -> colors.semanticIncome
                            else -> colors.inkPrimary
                        }
                        val minorSp = (amountHeroFontSize.value * 0.62f).sp
                        val heroAnnotated = remember(displayAmountText, heroColor, amountHeroFontSize) {
                            buildAnnotatedString {
                                val dotIdx = displayAmountText.indexOf('.')
                                val currencyIdx = displayAmountText.indexOf('¥')
                                if (currencyIdx >= 0) {
                                    if (currencyIdx > 0) {
                                        withStyle(SpanStyle(fontSize = minorSp, fontWeight = FontWeight.Medium, color = heroColor)) {
                                            append(displayAmountText.substring(0, currencyIdx))
                                        }
                                    }
                                    withStyle(SpanStyle(fontSize = minorSp, fontWeight = FontWeight.Medium, color = heroColor.copy(alpha = 0.72f))) {
                                        append("¥")
                                    }
                                    val rest = displayAmountText.substring(currencyIdx + 1)
                                    val restDot = rest.indexOf('.')
                                    if (restDot >= 0) {
                                        withStyle(SpanStyle(fontSize = amountHeroFontSize, fontWeight = FontWeight.Medium, color = heroColor)) {
                                            append(rest.substring(0, restDot))
                                        }
                                        withStyle(SpanStyle(fontSize = minorSp, fontWeight = FontWeight.Normal, color = heroColor.copy(alpha = 0.72f))) {
                                            append(rest.substring(restDot))
                                        }
                                    } else {
                                        withStyle(SpanStyle(fontSize = amountHeroFontSize, fontWeight = FontWeight.Medium, color = heroColor)) {
                                            append(rest)
                                        }
                                    }
                                } else if (dotIdx >= 0) {
                                    withStyle(SpanStyle(fontSize = amountHeroFontSize, fontWeight = FontWeight.Medium, color = heroColor)) {
                                        append(displayAmountText.substring(0, dotIdx))
                                    }
                                    withStyle(SpanStyle(fontSize = minorSp, fontWeight = FontWeight.Normal, color = heroColor.copy(alpha = 0.72f))) {
                                        append(displayAmountText.substring(dotIdx))
                                    }
                                } else {
                                    append(displayAmountText)
                                }
                            }
                        }
                        Text(
                            text = heroAnnotated,
                            style = RishiTheme.typography.heroFigure.copy(
                                fontSize = amountHeroFontSize,
                                lineHeight = (amountHeroFontSize.value * 1.18f).sp,
                            ),
                            color = heroColor,
                            maxLines = 1,
                            softWrap = false,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                RishiHairlineDivider()
                Spacer(Modifier.height(10.dp))

                // 分类 4×2 空气感无框圆形微标网格（彻底告别 2016 灰框格子）
                if (flow != FlowType.TRANSFER) {
                    val rows = visibleCats.chunked(4)
                    Column(
                        modifier = Modifier.animateContentSize(RishiMotion.gentle(reducedMotion)),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        rows.forEach { rowCats ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                rowCats.forEach { cat ->
                                    val isSel = cat.id == selectedCatId
                                    val shape = RoundedCornerShape(RishiRadius.control)
                                    val catInteraction = remember(cat.id) { MutableInteractionSource() }
                                    Column(
                                        modifier = Modifier
                                            .weight(1f)
                                            .rishiPressScale(catInteraction, pressedScale = 0.94f)
                                            .clip(shape)
                                            .clickable(
                                                interactionSource = catInteraction,
                                                indication = null,
                                            ) {
                                                haptics.perform(RishiHapticTier.KEY_TAP)
                                                selectedCatId = cat.id
                                            }
                                            .padding(vertical = if (largeFont) 4.dp else 6.dp, horizontal = 2.dp),
                                        horizontalAlignment = Alignment.CenterHorizontally,
                                    ) {
                                        CategoryBadge(
                                            iconKey = cat.icon,
                                            colorToken = cat.colorToken,
                                            size = if (largeFont) 38.dp else 42.dp,
                                            iconSize = if (largeFont) 18.dp else 20.dp,
                                            selected = isSel,
                                        )
                                        Spacer(Modifier.height(5.dp))
                                        Text(
                                            text = cat.name,
                                            style = RishiTheme.typography.caption.copy(
                                                fontWeight = if (isSel) FontWeight.Medium else FontWeight.Normal,
                                            ),
                                            color = if (isSel) colors.brandInk else colors.inkSecondary,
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
                                    trailingIcon = if (showAllCategories) RishiIcons.ChevronUp else RishiIcons.ChevronDown,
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

                // 日期（原生矢量图标）+ 紧凑备注 + 值得 同行
                val todayIso = remember { DateUtils.todayIso() }
                val yesterdayIso = remember { DateUtils.addDays(todayIso, -1) }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(7.dp),
                ) {
                    RishiPill(
                        text = when (txDate) {
                            todayIso -> "今天"
                            yesterdayIso -> "昨天"
                            else -> txDate.takeLast(5)
                        },
                        selected = txDate != todayIso,
                        leadingIcon = RishiIcons.Calendar,
                        trailingIcon = RishiIcons.ChevronDown,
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
                        containerColor = colors.surfaceControl,
                        modifier = Modifier.weight(1f),
                    )
                    RishiPill(
                        text = "值得",
                        selected = worthy,
                        leadingIcon = if (worthy) RishiIcons.StarFilled else RishiIcons.Star,
                        onClick = {
                            haptics.perform(RishiHapticTier.KEY_TAP)
                            worthy = !worthy
                        },
                    )
                }

                Spacer(Modifier.height(8.dp))

                // 账户独立一行 + 右侧竖分割线解耦「连记」模式开关（彻底避免误认第 5 个账户）
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text(
                        text = if (flow == FlowType.TRANSFER) "转出" else "账户",
                        style = RishiTheme.typography.caption,
                        color = colors.inkTertiary,
                        maxLines = 1,
                    )
                    val compactChip = hostDensity.fontScale > 1.15f
                    LazyRow(
                        modifier = Modifier.weight(1f).horizontalFadingEdge(endFade = 24.dp),
                        horizontalArrangement = Arrangement.spacedBy(if (compactChip) 5.dp else 6.dp),
                        contentPadding = PaddingValues(end = 22.dp),
                    ) {
                        items(accounts, key = { it.id }) { acc ->
                            RishiPill(
                                text = acc.name,
                                selected = acc.id == selectedAccountId,
                                horizontalPadding = if (compactChip) 8.dp else 10.dp,
                                fontSize = if (compactChip) 11.sp else 12.sp,
                                onClick = {
                                    haptics.perform(RishiHapticTier.KEY_TAP)
                                    selectedAccountId = acc.id
                                    quickError = null
                                },
                            )
                        }
                    }
                    if (!isEditingTx) {
                        Box(modifier = Modifier.width(RishiStroke.hairline).height(18.dp).background(colors.outlineStrong))
                        RishiPill(
                            text = if (keepOpenForContinuous) "连记中" else "连记",
                            selected = keepOpenForContinuous,
                            leadingIcon = RishiIcons.Repeat,
                            onClick = {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                keepOpenForContinuous = !keepOpenForContinuous
                            },
                        )
                    }
                }

                quickError?.let { err ->
                    Spacer(Modifier.height(6.dp))
                    RishiStateBanner(tone = RishiBannerTone.DANGER, title = err)
                }

                Spacer(Modifier.height(9.dp))

                // 精调键盘：宽敞的「记一笔」主按钮 + 清晰的深浅色键位层次 + 无效金额禁用态
                NativeCalcKeypad(
                    confirmLabel = when {
                        isEditingTx -> "保存修改"
                        keepOpenForContinuous -> "记并继续"
                        else -> "记一笔"
                    },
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
                        if (flow == FlowType.TRANSFER && (accounts.size < 2 || selectedAccountId == targetAccountId || accounts.none { it.id == selectedAccountId } || accounts.none { it.id == targetAccountId })) {
                            haptics.perform(RishiHapticTier.WARNING)
                            quickError = "转账需选择两个不同的有效账户"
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
                                if (!isEditingTx && keepOpenForContinuous) {
                                    if (draftRevision == submittedRev) {
                                        expr = ""
                                        note = ""
                                        worthy = false
                                        quickError = null
                                        continuousNotice = "已记下 ${Money.formatPlain(signedResult)}，可继续下一笔"
                                    }
                                    isSubmitting = false
                                } else if (draftRevision == submittedRev) {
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
                    containerColor = colors.surfaceControl,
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
                        leadingIcon = RishiIcons.Sparkle,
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
                    RishiPill(
                        text = if (keepOpenForContinuous) "连记中" else "连记",
                        selected = keepOpenForContinuous,
                        leadingIcon = RishiIcons.Repeat,
                        onClick = {
                            haptics.perform(RishiHapticTier.KEY_TAP)
                            keepOpenForContinuous = !keepOpenForContinuous
                        },
                    )
                    Spacer(Modifier.weight(1f))
                    RishiActionButton(
                        label = "立即解析",
                        loadingLabel = "识别中",
                        state = if (nlpAiBusy) RishiActionState.LOADING else RishiActionState.IDLE,
                        enabled = nlpInput.isNotBlank() && !nlpAiBusy,
                        minWidth = 96.dp,
                        minHeight = 36.dp,
                        onClick = {
                            haptics.perform(RishiHapticTier.KEY_TAP)
                            nlpPreview = LocalNlpParser.parseNaturalLanguage(
                                nlpInput,
                                NLPContext(date = selectedDate, accounts = accounts.map { a -> a.name }, categoryRows = categories),
                            )
                        },
                    )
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
                                        if (keepOpenForContinuous) {
                                            if (draftRevision == submittedRev) {
                                                nlpInput = ""
                                                nlpPreview = null
                                                nlpAiNotice = null
                                                continuousNotice = "已入账，可继续输入下一句"
                                            }
                                            isSubmitting = false
                                        } else if (draftRevision == submittedRev) {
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
                // 直接铺于 Sheet 表面，彻底去除「Sheet 内套 RishiCard」的冗余边框层
                Column(modifier = Modifier.fillMaxWidth()) {
                    Text("拍小票 / 支付截图读图", style = RishiTheme.typography.itemTitle, color = colors.inkPrimary)
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = if (receiptBytes != null) "已载入待识别图片，入账时自动归档至照片墙" else "选择小票、外卖订单或微信/支付宝账单截图",
                        style = RishiTheme.typography.caption,
                        color = colors.inkSecondary,
                    )
                    if (aiConfig.apiKey.isBlank()) {
                        Spacer(Modifier.height(8.dp))
                        RishiStateBanner(
                            tone = RishiBannerTone.INFO,
                            title = "尚未配置视觉模型 Key，可前往「我的 → AI 识别配置」开启免费智谱读图",
                        )
                    }
                    if (receiptThumb != null) {
                        Spacer(Modifier.height(10.dp))
                        Box(modifier = Modifier.size(116.dp)) {
                            Image(
                                bitmap = receiptThumb.asImageBitmap(),
                                contentDescription = "小票缩略图",
                                contentScale = ContentScale.Crop,
                                modifier = Modifier
                                    .fillMaxSize()
                                    .clip(RoundedCornerShape(RishiRadius.input))
                                    .border(RishiStroke.hairline, colors.outlineSubtle, RoundedCornerShape(RishiRadius.input))
                                    .clickable { previewFullImage = receiptThumb },
                            )
                            RishiIconButton(
                                icon = RishiIcons.Close,
                                contentDescription = "移除图片",
                                onClick = {
                                    draftRevision += 1
                                    receiptBytes = null
                                    receiptPreview = null
                                    receiptNotice = null
                                    onDraftReceiptBytesChange(null)
                                },
                                tint = colors.onSolidLight,
                                containerColor = colors.scrimDark.copy(alpha = 0.72f),
                                iconSize = 13.dp,
                                visualSize = 24.dp,
                                minTouchSize = 36.dp,
                                modifier = Modifier.align(Alignment.TopEnd),
                            )
                        }
                    }
                    Spacer(Modifier.height(10.dp))
                    RishiTextField(
                        value = receiptHint,
                        onValueChange = {
                            draftRevision += 1
                            receiptHint = it
                        },
                        placeholder = "补充说明（选填，如：晚餐 AA 我付的一半）",
                        singleLine = true,
                        minHeight = 40.dp,
                        containerColor = colors.surfaceControl,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Spacer(Modifier.height(10.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        if (receiptBytes == null) {
                            Button(
                                onClick = {
                                    onBeforeSystemPickerLaunch()
                                    receiptPhotoPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                                },
                                modifier = Modifier.fillMaxWidth().heightIn(min = 44.dp),
                                shape = RoundedCornerShape(RishiRadius.pill),
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = colors.brandAccent,
                                    contentColor = colors.brandOnAccent,
                                ),
                            ) {
                                Icon(RishiIcons.Camera, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(6.dp))
                                Text(
                                    text = "选择小票或账单截图",
                                    style = RishiTheme.typography.itemTitle.copy(fontSize = 14.sp, fontWeight = FontWeight.SemiBold),
                                    maxLines = 1,
                                )
                            }
                        } else {
                            RishiPill(
                                text = "重新选图",
                                leadingIcon = RishiIcons.Camera,
                                onClick = {
                                    onBeforeSystemPickerLaunch()
                                    receiptPhotoPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                                },
                            )
                        }
                        if (receiptBytes != null) {
                            RishiActionButton(
                                label = "开始 AI 读图",
                                loadingLabel = "读图中…",
                                state = if (receiptBusy) RishiActionState.LOADING else RishiActionState.IDLE,
                                enabled = !receiptBusy,
                                minWidth = 112.dp,
                                minHeight = 36.dp,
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
                            )
                        }
                    }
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
                            val commitError = validatePreviewCommit(current, accounts)
                            if (commitError != null) {
                                receiptNotice = commitError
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
                val fieldBg = colors.surfaceControl
                RishiTextField(
                    value = journalTitle,
                    onValueChange = { journalTitle = it; journalError = null },
                    placeholder = "标题（选填）",
                    singleLine = true,
                    minHeight = 38.dp,
                    containerColor = fieldBg,
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(8.dp))
                RishiTextField(
                    value = journalBody,
                    onValueChange = { journalBody = it; journalError = null },
                    placeholder = "记下今天的一件小事、想法或值得记住的瞬间…",
                    singleLine = false,
                    minLines = 4,
                    minHeight = 104.dp,
                    containerColor = fieldBg,
                    modifier = Modifier.fillMaxWidth().focusRequester(journalFocusRequester),
                )
                if (journalThumb != null) {
                    Spacer(Modifier.height(8.dp))
                    Box(modifier = Modifier.size(88.dp)) {
                        Image(
                            bitmap = journalThumb.asImageBitmap(),
                            contentDescription = "记事附照",
                            contentScale = ContentScale.Crop,
                            modifier = Modifier
                                .fillMaxSize()
                                .clip(RoundedCornerShape(RishiRadius.control))
                                .clickable { previewFullImage = journalThumb },
                        )
                        RishiIconButton(
                            icon = RishiIcons.Close,
                            contentDescription = "移除照片",
                            onClick = {
                                journalImageBytes = null
                                if (!isEditingJournal) onDraftJournalImageBytesChange(null)
                            },
                            tint = colors.onSolidLight,
                            containerColor = colors.scrimDark.copy(alpha = 0.72f),
                            iconSize = 12.dp,
                            visualSize = 22.dp,
                            minTouchSize = 36.dp,
                            modifier = Modifier.align(Alignment.TopEnd),
                        )
                    }
                }
                Spacer(Modifier.height(10.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(7.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    val todayIso = remember { DateUtils.todayIso() }
                    val yesterdayIso = remember { DateUtils.addDays(todayIso, -1) }
                    RishiPill(
                        text = when (journalDate) {
                            todayIso -> "今天"
                            yesterdayIso -> "昨天"
                            else -> journalDate.takeLast(5)
                        },
                        selected = journalDate != todayIso,
                        leadingIcon = RishiIcons.Calendar,
                        trailingIcon = RishiIcons.ChevronDown,
                        onClick = {
                            haptics.perform(RishiHapticTier.KEY_TAP)
                            showDatePickerForJournal = true
                        },
                    )
                    RishiPill(
                        text = if (journalHighlight) "高光" else "标高光",
                        selected = journalHighlight,
                        leadingIcon = if (journalHighlight) RishiIcons.StarFilled else RishiIcons.Star,
                        onClick = { journalHighlight = !journalHighlight },
                    )
                    RishiPill(
                        text = if (journalImageBytes != null) "换照片" else "附照片",
                        selected = journalImageBytes != null,
                        leadingIcon = RishiIcons.Camera,
                        onClick = {
                            onBeforeSystemPickerLaunch()
                            journalPhotoPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                        },
                    )
                }
                Spacer(Modifier.height(8.dp))
                LazyRow(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    items(listOf("开心", "充实", "平静", "累", "低落", "焦虑")) { mood ->
                        RishiPill(
                            text = mood,
                            selected = journalMood == mood,
                            horizontalPadding = 10.dp,
                            onClick = {
                                haptics.perform(RishiHapticTier.KEY_TAP)
                                journalMood = mood
                            },
                        )
                    }
                }
                journalError?.let { err ->
                    Spacer(Modifier.height(8.dp))
                    RishiStateBanner(tone = RishiBannerTone.DANGER, title = err)
                }
                Spacer(Modifier.height(12.dp))
                val canSaveJournal = !isSubmitting && (journalBody.isNotBlank() || journalTitle.isNotBlank())
                RishiActionButton(
                    label = if (isEditingJournal) "保存记事修改" else "保存记事",
                    loadingLabel = "正在保存…",
                    state = if (isSubmitting) RishiActionState.LOADING else RishiActionState.IDLE,
                    enabled = canSaveJournal,
                    minHeight = 44.dp,
                    modifier = Modifier.fillMaxWidth(),
                    onClick = {
                        if (!canSaveJournal) return@RishiActionButton
                        journalError = null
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
                                        journalError = "保存记事失败，请稍后重试"
                                    }
                                }
                            } catch (err: Exception) {
                                if (err is CancellationException) throw err
                                if (isSheetActive && token == submitEpoch) {
                                    isSubmitting = false
                                    journalError = "保存附照或记事失败：${err.message ?: "请重试"}"
                                }
                            }
                        }
                    },
                )
            }
                }
            }
        }
    }

    previewFullImage?.let { bmp ->
        var imgScale by remember(bmp) { mutableFloatStateOf(1f) }
        Dialog(
            onDismissRequest = { previewFullImage = null },
            properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
        ) {
            SyncDialogSystemBars(forceLightStatusIcons = true)
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(colors.scrimDark)
                    .pointerInput(Unit) {
                        detectTapGestures(
                            onDoubleTap = { imgScale = if (imgScale > 1.2f) 1f else 2.2f },
                            onTap = { if (imgScale <= 1.05f) previewFullImage = null },
                        )
                    },
                contentAlignment = Alignment.Center,
            ) {
                Image(
                    bitmap = bmp.asImageBitmap(),
                    contentDescription = "图片大图",
                    contentScale = ContentScale.Fit,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(16.dp)
                        .graphicsLayer(scaleX = imgScale, scaleY = imgScale),
                )
                RishiIconButton(
                    icon = RishiIcons.Close,
                    contentDescription = "关闭大图",
                    onClick = { previewFullImage = null },
                    tint = colors.onSolidLight,
                    containerColor = Color.Black.copy(alpha = 0.55f),
                    iconSize = 20.dp,
                    visualSize = 40.dp,
                    minTouchSize = 48.dp,
                    modifier = Modifier.align(Alignment.TopEnd).statusBarsPadding().padding(12.dp),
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
            CompositionLocalProvider(LocalDensity provides hostDensity) {
                SyncDialogSystemBars()
                DatePicker(state = pickerState)
            }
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
    val reducedMotion = LocalReducedMotion.current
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
                        val accDesc = if (tx.type == FlowType.TRANSFER && !tx.targetAccount.isNullOrBlank()) {
                            "${tx.account} → ${tx.targetAccount}"
                        } else {
                            tx.account
                        }
                        Text("$accDesc · ${tx.date}", style = RishiTheme.typography.caption, color = colors.inkSecondary)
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
                        RishiIconButton(
                            icon = RishiIcons.Close,
                            contentDescription = "删除此条",
                            onClick = {
                                onUpdateResult(result.copy(transactions = result.transactions.filterNot { it.id == tx.id }))
                            },
                            tint = colors.inkTertiary,
                            iconSize = 16.dp,
                            visualSize = 28.dp,
                            minTouchSize = 38.dp,
                        )
                    }
                }
                // 显性歧义护栏提醒与单价/AA 一键切换胶囊（原生矢量图标，绝不抢底端唯一实心主 CTA）
                if (tx.check != null || tx.amountOptions.isNotEmpty()) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(start = 14.dp, end = 14.dp, bottom = 9.dp)
                            .clip(RoundedCornerShape(RishiRadius.control))
                            .background(colors.semanticWarningWash)
                            .padding(horizontal = 10.dp, vertical = 7.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        tx.check?.let { checkMsg ->
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(5.dp),
                            ) {
                                Icon(RishiIcons.AlertTriangle, contentDescription = null, tint = colors.semanticWarning, modifier = Modifier.size(14.dp))
                                Text(
                                    text = checkMsg,
                                    style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.Medium),
                                    color = colors.semanticWarning,
                                )
                            }
                        }
                        if (tx.amountOptions.isNotEmpty()) {
                            LazyRow(
                                modifier = Modifier.horizontalFadingEdge(endFade = 20.dp),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                contentPadding = PaddingValues(end = 20.dp),
                            ) {
                                items(tx.amountOptions, key = { "opt-${tx.id}-${it.label}-${it.amountCents}" }) { opt ->
                                    val isSelected = tx.amountCents == opt.amountCents
                                    RishiPill(
                                        text = "${opt.label} ${Money.formatPlain(opt.amountCents)}",
                                        selected = isSelected,
                                        leadingIcon = if (isSelected) RishiIcons.Check else null,
                                        onClick = {
                                            val updated = tx.copy(amountCents = opt.amountCents, check = null)
                                            onUpdateResult(
                                                result.copy(
                                                    transactions = result.transactions.map { if (it.id == tx.id) updated else it },
                                                )
                                            )
                                        },
                                    )
                                }
                            }
                        } else if (tx.check != null) {
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                RishiPill(
                                    text = "展开核对/修改",
                                    selected = expanded,
                                    onClick = { expandedTxId = if (expanded) null else tx.id },
                                )
                            }
                        }
                    }
                }
                AnimatedVisibility(
                    visible = expanded,
                    enter = RishiMotion.expandEnter(reducedMotion),
                    exit = RishiMotion.expandExit(reducedMotion),
                ) {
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
                RishiIconButton(
                    icon = RishiIcons.Close,
                    contentDescription = "移除记事",
                    onClick = {
                        onUpdateResult(result.copy(journals = result.journals.filterNot { it.id == j.id }))
                    },
                    tint = colors.inkTertiary,
                    iconSize = 16.dp,
                    visualSize = 28.dp,
                    minTouchSize = 38.dp,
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
            val hasInvalidTransfer = result.transactions.any { tx -> isInvalidTransferDraft(tx, accounts) }
            val hasCheckTx = result.transactions.any { it.check != null }
            Box(modifier = Modifier.fillMaxWidth().padding(12.dp)) {
                Button(
                    enabled = !hasInvalidTx && !hasInvalidTransfer,
                    onClick = onCommit,
                    modifier = Modifier.fillMaxWidth().height(42.dp),
                    shape = RoundedCornerShape(RishiRadius.pill),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                ) {
                    Text(
                        when {
                            hasInvalidTx -> "请修正无效金额（须 > 0）"
                            hasInvalidTransfer -> "转账需选择两个不同的有效账户"
                            hasCheckTx -> "已核对，确认入账（${result.transactions.size} 账 / ${result.journals.size} 记）"
                            else -> "确认入账（${result.transactions.size} 账 / ${result.journals.size} 记）"
                        },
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
    LaunchedEffect(tx.amountCents) {
        val currentParsed = Money.parseToCents(amountInput)
        if (tx.amountCents > 0L && currentParsed != tx.amountCents) {
            amountInput = formatCentsAsEditableExpr(tx.amountCents)
        }
    }
    val matchingCats = remember(categories, tx.type) {
        val f = if (tx.type == FlowType.INCOME) CategoryFlow.INCOME else CategoryFlow.EXPENSE
        categories.filter { !it.isDeleted && it.flow == f && it.id != "cat-transfer" }
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(colors.surfaceTinted.copy(alpha = 0.55f))
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf(FlowType.EXPENSE to "支出", FlowType.INCOME to "收入", FlowType.TRANSFER to "转账").forEach { (flowType, label) ->
                RishiPill(text = label, selected = tx.type == flowType) {
                    if (tx.type == flowType) return@RishiPill
                    val nextCat = when (flowType) {
                        FlowType.TRANSFER -> "内部转账"
                        FlowType.INCOME -> categories.firstOrNull { !it.isDeleted && it.flow == CategoryFlow.INCOME }?.name ?: "其他收入"
                        FlowType.EXPENSE -> categories.firstOrNull { !it.isDeleted && it.flow == CategoryFlow.EXPENSE }?.name ?: "其他"
                    }
                    val nextTarget = if (flowType == FlowType.TRANSFER) {
                        tx.targetAccount ?: accounts.firstOrNull { it.name != tx.account }?.name
                    } else null
                    onChange(tx.copy(type = flowType, category = nextCat, targetAccount = nextTarget, check = null))
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            RishiTextField(
                value = amountInput,
                onValueChange = { raw ->
                    amountInput = raw
                    val parsed = Money.parseToCents(raw)?.takeIf { it > 0L } ?: 0L
                    onChange(tx.copy(amountCents = parsed, check = if (parsed > 0L) null else tx.check))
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
        if (tx.type != FlowType.TRANSFER) {
            LazyRow(
                modifier = Modifier.horizontalFadingEdge(endFade = 20.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                contentPadding = PaddingValues(end = 20.dp),
            ) {
                items(matchingCats, key = { "ed-cat-${it.id}" }) { cat ->
                    RishiPill(text = cat.name, selected = tx.category == cat.name) {
                        onChange(tx.copy(category = cat.name))
                    }
                }
            }
        }
        LazyRow(
            modifier = Modifier.horizontalFadingEdge(endFade = 20.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            contentPadding = PaddingValues(end = 20.dp),
        ) {
            items(accounts, key = { "ed-acc-${it.id}" }) { acc ->
                val label = if (tx.type == FlowType.TRANSFER) "出:${acc.name}" else acc.name
                RishiPill(text = label, selected = tx.account == acc.name) {
                    onChange(tx.copy(account = acc.name, check = null))
                }
            }
        }
        if (tx.type == FlowType.TRANSFER && accounts.size > 1) {
            LazyRow(
                modifier = Modifier.horizontalFadingEdge(endFade = 20.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                contentPadding = PaddingValues(end = 20.dp),
            ) {
                items(accounts, key = { "ed-target-${it.id}" }) { acc ->
                    RishiPill(text = "入:${acc.name}", selected = tx.targetAccount == acc.name) {
                        onChange(tx.copy(targetAccount = acc.name, check = null))
                    }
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

internal fun isInvalidTransferDraft(tx: TransactionDraft, accounts: List<Account>): Boolean {
    if (tx.type != FlowType.TRANSFER) return false
    if (accounts.size < 2) return true
    val src = accounts.firstOrNull { it.name == tx.account } ?: return true
    val dstName = tx.targetAccount?.takeIf { it.isNotBlank() } ?: return true
    val dst = accounts.firstOrNull { it.name == dstName } ?: return true
    return src.id == dst.id
}

internal fun validatePreviewCommit(result: ParseResult, accounts: List<Account>): String? {
    if (result.transactions.any { it.amountCents <= 0L }) {
        return "存在无效金额（须 > 0），请先修正"
    }
    if (result.transactions.any { isInvalidTransferDraft(it, accounts) }) {
        return if (accounts.size <= 1) "内部转账至少需要 2 个不同账户" else "请为内部转账选择两个不同的有效账户"
    }
    return null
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
    if (validatePreviewCommit(result, accounts) != null) {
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
    val reducedMotion = LocalReducedMotion.current
    // Google Pixel / Material 3 Expressive 无边框柔面大圆角触感键盘（告别 2016 灰框格子）
    val numBg = colors.surfaceKey
    val opBg = colors.surfaceControlMuted
    val okBg by animateColorAsState(
        targetValue = if (confirmEnabled) colors.brandAccent else colors.disabledContainer,
        animationSpec = RishiMotion.tweenPaper(reducedMotion, RishiMotion.FAST_MS),
        label = "CalcOkBg",
    )
    val okFg by animateColorAsState(
        targetValue = if (confirmEnabled) colors.brandOnAccent else colors.disabledContent,
        animationSpec = RishiMotion.tweenPaper(reducedMotion, RishiMotion.FAST_MS),
        label = "CalcOkFg",
    )

    val rowHeight = 48.dp
    val keyShape = RoundedCornerShape(RishiRadius.input)
    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(if (compact) 7.dp else 8.dp),
    ) {
        listOf(
            listOf("7", "8", "9", "DEL"),
            listOf("4", "5", "6", "+"),
            listOf("1", "2", "3", "-"),
        ).forEach { row ->
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                row.forEach { key ->
                    val isOp = key == "+" || key == "-" || key == "DEL"
                    val keyInteraction = remember(key) { MutableInteractionSource() }
                    Surface(
                        onClick = { if (key == "DEL") onBackspace() else onKey(key) },
                        interactionSource = keyInteraction,
                        modifier = Modifier
                            .weight(if (isOp) 1.20f else 1f)
                            .heightIn(min = rowHeight)
                            .rishiPressScale(keyInteraction, pressedScale = 0.94f),
                        shape = keyShape,
                        color = if (isOp) opBg else numBg,
                        shadowElevation = 0.dp,
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            if (key == "DEL") {
                                Icon(RishiIcons.Backspace, contentDescription = "退格", tint = colors.inkPrimary, modifier = Modifier.size(20.dp))
                            } else {
                                Text(
                                    text = key,
                                    style = RishiTheme.typography.numericItem.copy(
                                        fontSize = if (isOp) 22.sp else 20.sp,
                                        fontWeight = FontWeight.Medium,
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
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("00", "0", ".").forEach { key ->
                val keyInteraction = remember(key) { MutableInteractionSource() }
                Surface(
                    onClick = { onKey(key) },
                    interactionSource = keyInteraction,
                    modifier = Modifier
                        .weight(1f)
                        .heightIn(min = rowHeight)
                        .rishiPressScale(keyInteraction, pressedScale = 0.94f),
                    shape = keyShape,
                    color = numBg,
                    shadowElevation = 0.dp,
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Text(
                            text = key,
                            style = RishiTheme.typography.numericItem.copy(
                                fontSize = 20.sp,
                                fontWeight = FontWeight.Medium,
                            ),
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
                    .weight(1.20f)
                    .heightIn(min = rowHeight)
                    .rishiPressScale(okInteraction, pressedScale = 0.95f),
                shape = keyShape,
                color = okBg,
                shadowElevation = 0.dp,
            ) {
                Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(horizontal = 4.dp)) {
                    Text(
                        text = confirmLabel,
                        style = RishiTheme.typography.itemTitle.copy(fontSize = 14.5.sp, fontWeight = FontWeight.Medium),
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
