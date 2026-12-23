package com.socrates.android.ui

import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.text
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.noties.markwon.AbstractMarkwonPlugin
import io.noties.markwon.BlockHandlerDef
import io.noties.markwon.Markwon
import io.noties.markwon.MarkwonConfiguration
import io.noties.markwon.MarkwonVisitor
import io.noties.markwon.SoftBreakAddsNewLinePlugin
import io.noties.markwon.core.MarkwonTheme
import io.noties.markwon.image.AsyncDrawableSpan
import io.noties.markwon.ext.strikethrough.StrikethroughPlugin
import io.noties.markwon.ext.tables.TablePlugin
import io.noties.markwon.ext.tasklist.TaskListPlugin
import io.noties.markwon.inlineparser.MarkwonInlineParserPlugin
import org.commonmark.node.Node
import org.commonmark.node.Paragraph
import org.json.JSONObject
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.withContext
import java.util.concurrent.Executors
import kotlin.math.roundToInt

// Bounded, process-wide pool: a long transcript must not create a thread pool per bubble.
private val mathExecutor = Executors.newFixedThreadPool(2)

private data class PreparedMarkdownPart(
    val part: MarkdownFences.Part,
    val pendingMath: String?,
    val blocks: List<NativeMarkdownBlock>,
)

private data class PreparedMarkdown(
    val revision: MarkdownRenderRevision,
    val parts: List<PreparedMarkdownPart>,
)


/** Reuse immutable span products for blocks whose visible source did not change. Streaming
 * reparses the same tail every tick; without object identity here every native TextView is
 * reset even when the formula bitmap itself is already cached.
 */
private fun reuseRenderedBlocks(previous: List<NativeMarkdownBlock>, rendered: List<NativeMarkdownBlock>): List<NativeMarkdownBlock> =
    rendered.mapIndexed { index, block ->
        previous.getOrNull(index)?.let { reuseRenderedBlock(it, block) } ?: block
    }

private data class SpanFingerprint(val type: String, val start: Int, val end: Int, val flags: Int, val detail: Any?)

private fun spanFingerprint(span: Any, spanned: android.text.Spanned): SpanFingerprint {
    val detail: Any? = when (span) {
        is AsyncDrawableSpan -> span.drawable.let { drawable ->
            if (drawable is NativeLatexAsyncDrawable) listOf(drawable.destination, drawable.block) else drawable.destination
        }
        is io.noties.markwon.core.spans.LinkSpan -> span.link
        is android.text.style.URLSpan -> span.url
        is io.noties.markwon.core.spans.HeadingSpan -> span.level
        is android.text.style.StyleSpan -> span.style
        is android.text.style.TypefaceSpan -> span.family
        is android.text.style.ForegroundColorSpan -> span.foregroundColor
        is android.text.style.BackgroundColorSpan -> span.backgroundColor
        is android.text.style.AbsoluteSizeSpan -> listOf(span.size, span.dip)
        is android.text.style.RelativeSizeSpan -> span.sizeChange
        else -> null
    }
    return SpanFingerprint(
        span.javaClass.name,
        spanned.getSpanStart(span),
        spanned.getSpanEnd(span),
        spanned.getSpanFlags(span),
        detail,
    )
}

private fun sameRenderedSpans(first: android.text.Spanned, second: android.text.Spanned): Boolean {
    if (first.toString() != second.toString()) return false
    fun fingerprints(spanned: android.text.Spanned) = spanned.getSpans(0, spanned.length, Any::class.java)
        // TextViewSpan/ChangeWatcher/SpanController are attachment artifacts added after the
        // immutable render product is installed. Comparing them would make every reused block
        // differ from a not-yet-attached reparse without carrying any Markdown meaning.
        .filterNot { it.javaClass.simpleName in setOf("TextViewSpan", "ChangeWatcher", "SpanController") }
        .map { spanFingerprint(it, spanned) }
        .sortedWith(compareBy<SpanFingerprint> { it.start }.thenBy { it.end }.thenBy { it.type }.thenBy { it.flags })
    return fingerprints(first) == fingerprints(second)
}

