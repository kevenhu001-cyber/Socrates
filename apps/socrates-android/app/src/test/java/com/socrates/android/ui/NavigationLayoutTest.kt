package com.socrates.android.ui

import java.io.File
import org.junit.Assert.*
import org.junit.Test

class NavigationLayoutTest {
    private val directory = listOf(File("src/main/java/com/socrates/android/ui"),
        File("app/src/main/java/com/socrates/android/ui"),
        File("apps/socrates-android/app/src/main/java/com/socrates/android/ui")).first { it.isDirectory }
    private fun source(name: String) = File(directory, name).readText()

    @Test fun headerKeepsTheMobileChromeQuietAndMovesDestinationsToTheBottomNav() {
        val header = source("SocratesApp.kt").substringAfter("internal fun ChatHeader").substringBefore("private fun CircleAction")
        assertFalse(header.contains("ChatWorkspaceTabs"))
        assertTrue(header.contains("CircleAction(\"打开侧边栏\", onMenu"))
        assertTrue(header.contains("if (!work) Row(Modifier.align(Alignment.CenterEnd)"))
        assertTrue(header.contains("CircleAction(\"语音选项\", onVoice"))
        assertTrue(header.contains("CircleAction(\"对话菜单\""))
        val app = source("SocratesApp.kt")
        assertTrue(app.contains("private fun ChatBottomNav("))
        assertTrue(app.contains("Triple(\"主页\", ReferenceGlyph.Home"))
        assertTrue(app.contains("Triple(\"学习中心\", ReferenceGlyph.Learning"))
        assertTrue(app.contains("Triple(\"更多\", ReferenceGlyph.MoreApps"))
        assertTrue(app.contains("!voice.active && WindowInsets.ime.getBottom(LocalDensity.current) == 0"))
    }

    @Test fun savedConversationWithoutMessagesKeepsMenuAvailable() {
        assertTrue(source("SocratesApp.kt").contains("hasConversation = ui.messages.isNotEmpty() || ui.current?.persisted == true"))
    }

    @Test fun recordingCannotStartNewChatFromConversationMenu() {
        val header = source("SocratesApp.kt").substringAfter("internal fun ChatHeader").substringBefore("private fun CircleAction")
        assertTrue(header.contains("SocratesMenuItem({ Text(\"新建对话\") }, { menu = false; onNew() }, enabled = !recording"))
    }

    @Test fun phoneChromeUsesQuietBottomDestinationsWithoutTheRetiredSectionDock() {
        val app = source("SocratesApp.kt")
        val sidebar = source("NativeSidebarSurface.kt")
        assertFalse(app.contains("PhoneSectionDock"))
        assertFalse(app.contains("phone-section-dock"))
        assertTrue(app.contains("private fun ChatBottomNav("))
        assertTrue(app.contains("socrates_mark"))
        listOf("主页", "学习中心", "更多").forEach {
            assertTrue("Sidebar keeps phone destination $it", sidebar.contains("\"$it\""))
        }
        assertTrue(sidebar.contains("val searchResults = rememberLazyListState()"))
        assertTrue(sidebar.contains("val listState = if (searching) searchResults else history"))
        assertTrue(sidebar.contains("if (searching && !previousSearching.value) searchResults.scrollToItem(0)"))
    }

    @Test fun drawerIsAnInWindowOverlaySoTheScrimAndFooterCoverTheRealWindow() {
        val controls = source("SocratesControls.kt")
        val drawer = controls.substringAfter("fun SocratesNavigationDrawer").substringBefore("fun SocratesDrawerSheet")
        assertFalse("A separate Dialog window is inset by the status bar on some OEMs", drawer.contains("Dialog("))
        assertFalse(drawer.contains("DialogWindowProvider"))
        assertTrue(drawer.contains("BackHandler { drawerState.close() }"))
        assertTrue(source("SocratesApp.kt").contains("SocratesDrawerSheet(Modifier.fillMaxWidth(.88f)"))
        assertTrue(drawer.contains("Modifier.clearAndSetSemantics {}"))
        assertTrue(controls.contains("WindowInsets.systemGestures.only(WindowInsetsSides.Bottom)"))
    }
}
