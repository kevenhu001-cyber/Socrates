package com.socrates.android

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.socrates.android.data.ChatSession
import com.socrates.android.data.ProviderEntry
import com.socrates.android.ui.*
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test

/** Device tests for later execution. Compiling this source is NOT executing it. */
class NavigationLayoutUiTest {
    @get:Rule val compose = createComposeRule()

    @Test fun animatedDrawerReleasesUnderlyingActionsOnlyAfterItCloses() {
        lateinit var drawer: SocratesDrawerState
        compose.setContent {
            drawer = rememberSocratesDrawerState()
            SocratesTheme {
                SocratesNavigationDrawer(drawer, drawerContent = {
                    SocratesDrawerSheet(Modifier.fillMaxWidth(.8f)) { Text("会话导航") }
                }) {
                    SocratesButton(onClick = drawer::open) { Text("打开对话导航") }
                }
            }
        }
        compose.onNodeWithText("打开对话导航").performClick()
        compose.onNodeWithText("会话导航").assertIsDisplayed()
        compose.onNodeWithText("打开对话导航").assertDoesNotExist()
        compose.onNodeWithTag("drawer-scrim").performTouchInput { click(androidx.compose.ui.geometry.Offset(width * .9f, centerY)) }
        compose.onNodeWithTag("drawer-overlay").assertDoesNotExist()
        compose.onNodeWithText("打开对话导航").assertIsDisplayed().assertHasClickAction()
    }

    @Test fun blankDrawerSpaceDoesNotCloseAndOutsideTapDoes() {
        val drawer = SocratesDrawerState()
        compose.setContent {
            Box(Modifier.requiredSize(300.dp, 300.dp).testTag("drawer-host")) {
                SocratesNavigationDrawer(drawer, drawerContent = {
                    SocratesDrawerSheet(Modifier.fillMaxWidth(.8f)) { Text("导航") }
                }) { Text("对话") }
            }
        }
        compose.runOnIdle { drawer.open() }
        val host = compose.onNodeWithTag("drawer-host")
        host.performTouchInput { click(androidx.compose.ui.geometry.Offset(width * .6f, height * .5f)) }
        compose.runOnIdle { org.junit.Assert.assertTrue(drawer.isOpen) }
        host.performTouchInput { click(androidx.compose.ui.geometry.Offset(width * .95f, height * .5f)) }
        compose.onNodeWithTag("drawer-overlay").assertDoesNotExist()
    }


    @Test fun workspaceUsesCompactGroupedDestinationsAndWorkingQuickActions() {
        var action = ""
        compose.setContent {
            SocratesTheme {
                Box(Modifier.requiredSize(390.dp, 844.dp)) {
                    WorkSpace(
                        onOpenChat = { action = "chat" },
                        onAttach = { action = "attach" },
                        onSettings = { action = "settings" },
                        onFeature = { action = it },
                    )
                }
            }
        }

        compose.onNodeWithText("工作区").assertIsDisplayed()
        compose.onNodeWithText("快速开始").assertIsDisplayed()
        compose.onNodeWithText("回到未完成的草稿或当前会话").assertIsDisplayed()
        compose.onNodeWithText("把想法，变成进展。", substring = true).assertDoesNotExist()
        compose.onNodeWithText("继续对话").performTouchInput { click(center) }
        compose.runOnIdle { assertEquals("chat", action) }
        compose.onNodeWithText("添加资料").performTouchInput { click(center) }
        compose.runOnIdle { assertEquals("attach", action) }
    }

    @Test fun conversationHeaderKeepsTheReadingCanvasQuiet() {
        compose.setContent {
            SocratesTheme {
                Box(Modifier.requiredSize(320.dp, 100.dp)) {
                    ChatHeader(false, false, ChatSession(title = "产品计划"), {}, {}, {})
                }
            }
        }
        compose.onNodeWithText("产品计划").assertDoesNotExist()
        compose.onNodeWithContentDescription("对话菜单").assertIsDisplayed()
    }

