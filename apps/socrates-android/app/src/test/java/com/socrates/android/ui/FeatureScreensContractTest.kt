package com.socrates.android.ui

import java.io.File
import org.junit.Assert.*
import org.junit.Test

/** Source wiring contracts only; these are not rendered/pixel or device assertions. */
class FeatureScreensContractTest {
    private val directory = listOf(
        File("src/main/java/com/socrates/android/ui"),
        File("app/src/main/java/com/socrates/android/ui"),
        File("apps/socrates-android/app/src/main/java/com/socrates/android/ui"),
    ).first { it.isDirectory }
    private fun source(name: String) = File(directory, name).readText()

    @Test fun fullScreenDirectoriesAndReadersClearCutoutsAndTheBottomGestureZone() {
        listOf("FeatureScreens.kt", "ArtifactReaderSheet.kt", "AgentRunReaderSheet.kt",
            "ArtifactComparisonSheet.kt", "TaskExecutionSheet.kt").forEach { name ->
            val text = source(name)
            assertTrue("$name must consume AppSafeInsets", text.contains("windowInsetsPadding(AppSafeInsets)"))
            assertFalse("$name must not add a second status bar pad", text.contains("statusBarsPadding()"))
            assertFalse("$name must not add a second navigation bar pad", text.contains("navigationBarsPadding()"))
        }
    }

    @Test fun sheetsInsideTheInsetHostDoNotAddAnotherNavigationBarPad() {
        // SocratesSheet already pads with AppSafeInsets; a nested navigationBarsPadding leaves a blank strip.
        listOf("SessionShareSheet.kt", "ProjectResourcesSheet.kt").forEach { name ->
            assertFalse(name, source(name).contains("navigationBarsPadding"))
        }
    }

    @Test fun documentRowsCanGrowWithFontScaleWhileGalleryTilesStayBounded() {
        val text = source("FeatureScreens.kt")
        assertTrue(source("LibraryFileRow.kt").contains("heightIn(min = 64.dp)"))
        assertTrue(text.contains("height(214.dp)"))
    }

    @Test fun pluginDirectoryNeverRendersTheInstalledCarouselTwice() {
        val text = source("FeatureScreens.kt")
        assertTrue(text.contains("if (installed.isNotEmpty() && !connectedOnly)"))
        assertTrue(text.contains("查看已连接 ›"))
    }

    @Test fun artifactsCannotOfferTheirIdAsAConversationFile() {
        assertTrue(source("FeatureScreens.kt").contains("item.raw.optString(\"_collection\") != \"artifacts\""))
    }

    @Test fun fullScreenLearningDialogClearsCutoutsAndSyncsSystemBars() {
        val app = source("SocratesApp.kt")
        val learning = app.substringAfter("if (resource == \"教学与测验\")").substringBefore("resource?.takeUnless")
        assertTrue(learning.contains("androidx.compose.ui.window.Dialog"))
        assertTrue(learning.contains("decorFitsSystemWindows = false"))
        assertTrue(learning.contains("SyncDialogSystemBars()"))
        assertTrue(app.contains("resource == \"教学与测验\" ->"))
        assertTrue(learning.contains("windowInsetsPadding(AppSafeInsets)"))
        assertTrue(learning.contains("Modifier.fillMaxSize().background(SocratesDesign.Page)"))
    }

    @Test fun inChatFindAndNativeSettingsScrollOnShortWindows() {
        val app = source("SocratesApp.kt")
        assertTrue(app.contains("chat-find-bar"))
        assertFalse(app.contains("搜索当前会话"))
        assertTrue("Sheets own IME avoidance once", source("SocratesControls.kt").contains("windowInsetsPadding(AppSafeInsets).imePadding()"))
        assertTrue("The account entry must route to the native Settings dialog",
            app.contains("if (profile) NativeSettingsDialog("))
        val settings = source("NativeSettings.kt")
        assertTrue(settings.contains("BackHandler { back() }"))
        assertTrue(settings.contains(".blockPointerFallthrough()"))
        assertTrue(settings.contains("windowInsetsPadding(AppSafeInsets).imePadding()"))
        assertTrue(settings.contains("LazyColumn(modifier.fillMaxWidth(), state = state"))
        assertTrue(settings.contains("SettingsList(visible, paint, if (general) generalScroll else indexScroll, Modifier.weight(1f))"))
        assertFalse(settings.contains("statusBarsPadding()"))
        assertFalse(settings.contains("navigationBarsPadding()"))
    }

