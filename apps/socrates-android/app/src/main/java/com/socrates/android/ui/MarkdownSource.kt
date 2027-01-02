package com.socrates.android.ui

/** Adapt model delimiters to Markwon's $$ inline syntax without inventing missing TeX.
 * Explicit delimiters express intent; single dollars additionally need math evidence.
 * Code is opaque. Streaming may separate an explicit unfinished tail for literal native display;
 * final normalization never invents missing delimiters or TeX.
 */
internal object MarkdownSource {
    data class Preview(val markdown: String, val pendingMath: String? = null)

    private val compactChars = Regex("""^[\w\\{}^_()\[\],.'"+\-*/|=<>!:;，；：、]+$""")
    private val spacedChars = Regex("""^[A-Za-z0-9\s\\{}^_()\[\],.'"+\-*/|=<>!:;，；：、]+$""")
    private val functionStart = Regex("^[A-Za-z][A-Za-z0-9]{0,3}\\(")
    private val operators = Regex("^[=+\\-*/|<>]+$")
    private val numericChars = Regex("""^[0-9\s.,+\-*/^_=<>()\[\]{}|!%:×÷±∓≤≥≠≈∞√°′″·−]+$""")
    private val numericBadEdge = Regex("""^[*/^_=<>,:+]|[+\-*/^_=<>,:−]$""")
    private val letter = Regex("[A-Za-z]")
    private val texSyntax = Regex("""[\\^_{}\[\]]""")
    private val mathOperator = Regex("[=+\\-×÷≤≥≠→←⇒⇔∫∑∏∂√∞∈∉⊂⊃±∓]")

    private fun compactToken(value: String): Boolean {
        if (!compactChars.matches(value)) return false
        return value.any { it !in 'A'..'Z' && it !in 'a'..'z' } ||
            value.length == 1 || value.all { it in 'A'..'Z' } ||
            (value.first() in 'A'..'Z' && value.any { it in 'a'..'z' })
    }

    /** Mirrors the Web closed-dollar policy, including numeric formulas but not $5-$10. */
    private fun isInlineMath(body: String, next: Char?): Boolean {
        if (body.isEmpty() || body.first().isWhitespace() || body.last().isWhitespace()) return false
        if (texSyntax.containsMatchIn(body)) return true
        if (letter.containsMatchIn(body)) {
            if (mathOperator.containsMatchIn(body)) return true
            if (body.none { it.isWhitespace() }) return compactToken(body)
            if (functionStart.containsMatchIn(body) && spacedChars.matches(body) && ')' in body) return true
            val words = body.split(Regex("\\s+"))
            return words.all(::compactToken) && words.withIndex().any { (index, word) ->
                operators.matches(word) || (index < words.lastIndex && word.last() in ",;，；：、:")
            }
        }
        return next !in '0'..'9' && body.any { it in '0'..'9' } &&
            numericChars.matches(body) && !numericBadEdge.containsMatchIn(body)
    }

    fun normalize(source: String): String = preview(source, streaming = false).markdown

    fun normalizeInline(source: String): String = preview(source, streaming = false, forceInlineMath = true).markdown

