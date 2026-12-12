package com.socrates.android.ui

/**
 * Reading-surface roles mirroring frontend-next's Apps SDK semantic palette.
 * ARGB ints let Compose and native TextView/Drawable hosts consume exactly the same roles.
 * SocratesTheme applies the active mode before composing the native tree.
 */
internal object NativeReadingColors {
    var textPrimary: Int = 0xFF0D0D0D.toInt()
        private set
    var textSecondary: Int = 0xFF5D5D5D.toInt()
        private set
    var textTertiary: Int = 0xFF8F8F8F.toInt()
        private set
    var borderSubtle: Int = 0xFFF2F2F2.toInt()
        private set
    var borderDefault: Int = 0xFFE6E6E6.toInt()
        private set
    var borderStrong: Int = 0xFFD9D9D9.toInt()
        private set
    var codeSurface: Int = 0xFFF3F3F3.toInt()
        private set

    internal fun apply(
        primary: Int,
        secondary: Int,
        tertiary: Int,
        subtle: Int,
        border: Int,
        strong: Int,
        code: Int,
    ) {
        textPrimary = primary
        textSecondary = secondary
        textTertiary = tertiary
        borderSubtle = subtle
        borderDefault = border
        borderStrong = strong
        codeSurface = code
    }
}
