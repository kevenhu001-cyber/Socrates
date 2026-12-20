package com.socrates.android.ui

import com.socrates.android.data.ChatMessage

/** Turn-oriented transcript targets. Indexes are LazyColumn message indexes; the terminal
 * spacer is represented by messages.size. */
internal object TranscriptNavigation {
    fun userIndexes(messages: List<ChatMessage>): List<Int> =
        messages.mapIndexedNotNull { index, message -> if (message.role == "user") index else null }

    fun previousUserTarget(messages: List<ChatMessage>, firstVisibleIndex: Int): Int {
        val users = userIndexes(messages)
        if (users.isEmpty()) return 0
        return users.lastOrNull { it < firstVisibleIndex } ?: 0
    }

    fun nextUserTarget(messages: List<ChatMessage>, firstVisibleIndex: Int): Int {
        val users = userIndexes(messages)
        return users.firstOrNull { it > firstVisibleIndex } ?: messages.size
    }
}
