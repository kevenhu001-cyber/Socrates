package com.socrates.android

import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import com.socrates.android.ui.AuthFlowSheet
import com.socrates.android.ui.SocratesTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

/** Embedded-login geometry only; it does not depend on the remote page loading. */
class LoginLayoutUiTest {
    @get:Rule val compose = createComposeRule()

    @Test fun nativeBrowserChromeKeepsBrandLeadingCloseTrailingAndProgressFullWidth() {
        compose.setContent {
            SocratesTheme { AuthFlowSheet(onDismiss = {}) }
        }

        val viewport = compose.onNodeWithTag("embedded-login-viewport").fetchSemanticsNode().boundsInRoot
        val brand = compose.onNodeWithTag("embedded-login-brand").fetchSemanticsNode().boundsInRoot
        val close = compose.onNodeWithContentDescription("关闭登录").fetchSemanticsNode().boundsInRoot
        val progress = compose.onNodeWithTag("embedded-login-progress").fetchSemanticsNode().boundsInRoot
        assertTrue(brand.left < close.left)
        assertEquals(viewport.width, progress.width, 1f)
        assertTrue(progress.top >= brand.bottom - 1f)
    }

    @Test fun browserHostStartsBelowTheNativeChromeAndFillsTheRemainingWidth() {
        compose.setContent {
            SocratesTheme { AuthFlowSheet(onDismiss = {}) }
        }
        compose.waitUntil(5_000) {
            compose.onAllNodesWithTag("embedded-login-webview").fetchSemanticsNodes().isNotEmpty()
        }

        val viewport = compose.onNodeWithTag("embedded-login-viewport").fetchSemanticsNode().boundsInRoot
        val close = compose.onNodeWithContentDescription("关闭登录").fetchSemanticsNode().boundsInRoot
        val host = compose.onNodeWithTag("embedded-login-host").fetchSemanticsNode().boundsInRoot
        assertEquals(viewport.width, host.width, 1f)
        assertTrue(host.top >= close.bottom - 1f)
        assertTrue(host.bottom <= viewport.bottom + 1f)
    }
}
