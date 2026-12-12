package com.socrates.android.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Pure Kotlin palette contract checks; not a rendered-pixel or accessibility audit. */
class NativeReadingColorsTest {
    @Test
    fun matchesFrontendNextLightTokensAndKeepsEveryRoleOpaque() {
        assertEquals(0xFF0D0D0D.toInt(), NativeReadingColors.textPrimary)
        assertEquals(0xFF5D5D5D.toInt(), NativeReadingColors.textSecondary)
        assertEquals(0xFF8F8F8F.toInt(), NativeReadingColors.textTertiary)
        assertEquals(0xFFF2F2F2.toInt(), NativeReadingColors.borderSubtle)
        assertEquals(0xFFE6E6E6.toInt(), NativeReadingColors.borderDefault)
        assertEquals(0xFFD9D9D9.toInt(), NativeReadingColors.borderStrong)
        assertEquals(0xFFF3F3F3.toInt(), NativeReadingColors.codeSurface)
        listOf(
            NativeReadingColors.textPrimary, NativeReadingColors.textSecondary,
            NativeReadingColors.textTertiary, NativeReadingColors.borderSubtle,
            NativeReadingColors.borderDefault, NativeReadingColors.borderStrong,
        ).forEach { assertEquals(0xFF, (it ushr 24) and 0xFF) }
    }

    @Test
    fun darkPaletteCanBeAppliedAndLightPaletteRestored() {
        try {
            NativeReadingColors.apply(
                0xFFFFFFFF.toInt(), 0xFFAFAFAF.toInt(), 0xFF8F8F8F.toInt(),
                0xFF242424.toInt(), 0xFF2E2E2E.toInt(), 0xFF383838.toInt(), 0xFF212121.toInt(),
            )
            assertEquals(0xFFFFFFFF.toInt(), NativeReadingColors.textPrimary)
            assertEquals(0xFFAFAFAF.toInt(), NativeReadingColors.textSecondary)
            assertEquals(0xFF212121.toInt(), NativeReadingColors.codeSurface)
        } finally {
            NativeReadingColors.apply(
                0xFF0D0D0D.toInt(), 0xFF5D5D5D.toInt(), 0xFF8F8F8F.toInt(),
                0xFFF2F2F2.toInt(), 0xFFE6E6E6.toInt(), 0xFFD9D9D9.toInt(), 0xFFF3F3F3.toInt(),
            )
        }
    }

    @Test
    fun primaryAndSecondaryTextHaveAccessibleContrastOnReadingSurfaces() {
        val text = listOf(NativeReadingColors.textPrimary, NativeReadingColors.textSecondary)
        assertTrue(luminance(text[0]) < luminance(text[1]))
        assertTrue(luminance(text[1]) < luminance(NativeReadingColors.textTertiary))
        listOf(0xFFFFFFFF.toInt(), 0xFFFCFCFC.toInt(), 0xFFF3F3F3.toInt(), NativeReadingColors.codeSurface).forEach { background ->
            text.forEach { foreground ->
                assertTrue(
                    "contrast ${contrast(foreground, background)} below 4.5",
                    contrast(foreground, background) >= 4.5,
                )
            }
        }
    }

    private fun luminance(argb: Int): Double {
        fun linear(channel: Int): Double {
            val value = channel / 255.0
            return if (value <= 0.04045) value / 12.92 else Math.pow((value + 0.055) / 1.055, 2.4)
        }
        val r = linear((argb ushr 16) and 0xFF)
        val g = linear((argb ushr 8) and 0xFF)
        val b = linear(argb and 0xFF)
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }

    private fun contrast(foreground: Int, background: Int): Double {
        val first = luminance(foreground)
        val second = luminance(background)
        return (maxOf(first, second) + 0.05) / (minOf(first, second) + 0.05)
    }
}
