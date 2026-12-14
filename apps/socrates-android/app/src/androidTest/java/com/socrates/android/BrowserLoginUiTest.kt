package com.socrates.android

import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import com.socrates.android.ui.AuthFlowSheet
import com.socrates.android.ui.SocratesTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

class BrowserLoginUiTest {
    @get:Rule val compose = createComposeRule()

    @Test fun productionLoginStartsWithNativeEmailEntryAndNoWebView() {
        compose.setContent {
            SocratesTheme { AuthFlowSheet(onDismiss = {}) }
        }

        compose.onNodeWithText("欢迎使用 Socrates").assertIsDisplayed()
        compose.onNodeWithTag("auth-email-input").assertIsDisplayed()
        compose.onNodeWithTag("auth-continue").assertIsDisplayed()
        compose.onNodeWithTag("auth-browser-option").assertExists()
        compose.onNodeWithTag("embedded-login-webview").assertDoesNotExist()
    }

    @Test fun browserLoginStateRequiresAnExplicitChoice() {
        compose.setContent {
            SocratesTheme { AuthFlowSheet(onDismiss = {}) }
        }

        compose.onNodeWithTag("auth-browser-option").performClick()
        compose.waitUntil(5_000) {
            compose.onAllNodesWithTag("embedded-login-webview").fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithText("浏览器登录状态").assertExists()
        compose.onNodeWithTag("auth-email-input").assertDoesNotExist()
    }

    @Test fun customServersUseNativeLoginAndExplainBrowserHandoffIsUnavailable() {
        compose.setContent {
            SocratesTheme { AuthFlowSheet(onDismiss = {}, baseUrl = "http://10.0.2.2:3000/api/v2") }
        }

        compose.onNodeWithTag("auth-email-input").assertIsDisplayed()
        compose.onNodeWithTag("auth-browser-unavailable").assertExists()
        compose.onNodeWithTag("auth-browser-option").assertDoesNotExist()
        compose.onNodeWithTag("embedded-login-webview").assertDoesNotExist()
    }

    @Test fun closeStillDismissesTheNativeFlow() {
        var dismissed = 0
        compose.setContent {
            SocratesTheme { AuthFlowSheet(onDismiss = { dismissed++ }) }
        }

        compose.onNodeWithContentDescription("关闭登录").performClick()
        compose.runOnIdle { assertEquals(1, dismissed) }
    }
}
