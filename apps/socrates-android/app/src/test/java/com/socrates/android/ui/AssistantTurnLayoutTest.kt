package com.socrates.android.ui

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test

class AssistantTurnLayoutTest {
    @Test fun sortsToolsByOffsetAndPreservesTextBetweenThem() {
        val wire = JSONObject().put("toolCalls", JSONArray()
            .put(JSONObject().put("id", "b").put("name", "second").put("textOffset", 7))
            .put(JSONObject().put("id", "a").put("name", "first").put("textOffset", 2)))
        val rows = AssistantTurnLayout.build("one two", wire)
        assertEquals(4, rows.size)
        assertEquals("on", (rows[0] as AssistantTurnSegment.Text).value)
        assertEquals("first", (rows[1] as AssistantTurnSegment.Tool).call.optString("name"))
        assertEquals("e two", (rows[2] as AssistantTurnSegment.Text).value)
        assertEquals("second", (rows[3] as AssistantTurnSegment.Tool).call.optString("name"))
    }

    @Test fun appendsLegacyRowsWithoutValidOffsetsAfterAnswer() {
        val wire = JSONObject().put("toolCalls", JSONArray().put(JSONObject().put("id", "legacy").put("name", "lookup")))
        val rows = AssistantTurnLayout.build("answer", wire)
        assertEquals(2, rows.size)
        assertEquals("answer", (rows[0] as AssistantTurnSegment.Text).value)
        assertEquals("legacy", (rows[1] as AssistantTurnSegment.Tool).call.optString("id"))
    }

    @Test fun onlyLastTextAfterPositionedToolCanGrow() {
        val wire = JSONObject().put("toolCalls", JSONArray().put(JSONObject()
            .put("id", "t").put("name", "lookup").put("textOffset", 3)))
        val rows = AssistantTurnLayout.build("one two", wire)
        assertEquals(listOf(false, false, true), rows.indices.map { AssistantTurnLayout.isLiveTextTail(rows, it, true) })
    }

    @Test fun textBeforeTrailingToolIsNotTreatedAsGrowing() {
        val wire = JSONObject().put("toolCalls", JSONArray().put(JSONObject()
            .put("id", "t").put("name", "lookup").put("textOffset", 6)))
        val rows = AssistantTurnLayout.build("answer", wire)
        assertEquals(listOf(false, false), rows.indices.map { AssistantTurnLayout.isLiveTextTail(rows, it, true) })
    }

    @Test fun unknownAndInvalidToolOffsetsConservativelyDisablePreview() {
        listOf(null, -1, 100).forEach { offset ->
            val call = JSONObject().put("id", "t").put("name", "lookup")
            if (offset != null) call.put("textOffset", offset)
            val rows = AssistantTurnLayout.build("answer", JSONObject().put("toolCalls", JSONArray().put(call)))
            assertEquals(listOf(false, false), rows.indices.map { AssistantTurnLayout.isLiveTextTail(rows, it, true) })
        }
    }

    @Test fun adjacentSameKindWebCallsCollapseIntoOneRun() {
        val wire = JSONObject().put("toolCalls", JSONArray()
            .put(JSONObject().put("id", "s1").put("name", "web_search").put("textOffset", 0))
            .put(JSONObject().put("id", "s2").put("name", "arxiv_search").put("textOffset", 0))
            .put(JSONObject().put("id", "c1").put("name", "code_interpreter").put("textOffset", 0)))
        val rows = AssistantTurnLayout.build("answer", wire)
        assertEquals(3, rows.size)
        val group = rows[0] as AssistantTurnSegment.ToolGroup
        assertEquals("search", group.kind)
        assertEquals(listOf("s1", "s2"), group.calls.map { it.optString("id") })
        assertEquals("c1", (rows[1] as AssistantTurnSegment.Tool).call.optString("id"))
    }

    @Test fun differentWebKindsAndVisibleTextKeepRunsSeparate() {
        val wire = JSONObject().put("toolCalls", JSONArray()
            .put(JSONObject().put("id", "s1").put("name", "web_search").put("textOffset", 0))
            .put(JSONObject().put("id", "r1").put("name", "web_fetch").put("textOffset", 0))
            .put(JSONObject().put("id", "s2").put("name", "web_search").put("textOffset", 4)))
        val rows = AssistantTurnLayout.build("answer", wire)
        assertEquals("s1", (rows[0] as AssistantTurnSegment.Tool).call.optString("id"))
        assertEquals("r1", (rows[1] as AssistantTurnSegment.Tool).call.optString("id"))
        assertEquals("s2", (rows[3] as AssistantTurnSegment.Tool).call.optString("id"))
    }

    @Test fun legacyProtocolMarkerBecomesNativeActivitySegmentInsteadOfProse() {
        val rows = AssistantTurnLayout.build("前面\n::browser-complete{title=\"查看了 Socrates 登录界面\"}\n后面", null)
        assertEquals(3, rows.size)
        assertEquals("前面\n", (rows[0] as AssistantTurnSegment.Text).value)
        val activity = rows[1] as AssistantTurnSegment.LegacyActivity
        assertEquals("browser-complete", activity.name)
        assertEquals("查看了 Socrates 登录界面", activity.label)
        assertEquals("后面", (rows[2] as AssistantTurnSegment.Text).value)
    }

    @Test fun stoppedAndEmptyTurnsHaveNoLiveTail() {
        val rows = AssistantTurnLayout.build("answer", null)
        assertEquals(true, AssistantTurnLayout.isLiveTextTail(rows, 0, true))
        assertEquals(false, AssistantTurnLayout.isLiveTextTail(rows, 0, false))
        assertEquals(false, AssistantTurnLayout.isLiveTextTail(rows, -1, true))
        assertEquals(false, AssistantTurnLayout.isLiveTextTail(rows, 1, true))
        assertEquals(false, AssistantTurnLayout.isLiveTextTail(emptyList(), -1, true))
    }
    @Test fun activityCountsOnlyRecordedSuccessfulCalls() {
        val completed = JSONObject().put("status", "running").put("progressPhase", "completed")
        val failed = JSONObject().put("status", "completed").put("isError", true)
        val pending = JSONObject().put("status", "running").put("approval", JSONObject().put("status", "pending"))
        val stopped = JSONObject().put("progressPhase", "cancelled")
        val unknown = JSONObject()
        assertEquals("completed", toolActivityPhase(completed))
        assertEquals("failed", toolActivityPhase(failed))
        assertEquals("awaiting_approval", toolActivityPhase(pending))
        assertEquals("stopped", toolActivityPhase(stopped))
        assertEquals("unknown", toolActivityPhase(unknown))
        assertEquals("running", toolActivityPhase(JSONObject().put("status", "running")))
        val wire = JSONObject().put("toolCalls", JSONArray().put(completed).put(failed).put(pending).put(stopped).put(unknown))
        assertEquals(1, completedToolCount(wire))
        assertEquals(0, completedToolCount(null))
    }
}
