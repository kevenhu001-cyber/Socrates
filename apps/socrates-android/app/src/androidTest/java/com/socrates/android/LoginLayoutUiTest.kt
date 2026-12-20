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

/** Browser-login surface geometry only; handoff behavior is covered separately. */
class LoginLayoutUiTest {
    @get:Rule val compose = createComposeRule()

    @Test fun surfaceFillsTheViewportWithCloseControlAndNoCredentialFields() {
        compose.setContent {
            SocratesTheme { AuthFlowSheet(onDismiss = {}) }
        }

        val viewport = compose.onNodeWithTag("auth-flow-viewport").fetchSemanticsNode().boundsInRoot
        val surface = compose.onNodeWithTag("custom-tab-login-surface").fetchSemanticsNode().boundsInRoot
        val close = compose.onNodeWithContentDescription("关闭登录").fetchSemanticsNode().boundsInRoot
        val retry = compose.onNodeWithTag("custom-tab-login-retry").fetchSemanticsNode().boundsInRoot
        assertTrue(surface.width <= viewport.width + 1f)
        assertTrue(surface.height <= viewport.height + 1f)
        assertTrue(close.right <= viewport.right + 1f)
        assertTrue(retry.width >= viewport.width * .7f)
        assertTrue(retry.center.y > viewport.center.y)
        compose.onNodeWithTag("custom-tab-login-retry").assertIsDisplayed()
        compose.onNodeWithTag("auth-email-input").assertDoesNotExist()
    }

    @Test fun largeTextErrorKeepsRetryReachable() {
        compose.setContent {
            val density = LocalDensity.current
            CompositionLocalProvider(LocalDensity provides Density(density.density, fontScale = 2f)) {
                SocratesTheme {
                    Box(Modifier.requiredSize(300.dp, 700.dp)) {
                        AuthFlowSheet(
                            onDismiss = {},
                            error = "登录未完成。若无法自动返回，请检查 Socrates 的打开支持的链接设置后重试。",
                        )
                    }
                }
            }
        }

        compose.onNodeWithTag("custom-tab-login-error").assertIsDisplayed()
        compose.onNodeWithTag("custom-tab-login-surface").performTouchInput { swipeUp() }
        compose.onNodeWithTag("custom-tab-login-retry").assertIsDisplayed()
    }
}
