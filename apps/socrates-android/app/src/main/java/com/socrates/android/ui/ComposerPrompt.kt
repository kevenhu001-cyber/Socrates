package com.socrates.android.ui

/** Insert a widget-authored prompt without discarding an in-progress draft. */
internal fun composerPromptInsertion(existing: String, prompt: String): String {
    val draft = if (existing.trim().isNotEmpty()) existing.replace(Regex("\\s+$"), "") else ""
    if (draft.isEmpty()) return prompt
    return if (draft == prompt || draft.endsWith("\n\n$prompt")) draft else "$draft\n\n$prompt"
}