private fun sameTable(first: NativeMarkdownBlock.Table, second: NativeMarkdownBlock.Table): Boolean =
    first.rows.size == second.rows.size && first.rows.zip(second.rows).all { (oldRow, newRow) ->
        oldRow.header == newRow.header && oldRow.cells.size == newRow.cells.size &&
            oldRow.cells.zip(newRow.cells).all { (oldCell, newCell) ->
                oldCell.alignment == newCell.alignment && sameRenderedSpans(oldCell.text, newCell.text)
            }
    }

private fun reuseRenderedBlock(previous: NativeMarkdownBlock, rendered: NativeMarkdownBlock): NativeMarkdownBlock = when (rendered) {
    is NativeMarkdownBlock.Prose ->
        if (previous is NativeMarkdownBlock.Prose && sameRenderedSpans(previous.text, rendered.text)) previous else rendered
    is NativeMarkdownBlock.Table ->
        if (previous is NativeMarkdownBlock.Table && sameTable(previous, rendered)) previous else rendered
    is NativeMarkdownBlock.Quote ->
        if (previous is NativeMarkdownBlock.Quote) {
            val children = reuseRenderedBlocks(previous.children, rendered.children)
            if (children.size == previous.children.size && children.indices.all { children[it] === previous.children[it] }) previous
            else rendered.copy(children = children)
        } else rendered
    is NativeMarkdownBlock.ListBlock ->
        if (previous is NativeMarkdownBlock.ListBlock && previous.tight == rendered.tight) {
            val items = rendered.items.mapIndexed { index, item ->
                val oldItem = previous.items.getOrNull(index)
                if (oldItem?.marker == item.marker) {
                    val children = reuseRenderedBlocks(oldItem.children, item.children)
                    if (children.size == oldItem.children.size && children.indices.all { children[it] === oldItem.children[it] }) oldItem
                    else item.copy(children = children)
                } else item
            }
            if (items.size == previous.items.size && items.indices.all { items[it] === previous.items[it] }) previous
            else rendered.copy(items = items)
        } else rendered
}


private fun prepareMarkdownFrame(version: MarkdownRenderRevision, markwon: Markwon, checkpoint: () -> Unit, previous: PreparedMarkdown? = null): PreparedMarkdown {
    val parts = MarkdownFences.parts(version.source)
    return PreparedMarkdown(version, parts.mapIndexed { index, part ->
        checkpoint()
        // Streaming reparses the tail continuously. Completed fenced/prose partitions are exact
        // immutable render products, so reuse them instead of resetting every native TextView span.
        val reusable = previous?.parts?.getOrNull(index)?.takeIf { old ->
            old.part == part && index < parts.lastIndex && index < previous.parts.lastIndex
        }
        if (reusable != null) reusable
        else if (part.language != null) PreparedMarkdownPart(part, null, emptyList())
        else {
            val liveTail = version.streaming && index == parts.lastIndex
            val displayPart = part.copy(source = InternalProtocolMarkup.sanitize(part.source, liveTail))
            val token = MarkdownTables.pipeToken(displayPart.source)
            val preview = MarkdownSource.preview(displayPart.source, liveTail, token)
            val renderedBlocks = if (preview.markdown.isBlank()) emptyList()
            else renderMarkdownBlocks(markwon, preview.markdown, token, checkpoint)
            val blocks = previous?.parts?.getOrNull(index)?.blocks
                ?.let { reuseRenderedBlocks(it, renderedBlocks) } ?: renderedBlocks
            PreparedMarkdownPart(displayPart, preview.pendingMath, blocks)
        }
    })
}

