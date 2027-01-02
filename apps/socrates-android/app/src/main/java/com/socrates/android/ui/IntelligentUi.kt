package com.socrates.android.ui

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.util.UUID
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sqrt



private val intelligentUiSuccessfulPhases = setOf("completed", "succeeded", "done", "success")
private val intelligentUiFailedPhases = setOf("failed", "error", "cancelled", "stopped", "aborted", "timeout")

internal fun intelligentUiToolCallCompleted(call: JSONObject): Boolean {
    if (call.optBoolean("ok") == false && call.has("ok")) return false
    if (call.optBoolean("isError") == true) return false
    fun stringField(container: JSONObject, key: String): String? =
        (container.opt(key) as? String)?.takeIf(String::isNotBlank)
    val phases = listOfNotNull(
        call.optJSONObject("_run")?.let { stringField(it, "phase") },
        stringField(call, "progressPhase"),
        stringField(call, "status"),
    ).map { it.lowercase() }
    if (phases.any { it in intelligentUiFailedPhases }) return false
    if (phases.isNotEmpty()) return phases.first() in intelligentUiSuccessfulPhases
    return (call.has("ok") && call.optBoolean("ok")) ||
        call.opt("output")?.takeUnless { it == JSONObject.NULL } != null ||
        call.opt("result")?.takeUnless { it == JSONObject.NULL } != null ||
        (call.optJSONArray("outputs")?.length() ?: 0) > 0
}

private data class RecoveredIntelligentUiSurface(val nodes: List<JSONObject>, val revision: Int)

internal fun intelligentUiSurfaceMap(wire: JSONObject?): Map<String, List<JSONObject>> {
    if (wire == null) return emptyMap()
    val result = linkedMapOf<String, List<JSONObject>>()
    val runtimeIds = mutableSetOf<String>()
    val surfaces = wire.optJSONObject("turnRuntime")?.optJSONArray("uiSurfaces")
    if (surfaces != null) {
        for (index in 0 until surfaces.length()) {
            val surface = surfaces.optJSONObject(index) ?: continue
            val id = surface.optString("toolCallId")
            val phase = surface.optString("phase")
            if (id.isBlank() || phase !in setOf("committed", "streaming")) continue
            runtimeIds += id
            val nodes = surface.optJSONArray("nodes") ?: continue
            val list = (0 until nodes.length()).mapNotNull { nodes.optJSONObject(it) }
            if (list.isNotEmpty()) result[id] = list
        }
    }

    // Saved/shares transcripts do not carry turnRuntime. Rebuild completed surfaces from
    // the immutable tool records, including ordered patch transactions and image_search galleries.
    val recovered = linkedMapOf<String, RecoveredIntelligentUiSurface>()
    val derived = linkedMapOf<String, List<JSONObject>>()
    val calls = wire.optJSONArray("toolCalls")
    if (calls != null) {
        for (index in 0 until calls.length()) {
            val call = calls.optJSONObject(index) ?: continue
            val id = call.optString("id")
            if (id.isBlank()) continue
            when (call.optString("name")) {
                "render_intelligent_ui" -> {
                    if (!intelligentUiToolCallCompleted(call)) continue
                    val nodes = intelligentUiInputNodes(call)
                    if (nodes.isNotEmpty()) recovered[id] = RecoveredIntelligentUiSurface(nodes, 0)
                }
                "patch_intelligent_ui" -> {
                    if (!intelligentUiToolCallCompleted(call)) continue
                    val input = intelligentUiPatchInput(call) ?: continue
                    val surfaceId = input.optString("surfaceId")
                    val base = recovered[surfaceId] ?: continue
                    if (input.optInt("revision", -1) != base.revision) continue
                    val operations = input.optJSONArray("operations") ?: continue
                    val patched = applyIntelligentUiPatch(base.nodes, operations) ?: continue
                    recovered[surfaceId] = RecoveredIntelligentUiSurface(patched, base.revision + 1)
                }
                "image_search" -> {
                    if (!intelligentUiToolCallCompleted(call)) continue
                    val gallery = intelligentUiImageSearchNodes(call)
                    if (gallery.isNotEmpty()) derived[id] = gallery
                }
            }
        }
    }
    for ((id, surface) in recovered) if (!runtimeIds.contains(id)) result[id] = surface.nodes
    for ((id, nodes) in derived) if (!runtimeIds.contains(id)) result[id] = nodes
    return result
}

private fun intelligentUiPatchInput(call: JSONObject): JSONObject? {
    return intelligentUiJsonInput(call)?.takeIf {
        it.optString("surfaceId").isNotBlank() && it.optJSONArray("operations") != null
    }
}

/** Transactional subset of the shared web patch contract; malformed operations leave the saved surface unchanged. */
internal fun applyIntelligentUiPatch(nodes: List<JSONObject>, operations: JSONArray): List<JSONObject>? {
    if (operations.length() !in 1..40 || operations.toString().length > 60_000) return null
    var next = nodes.toList()
    for (index in 0 until operations.length()) {
        val operation = operations.optJSONObject(index) ?: return null
        when (operation.optString("op")) {
            "add" -> {
                val node = operation.optJSONObject("node") ?: return null
                val id = node.optString("id")
                if (id.isBlank() || next.any { it.optString("id") == id }) return null
                next = next + JSONObject(node.toString())
            }
            "patch" -> {
                val id = operation.optString("nodeId")
                val props = operation.optJSONObject("props") ?: return null
                if (id.isBlank() || next.none { it.optString("id") == id }) return null
                val keys = props.keys().asSequence().toList()
                if (keys.any { it in setOf("id", "type", "parent", "__proto__", "prototype", "constructor") }) return null
                next = next.map { node ->
                    if (node.optString("id") != id) node else {
                        val copy = JSONObject(node.toString())
                        for (key in keys) copy.put(key, props.opt(key))
                        copy
                    }
                }
            }
            "remove" -> {
                val id = operation.optString("nodeId")
                if (id.isBlank() || next.none { it.optString("id") == id }) return null
                val removed = mutableSetOf(id)
                var changed = true
                while (changed) {
                    changed = false
                    for (node in next) {
                        val nodeId = node.optString("id")
                        if (nodeId !in removed && node.optString("parent") in removed) {
                            removed += nodeId
                            changed = true
                        }
                    }
                }
                next = next.filter { it.optString("id") !in removed }
            }
            else -> return null
        }
    }
    val ids = next.map { it.optString("id") }
    if (ids.any { it.isBlank() } || ids.size != ids.toSet().size) return null
    return next
}

private fun intelligentUiJsonInput(call: JSONObject): JSONObject? {
    fun parse(value: Any?): JSONObject? = when {
        value is JSONObject -> value
        value is String && value.length <= 64_000 -> runCatching { JSONObject(value) }.getOrNull()
        else -> null
    }
    val direct = parse(call.opt("input") ?: call.opt("args"))
    val raw = parse(direct?.opt("__raw"))
    val arguments = parse(call.opt("argumentsText"))
    return listOf(raw, direct, arguments).firstOrNull { it?.optJSONArray("nodes") != null || it?.optJSONArray("operations") != null }
}

internal fun intelligentUiInputNodes(call: JSONObject): List<JSONObject> {
    val input = intelligentUiJsonInput(call) ?: return emptyList()
    val nodes = input.optJSONArray("nodes") ?: return emptyList()
    return (0 until nodes.length()).mapNotNull { nodes.optJSONObject(it) }
}

/** Native renderer for the public render_intelligent_ui node contract.
 * Interactive controls share one local state map; unsupported advanced surfaces
 * degrade to readable content instead of disappearing. */
internal fun intelligentUiToolRecords(wire: JSONObject?): List<JSONObject> {
    val calls = wire?.optJSONArray("toolCalls") ?: return emptyList()
    return (0 until calls.length()).mapNotNull { calls.optJSONObject(it) }
}

@Composable
internal fun IntelligentUiSurface(source: String, onPrompt: (String) -> Unit = {}, toolRecords: List<JSONObject> = emptyList()) {
    val document = remember(source) { parseIntelligentUiDocument(source) }
    if (document == null) {
        InvalidIntelligentUiSurface(source, onPrompt)
        return
    }
    IntelligentUiDocument(document, onPrompt, toolRecords)
}

internal fun parseIntelligentUiDocument(source: String): JSONObject? {
    val direct = runCatching {
        val tokener = JSONTokener(source)
        JSONObject(tokener).takeUnless { tokener.more() }
    }.getOrNull()
    if (direct != null) {
        if (direct.optJSONArray("nodes") != null) return direct
        if (direct.optString("type").isNotBlank()) {
            return JSONObject().put("version", 1).put("nodes", JSONArray().put(direct))
        }
    }
    val nodes = JSONArray()
    val seen = mutableSetOf<String>()
    source.lineSequence().forEach { line ->
        val node = runCatching { JSONObject(line.trim()) }.getOrNull() ?: return@forEach
        val id = node.optString("id")
        if (node.optString("type").isBlank() || id in seen) return@forEach
        seen += id
        nodes.put(node)
    }
    if (nodes.length() == 0) return null
    return JSONObject().put("version", 1).put("nodes", nodes)
}

internal class IntelligentUiDefaults(val implicitKeys: Set<String>) : LinkedHashMap<String, Any?>()

