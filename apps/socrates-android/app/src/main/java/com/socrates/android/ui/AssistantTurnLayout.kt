package com.socrates.android.ui

import org.json.JSONArray
import org.json.JSONObject

internal sealed interface AssistantTurnSegment {
    data class Text(val value: String) : AssistantTurnSegment
    data class Tool(val call: JSONObject) : AssistantTurnSegment
    data class ToolGroup(val kind: String, val calls: List<JSONObject>) : AssistantTurnSegment
    data class LegacyActivity(val name: String, val label: String, val position: Int) : AssistantTurnSegment
}

/** Interleaves persisted tool rows with answer text using the shared textOffset contract. */
internal object AssistantTurnLayout {
    private sealed interface PositionedInsert { val offset: Int }
    private data class PositionedTool(override val offset: Int, val call: JSONObject) : PositionedInsert
    private data class PositionedLegacy(override val offset: Int, val event: InternalProtocolMarkup.Event) : PositionedInsert

    // A trailing tool (including legacy unknown offsets) makes the growable text boundary uncertain.
    // Prefer the existing literal/final renderer over guessing that an earlier fragment can grow.
    fun isLiveTextTail(segments: List<AssistantTurnSegment>, index: Int, streaming: Boolean): Boolean =
        streaming && index == segments.lastIndex && segments.getOrNull(index) is AssistantTurnSegment.Text

    fun webActivityKind(name: String): String? {
        val normalized = name.lowercase()
        return when {
            normalized in setOf("web_search", "search_web", "arxiv_search", "zotero_search", "notion_search_pages", "gmail_search", "qq_mail_search", "search") -> "search"
            normalized in setOf("web_fetch", "fetch_url", "read_url", "fetch", "browse", "browser") -> "read"
            else -> null
        }
    }

    private fun appendTool(result: MutableList<AssistantTurnSegment>, call: JSONObject) {
        val kind = webActivityKind(call.optString("name"))
        val last = result.lastOrNull()
        when {
            kind != null && last is AssistantTurnSegment.Tool && webActivityKind(last.call.optString("name")) == kind -> {
                result[result.lastIndex] = AssistantTurnSegment.ToolGroup(kind, listOf(last.call, call))
            }
            kind != null && last is AssistantTurnSegment.ToolGroup && last.kind == kind -> {
                result[result.lastIndex] = last.copy(calls = last.calls + call)
            }
            else -> result += AssistantTurnSegment.Tool(call)
        }
    }

    fun build(text: String, wire: JSONObject?, streaming: Boolean = false): List<AssistantTurnSegment> {
        val calls = wire?.optJSONArray("toolCalls") ?: JSONArray()
        val positioned = mutableListOf<Pair<Int, JSONObject>>()
        val unpositioned = mutableListOf<JSONObject>()
        for (index in 0 until calls.length()) {
            val call = calls.optJSONObject(index) ?: continue
            if (call.optString("id").isBlank() || call.optString("name").isBlank()) continue
            val offsetValue = call.opt("textOffset")
            val offset = when (offsetValue) {
                is Number -> offsetValue.toInt()
                else -> null
            }
            if (offset == null || offset !in 0..text.length) unpositioned += call
            else positioned += offset to call
        }
        val inserts = mutableListOf<PositionedInsert>()
        positioned.forEach { (offset, call) -> inserts += PositionedTool(offset, call) }
        InternalProtocolMarkup.events(text, streaming).forEach { event -> inserts += PositionedLegacy(event.start, event) }
        inserts.sortBy { it.offset }
        val result = mutableListOf<AssistantTurnSegment>()
        var cursor = 0
        for (insert in inserts) {
            when (insert) {
                is PositionedTool -> {
                    val safeOffset = insert.offset.coerceAtLeast(cursor)
                    if (safeOffset > cursor) result += AssistantTurnSegment.Text(text.substring(cursor, safeOffset))
                    appendTool(result, insert.call)
                    cursor = safeOffset
                }
                is PositionedLegacy -> {
                    val event = insert.event
                    if (event.start < cursor || event.end <= event.start) continue
                    if (event.start > cursor) result += AssistantTurnSegment.Text(text.substring(cursor, event.start))
                    result += AssistantTurnSegment.LegacyActivity(event.name, event.label, event.start)
                    cursor = event.end
                }
            }
        }
        if (cursor < text.length) result += AssistantTurnSegment.Text(text.substring(cursor))
        unpositioned.forEach { appendTool(result, it) }
        if (result.isEmpty() && text.isNotEmpty()) result += AssistantTurnSegment.Text(text)
        return result
    }
}
