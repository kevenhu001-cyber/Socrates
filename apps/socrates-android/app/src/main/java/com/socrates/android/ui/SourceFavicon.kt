package com.socrates.android.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.LruCache
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.produceState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.socrates.android.data.ApiClient
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

private object SourceFaviconStore {
    private val clients = HashMap<String, ApiClient>()
    private val bitmaps = LruCache<String, Bitmap>(96)
    private val misses = HashMap<String, Long>()
    private val locks = HashMap<String, Mutex>()

    @Synchronized private fun client(context: Context, baseUrl: String): ApiClient =
        clients.getOrPut(baseUrl) { ApiClient(context.applicationContext, baseUrl) }

    @Synchronized private fun cached(key: String): Bitmap? = bitmaps.get(key)
    @Synchronized private fun missed(key: String, now: Long): Boolean =
        misses[key]?.let { now - it < 5 * 60 * 1000L } == true
    @Synchronized private fun store(key: String, bitmap: Bitmap?, now: Long) {
        if (bitmap == null) misses[key] = now else { misses.remove(key); bitmaps.put(key, bitmap) }
    }
    @Synchronized private fun lock(key: String): Mutex = locks.getOrPut(key) { Mutex() }

    suspend fun load(context: Context, baseUrl: String, sourceUrl: String): Bitmap? {
        val key = "$baseUrl|$sourceUrl"
        val now = System.currentTimeMillis()
        if (missed(key, now)) return null
        cached(key)?.let { return it }
        return lock(key).withLock {
            val lockedNow = System.currentTimeMillis()
            if (missed(key, lockedNow)) return@withLock null
            cached(key)?.let { return@withLock it }
            val bitmap = withContext(Dispatchers.IO) {
                runCatching {
                    val bytes = client(context, baseUrl).downloadFavicon(sourceUrl)
                    decodeIcon(bytes)
                }.getOrNull()
            }
            store(key, bitmap, lockedNow)
            bitmap
        }
    }
}

private fun decodeIcon(bytes: ByteArray): Bitmap? {
    val raster = extractIcoPng(bytes) ?: bytes
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(raster, 0, raster.size, bounds)
    if (bounds.outWidth !in 1..1024 || bounds.outHeight !in 1..1024) return null
    val options = BitmapFactory.Options().apply {
        var sample = 1
        while (bounds.outWidth / (sample * 2) >= 96 && bounds.outHeight / (sample * 2) >= 96) sample *= 2
        inSampleSize = sample
    }
    return BitmapFactory.decodeByteArray(raster, 0, raster.size, options)
}

/** Many .ico files embed a PNG rather than a legacy BMP. Android decodes the
 * embedded payload directly; unsupported BMP entries safely fall back to the
 * monogram instead of exposing an error in the transcript. */
private fun extractIcoPng(bytes: ByteArray): ByteArray? {
    if (bytes.size < 6 || bytes[0] != 0.toByte() || bytes[1] != 0.toByte()) return null
    val count = (bytes[4].toInt() and 0xff) or ((bytes[5].toInt() and 0xff) shl 8)
    if (count !in 1..16) return null
    for (index in 0 until count) {
        val entry = 6 + index * 16
        if (entry + 16 > bytes.size) break
        val size = littleEndianInt(bytes, entry + 8)
        val offset = littleEndianInt(bytes, entry + 12)
        if (size <= 8 || offset < 0 || offset + size > bytes.size) continue
        if (bytes[offset] == 0x89.toByte() && bytes[offset + 1] == 0x50.toByte() &&
            bytes[offset + 2] == 0x4e.toByte() && bytes[offset + 3] == 0x47.toByte()) {
            return bytes.copyOfRange(offset, offset + size)
        }
    }
    return null
}

private fun littleEndianInt(bytes: ByteArray, offset: Int): Int =
    (bytes[offset].toInt() and 0xff) or
        ((bytes[offset + 1].toInt() and 0xff) shl 8) or
        ((bytes[offset + 2].toInt() and 0xff) shl 16) or
        ((bytes[offset + 3].toInt() and 0xff) shl 24)

@Composable
internal fun SourceFavicon(host: String, sourceUrl: String?, baseUrl: String, size: Dp = 22.dp) {
    val context = LocalContext.current
    val bitmap = produceState<Bitmap?>(null, sourceUrl, baseUrl) {
        if (!sourceUrl.isNullOrBlank()) value = SourceFaviconStore.load(context, baseUrl, sourceUrl)
    }.value
    Box(Modifier.size(size).clip(CircleShape).background(SocratesDesign.Selected), contentAlignment = Alignment.Center) {
        if (bitmap != null) {
            Image(bitmap.asImageBitmap(), contentDescription = null, modifier = Modifier.size(size).clip(CircleShape), contentScale = ContentScale.Crop)
        } else {
            Text(host.removePrefix("www.").firstOrNull()?.uppercase()?.takeIf { it.isNotBlank() } ?: "?",
                style = MaterialTheme.typography.labelSmall, color = SocratesDesign.Muted, fontWeight = FontWeight.SemiBold)
        }
    }
}