    fun preview(source: String, streaming: Boolean, mathPipeReplacement: String? = null, forceInlineMath: Boolean = false): Preview {
        val analysis = MarkdownCodeRegions.analyze(source)
        val boundaries = sortedSetOf(0, source.length)
        if (!forceInlineMath) analysis.code.forEach { boundaries += it.start; boundaries += it.end }
        val inlineCode = if (!forceInlineMath) null else BooleanArray(source.length).also { mask ->
            analysis.code.forEach { region -> for (offset in region.start until region.end) mask[offset] = true }
        }
        val inlineFence = if (!forceInlineMath) null else BooleanArray(source.length).also { mask ->
            analysis.code.forEach { region -> if (region.fenced) for (offset in region.start until region.end) mask[offset] = true }
        }
        if (!forceInlineMath) {
            var previousOwner: org.commonmark.node.Node? = null
            analysis.lines.forEach { line ->
                if (line.owner !== previousOwner) boundaries += line.start
                previousOwner = line.owner
            }
        }
        val out = StringBuilder(source.length)
        var pending: String? = null
        var codeIndex = 0
        var lineIndex = 0
        val cuts = boundaries.toList()
        for (index in 0 until cuts.lastIndex) {
            val start = cuts[index]
            val end = cuts[index + 1]
            while (codeIndex < analysis.code.size && analysis.code[codeIndex].end <= start) codeIndex++
            if (!forceInlineMath && analysis.code.getOrNull(codeIndex)?.let { start >= it.start && start < it.end } == true) {
                out.append(source, start, end)
                continue
            }
            while (lineIndex < analysis.lines.size && analysis.lines[lineIndex].end <= start) lineIndex++
            val text = source.substring(start, end)
            val container = if (!forceInlineMath && analysis.lines.getOrNull(lineIndex)?.owner != null)
                MarkdownContainerMath(text, start, analysis.lines, analysis.openings, analysis.explicitParagraphs) else null
            // Block mode hard-cuts code/container ownership. Inline mode masks code instead: fences hard-cut closers, while indentation can remain layout inside explicit math.
            val result = previewProse(text, streaming && end == source.length, mathPipeReplacement, container, forceInlineMath, inlineCode?.copyOfRange(start, end), inlineFence?.copyOfRange(start, end))
            out.append(result.markdown)
            pending = result.pendingMath
        }
        return Preview(out.toString(), pending)
    }


    private val bareUrlStart = Regex("https?://", RegexOption.IGNORE_CASE)

    private fun matchingCloseBrackets(source: String): IntArray {
        val close = IntArray(source.length) { -1 }
        val openings = ArrayDeque<Int>()
        var cursor = 0
        while (cursor < source.length) {
            if (source[cursor] == '\\' && cursor + 1 < source.length) {
                cursor += 2
                continue
            }
            if (source[cursor] == '[') openings.addLast(cursor)
            else if (source[cursor] == ']' && openings.isNotEmpty()) close[openings.removeLast()] = cursor
            cursor++
        }
        return close
    }

    /** Inline link destinations/titles are link syntax, not prose. Query parameters such as
     * `$filter` and `$select` must stay literal even when their text resembles a formula. */
    private fun markdownLinkContentMask(source: String): BooleanArray {
        val mask = BooleanArray(source.length)
        val closeBrackets = matchingCloseBrackets(source)
        bareUrlStart.findAll(source).forEach { match ->
            var end = match.range.last + 1
            val angleDelimited = match.range.first > 0 && source[match.range.first - 1] == '<'
            var parentheses = 0
            while (end < source.length) {
                val char = source[end]
                if (char.isWhitespace() || char == '<' || char == '>' || char == '"' || char == '`') break
                if (!angleDelimited) {
                    if (char == '(') parentheses++
                    if (char == ')') {
                        if (parentheses == 0) break
                        parentheses--
                    }
                }
                end++
            }
            for (index in match.range.first until end) mask[index] = true
        }
        var cursor = 0
        while (cursor < source.length) {
            if (source[cursor] == '[') {
                inlineLinkContentRange(source, cursor, closeBrackets)?.let { range ->
                    range.forEach { mask[it] = true }
                    cursor = range.last
                }
            }
            cursor++
        }
        return mask
    }

    private fun inlineLinkContentRange(source: String, start: Int, closeBrackets: IntArray): IntRange? {
        val close = closeBrackets.getOrElse(start) { -1 }
        if (close < 0 || close + 1 >= source.length || source[close + 1] != '(') return null
        val contentStart = close + 2
        var cursor = contentStart
        var parentheses = 0
        var angle = false
        var quote = 0.toChar()
        while (cursor < source.length) {
            val char = source[cursor]
            if (quote != 0.toChar()) {
                if (char == '\\' && cursor + 1 < source.length) cursor++
                else if (char == quote) quote = 0.toChar()
                cursor++
                continue
            }
            if (angle) {
                if (char == '>') angle = false
                cursor++
                continue
            }
            when (char) {
                '\\' -> cursor += 2
                '<' -> {
                    angle = true
                    cursor++
                }
                '"', '\'' -> {
                    val titleStart = cursor == contentStart || source[cursor - 1].isWhitespace()
                    if (titleStart) quote = char
                    cursor++
                }
                '(' -> {
                    parentheses++
                    cursor++
                }
                ')' -> {
                    if (parentheses == 0) return contentStart until cursor
                    parentheses--
                    cursor++
                }
                else -> cursor++
            }
        }
        return null
    }