internal fun intelligentUiDefaults(document: JSONObject, nodes: List<JSONObject>, toolRecords: List<JSONObject> = emptyList()): IntelligentUiDefaults {
    val result = linkedMapOf<String, Any?>()
    fun acceptState(value: JSONObject?) {
        value?.keys()?.forEach { key -> if (intelligentUiSafeStateKey(key) && !result.containsKey(key)) result[key] = value.opt(key) }
    }
    acceptState(document.optJSONObject("state"))
    nodes.forEach { node ->
        acceptState(node.optJSONObject("state"))
        val bind = node.optString("bind")
        if (intelligentUiSafeStateKey(bind) && !result.containsKey(bind) && node.has("value")) result[bind] = node.opt("value")
    }
    val implicitKeys = mutableSetOf<String>()
    nodes.forEach { node ->
        val bind = node.optString("bind")
        if (!intelligentUiSafeStateKey(bind) || result.containsKey(bind)) return@forEach
        when (node.optString("type").lowercase()) {
            "toggle" -> result[bind] = (node.opt("checked") as? Boolean) == true
            "slider" -> result[bind] = resolveNumber(node.opt("min"), result) ?: 0.0
            "tabs" -> {
                val first = node.optJSONArray("tabs")?.optJSONObject(0)?.optString("id").orEmpty()
                if (first.isNotBlank()) result[bind] = first
            }
            "steps" -> result[bind] = resolveNumber(node.opt("current"), result) ?: 0.0
        }
        if (result.containsKey(bind)) implicitKeys += bind
    }
    val resolved = IntelligentUiDefaults(implicitKeys).apply { putAll(result) }
    if (resolved.isNotEmpty()) {
        val context = IntelligentUiRuntimeState(nodes, emptySet(), emptyMap(), toolRecords)
        var passes = 0
        var changed: Boolean
        do {
            context.clear()
            context.putAll(resolved)
            changed = false
            result.forEach { (key, raw) ->
                val next = resolveValue(raw, context)
                if (!intelligentUiSameValue(resolved[key], next)) {
                    resolved[key] = next
                    changed = true
                }
            }
            passes += 1
        } while (changed && passes < 4)
    }
    return resolved
}

internal class IntelligentUiRuntimeState(
    nodes: List<JSONObject>,
    implicitKeys: Set<String>,
    defaults: Map<String, Any?> = emptyMap(),
    initialToolRecords: List<JSONObject> = emptyList(),
) : MutableMap<String, Any?> by mutableStateMapOf() {
    private var nodes = nodes
    private var defaults = defaults
    private val implicitKeys = implicitKeys.toMutableSet()
    private val selfReferenceDefaults = mutableMapOf<String, Any?>()
    val touchedKeys = mutableSetOf<String>()
    var toolRecords by mutableStateOf(initialToolRecords)

    fun updateContract(nodes: List<JSONObject>, implicitKeys: Set<String>, defaults: Map<String, Any?>) {
        this.nodes = nodes
        this.defaults = defaults
        this.implicitKeys.clear()
        this.implicitKeys += implicitKeys
    }

    private fun nodeFor(key: String): JSONObject? = nodes.firstOrNull { it.optString("bind") == key }

    private fun implicitNode(key: String): JSONObject? =
        if (key in implicitKeys) nodeFor(key) else null

    fun liveDefault(key: String): Any? = nodeFor(key)?.let { node ->
        if (node.has("value")) intelligentUiLiveExplicitDefault(node, this)
        else implicitNode(key)?.let { intelligentUiLiveImplicitDefault(it, this) }
    }

    fun effectiveLiveDefault(key: String): Any? {
        val node = nodeFor(key) ?: return null
        if (selfReferentialNode(key) != null) {
            if (hasCapturedSelfReferenceDefault(key)) return capturedSelfReferenceDefault(key)
            if (key !in touchedKeys) return this[key]
        }
        return liveDefault(key)
    }

    private fun selfReferentialNode(key: String): JSONObject? {
        val node = nodeFor(key) ?: return null
        val expression = if (node.has("value")) node.opt("value") else intelligentUiImplicitDefaultExpression(node) ?: return null
        return node.takeIf { intelligentUiValueReferencesState(expression, key, this) }
    }

    fun captureSelfReferenceDefault(key: String) {
        if (key in touchedKeys || selfReferenceDefaults.containsKey(key)) return
        selfReferentialNode(key) ?: return
        selfReferenceDefaults[key] = this[key]
    }

    fun capturedSelfReferenceDefault(key: String): Any? =
        if (selfReferentialNode(key) != null && selfReferenceDefaults.containsKey(key)) selfReferenceDefaults[key] else null

    fun hasCapturedSelfReferenceDefault(key: String): Boolean =
        selfReferentialNode(key) != null && selfReferenceDefaults.containsKey(key)

    fun markInteraction(key: String) {
        val live = effectiveLiveDefault(key)
        val hasDefault = live != null || defaults.containsKey(key)
        val default = live ?: defaults[key]
        if (hasDefault && intelligentUiSameControlValue(nodeFor(key), this[key], default)) touchedKeys.remove(key)
        else touchedKeys += key
    }

    fun syncImplicitDefaults() {
        repeat(4) {
            var changed = false
            val dynamicKeys = nodes.mapNotNull { node ->
                node.optString("bind").takeIf { bind ->
                    intelligentUiSafeStateKey(bind) && (bind in implicitKeys || node.has("value"))
                }
            }.toSet()
            dynamicKeys.forEach { key ->
                if (key in touchedKeys) return@forEach
                val next = liveDefault(key) ?: return@forEach
                if (!intelligentUiSameValue(this[key], next)) {
                    this[key] = next
                    changed = true
                }
            }
            if (!changed) return
        }
    }

    fun resetTouched() {
        touchedKeys.clear()
        selfReferenceDefaults.forEach { (key, value) ->
            if (selfReferentialNode(key) != null) this[key] = value
        }
        syncImplicitDefaults()
    }
}

internal fun mergeMissingIntelligentUiState(state: MutableMap<String, Any?>, defaults: Map<String, Any?>) {
    defaults.forEach { (key, value) -> if (!state.containsKey(key)) state[key] = value }
}

internal fun resetIntelligentUiState(state: MutableMap<String, Any?>, defaults: Map<String, Any?>) {
    state.keys.toList().forEach { key -> if (!defaults.containsKey(key)) state.remove(key) }
    defaults.forEach { (key, value) -> state[key] = value }
    (state as? IntelligentUiRuntimeState)?.resetTouched()
}

private fun intelligentUiValueReferencesState(value: Any?, key: String, state: Map<String, Any?>): Boolean = when (value) {
    is JSONObject -> {
        if (value.optString("state") == key) true
        else {
            val args = intelligentUiExpressionArgs(value)
            if (value.optString("op") == "if" && args != null && args.length() > 0) {
                val condition = args.opt(0)
                if (intelligentUiValueReferencesState(condition, key, state)) true
                else {
                    val branch = if (truthy(resolveValue(condition, state))) args.opt(1) else args.opt(2)
                    intelligentUiValueReferencesState(branch, key, state)
                }
            } else {
                value.keys().asSequence().any { child -> intelligentUiValueReferencesState(value.opt(child), key, state) }
            }
        }
    }
    is JSONArray -> (0 until value.length()).any { index -> intelligentUiValueReferencesState(value.opt(index), key, state) }
    is String -> Regex("\\{([A-Za-z0-9._:-]+)}").findAll(value).any { it.groupValues[1] == key }
    else -> false
}

private fun intelligentUiLiveExplicitDefault(node: JSONObject, state: Map<String, Any?>): Any? {
    val bind = node.optString("bind")
    if (intelligentUiValueReferencesState(node.opt("value"), bind, state)) return null
    val resolved = resolveValue(node.opt("value"), state)
    return when (node.optString("type").lowercase()) {
        "slider", "steps" -> resolveNumber(node.opt("value"), state) ?: intelligentUiLiveImplicitDefault(node, state)
        "toggle" -> (resolved as? Boolean) ?: ((node.opt("checked") as? Boolean) == true)
        "tabs" -> resolved ?: node.optJSONArray("tabs")?.optJSONObject(0)?.optString("id")?.takeIf(String::isNotBlank)
        else -> resolved
    }
}

private fun intelligentUiImplicitDefaultExpression(node: JSONObject): Any? = when (node.optString("type").lowercase()) {
    "slider" -> node.opt("min")
    "steps" -> node.opt("current")
    else -> null
}

private fun intelligentUiLiveImplicitDefault(node: JSONObject, state: Map<String, Any?>): Any? {
    val bind = node.optString("bind")
    return when (node.optString("type").lowercase()) {
        "toggle" -> (node.opt("checked") as? Boolean) == true
        "slider" -> if (intelligentUiValueReferencesState(node.opt("min"), bind, state)) null else resolveNumber(node.opt("min"), state) ?: 0.0
        "tabs" -> node.optJSONArray("tabs")?.optJSONObject(0)?.optString("id")?.takeIf(String::isNotBlank)
        "steps" -> if (intelligentUiValueReferencesState(node.opt("current"), bind, state)) null else resolveNumber(node.opt("current"), state) ?: 0.0
        else -> null
    }
}

private fun intelligentUiEffectiveDefault(node: JSONObject, state: Map<String, Any?>, defaults: Map<String, Any?>): Any? {
    val bind = node.optString("bind")
    if (state is IntelligentUiRuntimeState) {
        state.effectiveLiveDefault(bind)?.let { return it }
    }
    if (defaults is IntelligentUiDefaults && bind in defaults.implicitKeys) {
        if (node.optString("type").lowercase() == "toggle") return defaults[bind]
        val defaultExpression = intelligentUiImplicitDefaultExpression(node)
        if (defaultExpression != null && intelligentUiValueReferencesState(defaultExpression, bind, state) &&
            state is IntelligentUiRuntimeState) {
            if (state.hasCapturedSelfReferenceDefault(bind)) return state.capturedSelfReferenceDefault(bind)
            if (bind !in state.touchedKeys) return state[bind]
        }
        intelligentUiLiveImplicitDefault(node, state)?.let { return it }
    }
    return defaults[bind]
}

