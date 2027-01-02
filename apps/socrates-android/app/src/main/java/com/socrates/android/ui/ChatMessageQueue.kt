package com.socrates.android.ui

import java.util.UUID

/** A user-authored follow-up that stays outside the transcript until its turn starts. */
data class QueuedChatMessage(
    val id: String = UUID.randomUUID().toString(),
    val text: String,
    val connectors: List<ComposerConnector> = emptyList(),
)

internal object ChatMessageQueue {
    const val MAX_COUNT = 8

    fun normalize(text: String): String = text.trim()

    fun enqueue(queue: List<QueuedChatMessage>, text: String, connectors: List<ComposerConnector> = emptyList()): List<QueuedChatMessage> {
        val normalized = normalize(text)
        require(normalized.isNotEmpty()) { "不能排队空消息。" }
        require(queue.size < MAX_COUNT) { "最多同时排队 $MAX_COUNT 条消息。" }
        return queue + QueuedChatMessage(text = normalized, connectors = connectors.toList())
    }

    fun remove(queue: List<QueuedChatMessage>, id: String): List<QueuedChatMessage> =
        queue.filterNot { it.id == id }

    fun replace(queue: List<QueuedChatMessage>, id: String, text: String): List<QueuedChatMessage> {
        val normalized = normalize(text)
        require(normalized.isNotEmpty()) { "排队消息不能为空。" }
        return queue.map { if (it.id == id) it.copy(text = normalized) else it }
    }

    fun nextDispatchable(queue: List<QueuedChatMessage>, editingId: String?): QueuedChatMessage? =
        queue.firstOrNull()?.takeUnless { it.id == editingId }
}