internal fun createNativeMarkdownMarkwon(context: android.content.Context, density: androidx.compose.ui.unit.Density, textPx: Float): Markwon {
    warmNativeMathRenderer(mathExecutor)
    return Markwon.builder(context)
        // Registered before JLatexMathPlugin adds its general-purpose $$ processor.
        .usePlugin(MarkwonInlineParserPlugin.create {
            it.addInlineProcessor(MarkdownTableMath()).addInlineProcessor(MarkdownProseMath())
        })
        .usePlugin(NativeLatexPlugin(textPx * 1.09f, textPx * 1.22f, NativeReadingColors.textPrimary, mathExecutor))
        .usePlugin(MarkdownImagesPlugin.createOwnedFileRewritePlugin())
        .usePlugin(MarkdownImagesPlugin.create(context))
        .usePlugin(TablePlugin.create { theme ->
            // Unsupported/depth-limited subtrees retain the native span fallback, without zebra fills.
            theme.tableBorderColor(NativeReadingColors.borderSubtle).tableBorderWidth(1)
                .tableCellPadding(with(density) { 8.dp.roundToPx() })
                .tableHeaderRowBackgroundColor(android.graphics.Color.TRANSPARENT)
                .tableOddRowBackgroundColor(android.graphics.Color.TRANSPARENT)
                .tableEvenRowBackgroundColor(android.graphics.Color.TRANSPARENT)
        })
        .usePlugin(StrikethroughPlugin.create())
        .usePlugin(TaskListPlugin.create(context))
        // Web uses marked { breaks: true } for both streaming and settled prose.
        // Change only SoftLineBreak rendering, not source, AST ownership or code literals.
        .usePlugin(SoftBreakAddsNewLinePlugin.create())
        .usePlugin(object : AbstractMarkwonPlugin() {
            override fun configureConfiguration(builder: MarkwonConfiguration.Builder) {
                builder.linkResolver { view, link ->
                    val uri = android.net.Uri.parse(link)
                    if (uri.scheme?.lowercase() in setOf("http", "https", "mailto")) {
                        runCatching { view.context.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, uri)) }
                            .onFailure { android.widget.Toast.makeText(view.context, "设备没有可打开此链接的应用。", android.widget.Toast.LENGTH_SHORT).show() }
                    } else android.widget.Toast.makeText(view.context, "不支持打开此类型的链接。", android.widget.Toast.LENGTH_SHORT).show()
                }
            }
            override fun configureTheme(builder: MarkwonTheme.Builder) {
                builder.headingTextSizeMultipliers(floatArrayOf(1.45f, 1.24f, 1.10f, 1f, 1f, 1f))
                    .headingBreakHeight(0)
                    .blockMargin(with(density) { 16.dp.roundToPx() })
                    .bulletWidth(with(density) { 4.dp.roundToPx() })
                    .codeTextColor(SocratesDesign.Muted.toArgb())
                    .codeBackgroundColor(android.graphics.Color.TRANSPARENT)
                    .linkColor(NativeReadingColors.textPrimary)
                    .isLinkUnderlined(true)
            }
            override fun configureVisitor(builder: MarkwonVisitor.Builder) {
                // Keep both paragraph breaks for selection, but give the blank separator
                // less height than a line of prose. Headings retain their wider lead-in.
                builder.blockHandler(object : BlockHandlerDef() {
                    override fun blockEnd(visitor: MarkwonVisitor, node: Node) {
                        super.blockEnd(visitor, node)
                        if (node is Paragraph && node.next is Paragraph) {
                            visitor.setSpans(visitor.length() - 1, android.text.style.RelativeSizeSpan(.55f))
                        }
                    }
                })
                // Markwon's stock inline-code visitor inserts two NBSPs into the selectable text
                // to fake CSS padding. Web padding is visual-only, so keep the text faithful.
                builder.on(org.commonmark.node.Code::class.java) { visitor, code ->
                    val start = visitor.length()
                    visitor.builder().append(code.literal)
                    visitor.setSpansForNodeOptional(code, start)
                }
            }
        }).build()
}