internal fun intelligentUiHasChanges(nodes: List<JSONObject>, state: Map<String, Any?>, defaults: Map<String, Any?>): Boolean =
    nodes.any { node ->
        val bind = node.optString("bind")
        bind.isNotBlank() && state.containsKey(bind) && !intelligentUiSameControlValue(node, state[bind], intelligentUiEffectiveDefault(node, state, defaults))
    }

private val intelligentUiToneNames = setOf("neutral", "info", "success", "warning", "danger")

internal fun intelligentUiNormalizeTone(value: Any?): String {
    val tone = (value as? String)?.trim()?.lowercase().orEmpty()
    return if (tone in intelligentUiToneNames) tone else "neutral"
}

private fun intelligentUiToneInk(tone: String): Color = when (tone) {
    "info" -> SocratesDesign.ToneInfo
    "success" -> SocratesDesign.ToneSuccess
    "warning" -> SocratesDesign.ToneWarning
    "danger" -> SocratesDesign.ToneDanger
    else -> SocratesDesign.Faint
}

private fun intelligentUiToneSurface(tone: String): Color =
    intelligentUiToneInk(tone).copy(alpha = 0.14f)

private val intelligentUiNumericCell = Regex("^[-+]?\\d[\\d.,]*(?:[eE][-+]?\\d+)?%?$")
internal fun intelligentUiRoundHalfUp(value: Double): Int = floor(value + 0.5).toInt()

private val intelligentUiSafeId = Regex("^[A-Za-z0-9._:-]+$")
private val intelligentUiForbiddenKeys = setOf("__proto__", "prototype", "constructor")

internal fun intelligentUiSafeStateKey(value: String): Boolean =
    value.isNotEmpty() && value.length <= 80 && intelligentUiSafeId.matches(value) && value !in intelligentUiForbiddenKeys

internal fun setIntelligentUiBoundValue(state: MutableMap<String, Any?>, key: String, value: Any?) {
    if (!intelligentUiSafeStateKey(key)) return
    (state as? IntelligentUiRuntimeState)?.captureSelfReferenceDefault(key)
    state[key] = value
    (state as? IntelligentUiRuntimeState)?.let {
        it.markInteraction(key)
        it.syncImplicitDefaults()
    }
}

private fun intelligentUiSameValue(first: Any?, second: Any?): Boolean {
    if (first == second) return true
    return first is Number && second is Number && first.toDouble() == second.toDouble()
}

private fun intelligentUiSameControlValue(node: JSONObject?, first: Any?, second: Any?): Boolean {
    if (intelligentUiSameValue(first, second)) return true
    if (node?.optString("type")?.lowercase() != "slider" || first !is Number || second !is Number) return false
    /* Slider gestures are Float-based. A decimal default such as 0.3 comes
       back as the nearest Float bits, not the exact Double literal; compare
       at the precision the control can actually emit instead of reporting a
       phantom edit. Semantic values such as choice options remain exact. */
    val firstFloat = first.toFloat()
    val secondFloat = second.toFloat()
    return java.lang.Float.isFinite(firstFloat) && java.lang.Float.isFinite(secondFloat) && firstFloat == secondFloat
}

private fun intelligentUiContextText(value: Any?, state: Map<String, Any?>, length: Int = 80): String {
    val text = resolveText(value, state).replace(Regex("\\s+"), " ").trim()
    return if (text.length > length) text.take(length - 1) + "…" else text
}

private fun intelligentUiControlValueText(node: JSONObject, value: Any?, state: Map<String, Any?>): String {
    when (node.optString("type").lowercase()) {
        "choice" -> {
            val options = node.optJSONArray("options")
            if (options != null) {
                for (index in 0 until minOf(options.length(), 8)) {
                    val option = options.optJSONObject(index) ?: continue
                    if (intelligentUiSameValue(resolveValue(option.opt("value"), state), value)) {
                        return intelligentUiContextText(option.opt("label") ?: option.opt("value"), state)
                    }
                }
            }
        }
        "tabs" -> {
            val tabs = node.optJSONArray("tabs")
            if (tabs != null) {
                for (index in 0 until tabs.length()) {
                    val tab = tabs.optJSONObject(index) ?: continue
                    if (tab.optString("id") == value) {
                        return intelligentUiContextText(tab.opt("label") ?: tab.opt("id"), state)
                    }
                }
            }
        }
        "steps" -> {
            val items = node.optJSONArray("items") ?: node.optJSONArray("steps")
            val itemIndex = (value as? Number)?.toDouble()?.let(::intelligentUiRoundHalfUp)
            val item = if (items != null && itemIndex != null && itemIndex in 0 until items.length()) items.optJSONObject(itemIndex) else null
            if (item != null) return intelligentUiContextText(item.opt("title") ?: item.opt("label"), state)
        }
    }
    val suffix = intelligentUiContextText(node.opt("suffix"), state, 16)
    val text = intelligentUiContextText(value, state)
    return if (suffix.isNotBlank() && text.isNotBlank()) "$text $suffix" else text
}

private fun intelligentUiTabViewStateKey(id: String): String = "tab:$id"

private fun intelligentUiTabIds(node: JSONObject): List<String> {
    val tabs = node.optJSONArray("tabs") ?: return emptyList()
    val ids = mutableListOf<String>()
    val seen = mutableSetOf<String>()
    for (index in 0 until minOf(tabs.length(), 8)) {
        val tab = tabs.optJSONObject(index) ?: continue
        val id = tab.optString("id").trim()
        if (!intelligentUiSafeStateKey(id) || !seen.add(id)) continue
        ids += id
    }
    return ids
}

private fun intelligentUiSelectedTabId(
    node: JSONObject,
    state: Map<String, Any?>,
    viewState: Map<String, Any?>,
): String {
    val ids = intelligentUiTabIds(node)
    if (ids.isEmpty()) return ""
    val bind = node.optString("bind").takeIf(::intelligentUiSafeStateKey).orEmpty()
    val candidate = if (bind.isNotBlank()) state[bind] as? String else viewState[intelligentUiTabViewStateKey(node.optString("id"))] as? String
    return if (candidate in ids) candidate ?: ids.first() else ids.first()
}

/* Unbound tab navigation describes what the reader is looking at, but it is not
   a durable document value. Once a nested group leaves the active tab path (or a
   `when` boundary hides it), its stored selection leaves the model context too. */
private fun intelligentUiVisibleInCurrentView(
    node: JSONObject,
    nodesById: Map<String, JSONObject>,
    state: Map<String, Any?>,
    viewState: Map<String, Any?>,
): Boolean {
    var current: JSONObject? = node
    val seen = mutableSetOf<String>()
    while (current != null) {
        if (!seen.add(current.optString("id"))) return false
        if (current.has("when") && !truthy(resolveValue(current.opt("when"), state))) return false
        val parentId = current.optString("parent")
        if (parentId.isBlank()) return true
        val parent = nodesById[parentId] ?: return false
        if (parent.optString("type").lowercase() == "tabs") {
            val tab = current.optString("tab")
            if (tab.isNotBlank() && tab != intelligentUiSelectedTabId(parent, state, viewState)) return false
        }
        current = parent
    }
    return true
}

/** Compact user-facing delta shared with the next model turn. Only values that
 * differ from the generated defaults are published; returning a control to its
 * original value intentionally unpublishes it. */
internal fun intelligentUiWidgetDetails(
    nodes: List<JSONObject>,
    state: Map<String, Any?>,
    defaults: Map<String, Any?>,
    viewState: Map<String, Any?> = emptyMap(),
): String {
    val nodesById = nodes.associateBy { it.optString("id") }
    val seen = mutableSetOf<String>()
    val parts = mutableListOf<String>()
    var omitted = 0
    nodes.forEach { node ->
        val bind = node.optString("bind")
        var key: String
        var current: Any?
        if (bind.isNotBlank() && state.containsKey(bind) && !intelligentUiSameControlValue(node, state[bind], intelligentUiEffectiveDefault(node, state, defaults))) {
            key = bind
            current = state[bind]
        } else if (bind.isBlank() && node.optString("type").lowercase() == "tabs") {
            key = intelligentUiTabViewStateKey(node.optString("id"))
            val selected = viewState[key] as? String
            if (!viewState.containsKey(key) || selected !in intelligentUiTabIds(node) || !intelligentUiVisibleInCurrentView(node, nodesById, state, viewState)) return@forEach
            current = selected
        } else {
            return@forEach
        }
        if (!seen.add(key)) return@forEach
        if (parts.size >= 6) {
            omitted++
            return@forEach
        }
        val label = intelligentUiContextText(node.opt("label") ?: node.opt("title"), state, 52).ifBlank { key }
        val value = intelligentUiControlValueText(node, current, state)
        if (value.isNotBlank()) parts += "$label: $value"
    }
    if (omitted > 0) parts += "+$omitted more changed controls"
    return parts.joinToString("; ")
}

internal fun intelligentUiDocumentTitle(nodes: List<JSONObject>, state: Map<String, Any?>): String {
    val titled = nodes.firstOrNull { it.optString("parent").isBlank() && (it.has("title") || it.has("label")) } ?: return ""
    return intelligentUiContextText(titled.opt("title") ?: titled.opt("label"), state)
}

private val intelligentUiHeaderlessRootTypes = setOf(
    "text", "metric", "progress", "divider", "callout", "badge", "slider", "choice", "toggle", "button",
    "table", "steps", "accordion", "tabs", "visualization", "chart", "learning", "ui-program", "physics", "demonstration",
    "stack", "grid",
)

@Composable
internal fun IntelligentUiDocument(document: JSONObject, onPrompt: (String) -> Unit = {}, toolRecords: List<JSONObject> = emptyList()) {
    val programs = remember { ProgramSession() }
    CompositionLocalProvider(LocalProgramSession provides programs) {
        IntelligentUiContent(document, onPrompt, toolRecords)
    }
}

