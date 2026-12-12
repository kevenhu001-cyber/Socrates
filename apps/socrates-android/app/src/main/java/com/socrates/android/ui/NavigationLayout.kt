package com.socrates.android.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.ui.unit.Density

/** Keep the last (account/new-chat) item at the bottom only when all items fit.
 * LazyColumn uses normal scrolling once content exceeds its viewport, so neither
 * expanded search nor large type can push a fixed footer outside the window.
 */
internal object SidebarFooterArrangement : Arrangement.Vertical {
    override fun Density.arrange(totalSize: Int, sizes: IntArray, outPositions: IntArray) {
        var next = 0
        sizes.forEachIndexed { index, size ->
            outPositions[index] = if (index == sizes.lastIndex) maxOf(next, totalSize - size) else next
            next += size
        }
    }
}