/** Native TextView spans, not a WebView. No HTML or JavaScript execution; bounded public HTTPS/data images only. */
@Composable
fun NativeMarkdown(text: String, modifier: Modifier = Modifier, streaming: Boolean = false, onPrompt: (String) -> Unit = {}, toolRecords: List<JSONObject> = emptyList()) {
    val context = LocalContext.current
    val density = LocalDensity.current
    val textPx = with(density) { NativeReadingTypography.bodySizeSp.sp.toPx() }
    val markwon = remember(context, density, textPx, NativeReadingColors.textPrimary, NativeReadingColors.borderSubtle, NativeReadingColors.codeSurface, SocratesDesign.Link) {
        createNativeMarkdownMarkwon(context, density, textPx)
    }
    var queued by remember(markwon) { mutableStateOf(MarkdownRenderRevision(text, streaming)) }
    val current = queued.next(text, streaming)
    SideEffect { if (current != queued) queued = current }
    var painted by remember(markwon) {
        // Small first frames are cheap enough to render synchronously; this avoids a blank
        // bubble or a missing pending-formula status before the background pipeline runs.
        mutableStateOf(if (text.length <= 4096) prepareMarkdownFrame(MarkdownRenderRevision(text, streaming), markwon, {}) else null)
    }
    LaunchedEffect(markwon, current.lineage) {
        // Conflate instead of cancelling every append. Large streams still get a complete frame.
        snapshotFlow { queued }.conflate().collect { version ->
            if (version.lineage != current.lineage) return@collect
            val rendered = withContext(Dispatchers.Default) {
                prepareMarkdownFrame(version, markwon, { ensureActive() }, painted)
            }
            if (queued.accepts(rendered.revision)) painted = rendered
        }
    }
    val parts = painted?.takeIf { current.accepts(it.revision) }?.parts.orEmpty()
    Column(modifier, verticalArrangement = Arrangement.spacedBy(16.dp)) {
        parts.forEachIndexed { partIndex, frame ->
            val part = frame.part
            if (part.language != null) {
                val language = part.language.substringBefore(' ').trim().lowercase()
                when {
                    language == "mermaid" -> FigurePanel(part.source, language, onPrompt, canPreview = !streaming || part.closed)
                    language in figureLanguages -> {
                        if (streaming && !part.closed && !(language == "svg" && part.source.contains(Regex("<svg\\b", RegexOption.IGNORE_CASE)))) PendingFigurePanel(language)
                        else FigurePanel(part.source, language, onPrompt)
                    }
                    language in surfaceLanguages -> {
                        if (streaming && !part.closed) PendingFigurePanel(language)
                        else if (language == "openui") UnsupportedSurfacePanel(part.source)
                        else IntelligentUiSurface(part.source, onPrompt, toolRecords)
                    }
                    else -> CodePanel(part.source, part.language)
                }
            } else {
                if (frame.blocks.isNotEmpty()) NativeMarkdownBlocks(
                    frame.blocks,
                    markwon,
                    Modifier.fillMaxWidth().semantics {
                        this.text = AnnotatedString(part.source.removeSuffix(frame.pendingMath.orEmpty()))
                    },
                    streamingCaret = streaming && partIndex == parts.lastIndex && frame.pendingMath == null,
                    animateEntrances = streaming,
                )
                frame.pendingMath?.let { PendingMathSource(streaming) }
            }
        }
    }
}


// Mermaid arrows begin with "--"; they must not be treated as SQL comments.
private val mermaidTokens = Regex(
    """(%%[^\r\n]*)|(\[[^\[\]\r\n]*\]|\([^()\r\n]*\)|\{[^{}\r\n]*\})|\b(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram|erDiagram|gantt|pie|journey|mindmap|timeline|subgraph|end|participant|actor|direction)\b|(-->>|->>|-->|---|-\.->|==>|===|->)"""
)

