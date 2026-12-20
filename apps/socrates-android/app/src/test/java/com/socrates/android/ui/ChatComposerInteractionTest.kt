package com.socrates.android.ui

import org.junit.Assert.*
import org.junit.Test

class ChatComposerInteractionTest {
    private val pinned = FollowFrame(TranscriptFollow.Pinned, false, true, true, false)
    private val tracker = TranscriptPinTracker()
    private fun tick(frame: FollowFrame, height: Int = 700, count: Int = 14, index: Int = 8, offset: Int = -20) =
        tracker.measure(frame, count, height, index, offset)

    @Test fun busyDraftsAndStreamingFollowUpsHaveUnambiguousPrecedence() {
        assertEquals(ComposerAction.Busy, ChatComposerInteraction.action("草稿", true, true, true))
        assertEquals(ComposerAction.Busy, ChatComposerInteraction.action("草稿", true, false, true))
        assertEquals(ComposerAction.Send, ChatComposerInteraction.action("  ", true, false, false))
        assertEquals(ComposerAction.Send, ChatComposerInteraction.action("消息", false, false, false))
        assertEquals(ComposerAction.Send, ChatComposerInteraction.action("追问", false, true, false))
        assertEquals(ComposerAction.Stop, ChatComposerInteraction.action(" ", false, true, false))
        assertEquals(ComposerAction.Stop, ChatComposerInteraction.action(" ", true, true, false))
        assertEquals(ComposerAction.Record, ChatComposerInteraction.action(" \n", false, false, false))
    }

    @Test fun dictationAppendsWithoutDroppingExistingTextOrDoublingSeparators() {
        assertEquals("听写", ChatComposerInteraction.withDictation("", "听写"))
        assertEquals("原文\n听写", ChatComposerInteraction.withDictation("原文", "听写"))
        assertEquals("原文\n听写", ChatComposerInteraction.withDictation("原文\n", "听写"))
        assertEquals("原文", ChatComposerInteraction.withDictation("原文", ""))
    }

    @Test fun smallestReverseDragStopsAutoScrollIncludingDuringImeAndToolGrowth() {
        assertTrue(tick(pinned).scrollToEnd)
        val reverse = pinned.intent.drag(.01f, true)
        assertEquals(TranscriptFollow.Reading, reverse)
        assertFalse(tick(pinned.copy(intent = reverse), height = 480).scrollToEnd)
        assertFalse(tick(pinned.copy(intent = reverse), count = 15).scrollToEnd)
        assertFalse(tick(pinned.copy(intent = reverse, streaming = false)).scrollToEnd)
    }

    @Test fun returningRestoresFollowOnlyAtTheActualEnd() {
        val towardsEnd = TranscriptFollow.Reading.drag(-2f, true)
        assertFalse(tick(pinned.copy(intent = towardsEnd)).scrollToEnd)
        val arrived = tick(pinned.copy(intent = towardsEnd, canScrollForward = false))
        assertEquals(TranscriptFollow.Pinned, arrived.intent)
        assertFalse(arrived.scrollToEnd)
        assertTrue(tick(pinned.copy(intent = arrived.intent)).scrollToEnd)
    }

    @Test fun pinnedImeFollowsButIdleDisclosureAndSearchDoNotSnap() {
        val idle = pinned.copy(streaming = false)
        assertTrue(tick(idle).scrollToEnd)
        assertFalse(tick(idle, offset = -50).scrollToEnd)
        assertTrue(tick(idle, height = 460).scrollToEnd)
        assertFalse(tick(pinned.copy(blocked = true), height = 450).scrollToEnd)
        assertFalse(tick(pinned.copy(intent = TranscriptFollow.Reading)).scrollToEnd)
    }

    @Test fun neverFightAnActiveScrollAndAccessibilityScrollCanDetach() {
        tick(pinned)
        assertFalse(tick(pinned.copy(scrolling = true), offset = -24).scrollToEnd)
        val back = tick(pinned.copy(scrolling = true), offset = -10)
        assertEquals(TranscriptFollow.Reading, back.intent)
        assertFalse(back.scrollToEnd)
        assertFalse(tick(pinned.copy(intent = back.intent), count = 17).scrollToEnd)
    }
}
