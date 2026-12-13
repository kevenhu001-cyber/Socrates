package com.socrates.android.data

import org.json.JSONArray
import org.json.JSONObject
import java.net.URI

/** Bounded native port of packages/core turnRuntime reduction. The server is the
 * authority; these checks mainly keep replayed or persisted snapshots ordered and bounded. */
object TurnRuntimeReducer {
    private val phases = setOf("running", "done", "failed", "stopped")
    private val kinds = setOf("waiting", "reasoning", "tool", "synthesis", "reasoning_summary")
    private const val LIVE_LIMIT = 150_000
    private const val SETTLED_LIMIT = 160_000

    fun create(turnId: String): JSONObject = JSONObject()
        .put("version", 1).put("turnId", turnId).put("seq", 0)
        .put("lifecycle", "live").put("generation", "waiting")
        .put("activities", JSONArray()).put("uiSurfaces", JSONArray())

    fun reduce(previous: JSONObject?, input: JSONObject): JSONObject? {
        if (input.optInt("version") != 1) return previous
        val turnId = input.optString("turnId").takeIf(::validId) ?: return previous
        val seq = input.optInt("seq", 0)
        val at = input.optDouble("at", -1.0)
        if (seq <= 0 || at < 0) return previous
        val state = previous ?: create(turnId)
        if (state.optString("turnId") != turnId || seq <= state.optInt("seq") || state.optString("lifecycle") != "live") return previous
        val next = deep(state).put("seq", seq)
        when (input.optString("type")) {
            "activity.upsert" -> {
                val activity = normalizeActivity(input.optJSONObject("activity")) ?: return previous
                val activities = next.optJSONArray("activities") ?: JSONArray().also { next.put("activities", it) }
                val index = indexById(activities, activity.optString("id"))
                if (index < 0 && activities.length() >= 256) return previous
                if (index < 0) activities.put(activity) else activities.put(index, activity)
            }
            "source.upsert" -> {
                val source = normalizeSource(input.optJSONObject("source")) ?: return previous
                val sources = next.optJSONArray("sources") ?: JSONArray().also { next.put("sources", it) }
                val index = indexById(sources, source.optString("id"))
                if (index < 0 && sources.length() >= 80) return previous
                if (index >= 0 && sources.optJSONObject(index)?.optString("url") != source.optString("url")) return previous
                if (index < 0) sources.put(source) else sources.put(index, source)
            }
            "claim.annotate" -> {
                val claim = input.optJSONObject("claim") ?: return previous
                val citations = input.optJSONArray("citations") ?: return previous
                if (!validId(claim.optString("id")) || citations.length() == 0 || citations.length() > 8) return previous
                val claimCopy = deep(claim)
                val citationCopies = JSONArray()
                for (index in 0 until citations.length()) {
                    val citation = citations.optJSONObject(index) ?: return previous
                    if (!validId(citation.optString("id")) || !validId(citation.optString("sourceId"))) return previous
                    citationCopies.put(deep(citation))
                }
                val existingCitations = next.optJSONArray("citations") ?: JSONArray().also { next.put("citations", it) }
                for (index in 0 until citationCopies.length()) {
                    val citation = citationCopies.getJSONObject(index)
                    if (indexById(existingCitations, citation.optString("id")) < 0) existingCitations.put(citation)
                }
                val claims = next.optJSONArray("claims") ?: JSONArray().also { next.put("claims", it) }
                val claimIndex = indexById(claims, claimCopy.optString("id"))
                if (claimIndex < 0 && claims.length() >= 128) return previous
                if (claimIndex < 0) claims.put(claimCopy) else claims.put(claimIndex, claimCopy)
            }
            "generation" -> if (input.optString("phase") == "streaming") next.put("generation", "streaming") else return previous
            "turn.done" -> {
                val phase = input.optString("phase")
                if (phase !in setOf("done", "failed", "stopped")) return previous
                val settled = settle(next, phase, at.toLong())
                input.optDouble("durationMs", Double.NaN).takeIf { it.isFinite() && it >= 0 }?.let { settled.put("durationMs", it) }
                return bounded(settled)
            }
            "ui.begin" -> {
                val surfaceId = input.optString("surfaceId").takeIf(::validId) ?: return previous
                val toolCallId = input.optString("toolCallId").takeIf(::validId) ?: return previous
                val surfaces = next.optJSONArray("uiSurfaces") ?: JSONArray().also { next.put("uiSurfaces", it) }
                if (surfaces.length() >= 20 || indexById(surfaces, surfaceId) >= 0) return previous
                surfaces.put(JSONObject().put("id", surfaceId).put("toolCallId", toolCallId)
                    .put("textOffset", input.optInt("textOffset", 0)).put("phase", "streaming").put("nodes", JSONArray()))
            }
            "ui.add", "ui.patch", "ui.commit", "ui.abort" -> {
                if (!applySurfaceEvent(next, input)) return previous
            }
            "ui.edit" -> {
                if (!applySurfaceEdit(next, input)) return previous
            }
            else -> return previous
        }
        return bounded(next)
    }

    fun settle(state: JSONObject, phase: String = "done", at: Long = System.currentTimeMillis()): JSONObject {
        if (state.optString("lifecycle") != "live") return state
        val next = deep(state).put("lifecycle", phase).put("generation", "done")
        next.optJSONArray("activities")?.let { activities ->
            for (index in 0 until activities.length()) {
                val activity = activities.optJSONObject(index) ?: continue
                if (activity.optString("phase") == "running") {
                    activity.put("phase", if (phase == "done") "done" else phase).put("endedAt", at)
                }
            }
        }
        next.optJSONArray("uiSurfaces")?.let { surfaces ->
            for (index in 0 until surfaces.length()) {
                val surface = surfaces.optJSONObject(index) ?: continue
                if (surface.optString("phase") == "streaming") surface.put("phase", "aborted").put("nodes", JSONArray())
            }
        }
        return next
    }

