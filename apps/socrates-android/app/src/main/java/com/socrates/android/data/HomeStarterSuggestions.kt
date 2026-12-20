package com.socrates.android.data

import org.json.JSONObject

/** Strict client shape for the server-owned personalized starter endpoint. Incomplete or
 * malformed output stays hidden rather than turning into fabricated prompts. */
object HomeStarterSuggestions {
    const val COUNT = 3
    private const val MAX_LENGTH = 120

    fun parse(payload: JSONObject): List<String> {
        val items = payload.optJSONArray("suggestions") ?: return emptyList()
        if (items.length() != COUNT) return emptyList()
        val prompts = buildList {
            for (index in 0 until items.length()) {
                val item = items.optJSONObject(index) ?: return emptyList()
                val prompt = item.optString("prompt").replace(Regex("\\s+"), " ").trim()
                if (prompt.length < 6 || prompt.length > MAX_LENGTH || prompt.contains('\n') || prompt.contains("```")) return emptyList()
                add(prompt)
            }
        }
        return if (prompts.distinctBy { it.lowercase() }.size == COUNT) prompts else emptyList()
    }
}