    private fun texEscaped(source: String, at: Int): Boolean {
        var cursor = at - 1
        var slashes = 0
        while (cursor >= 0 && source[cursor] == '\\') {
            slashes++
            cursor--
        }
        return slashes % 2 == 1
    }

    private fun flattenInlineMathBody(body: String): String {
        val out = StringBuilder(body.length)
        var comment = false
        var index = 0
        while (index < body.length) {
            val char = body[index]
            if (comment) {
                if (char == '\n' || char == '\r') {
                    comment = false
                    if (out.isNotEmpty() && out.last() != ' ') out.append(' ')
                }
                index++
                continue
            }
            if (char == '%' && !texEscaped(body, index)) {
                comment = true
                index++
                continue
            }
            if (char.isWhitespace()) {
                if (out.isNotEmpty() && out.last() != ' ') out.append(' ')
            } else out.append(char)
            index++
        }
        return out.toString().trim()
    }

    private fun previewProse(source: String, streaming: Boolean, mathPipeReplacement: String?, container: MarkdownContainerMath? = null, forceInlineMath: Boolean = false, opaqueCode: BooleanArray? = null, opaqueFence: BooleanArray? = null): Preview {
        val out = StringBuilder(source.length)
        val linkContent = markdownLinkContentMask(source)
        fun math(body: String, display: Boolean) {
            val repaired = repairMathBody(body)
            val displayBlock = display && !forceInlineMath
            var adapted = if (mathPipeReplacement == null) repaired else repaired.replace("|", mathPipeReplacement)
            val openingAtLineStart = out.substring(out.lastIndexOf("\n") + 1).isBlank()
            if (!displayBlock && openingAtLineStart && ('\n' in adapted || '\r' in adapted)) {
                adapted = flattenInlineMathBody(adapted)
            }
            appendMath(out, adapted, displayBlock)
        }
        // Exact-length backtick runs: a single tick inside a double-tick code span cannot close it.
        // Index once rather than rescanning the remaining transcript for every unmatched opener.
        val nextTicks = mutableMapOf<Int, Int>()
        val lastRun = mutableMapOf<Int, Int>()
        var cursor = source.length - 1
        while (cursor >= 0) {
            if (source[cursor] != '`') { cursor--; continue }
            val end = cursor + 1
            while (cursor >= 0 && source[cursor] == '`') cursor--
            val start = cursor + 1
            val length = end - start
            lastRun.put(length, start)?.let { nextTicks[start] = it }
        }
        val nextFence = opaqueFence?.let { mask ->
            IntArray(source.length + 1) { source.length }.also { next ->
                var fence = source.length
                for (index in source.length - 1 downTo 0) {
                    if (mask[index]) fence = index
                    next[index] = fence
                }
            }
        }
        // Once a closer is absent from a suffix, it is also absent from every later suffix.
        val missingClosers = mutableSetOf<String>()
        fun closer(start: Int, marker: String, limit: Int = source.length): Int {
            val key = marker + '\u0000' + limit
            if (key in missingClosers) return -1
            val end = findCloser(source, start, marker, limit)
            if (end < 0) missingClosers += key
            return end
        }
        fun explicitCloser(start: Int, marker: String): Int = closer(start, marker, nextFence?.get(start) ?: source.length)
        var i = 0
        while (i < source.length) {
            if (linkContent[i] || opaqueCode?.get(i) == true) {
                out.append(source[i++])
                continue
            }
            // Block code is either isolated by CommonMark or masked here for inline/math-only scanning.
            if (source[i] == '`') {
                val end = nextTicks[i]
                if (end != null) {
                    var closeEnd = end
                    while (closeEnd < source.length && source[closeEnd] == '`') closeEnd++
                    out.append(source, i, closeEnd)
                    i = closeEnd
                    continue
                }
                // While tokens can still arrive this may grow into code: do not mark math inside it.
                if (streaming) {
                    out.append(source, i, source.length)
                    break
                }
                // An unmatched run is literal CommonMark, not an opaque tail.
                do { out.append(source[i++]) } while (i < source.length && source[i] == '`')
                continue
            }
            if (source.startsWith("\\(", i) || source.startsWith("\\[", i)) {
                val display = source[i + 1] == '['
                val end = explicitCloser(i + 2, if (display) "\\]" else "\\)")
                if (end >= 0) {
                    val body = source.substring(i + 2, end)
                    if (body.isNotBlank()) {
                        if (display && container != null && !forceInlineMath) out.append(container.display(i, end + 2, body, mathPipeReplacement))
                        else math(body, display)
                        i = end + 2
                        continue
                    }
                }
                if (display && container != null) {
                    val stop = if (end >= 0) end + 2 else source.length
                    out.append(container.literal(i, stop))
                    i = stop
                    continue
                }
                if (streaming && end < 0) return Preview(out.toString(), source.substring(i))
            }
            if (source[i] == '\\' && i + 1 < source.length) {
                out.append(source, i, i + 2)
                i += 2
                continue
            }
            if (source.startsWith("$$", i)) {
                val end = explicitCloser(i + 2, "$$")
                if (container != null && !forceInlineMath) {
                    val stop = if (end >= 0) end + 2 else source.length
                    if (end >= 0 && !forceInlineMath) out.append(container.display(i, stop, source.substring(i + 2, end), mathPipeReplacement))
                    else out.append(container.literal(i, stop))
                    i = stop
                    continue
                }
                if (end >= 0) {
                    val body = source.substring(i + 2, end)
                    if (body.isNotBlank()) math(body, true)
                    else out.append(source, i, end + 2)
                    i = end + 2
                    continue
                }
                if (streaming) return Preview(out.toString(), source.substring(i))
                out.append(source, i, source.length)
                break
            }
            if (source[i] == '$') {
                var end = i + 1
                while (end < source.length && source[end] != '\n') {
                    // A price/literal dollar cannot borrow a later explicit formula's TeX
                    // as evidence for itself. Let the outer scanner handle that opener.
                    if (source.startsWith("\\(", end) || source.startsWith("\\[", end)) break
                    if (source[end] == '\\' && end + 1 < source.length) { end += 2; continue }
                    if (source[end] == '$' || source[end] == '`') break
                    end++
                }
                if (end < source.length && source[end] == '$' && !source.startsWith("$$", end)) {
                    val body = source.substring(i + 1, end)
                    if (isInlineMath(body, source.getOrNull(end + 1))) {
                        math(body, false)
                        i = end + 1
                        continue
                    }
                }
                // A rejected currency candidate must not consume the next formula's opener.
            }
            out.append(source[i++])
        }
        return Preview(out.toString())
    }


