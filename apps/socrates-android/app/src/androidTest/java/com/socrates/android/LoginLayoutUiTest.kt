package com.socrates.android

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import com.socrates.android.ui.AuthFlowSheet
import com.socrates.android.ui.SocratesTheme
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

/** Native-login surface geometry only; network behavior is covered separately. */
class LoginLayoutUiTest {
    @get:Rule val compose = createComposeRule()

    @Test fun surfaceFillsTheViewportWithCloseControlAndCredentialFields() {
        compose.setContent {
            SocratesTheme { AuthFlowSheet(onDismiss = {}) }
        }

        val viewport = compose.onNodeWithTag("auth-flow-viewport").fetchSemanticsNode().boundsInRoot
        val surface = compose.onNodeWithTag("native-login-surface").fetchSemanticsNode().boundsInRoot
        val close = compose.onNodeWithContentDescription("关闭登录").fetchSemanticsNode().boundsInRoot
        compose.onNodeWithTag("native-login-primary").performScrollTo()
        val retry = compose.onNodeWithTag("native-login-primary").fetchSemanticsNode().boundsInRoot
        assertTrue(surface.width <= viewport.width + 1f)
        assertTrue(surface.height <= viewport.height + 1f)
        assertTrue(close.right <= viewport.right + 1f)
        assertTrue(retry.width >= viewport.width * .7f)
        compose.onNodeWithTag("native-login-primary").assertIsDisplayed()
        compose.onNodeWithTag("native-login-email").performScrollTo().assertIsDisplayed()
    }

    @Test fun largeTextErrorKeepsRetryReachable() {
        compose.setContent {
            val density = LocalDensity.current
            CompositionLocalProvider(LocalDensity provides Density(density.density, fontScale = 2f)) {
                SocratesTheme {
                    Box(Modifier.requiredSize(300.dp, 700.dp)) {
                        AuthFlowSheet(
                            onDismiss = {},
                            error = "邮箱或密码不正确。请核对后重试。",
                        )
                    }
                }
            }
        }

        compose.onNodeWithTag("native-login-error").assertExists()
        compose.onNodeWithTag("native-login-error").performScrollTo().assertIsDisplayed()
        compose.onNodeWithTag("native-login-primary").performScrollTo().assertIsDisplayed()
    }
}
