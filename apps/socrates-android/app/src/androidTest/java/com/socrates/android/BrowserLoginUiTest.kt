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

    @Test fun browserIsAnExplicitActionAndEmailIsStillAvailableAfterAnError() {
        var launches = 0
        var dismissals = 0
        compose.setContent {
            SocratesTheme {
                AuthFlowSheet(onDismiss = { dismissals++ }, onBrowserLogin = { launches++ },
                    onEmailLogin = { _, _ -> }, error = "未能完成登录")
            }
        }
        compose.runOnIdle { assertEquals(0, launches) }
        compose.onNodeWithText("未能完成登录").assertIsDisplayed()
        compose.onNodeWithTag("auth-browser-option").performClick()
        compose.runOnIdle { assertEquals(1, launches) }
        compose.onNodeWithTag("auth-change-method").performClick()
        compose.onNodeWithTag("auth-email-input").assertIsDisplayed()
        compose.onNodeWithContentDescription("关闭登录").performClick()
        compose.runOnIdle { assertEquals(1, dismissals) }
    }

    @Test fun customServerOnlySubmitsNativeCredentialsOnConfirmation() {
        var submissions = 0
        compose.setContent {
            SocratesTheme {
                AuthFlowSheet(onDismiss = {}, onBrowserLogin = { error("unexpected tab") },
                    onEmailLogin = { _, _ -> submissions++ }, baseUrl = "http://10.0.2.2:3000/api/v2")
            }
        }
        compose.onNodeWithTag("auth-browser-option").assertDoesNotExist()
        compose.onNodeWithTag("auth-email-submit").assertIsNotEnabled()
        compose.onNode(hasSetTextAction().and(hasAnyAncestor(hasTestTag("auth-email-input"))))
            .performTextInput("guest@example.com")
        compose.onNode(hasSetTextAction().and(hasAnyAncestor(hasTestTag("auth-password-input"))))
            .performTextInput("fixture")
        compose.onNodeWithTag("auth-email-submit").performClick()
        compose.runOnIdle { assertEquals(1, submissions) }
    }

    @Test fun exchangeBlocksRepeatedLaunchAndAccidentalDismissal() {
        compose.setContent {
            SocratesTheme {
                AuthFlowSheet(onDismiss = {}, onBrowserLogin = {}, onEmailLogin = { _, _ -> }, busy = true)
            }
        }
        compose.onNodeWithTag("auth-browser-option").assertIsNotEnabled()
        compose.onNodeWithContentDescription("关闭登录").assertIsNotEnabled()
    }
}