    @Test fun branchedConversationHeaderLinksOriginalConversation() {
        var action = ""
        val wire = org.json.JSONObject().put("branchedFrom", org.json.JSONObject().put("sessionId", "parent-session"))
        compose.setContent {
            SocratesTheme {
                Box(Modifier.requiredSize(320.dp, 100.dp)) {
                    ChatHeader(false, false, ChatSession(id = "fork", title = "分支对话", wire = wire), { action = it }, {}, {})
                }
            }
        }
        compose.onNodeWithContentDescription("对话菜单").performClick()
        compose.onNodeWithText("原始对话").performClick()
        compose.runOnIdle { assertEquals("parent", action) }
    }

    @Test fun narrowLargeTypeHeaderKeepsFloatingActionsSeparate() {
        var density = 1f
        var menu = 0
        compose.setContent {
            val base = LocalDensity.current
            density = base.density
            CompositionLocalProvider(LocalDensity provides Density(base.density, 2f)) {
                SocratesTheme {
                    Box(Modifier.requiredSize(400.dp, 180.dp)) {
                        ChatHeader(true, false, null, {}, { menu++ }, {})
                    }
                }
            }
        }
        val header = compose.onNodeWithTag("chat-header").fetchSemanticsNode().boundsInRoot
        val left = compose.onNodeWithContentDescription("打开侧边栏").fetchSemanticsNode().boundsInRoot
        val right = compose.onNodeWithContentDescription("对话菜单").fetchSemanticsNode().boundsInRoot
        assertTrue(left.left >= header.left)
        assertTrue(right.right <= header.right)
        assertTrue(left.right <= right.left)
        listOf(left, right).forEach { bounds ->
            assertTrue(bounds.width >= 44f * density - 1f)
            assertTrue(bounds.height >= 44f * density - 1f)
        }
        compose.onNodeWithContentDescription("打开侧边栏").performClick()
        compose.onNodeWithText("聊天").assertDoesNotExist()
        compose.runOnIdle { assertEquals(1, menu) }
    }

    @Test fun conversationHeaderKeepsVoiceAndMenuInsteadOfInventingRoutes() {
        var newChat = 0
        compose.setContent {
            SocratesTheme {
                Box(Modifier.requiredSize(320.dp, 180.dp)) {
                    ChatHeader(false, false, null, {}, {}, { newChat++ })
                }
            }
        }
        compose.onNodeWithText("工作").assertDoesNotExist()
        compose.onNodeWithContentDescription("语音选项").assertIsDisplayed()
        compose.onNodeWithContentDescription("对话菜单").performClick()
        compose.onNodeWithText("新建对话").assertIsDisplayed().performClick()
        compose.runOnIdle { assertEquals(1, newChat) }
    }

    @Test fun shortLargeTypeDrawerKeepsBothBottomControlsVisibleWithSearchExpanded() {
        var profile = 0
        var newChat = 0
        compose.setContent {
            val base = LocalDensity.current
            CompositionLocalProvider(LocalDensity provides Density(base.density, 2f)) {
                SocratesTheme {
                    Box(Modifier.requiredSize(256.dp, 300.dp)) {
                        Sidebar(onNew = { newChat++ }, onProfile = { profile++ })
                    }
                }
            }
        }

        compose.onNodeWithContentDescription("搜索对话").performClick()
        compose.onNode(hasSetTextAction()).performImeAction()
        compose.waitForIdle()
        compose.onNodeWithContentDescription("设置").assertIsDisplayed().performClick()
        compose.onNodeWithContentDescription("新聊天").assertIsDisplayed().performClick()
        compose.runOnIdle { assertEquals(1, profile); assertEquals(1, newChat) }
    }

