package com.socrates.android.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Typeface
import android.text.Spanned
import android.text.method.LinkMovementMethod
import android.text.style.ClickableSpan
import android.view.MotionEvent
import android.util.LruCache
import android.util.TypedValue
import android.view.Gravity
import android.widget.TextView
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.text
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.socrates.android.data.ApiClient
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.URL

internal typealias IntelligentImageLoader = suspend (String) -> Bitmap?
internal val LocalIntelligentImageLoader = compositionLocalOf<IntelligentImageLoader?> { null }

private val intelligentImageBitmapCache = object : LruCache<String, Bitmap>(24 * 1024 * 1024) {
    override fun sizeOf(key: String, value: Bitmap): Int = value.byteCount.coerceAtLeast(1)
}

private fun serverIntelligentImagePath(value: String): Boolean =
    value.startsWith("/api/v2/intelligent-ui/image?") || value.startsWith("/api/intelligent-ui/image?")

internal fun normalizeIntelligentUiImageUrl(raw: String): String? {
    val value = raw.trim()
    if (value.isEmpty() || value.length > 2048 || value.any { it.isISOControl() || it.isWhitespace() }) return null
    if (serverIntelligentImagePath(value)) return value
    return runCatching {
        val url = URL(value)
        if ((url.protocol != "https" && url.protocol != "http") || url.host.isBlank() || url.userInfo != null) null else url.toString()
    }.getOrNull()
}

private suspend fun loadIntelligentImage(context: Context, url: String): Bitmap? = withContext(Dispatchers.IO) {
    val api = if (serverIntelligentImagePath(url)) ApiClient(context) else null
    val cacheKey = if (api != null) api.baseUrl + "|" + url else url
    intelligentImageBitmapCache.get(cacheKey)?.let { return@withContext it }
    runCatching {
        val bytes = if (api != null) {
            api.downloadIntelligentUiImage(url)
        } else {
            MarkdownImagesPlugin.readPublicImage(url)
        }
        MarkdownImagesPlugin.decodeBoundedBitmap(bytes).also { bitmap ->
            intelligentImageBitmapCache.put(cacheKey, bitmap)
        }
    }.getOrNull()
}

private data class IntelligentImageState(
    val bitmap: Bitmap? = null,
    val failed: Boolean = false,
)

@Composable
private fun rememberIntelligentImage(url: String?): IntelligentImageState {
    val context = LocalContext.current
    val overrideLoader = LocalIntelligentImageLoader.current
    val loader: IntelligentImageLoader? = overrideLoader ?: if (url == null) null else {
        { loadIntelligentImage(context.applicationContext, it) }
    }
    val currentLoader = rememberUpdatedState(loader)
    var state by remember(url) { mutableStateOf(IntelligentImageState()) }
    LaunchedEffect(url) {
        if (url == null) {
            state = IntelligentImageState(failed = true)
            return@LaunchedEffect
        }
        val bitmap = runCatching { currentLoader.value?.invoke(url) }.getOrNull()
        state = IntelligentImageState(bitmap = bitmap, failed = bitmap == null)
    }
    return state
}

@Composable
private fun IntelligentImageBox(
    url: String,
    label: String,
    modifier: Modifier = Modifier,
    crop: Boolean = true,
) {
    val state = rememberIntelligentImage(url)
    Box(
        modifier.clip(RoundedCornerShape(16.dp)).background(SocratesDesign.Selected)
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        when {
            state.bitmap != null -> Image(
                bitmap = state.bitmap.asImageBitmap(),
                contentDescription = null,
                modifier = Modifier.fillMaxSize(),
                contentScale = if (crop) ContentScale.Crop else ContentScale.Fit,
            )
            state.failed -> Text("图片不可用", color = SocratesDesign.Faint, style = MaterialTheme.typography.labelSmall)
            else -> Text("图片加载中…", color = SocratesDesign.Faint, style = MaterialTheme.typography.labelSmall)
        }
    }
}


private class IntelligentInlineTextView(context: Context) : TextView(context) {
    var linksEnabled = true

