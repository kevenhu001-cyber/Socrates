package com.socrates.android.ui

import org.junit.Assert.*
import org.junit.Test

class ChatMessageQueueTest {
    @Test fun enqueueTrimsAndPreservesAuthorOrderWithoutMutatingThePreviousQueue() {
        val first = ChatMessageQueue.enqueue(emptyList(), "  第一个问题  ")
        val second = ChatMessageQueue.enqueue(first, "第二个问题\n保留换行  ")
        assertEquals(1, first.size)
        assertEquals(listOf("第一个问题", "第二个问题\n保留换行"), second.map { it.text })
        assertNotEquals(first[0].id, second[1].id)
    }

    @Test fun emptyInputAndTheBoundedInboxAreRejectedBeforeNetworkWork() {
        assertThrows(IllegalArgumentException::class.java) { ChatMessageQueue.enqueue(emptyList(), "  \n ") }
        val full = (1..ChatMessageQueue.MAX_COUNT).map { QueuedChatMessage(text = "消息 $it") }
        val error = assertThrows(IllegalArgumentException::class.java) { ChatMessageQueue.enqueue(full, "再多一条") }
        assertTrue(error.message!!.contains(ChatMessageQueue.MAX_COUNT.toString()))
    }

    @Test fun removeAndReplaceKeepTheRemainingOrderAndTrimRevisions() {
        val queue = listOf(
            QueuedChatMessage(id = "one", text = "一"),
            QueuedChatMessage(id = "two", text = "二"),
            QueuedChatMessage(id = "three", text = "三"),
        )
        assertEquals(listOf("one", "three"), ChatMessageQueue.remove(queue, "two").map { it.id })
        assertEquals(listOf("一", "二 改", "三"), ChatMessageQueue.replace(queue, "two", " 二 改 ").map { it.text })
        assertThrows(IllegalArgumentException::class.java) { ChatMessageQueue.replace(queue, "two", "  ") }
    }

    @Test fun anEditingHeadBlocksDispatchWithoutDiscardingLaterMessages() {
        val queue = listOf(QueuedChatMessage(id = "head", text = "先"), QueuedChatMessage(id = "next", text = "后"))
        assertNull(ChatMessageQueue.nextDispatchable(queue, "head"))
        assertEquals("head", ChatMessageQueue.nextDispatchable(queue, null)?.id)
        assertEquals("head", ChatMessageQueue.nextDispatchable(queue, "other")?.id)
    }
}
