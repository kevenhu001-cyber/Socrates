package com.socrates.android.ui

private val settingsWhitespace = Regex("\\s+")

/** All terms must occur on the same visible setting, not necessarily in the same field or order. */
internal fun settingsQueryMatches(query: String, vararg fields: String): Boolean {
    val text = fields.joinToString(" ").lowercase()
    return query.trim().lowercase().split(settingsWhitespace).all { it in text }
}
