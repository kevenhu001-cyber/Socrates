package com.socrates.android.ui

import com.socrates.android.data.ChatMessage
import org.junit.Assert.assertEquals
import org.junit.Test

class TranscriptNavigationTest {
    private val messages = listOf(
        ChatMessage(role = "user", content = "u0"),
        ChatMessage(role = "assistant", content = "a1"),
        ChatMessage(role = "user", content = "u2"),
        ChatMessage(role = "assistant", content = "a3"),
        ChatMessage(role = "user", content = "u4"),
        ChatMessage(role = "assistant", content = "a5"),
    )

    @Test fun previousAndNextTargetsUseRealUserTurnsRatherThanFixedRows() {
        assertEquals(listOf(0, 2, 4), TranscriptNavigation.userIndexes(messages))
        assertEquals(2, TranscriptNavigation.previousUserTarget(messages, 3))
        assertEquals(2, TranscriptNavigation.previousUserTarget(messages, 4))
        assertEquals(4, TranscriptNavigation.nextUserTarget(messages, 3))
        assertEquals(messages.size, TranscriptNavigation.nextUserTarget(messages, 4))
    }

    @Test fun transcriptsWithoutUserMessagesStillHaveBoundedTargets() {
        val assistantOnly = listOf(ChatMessage(role = "assistant", content = "answer"))
        assertEquals(0, TranscriptNavigation.previousUserTarget(assistantOnly, 0))
        assertEquals(assistantOnly.size, TranscriptNavigation.nextUserTarget(assistantOnly, 0))
    }
}
