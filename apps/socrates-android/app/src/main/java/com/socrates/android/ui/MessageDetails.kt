package com.socrates.android.ui

import android.content.Intent
import android.net.Uri
import android.webkit.JavascriptInterface
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.FileProvider
import androidx.webkit.WebViewAssetLoader
import com.socrates.android.data.ApiClient
import com.socrates.android.data.sourceLink
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.nio.charset.StandardCharsets

/** Wire progress events are newer than a tool's initial status. Approval and
 * failure remain explicit; missing outcomes must not look like active work. */
internal fun toolActivityPhase(call: JSONObject): String {
    val approval = call.optJSONObject("approval")?.optString("status")
    val progress = call.optString("progressPhase").lowercase()
    val status = call.optString("status").lowercase()
    if (approval == "pending" || progress in setOf("awaiting", "awaiting_approval") || status in setOf("awaiting", "awaiting_approval")) return "awaiting_approval"
    if (call.optBoolean("isError") || progress in setOf("failed", "error", "timed_out") || status in setOf("failed", "error", "timed_out")) return "failed"
    if (progress in setOf("stopped", "cancelled", "canceled") || status in setOf("stopped", "cancelled", "canceled")) return "stopped"
    if (progress in setOf("completed", "done", "succeeded", "success") || status in setOf("completed", "done", "succeeded", "success")) return "completed"
    if (progress in setOf("running", "started", "pending") || status in setOf("running", "started", "pending")) return "running"
    return "unknown"
}

internal fun completedToolCount(wire: JSONObject?): Int {
    val calls = wire?.optJSONArray("toolCalls") ?: return 0
    return (0 until calls.length()).count { index ->
        calls.optJSONObject(index)?.let { toolActivityPhase(it) == "completed" } == true
    }
}

internal fun toolActivitySources(call: JSONObject): List<Pair<String, com.socrates.android.data.SourceLink>> {
    val rows = call.optJSONArray("sources") ?: call.optJSONArray("results") ?: return emptyList()
    return (0 until rows.length()).mapNotNull { index ->
        val row = rows.optJSONObject(index) ?: return@mapNotNull null
        val link = sourceLink(row.optString("url").ifBlank { row.optString("link") }) ?: return@mapNotNull null
        val title = row.optString("title").ifBlank { row.optString("name") }.ifBlank { link.host }.take(120)
        title to link
    }.distinctBy { it.second.url }.take(8)
}