    private val mathEnvironmentNames = mapOf(
        "align" to "aligned", "align*" to "aligned",
        "eqnarray" to "aligned", "eqnarray*" to "aligned",
        "equation" to "aligned", "equation*" to "aligned",
        "gather" to "gathered", "gather*" to "gathered",
        "multline" to "gathered", "multline*" to "gathered",
    )

    // The same user-facing macro contract as frontend-next/app/lib/mathText.ts, expressed with
    // delimiter forms supported by JLaTeXMath. Expansion happens before parse so failures do not
    // depend on engine-specific macro state leaking between formulas.
    private val zeroArgumentMathMacros = mapOf(
        "R" to "\\mathbb{R}", "N" to "\\mathbb{N}", "Z" to "\\mathbb{Z}",
        "Q" to "\\mathbb{Q}", "C" to "\\mathbb{C}",
        "dd" to "\\mathrm{d}", "pd" to "\\partial", "eps" to "\\varepsilon",
        "grad" to "\\nabla", "curl" to "\\operatorname{curl}", "laplacian" to "\\nabla^2",
        "E" to "\\mathbb{E}", "Var" to "\\operatorname{Var}", "Cov" to "\\operatorname{Cov}",
        "rank" to "\\operatorname{rank}", "tr" to "\\operatorname{tr}",
        "argmin" to "\\operatorname{argmin}", "argmax" to "\\operatorname{argmax}",
    )

