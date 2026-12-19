package com.socrates.android.ui

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.drawable.Drawable
import android.os.Handler
import android.os.Looper
import android.util.LruCache
import io.noties.markwon.AbstractMarkwonPlugin
import io.noties.markwon.MarkwonPlugin
import io.noties.markwon.MarkwonVisitor
import io.noties.markwon.core.MarkwonTheme
import io.noties.markwon.ext.latex.JLatexMathBlock
import io.noties.markwon.ext.latex.JLatexMathNode
import io.noties.markwon.image.AsyncDrawable
import io.noties.markwon.image.AsyncDrawableLoader
import io.noties.markwon.image.AsyncDrawableScheduler
import io.noties.markwon.image.AsyncDrawableSpan
import io.noties.markwon.image.ImageSizeResolver
import io.noties.markwon.inlineparser.InlineProcessor
import io.noties.markwon.inlineparser.MarkwonInlineParserPlugin
import org.commonmark.node.Node
import org.commonmark.parser.Parser
import ru.noties.jlatexmath.JLatexMathDrawable
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ExecutorService
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.regex.Pattern

/**
 * Markwon/JLaTeXMath bridge with formula-keyed caching.
 *
 * The stock plugin keys work by each new AsyncDrawable instance. Streaming reparses therefore
 * compile the same completed formula again and flash its raw TeX placeholder. This renderer keeps
 * the parser contract but shares completed bitmap results by normalized TeX + presentation key.
 */
