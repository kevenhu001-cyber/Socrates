package com.socrates.android.ui

import android.animation.ValueAnimator
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.socrates.android.R

/** The two-lobe Socrates mark shared with frontend-next's BrandMark. */
@Composable
fun BrandMark(modifier: Modifier = Modifier, tint: Color = SocratesDesign.Ink, animated: Boolean = false) {
    val rotation = if (animated && ValueAnimator.areAnimatorsEnabled()) {
        val transition = rememberInfiniteTransition(label = "socrates brand orbit")
        transition.animateFloat(0f, 360f, infiniteRepeatable(tween(2600, easing = LinearEasing)), label = "brand orbit").value
    } else 0f
    Icon(
        painterResource(R.drawable.socrates_mark), contentDescription = null,
        modifier = modifier.graphicsLayer { rotationZ = rotation }, tint = tint,
    )
}

@Composable
fun BrandLoading(modifier: Modifier = Modifier, size: Dp = 28.dp, label: String = "正在加载") {
    Box(modifier.semantics { contentDescription = label; progressBarRangeInfo = ProgressBarRangeInfo.Indeterminate }, contentAlignment = Alignment.Center) {
        BrandMark(Modifier.size(size), animated = true)
    }
}
