package com.socrates.android.ui

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import androidx.compose.foundation.Image
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.socrates.android.data.FeatureItem
import com.socrates.android.data.LibraryResourceKey
import com.socrates.android.data.LibrarySelectionState
import kotlinx.coroutines.CancellationException

/** Reading a row never selects it; selection mode has a single TalkBack checkbox target. */
@Composable
internal fun LibraryFileRow(item: FeatureItem, selecting: Boolean, state: LibrarySelectionState, enabled: Boolean, onOpen: () -> Unit, onToggle: () -> Unit) {
    val key = LibraryResourceKey.from(item)
    val checked = key in state.selection
    val label = libraryFormatLabel(item)
    val glyph = when {
        isLibraryImage(item) -> ReferenceGlyph.Image
        item.raw.optString("kind") == "folder" -> ReferenceGlyph.Folder
        else -> ReferenceGlyph.Document
    }
    val action = if (selecting) Modifier.toggleable(value = checked, enabled = enabled && key != null, role = Role.Checkbox, onValueChange = { onToggle() })
        else Modifier.clickable(enabled = enabled, role = Role.Button, onClick = onOpen)
    val shape = RoundedCornerShape(SocratesDesign.RowRadius)
    Row(Modifier.fillMaxWidth().clip(shape).background(if (selecting && checked) SocratesDesign.PillSelected else Color.Transparent)
        .then(action).heightIn(min = 64.dp).padding(horizontal = 8.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(40.dp).background(SocratesDesign.PhoneControl, CircleShape), contentAlignment = Alignment.Center) {
            ReferenceIcon(glyph, modifier = Modifier.size(20.dp), tint = SocratesDesign.Muted)
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(item.title, maxLines = 2, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodyLarge)
            Text(label, style = MaterialTheme.typography.labelSmall, color = SocratesDesign.Muted)
        }
        if (selecting) {
            val dark = isSystemInDarkTheme()
            val checkedFill = if (dark) Color(0xFFEDEDED) else Color(0xFF181818)
            val uncheckedBorder = if (dark) Color(0xFF5D5D5D) else Color(0xFFCDCDCD)
            Box(Modifier.size(18.dp).border(1.dp, if (checked) checkedFill else uncheckedBorder, RoundedCornerShape(4.dp))
                .background(if (checked) checkedFill else Color.Transparent, RoundedCornerShape(4.dp)), contentAlignment = Alignment.Center) {
                if (checked) ReferenceIcon(ReferenceGlyph.Check, modifier = Modifier.size(13.dp), tint = SocratesDesign.Page)
            }
        } else ReferenceIcon(ReferenceGlyph.ChevronRight, modifier = Modifier.size(14.dp), tint = SocratesDesign.Muted)
    }
}

private data class LibraryImageState(val loading: Boolean = true, val bitmap: Bitmap? = null)

@Composable
internal fun GalleryThumbnail(item: FeatureItem, vm: FeatureViewModel, modifier: Modifier) {
    val rawUrl = item.raw.optString("url")
    val result by key(item.id, rawUrl) {
        produceState(LibraryImageState()) {
            val bitmap = try { vm.thumbnail(item.id, rawUrl) }
            catch (cancelled: CancellationException) { throw cancelled }
            catch (_: Exception) { null }
            value = LibraryImageState(loading = false, bitmap = bitmap)
        }
    }
    Box(modifier.clip(RoundedCornerShape(SocratesDesign.RowRadius)).background(SocratesDesign.Selected), contentAlignment = Alignment.Center) {
        when {
            result.bitmap != null -> Image(result.bitmap!!.asImageBitmap(), contentDescription = null, modifier = Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
            result.loading -> ReferenceIcon(ReferenceGlyph.Image, tint = SocratesDesign.Muted)
            else -> Text("预览不可用", style = MaterialTheme.typography.labelSmall, color = SocratesDesign.Muted)
        }
    }
}

/** Keep the same loading surface through the download AND bitmap decode. */
@Composable
internal fun FileImageReader(title: String, bytes: ByteArray?, loading: Boolean, error: String?, retry: () -> Unit) {
    val decoded by key(bytes) {
        produceState(LibraryImageState(loading = bytes != null)) {
            if (bytes != null) {
                val bitmap = withContext(Dispatchers.Default) {
                    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
                    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return@withContext null
                    var sample = 1
                    while (maxOf(bounds.outWidth, bounds.outHeight) / sample > 2048) sample *= 2
                    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
                }
                value = LibraryImageState(false, bitmap)
            }
        }
    }
    when {
        loading || decoded.loading -> PreviewLoading("正在加载图片…")
        decoded.bitmap != null -> PreviewEntrance {
            ExpandableImage(remember(decoded.bitmap) { decoded.bitmap!!.asImageBitmap() }, title)
        }
        else -> PreviewError(error ?: "无法解码此图片。仍可在对话中附加原文件。", retry)
    }
}