internal class NativeLatexPlugin(
    private val inlineTextSize: Float,
    private val blockTextSize: Float,
    private val textColor: Int,
    private val mathExecutor: ExecutorService,
) : AbstractMarkwonPlugin() {
    private val loader = NativeLatexLoader(inlineTextSize, blockTextSize, textColor, mathExecutor)
    private val inlineResolver = object : ImageSizeResolver() {
        override fun resolveImageSize(drawable: AsyncDrawable): Rect {
            val bounds = drawable.result.bounds
            val canvasWidth = drawable.lastKnownCanvasWidth
            val width = bounds.width()
            if (width > canvasWidth && canvasWidth > 0 && bounds.height() > 0) {
                val ratio = width / bounds.height().toFloat()
                val height = (canvasWidth / ratio + .5f).toInt()
                return Rect(0, 0, canvasWidth, height)
            }
            return Rect(bounds)
        }
    }
    private val blockResolver = object : ImageSizeResolver() {
        override fun resolveImageSize(drawable: AsyncDrawable): Rect {
            val bounds = drawable.result.bounds
            val canvasWidth = drawable.lastKnownCanvasWidth
            val width = bounds.width()
            if (canvasWidth <= 0 || bounds.height() <= 0) return Rect(bounds)
            if (width < canvasWidth) return Rect(0, 0, canvasWidth, bounds.height())
            if (width > canvasWidth) {
                val ratio = width / bounds.height().toFloat()
                val height = (canvasWidth / ratio + .5f).toInt()
                return Rect(0, 0, canvasWidth, height)
            }
            return Rect(bounds)
        }
    }

    override fun configure(registry: MarkwonPlugin.Registry) {
        registry.require(MarkwonInlineParserPlugin::class.java).factoryBuilder()
            .addInlineProcessor(NativeLatexInlineProcessor())
    }

    override fun configureParser(builder: Parser.Builder) {
        builder.customBlockParserFactory(NativeLatexBlockParserFactory())
    }

    override fun configureVisitor(builder: MarkwonVisitor.Builder) {
        builder.on(JLatexMathBlock::class.java) { visitor, block ->
            visitor.blockStart(block)
            val latex = block.latex().orEmpty()
            val start = visitor.length()
            visitor.builder().append(copyableLatex(latex, block = true))
            val drawable = NativeLatexAsyncDrawable(latex, loader, blockResolver, block = true)
            loader.prerenderForBackgroundFrame(drawable)
            visitor.setSpans(start, NativeJLatexMathSpan(visitor.configuration().theme(), drawable, inline = false))
            visitor.blockEnd(block)
        }
        builder.on(JLatexMathNode::class.java) { visitor, node ->
            val latex = node.latex().orEmpty()
            val start = visitor.length()
            visitor.builder().append(copyableLatex(latex, block = false))
            val drawable = NativeLatexAsyncDrawable(latex, loader, inlineResolver, block = false)
            loader.prerenderForBackgroundFrame(drawable)
            visitor.setSpans(start, NativeJLatexMathSpan(visitor.configuration().theme(), drawable, inline = true))
        }
    }

    override fun beforeSetText(textView: android.widget.TextView, markdown: android.text.Spanned) {
        AsyncDrawableScheduler.unschedule(textView)
    }

    override fun afterSetText(textView: android.widget.TextView) {
        AsyncDrawableScheduler.schedule(textView)
    }

    private class NativeLatexInlineProcessor : InlineProcessor() {
        override fun specialCharacter(): Char = '$'
        override fun parse(): Node? {
            val matched = match(INLINE_PATTERN) ?: return null
            return JLatexMathNode().apply { latex(matched.substring(2, matched.length - 2)) }
        }
        private companion object {
            private val INLINE_PATTERN: Pattern = Pattern.compile("(\\${2})([\\s\\S]+?)\\1")
        }
    }

    private class NativeJLatexMathSpan(
        theme: MarkwonTheme,
        drawable: AsyncDrawable,
        private val inline: Boolean,
    ) : AsyncDrawableSpan(theme, drawable, ALIGN_CENTER, false) {
        override fun getSize(paint: Paint, text: CharSequence, start: Int, end: Int, fm: Paint.FontMetricsInt?): Int {
            val async = drawable
            // The hidden copyable TeX can be much wider than the pending indicator. Keep the
            // pre-bitmap layout compact regardless of how much source a selection would copy.
            if (!async.hasResult()) return (paint.measureText(MATH_PLACEHOLDER) + .5f).toInt()
            if (!inline) return super.getSize(paint, text, start, end, fm)
            val bounds = async.bounds
            if (fm != null) {
                // Reserve exactly the formula's own height/depth so its baseline lands on the
                // surrounding text baseline, matching real TeX inline alignment.
                val ratio = inlineBaselineRatio(async)
                val above = (bounds.height() * ratio + .5f).toInt()
                val below = bounds.height() - above
                fm.ascent = -above
                fm.descent = below
                fm.top = fm.ascent
                fm.bottom = fm.descent
            }
            return bounds.right
        }

        override fun draw(canvas: Canvas, text: CharSequence, start: Int, end: Int, x: Float, top: Int, y: Int, bottom: Int, paint: Paint) {
            // Inline math aligns its axis (approximately the bitmap center) with the font math
            // axis above the Latin baseline. The stock center-in-line-box alignment sinks every
            // formula because CJK glyphs optically ride above the line center.
            if (!inline || !drawable.hasResult()) {
                super.draw(canvas, text, start, end, x, top, y, bottom, paint)
                return
            }
            val host = (drawable as? NativeLatexAsyncDrawable)?.hostView
            val availableWidth = if (host != null && host.width > 0) {
                (host.width - host.paddingLeft - host.paddingRight).coerceAtLeast(1)
            } else canvas.width
            drawable.initWithKnownDimensions(availableWidth, paint.textSize)
            val bounds = drawable.bounds
            val translationY = y - bounds.height() * inlineBaselineRatio(drawable)
            val save = canvas.save()
            canvas.translate(x, translationY)
            drawable.draw(canvas)
            canvas.restoreToCount(save)
        }
    }
}


private class NativeLatexBlockParser(private val signs: Int) : org.commonmark.parser.block.AbstractBlockParser() {
    private val block = JLatexMathBlock()
    private val content = StringBuilder()

    override fun getBlock(): org.commonmark.node.Block = block

    override fun tryContinue(state: org.commonmark.parser.block.ParserState): org.commonmark.parser.block.BlockContinue {
        val nextNonSpace = state.nextNonSpaceIndex
        val line = state.line
        if (state.indent < 4 && consume('$', line, nextNonSpace, line.length) == signs &&
            skipSpaces(line, nextNonSpace + signs, line.length) == line.length) {
            return org.commonmark.parser.block.BlockContinue.finished()
        }
        return org.commonmark.parser.block.BlockContinue.atIndex(state.index)
    }

    override fun addLine(line: CharSequence) {
        content.append(line).append('\n')
    }

