@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package com.socrates.android.ui

import android.content.Context
import android.content.Intent
import androidx.compose.animation.*
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.draw.shadow
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import com.socrates.android.ui.ReferenceIcon
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.key.*
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.window.PopupPositionProvider
import kotlin.math.roundToInt
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupProperties
import com.socrates.android.data.ChatMessage

internal fun shareTranscript(context: Context, messages: List<ChatMessage>, onError: (String) -> Unit) {
    val text = VisibleChatText.share(messages.asSequence().map { it.role to it.content })
    when {
        text == null -> onError("聊天文本过长，请使用会话菜单中的文件导出。")
        text.isBlank() -> onError("没有可以分享的聊天正文。")
        else -> try {
            context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_TEXT, text)
            }, "分享聊天文本"))
        } catch (_: android.content.ActivityNotFoundException) {
            onError("设备上没有可以接收文本的应用。")
        }
    }
}

@Composable
internal fun AttachmentSheet(onDismiss: () -> Unit, onCamera: () -> Unit, onPhoto: () -> Unit,
    onFiles: () -> Unit, onLibrary: () -> Unit, onProjects: () -> Unit, onPlugins: () -> Unit,
    onReasoning: () -> Unit, reasoning: String,
    directive: String?, onMode: (ChatModePreset) -> Unit, incognito: Boolean = false,
    onIncognito: () -> Unit = {}, bottomClearance: androidx.compose.ui.unit.Dp = 145.dp) {
    SocratesSheet(onDismissRequest = onDismiss, floating = true,
        containerColor = SocratesDesign.FloatSurface, cornerRadius = 24.dp,
        floatingOffset = 0.dp, floatingBottomPadding = bottomClearance, dimBehind = false) {
        // ChatGPT's mobile tools surface is a single floating list anchored above the
        // composer: real upload actions first, then the product's actual creation and
        // research modes. Unsupported capabilities are not added as decorative rows.
        BoxWithConstraints {
            val desiredHeight = (LocalConfiguration.current.screenHeightDp * .47f).dp.coerceIn(340.dp, 460.dp)
            val heightAboveComposer = (maxHeight - bottomClearance - 8.dp).coerceAtLeast(160.dp)
            val sheetHeight = desiredHeight.coerceAtMost(heightAboveComposer)
            val scrollState = rememberScrollState()
            Box(Modifier.fillMaxWidth().height(sheetHeight).padding(horizontal = 8.dp, vertical = 2.dp).testTag("attachment-sheet")) {
                Column(Modifier.fillMaxSize().verticalScroll(scrollState)) {
                    if (incognito) Text("隐秘聊天中不可用附件", Modifier.padding(start = 12.dp, top = 6.dp, bottom = 2.dp),
                        fontSize = 12.sp, lineHeight = 16.sp, color = SocratesDesign.Muted)
                    AttachmentAction(ReferenceGlyph.Paperclip, "添加照片和文件", onFiles,
                        hint = "从设备上传", enabled = !incognito)
                    AttachmentAction(ReferenceGlyph.Folder, "添加资料空间文件", onLibrary,
                        hint = "浏览并搜索你的文件", enabled = !incognito)
                    AttachmentAction(ReferenceGlyph.Image, "照片", onPhoto,
                        hint = "从相册选择", enabled = !incognito, iconTint = Color(0xFF38A8E8))
                    AttachmentAction(ReferenceGlyph.Camera, "拍照", onCamera,
                        hint = "拍摄新照片", enabled = !incognito)
                    AttachmentAction(ReferenceGlyph.Folder, "在项目中工作", onProjects,
                        hint = "在项目中开始聊天", enabled = !incognito)
                    listOf(ChatModePresets.image, ChatModePresets.research, ChatModePresets.write,
                        ChatModePresets.site, ChatModePresets.study, ChatModePresets.analyze,
                        ChatModePresets.explore).forEach { preset ->
                        val modeEnabled = !incognito || preset.ephemeral
                        AttachmentAction(preset.icon, preset.label, { onMode(preset); onDismiss() },
                            active = directive == preset.instruction,
                            hint = if (modeEnabled) preset.hint else "隐秘聊天不可用",
                            enabled = modeEnabled,
                            iconTint = when (preset.id) {
                                "image" -> Color(0xFF38A8E8)
                                "write" -> Color(0xFF31C48D)
                                "site" -> Color(0xFF8B8CF6)
                                "research" -> Color(0xFF2F9DEB)
                                "study" -> Color(0xFFB983F3)
                                "analyze" -> Color(0xFFF2B84B)
                                else -> null
                            })
                    }
                    AttachmentAction(ReferenceGlyph.Plugin, "插件", onPlugins,
                        hint = "连接外部工具", iconTint = Color(0xFFE57AB8))
                    AttachmentAction(ReferenceGlyph.EyeOff, if (incognito) "退出隐秘聊天" else "隐秘聊天", { onIncognito(); onDismiss() },
                        active = incognito, hint = if (incognito) "已开启" else "不会被保存")
                    AttachmentAction(ReferenceGlyph.Reasoning, "推理强度", onReasoning,
                        active = reasoning != "none", hint = if (reasoning == "none") "调整思考深度" else "当前已启用")
                }
                val maxScroll = scrollState.maxValue
                if (maxScroll > 0) {
                    val viewportPx = with(LocalDensity.current) { sheetHeight.toPx() }
                    val thumbFraction = (viewportPx / (viewportPx + maxScroll)).coerceIn(.12f, 1f)
                    val thumbHeight = (sheetHeight * thumbFraction).coerceAtLeast(34.dp)
                    val travel = (sheetHeight - thumbHeight - 8.dp).coerceAtLeast(0.dp)
                    val progress = (scrollState.value.toFloat() / maxScroll).coerceIn(0f, 1f)
                    Box(Modifier.align(Alignment.TopEnd).padding(top = 4.dp, end = 4.dp)
                        .offset(y = travel * progress).width(3.dp).height(thumbHeight)
                        .clip(CircleShape).background(SocratesDesign.Muted.copy(alpha = .45f)))
                }
            }
        }
    }
}

