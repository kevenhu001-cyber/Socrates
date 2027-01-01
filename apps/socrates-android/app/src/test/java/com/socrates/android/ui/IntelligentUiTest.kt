package com.socrates.android.ui

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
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
    fun checkedToggleIsItsImplicitDefault() {
        val nodes = listOf(
            JSONObject().put("id", "toggle").put("type", "toggle").put("bind", "enabled").put("checked", true),
        )

        val defaults = intelligentUiDefaults(JSONObject(), nodes)
        val state = defaults.toMutableMap()

        assertEquals(true, defaults["enabled"])
        assertTrue(!intelligentUiHasChanges(nodes, state, defaults))
    }

    @Test
    fun nonFiniteChartPointsRetainTheirCategoriesAsGaps() {
        val points = JSONArray()
            .put(JSONObject().put("label", "甲").put("value", 1))
            .put(JSONObject().put("label", "乙").put("value", "NaN"))
            .put(JSONObject().put("label", "丙").put("value", 3))

        val payload = intelligentUiPointPayload(points, emptyMap())

        assertEquals(listOf("甲", "乙", "丙"), (0 until payload.getJSONArray("categories").length()).map { payload.getJSONArray("categories").getString(it) })
        val data = payload.getJSONArray("series").getJSONObject(0).getJSONArray("data")
        assertEquals(1.0, data.getDouble(0), 0.0)
        assertEquals(JSONObject.NULL, data.opt(1))
        assertEquals(3.0, data.getDouble(2), 0.0)
    }

    @Test
    fun missingChartValuesRemainDistinctFromZero() {
        val points = JSONArray()
            .put(JSONObject().put("label", "甲").put("value", JSONObject.NULL))
            .put(JSONObject().put("label", "乙"))
            .put(JSONObject().put("label", "丙").put("value", 0))

        val payload = intelligentUiPointPayload(points, emptyMap())

        assertEquals(listOf("甲", "乙", "丙"), (0 until payload.getJSONArray("categories").length()).map { payload.getJSONArray("categories").getString(it) })
        val data = payload.getJSONArray("series").getJSONObject(0).getJSONArray("data")
        assertEquals(JSONObject.NULL, data.opt(0))
        assertEquals(JSONObject.NULL, data.opt(1))
        assertEquals(0.0, data.getDouble(2), 0.0)
    }

    @Test
    fun mirroredTogglesUseTheFirstImplicitDefaultAsTheirSharedBaseline() {
        val nodes = listOf(
            JSONObject().put("id", "first").put("type", "toggle").put("bind", "enabled").put("checked", false),
            JSONObject().put("id", "second").put("type", "toggle").put("bind", "enabled").put("checked", true),
        )
        val defaults = intelligentUiDefaults(JSONObject(), nodes)
        val state = defaults.toMutableMap()

        assertEquals(false, state["enabled"])
        assertTrue(!intelligentUiHasChanges(nodes, state, defaults))
        assertTrue(intelligentUiWidgetDetails(nodes, state, defaults).isEmpty())
    }

    @Test
    fun untouchedSliderFollowsLiveMinimumUntilUserOverridesIt() {
        val dynamicMinimum = JSONObject().put("op", "if").put("args", JSONArray()
            .put(JSONObject().put("op", "eq").put("args", JSONArray().put(JSONObject().put("state", "mode")).put("advanced")))
            .put(10)
            .put(0))
        val nodes = listOf(
            JSONObject().put("id", "mode").put("type", "choice").put("bind", "mode").put("value", "standard"),
            JSONObject().put("id", "gain").put("type", "slider").put("bind", "gain").put("min", dynamicMinimum).put("max", 20),
        )
        val defaults = intelligentUiDefaults(JSONObject(), nodes)
        val state = IntelligentUiRuntimeState(nodes, defaults.implicitKeys, defaults).apply {
            putAll(defaults)
            syncImplicitDefaults()
        }

        assertEquals(0.0, (state["gain"] as Number).toDouble(), 0.0001)
        assertTrue(!intelligentUiHasChanges(nodes, state, defaults))

        setIntelligentUiBoundValue(state, "mode", "advanced")

        assertEquals(10.0, (state["gain"] as Number).toDouble(), 0.0001)
        assertTrue(!intelligentUiWidgetDetails(nodes, state, defaults).contains("gain"))

        setIntelligentUiBoundValue(state, "gain", 12.0)
        assertTrue(intelligentUiWidgetDetails(nodes, state, defaults).contains("gain"))

        resetIntelligentUiState(state, defaults)
        assertEquals(0.0, (state["gain"] as Number).toDouble(), 0.0001)
        setIntelligentUiBoundValue(state, "mode", "advanced")
        assertEquals(10.0, (state["gain"] as Number).toDouble(), 0.0001)
    }



    @Test
    fun untouchedSliderFollowsAnIndependentMinimumSelectedByAConditionalBranch() {
        val dynamicMinimum = JSONObject().put("op", "if").put("args", JSONArray()
            .put(JSONObject().put("op", "eq").put("args", JSONArray().put(JSONObject().put("state", "mode")).put("advanced")))
            .put(10)
            .put(JSONObject().put("state", "gain")))
        val nodes = listOf(
            JSONObject().put("id", "mode").put("type", "choice").put("bind", "mode").put("value", "standard"),
            JSONObject().put("id", "gain").put("type", "slider").put("bind", "gain").put("min", dynamicMinimum).put("max", 20),
        )
        val defaults = intelligentUiDefaults(JSONObject(), nodes)
        val state = IntelligentUiRuntimeState(nodes, defaults.implicitKeys, defaults).apply {
            putAll(defaults)
            syncImplicitDefaults()
        }

        setIntelligentUiBoundValue(state, "mode", "advanced")

        assertEquals(10.0, (state["gain"] as Number).toDouble(), 0.0001)
        assertTrue(!intelligentUiWidgetDetails(nodes, state, defaults).contains("gain"))
    }

    @Test
    fun untouchedSliderFollowsDependentExplicitValueUntilUserOverridesIt() {
        val dependentValue = JSONObject().put("op", "if").put("args", JSONArray()
            .put(JSONObject().put("op", "eq").put("args", JSONArray().put(JSONObject().put("state", "mode")).put("advanced")))
            .put(8)
            .put(2))
        val nodes = listOf(
            JSONObject().put("id", "mode").put("type", "choice").put("bind", "mode").put("value", "standard"),
            JSONObject().put("id", "gain").put("type", "slider").put("bind", "gain").put("min", 0).put("max", 20).put("value", dependentValue),
        )
        val defaults = intelligentUiDefaults(JSONObject(), nodes)
        val state = IntelligentUiRuntimeState(nodes, defaults.implicitKeys, defaults).apply {
            putAll(defaults)
            syncImplicitDefaults()
        }

        assertEquals(2.0, (state["gain"] as Number).toDouble(), 0.0001)
        setIntelligentUiBoundValue(state, "mode", "advanced")
        assertEquals(8.0, (state["gain"] as Number).toDouble(), 0.0001)
        assertTrue(!intelligentUiWidgetDetails(nodes, state, defaults).contains("gain"))

        setIntelligentUiBoundValue(state, "gain", 10.0)
        setIntelligentUiBoundValue(state, "mode", "standard")
        assertEquals(10.0, (state["gain"] as Number).toDouble(), 0.0001)
    }

    @Test
    fun toggleReturnsToCheckedFallbackWhenDependentDefaultBecomesNull() {
        val dependentValue = JSONObject().put("op", "if").put("args", JSONArray()
            .put(JSONObject().put("op", "eq").put("args", JSONArray().put(JSONObject().put("state", "mode")).put("advanced")))
            .put(true)
            .put(JSONObject.NULL))
        val nodes = listOf(
            JSONObject().put("id", "mode").put("type", "choice").put("bind", "mode").put("value", "standard"),
            JSONObject().put("id", "enabled").put("type", "toggle").put("bind", "enabled").put("checked", false).put("value", dependentValue),
        )
        val defaults = intelligentUiDefaults(JSONObject(), nodes)
        val state = IntelligentUiRuntimeState(nodes, defaults.implicitKeys, defaults).apply {
            putAll(defaults)
            syncImplicitDefaults()
        }

        assertEquals(false, state["enabled"])
        setIntelligentUiBoundValue(state, "mode", "advanced")
        assertEquals(true, state["enabled"])
        setIntelligentUiBoundValue(state, "mode", "standard")
        assertEquals(false, state["enabled"])
    }

    @Test
    fun truthyAndWrappedConditionalBranchesDoNotFreezeLiveSliderDefaults() {
        fun conditionalMinimum(wrapped: Boolean): JSONObject {
            val args = JSONArray()
                .put(JSONObject().put("state", "mode"))
                .put(10)
                .put(JSONObject().put("state", "gain"))
            return JSONObject().put("op", "if").put("args", if (wrapped) JSONObject().put("item", args) else args)
        }
        listOf(false, true).forEach { wrapped ->
            val nodes = listOf(
                JSONObject().put("id", "mode").put("type", "choice").put("bind", "mode").put("value", ""),
                JSONObject().put("id", "gain").put("type", "slider").put("bind", "gain").put("min", conditionalMinimum(wrapped)).put("max", 20),
            )
            val defaults = intelligentUiDefaults(JSONObject(), nodes)
            val state = IntelligentUiRuntimeState(nodes, defaults.implicitKeys, defaults).apply {
                putAll(defaults)
                syncImplicitDefaults()
            }

            setIntelligentUiBoundValue(state, "mode", "advanced")

            assertEquals(10.0, (state["gain"] as Number).toDouble(), 0.0001)
        }
    }

    @Test
    fun explicitControlEditsSurvivePatchesThatRemoveTheExplicitDefault() {
        fun slider(explicitValue: Any?): JSONObject {
            val node = JSONObject().put("id", "gain").put("type", "slider").put("bind", "gain").put("min", 0).put("max", 20)
            if (explicitValue != null) node.put("value", explicitValue)
            return node
        }
        val initialNodes = listOf(slider(2))
        val initialDefaults = intelligentUiDefaults(JSONObject(), initialNodes)
        val state = IntelligentUiRuntimeState(initialNodes, initialDefaults.implicitKeys, initialDefaults).apply {
            putAll(initialDefaults)
            syncImplicitDefaults()
        }

        setIntelligentUiBoundValue(state, "gain", 5.0)

        val patchedNodes = listOf(slider(null))
        val patchedDefaults = intelligentUiDefaults(JSONObject(), patchedNodes)
        state.updateContract(patchedNodes, patchedDefaults.implicitKeys, patchedDefaults)
        mergeMissingIntelligentUiState(state, patchedDefaults)
        state.syncImplicitDefaults()

        assertEquals(5.0, (state["gain"] as Number).toDouble(), 0.0001)
    }



    @Test
    fun returningAnExplicitControlToDefaultLetsLaterImplicitDefaultsMoveAgain() {
        fun slider(explicitValue: Any?): JSONObject {
            val node = JSONObject().put("id", "gain").put("type", "slider").put("bind", "gain").put("min", 0).put("max", 20)
            if (explicitValue != null) node.put("value", explicitValue)
            return node
        }
        val initialNodes = listOf(slider(2))
        val initialDefaults = intelligentUiDefaults(JSONObject(), initialNodes)
        val state = IntelligentUiRuntimeState(initialNodes, initialDefaults.implicitKeys, initialDefaults).apply {
            putAll(initialDefaults)
            syncImplicitDefaults()
        }

        setIntelligentUiBoundValue(state, "gain", 5.0)
        setIntelligentUiBoundValue(state, "gain", 2.0)

        val patchedNodes = listOf(slider(null))
        val patchedDefaults = intelligentUiDefaults(JSONObject(), patchedNodes)
        state.updateContract(patchedNodes, patchedDefaults.implicitKeys, patchedDefaults)
        mergeMissingIntelligentUiState(state, patchedDefaults)
        state.syncImplicitDefaults()

        assertEquals(0.0, (state["gain"] as Number).toDouble(), 0.0001)
    }

    @Test
    fun selfReferentialStepsCurrentDoesNotTurnSelectionsIntoDefaults() {
        val nodes = listOf(
            JSONObject().put("id", "steps").put("type", "steps").put("bind", "step").put("label", "步骤")
                .put("current", JSONObject().put("state", "step")),
        )
        val defaults = intelligentUiDefaults(JSONObject(), nodes)
        val state = IntelligentUiRuntimeState(nodes, defaults.implicitKeys, defaults).apply {
            putAll(defaults)
            syncImplicitDefaults()
        }

        setIntelligentUiBoundValue(state, "step", 2.0)

        assertTrue(intelligentUiHasChanges(nodes, state, defaults))
        assertTrue(intelligentUiWidgetDetails(nodes, state, defaults).contains("步骤"))
    }


    @Test
    fun untouchedStepsDoNotBecomeEditsWhenAPatchMakesCurrentSelfReferential() {
        fun steps(current: Any?) = JSONObject().put("id", "steps").put("type", "steps").put("bind", "step").put("label", "步骤")
            .put("current", current)
        val initialNodes = listOf(steps(2))
        val initialDefaults = intelligentUiDefaults(JSONObject(), initialNodes)
        val state = IntelligentUiRuntimeState(initialNodes, initialDefaults.implicitKeys, initialDefaults).apply {
            putAll(initialDefaults)
            syncImplicitDefaults()
        }
        val patchedNodes = listOf(steps(JSONObject().put("state", "step")))
        val patchedDefaults = intelligentUiDefaults(JSONObject(), patchedNodes)

        state.updateContract(patchedNodes, patchedDefaults.implicitKeys, patchedDefaults)
        mergeMissingIntelligentUiState(state, patchedDefaults)
        state.syncImplicitDefaults()

        assertEquals(2.0, (state["step"] as Number).toDouble(), 0.0001)
        assertTrue(!intelligentUiHasChanges(patchedNodes, state, patchedDefaults))

        setIntelligentUiBoundValue(state, "step", 3.0)
        assertTrue(intelligentUiHasChanges(patchedNodes, state, patchedDefaults))
    }



    @Test
    fun selfReferentialStepInteractionsUseTheRetainedAutomaticStepAsBaseline() {
        fun steps(current: Any?) = JSONObject().put("id", "steps").put("type", "steps").put("bind", "step").put("label", "步骤")
            .put("current", current)
        val initialNodes = listOf(steps(2))
        val initialDefaults = intelligentUiDefaults(JSONObject(), initialNodes)
        val state = IntelligentUiRuntimeState(initialNodes, initialDefaults.implicitKeys, initialDefaults).apply {
            putAll(initialDefaults)
            syncImplicitDefaults()
        }
        val patchedNodes = listOf(steps(JSONObject().put("state", "step")))
        val patchedDefaults = intelligentUiDefaults(JSONObject(), patchedNodes)
        state.updateContract(patchedNodes, patchedDefaults.implicitKeys, patchedDefaults)
        mergeMissingIntelligentUiState(state, patchedDefaults)
        state.syncImplicitDefaults()

        setIntelligentUiBoundValue(state, "step", 2.0)
        assertTrue(!intelligentUiHasChanges(patchedNodes, state, patchedDefaults))
        assertTrue(!state.touchedKeys.contains("step"))

        setIntelligentUiBoundValue(state, "step", 0.0)
        assertTrue(intelligentUiHasChanges(patchedNodes, state, patchedDefaults))
        assertTrue(state.touchedKeys.contains("step"))

        setIntelligentUiBoundValue(state, "step", 2.0)
        assertTrue(!intelligentUiHasChanges(patchedNodes, state, patchedDefaults))
        assertTrue(!state.touchedKeys.contains("step"))

        setIntelligentUiBoundValue(state, "step", 0.0)
        resetIntelligentUiState(state, patchedDefaults)
        assertEquals(2.0, (state["step"] as Number).toDouble(), 0.0001)
        assertTrue(!intelligentUiHasChanges(patchedNodes, state, patchedDefaults))
    }

    @Test
    fun floatRoundedDecimalSliderDefaultsAreNotReportedAsEdits() {
        val nodes = listOf(
            JSONObject().put("id", "gain").put("type", "slider").put("bind", "gain")
                .put("min", 0).put("max", 1).put("step", 0.1).put("value", 0.3),
        )
        val defaults = intelligentUiDefaults(JSONObject(), nodes)
        val state = IntelligentUiRuntimeState(nodes, defaults.implicitKeys, defaults).apply {
            putAll(defaults)
            syncImplicitDefaults()
        }
        val emittedBySlider = 0.3f.toDouble()

        setIntelligentUiBoundValue(state, "gain", emittedBySlider)

        assertTrue(emittedBySlider != 0.3)
        assertTrue(!intelligentUiHasChanges(nodes, state, defaults))
        assertTrue(!state.touchedKeys.contains("gain"))
    }


    @Test
    fun distinctNumericChoicesDoNotCollapseAtSliderPrecision() {
        val floatRounded = 0.3f.toDouble()
        val nodes = listOf(
            JSONObject().put("id", "mode").put("type", "choice").put("bind", "mode").put("label", "精度")
                .put("value", 0.3)
                .put("options", JSONArray()
                    .put(JSONObject().put("label", "标准").put("value", 0.3))
                    .put(JSONObject().put("label", "微调").put("value", floatRounded))),
        )
        val defaults = intelligentUiDefaults(JSONObject(), nodes)
        val state = IntelligentUiRuntimeState(nodes, defaults.implicitKeys, defaults).apply {
            putAll(defaults)
            syncImplicitDefaults()
        }

        assertTrue(0.3 != floatRounded)
        setIntelligentUiBoundValue(state, "mode", floatRounded)

        assertTrue(intelligentUiHasChanges(nodes, state, defaults))
        assertTrue(intelligentUiWidgetDetails(nodes, state, defaults).contains("精度"))
    }


    @Test
    fun unboundTabSelectionsArePublishedAsVisibleViewState() {
        val nodes = listOf(
            JSONObject().put("id", "views").put("type", "tabs").put("label", "表示")
                .put("tabs", JSONArray()
                    .put(JSONObject().put("id", "chart").put("label", "图表"))
                    .put(JSONObject().put("id", "table").put("label", "表格"))),
        )

        assertTrue(intelligentUiWidgetDetails(nodes, emptyMap(), emptyMap()).isEmpty())
        val details = intelligentUiWidgetDetails(nodes, emptyMap(), emptyMap(), mapOf("tab:views" to "table"))

        assertTrue(details.contains("表示"))
        assertTrue(details.contains("表格"))
    }


    @Test
    fun removedSelectedUnboundTabLeavesTheModelContext() {
        fun nodes(ids: List<String>) = listOf(
            JSONObject().put("id", "views").put("type", "tabs").put("label", "表示")
                .put("tabs", JSONArray().apply {
                    ids.forEach { id -> put(JSONObject().put("id", id).put("label", if (id == "table") "表格" else "图表")) }
                }),
        )

        val viewState = mapOf<String, Any?>("tab:views" to "table")
        assertTrue(intelligentUiWidgetDetails(nodes(listOf("chart", "table")), emptyMap(), emptyMap(), viewState).contains("表格"))
        assertTrue(intelligentUiWidgetDetails(nodes(listOf("chart")), emptyMap(), emptyMap(), viewState).isEmpty())
    }

    @Test
    fun hiddenNestedTabSelectionsLeaveTheModelContext() {
        fun tabs(id: String, parent: String?, tab: String?, label: String): JSONObject {
            val node = JSONObject().put("id", id).put("type", "tabs").put("label", label)
                .put("tabs", JSONArray()
                    .put(JSONObject().put("id", "overview").put("label", "概览"))
                    .put(JSONObject().put("id", "advanced").put("label", "高级")))
            if (parent != null) node.put("parent", parent)
            if (tab != null) node.put("tab", tab)
            return node
        }
        val nodes = listOf(
            tabs("outer", null, null, "外层"),
            tabs("inner", "outer", "advanced", "方式"),
        )
        val viewState = mutableMapOf<String, Any?>("tab:outer" to "overview", "tab:inner" to "advanced")

        assertTrue(!intelligentUiWidgetDetails(nodes, emptyMap(), emptyMap(), viewState).contains("方式"))

        viewState["tab:outer"] = "advanced"
        assertTrue(intelligentUiWidgetDetails(nodes, emptyMap(), emptyMap(), viewState).contains("方式"))
    }

    @Test
    fun unsafeStateKeysAreRejectedFromDefaults() {
        val document = JSONObject().put("state", JSONObject().put("__proto__", true).put("safe", 1))
        val nodes = listOf(
            JSONObject().put("id", "bad").put("type", "slider").put("bind", "constructor").put("value", 2),
            JSONObject().put("id", "good").put("type", "slider").put("bind", "level").put("value", 3),
        )

        val defaults = intelligentUiDefaults(document, nodes)

        assertTrue(!defaults.containsKey("__proto__"))
        assertTrue(!defaults.containsKey("constructor"))
        assertEquals(1, defaults["safe"])
        assertEquals(3, defaults["level"])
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
    fun visualizationPayloadStateReferencesResolveToScalarsAndPlaceholders() {
        val payload = JSONObject()
            .put("threshold", JSONObject().put("state", "level"))
            .put("expression", "sin(x*{level})")
            .put("nested", JSONObject().put("value", JSONObject().put("op", "mul").put("args", JSONArray().put(2).put(3))))

        val resolved = substituteExpressions(payload, mapOf<String, Any?>("level" to 4)) as JSONObject

        assertEquals(4, resolved.opt("threshold"))
        assertEquals("sin(x*4)", resolved.optString("expression"))
        assertEquals(6.0, (resolved.optJSONObject("nested")!!.opt("value") as Number).toDouble(), 0.0)
    }


    @Test
    fun implicitControlDefaultsAreNotReportedAsEdits() {
        val tabs = JSONArray().put(JSONObject().put("id", "overview").put("label", "概览"))
        val nodes = listOf(
            JSONObject().put("id", "toggle").put("type", "toggle").put("label", "开关").put("bind", "enabled"),
            JSONObject().put("id", "slider").put("type", "slider").put("label", "范围").put("bind", "scale").put("min", 2),
            JSONObject().put("id", "tabs").put("type", "tabs").put("bind", "tab").put("tabs", tabs),
        )

        val defaults = intelligentUiDefaults(JSONObject().put("nodes", JSONArray(nodes)), nodes)

        assertEquals(false, defaults["enabled"])
        assertEquals(2.0, (defaults["scale"] as Number).toDouble(), 0.0)
        assertEquals("overview", defaults["tab"])
        assertEquals("", intelligentUiWidgetDetails(nodes, defaults.toMutableMap(), defaults))
    }

    @Test
    fun nonFiniteExpressionResultsBecomeJsonNullInsideNestedPayloads() {
        val negativePower = JSONObject().put("op", "pow").put("args", JSONArray().put(-2).put(0.5))
        val payload = JSONObject().put("annotations", JSONArray().put(JSONObject().put("x", negativePower)))

        val resolved = substituteExpressions(payload, emptyMap()) as JSONObject

        assertEquals(JSONObject.NULL, resolved.optJSONArray("annotations")!!.optJSONObject(0)!!.opt("x"))
    }

    @Test
    fun intelligentUiTonesAreNormalizedToTheDocumentedEnum() {
        assertEquals("info", intelligentUiNormalizeTone(" INFO "))
        assertEquals("success", intelligentUiNormalizeTone("success"))
        assertEquals("neutral", intelligentUiNormalizeTone("purple"))
        assertEquals("neutral", intelligentUiNormalizeTone(JSONObject.NULL))
    }

    @Test
    fun declarativeExpressionsDoNotInventArithmeticOperands() {
        fun expression(op: String, vararg args: Any?) = JSONObject()
            .put("op", op)
            .put("args", JSONArray().apply { args.forEach { put(it) } })

        assertNull(intelligentUiResolveValueForTest(expression("sub", "invalid", 3), emptyMap()))
        assertNull(intelligentUiResolveValueForTest(expression("div", 6, "invalid"), emptyMap()))
        assertFalse(intelligentUiResolveValueForTest(expression("gt", "invalid", 0), emptyMap()) as Boolean)
        assertNull(intelligentUiResolveValueForTest(expression("mul", JSONObject.NULL, 5), emptyMap()))
        assertNull(intelligentUiResolveValueForTest(expression("add", "", 5), emptyMap()))
        assertNull(intelligentUiResolveValueForTest(expression("max", false, 5), emptyMap()))
        assertEquals(0.0, intelligentUiResolveValueForTest(expression("mul", 0, 5), emptyMap()))
        assertEquals(5.5, intelligentUiResolveValueForTest(expression("add", "2.5", 3), emptyMap()))
        assertNull(intelligentUiResolveValueForTest(expression("pow", -2, 0.5), emptyMap()))
        assertNull(intelligentUiResolveValueForTest(expression("mul", 1e308, 1e308), emptyMap()))
        assertEquals(13.0, (intelligentUiResolveValueForTest(expression("round", 12.5), emptyMap()) as Number).toDouble(), 0.0)
        assertEquals("yes", intelligentUiResolveValueForTest(expression("if", " ", "yes", "no"), emptyMap()))
        assertEquals(true, intelligentUiResolveValueForTest(expression("eq", 1, 1.0), emptyMap()))
        assertEquals(false, intelligentUiResolveValueForTest(expression("eq", 1, "1"), emptyMap()))
    }

    @Test
    fun undefinedNestedArithmeticRecoversWithTheSameChartCategory() {
        fun expression(op: String, vararg args: Any?) = JSONObject()
            .put("op", op).put("args", JSONArray().apply { args.forEach { put(it) } })
        val quotient = expression("div", 12, JSONObject().put("state", "q"))
        val value = expression("add", quotient, 3)
        val points = JSONArray().put(JSONObject().put("label", "computed").put("value", value))
            .put(JSONObject().put("label", "zero").put("value", 0))
        for ((q, expected) in listOf(0 to null, 1 to 15.0, 2 to 9.0, 0 to null)) {
            val state = mapOf<String, Any?>("q" to q)
            assertEquals(expected, intelligentUiResolveValueForTest(value, state))
            val payload = intelligentUiPointPayload(points, state)
            assertEquals("computed", payload.getJSONArray("categories").getString(0))
            val data = payload.getJSONArray("series").getJSONObject(0).getJSONArray("data")
            if (expected == null) assertEquals(JSONObject.NULL, data.opt(0))
            else assertEquals(expected, data.getDouble(0), 0.0)
            assertEquals(0.0, data.getDouble(1), 0.0)
        }
    }

    @Test
    fun scientificReadoutsDoNotSaturateFiniteMagnitudes() {
        val state = emptyMap<String, Any?>()
        assertEquals(6.62607015e-34, resolveText(6.62607015e-34, state).toDouble(), 0.0)
        assertEquals(1.602176634e-19, resolveText(1.602176634e-19, state).toDouble(), 0.0)
        for (value in listOf(1e20, -1e20, 1e308, Long.MAX_VALUE.toDouble(), Long.MIN_VALUE.toDouble())) {
            assertEquals(value, resolveText(value, state).toDouble(), 0.0)
        }
        assertEquals(1e20f, resolveText(1e20f, state).toFloat(), 0f)
        assertEquals("0", resolveText(0.0, state))
        assertEquals("12", resolveText(12.0, state))
        assertEquals("1.2300", resolveText("1.2300", state))
        assertEquals("", resolveText(Double.POSITIVE_INFINITY, state))
        assertEquals("", resolveText(Double.NaN, state))
    }

    @Test
    fun declarativeExpressionsRejectUnsafeStateKeysAndAcceptItemWrappedArgs() {
        val unsafe = intelligentUiResolveValueForTest(JSONObject().put("state", "constructor"), mapOf<String, Any?>("constructor" to "leak"))
        assertNull(unsafe)

        val wrapped = JSONObject().put("op", "add").put("args", JSONObject().put("item", JSONArray().put(2).put(3)))
        assertEquals(5.0, (intelligentUiResolveValueForTest(wrapped, emptyMap()) as Number).toDouble(), 0.0)
    }

    @Test
    fun nonFiniteNumbersInsideResolvedArraysRemainSerializable() {
        val negativePower = JSONObject().put("op", "pow").put("args", JSONArray().put(-2).put(0.5))
        val resolvedArray = intelligentUiResolveValueForTest(JSONArray().put(negativePower), emptyMap())
        val state = mutableMapOf<String, Any?>("points" to resolvedArray)
        val payload = JSONObject().put("series", JSONArray().put(JSONObject().put("state", "points")))

        val resolved = substituteExpressions(payload, state) as JSONObject
        val point = resolved.optJSONArray("series")!!.opt(0) as JSONArray

        assertEquals(JSONObject.NULL, point.opt(0))
        resolved.toString()
    }

    @Test
    fun toolBackedControlDefaultsResolveBeforeSelectionMatching() {
        val call = JSONObject()
            .put("id", "call-1")
            .put("output", JSONObject().put("difficulty", "advanced"))
        val nodes = listOf(
            JSONObject().put("id", "choice").put("type", "choice").put("bind", "difficulty")
                .put("value", JSONObject().put("tool", "call-1").put("path", "output.difficulty"))
                .put("options", JSONArray()
                    .put(JSONObject().put("value", "standard").put("label", "标准"))
                    .put(JSONObject().put("value", "advanced").put("label", "高级"))),
        )

        val defaults = intelligentUiDefaults(JSONObject(), nodes, listOf(call))

        assertEquals("advanced", defaults["difficulty"])
    }

    @Test
    fun declarativeExpressionsResolveBoundedToolReferences() {
        val call = JSONObject()
            .put("id", "call-1")
            .put("output", JSONObject()
                .put("answer", 42)
                .put("rows", JSONArray().put(JSONObject().put("name", "第一")).put(JSONObject().put("name", "第二"))))
        val state = IntelligentUiRuntimeState(emptyList(), emptySet(), emptyMap(), listOf(call))

        val byId = intelligentUiResolveValueForTest(JSONObject().put("tool", "call-1").put("path", "output.answer"), state)
        val byIndex = intelligentUiResolveValueForTest(JSONObject().put("tool", 0).put("path", "output.rows.1.name"), state)
        val forbidden = intelligentUiResolveValueForTest(JSONObject().put("tool", "call-1").put("path", "output.constructor"), state)
        val missing = intelligentUiResolveValueForTest(JSONObject().put("tool", "missing").put("path", "output.answer"), state)

        assertEquals(42, byId)
        assertEquals("第二", byIndex)
        assertNull(forbidden)
        assertNull(missing)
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

            AndroidWidgetContext.publish("one", "RLC comparison", "")
            assertEquals("", AndroidWidgetContext.instruction())
        } finally {
            AndroidWidgetContext.clear()
        }
    }
    @Test
    fun intelligentUiImageUrlsStayCredentialFreeAndServerScoped() {
        assertEquals(
            "/api/v2/intelligent-ui/image?url=https%3A%2F%2Fupload.wikimedia.org%2Fx.png",
            normalizeIntelligentUiImageUrl("/api/v2/intelligent-ui/image?url=https%3A%2F%2Fupload.wikimedia.org%2Fx.png"),
        )
        assertEquals("https://images.example.test/a.png", normalizeIntelligentUiImageUrl(" https://images.example.test/a.png "))
        assertEquals("http://images.example.test/a.png", normalizeIntelligentUiImageUrl("http://images.example.test/a.png"))
        assertEquals(null, normalizeIntelligentUiImageUrl("https://user@example.test/a.png"))
        assertEquals(null, normalizeIntelligentUiImageUrl("https://example.test/a b.png"))
        assertEquals(null, normalizeIntelligentUiImageUrl("/api/v2/intelligent-ui/places?q=x"))
    }


    @Test
    fun imageSearchResultsBecomeABoundedProxyGallery() {
        val call = JSONObject().put("results", JSONArray()
            .put(JSONObject()
                .put("url", "/api/v2/intelligent-ui/image?url=https%3A%2F%2Fupload.wikimedia.org%2Fx.png")
                .put("title", "示例图像")
                .put("author", "摄影师")
                .put("license", "CC BY")
                .put("sourceUrl", "https://example.test/source"))
            .put(JSONObject().put("url", "https://direct.example.test/bypass.png").put("title", "不能直接加载")))

        val nodes = intelligentUiImageSearchNodes(call)

        assertEquals(1, nodes.size)
        assertEquals("image-gallery", nodes[0].optString("type"))
        val images = nodes[0].optJSONArray("images")!!
        assertEquals(1, images.length())
        assertEquals("示例图像 · 摄影师 · CC BY", images.getJSONObject(0).optString("caption"))
        assertEquals("https://example.test/source", images.getJSONObject(0).optString("sourceUrl"))
    }


    @Test
    fun savedIntelligentUiPatchesAreReappliedInOrder() {
        val render = JSONObject().put("id", "render-1").put("name", "render_intelligent_ui").put("status", "completed")
            .put("input", JSONObject().put("nodes", JSONArray()
                .put(JSONObject().put("id", "root").put("type", "panel").put("title", "旧标题"))
                .put(JSONObject().put("id", "gone").put("type", "text").put("parent", "root").put("text", "移除"))))
        val patch = JSONObject().put("id", "patch-1").put("name", "patch_intelligent_ui").put("status", "completed")
            .put("input", JSONObject().put("surfaceId", "render-1").put("revision", 0)
                .put("operations", JSONArray()
                    .put(JSONObject().put("op", "patch").put("nodeId", "root").put("props", JSONObject().put("title", "新标题")))
                    .put(JSONObject().put("op", "add").put("node", JSONObject().put("id", "added").put("type", "text").put("parent", "root").put("text", "新增")))
                    .put(JSONObject().put("op", "remove").put("nodeId", "gone"))))
        val wire = JSONObject().put("toolCalls", JSONArray().put(render).put(patch))

        val nodes = intelligentUiSurfaceMap(wire).getValue("render-1")

        assertEquals("新标题", nodes.first { it.optString("id") == "root" }.optString("title"))
        assertTrue(nodes.any { it.optString("id") == "added" })
        assertTrue(nodes.none { it.optString("id") == "gone" })
    }

    @Test
    fun staleSavedIntelligentUiPatchDoesNotCorruptTheBaseSurface() {
        val render = JSONObject().put("id", "render-1").put("name", "render_intelligent_ui").put("status", "completed")
            .put("input", JSONObject().put("nodes", JSONArray().put(JSONObject().put("id", "root").put("type", "panel").put("title", "原始"))))
        val patch = JSONObject().put("id", "patch-1").put("name", "patch_intelligent_ui").put("status", "completed")
            .put("input", JSONObject().put("surfaceId", "render-1").put("revision", 4)
                .put("operations", JSONArray().put(JSONObject().put("op", "patch").put("nodeId", "root").put("props", JSONObject().put("title", "错误")))))
        val wire = JSONObject().put("toolCalls", JSONArray().put(render).put(patch))

        assertEquals("原始", intelligentUiSurfaceMap(wire).getValue("render-1")[0].optString("title"))
    }

    @Test
    fun savedImageSearchResultsAreIndexedAsAGallerySurface() {
        val call = JSONObject().put("id", "img-1").put("name", "image_search").put("status", "completed")
            .put("results", JSONArray().put(JSONObject()
                .put("url", "/api/v2/intelligent-ui/image?url=https%3A%2F%2Fupload.wikimedia.org%2Fx.png")
                .put("title", "示例图像")))
        val wire = JSONObject().put("toolCalls", JSONArray().put(call))

        val nodes = intelligentUiSurfaceMap(wire).getValue("img-1")

        assertEquals("image-gallery", nodes[0].optString("type"))
    }


    @Test
    fun serializedToolInputNodesAreRecovered() {
        val input = JSONObject().put("nodes", JSONArray().put(JSONObject().put("id", "text").put("type", "text"))).toString()
        val call = JSONObject().put("argumentsText", input)

        assertEquals(listOf("text"), intelligentUiInputNodes(call).map { it.optString("id") })
    }


    @Test
    fun rejectedSavedIntelligentUiPatchDoesNotDisplaceTheAcceptedCorrection() {
        val render = JSONObject().put("id", "render-1").put("name", "render_intelligent_ui").put("status", "completed")
            .put("input", JSONObject().put("nodes", JSONArray().put(JSONObject().put("id", "root").put("type", "panel").put("title", "原始"))))
        val rejected = JSONObject().put("id", "patch-rejected").put("name", "patch_intelligent_ui").put("status", "failed")
            .put("input", JSONObject().put("surfaceId", "render-1").put("revision", 0)
                .put("operations", JSONArray().put(JSONObject().put("op", "add")
                    .put("node", JSONObject().put("id", "bad key").put("type", "text").put("text", "服务器拒绝")))))
        val accepted = JSONObject().put("id", "patch-accepted").put("name", "patch_intelligent_ui").put("status", "completed")
            .put("input", JSONObject().put("surfaceId", "render-1").put("revision", 0)
                .put("operations", JSONArray().put(JSONObject().put("op", "patch").put("nodeId", "root").put("props", JSONObject().put("title", "修正")))))
        val wire = JSONObject().put("toolCalls", JSONArray().put(render).put(rejected).put(accepted))

        val nodes = intelligentUiSurfaceMap(wire).getValue("render-1")

        assertEquals("修正", nodes.first { it.optString("id") == "root" }.optString("title"))
        assertTrue(nodes.none { it.optString("id") == "bad key" })
    }


    @Test
    fun jsonNullProgressPhaseDoesNotOverrideCompletedStatus() {
        val call = JSONObject()
            .put("progressPhase", JSONObject.NULL)
            .put("status", "completed")

        assertTrue(intelligentUiToolCallCompleted(call))
    }


}
