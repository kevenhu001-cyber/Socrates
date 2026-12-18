package com.socrates.android.ui

internal object VisibleChatText {
    const val MAX_SHARE_CHARS = 64 * 1024

    fun body(role: String, content: String): String =
        if (role == "user") content.substringBefore("\n\n<资料") else InternalProtocolMarkup.sanitize(content)

    /** OS shares must agree with what the user sees. Explicit file export is a separate action. */
    fun share(rows: Sequence<Pair<String, String>>): String? {
        val result = StringBuilder()
        for ((role, content) in rows) {
            val label = when (role) { "user" -> "我"; "assistant" -> "Socrates"; else -> continue }
            val visible = body(role, content)
            if (visible.isBlank()) continue
            val overhead = label.length + 1 + if (result.isEmpty()) 0 else 2
            if (visible.length > MAX_SHARE_CHARS - result.length - overhead) return null
            if (result.isNotEmpty()) result.append("\n\n")
            result.append(label).append('\n').append(visible)
        }
        return result.toString()
    }
}

/** The render key changes on a replacement, never on an append or a settled final frame. */
internal data class MarkdownRenderRevision(val source: String, val streaming: Boolean, val lineage: Int = 0) {
    fun next(newSource: String, live: Boolean): MarkdownRenderRevision {
        if (newSource == source && live == streaming) return this
        return MarkdownRenderRevision(newSource, live, if (streaming && newSource.startsWith(source)) lineage else lineage + 1)
    }

    fun accepts(painted: MarkdownRenderRevision): Boolean = lineage == painted.lineage &&
        (painted == this || (painted.streaming && source.startsWith(painted.source)))
}