    private fun hasLinkAt(event: MotionEvent): Boolean {
        val content = text as? Spanned ?: return false
        val textLayout = layout ?: return false
        val x = event.x - totalPaddingLeft + scrollX
        val y = event.y - totalPaddingTop + scrollY
        if (y < 0 || y >= textLayout.height) return false
        val line = textLayout.getLineForVertical(y.toInt())
        /* getOffsetForHorizontal clamps blank space after the final glyph to the
           text end. Reject it before span lookup, or a trailing link owns the
           whole remaining width of a row-level control. */
        if (x < textLayout.getLineLeft(line) || x > textLayout.getLineRight(line)) return false
        val offset = textLayout.getOffsetForHorizontal(line, x).coerceIn(0, content.length)
        return content.getSpans(offset, offset, ClickableSpan::class.java).isNotEmpty()
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        /* Let accordion/step/choice parents receive taps outside an actual link while
           preserving destination activation when the tap lands on a link span. */
        if (!linksEnabled || !hasLinkAt(event)) return false
        return super.onTouchEvent(event)
    }
}

private fun intelligentInlineMayHaveMarkup(text: String): Boolean =
    text.contains("http://", ignoreCase = true) || text.contains("https://", ignoreCase = true) ||
        text.any { it in "*_`$[]<>\\~&|" }

@Composable
internal fun IntelligentInlineRichText(
    text: String,
    modifier: Modifier = Modifier,
    color: Color = SocratesDesign.Ink,
    style: TextStyle = LocalTextStyle.current,
    fontWeight: FontWeight? = null,
    maxLines: Int = Int.MAX_VALUE,
    overflow: TextOverflow = TextOverflow.Clip,
    enableLinks: Boolean = true,
    textAlign: TextAlign = TextAlign.Start,
) {
    if (text.isBlank()) {
        Box(modifier)
        return
    }
    if (!intelligentInlineMayHaveMarkup(text)) {
        Text(text, modifier, color = color, style = style, fontWeight = fontWeight, maxLines = maxLines, overflow = overflow, textAlign = textAlign)
        return
    }
    val context = LocalContext.current
    val density = LocalDensity.current
    val textPx = with(density) { style.fontSize.toPx() }
    val markwon = remember(
        context, density, textPx, NativeReadingColors.textPrimary,
        NativeReadingColors.borderSubtle, NativeReadingColors.codeSurface, SocratesDesign.Link,
    ) { createNativeMarkdownMarkwon(context, density, textPx) }
    val normalized = MarkdownSource.normalizeInline(text)
    val renderKey = textPx to normalized
    var rendered by remember(markwon, renderKey) {
        // Plain inline labels are small enough to typeset during composition. Keeping them
        // synchronous avoids a blank first accessibility/frame pass; only formulas continue
        // through the background pre-typesetting path below.
        mutableStateOf(
            if ("$$" in normalized) null
            else markwon.render(markwon.parse(normalized)),
        )
    }
    LaunchedEffect(markwon, renderKey) {
        if (rendered != null) return@LaunchedEffect
        // Parse and pre-typeset off the main thread. In particular, a formula in a
        // caption/field is already cached or compiled before the first painted frame,
        // matching the streaming markdown renderer's no-placeholder contract.
        rendered = withContext(Dispatchers.Default) {
            markwon.render(markwon.parse(normalized))
        }
    }
    val argb = color.toArgb()
    val bold = (fontWeight ?: style.fontWeight)?.let { it.weight >= FontWeight.Medium.weight } == true
    val semanticsText = rendered?.toString() ?: text
    AndroidView(
        modifier = modifier.semantics { this.text = AnnotatedString(semanticsText) },
        factory = { viewContext ->
            IntelligentInlineTextView(viewContext).apply {
                includeFontPadding = false
                setLineSpacing(0f, 1.12f)
            }
        },
        update = { view ->
            view.setTextColor(argb)
            view.setTextSize(TypedValue.COMPLEX_UNIT_PX, textPx)
            view.typeface = if (bold) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
            view.gravity = when (textAlign) {
                TextAlign.End, TextAlign.Right -> Gravity.END
                TextAlign.Center -> Gravity.CENTER_HORIZONTAL
                else -> Gravity.START
            }
            view.setMaxLines(maxLines)
            view.ellipsize = if (overflow == TextOverflow.Ellipsis) android.text.TextUtils.TruncateAt.END else null
            val content = rendered
            if (content != null && view.tag != renderKey) {
                markwon.setParsedMarkdown(view, content)
                view.tag = renderKey
            } else if (content == null && view.tag != null) {
                markwon.setParsedMarkdown(view, android.text.SpannedString(""))
                view.tag = null
            }
            view.linksEnabled = enableLinks
            if (enableLinks) {
                view.movementMethod = LinkMovementMethod.getInstance()
                view.linksClickable = true
            } else {
                view.movementMethod = null
                view.linksClickable = false
            }
            view.isClickable = false
            view.isLongClickable = false
            val hasLinks = enableLinks && (view.text as? Spanned)?.let { content ->
                content.getSpans(0, content.length, ClickableSpan::class.java).isNotEmpty()
            } == true
            view.isFocusable = hasLinks
            view.isFocusableInTouchMode = false
        },
        onRelease = { view -> markwon.setParsedMarkdown(view, android.text.SpannedString("")) },
    )
}

