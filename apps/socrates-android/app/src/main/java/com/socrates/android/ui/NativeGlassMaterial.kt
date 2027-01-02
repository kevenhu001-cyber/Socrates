package com.socrates.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.unit.Dp

/**
 * A local optical glass material for floating native menus/sheets, not a blur of the
 * content inside them. Directional reflection and shade sit over a near-opaque
 * neutral surface so text remains legible even over a busy transcript.
 *
 * Android 26+ uses the same inexpensive layered paint. No window backdrop capture,
 * GPU-only refraction or unsupported blur effect is required.
 */
internal fun Modifier.nativeGlassSurface(base: Color, shape: Shape, opaqueBackdrop: Boolean = false): Modifier {
    val dark = base.luminance() < .5f
    // Native menus do not blur the backdrop; a nearly opaque base prevents
    // underlying prose from appearing like duplicate menu labels.
    val highlight = Color.White.copy(alpha = if (dark) .065f else .32f)
    val shade = Color.Black.copy(alpha = if (dark) .10f else .025f)
    val topEdge = if (dark) Color.White.copy(alpha = .12f) else Color.Black.copy(alpha = .065f)
    val bottomEdge = if (dark) Color.White.copy(alpha = .035f) else Color.Black.copy(alpha = .035f)
    return clip(shape)
        .background(base.copy(alpha = if (opaqueBackdrop) 1f else base.alpha * .99f))
        .background(Brush.verticalGradient(0f to highlight, .36f to Color.Transparent, 1f to shade))
        .border(Dp.Hairline, Brush.verticalGradient(0f to topEdge, 1f to bottomEdge), shape)
}
