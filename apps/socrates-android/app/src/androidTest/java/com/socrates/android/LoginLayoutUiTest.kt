package com.socrates.android

import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import com.socrates.android.ui.AuthFlowSheet
import com.socrates.android.ui.SocratesTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

class LoginLayoutUiTest {
    @get:Rule val compose = createComposeRule()

    @Test fun browserAndEmailButtonsShareTheBrandAxisAndNeverOverlap() {
        compose.setContent {
            SocratesTheme { AuthFlowSheet(onDismiss = {}, onBrowserLogin = {}, onEmailLogin = { _, _ -> }) }
        }
        val mark = compose.onNodeWithTag("auth-brand").fetchSemanticsNode().boundsInRoot
        val primary = compose.onNodeWithTag("auth-browser-option").fetchSemanticsNode().boundsInRoot
        val email = compose.onNodeWithTag("auth-change-method").fetchSemanticsNode().boundsInRoot
        assertEquals(mark.center.x, primary.center.x, 1f)
        assertEquals(primary.left, email.left, 1f)
        assertEquals(primary.width, email.width, 1f)
        assertTrue(mark.bottom < primary.top && primary.bottom < email.top)
    }
}