@Composable
internal fun IntelligentImageNode(node: JSONObject, state: MutableMap<String, Any?>) {
    val url = normalizeIntelligentUiImageUrl(resolveText(node.opt("src") ?: node.opt("url"), state)) ?: return
    val alt = resolveText(node.opt("alt") ?: node.opt("imageAlt"), state).ifBlank { "图片" }
    val caption = resolveText(node.opt("caption"), state)
    val imageState = rememberIntelligentImage(url)
    val bitmap = imageState.bitmap
    val ratio = if (bitmap != null && bitmap.height > 0) {
        bitmap.width.toFloat() / bitmap.height.toFloat()
    } else 4f / 3f
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val naturalWidth = bitmap?.let { it.width.dp }
            val widthModifier = if (naturalWidth != null && naturalWidth < maxWidth) {
                Modifier.width(naturalWidth)
            } else Modifier.fillMaxWidth()
            Box(
                widthModifier.aspectRatio(ratio).clip(RoundedCornerShape(16.dp))
                    .background(SocratesDesign.Selected).semantics { contentDescription = alt },
                contentAlignment = Alignment.Center,
            ) {
                when {
                    bitmap != null -> Image(
                        bitmap = bitmap.asImageBitmap(),
                        contentDescription = null,
                        modifier = Modifier.fillMaxSize(),
                        contentScale = ContentScale.Fit,
                    )
                    imageState.failed -> Text("图片不可用", color = SocratesDesign.Faint, style = MaterialTheme.typography.bodySmall)
                    else -> Text("图片加载中…", color = SocratesDesign.Faint, style = MaterialTheme.typography.bodySmall)
                }
            }
        }
        if (caption.isNotBlank()) IntelligentInlineRichText(caption, Modifier.fillMaxWidth(), color = SocratesDesign.Muted)
    }
}

private data class IntelligentGalleryImage(
    val src: String,
    val alt: String,
    val caption: String,
    val sourceUrl: String?,
)

private fun intelligentGalleryImages(node: JSONObject, state: Map<String, Any?>): List<IntelligentGalleryImage> {
    val raw = node.optJSONArray("images") ?: return emptyList()
    val images = mutableListOf<IntelligentGalleryImage>()
    for (index in 0 until minOf(raw.length(), 8)) {
        val item = raw.optJSONObject(index) ?: continue
        val src = normalizeIntelligentUiImageUrl(resolveText(item.opt("src"), state)) ?: continue
        val caption = resolveText(item.opt("caption"), state)
        val alt = resolveText(item.opt("alt"), state).ifBlank { caption }.ifBlank { "图片 ${index + 1}" }
        images += IntelligentGalleryImage(src, alt, caption, intelligentUiSafeExternalUrl(resolveText(item.opt("sourceUrl"), state)))
    }
    return images
}

