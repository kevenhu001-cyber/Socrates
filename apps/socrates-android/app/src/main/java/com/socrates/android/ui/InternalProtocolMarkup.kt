package com.socrates.android.ui

/**
 * Display-only safety net for legacy/model-emitted control markup. Canonical tool
 * events still arrive through turnRuntime/toolCalls; this pass only prevents the
 * historical text sentinel form (for example ::browser-complete{title="..."})
 * from reaching the transcript as machine syntax.
 */
internal object InternalProtocolMarkup {
    private val terminalStates = setOf("start", "begin", "progress", "complete", "done", "error", "failed", "end")

    data class Event(val name: String, val label: String, val start: Int, val end: Int)

    /** Machine sentinels are activity metadata, not answer prose. Text renderers strip them;
     * transcript layout reifies the same events as native activity rows. */
    fun events(source: String, streaming: Boolean = false): List<Event> {
        if (!source.contains("::")) return emptyList()
        val result = mutableListOf<Event>()
        var index = 0
        while (index < source.length) {
            val marker = if (source.startsWith("::", index)) parseMarker(source, index, streaming) else null
            if (marker == null) index++
            else {
                val ownLine = (index == 0 || source[index - 1] == '\n' || source[index - 1] == '\r') &&
                    marker.end < source.length && (source[marker.end] == '\n' || source[marker.end] == '\r')
                val newlineLength = if (ownLine && source[marker.end] == '\r' && source.getOrNull(marker.end + 1) == '\n') 2 else 1
                val end = if (ownLine) marker.end + newlineLength else marker.end
                result += Event(marker.name, marker.label, index, end)
                index = end
            }
        }
        return result
    }

    fun sanitize(source: String, streaming: Boolean = false): String {
        val found = events(source, streaming)
        if (found.isEmpty()) return source
        val output = StringBuilder(source.length)
        var cursor = 0
        found.forEach { marker ->
            output.append(source, cursor, marker.start)
            cursor = marker.end
        }
        output.append(source, cursor, source.length)
        return output.toString()
    }

    private data class Marker(val name: String, val label: String, val end: Int)

    private fun parseMarker(source: String, start: Int, streaming: Boolean): Marker? {
        var cursor = start + 2
        val nameStart = cursor
        while (cursor < source.length && (source[cursor].isLetterOrDigit() || source[cursor] == '-' || source[cursor] == '_')) cursor++
        val name = source.substring(nameStart, cursor).lowercase()
        if (name.isBlank() || name.length > 64 || !name.first().isLetter()) return null
        while (cursor < source.length && source[cursor].isWhitespace() && source[cursor] != '\n' && source[cursor] != '\r') cursor++

        if (cursor < source.length && source[cursor] == '{') {
            // C++ and other languages use `::` before ordinary type names. Protocol sentinels are
            // action-state names such as browser-complete or file-read, so a hyphen is required.
            if ('-' !in name) return null
            val close = closingBrace(source, cursor)
            if (close >= 0) {
                val payload = source.substring(cursor + 1, close)
                return Marker(name, humanLabel(name, payload), close + 1)
            }
            // A streaming sentinel must never paint a half-written machine payload. After the
            // stream settles the same malformed internal line is still control syntax, so drop it
            // behind one readable fallback rather than exposing the raw brace.
            val newline = source.indexOfAny(charArrayOf('\n', '\r'), cursor).takeIf { it >= 0 } ?: source.length
            return Marker(name, if (streaming && newline == source.length) "正在处理后台操作" else "后台操作已更新", newline)
        }

        if (!isBareControlName(name) || !bareBoundary(source, start)) return null
        // A bare sentinel is complete at its own name. Horizontal whitespace after it may be
        // discarded as a separator, but the following answer word is user-visible prose.
        return Marker(name, humanLabel(name, ""), cursor)
    }

    private fun closingBrace(source: String, open: Int): Int {
        var depth = 0
        var quote: Char? = null
        var escaped = false
        for (index in open until minOf(source.length, open + 4_096)) {
            val char = source[index]
            if (escaped) {
                escaped = false
                continue
            }
            if (char == '\\' && quote != null) {
                escaped = true
                continue
            }
            if (quote != null) {
                if (char == quote) quote = null
                continue
            }
            when (char) {
                '"', '\'' -> quote = char
                '{' -> depth++
                '}' -> {
                    depth--
                    if (depth == 0) return index
                }
                '\n', '\r' -> return -1
            }
        }
        return -1
    }

    private fun bareBoundary(source: String, start: Int): Boolean {
        if (start == 0) return true
        val before = source[start - 1]
        return before == '\n' || before == '\r' || before == '>' || before.isWhitespace()
    }

    private fun isBareControlName(name: String): Boolean {
        val suffix = name.substringAfterLast('-')
        return '-' in name && suffix in terminalStates
    }

    private fun humanLabel(name: String, payload: String): String {
        val target = payloadValue(payload, "title")
            ?: payloadValue(payload, "name")
            ?: payloadValue(payload, "query")
            ?: payloadValue(payload, "path")
            ?: payloadValue(payload, "url")
        val action = when {
            name.startsWith("browser") && name.endsWith("complete") -> "查看了页面"
            name.startsWith("browser") -> "正在查看页面"
            (name.startsWith("search") || name.startsWith("web")) && name.endsWith("complete") -> "完成网页检索"
            name.startsWith("search") || name.startsWith("web") -> "正在检索网页"
            name.startsWith("file") || name.startsWith("read") -> "读取文件"
            name.startsWith("write") || name.startsWith("edit") -> "编辑文件"
            name.startsWith("command") || name.startsWith("terminal") -> "执行命令"
            name.startsWith("agent") -> "执行智能体任务"
            name.endsWith("error") || name.endsWith("failed") -> "后台操作失败"
            name.endsWith("complete") || name.endsWith("done") -> "完成后台操作"
            else -> "后台操作已更新"
        }
        val detail = target.orEmpty().replace(Regex("\\s+"), " ").trim().take(96)
        return when {
            detail.isBlank() -> action
            name.startsWith("browser") && detail.startsWith("查看") -> detail
            else -> "$action · $detail"
        }
    }

    private fun payloadValue(payload: String, key: String): String? {
        val match = Regex("(?:^|[,\\s])[\"']?${Regex.escape(key)}[\"']?\\s*[:=]\\s*(\"(?:\\\\.|[^\"\\\\])*\"|'(?:\\\\.|[^'\\\\])*')", RegexOption.IGNORE_CASE).find(payload)
            ?: return null
        val quoted = match.groupValues[1]
        val body = quoted.substring(1, quoted.lastIndex)
        return unescapeQuoted(body).takeIf(String::isNotBlank)
    }

    private fun unescapeQuoted(value: String): String {
        val result = StringBuilder(value.length)
        var escaped = false
        value.forEach { char ->
            if (escaped) {
                result.append(
                    when (char) {
                        'n' -> '\n'
                        'r' -> '\r'
                        't' -> '\t'
                        else -> char
                    },
                )
                escaped = false
            } else if (char == '\\') escaped = true
            else result.append(char)
        }
        if (escaped) result.append('\\')
        return result.toString()
    }

}
