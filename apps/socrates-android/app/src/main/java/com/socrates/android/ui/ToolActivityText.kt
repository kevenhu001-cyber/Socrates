package com.socrates.android.ui

import org.json.JSONArray
import org.json.JSONObject

/** Human-readable, bounded presentation for structured tool payloads. The raw wire
 * object remains available to the app, but the transcript never uses brace-heavy
 * JSON as its default explanation format.
 */
internal object ToolActivityText {
    private const val MAX_DEPTH = 4
    private const val MAX_OBJECT_FIELDS = 8
    private const val MAX_ARRAY_ITEMS = 6
    private const val MAX_SCALAR = 240

    fun structured(value: Any?): String {
        val lines = render(value, 0)
        return lines.joinToString("\n").take(2_000)
    }

    fun scalar(value: Any?): String {
        val raw = when (value) {
            null, JSONObject.NULL -> ""
            is String -> value
            is Boolean, is Int, is Long, is Double, is Float -> value.toString()
            else -> value.toString()
        }
        return InternalProtocolMarkup.sanitize(raw).replace(Regex("\\s+"), " ").trim().take(MAX_SCALAR)
    }

    private fun render(value: Any?, depth: Int): List<String> {
        if (value == null || value == JSONObject.NULL) return emptyList()
        if (depth >= MAX_DEPTH) return listOf("…")
        return when (value) {
            is JSONObject -> {
                val priority = listOf("query", "url", "path", "file_path", "title", "name", "status", "phase", "summary", "message", "error", "errorText", "durationMs", "results")
                val keys = value.keys().asSequence().toList().sortedWith(compareBy({ priority.indexOf(it).let { index -> if (index < 0) Int.MAX_VALUE else index } }, { it }))
                val visible = keys.take(MAX_OBJECT_FIELDS)
                val rows = visible.flatMap { key ->
                    val child = value.opt(key)
                    val prefix = "${indent(depth)}${keyLabel(key)}："
                    when (child) {
                        is JSONObject, is JSONArray -> listOf(prefix) + render(child, depth + 1)
                        else -> scalar(child).takeIf(String::isNotBlank)?.let { listOf(prefix + it) }.orEmpty()
                    }
                }
                if (keys.size > visible.size) rows + listOf("${indent(depth)}… 还有 ${keys.size - visible.size} 项") else rows
            }
            is JSONArray -> {
                val count = value.length()
                val visible = (0 until minOf(count, MAX_ARRAY_ITEMS)).flatMap { index ->
                    val child = value.opt(index)
                    when (child) {
                        is JSONObject, is JSONArray -> listOf("${indent(depth)}-") + render(child, depth + 1)
                        else -> scalar(child).takeIf(String::isNotBlank)?.let { listOf("${indent(depth)}- $it") }.orEmpty()
                    }
                }
                if (count > MAX_ARRAY_ITEMS) visible + listOf("${indent(depth)}… 还有 ${count - MAX_ARRAY_ITEMS} 项") else visible
            }
            else -> scalar(value).takeIf(String::isNotBlank)?.let { listOf(indent(depth) + it) }.orEmpty()
        }
    }

    private fun indent(depth: Int): String = "  ".repeat(depth.coerceAtLeast(0))

    private fun keyLabel(key: String): String = when (key) {
        "query" -> "查询"
        "url" -> "网址"
        "path", "file_path" -> "路径"
        "command" -> "命令"
        "title" -> "标题"
        "name" -> "名称"
        "status" -> "状态"
        "phase" -> "阶段"
        "summary" -> "摘要"
        "message" -> "消息"
        "error" -> "错误"
        "errorText" -> "错误"
        "durationMs" -> "耗时（毫秒）"
        "retryable" -> "可重试"
        "mimeType" -> "文件类型"
        "fileId" -> "文件 ID"
        "prompt" -> "提示词"
        "reason" -> "原因"
        "approvalId" -> "审批 ID"
        "runId" -> "运行 ID"
        "executionId" -> "执行 ID"
        "operation" -> "操作"
        "results" -> "结果"
        else -> key.replace('_', ' ')
    }
}