    internal fun repairMathBody(body: String): String {
        var repaired = Regex("\\\\(begin|end)\\{([A-Za-z*]+)\\}").replace(body) { match ->
            val replacement = mathEnvironmentNames[match.groupValues[2]]
            if (replacement == null) match.value else "\\${match.groupValues[1]}{$replacement}"
        }
        repaired = Regex("\\\\(?:label\\s*\\{[^{}]*\\}|nonumber\\b|notag\\b)").replace(repaired, "")
        repaired = Regex("\\\\tag\\*?\\s*\\{([^{}]*)\\}").replace(repaired) { "\\qquad(${it.groupValues[1]})" }
        repaired = rewriteMathMacro(repaired, "norm", 1) { "\\left\\Vert ${it[0]} \\right\\Vert" }
        repaired = rewriteMathMacro(repaired, "abs", 1) { "\\left\\vert ${it[0]} \\right\\vert" }
        repaired = rewriteMathMacro(repaired, "inner", 2) { "\\left\\langle ${it[0]},${it[1]} \\right\\rangle" }
        zeroArgumentMathMacros.forEach { (name, replacement) ->
            repaired = replaceZeroArgumentMathMacro(repaired, name, replacement)
        }
        return repaired
    }

    private fun texCommandActive(source: String, at: Int): Boolean {
        var cursor = at
        var slashes = 0
        while (cursor >= 0 && source[cursor] == '\\') {
            slashes++
            cursor--
        }
        return slashes % 2 == 1
    }

    private fun replaceZeroArgumentMathMacro(source: String, name: String, replacement: String): String {
        val token = "\\" + name
        var search = 0
        var copiedUntil = 0
        var out: StringBuilder? = null
        while (true) {
            val at = source.indexOf(token, search)
            if (at < 0) break
            val end = at + token.length
            if (!texCommandActive(source, at) || source.getOrNull(end)?.isLetter() == true) {
                search = end
                continue
            }
            val builder = out ?: StringBuilder(source.length + replacement.length).also { out = it }
            builder.append(source, copiedUntil, at)
            builder.append(replacement)
            copiedUntil = end
            search = end
        }
        val builder = out ?: return source
        builder.append(source, copiedUntil, source.length)
        return builder.toString()
    }

    private fun rewriteMathMacro(source: String, name: String, arity: Int, replacement: (List<String>) -> String): String {
        var current = source
        repeat(16) {
            val rewritten = rewriteMathMacroOnce(current, name, arity, replacement)
            if (rewritten == current) return current
            current = rewritten
        }
        return current
    }

    private fun rewriteMathMacroOnce(source: String, name: String, arity: Int, replacement: (List<String>) -> String): String {
        val token = "\\" + name
        var search = 0
        while (true) {
            val at = source.indexOf(token, search)
            if (at < 0) return source
            if (!texCommandActive(source, at)) {
                search = at + token.length
                continue
            }
            var cursor = at + token.length
            if (source.getOrNull(cursor)?.isLetter() == true) {
                search = cursor
                continue
            }
            val args = mutableListOf<String>()
            var valid = true
            repeat(arity) {
                while (cursor < source.length && source[cursor].isWhitespace()) cursor++
                if (source.getOrNull(cursor) != '{') {
                    valid = false
                    return@repeat
                }
                val bodyStart = cursor + 1
                var depth = 1
                cursor = bodyStart
                while (cursor < source.length && depth > 0) {
                    if (source[cursor] == '\\' && cursor + 1 < source.length) cursor += 2
                    else {
                        if (source[cursor] == '{') depth++
                        if (source[cursor] == '}') depth--
                        cursor++
                    }
                }
                if (depth != 0) {
                    valid = false
                    return@repeat
                }
                args += source.substring(bodyStart, cursor - 1)
            }
            if (!valid) {
                search = at + token.length
                continue
            }
            return source.replaceRange(at, cursor, replacement(args))
        }
    }

    private fun appendMath(out: StringBuilder, body: String, display: Boolean) {
        if (display) out.append("\n\n$$\n").append(body.trim()).append("\n$$\n\n")
        else out.append("$$").append(body).append("$$")
    }

    private fun findCloser(source: String, start: Int, marker: String, limit: Int = source.length): Int {
        var i = start
        while (i < limit) {
            if (source.startsWith(marker, i)) return i
            if (source[i] == '\\' && i + 1 < source.length) i += 2 else i++
        }
        return -1
    }
}
