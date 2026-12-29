package dev.rishi.ledger.feature.review

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import coil3.compose.AsyncImage
import dev.rishi.ledger.core.designsystem.components.RishiCard
import dev.rishi.ledger.core.designsystem.components.RishiDialogShell
import dev.rishi.ledger.core.designsystem.components.RishiEmptyState
import dev.rishi.ledger.core.designsystem.components.RishiPill
import dev.rishi.ledger.core.designsystem.components.RishiSectionHeader
import dev.rishi.ledger.core.designsystem.icons.RishiIcons
import dev.rishi.ledger.core.designsystem.motion.LocalRishiHaptics
import dev.rishi.ledger.core.designsystem.motion.RishiHapticTier
import dev.rishi.ledger.core.designsystem.theme.RishiRadius
import dev.rishi.ledger.core.designsystem.theme.RishiTheme
import dev.rishi.ledger.core.model.DateUtils
import dev.rishi.ledger.core.model.JournalEntry
import dev.rishi.ledger.core.model.MediaAsset
import dev.rishi.ledger.core.model.Money
import dev.rishi.ledger.core.model.SavingsGoal
import dev.rishi.ledger.core.model.Transaction
import java.io.File

@Composable
fun ReviewAndSavingsScreen(
    journals: List<JournalEntry>,
    worthyTransactions: List<Transaction>,
    assets: List<MediaAsset>,
    savingsGoals: List<SavingsGoal>,
    onCreateGoal: (name: String, targetCents: Long, initialCents: Long, deadline: String) -> Unit,
    onAddDeposit: (goalId: String, amountCents: Long, date: String, note: String) -> Unit,
    onDeleteGoal: (String) -> Unit,
    onEditJournal: (JournalEntry) -> Unit,
    onDeleteJournal: (String) -> Unit,
    onBack: () -> Unit,
) {
    val colors = RishiTheme.colors
    val haptics = LocalRishiHaptics.current
    var showNewGoalDialog by remember { mutableStateOf(false) }
    var depositGoal by remember { mutableStateOf<SavingsGoal?>(null) }
    var deleteGoalConfirm by remember { mutableStateOf<SavingsGoal?>(null) }
    var lightboxAsset by remember { mutableStateOf<MediaAsset?>(null) }

    Box(modifier = Modifier.fillMaxSize().background(colors.canvas)) {
    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.canvas),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 96.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item(key = "review-top") {
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onBack) {
                    Icon(RishiIcons.Back, contentDescription = "返回", tint = colors.inkPrimary)
                }
                Text(
                    text = if (assets.isNotEmpty()) "回顾、照片墙与攒钱罐" else "回顾与攒钱罐",
                    style = RishiTheme.typography.pageTitle,
                    color = colors.inkPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }

        // 攒钱罐（严格保留 baseCents 起始余额不变量）
        item(key = "review-savings") {
            RishiCard(modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("攒钱罐", style = RishiTheme.typography.itemTitle, color = colors.inkPrimary)
                    RishiPill(text = "+ 新目标", selected = true, onClick = { showNewGoalDialog = true })
                }
                Spacer(Modifier.height(10.dp))
                if (savingsGoals.isEmpty()) {
                    Text("设定一个温和的小目标，慢慢攒下期待。", style = RishiTheme.typography.bodyMeta, color = colors.inkTertiary)
                } else {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        savingsGoals.forEach { goal ->
                            val ratio = if (goal.targetCents > 0L) (goal.currentCents.toFloat() / goal.targetCents.toFloat()).coerceIn(0f, 1f) else 0f
                            Column {
                                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(goal.name, style = RishiTheme.typography.itemTitle, color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        Text(
                                            "已攒 ${Money.formatPlain(goal.currentCents)} / 目标 ${Money.formatPlain(goal.targetCents)}",
                                            style = RishiTheme.typography.caption,
                                            color = colors.inkSecondary,
                                        )
                                        Text(
                                            "起始 ${Money.formatPlain(goal.baseCents())} · 进度 ${(ratio * 100).toInt()}%",
                                            style = RishiTheme.typography.caption,
                                            color = colors.inkTertiary,
                                        )
                                    }
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Surface(
                                            onClick = { depositGoal = goal },
                                            shape = RoundedCornerShape(RishiRadius.pill),
                                            color = colors.semanticIncomeWash,
                                        ) {
                                            Text(
                                                "存入",
                                                style = RishiTheme.typography.caption.copy(fontWeight = FontWeight.SemiBold),
                                                color = colors.semanticIncome,
                                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                                            )
                                        }
                                        IconButton(onClick = { deleteGoalConfirm = goal }, modifier = Modifier.size(44.dp)) {
                                            Icon(RishiIcons.Trash, contentDescription = "删除目标", tint = colors.inkTertiary, modifier = Modifier.size(16.dp))
                                        }
                                    }
                                }
                                Spacer(Modifier.height(8.dp))
                                Box(modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(999.dp)).background(colors.surfaceTinted)) {
                                    Box(modifier = Modifier.fillMaxWidth(ratio).height(6.dp).clip(RoundedCornerShape(999.dp)).background(colors.semanticIncome))
                                }
                            }
                        }
                    }
                }
            }
        }

        // 照片墙 + 双指/双击缩放灯箱
        if (assets.isNotEmpty()) {
            item(key = "review-photos") {
                RishiCard(modifier = Modifier.fillMaxWidth()) {
                    Text("照片墙（${assets.size}）", style = RishiTheme.typography.itemTitle, color = colors.inkPrimary)
                    Spacer(Modifier.height(8.dp))
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(assets, key = { it.id }) { asset ->
                            val file = File(asset.thumbPath.ifEmpty { asset.localPath })
                            AsyncImage(
                                model = file,
                                contentDescription = "账本照片",
                                contentScale = ContentScale.Crop,
                                modifier = Modifier
                                    .size(88.dp)
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(colors.surfaceTinted)
                                    .clickable { lightboxAsset = asset },
                            )
                        }
                    }
                }
            }
        }

        // 值得消费回响
        item(key = "review-worthy") {
            RishiCard(modifier = Modifier.fillMaxWidth()) {
                RishiSectionHeader(
                    title = "值得的花费",
                    trailingText = "${worthyTransactions.size} 笔",
                )
                Spacer(Modifier.height(8.dp))
                if (worthyTransactions.isEmpty()) {
                    Text("给满意的消费右滑标上「值得」，会沉淀在这里。", style = RishiTheme.typography.bodyMeta, color = colors.inkTertiary)
                } else {
                    worthyTransactions.take(12).forEach { tx ->
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 5.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                modifier = Modifier.weight(1f),
                            ) {
                                Icon(RishiIcons.StarFilled, contentDescription = null, tint = colors.brandPrimary, modifier = Modifier.size(13.dp))
                                Text("${tx.date} · ${tx.note}", style = RishiTheme.typography.bodyMeta, color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            Text(Money.formatPlain(tx.amountCents), style = RishiTheme.typography.numericMeta, color = colors.inkPrimary)
                        }
                    }
                }
            }
        }

        // 回顾时间线（记事，支持点击编辑与删除）
        item(key = "review-journals-title") {
            RishiSectionHeader(
                title = "生活记事时间线",
                trailingText = "${journals.size} 篇",
                modifier = Modifier.padding(horizontal = 4.dp),
            )
        }
        if (journals.isEmpty()) {
            item(key = "review-journals-empty") {
                RishiEmptyState(
                    icon = RishiIcons.Journal,
                    title = "还没有生活记事",
                    subtitle = "在底部「+」切到「记事」，记下今天的小事或心情。",
                )
            }
        }
        items(journals, key = { it.id }) { j ->
            RishiCard(modifier = Modifier.fillMaxWidth(), onClick = { onEditJournal(j) }) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text(j.title.ifBlank { j.date }, style = RishiTheme.typography.itemTitle, color = colors.inkPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        j.mood?.let { RishiPill(text = it, selected = j.highlight) }
                        IconButton(
                            onClick = {
                                haptics.perform(RishiHapticTier.WARNING)
                                onDeleteJournal(j.id)
                            },
                            modifier = Modifier.size(44.dp),
                        ) {
                            Icon(RishiIcons.Trash, contentDescription = "删除记事", tint = colors.inkTertiary, modifier = Modifier.size(16.dp))
                        }
                    }
                }
                Spacer(Modifier.height(4.dp))
                Text(j.date, style = RishiTheme.typography.caption, color = colors.inkTertiary)
                if (j.body.isNotBlank()) {
                    Spacer(Modifier.height(6.dp))
                    Text(j.body, style = RishiTheme.typography.bodyMeta, color = colors.inkSecondary)
                }
            }
        }
    }
    Box(
        modifier = Modifier
            .align(Alignment.BottomCenter)
            .fillMaxWidth()
            .height(56.dp)
            .background(
                Brush.verticalGradient(
                    0.0f to Color.Transparent,
                    0.65f to colors.canvas.copy(alpha = 0.92f),
                    1.0f to colors.canvas,
                )
            ),
    )
    }

    if (showNewGoalDialog) {
        var name by remember { mutableStateOf("") }
        var target by remember { mutableStateOf("3000") }
        var initial by remember { mutableStateOf("0") }
        RishiDialogShell(
            title = "新建攒钱目标",
            onDismiss = { showNewGoalDialog = false },
            confirmButton = {
                Button(
                    onClick = {
                        val tCents = Money.parseToCents(target) ?: 0L
                        val iCents = Money.parseToCents(initial) ?: 0L
                        if (name.isNotBlank() && tCents > 0L) {
                            haptics.perform(RishiHapticTier.COMMIT)
                            onCreateGoal(name, tCents, iCents, DateUtils.addDays(DateUtils.todayIso(), 90))
                            showNewGoalDialog = false
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = colors.brandPrimary, contentColor = colors.brandOnPrimary),
                    shape = RoundedCornerShape(RishiRadius.control),
                ) { Text("创建") }
            },
            dismissButton = { TextButton(onClick = { showNewGoalDialog = false }) { Text("取消", color = colors.inkSecondary) } },
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("目标名称") }, singleLine = true)
                OutlinedTextField(value = target, onValueChange = { target = it }, label = { Text("目标金额（元）") }, singleLine = true)
                OutlinedTextField(value = initial, onValueChange = { initial = it }, label = { Text("起始已有余额（元）") }, singleLine = true)
            }
        }
    }

    depositGoal?.let { goal ->
        var amount by remember { mutableStateOf("200") }
        var note by remember { mutableStateOf("") }
        RishiDialogShell(
            title = "存入 · ${goal.name}",
            onDismiss = { depositGoal = null },
            confirmButton = {
                Button(
                    onClick = {
                        val cents = Money.parseToCents(amount) ?: 0L
                        if (cents > 0L) {
                            haptics.perform(RishiHapticTier.COMMIT)
                            onAddDeposit(goal.id, cents, DateUtils.todayIso(), note)
                            depositGoal = null
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = colors.semanticIncome, contentColor = Color.White),
                    shape = RoundedCornerShape(RishiRadius.control),
                ) { Text("确认存入") }
            },
            dismissButton = { TextButton(onClick = { depositGoal = null }) { Text("取消", color = colors.inkSecondary) } },
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = amount, onValueChange = { amount = it }, label = { Text("存入金额（元）") }, singleLine = true)
                OutlinedTextField(value = note, onValueChange = { note = it }, label = { Text("备注（选填）") }, singleLine = true)
            }
        }
    }

    deleteGoalConfirm?.let { goal ->
        RishiDialogShell(
            title = "删除攒钱目标？",
            onDismiss = { deleteGoalConfirm = null },
            confirmButton = {
                Button(
                    onClick = {
                        haptics.perform(RishiHapticTier.WARNING)
                        onDeleteGoal(goal.id)
                        deleteGoalConfirm = null
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = colors.semanticDanger, contentColor = Color.White),
                    shape = RoundedCornerShape(RishiRadius.control),
                ) { Text("删除") }
            },
            dismissButton = { TextButton(onClick = { deleteGoalConfirm = null }) { Text("取消", color = colors.inkSecondary) } },
        ) {
            Text("确定删除「${goal.name}」吗？该操作会同步至云端。", style = RishiTheme.typography.bodyMeta, color = colors.inkSecondary)
        }
    }

    lightboxAsset?.let { asset ->
        var scale by remember { mutableFloatStateOf(1f) }
        var offsetX by remember { mutableFloatStateOf(0f) }
        var offsetY by remember { mutableFloatStateOf(0f) }
        Dialog(
            onDismissRequest = { lightboxAsset = null },
            properties = DialogProperties(usePlatformDefaultWidth = false),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = 0.94f))
                    .pointerInput(Unit) {
                        detectTapGestures(
                            onDoubleTap = {
                                if (scale > 1.2f) {
                                    scale = 1f; offsetX = 0f; offsetY = 0f
                                } else {
                                    scale = 2.5f
                                }
                            },
                        )
                    }
                    .pointerInput(Unit) {
                        detectTransformGestures { _, pan, zoom, _ ->
                            scale = (scale * zoom).coerceIn(1f, 4f)
                            if (scale > 1f) {
                                val maxOffset = (scale - 1f) * 600f
                                offsetX = (offsetX + pan.x).coerceIn(-maxOffset, maxOffset)
                                offsetY = (offsetY + pan.y).coerceIn(-maxOffset, maxOffset)
                            } else {
                                offsetX = 0f
                                offsetY = 0f
                            }
                        }
                    },
                contentAlignment = Alignment.Center,
            ) {
                AsyncImage(
                    model = File(asset.localPath),
                    contentDescription = "高清大图",
                    contentScale = ContentScale.Fit,
                    modifier = Modifier
                        .fillMaxWidth()
                        .graphicsLayer(scaleX = scale, scaleY = scale, translationX = offsetX, translationY = offsetY),
                )
                Surface(
                    onClick = { lightboxAsset = null },
                    shape = CircleShape,
                    color = Color.Black.copy(alpha = 0.55f),
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .statusBarsPadding()
                        .padding(16.dp)
                        .size(40.dp),
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(RishiIcons.Close, contentDescription = "关闭大图", tint = Color.White, modifier = Modifier.size(20.dp))
                    }
                }
            }
        }
    }
}