@Composable
private fun IntelligentGalleryTile(
    image: IntelligentGalleryImage,
    index: Int,
    modifier: Modifier,
    onOpen: () -> Unit,
) {
    val context = LocalContext.current
    Column(modifier, verticalArrangement = Arrangement.spacedBy(5.dp)) {
        IntelligentImageBox(
            image.src,
            image.alt.ifBlank { "预览第 ${index + 1} 张图片" },
            Modifier.fillMaxWidth().aspectRatio(4f / 3f).clickable(role = Role.Button, onClick = onOpen),
        )
        if (image.caption.isNotBlank() || image.sourceUrl != null) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
                if (image.caption.isNotBlank()) {
                    IntelligentInlineRichText(
                        image.caption,
                        Modifier.weight(1f),
                        color = SocratesDesign.Muted,
                        style = MaterialTheme.typography.labelSmall,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                } else Box(Modifier.weight(1f))
                if (image.sourceUrl != null) {
                    Text(
                        "图片来源",
                        color = SocratesDesign.Muted,
                        style = MaterialTheme.typography.labelSmall,
                        modifier = Modifier.clickable(role = Role.Button) {
                            runCatching {
                                context.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(image.sourceUrl)))
                            }
                        },
                    )
                }
            }
        }
    }
}

@Composable
private fun IntelligentImagePreviewDialog(image: IntelligentGalleryImage, onClose: () -> Unit) {
    Dialog(
        onDismissRequest = onClose,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        SyncDialogSystemBars()
        Box(Modifier.fillMaxSize().background(SocratesDesign.Page).windowInsetsPadding(AppSafeInsets)) {
            Column(
                Modifier.fillMaxSize().padding(18.dp),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                IntelligentImageBox(
                    image.src,
                    image.alt,
                    Modifier.fillMaxWidth().weight(1f, fill = true),
                    crop = false,
                )
                if (image.caption.isNotBlank()) {
                    Spacer(Modifier.height(10.dp))
                    IntelligentInlineRichText(image.caption, color = SocratesDesign.Muted, style = MaterialTheme.typography.bodySmall)
                }
            }
            SocratesTextButton(onClose, Modifier.align(Alignment.TopEnd).padding(8.dp)) { Text("关闭") }
        }
    }
}


/** Rebuild the same gallery the web client derives from a completed image_search call. */
internal fun intelligentUiImageSearchNodes(call: JSONObject): List<JSONObject> {
    val results = call.optJSONArray("results") ?: return emptyList()
    val images = org.json.JSONArray()
    var count = 0
    for (index in 0 until minOf(results.length(), 8)) {
        val item = results.optJSONObject(index) ?: continue
        val src = normalizeIntelligentUiImageUrl(item.optString("url")) ?: continue
        if (!serverIntelligentImagePath(src)) continue
        val title = item.optString("title").trim()
        val caption = listOf(item.optString("title"), item.optString("author"), item.optString("license"))
            .map { it.trim() }.filter { it.isNotEmpty() }.joinToString(" · ")
        val image = JSONObject().put("src", src).put("alt", title).put("caption", caption)
        intelligentUiSafeExternalUrl(item.optString("sourceUrl"))?.let { image.put("sourceUrl", it) }
        images.put(image)
        count += 1
    }
    if (count == 0) return emptyList()
    return listOf(JSONObject().put("id", "images").put("type", "image-gallery").put("images", images))
}

@Composable
internal fun IntelligentImageGalleryNode(node: JSONObject, state: MutableMap<String, Any?>) {
    val images = intelligentGalleryImages(node, state)
    if (images.isEmpty()) {
        if (node.has("photoQuery")) Text(if (node.optBoolean("photoDone")) "暂无可用图片。" else "正在查找图片…")
        return
    }
    var selected by remember { mutableStateOf<Int?>(null) }
    val label = resolveText(node.opt("label") ?: node.opt("title"), state)
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (label.isNotBlank()) IntelligentInlineRichText(label, color = SocratesDesign.Muted, style = MaterialTheme.typography.bodySmall)
        val requestedColumns = resolveText(node.opt("columns"), state).toDoubleOrNull()
            ?.takeIf { it.isFinite() }?.let(::intelligentUiRoundHalfUp) ?: if (images.size == 1) 1 else 2
        val columns = requestedColumns.coerceIn(1, 4)
        images.chunked(columns).forEachIndexed { rowIndex, rowImages ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                rowImages.forEachIndexed { columnIndex, image ->
                    val index = rowIndex * columns + columnIndex
                    IntelligentGalleryTile(image, index, Modifier.weight(1f)) { selected = index }
                }
                repeat(columns - rowImages.size) { Spacer(Modifier.weight(1f)) }
            }
        }
    }
    selected?.let { index -> images.getOrNull(index)?.let { IntelligentImagePreviewDialog(it) { selected = null } } }
}