    @OptIn(ExperimentalTestApi::class)
    @Test fun longHistoryScrollsAboveFixedControlsAndSearchRestoresPosition() {
        compose.setContent {
            SocratesTheme {
                Box(Modifier.requiredSize(256.dp, 360.dp)) {
                    Sidebar(ChatUiState(loggedIn = true, sessions = (1..50).map {
                        ChatSession(id = "layout-test-$it", title = "回归夹具 $it")
                    }))
                }
            }
        }
        val settings = compose.onNodeWithContentDescription("设置")
        val footerTop = settings.assertIsDisplayed().fetchSemanticsNode().boundsInRoot.top
        compose.onNodeWithTag("sidebar-list").performScrollToIndex(51) // Directory, heading, then 50 conversations.
        val last = compose.onNodeWithText("回归夹具 50")
        assertTrue(last.assertIsDisplayed().fetchSemanticsNode().boundsInRoot.bottom <= footerTop)
        assertEquals(footerTop, settings.fetchSemanticsNode().boundsInRoot.top, 1f)
        compose.onNodeWithContentDescription("新聊天").assertIsDisplayed().assertHasClickAction()
        compose.onNodeWithContentDescription("搜索对话").performClick()
        compose.waitUntilExactlyOneExists(hasSetTextAction(), timeoutMillis = 2_000)
        compose.onNode(hasSetTextAction()).assertIsDisplayed().performImeAction()
        compose.onNodeWithContentDescription("退出搜索").performClick()
        last.assertIsDisplayed()
    }

    @OptIn(ExperimentalTestApi::class)
    @Test fun reopeningSearchStartsAtTop() {
        compose.setContent {
            SocratesTheme {
                Box(Modifier.requiredSize(256.dp, 360.dp)) {
                    Sidebar(ChatUiState(loggedIn = true, sessions = (1..50).map {
                        ChatSession(id = "search-test-$it", title = "搜索夹具 $it")
                    }))
                }
            }
        }
        val list = compose.onNodeWithTag("sidebar-list")
        compose.onNodeWithContentDescription("搜索对话").performClick()
        compose.waitUntilExactlyOneExists(hasSetTextAction(), timeoutMillis = 2_000)
        compose.onNode(hasSetTextAction()).assertIsDisplayed().performImeAction()
        list.performScrollToIndex(51)
        compose.onNodeWithText("搜索夹具 50").assertIsDisplayed()

        list.performScrollToIndex(0)
        compose.onNodeWithContentDescription("退出搜索").performClick()
        compose.onNodeWithContentDescription("搜索对话").performClick()
        compose.waitUntilExactlyOneExists(hasSetTextAction(), timeoutMillis = 2_000)
        compose.onNode(hasSetTextAction()).assertIsDisplayed()
    }

    @Test fun historyMenuAndRowOpenDifferentActionsAndCarryLocalQueryIntoFullTextSearch() {
        val item = ChatSession(id = "known-session", title = "课程笔记")
        var managed: String? = null
        var opened: String? = null
        var search: String? = null
        compose.setContent {
            SocratesTheme {
                NativeSidebarSurface(ui = ChatUiState(loggedIn = true, sessions = listOf(item)),
                    onNew = {}, onSelect = { opened = it.id }, onClose = {}, onHome = {}, onLearning = {},
                    onMore = {}, onProfile = {}, onRefresh = {},
                    onSessionMenu = { managed = it.id }, onRestore = {}, onGlobalSearch = { search = it }, onAuth = {})
            }
        }
        val list = compose.onNodeWithTag("sidebar-list")
        list.performScrollToNode(hasText("课程笔记"))
        compose.onNodeWithText("课程笔记").performTouchInput { longClick() }
        compose.runOnIdle { assertEquals(item.id, managed); assertNull(opened) }
        compose.onNodeWithText("课程笔记").performClick()
        compose.runOnIdle { assertEquals(item.id, opened) }
        compose.onNodeWithContentDescription("搜索对话").performClick()
        compose.onNode(hasSetTextAction()).performTextInput("不同的关键词")
        list.performScrollToNode(hasText("清除筛选"))
        compose.onNodeWithText("清除筛选").performClick()
        list.performScrollToNode(hasSetTextAction())
        compose.onNode(hasSetTextAction()).performTextInput("课程")
        list.performScrollToNode(hasText("在服务器搜索消息全文"))
        compose.onNodeWithText("在服务器搜索消息全文").performClick()
        compose.runOnIdle { assertEquals("课程", search) }
    }

