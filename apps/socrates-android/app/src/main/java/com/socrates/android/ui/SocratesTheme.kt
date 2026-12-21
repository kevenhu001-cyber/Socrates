package com.socrates.android.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.key
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat

private fun nativeType(size: Int, line: Int, weight: FontWeight = FontWeight.Normal) = TextStyle(
    fontFamily = FontFamily.SansSerif, fontSize = size.sp, lineHeight = line.sp,
    fontWeight = weight, letterSpacing = 0.sp,
)

/** Every typography role is explicit, including roles used only by secondary screens. */
private val NativeTypography = Typography(
    displayLarge = nativeType(48, 48, FontWeight.SemiBold),
    displayMedium = nativeType(36, 42, FontWeight.SemiBold),
    displaySmall = nativeType(32, 38, FontWeight.SemiBold),
    headlineLarge = nativeType(32, 38, FontWeight.SemiBold),
    headlineMedium = nativeType(24, 28, FontWeight.SemiBold),
    headlineSmall = nativeType(20, 26, FontWeight.SemiBold),
    titleLarge = nativeType(20, 26, FontWeight.SemiBold),
    titleMedium = nativeType(18, 26, FontWeight.Medium),
    titleSmall = nativeType(16, 24, FontWeight.Medium),
    bodyLarge = nativeType(16, 24),
    bodyMedium = nativeType(14, 20),
    bodySmall = nativeType(12, 18),
    labelLarge = nativeType(14, 20, FontWeight.Medium),
    labelMedium = nativeType(12, 18, FontWeight.Medium),
    labelSmall = nativeType(10, 14, FontWeight.Medium),
)

private val NativeShapes = Shapes(
    extraSmall = RoundedCornerShape(6.dp), small = RoundedCornerShape(10.dp),
    medium = RoundedCornerShape(12.dp), large = RoundedCornerShape(16.dp),
    extraLarge = RoundedCornerShape(20.dp),
)

@Composable
fun SocratesTheme(content: @Composable () -> Unit) {
    val dark = isSystemInDarkTheme()
    SocratesDesign.applyPalette(dark)
    val view = LocalView.current
    SideEffect {
        WindowCompat.getInsetsController((view.context as? android.app.Activity)?.window ?: return@SideEffect, view).apply {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
    }
    val colors = if (dark) darkColorScheme(
        primary = SocratesDesign.Accent, onPrimary = Color.White,
        primaryContainer = SocratesDesign.PhoneControl, onPrimaryContainer = SocratesDesign.Ink,
        inversePrimary = Color.White,
        secondary = SocratesDesign.Accent, onSecondary = Color.White,
        secondaryContainer = SocratesDesign.Selected, onSecondaryContainer = SocratesDesign.Ink,
        tertiary = SocratesDesign.Muted, onTertiary = SocratesDesign.Ink,
        tertiaryContainer = SocratesDesign.CardSurface, onTertiaryContainer = SocratesDesign.Ink,
        background = SocratesDesign.Page, onBackground = SocratesDesign.Ink,
        surface = SocratesDesign.Surface, onSurface = SocratesDesign.Ink,
        surfaceVariant = SocratesDesign.Selected, onSurfaceVariant = SocratesDesign.Muted, surfaceTint = Color.Transparent,
        inverseSurface = Color(0xFFF3F3F3), inverseOnSurface = Color(0xFF0D0D0D),
        surfaceBright = SocratesDesign.FloatSurface, surfaceDim = SocratesDesign.Page,
        surfaceContainerLowest = SocratesDesign.Page, surfaceContainerLow = SocratesDesign.Selected,
        surfaceContainer = SocratesDesign.Surface, surfaceContainerHigh = SocratesDesign.CardSurface,
        surfaceContainerHighest = SocratesDesign.FloatSurface,
        error = SocratesDesign.Danger, onError = Color.White,
        errorContainer = Color(0xFF5C1715), onErrorContainer = Color(0xFFFFB4AF),
        outline = SocratesDesign.Muted, outlineVariant = SocratesDesign.Line, scrim = Color.Black,
    ) else lightColorScheme(
        primary = SocratesDesign.Accent, onPrimary = Color.White,
        primaryContainer = SocratesDesign.PhoneControl, onPrimaryContainer = SocratesDesign.Ink,
        inversePrimary = Color.White,
        secondary = SocratesDesign.Accent, onSecondary = Color.White,
        secondaryContainer = SocratesDesign.Selected, onSecondaryContainer = SocratesDesign.Ink,
        tertiary = SocratesDesign.Muted, onTertiary = Color.White,
        tertiaryContainer = SocratesDesign.Selected, onTertiaryContainer = SocratesDesign.Ink,
        background = SocratesDesign.Page, onBackground = SocratesDesign.Ink,
        surface = SocratesDesign.Surface, onSurface = SocratesDesign.Ink,
        surfaceVariant = SocratesDesign.Selected, onSurfaceVariant = SocratesDesign.Muted, surfaceTint = Color.Transparent,
        inverseSurface = Color(0xFF161616), inverseOnSurface = Color.White,
        surfaceBright = SocratesDesign.Surface, surfaceDim = Color(0xFFFBFBFB),
        surfaceContainerLowest = SocratesDesign.Surface, surfaceContainerLow = Color(0xFFFBFBFB),
        surfaceContainer = SocratesDesign.Selected, surfaceContainerHigh = Color(0xFFEDEDED), surfaceContainerHighest = SocratesDesign.Line,
        error = SocratesDesign.Danger, onError = Color.White,
        errorContainer = Color(0xFFFFECEA), onErrorContainer = Color(0xFF721C16),
        outline = SocratesDesign.Muted, outlineVariant = SocratesDesign.Line, scrim = Color.Black,
    )
    key(dark) {
        MaterialTheme(colorScheme = colors, typography = NativeTypography, shapes = NativeShapes) {
            // Compose leaves LocalContentColor black until a surface overrides it. In dark mode
            // that makes any Text without an explicit color invisible on the black canvas.
            CompositionLocalProvider(LocalContentColor provides SocratesDesign.Ink) { content() }
        }
    }
}