@Composable
internal fun IntelligentEntityNode(
    node: JSONObject,
    childNodes: List<JSONObject>,
    children: Map<String, List<JSONObject>>,
    state: MutableMap<String, Any?>,
    viewState: MutableMap<String, Any?>,
    onPrompt: (String) -> Unit,
) {
    val context = LocalContext.current
    val title = resolveText(node.opt("title"), state)
    val subtitle = resolveText(node.opt("subtitle"), state)
    val description = resolveText(node.opt("description"), state)
    val imageUrl = normalizeIntelligentUiImageUrl(resolveText(node.opt("image"), state))
    val imageAlt = resolveText(node.opt("imageAlt"), state).ifBlank { title }.ifBlank { "实体图片" }
    val fields = node.optJSONArray("fields")
    val action = node.optJSONObject("action")
    val actionLabel = resolveText(node.opt("actionLabel"), state)
    var preview by remember { mutableStateOf(false) }
    if (title.isBlank() && subtitle.isBlank() && description.isBlank() && imageUrl == null && (fields == null || fields.length() == 0) && childNodes.isEmpty()) return

    Column(Modifier.fillMaxWidth().border(1.dp, SocratesDesign.LineSubtle, RoundedCornerShape(16.dp)).padding(12.dp)) {
        val body: @Composable () -> Unit = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (title.isNotBlank()) IntelligentInlineRichText(title, color = SocratesDesign.Ink, fontWeight = FontWeight.Medium, style = MaterialTheme.typography.bodyLarge)
                if (subtitle.isNotBlank()) IntelligentInlineRichText(subtitle, color = SocratesDesign.Muted, style = MaterialTheme.typography.bodySmall)
                if (description.isNotBlank()) NativeMarkdown(description, Modifier.fillMaxWidth())
                if (fields != null) {
                    Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                        for (index in 0 until minOf(fields.length(), 20)) {
                            val field = fields.optJSONObject(index) ?: continue
                            val label = resolveText(field.opt("label"), state)
                            val value = resolveText(field.opt("value"), state)
                            if (label.isBlank() && value.isBlank()) continue
                            Row(Modifier.fillMaxWidth()) {
                                IntelligentInlineRichText(label, Modifier.width(88.dp), color = SocratesDesign.Muted, style = MaterialTheme.typography.labelSmall)
                                IntelligentInlineRichText(value, Modifier.weight(1f), color = SocratesDesign.Ink, style = MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                }
                childNodes.forEach { child -> IntelligentUiNodeView(child, children, state, viewState, onPrompt) }
                if (action != null && actionLabel.isNotBlank()) {
                    SocratesOutlinedButton(onClick = { executeIntelligentUiAction(action, state, onPrompt, context) }) {
                        IntelligentInlineRichText(actionLabel, maxLines = 2, overflow = TextOverflow.Ellipsis, enableLinks = false)
                    }
                }
            }
        }
        if (imageUrl != null) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
                IntelligentImageBox(
                    imageUrl,
                    imageAlt,
                    Modifier.size(96.dp).clickable(role = Role.Button) { preview = true },
                )
                Column(Modifier.weight(1f)) { body() }
            }
        } else {
            body()
        }
    }
    if (preview && imageUrl != null) {
        IntelligentImagePreviewDialog(IntelligentGalleryImage(imageUrl, imageAlt, "", null)) { preview = false }
    }
}
