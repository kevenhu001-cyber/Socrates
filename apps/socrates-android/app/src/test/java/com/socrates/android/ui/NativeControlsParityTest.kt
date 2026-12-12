package com.socrates.android.ui

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Source contract tests for this intentionally non-built native UI parity pass. */
class NativeControlsParityTest {
    private fun uiSource(name: String): String {
        val directory = listOf(
            File("src/main/java/com/socrates/android/ui"),
            File("app/src/main/java/com/socrates/android/ui"),
            File("apps/socrates-android/app/src/main/java/com/socrates/android/ui"),
        ).first { it.isDirectory }
        return File(directory, name).readText()
    }

    @Test fun paletteAndTypographyFollowCurrentFrontendNeutralTokens() {
        val controls = uiSource("SocratesControls.kt")
        val theme = uiSource("SocratesTheme.kt")
        listOf("0xFF0D0D0D", "0xFF5D5D5D", "0xFFFCFCFC", "0xFFD9D9D9").forEach {
            assertTrue("Missing frontend-next-aligned token $it", controls.contains(it))
        }
        assertTrue(theme.contains("background = SocratesDesign.Page"))
        assertTrue(theme.contains("bodyMedium = nativeType(14, 21)"))
    }

    @Test fun controlsKeepTouchTargetsAndExposeFocusDisabledAndSelectionSemantics() {
        val controls = uiSource("SocratesControls.kt")
        assertTrue(controls.contains("heightIn(min = 44.dp)"))
        assertTrue(controls.contains("sizeIn(minWidth = 44.dp, minHeight = 44.dp)"))
        assertTrue(controls.contains("onFocusChanged"))
        assertTrue(controls.contains("this.disabled()"))
        assertTrue(controls.contains("role = Role.Switch"))
        assertTrue(controls.contains("role = Role.RadioButton"))
    }

    @Test fun unlabeledGlyphIsDecorativeAndLabeledGlyphHasDescription() {
        val glyph = uiSource("ReferenceGlyph.kt")
        assertFalse(glyph.contains("Canvas("))
        assertTrue(glyph.contains("Icon(painterResource(glyph.resource), contentDescription = description"))
    }

    @Test fun accentAndRadiusRolesComeFromTheFrontendTokenContract() {
        val controls = uiSource("SocratesControls.kt")
        val theme = uiSource("SocratesTheme.kt")
        listOf(
            "var Accent = Color(0xFF3A83F7)",
            "var Link = Color(0xFF0169CC)",
            "var PillSelected = Color(0xFFF3F3F3)",
            "var LineSubtle = Color(0xFFF2F2F2)",
            "var LineStrong = Color(0xFFD9D9D9)",
            "var Placeholder = Color(0xFF5D5D5D)",
            "var Avatar = Color(0xFF0F7F6B)",
            "val ControlRadius = 10.dp",
            "val RowRadius = 10.dp",
            "val DialogRadius = 24.dp",
            "val ComposerRadius = 28.dp",
        ).forEach { assertTrue("Missing token contract: $it", controls.contains(it)) }
        assertTrue(theme.contains("secondary = SocratesDesign.Accent"))
        assertTrue(theme.contains("error = SocratesDesign.Danger"))
        assertTrue(controls.contains("internal fun applyPalette(dark: Boolean)"))
        assertTrue(controls.contains("Page = Color.Black"))
        assertTrue(controls.contains("PhoneNew = Color(0xFF0AA5ED)"))
    }

    @Test fun sharedControlsUseTheAlignedRadiiTypographyAndPillFill() {
        val controls = uiSource("SocratesControls.kt")
        assertTrue(controls.contains("shape: Shape = RoundedCornerShape(SocratesDesign.ControlRadius)"))
        assertTrue(controls.contains("background(if (selected) SocratesDesign.PillSelected"))
        assertTrue(controls.contains("ProvideTextStyle(MaterialTheme.typography.bodyMedium)"))
        assertTrue(controls.contains("widthIn(max = 400.dp)"))
        assertTrue(controls.contains("RoundedCornerShape(SocratesDesign.DialogRadius)"))
        assertTrue(controls.contains("size(36.dp, 20.dp)"))
    }

    @Test fun sheetsDropTheGrabberAndAlertsUseTheConfirmModalWidth() {
        val controls = uiSource("SocratesControls.kt")
        val sheet = controls.substringAfter("fun SocratesSheet(").substringBefore("fun SocratesSwitch(")
        assertFalse("The shipped phone sheets hide the grabber", sheet.contains("size(34.dp, 4.dp)"))
        assertTrue(sheet.contains("topStart = SocratesDesign.DialogRadius"))
        assertTrue(controls.contains("padding(20.dp).clip(RoundedCornerShape(SocratesDesign.DialogRadius))"))
    }

    @Test fun composerAndBubbleMatchTheWebSurfaces() {
        val app = uiSource("SocratesApp.kt")
        assertTrue(app.contains("val shape = RoundedCornerShape(SocratesDesign.ComposerRadius)"))
        assertTrue(app.contains("border(1.dp, SocratesDesign.ComposerBorder, shape)"))
        assertTrue(app.contains("fontSize = 16.sp, lineHeight = 24.sp"))
        assertTrue(app.contains("background(SocratesDesign.UserBubble, RoundedCornerShape(SocratesDesign.UserBubbleRadius))"))
        assertTrue(app.contains("CircleAction(") && app.contains("accent = true"))
        assertTrue(app.contains("androidx.compose.ui.layout.Layout("))
        assertTrue(app.contains("centered = !expanded"))
        assertTrue(app.contains("onFocusChanged { editing = it.isFocused }"))
        assertTrue(app.contains("width - attach.width - actions.width"))
        assertTrue(app.contains("widthIn(min = 48.dp).heightIn(min = 48.dp)"))
        assertTrue(app.contains("bottom = 64.dp"))
        assertTrue(app.contains("ui.composerDraft.currentText"))
        assertTrue(app.contains("vm.updateComposerDraft"))
        assertFalse(app.contains("val Blue ="))
        assertFalse(app.contains("0xFFF0F1FB"))
    }

    @Test fun sidebarChromeUsesTheFrontendRowAndAvatarRoles() {
        val app = uiSource("NativeSidebarSurface.kt")
        assertTrue(app.contains("RoundedCornerShape(SocratesDesign.RowRadius)"))
        assertTrue(app.contains("containerColor = SocratesDesign.PhoneNew"))
        assertTrue(app.contains("item(key = \"phone-directory\")"))
        assertTrue(app.contains("ReferenceGlyph.Home"))
        assertTrue(app.contains("Text(\"新建\""))
        assertTrue(app.contains("ReferenceGlyph.Settings"))
        assertTrue(app.contains("SocratesDesign.Avatar"))
        assertFalse(app.contains("0xFF21B99F"))
        assertFalse(app.contains("Color(0xFF929292)"))
    }

    @Test fun markdownLinksUseTheFrontendLinkRole() {
        assertTrue(uiSource("NativeMarkdown.kt").contains("linkColor(SocratesDesign.Link.toArgb())"))
    }

    @Test fun fencedIntelligentUiPromptsPropagateToTheComposer() {
        val markdown = uiSource("NativeMarkdown.kt")
        val app = uiSource("SocratesApp.kt")
        assertTrue(markdown.contains("onPrompt: (String) -> Unit"))
        assertTrue(markdown.contains("IntelligentUiSurface(part.source, onPrompt)"))
        assertTrue(app.contains("onPrompt = onSurfacePrompt"))
    }
}
