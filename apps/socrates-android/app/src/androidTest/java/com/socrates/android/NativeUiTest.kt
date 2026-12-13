package com.socrates.android

import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import org.junit.Rule
import org.junit.Test

/** Offline smoke tests: no production account, server writes, or fabricated responses. */
class NativeUiTest {
    @get:Rule val compose = createAndroidComposeRule<MainActivity>()

    @Test fun homeShowsReferenceControls() {
        waitHome()
        compose.onNodeWithContentDescription("主页").assertIsDisplayed()
        compose.onNodeWithContentDescription("学习中心").assertIsDisplayed()
        compose.onNodeWithContentDescription("更多").assertIsDisplayed()
        compose.onNodeWithContentDescription("消息输入框").assertExists()
        compose.onNodeWithContentDescription("打开侧边栏").assertExists()
        compose.onNodeWithText("询问 Socrates").assertIsDisplayed()
        capture("home")
    }

    @Test fun composerKeepsActionRowInPlaceAcrossFocusAndTyping() {
        waitHome()
        val min = 48f * compose.activity.resources.displayMetrics.density
        fun collapsedRow() {
            val editor = compose.onNodeWithContentDescription("消息输入框").fetchSemanticsNode().boundsInRoot
            val tools = compose.onNodeWithContentDescription("添加附件").fetchSemanticsNode().boundsInRoot
            val record = compose.onNodeWithContentDescription("语音输入").fetchSemanticsNode().boundsInRoot
            org.junit.Assert.assertTrue(editor.left >= tools.right - 1f)
            org.junit.Assert.assertTrue(editor.right <= record.left + 1f)
            org.junit.Assert.assertEquals(tools.center.y, record.center.y, 1f)
            org.junit.Assert.assertTrue(tools.width >= min - 1f && tools.height >= min - 1f)
        }
        fun expandedRow() {
            val editor = compose.onNodeWithContentDescription("消息输入框").fetchSemanticsNode().boundsInRoot
            val tools = compose.onNodeWithContentDescription("添加附件").fetchSemanticsNode().boundsInRoot
            val effort = compose.onNodeWithContentDescription("推理强度").fetchSemanticsNode().boundsInRoot
            org.junit.Assert.assertTrue(editor.bottom <= tools.top + 1f)
            org.junit.Assert.assertEquals(tools.center.y, effort.center.y, 1f)
            org.junit.Assert.assertTrue(tools.right <= effort.left + 1f)
        }
        collapsedRow()
        compose.onNodeWithContentDescription("消息输入框").performClick()
        compose.waitUntil(1_000) {
            val config = compose.onNodeWithContentDescription("消息输入框").fetchSemanticsNode().config
            config.contains(androidx.compose.ui.semantics.SemanticsProperties.Focused) &&
                config[androidx.compose.ui.semantics.SemanticsProperties.Focused]
        }
        compose.mainClock.advanceTimeBy(350)
        compose.waitForIdle()
        expandedRow()
        compose.onNodeWithContentDescription("消息输入框").performTextInput("验收两行输入框")
        compose.mainClock.advanceTimeBy(350)
        compose.waitForIdle()
        expandedRow()
        compose.onAllNodesWithContentDescription("打开侧边栏", useUnmergedTree = true).assertCountEquals(1)
        compose.onAllNodesWithContentDescription("添加附件").assertCountEquals(1)
    }


    @Test fun tappingTranscriptCollapsesTheEmptyComposer() {
        waitHome()
        val input = compose.onNodeWithContentDescription("消息输入框")
        input.performClick()
        compose.waitUntil(1_000) {
            val config = input.fetchSemanticsNode().config
            config.contains(androidx.compose.ui.semantics.SemanticsProperties.Focused) &&
                config[androidx.compose.ui.semantics.SemanticsProperties.Focused]
        }
        compose.mainClock.advanceTimeBy(350)
        compose.waitForIdle()
        val editor = input.fetchSemanticsNode().boundsInRoot
        val tools = compose.onNodeWithContentDescription("添加附件").fetchSemanticsNode().boundsInRoot
        org.junit.Assert.assertTrue(editor.bottom <= tools.top + 1f)
        compose.onNodeWithTag("chat-transcript").performClick()
        compose.mainClock.advanceTimeBy(350)
        compose.waitForIdle()
        val collapsedEditor = input.fetchSemanticsNode().boundsInRoot
        val collapsedTools = compose.onNodeWithContentDescription("添加附件").fetchSemanticsNode().boundsInRoot
        org.junit.Assert.assertTrue(collapsedEditor.left >= collapsedTools.right - 1f)
        org.junit.Assert.assertEquals(collapsedEditor.center.y, collapsedTools.center.y, 1f)
    }