    private fun applySurfaceEvent(next: JSONObject, input: JSONObject): Boolean {
        val surfaceId = input.optString("surfaceId").takeIf(::validId) ?: return false
        val surfaces = next.optJSONArray("uiSurfaces") ?: return false
        val index = indexById(surfaces, surfaceId)
        val surface = surfaces.optJSONObject(index) ?: return false
        if (surface.optString("phase") != "streaming") return false
        when (input.optString("type")) {
            "ui.abort" -> surface.put("phase", "aborted").put("nodes", JSONArray())
            "ui.add" -> {
                val node = input.optJSONObject("node") ?: return false
                surface.optJSONArray("nodes")?.put(deep(node)) ?: return false
            }
            "ui.patch" -> {
                val nodeId = input.optString("nodeId").takeIf(::validId) ?: return false
                val props = input.optJSONObject("props") ?: return false
                if (props.keys().asSequence().any { it in setOf("id", "type", "parent") }) return false
                val nodes = surface.optJSONArray("nodes") ?: return false
                val nodeIndex = indexById(nodes, nodeId)
                val node = nodes.optJSONObject(nodeIndex) ?: return false
                props.keys().forEach { key -> node.put(key, props.opt(key)) }
            }
            "ui.commit" -> {
                val nodes = input.optJSONArray("nodes") ?: return false
                surface.put("nodes", deep(nodes)).put("phase", "committed")
            }
        }
        return true
    }

    private fun applySurfaceEdit(next: JSONObject, input: JSONObject): Boolean {
        val surfaceId = input.optString("surfaceId").takeIf(::validId) ?: return false
        val surfaces = next.optJSONArray("uiSurfaces") ?: return false
        val index = indexById(surfaces, surfaceId)
        val surface = surfaces.optJSONObject(index) ?: return false
        if (surface.optString("phase") != "committed" || surface.optInt("revision", 0) != input.optInt("baseRevision", -1)) return false
        val operations = input.optJSONArray("operations") ?: return false
        if (operations.length() == 0 || operations.length() > 40) return false
        val nodes = deep(surface.optJSONArray("nodes") ?: return false)
        for (operationIndex in 0 until operations.length()) {
            val operation = operations.optJSONObject(operationIndex) ?: return false
            when (operation.optString("op")) {
                "add" -> {
                    val node = operation.optJSONObject("node") ?: return false
                    if (indexById(nodes, node.optString("id")) >= 0) return false
                    nodes.put(deep(node))
                }
                "patch" -> {
                    val nodeIndex = indexById(nodes, operation.optString("nodeId"))
                    val node = nodes.optJSONObject(nodeIndex) ?: return false
                    val props = operation.optJSONObject("props") ?: return false
                    if (props.keys().asSequence().any { it in setOf("id", "type", "parent", "__proto__", "prototype", "constructor") }) return false
                    props.keys().forEach { key -> node.put(key, props.opt(key)) }
                }
                "remove" -> {
                    val removeId = operation.optString("nodeId")
                    val removed = mutableSetOf(removeId)
                    var changed = true
                    while (changed) {
                        changed = false
                        for (nodeIndex in 0 until nodes.length()) {
                            val node = nodes.optJSONObject(nodeIndex) ?: continue
                            if (node.optString("parent") in removed && node.optString("id") !in removed) {
                                removed += node.optString("id"); changed = true
                            }
                        }
                    }
                    val kept = JSONArray()
                    for (nodeIndex in 0 until nodes.length()) {
                        val node = nodes.optJSONObject(nodeIndex) ?: continue
                        if (node.optString("id") !in removed) kept.put(node)
                    }
                    while (nodes.length() > 0) nodes.remove(0)
                    for (nodeIndex in 0 until kept.length()) nodes.put(kept.get(nodeIndex))
                }
                else -> return false
            }
        }
        surface.put("nodes", nodes).put("revision", input.optInt("baseRevision") + 1)
        return true
    }

    private fun normalizeActivity(value: JSONObject?): JSONObject? {
        value ?: return null
        if (!validId(value.optString("id")) || value.optString("kind") !in kinds || value.optString("phase") !in phases) return null
        if (!value.has("startedAt") || value.optDouble("startedAt", -1.0) < 0) return null
        if (value.has("text") && (value.optString("kind") != "reasoning_summary" || value.optString("text").length > 500)) return null
        return deep(value)
    }

    private fun normalizeSource(value: JSONObject?): JSONObject? {
        value ?: return null
        if (!validId(value.optString("id"))) return null
        val raw = value.optString("url")
        val uri = runCatching { URI(raw) }.getOrNull() ?: return null
        if (uri.scheme !in setOf("http", "https") || !uri.userInfo.isNullOrBlank() || raw.length > 2048) return null
        return deep(value)
    }

    private fun bounded(state: JSONObject): JSONObject? {
        val limit = if (state.optString("lifecycle") == "live") LIVE_LIMIT else SETTLED_LIMIT
        return state.takeIf { it.toString().length <= limit }
    }

    private fun validId(value: String): Boolean = value.isNotBlank() && value.length <= 200
    private fun deep(value: JSONObject): JSONObject = JSONObject(value.toString())
    private fun deep(value: JSONArray): JSONArray = JSONArray(value.toString())
    private fun indexById(array: JSONArray, id: String): Int {
        for (index in 0 until array.length()) if (array.optJSONObject(index)?.optString("id") == id) return index
        return -1
    }
}