    override fun closeBlock() {
        block.latex(content.toString())
    }

    companion object {
        fun consume(char: Char, line: CharSequence, start: Int, end: Int): Int {
            var index = start
            while (index < end && line[index] == char) index++
            return index - start
        }
        fun skipSpaces(line: CharSequence, start: Int, end: Int): Int {
            var index = start
            while (index < end && line[index] == ' ') index++
            return index
        }
    }
}

private class NativeLatexBlockParserFactory : org.commonmark.parser.block.AbstractBlockParserFactory() {
    override fun tryStart(
        state: org.commonmark.parser.block.ParserState,
        matchedBlockParser: org.commonmark.parser.block.MatchedBlockParser,
    ): org.commonmark.parser.block.BlockStart? {
        if (state.indent >= 4) return org.commonmark.parser.block.BlockStart.none()
        val nextNonSpace = state.nextNonSpaceIndex
        val line = state.line
        val signs = NativeLatexBlockParser.consume('$', line, nextNonSpace, line.length)
        if (signs < 2) return org.commonmark.parser.block.BlockStart.none()
        if (NativeLatexBlockParser.skipSpaces(line, nextNonSpace + signs, line.length) != line.length) {
            return org.commonmark.parser.block.BlockStart.none()
        }
        return org.commonmark.parser.block.BlockStart.of(NativeLatexBlockParser(signs)).atIndex(line.length + 1)
    }
}

/* The replacement span owns painting and measurement, so its underlying characters can carry
 * selectable/copyable TeX without ever drawing as raw source while the bitmap loads. */
private fun copyableLatex(latex: String, block: Boolean): String =
    (if (block) "\\[" else "\\(") + latex.trim() + (if (block) "\\]" else "\\)")

private fun inlineBaselineRatio(async: AsyncDrawable): Float =
    ((async.result as? RenderedLatexDrawable)?.rendered?.baseLineRatio ?: .75f).coerceIn(0f, 1f)

private const val MATH_PLACEHOLDER = "[公式]"
private const val MAX_BITMAP_PIXELS = 1_500_000
private const val RENDER_SCALE = 2

/** TeX comments end at a physical newline, so cache normalization may collapse spaces/tabs
 * inside each line but must never flatten lines into one. */
private val horizontalLatexWhitespace = Regex("[ \\t]+")
internal fun normalizeNativeLatexKey(source: String): String =
    source.replace("\r\n", "\n").replace('\r', '\n').trim()
        .split('\n')
        .joinToString("\n") { it.trim().replace(horizontalLatexWhitespace, " ") }

internal class NativeLatexAsyncDrawable(
    destination: String,
    loader: AsyncDrawableLoader,
    resolver: ImageSizeResolver,
    val block: Boolean,
) : AsyncDrawable(destination, loader, resolver, null) {
    /** The TextView actually painting this formula. Hardware acceleration shares one window
     * canvas across every view, so the canvas width cannot size spans inside narrow hosts
     * (table cells cap far below the screen width and would clip scaled formulas). */
    var hostView: android.view.View? = null
        private set

    override fun setCallback2(callback: Drawable.Callback?) {
        super.setCallback2(callback)
        hostView = callback as? android.view.View
    }
}

private data class NativeLatexKey(val latex: String, val block: Boolean, val textSize: Float, val color: Int)
private class RenderedLatex(val bitmap: Bitmap, val width: Int, val height: Int, val baseLineRatio: Float)

private class RenderedLatexDrawable(val rendered: RenderedLatex) : Drawable() {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    init { setBounds(0, 0, rendered.width, rendered.height) }
    override fun draw(canvas: Canvas) {
        // The block resolver widens narrow formulas to the TextView width so the span participates
        // in display layout. Bitmap pixels must not stretch into that extra space; center the
        // logical formula instead. Wide formulas whose bounds were shrunk keep the scaled frame.
        val destination = if (bounds.width() > rendered.width && bounds.height() == rendered.height) {
            val left = bounds.left + (bounds.width() - rendered.width) / 2
            Rect(left, bounds.top, left + rendered.width, bounds.top + rendered.height)
        } else bounds
        canvas.drawBitmap(rendered.bitmap, null, destination, paint)
    }
    override fun setAlpha(alpha: Int) { paint.alpha = alpha }
    override fun setColorFilter(colorFilter: android.graphics.ColorFilter?) { paint.colorFilter = colorFilter }
    override fun getOpacity(): Int = android.graphics.PixelFormat.TRANSLUCENT
    override fun getIntrinsicWidth(): Int = rendered.width
    override fun getIntrinsicHeight(): Int = rendered.height
    override fun equals(other: Any?): Boolean = other is RenderedLatexDrawable && other.rendered === rendered
    override fun hashCode(): Int = rendered.hashCode()
}