private fun highlightedCode(source: String, language: String, dark: Boolean): AnnotatedString {
    val normalized = language.substringBefore(' ').lowercase()
    val keywords = when (normalized) {
        "kotlin", "kt", "java", "scala" -> "abstract|as|break|case|catch|class|const|continue|data|do|else|enum|extends|final|finally|for|fun|if|implements|import|interface|is|null|object|override|package|private|protected|public|return|sealed|static|super|suspend|this|throw|try|typealias|val|var|when|while"
        "js", "javascript", "jsx", "ts", "typescript", "tsx" -> "async|await|break|case|catch|class|const|continue|default|delete|do|else|enum|export|extends|false|finally|for|from|function|if|implements|import|in|instanceof|interface|let|new|null|of|private|protected|public|readonly|return|static|super|switch|this|throw|true|try|type|typeof|undefined|var|void|while|yield"
        "py", "python" -> "and|as|assert|async|await|break|class|continue|def|del|elif|else|except|False|finally|for|from|global|if|import|in|is|lambda|None|nonlocal|not|or|pass|raise|return|True|try|while|with|yield"
        "sql" -> "select|insert|update|delete|from|where|join|left|right|inner|outer|group|by|order|having|limit|offset|create|alter|drop|table|index|values|into|set|and|or|not|null|as|on|union|all|distinct"
        "bash", "sh", "shell", "zsh" -> "if|then|else|elif|fi|for|while|do|done|case|esac|function|in|echo|cd|export|local|return|exit"
        else -> "class|function|return|if|else|for|while|import|export|public|private|null|true|false"
    }
    val hashComment = if (normalized in setOf("py", "python", "bash", "sh", "shell", "zsh", "yaml", "yml", "toml")) "|#[^\\n]*" else ""
    val mermaid = normalized == "mermaid"
    val pattern = if (mermaid) mermaidTokens else Regex("""(/\*[\s\S]*?\*/|//[^\n]*|--[^\n]*$hashComment)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\\n])*`)|\b($keywords)\b|\b(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\b""")
    val commentColor = SocratesDesign.Muted
    val stringColor = if (mermaid) Color(if (dark) 0xFFBBD581 else 0xFF5A6A22) else Color(if (dark) 0xFF82CF99 else 0xFF176638)
    val keywordColor = if (mermaid) Color(if (dark) 0xFF8ED1ED else 0xFF1E5E77) else Color(if (dark) 0xFFC5A3FF else 0xFF8839B3)
    val numberColor = Color(if (dark) 0xFFF4D784 else if (mermaid) 0xFF684F14 else 0xFF8A4708)
    val result = AnnotatedString.Builder(source)
    pattern.findAll(source).forEach { match ->
        val start = match.range.first
        val end = match.range.last + 1
        when {
            match.groupValues[1].isNotEmpty() -> result.addStyle(SpanStyle(color = commentColor, fontStyle = FontStyle.Italic), start, end)
            match.groupValues[2].isNotEmpty() -> result.addStyle(SpanStyle(color = stringColor), start, end)
            match.groupValues[3].isNotEmpty() -> result.addStyle(SpanStyle(color = keywordColor), start, end)
            match.groupValues[4].isNotEmpty() -> result.addStyle(SpanStyle(color = numberColor), start, end)
        }
    }
    return result.toAnnotatedString()
}

private val figureLanguages = setOf("plot", "html", "viz", "svg")
private val surfaceLanguages = setOf("socrates-ui", "sui", "openui")

private fun figureTitle(language: String) = when (language) {
    "plot" -> "函数图像"
    "mermaid" -> "Mermaid 图表"
    "svg" -> "矢量图"
    else -> "可视化"
}


@Composable
private fun UnsupportedSurfacePanel(source: String) {
    var showSource by remember(source) { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth().background(SocratesDesign.CardSurface, RoundedCornerShape(SocratesDesign.PanelRadius))
        .border(1.dp, SocratesDesign.LineSubtle, RoundedCornerShape(SocratesDesign.PanelRadius)).padding(14.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            ReferenceIcon(ReferenceGlyph.Tap, null, Modifier.size(18.dp), tint = SocratesDesign.Muted)
            Spacer(Modifier.width(8.dp))
            Column(Modifier.weight(1f)) {
                Text("交互式 OpenUI 内容", fontSize = 12.sp, lineHeight = 18.sp, color = SocratesDesign.Muted)
                Text("当前 Android 版本暂不能运行这类交互组件，已使用安全文本降级。",
                    fontSize = 14.sp, lineHeight = 20.sp, color = SocratesDesign.Ink)
            }
        }
        Spacer(Modifier.height(8.dp))
        SocratesTextButton(
            onClick = { showSource = !showSource },
            contentPadding = PaddingValues(horizontal = 0.dp, vertical = 4.dp),
        ) {
            Text(if (showSource) "隐藏源码" else "查看源码", fontSize = 14.sp, lineHeight = 20.sp, color = SocratesDesign.Link)
            Spacer(Modifier.width(4.dp))
            val rotation by animateFloatAsState(if (showSource) 90f else 0f, SocratesMotion.enter(SocratesMotion.FastMillis), label = "openui source disclosure")
            ReferenceIcon(ReferenceGlyph.ChevronRight, null, Modifier.size(14.dp).graphicsLayer { rotationZ = rotation }, tint = SocratesDesign.Link)
        }
        if (showSource) {
            Spacer(Modifier.height(4.dp))
            SelectionContainer {
                Text(source, fontFamily = FontFamily.Monospace, fontSize = 14.sp, lineHeight = 20.sp, color = SocratesDesign.Ink)
            }
        }
    }
}

