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
}
