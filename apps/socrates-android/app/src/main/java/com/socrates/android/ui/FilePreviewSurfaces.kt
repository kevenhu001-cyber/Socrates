package com.socrates.android.ui

import android.animation.ValueAnimator
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp

/** The animation is decorative, never delays a completed response, and costs zero frames with system animations disabled. */
@Composable
private fun skeletonSweep(): State<Float> {
    if (!ValueAnimator.areAnimatorsEnabled()) return remember { mutableFloatStateOf(-1f) }
    return rememberInfiniteTransition(label = "filePreview").animateFloat(
        initialValue = -0.5f, targetValue = 1.5f,
        animationSpec = infiniteRepeatable(tween(2100, easing = LinearEasing), RepeatMode.Restart), label = "sweep",
    )
}

private fun DrawScope.skeletonBrush(progress: Float): Brush {
    val center = size.width * progress
    val feather = size.width.coerceAtLeast(1f) * .35f
    return Brush.linearGradient(
        colors = listOf(SocratesDesign.LineSubtle, SocratesDesign.Selected, SocratesDesign.LineSubtle),
        start = Offset(center - feather, 0f), end = Offset(center + feather, size.height * .08f),
    )
}

@Composable
internal fun LibraryListSkeleton() {
    val sweep = skeletonSweep()
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("正在加载资料库…", Modifier.semantics { liveRegion = LiveRegionMode.Polite }, style = MaterialTheme.typography.bodySmall, color = SocratesDesign.Muted)
        Canvas(Modifier.fillMaxWidth().height(208.dp)) {
            val brush = skeletonBrush(sweep.value)
            val radius = CornerRadius(5.dp.toPx())
            val side = 32.dp.toPx()
            repeat(3) { index ->
                val y = (14 + 64 * index).dp.toPx()
                drawRoundRect(brush, Offset(0f, y), Size(side, side), radius)
                val start = side + 12.dp.toPx()
                val available = (size.width - start).coerceAtLeast(0f)
                drawRoundRect(brush, Offset(start, y), Size(available * (.65f - index * .05f), 12.dp.toPx()), radius)
                drawRoundRect(brush, Offset(start, y + 21.dp.toPx()), Size(available * .32f, 7.dp.toPx()), radius)
            }
        }
    }
}

@Composable
internal fun PreviewLoading(label: String) {
    val sweep = skeletonSweep()
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Canvas(Modifier.fillMaxWidth().height(116.dp)) {
            val brush = skeletonBrush(sweep.value)
            repeat(4) { line ->
                drawRoundRect(brush, Offset(0f, (14 + line * 23).dp.toPx()),
                    Size(size.width * when (line) { 0 -> .48f; 3 -> .65f; else -> .9f }, (if (line == 0) 11 else 8).dp.toPx()), CornerRadius(4.dp.toPx()))
            }
        }
        Text(label, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, style = MaterialTheme.typography.bodySmall, color = SocratesDesign.Muted)
    }
}

@Composable
internal fun PreviewEntrance(content: @Composable () -> Unit) {
    val motion = ValueAnimator.areAnimatorsEnabled()
    val fraction = remember(motion) { Animatable(if (motion) 0f else 1f) }
    LaunchedEffect(motion) { if (motion) fraction.animateTo(1f, tween(160)) }
    Box(Modifier.fillMaxWidth().graphicsLayer {
        alpha = fraction.value
        translationY = 5.dp.toPx() * (1f - fraction.value)
    }) { content() }
}