/** A compact 76dp track inside independent full-size touch targets. */
@Composable
private fun MermaidHeader(source: String, showSource: Boolean, canPreview: Boolean, onSelect: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 52.dp).padding(start = 16.dp, end = 2.dp),
        verticalAlignment = Alignment.CenterVertically) {
        ReferenceIcon(ReferenceGlyph.Tap, null, Modifier.size(24.dp), SocratesDesign.Muted)
        Text("Mermaid", Modifier.weight(1f).padding(start = 4.dp), fontSize = 12.sp, lineHeight = 18.sp,
            color = SocratesDesign.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        TranscriptCopyButton(source, "复制源码", SocratesDesign.Ink, iconSize = 24.dp)
        val thumb = animateDpAsState(if (showSource) 2.dp else 35.dp,
            SocratesMotion.enter(SocratesMotion.FastMillis), label = "mermaid tab")
        Box(Modifier.size(SocratesDesign.Touch * 2, SocratesDesign.Touch).selectableGroup(),
            contentAlignment = Alignment.Center) {
            Box(Modifier.size(76.dp, 36.dp).background(SocratesDesign.LineSubtle, CircleShape),
                contentAlignment = Alignment.CenterStart) {
                Box(Modifier.offset { IntOffset(thumb.value.roundToPx(), 0) }.size(39.dp, 32.dp)
                    .background(SocratesDesign.FloatSurface, CircleShape))
            }
            Row {
                listOf(true, false).forEach { code ->
                    val enabled = code || canPreview
                    val selected = code == showSource
                    Box(Modifier.size(SocratesDesign.Touch).clip(CircleShape)
                        .selectable(selected, enabled = enabled, role = Role.Tab) { onSelect(code) },
                        contentAlignment = Alignment.Center) {
                        ReferenceIcon(if (code) ReferenceGlyph.Terminal else ReferenceGlyph.Play,
                            if (code) "源码" else "预览", Modifier.offset(x = if (code) 5.dp else (-5).dp).size(16.dp),
                            when {
                                !enabled -> SocratesDesign.Disabled
                                selected -> SocratesDesign.Ink
                                else -> SocratesDesign.Muted
                            })
                    }
                }
            }
        }
    }
}

