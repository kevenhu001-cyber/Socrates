package com.socrates.android

import android.content.res.Configuration
import androidx.compose.ui.test.*
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Rule
import org.junit.Test

/** Offline smoke tests: no production account, server writes, or fabricated responses. */
class NativeUiTest {
    @get:Rule val compose = createAndroidComposeRule<MainActivity>()

    @Test fun homeShowsReferenceControls() {
        waitHome()
        compose.onNodeWithContentDescription("消息输入框").assertExists()
        compose.onNodeWithContentDescription("打开侧边栏").assertExists()
        compose.onNodeWithContentDescription("聊天工具").assertExists()
        compose.onNodeWithText("询问 Socrates").assertIsDisplayed()
        capture("home")
    }

    @Test fun attachmentMenuActivatesWritingModeWithoutPresetDraft() {
        waitHome()
        compose.onNodeWithContentDescription("聊天工具").performClick()
        val dark = (compose.activity.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        capture(if (dark) "glass-tools-menu-dark" else "glass-tools-menu")
        clickAttachmentAction("写作")
        compose.waitUntil(2_000) { compose.onAllNodesWithText("写作模式", substring = true).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("写作模式", substring = true).assertExists()
        compose.onAllNodesWithText("写一封邀请同事参加读书会的简短邮件").assertCountEquals(0)
        compose.onNodeWithText("描述想写的内容").assertExists()
        compose.onNodeWithContentDescription("消息输入框").performTextInput("自己的内容")
        capture("home-writing-mode")
        compose.onNodeWithContentDescription("关闭写作模式").performClick()
        compose.onNodeWithText("写作模式", substring = true).assertDoesNotExist()
        compose.onNodeWithContentDescription("消息输入框").assertTextContains("自己的内容")
    }

    @Test fun attachmentMenuActivatesResearchMode() {
        waitHome()
        compose.onNodeWithContentDescription("聊天工具").performClick()
        clickAttachmentAction("深度调研")
        compose.waitUntil(2_000) { compose.onAllNodesWithText("深度调研模式", substring = true).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("深度调研模式", substring = true).assertExists()
        compose.onNodeWithText("描述想调研的问题").assertExists()
        compose.onNodeWithContentDescription("关闭深度调研模式").performClick()
        compose.onNodeWithText("深度调研模式", substring = true).assertDoesNotExist()
    }

    @Test fun incognitoHomeUsesEphemeralPlaceholderAndHidesDurableModes() {
        waitHome()
        compose.onNodeWithContentDescription("聊天工具").performClick()
        revealAttachmentAction("隐秘聊天")
        compose.onNodeWithText("隐秘聊天").performClick()
        compose.onNodeWithText("隐秘聊天，不会被保存").assertExists()
        compose.onNodeWithContentDescription("聊天工具").performClick()
        org.junit.Assert.assertTrue(compose.onAllNodes(hasText("深度调研", substring = true) and isNotEnabled()).fetchSemanticsNodes().isNotEmpty())
        compose.onNodeWithText("更多功能").performClick()
        org.junit.Assert.assertTrue(compose.onAllNodes(hasText("拍照", substring = true) and isNotEnabled()).fetchSemanticsNodes().isNotEmpty())
        org.junit.Assert.assertTrue(compose.onAllNodes(hasText("写作", substring = true) and isEnabled()).fetchSemanticsNodes().isNotEmpty())
        revealAttachmentAction("退出隐秘聊天")
        compose.onNodeWithText("退出隐秘聊天").performClick()
        compose.onNodeWithText("询问 Socrates").assertExists()
    }

    @Test fun composerRestsAsOneCapsuleThenExpandsAfterFocus() {
        waitHome()
        fun compactRow() {
            val editor = compose.onNodeWithContentDescription("消息输入框").fetchSemanticsNode().boundsInRoot
            val tools = compose.onNodeWithContentDescription("聊天工具").fetchSemanticsNode().boundsInRoot
            val action = compose.onNodeWithContentDescription("语音输入").fetchSemanticsNode().boundsInRoot
            org.junit.Assert.assertEquals(editor.center.y, tools.center.y, 1f)
            org.junit.Assert.assertEquals(tools.center.y, action.center.y, 1f)
            org.junit.Assert.assertTrue(tools.right <= editor.left + 1f)
            org.junit.Assert.assertTrue(editor.right <= action.left + 1f)
        }
        fun stackedRows(actionDescription: String) {
            val editor = compose.onNodeWithContentDescription("消息输入框").fetchSemanticsNode().boundsInRoot
            val tools = compose.onNodeWithContentDescription("聊天工具").fetchSemanticsNode().boundsInRoot
            val action = compose.onNodeWithContentDescription(actionDescription).fetchSemanticsNode().boundsInRoot
            org.junit.Assert.assertTrue(editor.bottom <= tools.top + 1f)
            org.junit.Assert.assertEquals(tools.center.y, action.center.y, 1f)
            org.junit.Assert.assertTrue(tools.right <= action.left + 1f)
        }
        compactRow()
        capture("compact-composer")
        compose.onNodeWithContentDescription("消息输入框").performClick()
        compose.waitUntil(1_000) {
            val config = compose.onNodeWithContentDescription("消息输入框").fetchSemanticsNode().config
            config.contains(androidx.compose.ui.semantics.SemanticsProperties.Focused) &&
                config[androidx.compose.ui.semantics.SemanticsProperties.Focused]
        }
        compose.waitForIdle()
        stackedRows("语音输入")
        capture("focused-composer")
        val voiceSlot = compose.onNodeWithContentDescription("语音输入").fetchSemanticsNode().boundsInRoot
        compose.onNodeWithContentDescription("消息输入框").performTextInput("验收胶囊输入框")
        compose.waitForIdle()
        compose.onNodeWithContentDescription("语音输入").assertDoesNotExist()
        stackedRows("发送消息")
        val sendSlot = compose.onNodeWithContentDescription("发送消息").fetchSemanticsNode().boundsInRoot
        org.junit.Assert.assertEquals(voiceSlot.right, sendSlot.right, 1f)
        org.junit.Assert.assertEquals(voiceSlot.width, sendSlot.width, 1f)
        compose.onNodeWithContentDescription("消息输入框").performTextInput("\n第二行")
        compose.waitForIdle()
        stackedRows("发送消息")
        compose.onAllNodesWithContentDescription("打开侧边栏", useUnmergedTree = true).assertCountEquals(1)
        compose.onAllNodesWithContentDescription("聊天工具").assertCountEquals(1)
    }


    @Test fun tappingTranscriptReturnsSingleLineDraftToCompactComposer() {
        waitHome()
        val input = compose.onNodeWithContentDescription("消息输入框")
        input.performClick()
        input.performTextInput("保留草稿")
        compose.waitForIdle()
        val editor = input.fetchSemanticsNode().boundsInRoot
        val tools = compose.onNodeWithContentDescription("聊天工具").fetchSemanticsNode().boundsInRoot
        org.junit.Assert.assertTrue(editor.bottom <= tools.top + 1f)
        compose.onNodeWithTag("chat-transcript").performTouchInput {
            click(androidx.compose.ui.geometry.Offset(8f, 8f))
        }
        compose.waitUntil(3_000) {
            val bounds = input.fetchSemanticsNode().boundsInRoot
            val plus = compose.onNodeWithContentDescription("聊天工具").fetchSemanticsNode().boundsInRoot
            kotlin.math.abs(bounds.center.y - plus.center.y) <= 1f
        }
        input.assertTextContains("保留草稿")
        val compact = input.fetchSemanticsNode().boundsInRoot
        val plus = compose.onNodeWithContentDescription("聊天工具").fetchSemanticsNode().boundsInRoot
        val send = compose.onNodeWithContentDescription("发送消息").fetchSemanticsNode().boundsInRoot
        org.junit.Assert.assertTrue(plus.right <= compact.left + 1f)
        org.junit.Assert.assertTrue(compact.right <= send.left + 1f)
        capture("retained-dark-draft")
    }


    @Test fun drawerShowsNativeNavigation() {
        waitHome()
        compose.onNodeWithContentDescription("打开侧边栏").performClick()
        compose.onNodeWithTag("sidebar-list").assertIsDisplayed()
        compose.onNodeWithText("主页").assertIsDisplayed()
        compose.onNodeWithContentDescription("新聊天").assertIsDisplayed()
        compose.onNodeWithText("学习中心").assertIsDisplayed()
        compose.onNodeWithContentDescription("搜索对话").assertIsDisplayed()
        compose.onNodeWithContentDescription("设置").assertIsDisplayed()
        capture("drawer")
        compose.onNodeWithContentDescription("搜索对话").performClick()
        compose.onNodeWithText("搜索历史会话").assertIsDisplayed()
    }


    @Test fun homeTabReturnsToTheCurrentDraftInsteadOfResettingIt() {
        waitHome()
        compose.onNodeWithContentDescription("消息输入框").performTextInput("保留中的草稿")
        InstrumentationRegistry.getInstrumentation().sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_BACK)
        compose.waitForIdle()
        compose.onNodeWithContentDescription("打开侧边栏").performClick()
        compose.onNodeWithText("更多").performClick()
        compose.waitUntil(2_000) { compose.onAllNodesWithText("工作区").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("继续对话").assertIsDisplayed()
        compose.onNodeWithContentDescription("打开侧边栏").performClick()
        compose.onNodeWithText("主页").performClick()
        compose.waitUntil(2_000) { compose.onAllNodesWithContentDescription("消息输入框").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithContentDescription("消息输入框").assertTextContains("保留中的草稿")
    }

    @Test fun workSurfaceShowsActionableCards() {
        waitHome()
        compose.onNodeWithContentDescription("打开侧边栏").performClick()
        compose.onNodeWithText("更多").performClick()
        compose.waitUntil(2_000) { compose.onAllNodesWithText("工作区").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("继续对话").assertIsDisplayed()
        compose.onNodeWithText("继续对话").performClick()
        compose.waitUntil(2_000) { compose.onAllNodesWithText("询问 Socrates").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("询问 Socrates").assertIsDisplayed()
    }

    @Test fun sendingWithoutAccountOpensAuthAndPreservesDraft() {
        waitHome()
        compose.onNodeWithContentDescription("消息输入框").performTextInput("测试消息")
        compose.onNodeWithContentDescription("发送消息").performClick()
        compose.onNodeWithText("登录 Socrates").assertIsDisplayed()
        compose.onNodeWithTag("auth-flow-viewport").assertExists()
        compose.onNodeWithTag("native-login-email").assertIsDisplayed()
        compose.onNodeWithTag("native-login-password").assertDoesNotExist()
        compose.onNodeWithTag("native-login-continue-email").assertIsDisplayed()
    }
    @Test fun tappingEditorKeepsFocusAcrossExpansionAndAcceptsMoreText() {
        waitHome()
        val input = compose.onNodeWithContentDescription("消息输入框")
        input.performClick()
        compose.waitForIdle()
        input.assertIsFocused()
        input.performTextInput("第一段")
        compose.waitForIdle()
        input.assertIsFocused()
        input.performTextInput("，继续输入\n第二行")
        input.assertTextContains("第一段，继续输入\n第二行")
        compose.onNodeWithContentDescription("发送消息").assertIsDisplayed()
        capture("composer-editing")
    }
    @Test fun compactComposerConnectedAppsUsesTheExistingAccountGate() {
        waitHome()
        compose.onAllNodesWithTag("composer-connector-context").assertCountEquals(0)
        compose.onNodeWithContentDescription("聊天工具").performClick()
        revealAttachmentAction("已连接的应用")
        compose.onNodeWithText("已连接的应用").performClick()
        compose.onNodeWithText("登录 Socrates").assertIsDisplayed()
        val theme = if ((compose.activity.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES) "dark" else "light"
        compose.onNodeWithTag("native-login-google").assertIsDisplayed()
        compose.onNodeWithTag("native-login-github").assertIsDisplayed()
        compose.onNodeWithTag("native-login-password").assertDoesNotExist()
        compose.onNodeWithTag("native-login-continue-email").assertIsDisplayed().assertIsNotEnabled()
        compose.onNodeWithTag("auth-flow-viewport").captureToImage()
        android.os.SystemClock.sleep(500)
        capture("auth-$theme-entry")
        val email = compose.onNode(hasSetTextAction() and (hasTestTag("native-login-email") or hasAnyAncestor(hasTestTag("native-login-email"))), useUnmergedTree = true)
        email.performClick()
        email.performTextInput("person@example.com")
        compose.waitUntil(5_000) {
            ViewCompat.getRootWindowInsets(compose.activity.window.decorView)?.isVisible(WindowInsetsCompat.Type.ime()) == true
        }
        compose.onNodeWithTag("native-login-continue-email").performScrollTo().assertIsDisplayed().assertIsEnabled()
        val title = compose.onNodeWithText("登录 Socrates").assertIsDisplayed().fetchSemanticsNode().boundsInRoot
        val viewport = compose.onNodeWithTag("native-login-surface").fetchSemanticsNode().boundsInRoot
        org.junit.Assert.assertTrue("Login heading must not scroll under the header while entering an email", title.top >= viewport.top - 1f)
        capture("auth-$theme-ime")
        compose.onNodeWithTag("native-login-continue-email").performClick()
        compose.onNodeWithText("使用邮箱登录").assertExists()
        compose.waitUntil(5_000) {
            ViewCompat.getRootWindowInsets(compose.activity.window.decorView)?.isVisible(WindowInsetsCompat.Type.ime()) != true
        }
        email.assertTextContains("person@example.com")
        compose.onNodeWithTag("native-login-password").assertIsDisplayed()
        compose.onNodeWithTag("auth-flow-viewport").captureToImage()
        android.os.SystemClock.sleep(500)
        capture("auth-$theme-password")
        compose.onNodeWithTag("native-login-method-code").performScrollTo().performClick()
        compose.onNodeWithTag("native-login-email-code").assertIsDisplayed()
        email.assertTextContains("person@example.com")
        compose.onNodeWithTag("auth-flow-viewport").captureToImage()
        android.os.SystemClock.sleep(500)
        capture("auth-$theme-code")
        compose.onNodeWithTag("native-login-method-password").performScrollTo().performClick()
        compose.onNodeWithText("使用邮箱登录").assertIsDisplayed()
        compose.onNodeWithContentDescription("返回登录方式").performClick()
        compose.onNodeWithText("登录 Socrates").assertIsDisplayed()
        email.assertTextContains("person@example.com")
        compose.onNodeWithContentDescription("关闭登录").performClick()
        compose.onAllNodesWithTag("composer-connector-context").assertCountEquals(0)
        compose.onNodeWithContentDescription("消息输入框").assertExists()
    }

    @Test fun compactComposerCanOpenModelManagementWithoutKeyboard() {
        waitHome()
        compose.onNodeWithContentDescription("聊天工具").performClick()
        revealAttachmentAction("模型与服务商")
        compose.onNodeWithText("模型与服务商").performClick()
        compose.onNodeWithText("登录 Socrates").assertIsDisplayed()
        compose.onNodeWithContentDescription("关闭登录").performClick()
        compose.onNodeWithContentDescription("消息输入框").assertExists()
    }

    @Test fun attachmentButtonUsesAuthGateBeforeOpeningPicker() {
        waitHome()
        compose.onNodeWithContentDescription("聊天工具").performClick()
        compose.onNodeWithText("文件", substring = false).performClick()
        compose.onNodeWithText("登录 Socrates").assertIsDisplayed()
        compose.onNodeWithTag("auth-flow-viewport").assertExists()
    }
    @Test fun nativeLoginShowsCredentialChoicesAndKeepsDraftOnDismiss() {
        waitHome()
        compose.onNodeWithContentDescription("消息输入框").performTextInput("保留草稿")
        compose.onNodeWithContentDescription("发送消息").performClick()
        compose.onNodeWithText("登录 Socrates").assertIsDisplayed()
        compose.onNodeWithTag("auth-flow-viewport").assertExists()
        compose.onNodeWithTag("native-login-password").assertDoesNotExist()
        compose.onNodeWithTag("native-login-continue-email").assertIsDisplayed()
        compose.onNodeWithContentDescription("关闭登录").performClick()
        compose.onNodeWithContentDescription("消息输入框").assertTextContains("保留草稿")
    }
    @Test fun closingLoginRetainsTheUnsentDraft() {
        waitHome()
        compose.onNodeWithContentDescription("消息输入框").performTextInput("未发送的内容")
        compose.onNodeWithContentDescription("发送消息").performClick()
        compose.onNodeWithContentDescription("关闭登录").performClick()
        compose.onNodeWithContentDescription("消息输入框").assertTextContains("未发送的内容")
    }

    @Test fun reasoningPickerUsesRealSupportedValuesAndKeepsDraft() {
        waitHome()
        compose.onNodeWithContentDescription("消息输入框").performTextInput("未发送的草稿")
        compose.onNodeWithContentDescription("聊天工具").performClick()
        revealAttachmentAction("推理强度")
        compose.onNodeWithText("推理强度").performClick()
        compose.onNodeWithContentDescription("调节思考强度")
            .performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.SetProgress) { it(2f) }
        compose.onNodeWithText("高").assertIsDisplayed()
        compose.onNodeWithContentDescription("查看全部思考强度").performClick()
        listOf("不启用", "低", "中", "高").forEach { compose.onNodeWithText(it).assertIsDisplayed() }
        compose.onNodeWithText("不启用").performClick()
        compose.onNodeWithContentDescription("消息输入框").assertTextContains("未发送的草稿")
        compose.onNodeWithContentDescription("聊天工具").performClick()
        revealAttachmentAction("推理强度")
        compose.onNodeWithText("推理强度").performClick()
        compose.onNodeWithContentDescription("已选择").assertExists()
        compose.onNodeWithText("高").performClick()
        compose.onNodeWithContentDescription("消息输入框").assertTextContains("未发送的草稿")
    }

    @Test fun drawerClosesWithoutMaterialDrawerAnchors() {
        waitHome()
        compose.onNodeWithContentDescription("打开侧边栏").performClick()
        compose.onNodeWithTag("sidebar-list").assertIsDisplayed()
        androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_BACK)
        compose.onNodeWithContentDescription("打开侧边栏").assertIsDisplayed()
        compose.onNodeWithContentDescription("消息输入框").assertExists()
    }

    @After fun clearNativeSettings() {
        compose.activity.getSharedPreferences("socrates_native_settings", 0).edit().clear().apply()
    }

    private fun clickAttachmentAction(text: String) {
        revealAttachmentAction(text)
        val sheet = compose.onNodeWithTag("attachment-sheet").fetchSemanticsNode().boundsInRoot
        val nodes = compose.onAllNodesWithText(text).fetchSemanticsNodes()
        val index = nodes.indexOfFirst { node ->
            val bounds = node.boundsInRoot
            bounds.top >= sheet.top && bounds.bottom <= sheet.bottom
        }
        org.junit.Assert.assertTrue("未在附件面板内找到 $text", index >= 0)
        compose.onAllNodesWithText(text)[index].performClick()
    }

    private fun revealAttachmentAction(text: String) {
        val secondary = setOf("拍照", "添加资料空间文件", "在项目中工作", "写作", "创建站点",
            "分析", "探索", "插件", "模型与服务商", "已连接的应用", "隐秘聊天", "退出隐秘聊天", "推理强度")
        if (text in secondary && compose.onAllNodesWithText("更多功能").fetchSemanticsNodes().isNotEmpty()) {
            compose.onNodeWithText("更多功能").performClick()
            compose.waitForIdle()
        }
        repeat(5) {
            val sheet = compose.onNodeWithTag("attachment-sheet").fetchSemanticsNode().boundsInRoot
            val fullyVisible = compose.onAllNodesWithText(text).fetchSemanticsNodes().any { node ->
                val bounds = node.boundsInRoot
                bounds.top >= sheet.top && bounds.bottom <= sheet.bottom
            }
            if (fullyVisible) return
            compose.onNodeWithTag("attachment-sheet").performTouchInput { swipeUp() }
            compose.waitForIdle()
        }
        compose.onNodeWithText(text).assertIsDisplayed()
    }

    private fun waitHome() {
        compose.waitUntil(10_000) {
            compose.onAllNodesWithContentDescription("消息输入框").fetchSemanticsNodes().isNotEmpty()
        }
        compose.waitForIdle()
    }

    private fun capture(name: String) {
        compose.waitForIdle()
        val bitmap = requireNotNull(androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().uiAutomation.takeScreenshot())
        val directory = java.io.File(compose.activity.filesDir, "ui-evidence").apply { mkdirs() }
        java.io.File(directory, "$name.png").outputStream().use { bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
        bitmap.recycle()
    }
}
