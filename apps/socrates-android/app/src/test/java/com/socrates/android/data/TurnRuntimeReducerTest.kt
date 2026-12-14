package com.socrates.android.data

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class TurnRuntimeReducerTest {
    private fun event(seq: Int, type: String, body: (JSONObject.() -> Unit)? = null): JSONObject =
        JSONObject().put("version", 1).put("turnId", "turn-1").put("seq", seq).put("at", 1000 + seq).put("type", type).apply { body?.invoke(this) }

    @Test fun activityUpsertsAreOrderedAndExposePublicReasoningMetadata() {
        var runtime = TurnRuntimeReducer.reduce(null, event(1, "activity.upsert") {
            put("activity", JSONObject().put("id", "reasoning-1").put("kind", "reasoning").put("phase", "running").put("startedAt", 1000))
        })
        runtime = TurnRuntimeReducer.reduce(runtime, event(2, "activity.upsert") {
            put("activity", JSONObject().put("id", "reasoning-1").put("kind", "reasoning").put("phase", "done").put("startedAt", 1000).put("endedAt", 2600))
        })
        runtime = TurnRuntimeReducer.reduce(runtime, event(3, "activity.upsert") {
            put("activity", JSONObject().put("id", "summary-1").put("kind", "reasoning_summary").put("phase", "done").put("startedAt", 2600).put("endedAt", 2600).put("text", "公开摘要"))
        })
        val activities = runtime!!.getJSONArray("activities")
        assertEquals(2, activities.length())
        assertEquals("公开摘要", publicReasoningSummary(JSONObject().put("turnRuntime", runtime)))
        assertEquals(1600L, publicReasoningDurationMs(JSONObject().put("turnRuntime", runtime)))

        val stale = TurnRuntimeReducer.reduce(runtime, event(2, "activity.upsert") {
            put("activity", JSONObject().put("id", "stale").put("kind", "waiting").put("phase", "running").put("startedAt", 1))
        })
        assertTrue(stale === runtime)
    }

    @Test fun intelligentUiSurfaceLifecycleIsRetainedInToolWire() {
        var runtime = TurnRuntimeReducer.reduce(null, event(1, "ui.begin") {
            put("surfaceId", "surface-1").put("toolCallId", "tool-1").put("textOffset", 0)
        })
        runtime = TurnRuntimeReducer.reduce(runtime, event(2, "ui.add") {
            put("surfaceId", "surface-1").put("node", JSONObject().put("id", "title").put("type", "text").put("text", "你好"))
        })
        val nodes = runtime!!.getJSONArray("uiSurfaces").getJSONObject(0).getJSONArray("nodes")
        runtime = TurnRuntimeReducer.reduce(runtime, event(3, "ui.commit") {
            put("surfaceId", "surface-1").put("nodes", nodes)
        })
        val tools = ToolHistory()
        tools.accept(ChatActivity("turn_runtime_snapshot", runtime!!))
        val wire = tools.snapshot()
        val surface = wire.getJSONObject("turnRuntime").getJSONArray("uiSurfaces").getJSONObject(0)
        assertEquals("committed", surface.getString("phase"))
        assertEquals("title", surface.getJSONArray("nodes").getJSONObject(0).getString("id"))
    }

    @Test fun terminalFrameSettlesRunningActivitiesAndAbortsStreamingSurfaces() {
        var runtime = TurnRuntimeReducer.reduce(null, event(1, "activity.upsert") {
            put("activity", JSONObject().put("id", "reasoning-1").put("kind", "reasoning").put("phase", "running").put("startedAt", 1000))
        })
        runtime = TurnRuntimeReducer.reduce(runtime, event(2, "ui.begin") {
            put("surfaceId", "surface-1").put("toolCallId", "tool-1").put("textOffset", 0)
        })
        runtime = TurnRuntimeReducer.reduce(runtime, event(3, "turn.done") { put("phase", "done").put("durationMs", 1800) })
        assertEquals("done", runtime!!.getString("lifecycle"))
        assertEquals("done", runtime.getJSONArray("activities").getJSONObject(0).getString("phase"))
        assertEquals("aborted", runtime.getJSONArray("uiSurfaces").getJSONObject(0).getString("phase"))
    }
}