    @Test fun drawerShowsNativeNavigation() {
        waitHome()
        compose.onNodeWithContentDescription("打开侧边栏").performClick()
        compose.onNodeWithTag("sidebar-list").assertIsDisplayed()
        compose.onNodeWithContentDescription("关闭导航").assertIsDisplayed()
        compose.onNodeWithText("新建").assertIsDisplayed()
        compose.onNodeWithContentDescription("账号").assertIsDisplayed()
        compose.onNodeWithContentDescription("搜索对话").assertIsDisplayed()
        compose.onNodeWithContentDescription("设置").assertIsDisplayed()
        capture("drawer")
        compose.onNodeWithContentDescription("搜索对话").performClick()
        compose.onNodeWithText("搜索历史会话").assertIsDisplayed()
    }

    @Test fun workTabShowsActionableCards() {
        waitHome()
        compose.onNodeWithContentDescription("更多").performClick()
        compose.onNodeWithText("把想法，变成进展。").assertIsDisplayed()
        compose.onNodeWithText("继续对话").performClick()
        compose.onNodeWithText("询问 Socrates").assertIsDisplayed()
    }

    @Test fun sendingWithoutAccountOpensAuthAndPreservesDraft() {
        waitHome()
        compose.onNodeWithContentDescription("消息输入框").performTextInput("测试消息")
        compose.onNodeWithContentDescription("发送消息").performClick()
        compose.onNodeWithText("安全登录").assertIsDisplayed()
        compose.onNodeWithText("app.topodrive.top").assertExists()
        compose.onNodeWithTag("embedded-login-viewport").assertExists()
        compose.onNodeWithText("邮箱").assertDoesNotExist()
        compose.onNodeWithText("密码").assertDoesNotExist()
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
    @Test fun attachmentButtonUsesAuthGateBeforeOpeningPicker() {
        waitHome()
        compose.onNodeWithContentDescription("添加附件").performClick()
        compose.onNodeWithText("安全登录").assertIsDisplayed()
        compose.onNodeWithTag("embedded-login-viewport").assertExists()
    }
    @Test fun browserLoginExplainsSecureHandoffAndKeepsDraftOnDismiss() {
        waitHome()
        compose.onNodeWithContentDescription("消息输入框").performTextInput("保留草稿")
        compose.onNodeWithContentDescription("发送消息").performClick()
        compose.onNodeWithText("安全登录").assertIsDisplayed()
        compose.onNodeWithText("app.topodrive.top").assertExists()
        compose.onNodeWithTag("embedded-login-viewport").assertExists()
        compose.onNodeWithText("密码登录").assertDoesNotExist()
        compose.onNodeWithText("验证码登录").assertDoesNotExist()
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
        compose.onNodeWithContentDescription("推理强度").performClick()
        listOf("不启用", "轻量", "标准", "深入").forEach { compose.onNodeWithText(it).assertIsDisplayed() }
        compose.onNodeWithText("深入").performClick()
        compose.onNodeWithContentDescription("消息输入框").assertTextContains("未发送的草稿")
        compose.onNodeWithContentDescription("推理强度").performClick()
        compose.onNodeWithContentDescription("已选择").assertExists()
    }

    @Test fun drawerClosesWithoutMaterialDrawerAnchors() {
        waitHome()
        compose.onNodeWithContentDescription("打开侧边栏").performClick()
        compose.onNodeWithTag("sidebar-list").assertIsDisplayed()
        androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_BACK)
        compose.onNodeWithContentDescription("打开侧边栏").assertIsDisplayed()
        compose.onNodeWithContentDescription("消息输入框").assertExists()
    }

    private fun waitHome() {
        compose.waitUntil(10_000) {
            compose.onAllNodesWithContentDescription("消息输入框").fetchSemanticsNodes().isNotEmpty()
        }
    }

    private fun capture(name: String) {
        compose.waitForIdle()
        val bitmap = requireNotNull(androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().uiAutomation.takeScreenshot())
        val directory = java.io.File(compose.activity.filesDir, "ui-evidence").apply { mkdirs() }
        java.io.File(directory, "$name.png").outputStream().use { bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
        bitmap.recycle()
    }
}
