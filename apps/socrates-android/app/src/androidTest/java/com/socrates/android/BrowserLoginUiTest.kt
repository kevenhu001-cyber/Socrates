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

    @Test fun openingTheSheetLaunchesBrowserLoginWithoutAnyCredentialUI() {
        var launches = 0
        compose.setContent {
            SocratesTheme { AuthFlowSheet(onDismiss = {}, onBrowserLogin = { launches++ }) }
        }

        compose.onNodeWithTag("custom-tab-login-surface").assertIsDisplayed()
        compose.onNodeWithText("浏览器 Cookie 不会进入应用", substring = true).assertExists()
        compose.onNodeWithTag("auth-email-input").assertDoesNotExist()
        compose.onNodeWithTag("auth-password-input").assertDoesNotExist()
        compose.onNodeWithTag("embedded-login-webview").assertDoesNotExist()
        compose.runOnIdle { assertEquals(1, launches) }
    }

    @Test fun retryReopensTheBrowserHandoff() {
        var launches = 0
        compose.setContent {
            SocratesTheme { AuthFlowSheet(onDismiss = {}, onBrowserLogin = { launches++ }) }
        }

        compose.runOnIdle { assertEquals(1, launches) }
        compose.onNodeWithTag("custom-tab-login-retry").performClick()
        compose.runOnIdle { assertEquals(2, launches) }
    }

    @Test fun closeDismissesAndResetsTheFlow() {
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
