package com.socrates.android.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class InternalProtocolMarkupTest {
    @Test fun browserCompletionBecomesStructuredActivityNotProse() {
        val source = "::browser-complete{title=\"查看了 Socrates 登录界面\"}"
        val event = InternalProtocolMarkup.events(source).single()
        assertEquals("browser-complete", event.name)
        assertEquals("查看了 Socrates 登录界面", event.label)
        assertEquals("", InternalProtocolMarkup.sanitize(source))
        assertFalse(InternalProtocolMarkup.sanitize(source).contains("title="))
    }

    @Test fun inlineStructuredMarkerDoesNotLeakMachineSyntax() {
        val result = InternalProtocolMarkup.sanitize("先查看页面。::browser-complete{title=\"Example\"}\n然后回答。")
        assertEquals("先查看页面。\n然后回答。", result)
    }

    @Test fun searchAndFileMarkersUseNativeChineseActivityLabels() {
        assertEquals("完成网页检索 · Socrates UI", InternalProtocolMarkup.events("::search-complete{query=\"Socrates UI\"}").single().label)
        assertEquals("读取文件 · app/src/main.kt", InternalProtocolMarkup.events("::file-read{path=\"app/src/main.kt\"}").single().label)
    }

    @Test fun markdownControlCharactersInTitlesStayLiteralInNativeRows() {
        val event = InternalProtocolMarkup.events("::browser-complete{title=\"a *b* [c]\"}").single()
        assertEquals("查看了页面 · a *b* [c]", event.label)
    }

    @Test fun incompleteStreamingPayloadIsHiddenFromText() {
        val source = "正文\n::browser-complete{title=\"正在"
        assertEquals("正文\n", InternalProtocolMarkup.sanitize(source, streaming = true))
        assertEquals("正在处理后台操作", InternalProtocolMarkup.events(source, streaming = true).single().label)
    }

    @Test fun bareControlSentinelAtLineStartIsSanitized() {
        assertEquals("", InternalProtocolMarkup.sanitize("::browser-complete"))
        assertEquals("查看了页面", InternalProtocolMarkup.events("::browser-complete").single().label)
    }

    @Test fun ordinaryDoubleColonTextIsUnchanged() {
        val source = "IPv6 地址 ::1 和比例 2::1 保持原样"
        assertEquals(source, InternalProtocolMarkup.sanitize(source))
    }

    @Test fun cppInitializerIsNotMistakenForAControlMarker() {
        val source = "```cpp\nstd::string{\"hello\"}\n```"
        assertEquals(emptyList<InternalProtocolMarkup.Event>(), InternalProtocolMarkup.events(source))
        assertEquals(source, InternalProtocolMarkup.sanitize(source))
    }

    @Test fun bareMarkerDoesNotConsumeFollowingAnswerText() {
        val source = "::browser-complete 然后继续回答。"
        assertEquals("然后继续回答。", InternalProtocolMarkup.sanitize(source))
        assertEquals("然后继续回答。", InternalProtocolMarkup.sanitize(source, streaming = true))
    }

    @Test fun escapedQuotesDoNotEndPayloadEarly() {
        val event = InternalProtocolMarkup.events("::browser-complete{title=\"a \\\"quoted\\\" page\"}").single()
        assertEquals("查看了页面 · a \"quoted\" page", event.label)
    }

    @Test fun malformedSettledPayloadDoesNotSwallowFollowingAnswer() {
        val result = InternalProtocolMarkup.sanitize("::browser-complete{title=\"broken\n仍然可见的回答。")
        assertEquals("仍然可见的回答。", result)
        assertEquals("后台操作已更新", InternalProtocolMarkup.events("::browser-complete{title=\"broken\n仍然可见的回答。").single().label)
    }

    @Test fun underscoredNamesAndJsonStyleKeysAreRecognized() {
        val event = InternalProtocolMarkup.events("::web_search-complete{\"title\":\"Socrates\"}").single()
        assertEquals("完成网页检索 · Socrates", event.label)
    }
}