@Composable
private fun IntelligentUiContent(document: JSONObject, onPrompt: (String) -> Unit, toolRecords: List<JSONObject>) {
    val documentKey = document.toString()
    val nodes = remember(documentKey) {
        val array = document.optJSONArray("nodes") ?: JSONArray()
        (0 until array.length()).mapNotNull { array.optJSONObject(it) }
    }
    if (nodes.isEmpty()) return
    val defaults = remember(documentKey, toolRecords) { intelligentUiDefaults(document, nodes, toolRecords) }
    /* Keep the state object independent of the streaming document key. Web parity:
       patches may add missing defaults, but controls the user already touched are
       not reset merely because the model is still refining the surface. */
    val state = remember {
        IntelligentUiRuntimeState(nodes, defaults.implicitKeys, defaults, toolRecords).apply {
            putAll(defaults)
            syncImplicitDefaults()
        }
    }
    LaunchedEffect(documentKey, toolRecords) {
        state.toolRecords = toolRecords
        state.updateContract(nodes, defaults.implicitKeys, defaults)
        mergeMissingIntelligentUiState(state, defaults)
        state.syncImplicitDefaults()
    }
    val viewState = remember { mutableStateMapOf<String, Any?>() }
    val details = intelligentUiWidgetDetails(nodes, state, defaults, viewState)
    val title = intelligentUiDocumentTitle(nodes, state).ifBlank { "交互结果" }
    val widgetId = remember { "android-widget-${UUID.randomUUID()}" }
    LaunchedEffect(widgetId, title, details) { AndroidWidgetContext.publish(widgetId, title, details) }
    DisposableEffect(widgetId) { onDispose { AndroidWidgetContext.unpublish(widgetId) } }
    val children = remember(nodes) { nodes.groupBy { it.optString("parent") } }
    val roots = remember(nodes) { nodes.filter { it.optString("parent").isBlank() } }
    val resettable = nodes.any { it.optString("bind").isNotBlank() }
    val changed = intelligentUiHasChanges(nodes, state, defaults)
    val resetAction: (@Composable () -> Unit)? = if (resettable && changed) {
        {
            SocratesTextButton(onClick = { resetIntelligentUiState(state, defaults) }, contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp)) {
                Text("重置参数", style = MaterialTheme.typography.labelMedium, color = SocratesDesign.Muted)
            }
        }
    } else null
    val firstRoot = roots.firstOrNull()
    val firstRootType = firstRoot?.optString("type")?.lowercase().orEmpty()
    val firstRootHostsReset = firstRoot != null &&
        (firstRootType == "panel" ||
            (firstRootType !in intelligentUiHeaderlessRootTypes && children[firstRoot.optString("id")].orEmpty().isNotEmpty()))
    Column(
        Modifier.fillMaxWidth().padding(top = 8.dp).testTag("intelligent-ui-surface"),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        if (resetAction != null && !firstRootHostsReset) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) { resetAction() }
        }
        roots.forEachIndexed { index, node ->
            IntelligentUiNodeView(
                node,
                children,
                state,
                viewState,
                onPrompt,
                headerAction = if (index == 0 && firstRootHostsReset) resetAction else null,
            )
        }
    }
}

/** Move the same interactive subtree between its inline transcript position and
 * a full-screen reader. Compose can recreate content across Dialog windows, so the
 * expansion host owns expensive renderers and local disclosure state explicitly. */
@Composable
private fun ExpandableIntelligentNode(
    title: String,
    content: @Composable (expanded: Boolean) -> Unit,
) {
    var expanded by remember { mutableStateOf(false) }
    var inlineHeight by remember { mutableStateOf(0.dp) }
    val density = LocalDensity.current
    val currentContent = rememberUpdatedState(content)
    val movableContent = remember {
        movableContentOf { expandedContent: Boolean -> currentContent.value(expandedContent) }
    }
    val rendererHost = remember { IntelligentRendererHost() }
    DisposableEffect(rendererHost) { onDispose { rendererHost.destroy() } }
    CompositionLocalProvider(LocalIntelligentRendererHost provides rendererHost) {
        Box(Modifier.fillMaxWidth().onSizeChanged { size ->
            if (!expanded) inlineHeight = with(density) { size.height.toDp() }
        }) {
            if (!expanded) {
                movableContent(false)
                Box(
                    Modifier.align(Alignment.TopEnd).padding(4.dp)
                        .clip(CircleShape)
                        .background(SocratesDesign.FloatSurface.copy(alpha = .88f), CircleShape),
                ) {
                    SocratesIconButton(onClick = { expanded = true }) {
                        ReferenceIcon(ReferenceGlyph.Expand, "展开$title", Modifier.size(18.dp), SocratesDesign.Muted)
                    }
                }
            } else {
                Row(
                    Modifier.fillMaxWidth().height(inlineHeight.coerceAtLeast(72.dp))
                        .background(SocratesDesign.CardSurface, RoundedCornerShape(16.dp))
                        .border(1.dp, SocratesDesign.LineSubtle, RoundedCornerShape(16.dp))
                        .padding(horizontal = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("$title 已在全屏视图中打开", color = SocratesDesign.Muted, style = MaterialTheme.typography.bodySmall)
                }
            }
        }
        if (expanded) Dialog(
            onDismissRequest = { expanded = false },
            properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
        ) {
            SyncDialogSystemBars()
            NativeSurfaceEntrance(Modifier.fillMaxSize(), background = SocratesDesign.Page, initialScale = .98f) {
                Box(Modifier.fillMaxSize().windowInsetsPadding(AppSafeInsets)) {
                    Box(
                        Modifier.fillMaxSize().verticalScroll(rememberScrollState())
                            .padding(start = 12.dp, end = 12.dp, top = 12.dp, bottom = 12.dp),
                    ) {
                        movableContent(true)
                    }
                    Box(
                        Modifier.align(Alignment.TopEnd).padding(10.dp)
                            .clip(CircleShape)
                            .background(SocratesDesign.FloatSurface.copy(alpha = .92f), CircleShape),
                    ) {
                        SocratesIconButton(onClick = { expanded = false }) {
                            ReferenceIcon(ReferenceGlyph.Close, "关闭$title", Modifier.size(20.dp), SocratesDesign.Ink)
                        }
                    }
                }
            }
        }
    }
}

@Composable
internal fun IntelligentUiNodeView(
    node: JSONObject,
    children: Map<String, List<JSONObject>>,
    state: MutableMap<String, Any?>,
    viewState: MutableMap<String, Any?>,
    onPrompt: (String) -> Unit,
    headerAction: (@Composable () -> Unit)? = null,
) {
    val id = node.optString("id")
    val type = node.optString("type").lowercase()
    val childNodes = children[id].orEmpty()
    if (node.has("when") && !truthy(resolveValue(node.opt("when"), state))) return
    when (type) {
        "panel" -> IntelligentPanel(node, childNodes, children, state, viewState, onPrompt, headerAction = headerAction)
        "stack" -> IntelligentStack(childNodes, children, state, viewState, onPrompt)
        "grid" -> IntelligentGrid(node, childNodes, children, state, viewState, onPrompt)
        "text" -> NativeMarkdown(resolveText(node.opt("text") ?: node.opt("value"), state), Modifier.fillMaxWidth())
        "metric" -> IntelligentMetric(node, state)
        "progress" -> IntelligentProgress(node, state)
        "divider" -> Box(Modifier.fillMaxWidth().height(1.dp).background(SocratesDesign.Line))
        "callout" -> IntelligentCallout(node, state, childNodes, children, viewState, onPrompt)
        "badge" -> IntelligentBadge(node, state)
        "slider" -> IntelligentSocratesSlider(node, state)
        "choice" -> IntelligentChoice(node, state)
        "toggle" -> IntelligentToggle(node, state)
        "button" -> IntelligentButton(node, state, onPrompt)
        "table" -> ExpandableIntelligentNode(resolveText(node.opt("title") ?: node.opt("label"), state).ifBlank { "表格" }) { IntelligentTable(node, state) }
        "steps" -> IntelligentSteps(node, state)
        "accordion" -> IntelligentAccordion(node, state)
        "tabs" -> ExpandableIntelligentNode(resolveText(node.opt("title") ?: node.opt("label"), state).ifBlank { "选项卡" }) { IntelligentTabs(node, childNodes, children, state, viewState, onPrompt) }
        "image" -> IntelligentImageNode(node, state)
        "entity" -> IntelligentEntityNode(node, childNodes, children, state, viewState, onPrompt)
        "image-gallery" -> IntelligentImageGalleryNode(node, state)
        "visualization", "chart" -> {
            val title = resolveText(node.opt("title") ?: node.opt("caption"), state).ifBlank { "图表" }
            ExpandableIntelligentNode(title) { expanded -> IntelligentVisualization(node, state, expanded, onPrompt) }
        }
        "learning" -> IntelligentLearning(node, state)
        "ui-program" -> key(node.optString("id")) { IsolatedProgram(node.optString("source")) }
        "physics", "demonstration" -> {
            val title = resolveText(node.opt("title") ?: node.opt("label"), state).ifBlank { "交互演示" }
            ExpandableIntelligentNode(title) { expanded -> IntelligentSimulation(node, state, expanded, onPrompt) }
        }
        else -> {
            if (childNodes.isNotEmpty()) IntelligentPanel(node, childNodes, children, state, viewState, onPrompt, headerAction = headerAction)
            else UnsupportedSurfaceCard("暂不支持的界面节点", node.toString(2))
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun IntelligentPanel(
    node: JSONObject,
    childNodes: List<JSONObject>,
    children: Map<String, List<JSONObject>>,
    state: MutableMap<String, Any?>,
    viewState: MutableMap<String, Any?>,
    onPrompt: (String) -> Unit,
    headerAction: (@Composable () -> Unit)? = null,
) {
    Column(
        Modifier.fillMaxWidth()
            .background(SocratesDesign.CardSurface, RoundedCornerShape(16.dp))
            .border(1.dp, SocratesDesign.LineSubtle, RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        val title = resolveText(node.opt("title") ?: node.opt("label"), state)
        val description = resolveText(node.opt("description"), state)
        val badges = childNodes.filter { it.optString("type").lowercase() == "badge" }
        val buttons = childNodes.filter { it.optString("type").lowercase() == "button" }
        if (title.isNotBlank() || description.isNotBlank() || badges.isNotEmpty() || headerAction != null) {
            /* Web headers are flex-wrap rows. FlowRow keeps the Android-only reset action
               reachable when several badges no longer fit beside the title. */
            FlowRow(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                if (title.isNotBlank() || description.isNotBlank()) {
                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        if (title.isNotBlank()) IntelligentInlineRichText(title, color = SocratesDesign.Ink, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodyLarge)
                        if (description.isNotBlank()) IntelligentInlineRichText(description, color = SocratesDesign.Muted, style = MaterialTheme.typography.bodySmall)
                    }
                }
                if (badges.isNotEmpty()) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        badges.forEach { badge -> Box(Modifier.padding(top = 2.dp)) { IntelligentUiNodeView(badge, children, state, viewState, onPrompt) } }
                    }
                }
                headerAction?.invoke()
            }
        }

        val bodyChildren = childNodes.filter { child ->
            val type = child.optString("type").lowercase()
            type != "badge" && type != "button"
        }
        var childIndex = 0
        while (childIndex < bodyChildren.size) {
            val child = bodyChildren[childIndex]
            if (child.optString("type").lowercase() == "metric") {
                val metrics = mutableListOf<JSONObject>()
                while (childIndex < bodyChildren.size && bodyChildren[childIndex].optString("type").lowercase() == "metric") {
                    metrics += bodyChildren[childIndex]
                    childIndex += 1
                }
                BoxWithConstraints(Modifier.fillMaxWidth()) {
                    val metricColumns = (maxWidth.value / 100f).toInt().coerceIn(1, 4)
                    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        metrics.chunked(metricColumns).forEach { rowMetrics ->
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                rowMetrics.forEach { metric ->
                                    Box(Modifier.weight(1f)) { IntelligentUiNodeView(metric, children, state, viewState, onPrompt) }
                                }
                                repeat(metricColumns - rowMetrics.size) { Spacer(Modifier.weight(1f)) }
                            }
                        }
                    }
                }
            } else {
                IntelligentUiNodeView(child, children, state, viewState, onPrompt)
                childIndex += 1
            }
        }
        if (buttons.isNotEmpty()) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                buttons.forEach { button -> IntelligentUiNodeView(button, children, state, viewState, onPrompt) }
            }
        }
    }
}

