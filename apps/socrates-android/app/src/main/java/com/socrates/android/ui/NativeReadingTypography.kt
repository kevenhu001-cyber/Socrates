package com.socrates.android.ui

/** Mobile assistant prose matches the surrounding app copy rhythm: 16sp at 26sp.
 * This policy does not size formulas, tables or app-wide typography.
 */
internal object NativeReadingTypography {
    const val bodySizeSp = 16f
    const val bodyLineHeightRatio = 1.625f
    const val bodyLineHeightSp = bodySizeSp * bodyLineHeightRatio

    // TextView adds spacing to ascent/descent, NOT to textSize. Subtract the actual font metrics
    // instead of assuming that 17sp + 7sp is a 24sp line. Never compress a taller native font;
    // inline image/math spans and headings remain free to increase their own line metrics.
    fun extraLineSpacingPx(textSizePx: Float, fontHeightPx: Float): Float =
        (textSizePx * bodyLineHeightRatio - fontHeightPx).coerceAtLeast(0f)
}
