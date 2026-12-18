package com.socrates.android.ui

/** Hidden just-in-time interactive UI state for the next provider turn.
 * Mirrors the Web widget-context contract without putting implementation
 * noise into the user's draft or the persisted transcript. */
internal object AndroidWidgetContext {
    private data class Entry(val title: String, val details: String, val sequence: Int)

    private val lock = Any()
    private val entries = linkedMapOf<String, Entry>()
    private var sequence = 0

    private fun clean(value: String, length: Int): String {
        val text = value.replace(Regex("\\s+"), " ").trim()
        return if (text.length > length) text.take(length - 1) + "…" else text
    }

    fun publish(id: String, title: String, details: String) {
        val text = clean(details, 420)
        synchronized(lock) {
            if (text.isBlank()) entries.remove(id)
            else entries[id] = Entry(clean(title, 80), text, ++sequence)
        }
    }

    fun unpublish(id: String) {
        synchronized(lock) { entries.remove(id) }
    }

    fun instruction(): String = synchronized(lock) {
        if (entries.isEmpty()) return@synchronized ""
        val latest = entries.values.sortedByDescending { it.sequence }.take(4).reversed()
        buildString {
            append("[Live interactive UI state]\n")
            append("The user may refer to visible interactive controls with words like \"this\", \"current\", or \"after I changed it\". Use these values as the current widget state; do not repeat this context unless it helps answer.")
            latest.forEach { entry ->
                append('\n')
                append("- ")
                append(entry.title.ifBlank { "Interactive result" })
                append(": ")
                append(entry.details)
            }
        }
    }

    fun clear() {
        synchronized(lock) { entries.clear() }
    }
}

internal fun turnSystemPrompt(base: String?): String? {
    val parts = listOfNotNull(base?.takeIf(String::isNotBlank), AndroidWidgetContext.instruction().takeIf(String::isNotBlank))
    return parts.joinToString("\n\n").takeIf(String::isNotBlank)
}