@Composable
private fun IntelligentStack(
    childNodes: List<JSONObject>,
    children: Map<String, List<JSONObject>>,
    state: MutableMap<String, Any?>,
    viewState: MutableMap<String, Any?>,
    onPrompt: (String) -> Unit,
) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        childNodes.forEach { child -> IntelligentUiNodeView(child, children, state, viewState, onPrompt) }
    }
}

@Composable
private fun IntelligentGrid(
    node: JSONObject,
    childNodes: List<JSONObject>,
    children: Map<String, List<JSONObject>>,
    state: MutableMap<String, Any?>,
    viewState: MutableMap<String, Any?>,
    onPrompt: (String) -> Unit,
) {
    val requested = resolveNumber(node.opt("columns"), state)?.let(::intelligentUiRoundHalfUp) ?: 2
    val columns = requested.coerceIn(1, 4)
    val effectiveColumns = if (LocalConfiguration.current.screenWidthDp < 768) 1 else columns
    if (effectiveColumns == 1) {
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            childNodes.forEach { child -> IntelligentUiNodeView(child, children, state, viewState, onPrompt) }
        }
    } else {
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            childNodes.chunked(effectiveColumns).forEach { rowChildren ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    rowChildren.forEach { child ->
                        Box(Modifier.weight(1f)) { IntelligentUiNodeView(child, children, state, viewState, onPrompt) }
                    }
                    repeat(effectiveColumns - rowChildren.size) { Spacer(Modifier.weight(1f)) }
                }
            }
        }
    }
}

@Composable
private fun IntelligentMetric(node: JSONObject, state: MutableMap<String, Any?>) {
    val display = resolveText(node.opt("displayValue"), state).ifBlank {
        resolveText(node.opt("prefix"), state) + resolveText(node.opt("value"), state) + resolveText(node.opt("suffix"), state)
    }
    val highlight = node.optBoolean("highlight", false)
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        IntelligentInlineRichText(resolveText(node.opt("label"), state), color = SocratesDesign.Muted, style = MaterialTheme.typography.labelMedium)
        IntelligentInlineRichText(
            display,
            color = if (highlight) SocratesDesign.ToneInfo else SocratesDesign.Ink,
            style = MaterialTheme.typography.bodyLarge.copy(fontSize = if (highlight) 28.sp else 22.sp),
            fontWeight = FontWeight.Medium,
        )
        val detail = resolveText(node.opt("detail") ?: node.opt("description"), state)
        if (detail.isNotBlank()) IntelligentInlineRichText(detail, color = SocratesDesign.Faint, style = MaterialTheme.typography.bodySmall)
        val delta = resolveText(node.opt("delta"), state)
        if (delta.isNotBlank()) {
            val trend = node.optString("trend").ifBlank { if (delta.startsWith("-")) "down" else "up" }
            val glyph = if (trend == "down") "↓" else if (trend == "flat") "→" else "↑"
            val color = if (trend == "down") SocratesDesign.ToneDanger else if (trend == "flat") SocratesDesign.Muted else SocratesDesign.ToneSuccess
            Text("$glyph $delta", color = color, style = MaterialTheme.typography.bodySmall)
        }
    }
}

@Composable
private fun IntelligentProgress(node: JSONObject, state: MutableMap<String, Any?>) {
    val requestedMax = resolveNumber(node.opt("max"), state) ?: 100.0
    val maxValue = if (requestedMax > 0.0) requestedMax else 1.0
    val value = (resolveNumber(node.opt("value"), state) ?: 0.0).coerceIn(0.0, maxValue)
    val fraction = (value / maxValue).toFloat()
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(5.dp)) {
        val label = resolveText(node.opt("label"), state)
        if (label.isNotBlank()) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                IntelligentInlineRichText(label, Modifier.weight(1f), color = SocratesDesign.Muted, style = MaterialTheme.typography.labelMedium)
                val readout = resolveText(node.opt("displayValue"), state).ifBlank { "${intelligentUiRoundHalfUp((fraction * 100).toDouble())}%" }
                Text(readout, color = SocratesDesign.Muted, style = MaterialTheme.typography.labelMedium)
            }
        }
        val tone = intelligentUiNormalizeTone(node.opt("tone"))
        SocratesProgress(
            progress = { fraction },
            modifier = Modifier.fillMaxWidth(),
            color = if (tone == "neutral") SocratesDesign.Ink else intelligentUiToneInk(tone),
        )
    }
}

@Composable
private fun IntelligentCallout(
    node: JSONObject,
    state: MutableMap<String, Any?>,
    childNodes: List<JSONObject> = emptyList(),
    children: Map<String, List<JSONObject>> = emptyMap(),
    viewState: MutableMap<String, Any?> = mutableMapOf(),
    onPrompt: (String) -> Unit = {},
) {
    val tone = intelligentUiNormalizeTone(node.opt("tone"))
    Column(
        Modifier.fillMaxWidth().background(SocratesDesign.Selected, RoundedCornerShape(SocratesDesign.PanelRadius)).padding(horizontal = 14.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        val title = resolveText(node.opt("title"), state)
        if (title.isNotBlank()) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(6.dp).clip(CircleShape).background(intelligentUiToneInk(tone)))
                Spacer(Modifier.width(8.dp))
                IntelligentInlineRichText(
                    title,
                    Modifier.weight(1f),
                    color = SocratesDesign.Ink,
                    style = MaterialTheme.typography.bodySmall,
                    fontWeight = FontWeight.Medium,
                )
            }
        }
        val body = resolveText(node.opt("text") ?: node.opt("body") ?: node.opt("content"), state)
        if (body.isNotBlank()) NativeMarkdown(body, Modifier.fillMaxWidth())
        childNodes.forEach { child -> IntelligentUiNodeView(child, children, state, viewState, onPrompt) }
    }
}

@Composable
private fun IntelligentBadge(node: JSONObject, state: MutableMap<String, Any?>) {
    val label = resolveText(node.opt("label") ?: node.opt("text"), state)
    if (label.isBlank()) return
    val tone = intelligentUiNormalizeTone(node.opt("tone"))
    val shape = RoundedCornerShape(999.dp)
    val toned = tone != "neutral"
    Box(
        Modifier.clip(shape)
            .background(if (toned) intelligentUiToneSurface(tone) else Color.Transparent)
            .then(if (toned) Modifier else Modifier.border(1.dp, SocratesDesign.Line, shape))
            .padding(horizontal = 10.dp, vertical = 3.dp),
    ) {
        IntelligentInlineRichText(label, color = if (toned) intelligentUiToneInk(tone) else SocratesDesign.Muted, style = MaterialTheme.typography.labelMedium)
    }
}

