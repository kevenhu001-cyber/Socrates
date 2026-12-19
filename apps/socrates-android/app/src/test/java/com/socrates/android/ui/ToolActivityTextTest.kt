package com.socrates.android.ui

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class ToolActivityTextTest {
    @Test fun structuredObjectUsesReadableKeysWithoutJsonBraces() {
        val value = JSONObject()
            .put("query", "Socrates UI")
            .put("url", "https://example.com")
            .put("durationMs", 230)
        val result = ToolActivityText.structured(value)
        assertEquals("查询：Socrates UI\n网址：https://example.com\n耗时（毫秒）：230", result)
        assertFalse(result.contains("{"))
        assertFalse(result.contains("}"))
    }

    @Test fun nestedArraysAreBoundedAndIndented() {
        val rows = JSONArray()
        repeat(8) { rows.put(JSONObject().put("title", "结果 $it")) }
        val result = ToolActivityText.structured(JSONObject().put("results", rows))
        assertEquals("结果：\n  -\n    标题：结果 0", result.lines().take(3).joinToString("\n"))
        org.junit.Assert.assertTrue(result.contains("… 还有 2 项"))
    }

    @Test fun scalarCompactsWhitespace() {
        assertEquals("hello world", ToolActivityText.scalar(" hello\n\tworld "))
    }

    @Test fun activitySourcesUseSafeHttpLinksAndDeduplicatePages() {
        val rows = JSONArray()
            .put(JSONObject().put("title", "Example").put("url", "https://www.example.com/a"))
            .put(JSONObject().put("title", "Duplicate").put("url", "https://www.example.com/a"))
            .put(JSONObject().put("title", "Unsafe").put("url", "javascript:alert(1)"))
        val sources = toolActivitySources(JSONObject().put("results", rows))
        assertEquals(1, sources.size)
        assertEquals("Example", sources[0].first)
        assertEquals("example.com", sources[0].second.host)
    }
    @Test fun protocolSentinelsAreRemovedFromHumanReadablePayloads() {
        val result = ToolActivityText.scalar("前缀 ::browser-complete{title=\"查看了页面\"}")
        assertEquals("前缀", result)
        assertFalse(result.contains("::browser"))
    }

    @Test fun compactOutputSkipsWebFetchPaginationMetadata() {
        val raw = "[title: Example]\n[url: https://example.com]\n[range: 0-100 of 200 available chars]\n[has_more: yes]\n\n正文摘录第一行\n第二行"
        assertEquals("正文摘录第一行\n第二行", compactToolOutputDisplay(raw))
    }

    @Test fun compactOutputKeepsOrdinaryTextWithBlankLines() {
        val raw = "第一段：不是元数据\n\n第二段"
        assertEquals(raw, compactToolOutputDisplay(raw))
    }
}