@Composable
internal fun FileSourceSheet(onDismiss: () -> Unit, onDevice: () -> Unit, onLibrary: () -> Unit) {
    SocratesSheet(onDismissRequest = onDismiss) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 16.dp)) {
            Text("添加文件", style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(start = 6.dp, bottom = 8.dp))
            AttachmentAction(ReferenceGlyph.Paperclip, "从设备选择", onDevice)
            AttachmentAction(ReferenceGlyph.Archive, "从资料库选择", onLibrary)
        }
    }
}

@Composable
private fun AttachmentAction(icon: ReferenceGlyph, title: String, onClick: () -> Unit, active: Boolean = false, hint: String? = null, enabled: Boolean = true, iconTint: Color? = null, modifier: Modifier = Modifier) {
    val disabledContent = SocratesDesign.Muted.copy(alpha = .62f)
    val contentColor = when {
        !enabled -> disabledContent
        else -> SocratesDesign.Ink
    }
    Row(modifier.then(Modifier.fillMaxWidth()).heightIn(min = 48.dp).clip(RoundedCornerShape(14.dp))
        .then(if (active) Modifier.background(SocratesDesign.Selected) else Modifier)
        .clickable(enabled = enabled, role = androidx.compose.ui.semantics.Role.Button, onClick = onClick)
        .padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        ReferenceIcon(icon, modifier = Modifier.size(20.dp), tint = if (!enabled) disabledContent else iconTint ?: SocratesDesign.Muted)
        Spacer(Modifier.width(14.dp))
        Text(title, fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium,
            color = contentColor, maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (hint != null) {
            Spacer(Modifier.width(14.dp))
            Text(hint, Modifier.weight(1f), fontSize = 13.sp, lineHeight = 18.sp,
                color = if (enabled) SocratesDesign.Muted else disabledContent, maxLines = 1, overflow = TextOverflow.Ellipsis)
        } else {
            Spacer(Modifier.weight(1f))
        }
    }
}

private val effortLevels = listOf("low" to "低", "medium" to "中", "high" to "高")
private val effortOptions = listOf("none" to "不启用") + effortLevels

/** A popup follows the actual trigger across IME insets, multiline edits and RTL. */
private class EffortPosition(val gap: Int) : PopupPositionProvider {
    override fun calculatePosition(anchorBounds: IntRect, windowSize: IntSize, layoutDirection: LayoutDirection, popupContentSize: IntSize): IntOffset {
        val x = (windowSize.width - popupContentSize.width) / 2
        val y = anchorBounds.top - popupContentSize.height + gap
        return IntOffset(x.coerceIn(0, (windowSize.width - popupContentSize.width).coerceAtLeast(0)),
            y.coerceIn(0, (windowSize.height - popupContentSize.height).coerceAtLeast(0)))
    }
}

@Composable
internal fun ReasoningControl(value: String, enabled: Boolean, expanded: Boolean,
    onExpanded: (Boolean) -> Unit, onSelect: (String) -> Unit, showTrigger: Boolean = true) {
    val dark = isSystemInDarkTheme()
    val open = expanded && enabled
    val transition = remember { MutableTransitionState(false) }
    transition.targetState = open
    val active = effortLevels.indexOfFirst { it.first == value }
    val label = effortLevels.getOrNull(active)?.second ?: "即时"
    val muted = if (dark) Color(0xFF999A9D) else Color(0xFF888A8E)
    Box(contentAlignment = Alignment.CenterEnd) {
        if (showTrigger) SocratesTextButton(onClick = { onExpanded(!open) }, enabled = enabled,
            modifier = Modifier.widthIn(min = 44.dp)
                .semantics { contentDescription = "推理强度"; stateDescription = label },
            contentPadding = PaddingValues(0.dp)) {
            Text(if (open) "思考强度" else if (active < 0) "即时" else "思考·$label", style = MaterialTheme.typography.labelMedium, maxLines = 1,
                overflow = TextOverflow.Ellipsis, color = muted,
                modifier = Modifier.background(if (open) SocratesDesign.LineSubtle else Color.Transparent, CircleShape)
                    .padding(horizontal = 9.dp, vertical = 5.dp))
        }
        if (transition.targetState || transition.currentState || !transition.isIdle) {
            val gap = with(LocalDensity.current) { 8.dp.roundToPx() }
            val position = remember(gap) { EffortPosition(gap) }
            Popup(popupPositionProvider = position, onDismissRequest = { onExpanded(false) },
                properties = PopupProperties(focusable = true)) {
                AnimatedVisibility(visibleState = transition,
                    enter = fadeIn(SocratesMotion.enter(150)) + scaleIn(initialScale = .96f, animationSpec = SocratesMotion.enter(150)),
                    exit = fadeOut(SocratesMotion.exit()) + scaleOut(targetScale = .97f, animationSpec = SocratesMotion.exit())) {
                    var details by remember { mutableStateOf(active < 0) }
                    val shape = RoundedCornerShape(SocratesDesign.DialogRadius)
                    Column(Modifier.padding(8.dp).width(210.dp).shadow(8.dp, shape).clip(shape)
                        .background(SocratesDesign.FloatSurface)
                        .border(1.dp, SocratesDesign.Line, shape)
                        .animateContentSize(SocratesMotion.enter(180))
                        .verticalScroll(rememberScrollState())) {
                        if (details || active < 0) {
                            effortOptions.forEach { (key, title) ->
                                SocratesMenuItem({ Text(title) }, { onSelect(key); onExpanded(false) }, enabled = open,
                                    trailingIcon = if (key == value) ({ ReferenceIcon(ReferenceGlyph.Check, "已选择") }) else null)
                            }
                        } else {
                            EffortSlider(active, open, { details = true }) { onSelect(effortLevels[it].first) }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun EffortSlider(selected: Int, enabled: Boolean, onDetails: () -> Unit, onSelect: (Int) -> Unit) {
    val effortTrackFill = if (isSystemInDarkTheme()) Color(0xFF76767C) else Color(0xFFC1C1C6)
    val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    val haptics = LocalHapticFeedback.current
    val select by rememberUpdatedState(onSelect)
    var drag by remember { mutableStateOf<Float?>(null) }
    val preview = drag?.roundToInt() ?: selected
    val thumb by animateFloatAsState(drag ?: selected.toFloat(),
        if (drag == null) spring(dampingRatio = .84f, stiffness = 470f) else snap(), label = "effort detent")
    val end = effortLevels.lastIndex
    val label = effortLevels[preview].second
    val current by rememberUpdatedState(selected)
    fun commit(index: Int) {
        if (enabled && index != current) select(index)
    }
    fun level(x: Float, width: Int, inset: Float): Float {
        val fraction = ((x - inset) / (width - inset * 2f).coerceAtLeast(1f)).coerceIn(0f, 1f)
        return (if (rtl) 1f - fraction else fraction) * end
    }
    SocratesTextButton(onClick = onDetails, enabled = enabled,
        modifier = Modifier.fillMaxWidth().semantics { contentDescription = "查看全部思考强度" },
        contentPadding = PaddingValues(0.dp)) {
        Text(label, style = MaterialTheme.typography.labelLarge, color = SocratesDesign.ChatInk)
        Spacer(Modifier.width(3.dp))
        ReferenceIcon(ReferenceGlyph.ChevronRight, modifier = Modifier.size(12.dp), tint = SocratesDesign.Faint)
    }
    var focused by remember { mutableStateOf(false) }
    Canvas(Modifier.padding(horizontal = 12.dp).fillMaxWidth().height(44.dp)
        .border(if (focused) 2.dp else 0.dp, if (focused) SocratesDesign.Focus else Color.Transparent, CircleShape)
        .semantics {
            contentDescription = "调节思考强度"
            stateDescription = label
            progressBarRangeInfo = ProgressBarRangeInfo(preview.toFloat(), 0f..end.toFloat(), end - 1)
            if (enabled) setProgress { target ->
                val next = target.roundToInt().coerceIn(0, end)
                commit(next)
                next != selected
            }
        }
        .onFocusChanged { focused = it.isFocused }
        .onKeyEvent { event ->
            if (!enabled || event.type != KeyEventType.KeyDown) return@onKeyEvent false
            val delta = when (event.key) {
                Key.DirectionLeft -> if (rtl) 1 else -1
                Key.DirectionRight -> if (rtl) -1 else 1
                else -> return@onKeyEvent false
            }
            commit((selected + delta).coerceIn(0, end))
            true
        }.focusable(enabled)
        .pointerInput(enabled, rtl) {
            if (enabled) detectTapGestures { commit(level(it.x, size.width, 14.dp.toPx()).roundToInt()) }
        }
        .pointerInput(enabled, rtl) {
            if (!enabled) return@pointerInput
            fun update(x: Float) {
                val next = level(x, size.width, 14.dp.toPx())
                if (next.roundToInt() != (drag?.roundToInt() ?: current)) haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                drag = next
            }
            detectDragGestures(
                onDragStart = { update(it.x) },
                onDragEnd = { drag?.let { commit(it.roundToInt()) }; drag = null },
                onDragCancel = { drag = null },
            ) { change, _ -> change.consume(); update(change.position.x) }
        }) {
        val radius = 14.dp.toPx()
        fun center(index: Float): Offset {
            val fraction = (index / end).coerceIn(0f, 1f)
            val x = radius + (size.width - 2 * radius) * if (rtl) 1f - fraction else fraction
            return Offset(x, size.height / 2)
        }
        val start = center(0f)
        val knob = center(thumb)
        val accent = effortTrackFill
        drawLine(SocratesDesign.LineStrong, start, center(end.toFloat()), 24.dp.toPx(), StrokeCap.Round)
        drawLine(accent, start, knob, 24.dp.toPx(), StrokeCap.Round)
        for (i in 0..end) drawCircle(if (i <= thumb) Color.White.copy(alpha = .33f) else SocratesDesign.Faint, 2.dp.toPx(), center(i.toFloat()))
        drawCircle(Color.Black.copy(alpha = .08f), radius + 1.dp.toPx(), knob.copy(y = knob.y + 1.dp.toPx()))
        drawCircle(Color.White, radius, knob)
    }
}
