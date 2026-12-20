package com.socrates.android.data

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class HomeStarterSuggestionsTest {
    @Test fun exactlyThreeDistinctServerPromptsSurviveInOrder() {
        val payload = JSONObject("""{"suggestions":[
            {"id":"a","prompt":"  继续比较   黎曼积分和勒贝格积分  ","icon":"spark"},
            {"id":"b","prompt":"根据上次内容给我出一道题","icon":"history"},
            {"id":"c","prompt":"把今天的物理笔记整理成复习计划","icon":"target"}
        ]}""".trimIndent())
        assertEquals(listOf("继续比较 黎曼积分和勒贝格积分", "根据上次内容给我出一道题", "把今天的物理笔记整理成复习计划"), HomeStarterSuggestions.parse(payload))
    }

    @Test fun incompleteDuplicateOrMalformedModelOutputStaysHidden() {
        listOf(
            """{"suggestions":[]}""",
            """{"suggestions":[{"prompt":"一"},{"prompt":"二"}]}""",
            """{"suggestions":[{"prompt":"同一个"},{"prompt":"同一个"},{"prompt":"不同"}]}""",
            """{"suggestions":[{"prompt":"有效问题一"},{"prompt":7},{"prompt":"有效问题三"}]}""",
            """{"suggestions":[{"prompt":"有效问题一"},{"prompt":"```code```"},{"prompt":"有效问题三"}]}""",
        ).forEach { raw -> assertTrue(raw, HomeStarterSuggestions.parse(JSONObject(raw)).isEmpty()) }
    }
}
