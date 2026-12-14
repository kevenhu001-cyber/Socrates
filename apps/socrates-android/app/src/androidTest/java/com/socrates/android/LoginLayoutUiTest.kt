package com.socrates.android

import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import com.socrates.android.ui.AuthFlowSheet
import com.socrates.android.ui.SocratesTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

/** Native-login geometry only; network and browser handoff behavior are covered separately. */
class LoginLayoutUiTest {
    @get:Rule val compose = createComposeRule()

    @Test fun brandCloseAndContentUseACenteredSingleColumn() {
        compose.setContent {
            SocratesTheme { AuthFlowSheet(onDismiss = {}) }
        }

        val viewport = compose.onNodeWithTag("auth-flow-viewport").fetchSemanticsNode().boundsInRoot
        val brand = compose.onNodeWithTag("auth-brand").fetchSemanticsNode().boundsInRoot
        val close = compose.onNodeWithContentDescription("关闭登录").fetchSemanticsNode().boundsInRoot
        val content = compose.onNodeWithTag("auth-content").fetchSemanticsNode().boundsInRoot
        assertEquals((viewport.left + viewport.right) / 2f, (brand.left + brand.right) / 2f, 2f)
        assertEquals((viewport.left + viewport.right) / 2f, (content.left + content.right) / 2f, 2f)
        assertTrue(brand.left < close.left)
        assertTrue(content.width <= viewport.width + 1f)
    }

    @Test fun emailFieldAndPrimaryContinueShareTheSameAxis() {
        compose.setContent {
            SocratesTheme { AuthFlowSheet(onDismiss = {}) }
        }

        val email = compose.onNodeWithTag("auth-email-input").fetchSemanticsNode().boundsInRoot
        val continueButton = compose.onNodeWithTag("auth-continue").fetchSemanticsNode().boundsInRoot
        assertEquals(email.left, continueButton.left, 1f)
        assertEquals(email.width, continueButton.width, 1f)
        assertTrue(email.bottom <= continueButton.top + 1f)
    }

    @Test fun validEmailAdvancesToThePasswordStepWithBackAndCloseControls() {
        compose.setContent {
            SocratesTheme { AuthFlowSheet(onDismiss = {}) }
        }

        compose.onNode(hasSetTextAction().and(hasAnyAncestor(hasTestTag("auth-email-input"))))
            .performTextInput("socrates@example.com")
        compose.onNodeWithTag("auth-continue").performClick()

        compose.onNodeWithText("输入密码").assertIsDisplayed()
        compose.onNodeWithTag("auth-password-input").assertIsDisplayed()
        compose.onNodeWithTag("auth-use-code").assertIsDisplayed()
        compose.onNodeWithContentDescription("返回").assertIsDisplayed()
        compose.onNodeWithContentDescription("关闭登录").assertIsDisplayed()
    }
}