    @Test fun guestSidebarExplainsSyncAndOffersDirectSignIn() {
        var auth = 0
        compose.setContent {
            SocratesTheme {
                NativeSidebarSurface(ChatUiState(loggedIn = false), onNew = {}, onSelect = {}, onClose = {}, onHome = {}, onLearning = {},
                    onMore = {}, onProfile = {}, onRefresh = {}, onSessionMenu = {}, onRestore = {}, onGlobalSearch = {}, onAuth = { auth++ })
            }
        }
        compose.onNodeWithTag("sidebar-guest-state").assertIsDisplayed()
        compose.onNodeWithText("登录后同步聊天历史").assertIsDisplayed()
        compose.onNodeWithText("登录或创建账户").performClick()
        compose.runOnIdle { assertEquals(1, auth) }
    }

    @Test fun drawerOverlayCoversTheHostWindowAndKeepsItsFooterOnScreen() {
        val drawer = SocratesDrawerState()
        compose.setContent {
            SocratesTheme {
                Box(Modifier.testTag("drawer-host").requiredSize(320.dp, 480.dp)) {
                    SocratesNavigationDrawer(drawer, gesturesEnabled = false, drawerContent = {
                        SocratesDrawerSheet(Modifier.fillMaxWidth(.8f)) {
                            Text("Socrates")
                            Box(Modifier.weight(1f))
                            Text("聊天", Modifier.testTag("drawer-footer"), fontSize = 17.sp)
                        }
                    }) { Text("会话", Modifier.testTag("drawer-content")) }
                }
            }
        }
        val host = compose.onNodeWithTag("drawer-host").fetchSemanticsNode().boundsInRoot
        compose.runOnIdle { drawer.open() }
        val overlay = compose.onNodeWithTag("drawer-overlay").fetchSemanticsNode().boundsInRoot
        assertEquals(host.left, overlay.left, 1f)
        assertEquals(host.top, overlay.top, 1f)
        assertEquals(host.right, overlay.right, 1f)
        assertEquals(host.bottom, overlay.bottom, 1f)
        compose.onNodeWithTag("drawer-content").assertDoesNotExist()
        val footer = compose.onNodeWithTag("drawer-footer").fetchSemanticsNode().boundsInRoot
        assertTrue("footer must stay inside the window", footer.bottom <= host.bottom + 1f)
        assertEquals(host.bottom, footer.bottom, 1f)
        compose.onNodeWithTag("drawer-scrim").performTouchInput { click(androidx.compose.ui.geometry.Offset(width * .9f, centerY)) }
        compose.onNodeWithTag("drawer-overlay").assertDoesNotExist()
        compose.onNodeWithTag("drawer-content").assertIsDisplayed()
    }

    @Test fun liveComposerStripShowsRecordedActivityAndCompletedCount() {
        compose.setContent {
            SocratesTheme {
                Box(Modifier.requiredSize(320.dp, 120.dp)) {
                    ComposerActivityStrip("正在检索论文", 2)
                }
            }
        }
        compose.onNodeWithTag("composer-activity-strip").assertIsDisplayed()
        compose.onNodeWithText("正在检索论文").assertIsDisplayed()
        compose.onNodeWithText("已完成 2 项").assertIsDisplayed()
    }