@Composable
private fun IntelligentSocratesSlider(node: JSONObject, state: MutableMap<String, Any?>) {
    val bind = node.optString("bind")
    val min = resolveNumber(node.opt("min"), state) ?: 0.0
    val max = maxOf(min, resolveNumber(node.opt("max"), state) ?: 100.0)
    val step = resolveNumber(node.opt("step"), state) ?: 1.0
    val initial = resolveNumber(node.opt("value"), state) ?: min
    val current = (resolveNumber(state[bind], state) ?: initial).coerceIn(min, max)
    Column(Modifier.fillMaxWidth()) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IntelligentInlineRichText(resolveText(node.opt("label"), state), Modifier.weight(1f), color = SocratesDesign.Ink)
            val readout = resolveText(node.opt("displayValue"), state).ifBlank { formatScalar(current) }
            IntelligentInlineRichText(readout, color = SocratesDesign.Muted, style = MaterialTheme.typography.labelMedium)
        }
        SocratesSlider(
            value = current.toFloat().coerceIn(min.toFloat(), max.toFloat()),
            onValueChange = { next ->
                if (bind.isNotBlank()) setIntelligentUiBoundValue(state, bind, next.toDouble().coerceIn(min, max))
            },
            range = min.toFloat()..max.toFloat(),
            step = step.toFloat(),
            modifier = Modifier.fillMaxWidth().testTag("intelligent-slider"),
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun IntelligentChoice(node: JSONObject, state: MutableMap<String, Any?>) {
    val bind = node.optString("bind")
    val options = node.optJSONArray("options") ?: return
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        val label = resolveText(node.opt("label"), state)
        if (label.isNotBlank()) IntelligentInlineRichText(label, color = SocratesDesign.Ink)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (index in 0 until minOf(options.length(), 8)) {
                val option = options.optJSONObject(index) ?: continue
                val value = resolveValue(option.opt("value"), state)
                val selected = intelligentUiSameValue(state[bind], value) || (state[bind] == null && intelligentUiSameValue(node.opt("value"), value))
                SocratesFilterChip(selected = selected, onClick = { if (bind.isNotBlank()) setIntelligentUiBoundValue(state, bind, value) }, label = {
                    IntelligentInlineRichText(resolveText(option.opt("label") ?: value, state), maxLines = 1, overflow = TextOverflow.Ellipsis, enableLinks = false)
                })
            }
        }
    }
}

@Composable
private fun IntelligentToggle(node: JSONObject, state: MutableMap<String, Any?>) {
    val bind = node.optString("bind")
    val checked = (state[bind] as? Boolean) ?: ((node.opt("checked") as? Boolean) == true)
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            IntelligentInlineRichText(resolveText(node.opt("label"), state), color = SocratesDesign.Ink)
            val description = resolveText(node.opt("description"), state)
            if (description.isNotBlank()) IntelligentInlineRichText(description, color = SocratesDesign.Faint, style = MaterialTheme.typography.bodySmall)
        }
        SocratesSwitch(checked = checked, onCheckedChange = { if (bind.isNotBlank()) setIntelligentUiBoundValue(state, bind, it) }, modifier = Modifier.testTag("intelligent-toggle"))
    }
}

@Composable
private fun IntelligentButton(node: JSONObject, state: MutableMap<String, Any?>, onPrompt: (String) -> Unit) {
    val context = LocalContext.current
    val action = node.optJSONObject("action")
    val label = resolveText(node.opt("label"), state)
    if (action == null || label.isBlank()) return
    SocratesButton(onClick = {
        executeIntelligentUiAction(action, state, onPrompt, context)
    }, modifier = Modifier.testTag("intelligent-button")) {
        IntelligentInlineRichText(label, maxLines = 2, overflow = TextOverflow.Ellipsis, enableLinks = false)
    }
}


internal fun executeIntelligentUiAction(
    action: JSONObject?,
    state: MutableMap<String, Any?>,
    onPrompt: (String) -> Unit,
    context: android.content.Context,
) {
    when (action?.optString("type")) {
        "set" -> action.optString("key").takeIf(String::isNotBlank)?.let { setIntelligentUiBoundValue(state, it, resolveValue(action.opt("value"), state)) }
        "increment" -> action.optString("key").takeIf(String::isNotBlank)?.let {
            val amount = resolveNumber(action.opt("amount"), state) ?: 1.0
            setIntelligentUiBoundValue(state, it, ((state[it] as? Number)?.toDouble() ?: 0.0) + amount)
        }
        "prompt" -> resolveText(action.opt("prompt"), state).trim().takeIf(String::isNotBlank)?.let(onPrompt)
        "open_url" -> intelligentUiSafeExternalUrl(resolveText(action.opt("url"), state))?.let {
            runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(it))) }
        }
    }
}

@Composable
private fun IntelligentTable(node: JSONObject, state: MutableMap<String, Any?>) {
    val columns = node.optJSONArray("columns") ?: return
    val rows = node.optJSONArray("rows") ?: JSONArray()
    val columnCount = columns.length().coerceAtMost(8)
    val rowCount = rows.length().coerceAtMost(24)
    Column(Modifier.fillMaxWidth().border(1.dp, SocratesDesign.LineSubtle, RoundedCornerShape(12.dp))) {
        Row(Modifier.fillMaxWidth().background(SocratesDesign.Selected).padding(horizontal = 10.dp, vertical = 8.dp)) {
            for (index in 0 until columnCount) {
                val column = columns.opt(index)
                val label = if (column is JSONObject) resolveText(column.opt("label") ?: column.opt("key"), state) else resolveText(column, state)
                IntelligentInlineRichText(label, Modifier.weight(1f), color = SocratesDesign.Muted, style = MaterialTheme.typography.labelMedium)
            }
        }
        if (rowCount == 0) {
            Text("暂无数据", Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 10.dp), color = SocratesDesign.Muted, style = MaterialTheme.typography.bodySmall)
        }
        for (rowIndex in 0 until rowCount) {
            val row = rows.optJSONObject(rowIndex) ?: continue
            Row(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 8.dp)) {
                for (index in 0 until columnCount) {
                    val column = columns.opt(index)
                    val key = if (column is JSONObject) column.optString("key").ifBlank { column.optString("label") } else column.toString()
                    val value = resolveText(row.opt(key), state)
                    IntelligentInlineRichText(
                        value,
                        Modifier.weight(1f),
                        color = SocratesDesign.Ink,
                        style = MaterialTheme.typography.bodySmall,
                        textAlign = if (index > 0 && intelligentUiNumericCell.matches(value.trim())) TextAlign.End else TextAlign.Start,
                    )
                }
            }
        }
    }
}

@Composable
private fun IntelligentSteps(node: JSONObject, state: MutableMap<String, Any?>) {
    val items = node.optJSONArray("items") ?: node.optJSONArray("steps") ?: return
    val bind = node.optString("bind").takeIf(::intelligentUiSafeStateKey).orEmpty()
    val current = resolveNumber(node.opt("current"), state) ?: (state[bind] as? Number)?.toDouble() ?: 0.0
    val currentIndex = intelligentUiRoundHalfUp(current).coerceAtLeast(0)
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        for (index in 0 until items.length()) {
            val item = items.opt(index)
            val status = (item as? JSONObject)?.optString("status")?.lowercase()?.takeIf(String::isNotBlank)
                ?: if (index < currentIndex) "completed" else if (index == currentIndex) "current" else "upcoming"
            val selectable = bind.isNotBlank()
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(SocratesDesign.RowRadius))
                    .clickable(enabled = selectable, role = Role.Button) { setIntelligentUiBoundValue(state, bind, index.toDouble()) }
                    .padding(horizontal = 4.dp, vertical = 5.dp),
                verticalAlignment = Alignment.Top,
            ) {
                Text(
                    if (status == "completed") "✓" else "${index + 1}.",
                    color = if (status == "current") SocratesDesign.Link else SocratesDesign.Muted,
                    modifier = Modifier.width(28.dp),
                )
                when (item) {
                    is JSONObject -> Column(Modifier.weight(1f)) {
                        val title = resolveText(item.opt("title"), state)
                        val body = resolveText(item.opt("content") ?: item.opt("text"), state)
                        if (title.isNotBlank()) IntelligentInlineRichText(title, color = SocratesDesign.Ink, fontWeight = FontWeight.Medium)
                        if (body.isNotBlank() && (title.isBlank() || body != title)) {
                            NativeMarkdown(body, Modifier.fillMaxWidth())
                        }
                        val detail = resolveText(item.opt("description") ?: item.opt("detail"), state)
                        if (detail.isNotBlank()) IntelligentInlineRichText(detail, color = SocratesDesign.Faint, style = MaterialTheme.typography.bodySmall)
                    }
                    else -> Text(resolveText(item, state), Modifier.weight(1f), color = SocratesDesign.Ink)
                }
            }
        }
    }
}

