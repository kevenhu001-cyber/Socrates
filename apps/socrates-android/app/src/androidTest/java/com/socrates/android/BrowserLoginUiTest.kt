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
        var launches = 0
        compose.setContent {
            SocratesTheme { AuthFlowSheet(onDismiss = {}, onBrowserLogin = { launches++ }) }
        }

        compose.runOnIdle { assertEquals(0, launches) }
        compose.onNodeWithTag("auth-browser-option").performClick()
        compose.runOnIdle { assertEquals(1, launches) }
        compose.onNodeWithTag("custom-tab-login-surface").assertIsDisplayed()
        compose.onNodeWithText("浏览器 Cookie 不会进入应用", substring = true).assertExists()
        compose.onNodeWithTag("auth-email-input").assertDoesNotExist()
        compose.onNodeWithTag("embedded-login-webview").assertDoesNotExist()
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

    @Test fun closeDismissesAndResetsTheNativeFlow() {
        var dismissed = 0
        var resets = 0
        compose.setContent {
            SocratesTheme {
                AuthFlowSheet(onDismiss = { dismissed++ }, onReset = { resets++ })
            }
        }

        compose.onNodeWithContentDescription("关闭登录").performClick()
        compose.runOnIdle {
            assertEquals(1, dismissed)
            assertEquals(1, resets)
        }
    }
}
