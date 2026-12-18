package com.socrates.android.data

import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/** Shared wire rules mirror server/routes/sessions.ts, not any sample conversation. */
object ChatWire {

    /** Identity used only for composition. Server hydration keeps the locally
     * generated client id in wire metadata while replacing the row id with the
     * database id, so keying transcript rows by the client id avoids remounting
     * interactive content when streaming adopts the canonical DTO. */
    fun renderKey(message: ChatMessage): String =
        (message.wire?.opt("clientId") as? String)?.takeIf(String::isNotBlank) ?: message.id

    fun hydrateMessage(m: JSONObject): ChatMessage {
        val attachment = m.optJSONArray("attachments")?.optJSONObject(0)
        val rawText = m.optString("rawText").takeUnless { m.isNull("rawText") || it.isBlank() }
            ?: m.optString("content").takeUnless { m.isNull("content") || it.isBlank() }
            ?: m.optString("html").takeUnless { m.isNull("html") }.orEmpty()
        val wire = JSONObject(m.toString())
        var reasoning = m.optString("reasoningContent")
        val visibleText = if (m.optString("role") == "assistant" && rawText.contains("<think>", ignoreCase = true)) {
            val (visible, inlineThinking) = InlineThinkScanner.split(rawText)
            reasoning = listOf(reasoning, inlineThinking).filter(String::isNotBlank).joinToString("\n\n—— inline thinking ——\n\n")
            wire.put("rawText", visible).put("content", visible).put("reasoningContent", reasoning)
            val calls = wire.optJSONArray("toolCalls")
            if (calls != null) for (callIndex in 0 until calls.length()) {
                val call = calls.optJSONObject(callIndex) ?: continue
                if (call.has("textOffset") && !call.isNull("textOffset")) {
                    call.put("textOffset", InlineThinkScanner.visibleOffset(rawText, call.optInt("textOffset")))
                }
            }
            visible
        } else rawText
        return ChatMessage(
            id = m.optString("id").ifBlank { newClientMessageId() }, role = m.optString("role", "assistant"),
            content = visibleText, reasoning = reasoning,
            createdAt = m.optString("createdAt").takeIf { it.isNotBlank() && it != "null" },
            imageDataUrl = attachment?.optString("dataUrl")?.takeIf { !it.isNullOrBlank() && it != "null" },
            attachmentName = attachment?.optString("name")?.takeIf { !it.isNullOrBlank() && it != "null" }, wire = wire,
        )
    }

    fun attachment(name: String, mime: String, size: Long, fileId: String? = null, text: String = "", dataUrl: String? = null): JSONObject =
        JSONObject().put("id", UUID.randomUUID().toString()).put("kind", if (mime.startsWith("image/")) "image" else "document")
            .put("name", name.take(500)).put("mime", mime.take(200)).put("size", size).apply {
                fileId?.let { put("fileId", it) }
                if (text.isNotEmpty()) put("text", text.take(100_000))
                // Large images retain their durable file reference instead of violating the 2 MB session field limit.
                if (dataUrl != null && dataUrl.length <= 2_000_000) put("dataUrl", dataUrl)
            }

    fun message(message: ChatMessage): JSONObject {
        val row = message.wire?.let { JSONObject(it.toString()) } ?: JSONObject()
        val clientId = (row.opt("clientId") as? String)?.takeIf(String::isNotBlank) ?: message.id
        row.put("id", message.id).put("clientId", clientId).put("role", message.role)
            .put("rawText", message.content).put("content", message.content).put("reasoningContent", message.reasoning)
        message.createdAt?.let { row.put("createdAt", it) }
        val attachments = row.optJSONArray("attachments") ?: JSONArray()
        if (message.imageDataUrl != null && attachments.length() == 0) {
            require(message.imageDataUrl.length <= 2_000_000) { "图片需先上传至资料库后再保存。" }
            attachments.put(attachment(message.attachmentName ?: "image", message.imageDataUrl.substringAfter("data:").substringBefore(';'), 0, dataUrl = message.imageDataUrl))
        }
        if (attachments.length() > 0) row.put("attachments", attachments)
        return row
    }

    private fun attachmentPointer(a: JSONObject): String? {
        val fileId = a.optString("fileId").takeIf(String::isNotBlank) ?: return null
        val name = a.optString("name").replace(Regex("[\\r\\n\"]"), " ")
        return "[Attached file: \"$name\" (${a.optString("mime")}, ${a.optLong("size")} bytes) — fileId: $fileId. Call read_attachment with this fileId to read its contents.]"
    }

    private fun promptText(message: ChatMessage): String {
        val attachments = message.wire?.optJSONArray("attachments")
        var text = message.content
        val pointers = mutableListOf<String>()
        if (attachments != null) for (i in 0 until attachments.length()) {
            val a = attachments.optJSONObject(i) ?: continue
            val extracted = a.optString("text").takeIf { it != "null" }.orEmpty()
            if (extracted.isNotBlank() && !text.contains(extracted)) text += "\n\n<资料 name=\"${a.optString("name")}\">\n$extracted\n</资料>"
            // A present text field is user-controlled context (including an intentionally blank edit);
            // do not re-expose the original file through read_attachment in that case.
            if (!a.has("text")) attachmentPointer(a)?.let(pointers::add)
        }
        return listOf(text, *pointers.toTypedArray()).filter(String::isNotBlank).joinToString("\n\n")
    }