/** Source and preview share one frame. Only the selected preview creates a restricted renderer. */
@Composable
private fun FigurePanel(source: String, language: String, onPrompt: (String) -> Unit = {}, canPreview: Boolean = true) {
    val mermaid = language == "mermaid"
    val clipboard = LocalClipboardManager.current
    val haptic = LocalHapticFeedback.current
    var showSource by rememberSaveable(source, language) { mutableStateOf(mermaid) }
    val sourceScroll = rememberScrollState()
    var expanded by remember(source, language) { mutableStateOf(false) }
    var renderRevision by remember(source, language) { mutableStateOf(0) }
    var menu by remember(source, language) { mutableStateOf(false) }
    var menuAnchor by remember(source, language) { mutableStateOf(Offset.Zero) }
    val shape = RoundedCornerShape(SocratesDesign.FigureRadius)
    fun openMenu(feedback: Boolean = true, anchor: Offset? = null) {
        if (anchor != null) menuAnchor = anchor
        if (feedback) haptic.performHapticFeedback(HapticFeedbackType.LongPress)
        menu = true
    }
    val repair = {
        onPrompt("这个 $language 可视化无法渲染。请修复它，并返回一个完整、自包含的 `$language` 代码块：\n\n```$language\n${source.take(1500)}\n```")
    }
    Box(Modifier.fillMaxWidth()) {
        Column(Modifier.fillMaxWidth().clip(shape)
            .background(if (mermaid) SocratesDesign.CodeSurface else SocratesDesign.CardSurface)
            .border(1.dp, SocratesDesign.LineSubtle, shape)
            .pointerInput(source, language) { detectTapGestures(onLongPress = { openMenu(anchor = it) }) }
            .semantics {
                customActions = listOfNotNull(
                    if (mermaid) null else CustomAccessibilityAction(if (showSource) "预览" else "源码") { showSource = !showSource; true },
                    if (mermaid) null else CustomAccessibilityAction("复制源码") { clipboard.setText(AnnotatedString(source)); true },
                    if (showSource) null else CustomAccessibilityAction("重新加载") { renderRevision++; true },
                    if (!canPreview) null else CustomAccessibilityAction("展开") { expanded = true; true },
                )
            }
            .testTag("markdown-figure")) {
            if (mermaid) MermaidHeader(source, showSource, canPreview) { showSource = it }
            if (showSource) {
                val dark = isSystemInDarkTheme()
                val displayed = remember(source, language, dark) {
                    if (mermaid) highlightedCode(source, language, dark) else AnnotatedString(source)
                }
                // Fenced source usually ends in a newline. It already supplies the final
                // line of padding; keep the newline itself for native selection and copy.
                val inset = if (!mermaid) Modifier.padding(14.dp) else Modifier.padding(
                    start = 16.dp, end = 16.dp, top = 8.dp, bottom = if (source.endsWith('\n')) 0.dp else 16.dp)
                SelectionContainer {
                    Text(displayed, Modifier.fillMaxWidth().horizontalScroll(sourceScroll).then(inset),
                        fontFamily = FontFamily.Monospace, fontSize = 14.sp, lineHeight = if (mermaid) 18.sp else 20.sp,
                        color = SocratesDesign.Ink)
                }
            } else key(renderRevision) {
                RichResultView(
                    JSONObject().put("kind", "figure").put("language", language).put("source", source),
                    language,
                    onLongPressAt = { openMenu(false, it) },
                    onShowSource = { showSource = true }, onRepair = repair,
                )
            }
        }
        fun action(run: () -> Unit) {
            menu = false
            run()
        }
        Box(Modifier.offset { IntOffset(menuAnchor.x.roundToInt(), menuAnchor.y.roundToInt()) }) {
            SocratesMenu(menu, { menu = false }, modifier = Modifier.width(230.dp), alignEnd = false, pointerAnchor = true) {
            SocratesMenuItem({ Text(if (showSource) "预览" else "源码") }, { action { showSource = !showSource } }, enabled = canPreview,
                leadingIcon = { ReferenceIcon(if (showSource) ReferenceGlyph.Eye else ReferenceGlyph.Document, null, Modifier.size(18.dp), tint = SocratesDesign.Muted) })
            SocratesMenuItem({ Text("复制源码") }, { action { clipboard.setText(AnnotatedString(source)) } },
                leadingIcon = { ReferenceIcon(ReferenceGlyph.Copy, null, Modifier.size(18.dp), tint = SocratesDesign.Muted) })
            SocratesMenuItem({ Text("重新加载") }, { action { renderRevision++ } }, enabled = !showSource,
                leadingIcon = { ReferenceIcon(ReferenceGlyph.Refresh, null, Modifier.size(18.dp), tint = SocratesDesign.Muted) })
            SocratesMenuItem({ Text("展开") }, { action { expanded = true } }, enabled = canPreview,
                leadingIcon = { ReferenceIcon(ReferenceGlyph.Expand, null, Modifier.size(18.dp), tint = SocratesDesign.Muted) })
            }
        }
    }
    if (expanded) androidx.compose.ui.window.Dialog(
        onDismissRequest = { expanded = false },
        properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false),
    ) {
        NativeSurfaceEntrance(distance = 6.dp, duration = 180, initialScale = .98f) {
            Column(Modifier.fillMaxWidth().fillMaxHeight(.86f).padding(horizontal = 12.dp)
                .background(SocratesDesign.FloatSurface, RoundedCornerShape(SocratesDesign.DialogRadius)).padding(10.dp)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(figureTitle(language), Modifier.weight(1f).padding(start = 10.dp), fontSize = 16.sp, lineHeight = 24.sp, color = SocratesDesign.Ink)
                    SocratesIconButton(onClick = { expanded = false }) { ReferenceIcon(ReferenceGlyph.Close, "关闭图形") }
                }
                RichResultView(JSONObject().put("kind", "figure").put("language", language).put("source", source), language, expanded = true,
                        onShowSource = { expanded = false; showSource = true }, onRepair = repair)
            }
        }
    }
}