@Composable
fun LegacyActivityRow(name: String, label: String) {
    val glyph = when {
        name.startsWith("browser") || name.startsWith("web") || name.startsWith("search") -> ReferenceGlyph.Globe
        name.startsWith("file") || name.startsWith("read") || name.startsWith("write") || name.startsWith("edit") -> ReferenceGlyph.Document
        name.startsWith("command") || name.startsWith("terminal") -> ReferenceGlyph.Terminal
        else -> ReferenceGlyph.Plugin
    }
    Row(Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        ReferenceIcon(glyph, null, Modifier.size(20.dp), tint = SocratesDesign.Muted)
        Spacer(Modifier.width(10.dp))
        Text(label, style = MaterialTheme.typography.bodyLarge, color = SocratesDesign.Ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
fun WebActivityRunCard(kind: String, calls: List<JSONObject>, onPrompt: (String) -> Unit = {}, toolRecords: List<JSONObject> = emptyList(), baseUrl: String = ApiClient.DEFAULT_BASE_URL) {
    if (calls.isEmpty()) return
    val key = calls.joinToString("|") { it.optString("id") }
    var expanded by remember(key) { mutableStateOf(false) }
    val phases = calls.map(::toolActivityPhase)
    val aggregate = when {
        phases.any { it == "awaiting_approval" } -> "awaiting_approval"
        phases.any { it == "running" } -> "running"
        phases.any { it == "failed" } -> "failed"
        phases.any { it == "stopped" } -> "stopped"
        phases.all { it == "completed" } -> "completed"
        else -> "unknown"
    }
    val state = when (aggregate) {
        "awaiting_approval" -> "等待确认"
        "failed" -> "部分失败"
        "stopped" -> "已停止"
        "unknown" -> "状态未知"
        else -> ""
    }
    val failed = aggregate == "failed"
    val running = aggregate == "running"
    val ink = when {
        !failed -> SocratesDesign.Ink
        isSystemInDarkTheme() -> MaterialTheme.colorScheme.onErrorContainer
        else -> MaterialTheme.colorScheme.error
    }
    val iconTint = if (failed) ink else SocratesDesign.Muted
    val stateTint = if (failed) ink else SocratesDesign.Muted
    val pages = remember(key, calls.toString()) {
        calls.flatMap(::toolActivitySources).distinctBy { it.second.url }.take(8)
    }
    val noun = if (kind == "read") "个网页" else "个网站"
    val verb = if (kind == "read") "读取" else "搜索"
    val title = when (aggregate) {
        "running" -> "正在$verb ${calls.size} $noun"
        "completed" -> "已$verb ${calls.size} $noun"
        else -> "$verb ${calls.size} $noun"
    }
    val runningAlpha = if (running && android.animation.ValueAnimator.areAnimatorsEnabled()) {
        rememberInfiniteTransition(label = "web activity").animateFloat(.65f, 1f, infiniteRepeatable(tween(800), RepeatMode.Reverse), label = "web activity alpha").value
    } else 1f
    Column(Modifier.fillMaxWidth().padding(top = 4.dp)) {
        SocratesTextButton(
            onClick = { expanded = !expanded },
            modifier = Modifier.fillMaxWidth().semantics { stateDescription = if (expanded) "已展开" else "已折叠" },
            contentPadding = PaddingValues(horizontal = 0.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.Start,
        ) {
            ReferenceIcon(ReferenceGlyph.Globe, null, Modifier.size(20.dp).graphicsLayer { alpha = runningAlpha }, tint = iconTint)
            Spacer(Modifier.width(10.dp))
            Text(title, Modifier.weight(1f, fill = false), style = MaterialTheme.typography.bodyLarge, color = ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (state.isNotBlank()) {
                Spacer(Modifier.width(6.dp))
                Text(state, style = MaterialTheme.typography.labelMedium, color = stateTint)
            }
            Spacer(Modifier.width(6.dp))
            val rotation by animateFloatAsState(if (expanded) 90f else 0f, SocratesMotion.enter(SocratesMotion.FastMillis), label = "web activity disclosure")
            ReferenceIcon(ReferenceGlyph.ChevronRight, null, Modifier.size(14.dp).graphicsLayer { rotationZ = rotation }, tint = SocratesDesign.Muted)
        }
        if (pages.isNotEmpty() && !expanded) {
            Row(Modifier.fillMaxWidth().padding(start = 30.dp, top = 2.dp, bottom = 8.dp).horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                pages.take(4).forEach { (_, link) ->
                    Row(Modifier.clip(RoundedCornerShape(16.dp)).background(SocratesDesign.ComposerSurface).padding(start = 4.dp, end = 9.dp, top = 4.dp, bottom = 4.dp),
                        verticalAlignment = Alignment.CenterVertically) {
                        SourceFavicon(link.host, link.url, baseUrl, size = 18.dp)
                        Spacer(Modifier.width(6.dp))
                        Text(link.host, style = MaterialTheme.typography.labelMedium, color = SocratesDesign.Ink, maxLines = 1)
                    }
                }
                if (pages.size > 4) Text("+${pages.size - 4}", style = MaterialTheme.typography.labelMedium, color = SocratesDesign.Muted)
            }
        }
        AnimatedVisibility(expanded,
            enter = expandVertically(SocratesMotion.enter(180)) + fadeIn(SocratesMotion.enter(180)),
            exit = shrinkVertically(SocratesMotion.exit()) + fadeOut(SocratesMotion.exit())) {
            WebActivityDetailRows(kind, calls, pages, baseUrl, onPrompt, toolRecords)
        }
    }
}


@Composable
private fun WebActivityDetailRows(kind: String, calls: List<JSONObject>, pages: List<Pair<String, com.socrates.android.data.SourceLink>>, baseUrl: String, onPrompt: (String) -> Unit, toolRecords: List<JSONObject>) {
    val context = LocalContext.current
    Column(Modifier.fillMaxWidth().padding(start = 30.dp, top = 2.dp, bottom = 8.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        val steps = calls.mapNotNull { call ->
            val input = call.optJSONObject("input") ?: return@mapNotNull null
            val target = listOf("query", "url", "path", "file_path").firstNotNullOfOrNull { key ->
                input.optString(key).takeIf { it.isNotBlank() }
            }?.take(96) ?: return@mapNotNull null
            val verb = if (kind == "read") "读取" else "搜索"
            verb to target
        }.distinct()
        steps.forEach { (verb, target) ->
            Row(Modifier.fillMaxWidth().heightIn(min = 36.dp), verticalAlignment = Alignment.CenterVertically) {
                ReferenceIcon(if (kind == "read") ReferenceGlyph.Globe else ReferenceGlyph.Search, null, Modifier.size(15.dp), tint = SocratesDesign.Muted)
                Spacer(Modifier.width(10.dp))
                Text("$verb $target", style = MaterialTheme.typography.bodyMedium, color = SocratesDesign.Ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
        if (steps.isNotEmpty() && pages.isNotEmpty()) Spacer(Modifier.height(4.dp))
        pages.forEach { (title, link) ->
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp))
                    .clickable(role = Role.Button, onClickLabel = "打开来源") {
                        runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(link.url))) }
                    }
                    .padding(vertical = 6.dp, horizontal = 2.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                SourceFavicon(link.host, link.url, baseUrl, size = 20.dp)
                Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f)) {
                    Text(title, style = MaterialTheme.typography.bodyMedium, color = SocratesDesign.Ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(link.host, style = MaterialTheme.typography.labelSmall, color = SocratesDesign.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
        calls.forEach { call ->
            ToolActivityDetailContent(call, emptyList(), onPrompt, toolRecords, includeTechnicalDetails = false, includeTextOutput = false, compactTextOutput = true)
        }
    }
}

@Composable
fun ToolActivityCard(call: JSONObject, surfaceNodes: List<JSONObject> = emptyList(), onPrompt: (String) -> Unit = {}, toolRecords: List<JSONObject> = emptyList(), baseUrl: String = ApiClient.DEFAULT_BASE_URL) {
    // Match frontend-next: only live surfaces/visualizations open by default. Generic
    // artifacts stay behind the activity row so one tool result cannot push the answer
    // and public reasoning summary off a phone screen.
    val hasRichSurface = surfaceNodes.isNotEmpty() || toolOutputs(call).any { it.optString("kind") == "visualization" }
    var expanded by remember(call.optString("id"), hasRichSurface) { mutableStateOf(hasRichSurface) }
    val phase = toolActivityPhase(call)
    val failed = phase in setOf("failed", "error", "timed_out")
    val state = when {
        failed -> "失败"
        phase == "completed" -> ""
        phase in setOf("awaiting", "awaiting_approval") -> "等待确认"
        phase in setOf("stopped", "cancelled", "canceled") -> "已停止"
        phase == "running" -> "进行中"
        else -> "状态未知"
    }
    val name = call.optString("name")
    val input = call.optJSONObject("input")
    val (action, glyph) = when (name.lowercase()) {
        "web_search", "search_web", "arxiv_search", "zotero_search", "notion_search_pages", "gmail_search", "qq_mail_search", "search" -> "检索网页" to ReferenceGlyph.Globe
        "fetch_url", "web_fetch", "read_url", "browser", "browse" -> "读取网页" to ReferenceGlyph.Globe
        "code_interpreter", "python_execute", "run_python" -> "运行代码" to ReferenceGlyph.Compose
        "read", "read_file", "read_attachment" -> "读取文件" to ReferenceGlyph.Document
        "write", "write_file", "edit", "edit_file" -> "编辑文件" to ReferenceGlyph.Document
        "workspace_agent" -> "执行工作区任务" to ReferenceGlyph.Plugin
        "render_intelligent_ui" -> "生成交互内容" to ReferenceGlyph.Document
        "image_search" -> "检索图片" to ReferenceGlyph.Image
        "generate_image", "create_image" -> "生成图像" to ReferenceGlyph.Image
        "create_site" -> "创建页面" to ReferenceGlyph.Globe
        "memory_search", "search_memory" -> "检索记忆" to ReferenceGlyph.Memory
        else -> "调用工具" to ReferenceGlyph.Plugin
    }
    val target = listOf("query", "url", "file_path", "path", "command", "title", "name", "operation").firstNotNullOfOrNull { key ->
        input?.opt(key)?.let { ToolActivityText.scalar(it) }?.takeIf { it.isNotBlank() && it != "null" }
    }.orEmpty().take(72)
    val label = listOf(action, target).filter { it.isNotBlank() }.joinToString(" · ")
    val running = phase == "running"
    val ink = when {
        !failed -> SocratesDesign.Ink
        isSystemInDarkTheme() -> MaterialTheme.colorScheme.onErrorContainer
        else -> MaterialTheme.colorScheme.error
    }
    val iconTint = if (failed) ink else SocratesDesign.Muted
    val stateTint = if (failed) ink else SocratesDesign.Muted
    val sheenTransition = if (running && android.animation.ValueAnimator.areAnimatorsEnabled()) rememberInfiniteTransition(label = "tool activity") else null
    val runningAlpha = sheenTransition?.animateFloat(
        .65f, 1f, infiniteRepeatable(tween(800), RepeatMode.Reverse), label = "tool activity alpha",
    )?.value ?: 1f
    val sheenProgress = sheenTransition?.animateFloat(
        0f, 1f, infiniteRepeatable(tween(2000, easing = LinearEasing), RepeatMode.Restart), label = "tool activity sheen",
    )?.value ?: 0f
    val labelStyle = if (running && sheenTransition != null) {
        val sweep = 360f
        val x = -sweep + sheenProgress * sweep * 2.2f
        MaterialTheme.typography.bodyLarge.copy(
            brush = Brush.linearGradient(
                0f to SocratesDesign.Muted,
                .5f to SocratesDesign.Ink,
                1f to SocratesDesign.Muted,
                start = Offset(x, 0f),
                end = Offset(x + sweep, 0f),
            ),
        )
    } else MaterialTheme.typography.bodyLarge
    Column(Modifier.fillMaxWidth().padding(top = 4.dp)) {
        SocratesTextButton(
            onClick = { expanded = !expanded },
            modifier = Modifier.fillMaxWidth().semantics {
                stateDescription = if (expanded) "已展开" else "已折叠"
                if (failed) liveRegion = LiveRegionMode.Polite
            },
            contentPadding = PaddingValues(horizontal = 0.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.Start,
        ) {
            ReferenceIcon(glyph, null, Modifier.size(20.dp).graphicsLayer { alpha = runningAlpha }, tint = iconTint)
            Spacer(Modifier.width(10.dp))
            Text(label, Modifier.weight(1f, fill = false), style = labelStyle, color = ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (state.isNotBlank()) {
                Spacer(Modifier.width(6.dp))
                Text(state, style = MaterialTheme.typography.labelMedium, color = stateTint)
            }
            Spacer(Modifier.width(6.dp))
            val chevronRotation by animateFloatAsState(if (expanded) 90f else 0f, SocratesMotion.enter(SocratesMotion.FastMillis), label = "tool disclosure")
            ReferenceIcon(ReferenceGlyph.ChevronRight, null, Modifier.size(14.dp).graphicsLayer { rotationZ = chevronRotation }, tint = SocratesDesign.Muted)
        }
        val searchPages = remember(call.toString()) { toolActivitySources(call) }
        if (searchPages.isNotEmpty()) {
            Row(Modifier.fillMaxWidth().padding(start = 30.dp, top = 2.dp, bottom = 8.dp).horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                searchPages.take(4).forEach { (_, link) ->
                    Row(Modifier.clip(RoundedCornerShape(16.dp)).background(SocratesDesign.ComposerSurface).padding(start = 4.dp, end = 9.dp, top = 4.dp, bottom = 4.dp),
                        verticalAlignment = Alignment.CenterVertically) {
                        SourceFavicon(link.host, link.url, baseUrl, size = 18.dp)
                        Spacer(Modifier.width(6.dp))
                        Text(link.host, style = MaterialTheme.typography.labelMedium, color = SocratesDesign.Ink, maxLines = 1)
                    }
                }
                if (searchPages.size > 4) Text("+${searchPages.size - 4}", style = MaterialTheme.typography.labelMedium, color = SocratesDesign.Muted)
            }
        }
        if (failed || phase in setOf("awaiting", "awaiting_approval")) {
            call.optString("userMessage").takeIf { it.isNotBlank() }?.let {
                Text(it.take(160), Modifier.padding(start = 30.dp).semantics { liveRegion = LiveRegionMode.Polite }, style = MaterialTheme.typography.bodySmall, color = ink)
            }
        }
        Column(Modifier.fillMaxWidth().padding(start = 30.dp)) {
            AnimatedVisibility(expanded,
                enter = expandVertically(SocratesMotion.enter(180)) + fadeIn(SocratesMotion.enter(180)),
                exit = shrinkVertically(SocratesMotion.exit()) + fadeOut(SocratesMotion.exit())) {
                Column {
                ToolActivityDetailContent(call, surfaceNodes, onPrompt, toolRecords, includeTechnicalDetails = true)
            }
        }
    }
}
}


@Composable
private fun ToolActivityDetailContent(
    call: JSONObject,
    surfaceNodes: List<JSONObject>,
    onPrompt: (String) -> Unit,
    toolRecords: List<JSONObject>,
    includeTechnicalDetails: Boolean,
    includeTextOutput: Boolean = true,
    compactTextOutput: Boolean = false,
) {
    Column {
        val name = call.optString("name")
        Spacer(Modifier.height(6.dp))
        val inputNodes = when {
            surfaceNodes.isNotEmpty() -> surfaceNodes
            name == "render_intelligent_ui" -> intelligentUiInputNodes(call)
            name == "image_search" -> intelligentUiImageSearchNodes(call)
            else -> emptyList()
        }
        if (inputNodes.isNotEmpty()) {
            val document = JSONObject().put("version", 1).put("nodes", JSONArray(inputNodes))
            IntelligentUiDocument(document, onPrompt, toolRecords)
        }
        val arguments = call.opt("input")?.takeUnless { it == JSONObject.NULL }
            ?: call.opt("argumentsText")?.takeUnless { it == JSONObject.NULL }
        if (includeTechnicalDetails && inputNodes.isEmpty()) arguments?.let { DetailValue("输入", ToolActivityText.structured(it)) }
        if (includeTechnicalDetails) call.opt("approval")?.takeUnless { it == JSONObject.NULL }?.let { DetailValue("审批", ToolActivityText.structured(it)) }
        val preview = call.optString("_liveOutput")
        if (preview.isNotBlank()) ToolOutputValue("运行输出", preview)
        val outputs = toolOutputs(call)
        outputs.forEachIndexed { index, output ->
            when (output.optString("kind")) {
                "visualization" -> output.optJSONObject("spec")?.let { RichResultView(JSONObject().put("kind", "visualization").put("spec", it), it.optString("template"), onRepairPrompt = onPrompt) }
                "artifact" -> ArtifactResult(output.optString("fileId"), output.optString("mimeType"), output.optString("name"))
                "text" -> if (inputNodes.isEmpty()) output.optString("text").takeIf(String::isNotBlank)?.let {
                    val stderr = output.optString("stream") == "stderr"
                    when {
                        includeTextOutput -> ToolOutputValue(if (stderr) "错误输出" else "结果", it, format = !stderr)
                        compactTextOutput -> CompactToolOutputText(it, stderr)
                    }
                }
                else -> ToolOutputValue("结果 ${index + 1}", "该工具返回了暂时不能预览的结构化结果。")
            }
        }
        if (includeTechnicalDetails) call.optJSONArray("results")?.takeIf { it.length() > 0 && (name != "image_search" || inputNodes.isEmpty()) }?.let { DetailValue("补充结果", ToolActivityText.structured(it)) }
        call.optJSONArray("attachments")?.let { attachments ->
            for (index in 0 until minOf(attachments.length(), 20)) {
                val attachment = attachments.optJSONObject(index)
                if (attachment == null) {
                    DetailValue("附件 ${index + 1}", ToolActivityText.structured(attachments.opt(index)))
                    continue
                }
                val fileId = attachment.optString("fileId").ifBlank { attachment.optString("id") }
                val mime = attachment.optString("mimeType").ifBlank { attachment.optString("mime") }
                val dataUrl = attachment.optString("dataUrl")
                when {
                    fileId.isNotBlank() -> ArtifactResult(fileId, mime, attachment.optString("name"))
                    dataUrl.startsWith("data:image/") && dataUrl.length <= 2_000_000 -> RichResultView(JSONObject().put("kind", "artifact").put("mimeType", dataUrl.substringAfter("data:").substringBefore(';')).put("content", dataUrl.substringAfter(',', "")).put("name", attachment.optString("name")), "artifact")
                    else -> DetailValue("附件 · ${attachment.optString("name").ifBlank { "文件" }}", ToolActivityText.structured(attachment))
                }
            }
        }
        if (outputs.isEmpty()) {
            call.opt("output")?.takeUnless { it == JSONObject.NULL }?.let {
                when {
                    includeTextOutput -> ToolOutputValue("结果", ToolActivityText.structured(it))
                    compactTextOutput -> CompactToolOutputText(ToolActivityText.structured(it), error = false)
                }
            }
        }
        listOf("errorText" to "错误", "error" to "错误", "stderr" to "错误输出", "detail" to "详情").forEach { (key, label) ->
            call.opt(key)?.takeUnless { it == JSONObject.NULL }?.toString()?.takeIf(String::isNotBlank)?.let { ToolOutputValue(label, it, format = false) }
        }
        call.optJSONArray("artifacts")?.let { artifacts ->
            for (index in 0 until artifacts.length()) {
                val artifact = artifacts.optJSONObject(index) ?: continue
                if (toolOutputs(call).none { it.optString("kind") == "artifact" && it.optString("fileId") == artifact.optString("id") }) {
                    ArtifactResult(artifact.optString("id"), artifact.optString("mimeType"), artifact.optString("name"))
                }
            }
        }
        if (includeTechnicalDetails) call.opt("plan")?.takeUnless { it == JSONObject.NULL }?.let { DetailValue("计划", ToolActivityText.structured(it)) }
        if (includeTechnicalDetails) call.opt("steps")?.takeUnless { it == JSONObject.NULL }?.let { DetailValue("步骤", ToolActivityText.structured(it)) }
    }
}


private val compactToolMetadataLine = Regex("\\[[A-Za-z][A-Za-z0-9_]*:.*]")

/** Web fetch output starts with machine pagination fields. Those fields are execution
 * metadata, not the page excerpt a user expands the activity to read. */
internal fun compactToolOutputDisplay(value: String): String {
    val trimmed = value.trim()
    val separator = trimmed.indexOf("\n\n")
    if (separator > 0) {
        val header = trimmed.substring(0, separator)
        val lines = header.lines().filter { it.isNotBlank() }
        if (lines.isNotEmpty() && lines.all { compactToolMetadataLine.matches(it) }) {
            return trimmed.substring(separator + 2).trim().take(1_600)
        }
    }
    return trimmed.take(1_600)
}

@Composable
private fun CompactToolOutputText(value: String, error: Boolean) {
    val text = compactToolOutputDisplay(value)
    if (text.isBlank()) return
    Column(Modifier.fillMaxWidth().padding(top = 6.dp, bottom = 4.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
        if (error) Text("错误输出", style = MaterialTheme.typography.labelMedium, color = SocratesDesign.Muted)
        Text(
            text,
            style = MaterialTheme.typography.bodySmall,
            color = if (error) MaterialTheme.colorScheme.error else SocratesDesign.Ink,
            maxLines = 7,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun DetailValue(label: String, value: String) {
    Column(Modifier.fillMaxWidth().padding(top = 9.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(label, style = MaterialTheme.typography.labelMedium, color = SocratesDesign.Muted)
        SelectionContainer { Text(value, style = MaterialTheme.typography.bodySmall, color = SocratesDesign.Ink) }
    }
}

private fun toolOutputs(call: JSONObject): List<JSONObject> {
    val persisted = call.optJSONArray("outputs")
    if (persisted != null && persisted.length() > 0) {
        return (0 until persisted.length()).map { index ->
            val item = persisted.opt(index)
            val objectValue = item as? JSONObject
            if (objectValue != null && objectValue.optString("kind") in setOf("visualization", "artifact", "text")) objectValue
            else JSONObject().put("kind", "unknown").put("raw", displayJson(item))
        }
    }
    val result = mutableListOf<JSONObject>()
    val spec = call.optJSONObject("visualization") ?: call.optJSONObject("spec")
        ?: if (call.optString("name") == "render_visualization") call.optJSONObject("input")?.takeIf { it.optInt("version") == 1 } else null
    if (spec != null) result += JSONObject().put("kind", "visualization").put("spec", spec)
    val artifacts = call.optJSONArray("artifacts")
    if (artifacts != null) for (index in 0 until artifacts.length()) {
        val item = artifacts.opt(index)
        val artifact = if (item is JSONObject) item else JSONObject().put("id", item.toString())
        result += JSONObject().put("kind", "artifact").put("fileId", artifact.optString("id"))
            .put("mimeType", artifact.optString("mimeType")).put("name", artifact.optString("name"))
    }
    val output = call.opt("output")
    if (output != null && output != JSONObject.NULL) result += JSONObject().put("kind", "text").put("text", displayJson(output))
    call.optString("stderr").takeIf(String::isNotBlank)?.let { result += JSONObject().put("kind", "text").put("stream", "stderr").put("text", it) }
    return result
}

private fun displayJson(value: Any): String = when (value) {
    is JSONObject -> value.toString(2)
    is JSONArray -> value.toString(2)
    else -> value.toString()
}

@Composable
private fun ArtifactResult(fileId: String, mimeType: String, name: String) {
    if (fileId.isBlank()) return
    val context = LocalContext.current
    var loading by remember(fileId) { mutableStateOf(false) }
    var result by remember(fileId) { mutableStateOf<ArtifactPayload?>(null) }
    var error by remember(fileId) { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val normalizedMime = mimeType.ifBlank { "application/octet-stream" }
    LaunchedEffect(fileId, normalizedMime) {
        if (normalizedMime == "text/html" || normalizedMime == "application/xhtml+xml" || normalizedMime.startsWith("image/") || normalizedMime.startsWith("text/")) {
            loading = true
            try {
                val baseUrl = context.getSharedPreferences("socrates_native_settings", 0).getString("baseUrl", ApiClient.DEFAULT_BASE_URL) ?: ApiClient.DEFAULT_BASE_URL
                val bytes = withContext(Dispatchers.IO) { ApiClient(context, baseUrl).downloadFile(fileId, 20 * 1024 * 1024) }
                result = when {
                    normalizedMime.startsWith("image/") -> ArtifactPayload("base64", android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP))
                    else -> ArtifactPayload("text", bytes.toString(StandardCharsets.UTF_8))
                }
            } catch (exception: Exception) { error = exception.message ?: "无法读取生成文件。" }
            finally { loading = false }
        }
    }
    Column(Modifier.fillMaxWidth().padding(top = 10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("生成文件 · ${name.ifBlank { fileId }}", style = MaterialTheme.typography.labelMedium, color = SocratesDesign.Muted)
        when {
            loading -> SocratesSpinner(Modifier.size(20.dp))
            result != null && normalizedMime.startsWith("image/") -> RichResultView(JSONObject().put("kind", "artifact").put("mimeType", normalizedMime).put("content", result!!.value).put("encoding", result!!.encoding).put("name", name), "artifact")
            result != null -> RichResultView(JSONObject().put("kind", "artifact").put("mimeType", normalizedMime).put("content", result!!.value).put("name", name), "artifact")
            error != null -> Text(error!!, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
        }
        if (!normalizedMime.startsWith("image/") && normalizedMime != "text/html" && normalizedMime != "application/xhtml+xml" && !normalizedMime.startsWith("text/")) {
            SocratesTextButton(onClick = {
                if (loading) return@SocratesTextButton
                loading = true
                scope.launch {
                    try {
                        val baseUrl = context.getSharedPreferences("socrates_native_settings", 0).getString("baseUrl", ApiClient.DEFAULT_BASE_URL) ?: ApiClient.DEFAULT_BASE_URL
                        val bytes = withContext(Dispatchers.IO) { ApiClient(context, baseUrl).downloadFile(fileId, 20 * 1024 * 1024) }
                        val cache = File(context.cacheDir, "generated").apply { mkdirs() }
                        val safeName = name.ifBlank { fileId }.replace(Regex("[^\\p{L}\\p{N}._-]"), "_").take(100)
                        val file = File(cache, safeName).apply { writeBytes(bytes) }
                        val uri = FileProvider.getUriForFile(context, context.packageName + ".files", file)
                        val view = Intent(Intent.ACTION_VIEW).setDataAndType(uri, normalizedMime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        context.startActivity(Intent.createChooser(view, "打开生成文件"))
                    } catch (exception: Exception) { error = exception.message ?: "无法打开生成文件。" }
                    finally { loading = false }
                }
            }) { Text(if (loading) "正在准备…" else "下载并打开") }
        }
    }
}

private data class ArtifactPayload(val encoding: String, val value: String)

private data class RendererPresentation(
    val ready: Boolean = false,
    val error: String = "",
    val heightCss: Int = 0,
)

private data class RenderRequest(val encoded: String, val updateKey: String?, val retry: Int)

internal class RestrictedResultWebView(context: android.content.Context) : WebView(context) {
    val repairNonce: String = List(2) { java.util.UUID.randomUUID().toString().replace("-", "") }.joinToString("")
    val widgetContextIds = linkedSetOf<String>()
    var renderEpoch = 0
        private set

    fun nextRenderEpoch(): Int {
        renderEpoch += 1
        return renderEpoch
    }
}

internal fun clearRestrictedWidgetContext(webView: WebView) {
    val restricted = webView as? RestrictedResultWebView ?: return
    restricted.widgetContextIds.forEach(AndroidWidgetContext::unpublish)
    restricted.widgetContextIds.clear()
}

@Composable
internal fun RichResultView(payload: JSONObject, heightTemplate: String, expanded: Boolean = false, onLongPress: (() -> Unit)? = null,
    onShowSource: (() -> Unit)? = null, onRepair: (() -> Unit)? = null,
    onLongPressAt: ((Offset) -> Unit)? = null, hostedKey: String? = null,
    onRepairPrompt: ((String) -> Unit)? = null) {
    val context = LocalContext.current
    val dark = isSystemInDarkTheme()
    val encoded = remember(payload.toString(), dark) {
        val themed = JSONObject(payload.toString()).put("dark", dark)
        android.util.Base64.encodeToString(themed.toString().toByteArray(StandardCharsets.UTF_8), android.util.Base64.NO_WRAP)
    }
    val updateKey = when {
        payload.optString("kind") == "figure" && payload.optString("language").lowercase() == "svg" -> "figure/svg/$dark"
        payload.optString("kind") == "visualization" -> "visualization/$dark"
        else -> null
    }
    var renderRetry by remember { mutableStateOf(0) }
    val renderRequest = remember(encoded, updateKey, renderRetry) { RenderRequest(encoded, updateKey, renderRetry) }
    val rendererHost = LocalIntelligentRendererHost.current
    val hostedEntry = remember(rendererHost, hostedKey) {
        if (rendererHost != null && !hostedKey.isNullOrBlank()) rendererHost.entry(context, hostedKey) else null
    }
    val presentation = remember(hostedEntry) {
        mutableStateOf(hostedEntry?.let { RendererPresentation(it.ready, it.error, it.heightCss) } ?: RendererPresentation())
    }
    val renderToken = remember(hostedEntry) { java.util.concurrent.atomic.AtomicReference<String?>(null) }
    val latestRepairPrompt = rememberUpdatedState(onRepairPrompt)
    val webView = hostedEntry?.webView ?: remember(context) {
        createRestrictedResultWebView(context, onReady = { height, error, token ->
            if (token == renderToken.get()) presentation.value = RendererPresentation(true, error, height)
        }, onRepairPrompt = { prompt -> latestRepairPrompt.value?.invoke(prompt) })
    }
    if (hostedEntry != null) {
        SideEffect {
            hostedEntry.listener = { height, error, token ->
                val expected = renderToken.get() ?: (webView.tag as? RenderRequest)?.encoded
                if (token == expected) presentation.value = RendererPresentation(true, error, height)
            }
            hostedEntry.repairListener = onRepairPrompt
            if (hostedEntry.ready && hostedEntry.token == renderRequest.encoded && !presentation.value.ready) {
                presentation.value = RendererPresentation(true, hostedEntry.error, hostedEntry.heightCss)
            }
        }
        DisposableEffect(hostedEntry) { onDispose { hostedEntry.listener = null; hostedEntry.repairListener = null } }
    }
    DisposableEffect(webView, hostedEntry) {
        onDispose {
            if (hostedEntry == null) {
                clearRestrictedWidgetContext(webView)
                webView.stopLoading(); webView.loadUrl("about:blank"); webView.destroy()
            }
        }
    }
    LaunchedEffect(webView, expanded) {
        webView.evaluateJavascript("document.documentElement.dataset.androidExpanded=$expanded", null)
    }
    LaunchedEffect(encoded, renderRetry) {
        kotlinx.coroutines.delay(10_000)
        if (!presentation.value.ready) presentation.value = RendererPresentation(true, "timeout", 0)
    }
    val fallbackHeight = when {
        expanded -> 640.dp
        heightTemplate == "plot" -> 380.dp
        heightTemplate in setOf("geometry_3d", "whiteboard") -> 460.dp
        heightTemplate in setOf("flowchart", "sequence", "state", "tree", "mindmap", "network", "concept_map") -> 360.dp
        else -> 320.dp
    }
    val measuredHeight = presentation.value.heightCss.takeIf { it > 0 }?.let { (it + 2).dp.coerceIn(140.dp, 720.dp) }
    val targetHeight = if (expanded) 640.dp else (measuredHeight ?: fallbackHeight).coerceAtLeast(if (presentation.value.error.isBlank()) 0.dp else 180.dp)
    val height by animateDpAsState(targetHeight, SocratesMotion.enter(), label = "rich result height")
    val reveal by animateFloatAsState(if (presentation.value.ready) 1f else 0f, SocratesMotion.enter(), label = "rich result reveal")
    val pressPoint = remember { floatArrayOf(0f, 0f) }
    Box(Modifier.fillMaxWidth().height(height)) {
        key(webView) {
            AndroidView(
                factory = { webView },
                modifier = Modifier.fillMaxSize().testTag("socrates-rich-result").graphicsLayer {
                    alpha = reveal
                    translationY = (1f - reveal) * 2.dp.toPx()
                },
                update = { view ->
                    view.setOnTouchListener { _, event ->
                        if (event.actionMasked == android.view.MotionEvent.ACTION_DOWN) {
                            pressPoint[0] = event.x; pressPoint[1] = event.y
                        }
                        false
                    }
                    view.setOnLongClickListener {
                        when {
                            onLongPressAt != null -> { onLongPressAt(Offset(pressPoint[0], pressPoint[1])); true }
                            onLongPress != null -> { onLongPress(); true }
                            else -> false
                        }
                    }
                    val current = view.tag as? RenderRequest
                    hostedEntry?.expectedToken = renderRequest.encoded
                    if (current != renderRequest) {
                        fun loadFresh() {
                            presentation.value = RendererPresentation()
                            clearRestrictedWidgetContext(view)
                            hostedEntry?.reset()
                            val repairNonce = (view as? RestrictedResultWebView)?.repairNonce.orEmpty()
                            val renderEpoch = (view as? RestrictedResultWebView)?.nextRenderEpoch() ?: 0
                            val html = context.assets.open("render/index.html").bufferedReader().use { it.readText() }
                                .replace("data-payload=\"\"", "data-payload=\"${renderRequest.encoded}\"")
                                .replace("data-repair-nonce=\"\"", "data-repair-nonce=\"$repairNonce\"")
                                .replace("data-render-epoch=\"\"", "data-render-epoch=\"$renderEpoch\"")
                            view.loadDataWithBaseURL("https://appassets.androidplatform.net/assets/render/", html, "text/html", "UTF-8", null)
                            view.tag = renderRequest
                        }
                        renderToken.set(renderRequest.encoded)
                        if (current?.retry == renderRequest.retry && presentation.value.ready && current.updateKey != null && current.updateKey == renderRequest.updateKey) {
                            presentation.value = presentation.value.copy(error = "")
                            view.evaluateJavascript("window.SocratesAndroidUpdatePayload?.(${JSONObject.quote(renderRequest.encoded)})") { result ->
                                if (result != "true" && view.tag == renderRequest) loadFresh()
                            }
                            view.tag = renderRequest
                        } else {
                            loadFresh()
                        }
                    }
                },
            )
        }
        if (!presentation.value.ready) RichResultPending(Modifier.matchParentSize())
        if (presentation.value.ready && presentation.value.error.isNotBlank()) {
            Column(Modifier.matchParentSize().background(SocratesDesign.CardSurface).padding(16.dp),
                horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
                Text("这个可视化无法渲染。", color = SocratesDesign.Muted, style = MaterialTheme.typography.bodyMedium)
                Spacer(Modifier.height(10.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    SocratesTextButton(onClick = { renderRetry += 1 }) { Text("重试") }
                    if (onShowSource != null) SocratesTextButton(onShowSource) { Text("查看源码") }
                    if (onRepair != null) SocratesTextButton(onRepair) { Text("让 AI 修复") }
                }
            }
        }
    }
}

@Composable
private fun RichResultPending(modifier: Modifier = Modifier) {
    val transition = rememberInfiniteTransition(label = "rich result pending")
    val sweep by transition.animateFloat(0f, 1f, infiniteRepeatable(tween(1650, easing = LinearEasing)), label = "pending sweep")
    val breathe by transition.animateFloat(.45f, 1f, infiniteRepeatable(tween(1600), RepeatMode.Reverse), label = "pending dot")
    Box(modifier, contentAlignment = Alignment.Center) {
        Canvas(Modifier.matchParentSize()) {
            val width = size.width
            val sweepWidth = width * .72f
            val startX = width * 1.2f - sweep * width * 2.4f
            drawRect(Brush.linearGradient(
                listOf(Color.Transparent, SocratesDesign.Ink.copy(alpha = .08f), Color.Transparent),
                start = Offset(startX, 0f), end = Offset(startX + sweepWidth, size.height),
            ))
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(6.dp).graphicsLayer { alpha = breathe }.background(SocratesDesign.Muted, androidx.compose.foundation.shape.CircleShape))
            Spacer(Modifier.width(8.dp))
            Text("正在渲染…", style = MaterialTheme.typography.bodySmall, color = SocratesDesign.Muted)
        }
    }
}

internal fun createRestrictedResultWebView(context: android.content.Context, onReady: (height: Int, error: String, token: String) -> Unit = { _, _, _ -> }, onRepairPrompt: (String) -> Unit = {}): WebView {
    val loader = WebViewAssetLoader.Builder()
        .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context))
        .build()
    fun blockedResponse() = WebResourceResponse("text/plain", "UTF-8", ByteArrayInputStream(ByteArray(0)))
    fun localAsset(uri: Uri) = uri.scheme == "https" && uri.host == "appassets.androidplatform.net" && uri.path?.startsWith("/assets/") == true
    fun intercept(uri: Uri) = if (localAsset(uri)) loader.shouldInterceptRequest(uri) ?: blockedResponse() else blockedResponse()

    return RestrictedResultWebView(context).apply {
        setBackgroundColor(android.graphics.Color.TRANSPARENT)
        settings.javaScriptEnabled = true
        settings.allowFileAccess = false
        settings.allowContentAccess = false
        settings.domStorageEnabled = false
        settings.javaScriptCanOpenWindowsAutomatically = false
        settings.setSupportMultipleWindows(false)
        settings.mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
        settings.safeBrowsingEnabled = true
        val owner = this
        addJavascriptInterface(object {
            @JavascriptInterface
            fun ready(height: Double, error: String?, token: String?) {
                owner.post { onReady(height.toInt().coerceAtLeast(0), error.orEmpty(), token.orEmpty()) }
            }

            @JavascriptInterface
            fun repair(nonce: String?, prompt: String?) {
                val text = prompt.orEmpty().take(4_000)
                owner.post {
                    if (!nonce.isNullOrBlank() && nonce == (owner as? RestrictedResultWebView)?.repairNonce && text.isNotBlank()) {
                        onRepairPrompt(text)
                    }
                }
            }

            @JavascriptInterface
            fun widget(nonce: String?, id: String?, title: String?, details: String?, epoch: String?) {
                owner.post {
                    val restricted = owner as? RestrictedResultWebView ?: return@post
                    if (nonce.isNullOrBlank() || nonce != restricted.repairNonce) return@post
                    if (epoch?.toIntOrNull() != restricted.renderEpoch) return@post
                    val key = id.orEmpty().take(120)
                    if (key.isBlank()) return@post
                    val text = details.orEmpty().take(1_000)
                    if (text.isBlank()) {
                        AndroidWidgetContext.unpublish(key)
                        restricted.widgetContextIds.remove(key)
                    } else {
                        AndroidWidgetContext.publish(key, title.orEmpty().take(160), text)
                        restricted.widgetContextIds.add(key)
                    }
                }
            }
        }, "SocratesAndroidRender")
        webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: android.webkit.WebResourceRequest): WebResourceResponse = intercept(request.url)
            @Suppress("DEPRECATION")
            override fun shouldInterceptRequest(view: WebView, url: String): WebResourceResponse = intercept(Uri.parse(url))
            override fun shouldOverrideUrlLoading(view: WebView, request: android.webkit.WebResourceRequest): Boolean = !localAsset(request.url)
            @Suppress("DEPRECATION")
            override fun shouldOverrideUrlLoading(view: WebView, url: String): Boolean = !localAsset(Uri.parse(url))
        }
    }
}

/** Keep sources in the message; no navigation occurs before a tap. */
@Composable
fun MessageDetails(wire: JSONObject?, baseUrl: String = com.socrates.android.data.ApiClient.DEFAULT_BASE_URL) {
    val canonical = wire?.optJSONObject("turnRuntime")?.takeIf { it.optInt("version") == 1 }
        ?.optJSONArray("sources")?.takeIf { it.length() > 0 }
    val sources = canonical ?: wire?.optJSONArray("sources") ?: return
    // Keep distinct pages on one host; a repeated result must not fill the transcript.
    val pages = remember(sources) {
        (0 until sources.length()).mapNotNull { index ->
            val source = sources.optJSONObject(index) ?: return@mapNotNull null
            val title = source.optString("title").ifBlank { source.optString("name") }.take(180)
            val target = sourceLink(source.optString("url"))
            if (title.isBlank() && target == null) null else title to target
        }.distinctBy { (title, target) -> target?.url ?: "title:$title" }
    }
    if (pages.isEmpty()) return
    var expanded by remember(sources) { mutableStateOf(false) }
    SocratesTextButton(
        onClick = { expanded = !expanded },
        modifier = Modifier.semantics { stateDescription = if (expanded) "已展开" else "已折叠" },
        contentPadding = PaddingValues(0.dp),
    ) {
        ReferenceIcon(ReferenceGlyph.Globe, null, Modifier.size(16.dp), SocratesDesign.Muted)
        Spacer(Modifier.width(8.dp))
        pages.take(4).forEach { (_, target) ->
            if (target != null) {
                SourceFavicon(target.host, target.url, baseUrl, size = 18.dp)
                Spacer(Modifier.width(4.dp))
            }
        }
        Text("检索来源 · ${pages.size}", style = MaterialTheme.typography.labelMedium, color = SocratesDesign.Muted)
        Spacer(Modifier.width(6.dp))
        val angle by animateFloatAsState(if (expanded) 90f else 0f, SocratesMotion.enter(SocratesMotion.FastMillis), label = "sources disclosure")
        ReferenceIcon(ReferenceGlyph.ChevronRight, null, Modifier.size(14.dp).graphicsLayer { rotationZ = angle }, SocratesDesign.Muted)
    }
    AnimatedVisibility(expanded,
        enter = expandVertically(SocratesMotion.enter(180)) + fadeIn(SocratesMotion.enter(180)),
        exit = shrinkVertically(SocratesMotion.exit()) + fadeOut(SocratesMotion.exit())) {
        Column { SourceRows(pages, baseUrl) }
    }
}

@Composable
private fun SourceRows(pages: List<Pair<String, com.socrates.android.data.SourceLink?>>, baseUrl: String) {
    val context = LocalContext.current
    var openFailed by remember(pages) { mutableStateOf(false) }
    for ((title, target) in pages) {
        if (target == null) {
            if (title.isNotBlank()) SelectionContainer { Text(title, style = MaterialTheme.typography.bodySmall) }
            continue
        }
        SocratesTextButton(
            onClick = {
                openFailed = runCatching {
                    context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(target.url)))
                }.isFailure
            },
            modifier = Modifier.fillMaxWidth().semantics { role = Role.Button },
            contentPadding = PaddingValues(horizontal = 0.dp, vertical = 4.dp),
        ) {
            SourceFavicon(target.host, target.url, baseUrl, size = 24.dp)
            Spacer(Modifier.width(9.dp))
            Column(Modifier.weight(1f)) {
                Text(title.ifBlank { target.host }, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (title.isNotBlank()) Text(target.host, style = MaterialTheme.typography.labelSmall, color = SocratesDesign.Muted)
            }
        }
    }
    if (openFailed) Text(
        "没有可用的浏览器，无法打开来源。",
        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.error,
    )
}
