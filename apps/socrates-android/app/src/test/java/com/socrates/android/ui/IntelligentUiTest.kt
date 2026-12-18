package com.socrates.android.ui

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class IntelligentUiTest {
    @Test
    fun committedRuntimeSurfacesAreIndexedByToolCall() {
        val nodes = JSONArray().put(JSONObject().put("id", "panel").put("type", "panel"))
        val surface = JSONObject()
            .put("toolCallId", "call-1")
            .put("phase", "committed")
            .put("nodes", nodes)
        val wire = JSONObject().put("turnRuntime", JSONObject().put("uiSurfaces", JSONArray().put(surface)))

        val indexed = intelligentUiSurfaceMap(wire)

        assertEquals(1, indexed.getValue("call-1").size)
        assertEquals("panel", indexed.getValue("call-1")[0].optString("type"))
    }

    @Test
    fun incompleteRuntimeSurfacesAreIgnored() {
        val surface = JSONObject()
            .put("toolCallId", "call-1")
            .put("phase", "failed")
            .put("nodes", JSONArray().put(JSONObject().put("id", "n")))
        val wire = JSONObject().put("turnRuntime", JSONObject().put("uiSurfaces", JSONArray().put(surface)))

        assertTrue(intelligentUiSurfaceMap(wire).isEmpty())
    }

    @Test
    fun persistedToolInputNodesAreRecovered() {
        val call = JSONObject().put("input", JSONObject().put("nodes", JSONArray().put(JSONObject().put("id", "text").put("type", "text"))))

        val nodes = intelligentUiInputNodes(call)

        assertEquals(listOf("text"), nodes.map { it.optString("id") })
    }
    @Test
    fun jsonLinesSurfaceSourceIsRecovered() {
        val source = """{"id":"panel","type":"panel"}
{"id":"metric","type":"metric","parent":"panel","label":"Score","value":3}"""

        val document = parseIntelligentUiDocument(source)

        assertEquals(2, document?.optJSONArray("nodes")?.length())
    }

    @Test
    fun patchDefaultsMergeWithoutResettingExistingControlState() {
        val nodes = listOf(
            JSONObject().put("id", "root").put("type", "panel"),
            JSONObject().put("id", "level").put("type", "slider").put("parent", "root").put("bind", "level").put("value", 10),
        )
        val document = JSONObject().put("nodes", JSONArray(nodes))
        val defaults = intelligentUiDefaults(document, nodes)
        val state = defaults.toMutableMap()
        state["level"] = 7.5

        mergeMissingIntelligentUiState(state, defaults + mapOf("added" to true))

        assertEquals(7.5, state["level"])
        assertEquals(true, state["added"])
    }

    @Test
    fun resetRestoresDefaultsAndRemovesPatchOnlyState() {
        val defaults = mapOf<String, Any?>("level" to 1.0, "mode" to "standard")
        val state = mutableMapOf<String, Any?>("level" to 2.0, "mode" to "advanced", "extra" to true)

        resetIntelligentUiState(state, defaults)

        assertEquals(1.0, state["level"])
        assertEquals("standard", state["mode"])
        assertTrue(!state.containsKey("extra"))
    }

    @Test
    fun widgetDetailsDescribeOnlyChangedControlsWithReadableLabels() {
        val options = JSONArray()
            .put(JSONObject().put("value", "standard").put("label", "标准"))
            .put(JSONObject().put("value", "advanced").put("label", "高级"))
        val nodes = listOf(
            JSONObject().put("id", "choice").put("type", "choice").put("label", "难度").put("bind", "difficulty").put("value", "standard").put("options", options),
            JSONObject().put("id", "slider").put("type", "slider").put("label", " scale ").put("bind", "scale").put("value", 0),
        )
        val defaults = intelligentUiDefaults(JSONObject().put("nodes", JSONArray(nodes)), nodes)
        val state = defaults.toMutableMap()

        state["difficulty"] = "advanced"
        state["scale"] = 0.0

        assertEquals("难度: 高级", intelligentUiWidgetDetails(nodes, state, defaults))
    }

    @Test
    fun widgetContextInstructionIsHiddenJustInTimeAndBounded() {
        AndroidWidgetContext.clear()
        try {
            AndroidWidgetContext.publish("one", "RLC comparison", "Quality factor Q: 10 → 7.5")
            val instruction = AndroidWidgetContext.instruction()
            assertTrue(instruction.contains("[Live interactive UI state]"))
            assertTrue(instruction.contains("RLC comparison"))
            assertTrue(instruction.contains("Quality factor Q: 10 → 7.5"))
            assertTrue(turnSystemPrompt("基础指令")!!.startsWith("基础指令\n\n[Live interactive UI state]"))

            AndroidWidgetContext.publish("one", "RLC comparison", "")
            assertEquals("", AndroidWidgetContext.instruction())
        } finally {
            AndroidWidgetContext.clear()
        }
    }
}
