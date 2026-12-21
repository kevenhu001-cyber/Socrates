package com.socrates.android.ui

internal enum class TranscriptFollow {
    Pinned, Reading, TowardsEnd;

    /** Touch/stylus/wheel intent. Layout, animation and flings never manufacture a fresh drag. */
    fun drag(deltaY: Float, canReadEarlier: Boolean): TranscriptFollow = when {
        deltaY > 0f && canReadEarlier -> Reading
        deltaY < 0f && this != Pinned -> TowardsEnd
        else -> this
    }
}

internal data class FollowFrame(
    val intent: TranscriptFollow,
    val scrolling: Boolean,
    val canScrollForward: Boolean,
    val streaming: Boolean,
    val blocked: Boolean,
)

internal enum class ComposerAction { Stop, Send, Record, Busy }

internal object ChatComposerInteraction {
    fun action(text: String, hasAttachments: Boolean, streaming: Boolean, busy: Boolean): ComposerAction = when {
        busy -> ComposerAction.Busy
        text.isNotBlank() || (hasAttachments && !streaming) -> ComposerAction.Send
        streaming -> ComposerAction.Stop
        else -> ComposerAction.Record
    }

    fun withDictation(draft: String, phrase: String): String =
        if (draft.isBlank()) phrase else if (phrase.isBlank()) draft else
            draft + (if (draft.last().isWhitespace()) "" else "\n") + phrase
}

internal data class FollowDecision(val intent: TranscriptFollow, val scrollToEnd: Boolean)

/** One instance per conversation. No token counts, delays, arbitrary pixel threshold or widget dependencies. */
internal class TranscriptPinTracker {
    private var previousHeight = -1
    private var previousCount = -1
    private var previouslyLive = false
    private var previouslyPinned = false
    private var pendingPin = true
    private var previousIndex: Int? = null
    private var previousOffset: Int? = null

    fun measure(frame: FollowFrame, count: Int, height: Int, firstIndex: Int?, firstOffset: Int?): FollowDecision {
        val oldIndex = previousIndex
        val oldOffset = previousOffset
        val comparable = frame.scrolling && height == previousHeight && count == previousCount &&
            firstIndex != null && oldIndex != null && firstOffset != null && oldOffset != null
        val direction = if (comparable) {
            val byIndex = firstIndex!!.compareTo(oldIndex!!)
            if (byIndex != 0) byIndex else oldOffset!!.compareTo(firstOffset!!)
        } else 0
        // Accessibility/hardware scroll does not always dispatch a touch nested-scroll event.
        val intent = when {
            direction < 0 && frame.intent == TranscriptFollow.Pinned -> TranscriptFollow.Reading
            !frame.canScrollForward && count > 0 && (frame.intent == TranscriptFollow.TowardsEnd || direction > 0) -> TranscriptFollow.Pinned
            else -> frame.intent
        }
        val pinned = intent == TranscriptFollow.Pinned && !frame.blocked
        if (!pinned) pendingPin = false
        else if (!previouslyPinned || previousHeight != height || previousCount != count || frame.streaming || previouslyLive) pendingPin = true
        val ready = pinned && pendingPin && count > 0 && !frame.scrolling
        if (ready) pendingPin = false
        previousIndex = firstIndex
        previousOffset = firstOffset
        previousCount = count
        previousHeight = height
        previouslyLive = frame.streaming
        previouslyPinned = pinned
        return FollowDecision(intent, ready && frame.canScrollForward)
    }
}
