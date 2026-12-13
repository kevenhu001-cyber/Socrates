package com.socrates.android.ui

/** frontend-next mobile assistant prose: 1.0625rem at line-height 1.53.
 * This policy does not size formulas, tables or app-wide typography.
 */
internal object NativeReadingTypography {
    const val bodySizeSp = 17f
    const val bodyLineHeightRatio = 1.53f
    const val bodyLineHeightSp = bodySizeSp * bodyLineHeightRatio

    // TextView adds spacing to ascent/descent, NOT to textSize. Subtract the actual font metrics
    // instead of assuming that 17sp + 7sp is a 24sp line. Never compress a taller native font;
    // inline image/math spans and headings remain free to increase their own line metrics.
    fun extraLineSpacingPx(textSizePx: Float, fontHeightPx: Float): Float =
        (textSizePx * bodyLineHeightRatio - fontHeightPx).coerceAtLeast(0f)
}