@Composable
private fun PendingFigurePanel(language: String) {
    Row(Modifier.fillMaxWidth().background(SocratesDesign.CardSurface, RoundedCornerShape(SocratesDesign.PanelRadius))
        .border(1.dp, SocratesDesign.LineSubtle, RoundedCornerShape(SocratesDesign.PanelRadius)).padding(16.dp),
        verticalAlignment = Alignment.CenterVertically) {
        BrandLoading(Modifier.size(24.dp), size = 20.dp, label = "正在渲染${figureTitle(language)}")
        Spacer(Modifier.width(12.dp))
        Text("正在渲染${figureTitle(language)}…", color = SocratesDesign.Muted, fontSize = 14.sp)
    }
}

/** Match the Web streaming contract: incomplete TeX is withheld until it can be typeset. */
@Composable
private fun PendingMathSource(streaming: Boolean) {
    if (streaming) Text("公式生成中 ⋯", Modifier.fillMaxWidth().padding(horizontal = 2.dp, vertical = 3.dp),
        fontSize = 12.sp, lineHeight = 18.sp, color = SocratesDesign.Muted)
}

@Composable
private fun CodePanel(source: String, language: String) {
    // A streaming append must neither close the reader nor reset either viewport.
    var expanded by remember(language) { mutableStateOf(false) }
    val dark = isSystemInDarkTheme()
    val code = remember(source, language, dark) { highlightedCode(source, language, dark) }
    val title = language.substringBefore(' ').ifBlank { "代码" }
    val shape = RoundedCornerShape(SocratesDesign.FigureRadius)
    Column(Modifier.fillMaxWidth().background(SocratesDesign.CodeSurface, shape)
        .border(1.dp, SocratesDesign.LineSubtle, shape)) {
        Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            ReferenceIcon(ReferenceGlyph.Code, null, Modifier.size(18.dp), SocratesDesign.Ink)
            Text(title, Modifier.weight(1f).padding(start = 7.dp), style = MaterialTheme.typography.labelMedium,
                maxLines = 1, overflow = TextOverflow.Ellipsis, color = SocratesDesign.Ink)
            SocratesIconButton(onClick = { expanded = true }) {
                ReferenceIcon(ReferenceGlyph.Expand, "展开代码", Modifier.size(17.dp), SocratesDesign.Ink)
            }
            TranscriptCopyButton(source, "复制代码", SocratesDesign.Ink)
        }
        CodeBody(code)
    }
    if (expanded) Dialog(
        onDismissRequest = { expanded = false },
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        SyncDialogSystemBars()
        NativeSurfaceEntrance(Modifier.fillMaxSize(), background = SocratesDesign.CodeSurface, initialScale = .98f) {
            Column(Modifier.fillMaxSize().windowInsetsPadding(AppSafeInsets)) {
                Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 6.dp, top = 4.dp),
                    verticalAlignment = Alignment.CenterVertically) {
                    Text(title, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium,
                        maxLines = 1, overflow = TextOverflow.Ellipsis, color = SocratesDesign.Ink)
                    TranscriptCopyButton(source, "复制代码", SocratesDesign.Ink)
                    SocratesIconButton(onClick = { expanded = false }) {
                        ReferenceIcon(ReferenceGlyph.Close, "关闭代码预览", Modifier.size(20.dp), SocratesDesign.Ink)
                    }
                }
                Box(Modifier.weight(1f).verticalScroll(rememberScrollState())) { CodeBody(code) }
            }
        }
    }
}

@Composable
private fun CodeBody(code: AnnotatedString) {
    SelectionContainer {
        Text(code, Modifier.fillMaxWidth().horizontalScroll(rememberScrollState())
            .padding(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 16.dp),
            fontFamily = FontFamily.Monospace, fontSize = 14.sp, lineHeight = 20.sp, color = SocratesDesign.Ink)
    }
}
