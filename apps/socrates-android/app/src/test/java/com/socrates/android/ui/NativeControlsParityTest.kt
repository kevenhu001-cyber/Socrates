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
        listOf("0xFF0D0D0D", "0xFF5D5D5D", "0xFFF3F3F3", "0x260D0D0D").forEach {
            assertTrue("Missing frontend-next-aligned token $it", controls.contains(it))
        }
        assertTrue(theme.contains("background = SocratesDesign.Page"))
        assertTrue(theme.contains("bodyMedium = nativeType(14, 20)"))
        assertTrue(theme.contains("bodyLarge = nativeType(16, 24)"))
        assertTrue(theme.contains("headlineSmall = nativeType(20, 26, FontWeight.SemiBold)"))
    }

    @Test fun controlsKeepTouchTargetsAndExposeFocusDisabledAndSelectionSemantics() {
        val controls = uiSource("SocratesControls.kt")
        assertTrue(controls.contains("heightIn(min = 48.dp)"))
        assertTrue(controls.contains("sizeIn(minWidth = 48.dp, minHeight = 48.dp)"))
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
            "var Accent = Color(0xFF0285FF)",
            "var Link = Color(0xFF0169CC)",
            "var PillSelected = Color(0x1F0D0D0D)",
            "var LineSubtle = Color(0x0D0D0D0D)",
            "var LineStrong = Color(0x260D0D0D)",
            "var Placeholder = Color(0xFF767676)",
            "var Avatar = Color(0xFF5D5D5D)",
            "var ToneSuccess = Color(0xFF00692A)",
            "var ToneWarning = Color(0xFF923B0F)",
            "var InputFocus = Color(0x800D0D0D)",
            "val ControlRadius = 10.dp",
            "val RowRadius = 12.dp",
            "val DialogRadius = 20.dp",
            "val ComposerRadius = 24.dp",
        ).forEach { assertTrue("Missing token contract: $it", controls.contains(it)) }
        assertTrue(theme.contains("secondary = SocratesDesign.Accent"))
        assertTrue(theme.contains("error = SocratesDesign.Danger"))
        assertTrue(controls.contains("internal fun applyPalette(dark: Boolean)"))
        assertTrue(controls.contains("Page = Color(0xFF171716)"))
        assertTrue(controls.contains("ChatPage = Color.Black"))
        assertTrue(controls.contains("PhoneBackdrop = Color(0xFF111110)"))
        assertTrue(controls.contains("Line = Color(0x1FFFFFFF)"))
        assertTrue(controls.contains("LineSubtle = Color(0x0FFFFFFF)"))
        assertTrue(controls.contains("LineStrong = Color(0x33FFFFFF)"))
        assertTrue(controls.contains("PhoneNew = Color.White"))
        assertTrue(controls.contains("PhoneNew = Color(0xFF0D0D0D)"))
        assertTrue(controls.contains("UserBubble = Color(0xFFF3F3F3); OnUserBubble = Color(0xFF0D0D0D)"))
        assertTrue(controls.contains("UserBubble = Color(0xFF303030); OnUserBubble = Color.White"))
    }

    @Test fun sharedControlsUseTheAlignedRadiiTypographyAndPillFill() {
        val controls = uiSource("SocratesControls.kt")
        assertTrue(controls.contains("shape: Shape = CircleShape"))
        assertTrue(controls.contains("if (singleLine) CircleShape else RoundedCornerShape(SocratesDesign.FieldRadius)"))
        assertTrue(controls.contains("fun SocratesPageHeader("))
        assertTrue(controls.contains("containerColor ?: SocratesDesign.Ink"))
        assertTrue(controls.contains("if (containerColor == null) SocratesDesign.Page else SocratesDesign.OnAccent"))
        assertTrue(controls.contains("background(if (selected) SocratesDesign.PillSelected"))
        assertTrue(controls.contains("ProvideTextStyle(MaterialTheme.typography.bodyMedium)"))
        assertTrue(controls.contains("widthIn(max = 400.dp)"))
        assertTrue(controls.contains("RoundedCornerShape(SocratesDesign.DialogRadius)"))
        assertTrue(controls.contains("size(32.dp, 19.dp)"))
    }

    @Test fun fieldLabelsStayInsideTheEditableDecorationSemantics() {
        val controls = uiSource("SocratesControls.kt")
        val field = controls.substringAfter("fun SocratesField(").substringBefore("fun SocratesFilterChip(")
        assertFalse(field.substringBefore("decorationBox = { inner ->").contains("if (label != null)"))
        assertTrue(field.substringAfter("decorationBox = { inner ->").contains("if (label != null)"))
    }

    @Test fun sheetsDropTheGrabberAndAlertsUseTheConfirmModalWidth() {
        val controls = uiSource("SocratesControls.kt")
        val sheet = controls.substringAfter("fun SocratesSheet(").substringBefore("fun SocratesSwitch(")
        assertFalse("The shipped phone sheets hide the grabber", sheet.contains("size(34.dp, 4.dp)"))
        assertTrue(sheet.contains("containerColor: Color = SocratesDesign.FloatSurface"))
        assertTrue(sheet.contains("SyncDialogSystemBars(clearDim = !dimBehind, animateWindow = !compactComposerMenu)"))
        assertFalse(uiSource("UtilityScreens.kt").contains("SocratesSheet(onDismissRequest = onDismiss, containerColor = SocratesDesign.Surface)"))
        assertFalse(uiSource("UtilityScreens.kt").contains("sheetState = sheetState, containerColor = SocratesDesign.Surface"))
        assertTrue(sheet.contains("topStart = cornerRadius"))
        assertTrue(controls.contains("padding(20.dp).clip(RoundedCornerShape(SocratesDesign.DialogRadius))"))
    }

    @Test fun composerAndBubbleMatchTheWebSurfaces() {
        val app = uiSource("SocratesApp.kt")
        assertTrue(app.contains("if (compactConversation) SocratesDesign.ComposerCompactRadius else SocratesDesign.ComposerRadius"))
        assertTrue(app.contains("val shape = RoundedCornerShape(radius)"))
        assertTrue(app.contains("background(SocratesDesign.ComposerGlassSurface).background(SocratesDesign.ComposerMaterial)"))
        assertTrue(app.contains("border(androidx.compose.ui.unit.Dp.Hairline, composerBorder, shape)"))
        assertTrue(app.contains("fontSize = 16.sp, lineHeight = 24.sp"))
        assertTrue(app.contains("ReasoningControl("))
        assertTrue(app.contains("background(SocratesDesign.UserBubble, RoundedCornerShape(SocratesDesign.UserBubbleRadius))"))
        assertTrue(app.contains("lineHeight = 24.sp, color = SocratesDesign.OnUserBubble"))
        assertTrue(app.contains("CircleAction(") && app.contains("accent = true"))
        assertTrue(app.contains("androidx.compose.ui.layout.Layout("))
        assertTrue(app.contains("showTrigger = !compactConversation"))
        assertTrue(app.contains("compactConversation"))
        assertTrue(app.contains("ComposerAction.Record -> onRecord()"))
        assertTrue(app.contains("VoiceComposer(voice, if (ui.streaming) onStop else null)"))
        assertTrue(app.contains("minWidth = fieldWidth, maxWidth = fieldWidth"))
        assertTrue(app.contains("if (compactConversation) input.placeRelative(inset + attach.width, (rowHeight - input.height) / 2)"))
        assertTrue(app.contains("reasoning.placeRelative(inset + attach.width"))
        assertTrue(app.contains("val remaining = (width - inset * 2 - attach.width - actions.width).coerceAtLeast(0)"))
        assertTrue(app.contains("if (it.isFocused) expandedComposer = true"))
        assertTrue(app.contains("expandedComposer = false"))
        assertTrue(app.contains("actions.placeRelative(width - actions.width - inset"))
        assertFalse(app.contains("加粗所选文本"))
        assertFalse(app.contains("将所选文本标记为代码"))
        assertTrue(app.contains("top = 14.dp, bottom = 64.dp"))
        assertTrue(app.contains("ui.composerDraft.currentText"))
        assertTrue(app.contains("vm.updateComposerDraft"))
        assertFalse(app.contains("val Blue ="))
        assertFalse(app.contains("0xFFF0F1FB"))
        assertTrue(app.contains("chat-find-bar"))
        assertTrue(app.contains("KeyboardOptions(imeAction = ImeAction.Search)"))
        assertTrue(app.contains("jumpToFindMatch"))
        assertTrue(app.contains("highlightId = if (find) findTarget else null"))
        assertFalse(app.contains("搜索当前会话"))
    }

    @Test fun sidebarChromeUsesTheSharedIconsAndPillRoles() {
        val app = uiSource("NativeSidebarSurface.kt")
        assertTrue(app.contains("RoundedCornerShape(SocratesDesign.RowRadius)"))
        assertTrue(app.contains("background(SocratesDesign.PhoneNew, CircleShape)"))
        assertFalse(app.contains("shadow(8.dp, CircleShape"))
        assertTrue(app.contains("item(key = \"phone-directory\")"))
        assertTrue(app.contains("ReferenceGlyph.Home"))
        assertTrue(app.contains("ReferenceGlyph.NewChat"))
        assertTrue(app.contains("ReferenceGlyph.Settings"))
        assertTrue(app.contains("ReferenceGlyph.Search"))
        assertFalse(app.contains("0xFF21B99F"))
        assertFalse(app.contains("Color(0xFF929292)"))
    }

    @Test fun openAiShellControlsStayMonochromeAndSemantic() {
        val actions = uiSource("ChatActions.kt")
        val features = uiSource("FeatureScreens.kt")
        val intelligent = uiSource("IntelligentUi.kt")
        listOf("0xFF38A8E8", "0xFF31C48D", "0xFF8B8CF6", "0xFFB983F3", "0xFFE57AB8").forEach {
            assertFalse("Decorative tool icon color leaked back: $it", actions.contains(it))
        }
        assertFalse(features.contains("0xFFECE8FF"))
        assertTrue(features.contains("background(SocratesDesign.PhoneControl"))
        assertTrue(intelligent.contains("SocratesDesign.ToneSuccess"))
        assertTrue(actions.contains("Modifier.background(SocratesDesign.Selected)"))
        assertFalse(actions.contains("thumbFraction"))
    }

    @Test fun openAiControlGeometryAndTypeScaleStayAligned() {
        val controls = uiSource("SocratesControls.kt")
        val app = uiSource("SocratesApp.kt")
        val intelligent = uiSource("IntelligentUi.kt")
        val markdown = uiSource("NativeMarkdown.kt")
        val login = uiSource("LoginScreen.kt")
        val sidebar = uiSource("NativeSidebarSurface.kt")
        listOf("Color(0xFFDFDFDF)", "Color(0xFF414141)", "val thumbRadius = 7.dp.toPx()", "drawCircle(radioColor, 8.dp.toPx())", "drawCircle(SocratesDesign.Page, 3.dp.toPx())").forEach {
            assertTrue("Missing OpenAI control geometry: $it", controls.contains(it))
        }
        assertFalse(intelligent.contains("RoundedCornerShape(14.dp)"))
        assertFalse(app.contains("RoundedCornerShape(18.dp)"))
        listOf(markdown, login, sidebar).forEach { source ->
            assertFalse(source.contains("lineHeight = 21.sp"))
            assertFalse(source.contains("lineHeight = 22.sp"))
        }
        assertFalse(app.contains("R.drawable.home_filled"))
    }

    @Test fun markdownLinksUseTheFrontendLinkRole() {
        assertTrue(uiSource("NativeMarkdown.kt").contains("linkColor(NativeReadingColors.textPrimary)"))
    }

    @Test fun fencedIntelligentUiPromptsPropagateToTheComposer() {
        val markdown = uiSource("NativeMarkdown.kt")
        val app = uiSource("SocratesApp.kt")
        assertTrue(markdown.contains("onPrompt: (String) -> Unit"))
        assertTrue(markdown.contains("IntelligentUiSurface(part.source, onPrompt, toolRecords)"))
        assertTrue(app.contains("onPrompt = onSurfacePrompt"))
    }

    @Test fun composerDockAndSendUseTheCurrentMotionContract() {
        val app = uiSource("SocratesApp.kt")
        val motion = uiSource("SocratesMotion.kt")
        assertTrue(motion.contains("const val DockMillis = 340"))
        assertTrue(motion.contains("CubicBezierEasing(.4f, 0f, .2f, 1f)"))
        assertTrue(app.contains("animateColorAsState(") && app.contains("composer focus border"))
        assertFalse(app.contains("composer focus shadow"))
        assertTrue(app.contains("AnimatedContent(action"))
        assertTrue(app.contains("if (compactConversation) input.placeRelative(inset + attach.width, (rowHeight - input.height) / 2)"))
        assertTrue(app.contains("reasoning.placeRelative(inset + attach.width"))
        assertFalse(app.contains("val expansion = remember"))
        assertTrue(app.contains("focusManager.clearFocus()"))
        assertTrue(app.contains("keyboard?.hide()"))
        assertTrue(app.contains("HapticFeedbackConstants.KEYBOARD_TAP"))
    }

    @Test fun streamingAndFreshMessagesUseTheFrontendRevealContract() {
        val markdown = uiSource("NativeMarkdown.kt")
        val containers = uiSource("NativeMarkdownContainers.kt")
        val table = uiSource("NativeMarkdownTable.kt")
        val app = uiSource("SocratesApp.kt")
        assertTrue(markdown.contains("streamingCaret = streaming"))
        assertTrue(markdown.contains("animateEntrances = streaming"))
        assertTrue(containers.contains("initialAlpha = .55f"))
        assertTrue(containers.contains("distance = 0.dp"))
        assertTrue(table.contains("StreamingCaretTextView") && table.contains("canvas.drawCircle"))
        assertTrue(markdown.contains("old.part == part"))
        assertTrue(markdown.contains("prepareMarkdownFrame(version, markwon, { ensureActive() }, painted)"))
        assertTrue(app.contains("freshUserMessageId"))
        assertTrue(app.contains("initialAlpha = .65f"))
        assertTrue(app.contains("distance = 0.dp"))
    }

    @Test fun activityDisclosureUsesRunningAndExpansionMotion() {
        val details = uiSource("MessageDetails.kt")
        assertTrue(details.contains("rememberInfiniteTransition(label = \"tool activity\")"))
        assertTrue(details.contains("AnimatedVisibility(expanded"))
        assertTrue(details.contains("expandVertically(SocratesMotion.enter(180))"))
        assertTrue(details.contains("tool disclosure"))
        assertTrue(details.contains("ReferenceGlyph.ChevronRight"))
    }

    @Test fun richResultsMeasureReadyHeightAndShowThePendingSweep() {
        val details = uiSource("MessageDetails.kt")
        val renderer = File("apps/socrates-android/renderer/toolRendererEntry.ts").takeIf { it.isFile }
            ?: File("../renderer/toolRendererEntry.ts")
        val rendererSource = renderer.readText()
        assertTrue(details.contains("SocratesAndroidRender"))
        assertTrue(details.contains("RendererPresentation(true, error, height)"))
        assertTrue(details.contains("RichResultPending"))
        assertTrue(details.contains("pending sweep"))
        assertTrue(details.contains("animateDpAsState(targetHeight"))
        assertTrue(rendererSource.contains("android-frame-size"))
        assertTrue(rendererSource.contains("visualizationSandboxMath"))
        assertTrue(rendererSource.contains("renderMathLabelHtml"))
        assertTrue(rendererSource.contains("ensureKatex"))
        assertTrue(rendererSource.contains("SocratesAndroidRender?.ready"))
        assertTrue(rendererSource.contains("sandbox-frame.html"))
        assertTrue(rendererSource.contains("output.getBoundingClientRect().bottom"))
        assertTrue(rendererSource.contains("frame.style.minHeight = '0px'"))
        assertTrue(rendererSource.contains("diagram.style.height = 'auto'"))
        assertFalse(rendererSource.contains("frame.srcdoc = frameDocument"))
    }

    @Test fun figureCardsUseQuietFramesAndNativeLongPressActions() {
        val markdown = uiSource("NativeMarkdown.kt")
        assertTrue(markdown.contains("SocratesDesign.FigureRadius"))
        assertTrue(markdown.contains("detectTapGestures(onLongPress"))
        assertTrue(markdown.contains("onLongPressAt = { openMenu(false, it) }"))
        assertTrue(markdown.contains("alignEnd = false"))
        assertTrue(markdown.contains("customActions"))
        assertTrue(markdown.contains("onRepair = repair"))
        assertTrue(uiSource("MessageDetails.kt").contains("让 AI 修复"))
        assertTrue(markdown.contains("FigurePanel(part.source, language, onPrompt)"))
        assertFalse(markdown.contains("复制图源码"))
        assertFalse(markdown.contains("重新加载图形"))
        assertFalse(markdown.contains("展开图形"))
    }


    @Test fun rendererAssetsShipTheLocalKatexRuntimeAndFonts() {
        val gradle = listOf(File("build.gradle.kts"), File("app/build.gradle.kts"), File("apps/socrates-android/app/build.gradle.kts"))
            .first { it.isFile }.readText()
        assertTrue(gradle.contains("katex/**"))
        assertTrue(gradle.contains("apps/socrates-android/renderer/assets/fonts"))
        assertTrue(gradle.contains("vendor-files/katex/fonts"))
        val sandbox = listOf(
            File("src/main/assets/render/sandbox-frame.html"),
            File("app/src/main/assets/render/sandbox-frame.html"),
            File("apps/socrates-android/app/src/main/assets/render/sandbox-frame.html"),
        ).first { it.isFile }.readText()
        assertTrue(sandbox.contains("android-sandbox-document"))
        assertTrue(sandbox.contains("script-src 'unsafe-inline'"))
    }

}