    @Test fun providerManagerClearsSystemBarsAndOwnsBackInsideItsDialog() {
        val text = source("ProviderSheet.kt")
        assertTrue(text.contains("fun ProviderSheet(accountKey: String, onDismiss: () -> Unit)"))
        assertTrue(text.contains("key = \"providers-\$accountKey-\$server\""))
        assertTrue(text.contains("decorFitsSystemWindows = false"))
        assertTrue(text.contains("windowInsetsPadding(AppSafeInsets)"))
        assertTrue(text.contains("SocratesPageHeader("))
        val dialogBody = text.substringAfter("Dialog(onDismissRequest = onDismiss").substringBefore("deleting?.let")
        assertTrue("BackHandler must live in the dialog window to receive back", dialogBody.contains("BackHandler"))
    }

    @Test fun providerManagerViewStateIsScopedToTheSignedInAccount() {
        val app = source("SocratesApp.kt")
        assertTrue(app.contains("ProviderSheet(accountKey = ui.accountName"))
    }

    @Test fun longChipRowsScrollInsteadOfClipping() {
        assertTrue(source("LearningScreens.kt").contains("Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState())"))
        assertTrue(source("GlobalSearchSheet.kt").contains("Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState())"))
    }

    @Test fun shareSheetScrollsAndProjectEmptyStateMatchesTheVisibleFilter() {
        assertTrue(source("SessionShareSheet.kt").contains("verticalScroll(rememberScrollState())"))
        val project = source("ProjectResourcesSheet.kt")
        assertTrue(project.contains("val visibleSessions = sessions.filter"))
        assertTrue(project.contains("if (visibleSessions.isEmpty())"))
        assertTrue(project.contains("items(visibleSessions, key = { it.id })"))
    }

    @Test fun workspaceKeepsCodexGatewayVisible() {
        assertTrue(source("WorkSpace.kt").contains("destination(\"Codex\", ReferenceGlyph.Code)"))
    }

    @Test fun workspaceAndDirectoryGroupsUseBigTechGroupedRows() {
        val workspace = source("WorkSpace.kt")
        assertTrue(workspace.contains("Text(\"工作区\""))
        assertTrue(workspace.contains("DirectoryGroup(\"快速开始\""))
        assertTrue(workspace.contains("subtitle = \"回到未完成的草稿或当前会话\""))
        assertFalse(workspace.contains("把想法，变成进展。"))
        assertFalse(workspace.contains("SocratesButton(onClick = onOpenChat"))
        val settings = source("NativeSettings.kt")
        assertTrue(settings.contains("rows.forEachIndexed { index, row ->"))
        assertTrue(settings.contains(".clip(shape).background(paint.group)"))
        assertTrue(settings.contains("border(Dp.Hairline, SocratesDesign.LineSubtle, shape)"))
        assertTrue(settings.contains("ReferenceGlyph.ChevronRight"))
        assertTrue(settings.contains("if (index < rows.lastIndex)"))
    }

    @Test fun originalDownloadsAreStagedAndFailedDestinationsAreRemoved() {
        val viewModel = source("FeatureViewModel.kt")
        assertTrue(viewModel.contains("File.createTempFile(\"download-\", \".tmp\""))
        assertTrue(viewModel.contains("deletePendingDocument(resolver, destination)"))
        assertTrue(viewModel.contains("DocumentsContract.deleteDocument"))
    }

    @Test fun dictationDoesNotDependOnReplyGenerationFinishing() {
        val record = source("SocratesApp.kt").substringAfter("fun record() {").substringBefore("fun openResource")
        assertFalse(record.contains("ui.streaming"))
        assertFalse(record.contains("ui.busy"))
    }

