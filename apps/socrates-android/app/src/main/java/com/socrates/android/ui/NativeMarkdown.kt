package com.socrates.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.text
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.noties.markwon.AbstractMarkwonPlugin
import io.noties.markwon.Markwon
import io.noties.markwon.MarkwonConfiguration
import io.noties.markwon.SoftBreakAddsNewLinePlugin
import io.noties.markwon.core.MarkwonTheme
import io.noties.markwon.ext.latex.JLatexMathPlugin
import io.noties.markwon.ext.strikethrough.StrikethroughPlugin
import io.noties.markwon.ext.tables.TablePlugin
import io.noties.markwon.ext.tasklist.TaskListPlugin
import io.noties.markwon.inlineparser.MarkwonInlineParserPlugin
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.withContext
import java.util.concurrent.Executors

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

/** Native TextView spans, not a WebView. No HTML or JavaScript execution; bounded public HTTPS/data images only. */
@Composable
fun NativeMarkdown(text: String, modifier: Modifier = Modifier, streaming: Boolean = false) {
    val context = LocalContext.current
    val density = LocalDensity.current
    val textPx = with(density) { NativeReadingTypography.bodySizeSp.sp.toPx() }
    val markwon = remember(context, textPx, NativeReadingColors.textPrimary, NativeReadingColors.borderSubtle, NativeReadingColors.codeSurface, SocratesDesign.Link) {
        Markwon.builder(context)
            // Registered before JLatexMathPlugin adds its general-purpose $$ processor.
            .usePlugin(MarkwonInlineParserPlugin.create {
                it.addInlineProcessor(MarkdownTableMath()).addInlineProcessor(MarkdownProseMath())
            })
            .usePlugin(JLatexMathPlugin.create(textPx, textPx * 1.16f) { builder ->
                builder.inlinesEnabled(true).executorService(mathExecutor)
            })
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
                    builder.headingTextSizeMultipliers(floatArrayOf(1.30f, 1.22f, 1.12f, 1.06f, 1f, 1f))
                        .headingBreakHeight(0)
                        .blockMargin(with(density) { 20.dp.roundToPx() })
                        .bulletWidth(with(density) { 4.dp.roundToPx() })
                        .codeTextColor(SocratesDesign.Ink.toArgb())
                        .codeBackgroundColor(NativeReadingColors.codeSurface)
                        .linkColor(SocratesDesign.Link.toArgb())
                        .isLinkUnderlined(false)
                }
            }).build()
    }
    var queued by remember(markwon) { mutableStateOf(MarkdownRenderRevision(text, streaming)) }
    val current = queued.next(text, streaming)
    SideEffect { if (current != queued) queued = current }
    var painted by remember(markwon) { mutableStateOf<PreparedMarkdown?>(null) }
    LaunchedEffect(markwon, current.lineage) {
        // Conflate instead of cancelling every append. Large streams still get a complete frame.
        snapshotFlow { queued }.conflate().collect { version ->
            if (version.lineage != current.lineage) return@collect
            val rendered = withContext(Dispatchers.Default) {
                val parts = MarkdownFences.parts(version.source)
                PreparedMarkdown(version, parts.mapIndexed { index, part ->
                    ensureActive()
                    if (part.language != null) PreparedMarkdownPart(part, null, emptyList())
                    else {
                        val token = MarkdownTables.pipeToken(part.source)
                        val preview = MarkdownSource.preview(part.source, version.streaming && index == parts.lastIndex, token)
                        val blocks = if (preview.markdown.isBlank()) emptyList()
                        else renderMarkdownBlocks(markwon, preview.markdown, token) { ensureActive() }
                        PreparedMarkdownPart(part, preview.pendingMath, blocks)
                    }
                })
            }
            if (queued.accepts(rendered.revision)) painted = rendered
        }
    }
    val parts = painted?.takeIf { current.accepts(it.revision) }?.parts.orEmpty()
    Column(modifier, verticalArrangement = Arrangement.spacedBy(18.dp)) {
        parts.forEach { frame ->
            val part = frame.part
            if (part.language != null) CodePanel(part.source, part.language)
            else {
                if (frame.blocks.isNotEmpty()) NativeMarkdownBlocks(frame.blocks, markwon, Modifier.fillMaxWidth().semantics {
                    this.text = AnnotatedString(part.source.removeSuffix(frame.pendingMath.orEmpty()))
                })
                frame.pendingMath?.let { PendingMathSource(it, streaming) }
            }
        }
    }
}

/** Literal, selectable source while an explicit delimiter is still arriving; never repaired TeX. */
@Composable
private fun PendingMathSource(source: String, streaming: Boolean) {
    Column(Modifier.fillMaxWidth().background(SocratesDesign.Selected, RoundedCornerShape(12.dp)).padding(12.dp)) {
        if (streaming) Text("公式生成中 · 原文", fontSize = 12.sp, color = SocratesDesign.Muted)
        SelectionContainer {
            Text(source, Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(top = 6.dp),
                fontFamily = FontFamily.Monospace, fontSize = 14.sp, lineHeight = 22.sp, color = SocratesDesign.Ink)
        }
    }
}

@Composable
private fun CodePanel(source: String, language: String) {
    val clipboard = LocalClipboardManager.current
    val shape = RoundedCornerShape(SocratesDesign.DialogRadius)
    Column(Modifier.fillMaxWidth().background(SocratesDesign.CodeSurface, shape)
        .border(1.dp, SocratesDesign.LineSubtle, shape)) {
        Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(language.ifBlank { "代码" }, Modifier.weight(1f), fontSize = 12.sp, color = SocratesDesign.Muted)
            SocratesIconButton(onClick = { clipboard.setText(AnnotatedString(source)) }) { ReferenceIcon(ReferenceGlyph.Copy, "复制代码", Modifier.size(16.dp), SocratesDesign.Muted) }
        }
        SocratesDivider()
        SelectionContainer {
            Text(source, Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(16.dp), fontFamily = FontFamily.Monospace, fontSize = 14.sp, lineHeight = 22.sp, color = SocratesDesign.Ink)
        }
    }
}