@Composable
private fun IntelligentAccordion(node: JSONObject, state: MutableMap<String, Any?>) {
    val items = node.optJSONArray("items") ?: node.optJSONArray("sections") ?: return
    Column(Modifier.fillMaxWidth().border(1.dp, SocratesDesign.LineSubtle, RoundedCornerShape(12.dp))) {
        for (index in 0 until items.length()) {
            val item = items.optJSONObject(index) ?: continue
            var open by remember(node.optString("id"), index) { mutableStateOf(item.optBoolean("defaultOpen", index == 0)) }
            Column(Modifier.fillMaxWidth()) {
                SocratesTextButton(onClick = { open = !open }, modifier = Modifier.fillMaxWidth()) {
                    IntelligentInlineRichText(resolveText(item.opt("title"), state), Modifier.weight(1f), color = SocratesDesign.Ink)
                    Text(if (open) "⌃" else "⌄", color = SocratesDesign.Muted)
                }
                if (open) Box(Modifier.padding(horizontal = 12.dp, vertical = 6.dp)) {
                    NativeMarkdown(resolveText(item.opt("content") ?: item.opt("text") ?: item.opt("body"), state), Modifier.fillMaxWidth())
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun IntelligentTabs(
    node: JSONObject,
    childNodes: List<JSONObject>,
    children: Map<String, List<JSONObject>>,
    state: MutableMap<String, Any?>,
    viewState: MutableMap<String, Any?>,
    onPrompt: (String) -> Unit,
) {
    val tabs = node.optJSONArray("tabs") ?: return
    val bind = node.optString("bind").takeIf(::intelligentUiSafeStateKey).orEmpty()
    val selected = intelligentUiSelectedTabId(node, state, viewState)
    val visibleTabIds = intelligentUiTabIds(node).toSet()
    if (visibleTabIds.isEmpty()) return
    Column(Modifier.fillMaxWidth()) {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            val renderedTabIds = mutableSetOf<String>()
            var renderedTabCount = 0
            for (index in 0 until tabs.length()) {
                val tab = tabs.optJSONObject(index) ?: continue
                val id = tab.optString("id").trim()
                if (!intelligentUiSafeStateKey(id) || id !in visibleTabIds || !renderedTabIds.add(id) || renderedTabCount >= 8) continue
                renderedTabCount += 1
                SocratesFilterChip(selected = selected == id, onClick = {
                    if (bind.isNotBlank()) setIntelligentUiBoundValue(state, bind, id)
                    else if (intelligentUiSafeStateKey(id)) viewState[intelligentUiTabViewStateKey(node.optString("id"))] = id
                }, label = {
                    IntelligentInlineRichText(resolveText(tab.opt("label") ?: id, state), maxLines = 1, overflow = TextOverflow.Ellipsis, enableLinks = false)
                })
            }
        }
        Spacer(Modifier.height(8.dp))
        childNodes.filter { it.optString("tab").isBlank() || it.optString("tab") == selected }
            .forEachIndexed { index, child ->
                key(child.optString("id").ifBlank { "tab-child-$index" }) {
                    IntelligentUiNodeView(child, children, state, viewState, onPrompt)
                }
            }
    }
}

@Composable
private fun IntelligentVisualization(node: JSONObject, state: MutableMap<String, Any?>, expanded: Boolean = false, onPrompt: (String) -> Unit = {}) {
    val template = node.optString("template").ifBlank { node.optString("kind") }.ifBlank { "bar" }
    var payload = substituteExpressions(node.opt("payload"), state)
    if (payload == null || payload == JSONObject.NULL) {
        val points = node.optJSONArray("points")
        if (points != null) payload = intelligentUiPointPayload(points, state)
    }
    val spec = JSONObject()
        .put("version", 1)
        .put("template", template)
        .put("title", resolveText(node.opt("title"), state))
        .put("caption", resolveText(node.opt("caption"), state))
        .put("accessibilitySummary", resolveText(node.opt("accessibilitySummary"), state))
        .put("payload", payload ?: JSONObject())
    RichResultView(
        JSONObject().put("kind", "visualization").put("spec", spec),
        template,
        expanded = expanded,
        hostedKey = "visualization:" + node.optString("id").ifBlank { template },
        onRepairPrompt = onPrompt,
        onRepair = {
            val subject = resolveText(node.opt("title"), state).ifBlank { template }.replace(Regex("\\s+"), " ").take(80)
            onPrompt("修复当前对话中的可视化卡片「$subject」（$template）。它渲染失败；请用该模板所需的完整有效数据重新生成，并尽量保留原有意图。")
        },
    )
}

@Composable
private fun IntelligentSimulation(node: JSONObject, state: MutableMap<String, Any?>, expanded: Boolean = false, onPrompt: (String) -> Unit = {}) {
    val type = node.optString("type").lowercase()
    val source = if (type == "physics") {
        val nested = node.opt("parameters") as? JSONObject
        val legacy = JSONObject()
        for (key in listOf("separation", "wavelength", "aperture")) {
            if (node.has(key)) legacy.put(key, node.opt(key))
        }
        JSONObject()
            .put("kind", "physics")
            .put("scene", node.optString("scene"))
            .put("parameters", nested ?: legacy)
    } else {
        JSONObject()
            .put("kind", "demonstration")
            .put("program", node.opt("program") ?: JSONObject.NULL)
    }
    val title = resolveText(node.opt("title") ?: node.opt("label"), state).ifBlank { "交互演示" }
    RichResultView(
        JSONObject().put("kind", "simulation").put("source", source).put("title", title),
        "simulation",
        expanded = expanded,
        hostedKey = "simulation:" + node.optString("id").ifBlank { type + ":" + node.toString().hashCode() },
        onRepairPrompt = onPrompt,
        onRepair = {
            val subject = title.replace(Regex("\\s+"), " ").take(80)
            onPrompt("修复当前对话中的交互模拟「$subject」。它渲染失败；请重新生成完整、声明式的 render_intelligent_ui 文档，保留原有科学模型、参数、播放和视图，并在正文中保留关键解释。失败的节点 JSON：${node.toString().take(1800)}")
        },
    )
}

@Composable
private fun IntelligentLearning(node: JSONObject, state: MutableMap<String, Any?>) {
    when (node.optString("kind")) {
        "quiz" -> IntelligentQuiz(node, state)
        "flashcard" -> {
            var flipped = remember(node.optString("id")) { mutableStateOf(false) }
            IntelligentCallout(JSONObject().put("title", if (flipped.value) "答案" else resolveText(node.opt("front"), state)).put("text", if (flipped.value) node.opt("back") else "轻点查看答案"), state)
            SocratesTextButton(onClick = { flipped.value = !flipped.value }) { Text(if (flipped.value) "隐藏答案" else "查看答案") }
        }
        else -> IntelligentCallout(
            JSONObject()
                .put("title", resolveText(node.opt("title") ?: node.opt("term") ?: node.opt("q") ?: node.opt("problem"), state))
                .put("text", resolveText(node.opt("body") ?: node.opt("text") ?: node.opt("solution") ?: node.opt("back"), state)),
            state,
        )
    }
}

@Composable
private fun IntelligentQuiz(node: JSONObject, state: MutableMap<String, Any?>) {
    val options = node.optJSONArray("options") ?: JSONArray()
    var selected by remember(node.optString("id")) { mutableStateOf("") }
    Column(Modifier.fillMaxWidth().background(SocratesDesign.CardSurface, RoundedCornerShape(16.dp)).padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        NativeMarkdown(resolveText(node.opt("q") ?: node.opt("question"), state), Modifier.fillMaxWidth())
        for (index in 0 until options.length()) {
            val option = options.optJSONObject(index) ?: continue
            val letter = option.optString("letter")
            SocratesFilterChip(selected = selected == letter, onClick = { selected = letter }, label = {
                Text("$letter · ${resolveText(option.opt("text"), state)}")
            })
        }
        if (selected.isNotBlank()) {
            val correct = node.optString("correct")
            val isCorrect = correct.isNotBlank() && if (node.optBoolean("multi")) correct.contains(selected) else correct == selected
            Text(if (isCorrect) "回答正确" else "再想想", color = if (isCorrect) SocratesDesign.ToneSuccess else SocratesDesign.Danger, style = MaterialTheme.typography.labelMedium)
        }
    }
}

@Composable
private fun InvalidIntelligentUiSurface(source: String, onPrompt: (String) -> Unit) {
    var showSource by remember { mutableStateOf(false) }
    Column(
        Modifier.fillMaxWidth().background(SocratesDesign.CardSurface, RoundedCornerShape(16.dp)).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text("该交互结果无法显示。", color = SocratesDesign.Ink, fontWeight = FontWeight.SemiBold)
        Text(
            "对话内容仍然保留。可以让 AI 修复该组件，或查看源数据排查问题。",
            color = SocratesDesign.Muted,
            style = MaterialTheme.typography.bodySmall,
        )
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
            SocratesTextButton(onClick = { showSource = !showSource }, contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp)) {
                Text(if (showSource) "隐藏源数据" else "查看源数据", color = SocratesDesign.Muted, style = MaterialTheme.typography.labelMedium)
            }
            SocratesTextButton(onClick = {
                onPrompt("修复当前对话中的交互结果。渲染器无法解析这份数据。请重新生成完整、声明式的 render_intelligent_ui 文档，保留原有数据和交互控件，并在正文中保留关键解释。")
            }, contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp)) {
                Text("让 AI 修复", color = SocratesDesign.Link, style = MaterialTheme.typography.labelMedium)
            }
        }
        if (showSource) NativeCodeLike(source.ifBlank { "无法解析交互内容" }.take(4000))
    }
}

@Composable
private fun UnsupportedSurfaceCard(title: String, body: String) {
    Column(Modifier.fillMaxWidth().background(SocratesDesign.CardSurface, RoundedCornerShape(16.dp)).padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(title, color = SocratesDesign.Muted, style = MaterialTheme.typography.labelMedium)
        if (body.isNotBlank()) NativeCodeLike(body.take(4000))
    }
}

@Composable
private fun NativeCodeLike(source: String) {
    Text(source, color = SocratesDesign.Muted, style = MaterialTheme.typography.bodySmall, maxLines = 10, overflow = TextOverflow.Ellipsis)
}

internal fun resolveText(value: Any?, state: Map<String, Any?>): String {
    if (value == null || value == JSONObject.NULL) return ""
    return when (val resolved = resolveValue(value, state)) {
        null, JSONObject.NULL -> ""
        is String -> substituteString(resolved, state)
        else -> formatScalar(resolved)
    }
}

private fun intelligentUiFiniteNumber(value: Any?): Double? = when (value) {
    null -> null
    JSONObject.NULL -> 0.0
    is Number -> value.toDouble().takeIf { it.isFinite() }
    is Boolean -> if (value) 1.0 else 0.0
    is String -> {
        val trimmed = value.trim()
        if (trimmed.isEmpty()) 0.0 else trimmed.toDoubleOrNull()?.takeIf { it.isFinite() }
    }
    else -> null
}

// Arithmetic and chart observations must not use the control coercion above:
// absent measurements and booleans are not numbers, and blank strings are gaps.
private fun intelligentUiArithmeticNumber(value: Any?): Double? = when (value) {
    is Number -> value.toDouble().takeIf { it.isFinite() }
    is String -> value.trim().takeIf { it.isNotEmpty() }?.toDoubleOrNull()?.takeIf { it.isFinite() }
    else -> null
}

private fun resolveNumber(value: Any?, state: Map<String, Any?>): Double? =
    intelligentUiFiniteNumber(resolveValue(value, state))

private fun intelligentUiStrictEquals(first: Any?, second: Any?): Boolean {
    if (first is Number && second is Number) return first.toDouble() == second.toDouble()
    if ((first is JSONObject || first is JSONArray) && second != null) return first === second
    if ((second is JSONObject || second is JSONArray) && first != null) return first === second
    if ((first == null) != (second == null)) return false
    if ((first == JSONObject.NULL) != (second == JSONObject.NULL)) return false
    return first == second
}

private fun intelligentUiExpressionArgs(value: JSONObject): JSONArray? {
    val raw = value.opt("args") ?: return null
    if (raw is JSONArray) return raw
    if (raw !is JSONObject) return null
    val keys = raw.keys().asSequence().toList()
    if (keys.size != 1 || keys[0] !in setOf("item", "items")) return null
    return when (val inner = raw.opt(keys[0])) {
        is JSONArray -> inner
        null, JSONObject.NULL -> JSONArray()
        else -> JSONArray().put(inner)
    }
}

private fun intelligentUiReadPath(root: Any?, path: String): Any? {
    if (path.isBlank()) return root
    var current = root
    for (part in path.split('.')) {
        if (part in intelligentUiForbiddenKeys) return null
        current = when (val value = current) {
            is JSONArray -> {
                val numeric = part.toDoubleOrNull() ?: return null
                val index = numeric.toInt()
                if (numeric % 1.0 != 0.0 || index < 0 || index >= value.length()) return null
                value.opt(index)
            }
            is JSONObject -> if (value.has(part)) value.opt(part) else return null
            else -> return null
        }
    }
    return current
}

private fun intelligentUiToolValue(reference: JSONObject, state: Map<String, Any?>): Any? {
    val records = (state as? IntelligentUiRuntimeState)?.toolRecords.orEmpty()
    val tool = when (val selector = reference.opt("tool")) {
        is Number -> {
            val index = selector.toInt()
            if (selector.toDouble() % 1.0 != 0.0 || index < 0) null else records.getOrNull(index)
        }
        is String -> records.firstOrNull { it.optString("id") == selector }
        else -> null
    } ?: return null
    return intelligentUiReadPath(tool, (reference.opt("path") as? String).orEmpty())
}

private fun resolveValue(value: Any?, state: Map<String, Any?>): Any? {
    if (value is JSONArray) {
        val copy = JSONArray()
        for (index in 0 until value.length()) copy.put(jsonSafeExpressionValue(resolveValue(value.opt(index), state)))
        return copy
    }
    if (value !is JSONObject) return value
    val keys = value.keys().asSequence().toList()
    val stateKey = value.opt("state") as? String
    if (!stateKey.isNullOrBlank() && keys.size <= 2) {
        return if (intelligentUiSafeStateKey(stateKey)) state[stateKey] else null
    }
    if (value.has("tool")) return intelligentUiToolValue(value, state)
    val op = value.opt("op") as? String
    if (!op.isNullOrBlank()) {
        val args = intelligentUiExpressionArgs(value) ?: JSONArray()
        val values = (0 until args.length()).map { resolveValue(args.opt(it), state) }
        val numeric = values.map(::intelligentUiArithmeticNumber)
        val firstNumber = numeric.getOrNull(0)
        val secondNumber = numeric.getOrNull(1)
        val pair = if (firstNumber != null && secondNumber != null) firstNumber to secondNumber else null
        val numbers = numeric.takeIf { it.all { number -> number != null } }?.filterNotNull()
        return when (op) {
            "add" -> numbers?.fold(0.0) { sum, item -> sum + item }
            "sub" -> pair?.let { it.first - it.second }
            "mul" -> numbers?.fold(1.0) { product, item -> product * item }
            "div" -> pair?.takeIf { it.second != 0.0 }?.let { it.first / it.second }
            "round" -> firstNumber?.let { floor(it + 0.5) }
            "floor" -> firstNumber?.let(::floor)
            "ceil" -> firstNumber?.let(::ceil)
            "min" -> numbers?.minOrNull()
            "max" -> numbers?.maxOrNull()
            "sqrt" -> firstNumber?.takeIf { it >= 0 }?.let(::sqrt)
            "abs" -> firstNumber?.let(::abs)
            "pow" -> pair?.let { it.first.pow(it.second) }
            "eq" -> intelligentUiStrictEquals(values.getOrNull(0), values.getOrNull(1))
            "neq" -> !intelligentUiStrictEquals(values.getOrNull(0), values.getOrNull(1))
            "gt" -> pair?.let { it.first > it.second } == true
            "gte" -> pair?.let { it.first >= it.second } == true
            "lt" -> pair?.let { it.first < it.second } == true
            "lte" -> pair?.let { it.first <= it.second } == true
            "and" -> values.all(::truthy)
            "or" -> values.any(::truthy)
            "not" -> !truthy(values.getOrNull(0))
            "if" -> if (truthy(values.getOrNull(0))) values.getOrNull(1) else values.getOrNull(2)
            "concat" -> values.joinToString("") { formatScalar(it) }
            else -> null
        }.let { result -> if (result is Double && !result.isFinite()) null else result }
    }
    return value
}

internal fun intelligentUiResolveValueForTest(value: Any?, state: Map<String, Any?>): Any? = resolveValue(value, state)

private fun jsonSafeExpressionValue(value: Any?): Any? = when (value) {
    null -> JSONObject.NULL
    is Number -> if (java.lang.Double.isFinite(value.toDouble())) value else JSONObject.NULL
    is JSONArray -> {
        val copy = JSONArray()
        for (index in 0 until value.length()) copy.put(jsonSafeExpressionValue(value.opt(index)))
        copy
    }
    is JSONObject -> {
        val copy = JSONObject()
        value.keys().forEach { key -> copy.put(key, jsonSafeExpressionValue(value.opt(key))) }
        copy
    }
    else -> value
}

internal fun intelligentUiPointPayload(points: JSONArray, state: Map<String, Any?>): JSONObject {
    val categories = JSONArray()
    val data = JSONArray()
    for (index in 0 until minOf(points.length(), 50)) {
        val point = points.optJSONObject(index) ?: continue
        val value = intelligentUiArithmeticNumber(resolveValue(point.opt("value"), state))
        categories.put(resolveText(point.opt("label"), state).ifBlank { (index + 1).toString() })
        data.put(value ?: JSONObject.NULL)
    }
    val series = JSONArray()
    if (data.length() > 0) series.put(JSONObject().put("data", data))
    return JSONObject().put("categories", categories).put("series", series)
}

internal fun substituteExpressions(value: Any?, state: Map<String, Any?>): Any? = jsonSafeExpressionValue(when (value) {
    is JSONObject -> {
        val keys = value.keys().asSequence().toList()
        if ((value.optString("state").isNotBlank() && keys.size <= 2) || value.optString("op").isNotBlank() || value.has("tool")) {
            resolveValue(value, state)
        } else {
            val copy = JSONObject()
            value.keys().forEach { key -> copy.put(key, substituteExpressions(value.opt(key), state)) }
            copy
        }
    }
    is JSONArray -> {
        val copy = JSONArray()
        for (index in 0 until value.length()) copy.put(substituteExpressions(value.opt(index), state))
        copy
    }
    is String -> substituteString(value, state)
    else -> resolveValue(value, state)
})

private fun substituteString(value: String, state: Map<String, Any?>): String {
    if (!value.contains('{')) return value
    return Regex("\\{([A-Za-z0-9._:-]+)}").replace(value) { match ->
        state[match.groupValues[1]]?.let(::formatScalar) ?: match.value
    }
}

internal fun intelligentUiSafeExternalUrl(raw: String): String? {
    val value = raw.trim()
    if (value.isEmpty() || value.length > 2048 || value.any { it.isISOControl() || it.isWhitespace() }) return null
    return runCatching {
        val url = java.net.URL(value)
        if ((url.protocol != "https" && url.protocol != "http") || url.host.isBlank() || url.userInfo != null) null else url.toString()
    }.getOrNull()
}

private fun truthy(value: Any?): Boolean = when (value) {
    null, JSONObject.NULL -> false
    is Boolean -> value
    is Number -> value.toDouble().let { it != 0.0 && !it.isNaN() }
    is String -> value.isNotEmpty()
    else -> true
}

private fun formatFloatingScalar(value: Double, original: String): String {
    if (!value.isFinite()) return ""
    // Double.toLong saturates for values outside the integer range. Keep
    // scientific magnitudes intact instead of showing Long.MAX/MIN_VALUE.
    return if (value % 1.0 == 0.0 && value >= Long.MIN_VALUE.toDouble() &&
        value < Long.MAX_VALUE.toDouble()
    ) value.toLong().toString() else original
}

private fun formatScalar(value: Any?): String = when (value) {
    null, JSONObject.NULL -> ""
    is Double -> formatFloatingScalar(value, value.toString())
    is Float -> formatFloatingScalar(value.toDouble(), value.toString())
    is Number, is Boolean -> value.toString()
    is JSONArray, is JSONObject -> value.toString()
    else -> value.toString()
}