    @Test fun existingConversationKeepsVoiceAndActions() {
        compose.setContent {
            SocratesTheme {
                Box(Modifier.requiredSize(320.dp, 100.dp)) {
                    ChatHeader(false, false, ChatSession(id = "title", title = "论文分析"), {}, {}, {})
                }
            }
        }
        compose.onNodeWithContentDescription("语音选项").assertIsDisplayed()
        compose.onNodeWithText("论文分析").assertDoesNotExist()
        compose.onNodeWithContentDescription("对话菜单").performClick()
        compose.onNodeWithText("新建对话").assertIsDisplayed()
        compose.onNodeWithText("在聊天中查找").assertIsDisplayed()
    }

    @Test fun workspaceKeepsHeaderFreeOfConversationControls() {
        compose.setContent {
            SocratesTheme {
                Box(Modifier.requiredSize(320.dp, 100.dp)) {
                    ChatHeader(true, false, ChatSession(id = "workspace", title = "工作区"), {}, {}, {})
                }
            }
        }
        compose.onNodeWithContentDescription("语音选项").assertDoesNotExist()
        compose.onNodeWithContentDescription("对话菜单").assertDoesNotExist()
    }

    @Test fun unpersistedConversationHidesShareLinkButKeepsTextExport() {
        compose.setContent {
            SocratesTheme {
                Box(Modifier.requiredSize(320.dp, 100.dp)) {
                    ChatHeader(false, false, ChatSession(id = "private", title = "隐秘"), {}, {}, {})
                }
            }
        }
        compose.onNodeWithContentDescription("对话菜单").performClick()
        compose.onNodeWithText("分享会话链接").assertDoesNotExist()
        compose.onNodeWithText("分享聊天文本").assertIsDisplayed()
    }

    @Test fun persistedConversationShowsShareLink() {
        compose.setContent {
            SocratesTheme {
                Box(Modifier.requiredSize(320.dp, 100.dp)) {
                    ChatHeader(false, false, ChatSession(id = "saved", title = "已保存", persisted = true), {}, {}, {})
                }
            }
        }
        compose.onNodeWithContentDescription("对话菜单").performClick()
        compose.onNodeWithText("分享会话链接").assertIsDisplayed()
    }

    @Test fun recordingDisablesNewChatInConversationMenu() {
        compose.setContent {
            SocratesTheme {
                Box(Modifier.requiredSize(320.dp, 100.dp)) {
                    ChatHeader(false, true, ChatSession(id = "active", title = "进行中的对话"), {}, {}, {})
                }
            }
        }
        compose.onNodeWithContentDescription("对话菜单").performClick()
        compose.onNodeWithText("新建对话").assertIsNotEnabled()
    }

    @Test fun providerDetailsAndActivationAreSeparateActions() {
        var opened = 0
        var activated = 0
        compose.setContent {
            SocratesTheme {
                Box(Modifier.requiredSize(320.dp, 160.dp)) {
                    NativeProviderRow(
                        ProviderEntry("test", "Custom", "https://api.deepseek.com", "model", null, true, false, false, false, "deepseek"),
                        busy = false, onOpen = { opened++ }, onActivate = { activated++ },
                    )
                }
            }
        }
        compose.onNodeWithText("启用").performClick()
        compose.runOnIdle { assertEquals(0, opened); assertEquals(1, activated) }
        compose.onNodeWithText("Custom", substring = true).performClick()
        compose.runOnIdle { assertEquals(1, opened); assertEquals(1, activated) }
    }

    @Composable
    private fun Sidebar(ui: ChatUiState = ChatUiState(), onNew: () -> Unit = {}, onProfile: () -> Unit = {}) {
        NativeSidebarSurface(ui, onNew = onNew, onSelect = {}, onClose = {}, onHome = {}, onLearning = {},
            onMore = {}, onProfile = onProfile, onRefresh = {}, onSessionMenu = {}, onRestore = {}, onGlobalSearch = {}, onAuth = {})
    }
}