private val mathWarmStarted = AtomicBoolean(false)

internal fun warmNativeMathRenderer(executor: ExecutorService) {
    if (mathWarmStarted.compareAndSet(false, true)) {
        executor.submit { runCatching { NativeLatexLoader(32f, 32f, Color.BLACK, executor).warmEngine() } }
    }
}

private class NativeLatexLoader(
    private val inlineTextSize: Float,
    private val blockTextSize: Float,
    private val textColor: Int,
    private val executor: ExecutorService,
) : AsyncDrawableLoader() {
    private val handler = Handler(Looper.getMainLooper())

    private class Request(val drawables: MutableList<AsyncDrawable>, val done: CountDownLatch = CountDownLatch(1))

    override fun load(drawable: AsyncDrawable) {
        val key = keyFor(drawable)
        if (installCached(key, drawable)) return
        val request = joinOrStart(key, drawable)
        if (!request.owner) return
        executor.submit { finish(key, request.request, compile(key)) }
    }

    /** Streaming frames are parsed on a background frame before they can paint. Compiling a newly
     * closed formula there is the difference between KaTeX-like replacement and a one-frame
     * "[公式]" flash. Never block the main thread; history restore retains the asynchronous path.
     */
    fun prerenderForBackgroundFrame(drawable: AsyncDrawable) {
        if (Looper.myLooper() == Looper.getMainLooper()) return
        val key = keyFor(drawable)
        if (installCached(key, drawable)) return
        val joined = joinOrStart(key, drawable)
        if (joined.owner) {
            finish(key, joined.request, compile(key))
        } else {
            // A prior frame may already be compiling the same formula. Wait only briefly; if it
            // is unusually expensive the registered async target still completes normally.
            runCatching { joined.request.done.await(400, TimeUnit.MILLISECONDS) }
        }
        installCached(key, drawable)
    }

    private data class JoinedRequest(val request: Request, val owner: Boolean)

    private fun joinOrStart(key: NativeLatexKey, drawable: AsyncDrawable): JoinedRequest = synchronized(lock) {
        val existing = running[key]
        if (existing != null) {
            if (existing.drawables.none { it === drawable }) existing.drawables += drawable
            JoinedRequest(existing, false)
        } else {
            val request = Request(mutableListOf(drawable))
            running[key] = request
            JoinedRequest(request, true)
        }
    }

    private fun installCached(key: NativeLatexKey, drawable: AsyncDrawable): Boolean {
        val rendered = renderedCache.get(key) ?: return false
        // Cache hits are installed synchronously: a reused streaming frame must never paint
        // even one placeholder frame for a formula that was already typeset.
        drawable.setResult(RenderedLatexDrawable(rendered))
        return true
    }

    private fun compile(key: NativeLatexKey): RenderedLatex = runCatching { render(key) }.getOrElse {
        android.util.Log.w("SocratesMath", "Unable to render formula length=${key.latex.length}: ${it.javaClass.simpleName}")
        renderFallback(key)
    }

    private fun finish(key: NativeLatexKey, request: Request, rendered: RenderedLatex) {
        renderedCache.put(key, rendered)
        val targets = synchronized(lock) {
            running.remove(key)
            request.done.countDown()
            request.drawables.toList()
        }
        targets.forEach { target ->
            handler.postAtTime({ target.setResult(RenderedLatexDrawable(rendered)) }, target, android.os.SystemClock.uptimeMillis())
        }
    }

    override fun cancel(drawable: AsyncDrawable) {
        val key = keyFor(drawable)
        synchronized(lock) {
            // A scrolled-away or replaced TextView must not cancel the shared compile. Streaming
            // often replaces a view milliseconds later with the same formula; keeping the request
            // registered lets that replacement join the in-flight compile instead of duplicating it.
            running[key]?.drawables?.removeAll { it === drawable }
        }
        handler.removeCallbacksAndMessages(drawable)
    }

    override fun placeholder(drawable: AsyncDrawable): Drawable? = null

    fun warmEngine() {
        render(NativeLatexKey("x", block = false, textSize = 32f, color = Color.BLACK))
    }

    private fun keyFor(drawable: AsyncDrawable): NativeLatexKey {
        val block = (drawable as? NativeLatexAsyncDrawable)?.block == true
        // Collapse insignificant horizontal whitespace without erasing the physical newlines
        // that terminate TeX comments.
        val latex = normalizeNativeLatexKey(drawable.destination)
        return NativeLatexKey(latex, block, if (block) blockTextSize else inlineTextSize, textColor)
    }

    private fun render(key: NativeLatexKey): RenderedLatex {
        require(key.latex.length <= MarkdownContainerMath.MAX_LENGTH) { "latex too long" }
        // jlatexmath-android is an old static-registry implementation. Keep typesetting serialized
        // even though frame preparation and the fallback executor can otherwise overlap.
        synchronized(engineLock) {
            val source = JLatexMathDrawable.builder(key.latex)
                .textSize(key.textSize)
                .color(key.color)
                .build()
            val width = source.intrinsicWidth.coerceAtLeast(1)
            val height = source.intrinsicHeight.coerceAtLeast(1)
            require(width <= 4096 && height <= 2048 && width * height <= MAX_BITMAP_PIXELS) { "latex dimensions too large" }
            val bitmap = Bitmap.createBitmap(width * RENDER_SCALE, height * RENDER_SCALE, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bitmap)
            canvas.scale(RENDER_SCALE.toFloat(), RENDER_SCALE.toFloat())
            source.setBounds(0, 0, width, height)
            source.draw(canvas)
            val baseLine = runCatching { source.icon().baseLine }.getOrDefault(.75f).coerceIn(0f, 1f)
            return RenderedLatex(bitmap, width, height, baseLine)
        }
    }

    private fun renderFallback(key: NativeLatexKey): RenderedLatex {
        // KaTeX's throwOnError=false contract shows the invalid source instead of leaving a
        // permanent loading placeholder. Keep that fallback bounded and visually secondary.
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            typeface = android.graphics.Typeface.MONOSPACE
            textSize = key.textSize * .82f
            color = Color.argb(170, Color.red(key.color), Color.green(key.color), Color.blue(key.color))
        }
        val oneLine = key.latex.trim().replace(whitespacePattern, " ")
        val maxTextWidth = if (key.block) 2048f else 1024f
        var label = oneLine.ifBlank { "公式" }
        while (label.length > 8 && paint.measureText(label) > maxTextWidth) {
            label = label.dropLast(8).trimEnd() + "…"
        }
        val metrics = paint.fontMetrics
        val horizontalPadding = key.textSize * .35f
        val verticalPadding = key.textSize * .18f
        val width = (paint.measureText(label) + horizontalPadding * 2).toInt().coerceIn(1, 2160)
        val height = (metrics.descent - metrics.ascent + verticalPadding * 2).toInt().coerceIn(1, 512)
        val bitmap = Bitmap.createBitmap(width * RENDER_SCALE, height * RENDER_SCALE, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        canvas.scale(RENDER_SCALE.toFloat(), RENDER_SCALE.toFloat())
        canvas.drawText(label, horizontalPadding, verticalPadding - metrics.ascent, paint)
        return RenderedLatex(bitmap, width, height, .8f)
    }

    private companion object {
        val whitespacePattern = Regex("\\s+")
        val running = HashMap<NativeLatexKey, Request>()
        val lock = Any()
        val engineLock = Any()
        // 24 MiB of decoded formula bitmaps process-wide; entries are supersampled once and
        // then shared by every streaming reparse. sizeOf is KiB, not entry count.
        val renderedCache = object : LruCache<NativeLatexKey, RenderedLatex>(24 * 1024) {
            override fun sizeOf(key: NativeLatexKey, value: RenderedLatex): Int =
                (value.bitmap.byteCount / 1024).coerceAtLeast(1)
        }
    }
}
