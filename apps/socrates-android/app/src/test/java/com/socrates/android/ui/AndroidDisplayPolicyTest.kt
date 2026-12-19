package com.socrates.android.ui

import org.junit.Assert.*
import org.junit.Test

class AndroidDisplayPolicyTest {
    @Test fun shareIsVisibleTextOnly() {
        val result = VisibleChatText.share(sequenceOf(
            "system" to "PRIVATE_SYSTEM",
            "user" to "总结\n\n<资料 name=\"notes\">\nPRIVATE_ATTACHMENT\n</资料>",
            "assistant" to "结果",
        ))
        assertEquals("我\n总结\n\nSocrates\n结果", result)
    }

    @Test fun assistantShareOmitsInternalProtocolSentinels() {
        val result = VisibleChatText.share(sequenceOf("assistant" to "回答\n::browser-complete{title=\"查看了页面\"}\n继续"))
        assertEquals("Socrates\n回答\n继续", result)
    }

    @Test fun tooLongReturnsNoPartialShare() {
        val room = VisibleChatText.MAX_SHARE_CHARS - "我\n".length
        assertEquals(VisibleChatText.MAX_SHARE_CHARS, VisibleChatText.share(sequenceOf("user" to "中".repeat(room)))!!.length)
        assertNull(VisibleChatText.share(sequenceOf("user" to "中".repeat(room + 1))))
    }

    @Test fun streamCanKeepPaintedPrefixThroughFinalButNeverThroughReplacement() {
        val initial = MarkdownRenderRevision("第一段", true)
        val appended = initial.next("第一段\n第二段", true)
        val final = appended.next(appended.source, false)
        assertTrue(appended.accepts(initial)); assertTrue(final.accepts(appended))
        assertFalse(final.next("完全替换", true).accepts(appended))
        assertFalse(final.next("第一", false).accepts(appended))
        assertFalse(final.next(final.source + "另一轮", true).accepts(final))
    }
}
