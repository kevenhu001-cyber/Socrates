package com.socrates.android.ui

import android.content.Intent
import android.net.Uri
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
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

@Composable
fun ToolActivityCard(call: JSONObject, surfaceNodes: List<JSONObject> = emptyList(), onPrompt: (String) -> Unit = {}) {
    // Match frontend-next: visual results and generated artifacts are product output,
    // not implementation details hidden behind a collapsed activity row.
    val defaultOpen = remember(call.toString()) {
        surfaceNodes.isNotEmpty() ||
            toolOutputs(call).any { it.optString("kind") in setOf("visualization", "artifact") } ||
            (call.optJSONArray("artifacts")?.length() ?: 0) > 0
    }
    var expanded by remember(call.optString("id")) { mutableStateOf(defaultOpen) }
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
        "web_search", "search_web" -> "检索网页" to ReferenceGlyph.Globe
        "fetch_url", "web_fetch", "read_url" -> "读取网页" to ReferenceGlyph.Globe
        "code_interpreter", "python_execute", "run_python" -> "运行代码" to ReferenceGlyph.Compose
        "read", "read_file" -> "读取文件" to ReferenceGlyph.Document
        "write", "write_file", "edit", "edit_file" -> "编辑文件" to ReferenceGlyph.Document
        "workspace_agent" -> "执行工作区任务" to ReferenceGlyph.Plugin
        "render_intelligent_ui" -> "生成交互内容" to ReferenceGlyph.Document
        else -> "调用工具" to ReferenceGlyph.Plugin
    }
    val target = listOf("query", "url", "file_path", "path").firstNotNullOfOrNull { key ->
        input?.optString(key)?.takeIf { it.isNotBlank() && it != "null" }
    }.orEmpty().replace(Regex("\\s+"), " ").take(72)
    val label = listOf(action, target).filter { it.isNotBlank() }.joinToString(" · ")
    val ink = if (failed) MaterialTheme.colorScheme.error else SocratesDesign.Muted
    Column(Modifier.fillMaxWidth().padding(top = 4.dp)) {
        SocratesTextButton(
            onClick = { expanded = !expanded },
            modifier = Modifier.fillMaxWidth(),
            contentPadding = PaddingValues(horizontal = 0.dp, vertical = 4.dp),
        ) {
            ReferenceIcon(glyph, null, Modifier.size(16.dp), tint = ink)
            Spacer(Modifier.width(8.dp))
            Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, color = ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (state.isNotBlank()) {
                Spacer(Modifier.width(6.dp))
                Text(state, style = MaterialTheme.typography.labelSmall, color = ink)
            }
            Spacer(Modifier.width(6.dp))
            Text(if (expanded) "⌃" else "⌄", color = SocratesDesign.Muted)
        }
        if (failed || phase in setOf("awaiting", "awaiting_approval")) {
            call.optString("userMessage").takeIf { it.isNotBlank() }?.let {
                Text(it.take(160), Modifier.padding(start = 24.dp), style = MaterialTheme.typography.bodySmall, color = ink)
            }
        }
        Column(Modifier.fillMaxWidth().padding(start = 24.dp)) {
            if (expanded) {
                Spacer(Modifier.height(6.dp))
                if (name.isNotBlank()) DetailValue("工具", name)
                val inputNodes = if (surfaceNodes.isNotEmpty()) surfaceNodes else if (name == "render_intelligent_ui") intelligentUiInputNodes(call) else emptyList()
                if (inputNodes.isNotEmpty()) {
                    val document = JSONObject().put("version", 1).put("nodes", JSONArray(inputNodes))
                    IntelligentUiDocument(document, onPrompt)
                }
                val arguments = call.opt("input")?.takeUnless { it == JSONObject.NULL }
                    ?: call.opt("argumentsText")?.takeUnless { it == JSONObject.NULL }
                if (inputNodes.isEmpty()) arguments?.let { DetailValue("输入", displayJson(it)) }
                call.opt("approval")?.takeUnless { it == JSONObject.NULL }?.let { DetailValue("审批", displayJson(it)) }
                val preview = call.optString("_liveOutput")
                if (preview.isNotBlank()) ToolOutputValue("运行输出", preview)
                val outputs = toolOutputs(call)
                outputs.forEachIndexed { index, output ->
                    when (output.optString("kind")) {
                        "visualization" -> output.optJSONObject("spec")?.let { RichResultView(JSONObject().put("kind", "visualization").put("spec", it), it.optString("template")) }
                        "artifact" -> ArtifactResult(output.optString("fileId"), output.optString("mimeType"), output.optString("name"))
                        "text" -> if (inputNodes.isEmpty()) output.optString("text").takeIf(String::isNotBlank)?.let {
                            val stderr = output.optString("stream") == "stderr"
                            ToolOutputValue(if (stderr) "错误输出" else "结果", it, format = !stderr)
                        }
                        else -> ToolOutputValue("结果 ${index + 1}", output.optString("raw").ifBlank { output.toString(2) })
                    }
                }
                call.optJSONArray("results")?.takeIf { it.length() > 0 }?.let { DetailValue("补充结果", displayJson(it)) }
                call.optJSONArray("attachments")?.let { attachments ->
                    for (index in 0 until minOf(attachments.length(), 20)) {
                        val attachment = attachments.optJSONObject(index)
                        if (attachment == null) {
                            DetailValue("附件 ${index + 1}", attachments.opt(index).toString())
                            continue
                        }
                        val fileId = attachment.optString("fileId").ifBlank { attachment.optString("id") }
                        val mime = attachment.optString("mimeType").ifBlank { attachment.optString("mime") }
                        val dataUrl = attachment.optString("dataUrl")
                        when {
                            fileId.isNotBlank() -> ArtifactResult(fileId, mime, attachment.optString("name"))
                            dataUrl.startsWith("data:image/") && dataUrl.length <= 2_000_000 -> RichResultView(JSONObject().put("kind", "artifact").put("mimeType", dataUrl.substringAfter("data:").substringBefore(';')).put("content", dataUrl.substringAfter(',', "")).put("name", attachment.optString("name")), "artifact")
                            else -> DetailValue("附件 · ${attachment.optString("name").ifBlank { "文件" }}", attachment.toString(2))
                        }
                    }
                }
                if (outputs.isEmpty()) {
                    call.opt("output")?.takeUnless { it == JSONObject.NULL }?.let { ToolOutputValue("结果", displayJson(it)) }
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
                call.opt("plan")?.takeUnless { it == JSONObject.NULL }?.let { DetailValue("计划", displayJson(it)) }
                call.opt("steps")?.takeUnless { it == JSONObject.NULL }?.let { DetailValue("步骤", displayJson(it)) }
            }
        }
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

@Composable
internal fun RichResultView(payload: JSONObject, heightTemplate: String, expanded: Boolean = false) {
    val context = LocalContext.current
    val dark = isSystemInDarkTheme()
    val encoded = remember(payload.toString(), dark) {
        val themed = JSONObject(payload.toString()).put("dark", dark)
        android.util.Base64.encodeToString(themed.toString().toByteArray(StandardCharsets.UTF_8), android.util.Base64.NO_WRAP)
    }
    val webView = remember(context) { createRestrictedResultWebView(context) }
    DisposableEffect(webView) { onDispose { webView.stopLoading(); webView.loadUrl("about:blank"); webView.destroy() } }
    val height = if (expanded) 640.dp else when (heightTemplate) { "geometry_3d", "whiteboard" -> 460.dp; "flowchart", "sequence", "state", "tree", "mindmap", "network", "concept_map" -> 360.dp; else -> 320.dp }
    AndroidView(
        factory = { webView },
        modifier = Modifier.fillMaxWidth().height(height).testTag("socrates-rich-result"),
        update = { view ->
            if (view.tag != encoded) {
                val html = context.assets.open("render/index.html").bufferedReader().use { it.readText() }
                    .replace("data-payload=\"\"", "data-payload=\"$encoded\"")
                view.loadDataWithBaseURL("https://appassets.androidplatform.net/assets/render/", html, "text/html", "UTF-8", null)
                view.tag = encoded
            }
        },
    )
}

internal fun createRestrictedResultWebView(context: android.content.Context): WebView {
    val loader = WebViewAssetLoader.Builder()
        .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context))
        .build()
    fun blockedResponse() = WebResourceResponse("text/plain", "UTF-8", ByteArrayInputStream(ByteArray(0)))
    fun localAsset(uri: Uri) = uri.scheme == "https" && uri.host == "appassets.androidplatform.net" && uri.path?.startsWith("/assets/") == true
    fun intercept(uri: Uri) = if (localAsset(uri)) loader.shouldInterceptRequest(uri) ?: blockedResponse() else blockedResponse()

    return WebView(context).apply {
        setBackgroundColor(android.graphics.Color.TRANSPARENT)
        settings.javaScriptEnabled = true
        settings.allowFileAccess = false
        settings.allowContentAccess = false
        settings.domStorageEnabled = false
        settings.javaScriptCanOpenWindowsAutomatically = false
        settings.setSupportMultipleWindows(false)
        settings.mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
        settings.safeBrowsingEnabled = true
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
fun MessageDetails(wire: JSONObject?) {
    val canonical = wire?.optJSONObject("turnRuntime")?.takeIf { it.optInt("version") == 1 }
        ?.optJSONArray("sources")?.takeIf { it.length() > 0 }
    val sources = canonical ?: wire?.optJSONArray("sources") ?: return
    if (sources.length() == 0) return
    val context = LocalContext.current
    var openFailed by remember(wire) { mutableStateOf(false) }
    Text("来源", style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(top = 10.dp))
    for (i in 0 until sources.length()) {
        val source = sources.optJSONObject(i) ?: continue
        val title = source.optString("title").ifBlank { source.optString("name") }.take(180)
        val rawUrl = source.optString("url")
        val target = sourceLink(rawUrl)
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
            Box(
                Modifier.size(24.dp).background(SocratesDesign.Selected, RoundedCornerShape(8.dp)),
                contentAlignment = Alignment.Center,
            ) {
                ReferenceIcon(ReferenceGlyph.Globe, null, Modifier.size(14.dp), tint = SocratesDesign.Muted)
            }
            Spacer(Modifier.width(9.dp))
            Column(Modifier.weight(1f)) {
                Text(title.ifBlank { target.host }, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (title.isNotBlank()) Text(target.host, style = MaterialTheme.typography.labelSmall, color = SocratesDesign.Muted)
            }
        }
    }
    if (openFailed) Text(
        "没有可用的浏览器，无法打开来源。",
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.error,
    )
}
