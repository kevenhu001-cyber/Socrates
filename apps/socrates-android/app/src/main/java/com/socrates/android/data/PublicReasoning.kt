package com.socrates.android.data

import org.json.JSONObject

private fun publicActivities(wire: JSONObject?): List<JSONObject> {
    val runtime = wire?.optJSONObject("turnRuntime")
    if (runtime?.optInt("version") != 1) return emptyList()
    val entries = runtime.optJSONArray("activities") ?: return emptyList()
    return (0 until entries.length()).mapNotNull(entries::optJSONObject)
}

private fun publicText(value: Any?): String? =
    (value as? String)?.trim()?.takeIf { it.isNotEmpty() && it != "null" }?.take(500)

/** Web turn events are canonical. Older native turns stored an explicitly public summary. */
internal fun publicReasoningSummary(wire: JSONObject?): String? =
    publicActivities(wire).asReversed().firstNotNullOfOrNull { entry ->
        publicText(entry.opt("text")).takeIf { entry.optString("kind") == "reasoning_summary" }
    } ?: wire?.optJSONObject("_activity")?.let { event ->
        publicText(event.opt("text")).takeIf { event.optString("type") == "public_reasoning_summary" }
    } ?: publicText(wire?.opt("publicReasoningSummary"))

private fun timestamp(value: Any?): Long? =
    (value as? Number)?.toDouble()?.takeIf { it.isFinite() && it >= 0 }?.toLong()

/** Count only observed reasoning intervals, not time spent fetching tools or writing the answer. */
internal fun publicReasoningDurationMs(wire: JSONObject?): Long? {
    val ranges = publicActivities(wire).mapNotNull { entry ->
        if (entry.optString("kind") !in setOf("reasoning", "reasoning_summary")) return@mapNotNull null
        val start = timestamp(entry.opt("startedAt")) ?: return@mapNotNull null
        val end = timestamp(entry.opt("endedAt"))?.takeIf { it > start } ?: return@mapNotNull null
        start to end
    }.sortedBy { it.first }
    var end = 0L
    var elapsed = 0L
    for ((start, finish) in ranges) {
        elapsed += (finish - maxOf(start, end)).coerceAtLeast(0)
        end = maxOf(end, finish)
    }
    return elapsed.takeIf { it > 0 }
}