    @Test fun attachmentsAreLabeledOnceAndMissingRunDetailsAreExplained() {
        assertFalse("MessageDetails must not repeat MessageAttachmentList labels", source("MessageDetails.kt").contains("\"附件 · \""))
        assertTrue(source("TaskExecutionSheet.kt").contains("尚未获取到最近一次运行记录详情"))
        val actions = source("ChatActions.kt")
        assertTrue(actions.contains("heightIn(min = 48.dp)"))
        assertTrue(actions.contains("listOf(ChatModePresets.image, ChatModePresets.research, ChatModePresets.study"))
        assertTrue(actions.contains("listOf(ChatModePresets.write, ChatModePresets.site, ChatModePresets.analyze, ChatModePresets.explore)"))
        assertTrue(actions.contains("Modifier.widthIn(max = 296.dp)"))
        assertFalse(actions.contains("chunked(2)"))
        assertTrue(actions.contains("floatingBottomPadding = bottomClearance"))
        assertTrue(actions.contains("desiredHeight.coerceAtMost(heightAboveComposer)"))
        assertFalse(actions.contains("thumbFraction"))
        assertFalse(actions.contains("Color.White.copy(alpha = .28f)"))
        assertTrue(actions.contains("dimBehind = false"))
        assertTrue(source("AttachmentTextEditor.kt").contains("SocratesAlert("))
    }

    @Test fun highFrequencySubpagesShareTheQuietNativeHeaderAndDirectoryRows() {
        listOf("NativeSettings.kt", "FeatureScreens.kt", "ProviderSheet.kt", "LearningScreens.kt").forEach { name ->
            assertTrue("$name must use the shared quiet page header", source(name).contains("SocratesPageHeader("))
        }
        val features = source("FeatureScreens.kt")
        assertTrue(features.contains("featureGlyph(kind)"))
        assertTrue(features.contains("horizontalArrangement = Arrangement.spacedBy(14.dp)"))
        assertFalse(features.contains("containerColor = SocratesDesign.PhoneControl, onClick = onSelect"))
        val library = source("LibraryFileRow.kt")
        assertTrue(library.contains("Color.Transparent"))
        assertTrue(library.contains("background(SocratesDesign.PhoneControl, CircleShape)"))
        assertTrue("login must use the same quiet circular close action", source("LoginScreen.kt").contains("SocratesHeaderButton("))
    }

    @Test fun queuedDispatchCannotConsumeTheLiveComposerDraftOrAttachments() {
        val viewModel = source("ChatViewModel.kt")
        assertTrue(viewModel.contains("sendInternal(next.text, consumeComposer = false, queuedConnectors = next.connectors"))
        assertTrue(viewModel.contains("expectedDraftKey = ui.composerDraft.key"))
        assertTrue(viewModel.contains("else -> queuedConnectors.toList()"))
        assertTrue(viewModel.contains("ComposerConnectorContext.instruction(turnConnectors)?.let { put(\"_connectorContext\", it) }"))
        assertTrue(viewModel.contains("val composerAttachments = if (consumeComposer) snapshot.attachments else emptyList()"))
        assertTrue(viewModel.contains("if (replay == null && consumeComposer) removeComposerDraft(snapshot)"))
        assertTrue(viewModel.contains("attachments = if (replay == null && consumeComposer) emptyList() else snapshot.attachments"))
    }

    @Test fun removingTheFinalQueuedMessageClearsThePausedInboxGate() {
        val viewModel = source("ChatViewModel.kt")
        assertTrue(viewModel.contains("queuedMessagesPaused = if (remaining.isEmpty()) false else ui.queuedMessagesPaused"))
    }



    @Test fun draftProtectionCoversQueuedFollowUps() {
        val app = source("SocratesApp.kt")
        assertTrue(app.contains("vm.state.value.queuedMessages.isNotEmpty()"))
        assertTrue(app.contains("vm.state.value.composerDraft.connectors.isNotEmpty()"))
        assertTrue(app.contains("当前有未发送的文字、附件、应用上下文或排队追问"))
    }

    @Test fun leavingIncognitoConfirmsBeforeDiscardingItsDraft() {
        val app = source("SocratesApp.kt")
        assertTrue(app.contains("\"incognito\" -> if (ui.incognito || ui.composerDraft.connectors.isNotEmpty()) protectDraft { vm.toggleIncognito() } else vm.toggleIncognito()"))
        assertTrue(app.contains("onIncognito = { if (ui.incognito || ui.composerDraft.connectors.isNotEmpty()) protectDraft { vm.toggleIncognito() } else vm.toggleIncognito() }"))
        assertFalse(app.contains("\"incognito\" -> vm.toggleIncognito()"))
    }

    @Test fun queueActionsExposeSingleClickableAccessibilityNames() {
        val app = source("SocratesApp.kt")
        assertFalse(app.contains("private fun HomeChip("))
        assertTrue(app.contains("private fun QueueTextAction("))
        assertTrue(app.contains(".clearAndSetSemantics { contentDescription = label }"))
    }
}
