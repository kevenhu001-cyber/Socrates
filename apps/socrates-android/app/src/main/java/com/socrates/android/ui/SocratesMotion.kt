package com.socrates.android.ui

import android.animation.ValueAnimator
import android.view.animation.PathInterpolator
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.FiniteAnimationSpec
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/** Native timing roles. Compose scales the entire spec, including stagger, with animator duration. */
internal object SocratesMotion {
    const val FastMillis = 150
    const val MediumMillis = 220
    private const val DrawerMillis = 240
    const val DockMillis = 340
    private const val EnterX1 = .2f
    private const val EnterY1 = .8f
    private const val EnterX2 = .2f
    private const val EnterY2 = 1f

    private val easeOut = CubicBezierEasing(EnterX1, EnterY1, EnterX2, EnterY2)
    private val easeExit = CubicBezierEasing(.4f, 0f, 1f, 1f)

    private val drawerEasing = CubicBezierEasing(.3f, 0f, .2f, 1f)
    private val dockEasing = CubicBezierEasing(.4f, 0f, .2f, 1f)
    fun <T> drawer(remaining: Float): FiniteAnimationSpec<T> =
        tween((DrawerMillis * remaining).toInt().coerceIn(90, DrawerMillis), easing = drawerEasing)
    fun <T> dock(): FiniteAnimationSpec<T> = tween(DockMillis, easing = dockEasing)

    fun platformEaseOut() = PathInterpolator(EnterX1, EnterY1, EnterX2, EnterY2)
    fun <T> enter(duration: Int = MediumMillis, delayMillis: Int = 0): FiniteAnimationSpec<T> =
        tween(duration, delayMillis, easing = easeOut)
    fun <T> exit(): FiniteAnimationSpec<T> = tween(FastMillis, easing = easeExit)
}

/** Only the surface moves, not the dialog window, keyboard, focus or system bars. */
@Composable
internal fun NativeSurfaceEntrance(
    modifier: Modifier = Modifier,
    distance: Dp = 8.dp,
    duration: Int = SocratesMotion.MediumMillis,
    background: Color = Color.Transparent,
    initialAlpha: Float = 0f,
    initialScale: Float = 1f,
    delayMillis: Int = 0,
    content: @Composable () -> Unit,
) {
    val motion = ValueAnimator.areAnimatorsEnabled()
    val fraction = remember(motion) { Animatable(if (motion) 0f else 1f) }
    LaunchedEffect(fraction) {
        if (motion) fraction.animateTo(1f, SocratesMotion.enter(duration, delayMillis))
    }
    Box(modifier.background(background), propagateMinConstraints = true) {
        Box(Modifier.graphicsLayer {
            alpha = initialAlpha + (1f - initialAlpha) * fraction.value
            translationY = distance.toPx() * (1f - fraction.value)
            val scale = initialScale + (1f - initialScale) * fraction.value
            scaleX = scale
            scaleY = scale
        }) { content() }
    }
}