    fun providerAttachments(message: ChatMessage): JSONArray? {
        val attachments = message.wire?.optJSONArray("attachments") ?: return null
        val clean = JSONArray()
        for (i in 0 until attachments.length()) {
            val source = attachments.optJSONObject(i) ?: continue
            clean.put(JSONObject(source.toString()).apply {
                remove("text")
                remove("dataUrl")
            })
        }
        return clean.takeIf { it.length() > 0 }
    }

    fun providerMessage(message: ChatMessage): JSONObject {
        val clientId = (message.wire?.opt("clientId") as? String)?.takeIf(String::isNotBlank) ?: message.id
        return JSONObject().put("role", message.role).put("clientId", clientId)
            .put("rawText", message.content).put("content", content(message)).apply {
                providerAttachments(message)?.let { put("attachments", it) }
            }
    }

    fun content(message: ChatMessage): Any {
        val attachments = message.wire?.optJSONArray("attachments")
        val text = promptText(message).take(200_000)
        val parts = JSONArray().put(JSONObject().put("type", "text").put("text", text))
        val images = mutableSetOf<String>()
        val legacyImageIsDurable = attachments?.optJSONObject(0)?.optString("fileId")?.isNotBlank() == true
        if (!legacyImageIsDurable) message.imageDataUrl?.let(images::add)
        if (attachments != null) for (i in 0 until attachments.length()) {
            val a = attachments.optJSONObject(i) ?: continue
            // Uploaded images are read through read_attachment. Keeping them out of image_url
            // avoids a hard failure when the active model is not marked multimodal.
            a.optString("dataUrl").takeIf { a.optString("kind") == "image" && a.optString("fileId").isBlank() && it.isNotBlank() }?.let(images::add)
        }
        images.forEach { parts.put(JSONObject().put("type", "image_url").put("image_url", JSONObject().put("url", it))) }
        return if (images.isEmpty()) text else parts
    }

    fun forkMessage(message: ChatMessage): ChatMessage {
        val raw = message.wire?.let { JSONObject(it.toString()) } ?: JSONObject()
        listOf("id", "clientId", "sessionId", "createdAt", "updatedAt", "turnRuntime").forEach(raw::remove)
        return message.copy(id = newClientMessageId(), createdAt = null, wire = raw)
    }

    private fun forkShell(session: ChatSession, anchorId: String, rows: List<ChatMessage>, title: String): ChatSession {
        val wire = session.wire?.let { JSONObject(it.toString()) } ?: JSONObject()
        // Never carry live runtime, public shares or persisted message ids into a new conversation.
        listOf("id", "messages", "createdAt", "updatedAt", "share", "streamingText", "streamingReasoning").forEach(wire::remove)
        wire.put("branchedFrom", JSONObject().put("sessionId", session.id).put("clientId", anchorId))
        return session.copy(id = UUID.randomUUID().toString(), title = title, messages = rows, createdAt = null, updatedAt = null, wire = wire, persisted = false)
    }

    private fun clientId(message: ChatMessage): String =
        (message.wire?.opt("clientId") as? String)?.takeIf(String::isNotBlank) ?: message.id

    fun branch(session: ChatSession, anchorId: String): ChatSession {
        val index = session.messages.indexOfFirst { it.id == anchorId }
        require(index >= 0) { "找不到分支消息。" }
        return forkShell(session, clientId(session.messages[index]), session.messages.take(index + 1).map(::forkMessage), session.title + " · 分支")
    }

    /** Edit/regeneration forks preserve the original title; only explicit branches get a suffix. */
    fun regenerationFork(session: ChatSession, anchorId: String): ChatSession {
        val index = session.messages.indexOfFirst { it.id == anchorId }
        require(index >= 0) { "找不到分支消息。" }
        return forkShell(session, clientId(session.messages[index]), session.messages.take(index).map(::forkMessage), session.title)
    }

    fun userAnchor(messages: List<ChatMessage>, assistantId: String): ChatMessage? {
        val index = messages.indexOfFirst { it.id == assistantId }
        if (index < 0) return null
        val anchorIndex = messages.take(index + 1).indexOfLast { it.role == "user" }
        if (anchorIndex < 0) return null
        /* A reply whose own prompt was deleted is orphaned. Walking past the prior
           turn would regenerate the wrong prompt and erase its answer. */
        if ((anchorIndex + 1 until index).any { messages[it].role == "assistant" }) return null
        return messages[anchorIndex]
    }
}


/** Pure session mutations; copy the whole wire object to preserve server-owned fields. */
object SessionActions {
    fun isPinned(session: ChatSession): Boolean = session.wire?.optBoolean("pinned", false) == true
    fun isArchived(session: ChatSession): Boolean = session.wire?.opt("archivedAt")?.let { it != JSONObject.NULL && it.toString().isNotBlank() && it.toString() != "null" } == true
    fun pinned(wire: JSONObject?, value: Boolean): JSONObject =
        (wire?.let { JSONObject(it.toString()) } ?: JSONObject()).put("pinned", value)

    fun archived(wire: JSONObject?, archivedAt: String?): JSONObject =
        (wire?.let { JSONObject(it.toString()) } ?: JSONObject()).apply {
            if (archivedAt == null) remove("archivedAt") else put("archivedAt", archivedAt)
        }

    fun reasoningEffort(value: String): String =
        value.takeIf { it in setOf("none", "low", "medium", "high") } ?: "medium"

    fun addReasoningEffort(payload: JSONObject, value: String?): JSONObject {
        value?.let { payload.put("reasoning_effort", reasoningEffort(it)) }
        return payload
    }
}
