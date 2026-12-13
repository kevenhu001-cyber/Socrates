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

    @Test fun productionLoginEmbedsABrowserEngineWithoutNativeCredentialFields() {
        var dismissed = 0
        compose.setContent {
            SocratesTheme { AuthFlowSheet(onDismiss = { dismissed++ }) }
        }

        compose.onNodeWithText("安全登录").assertIsDisplayed()
        compose.onNodeWithText("app.topodrive.top").assertExists()
        compose.onNodeWithTag("embedded-login-progress").assertExists()
        compose.waitUntil(5_000) {
            compose.onAllNodesWithTag("embedded-login-webview").fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithText("邮箱").assertDoesNotExist()
        compose.onNodeWithText("密码").assertDoesNotExist()
        compose.onNodeWithContentDescription("关闭登录").performClick()
        compose.runOnIdle { assertEquals(1, dismissed) }
    }

    @Test fun customServersExplainWhyEmbeddedProductionLoginIsUnavailable() {
        compose.setContent {
            SocratesTheme { AuthFlowSheet(onDismiss = {}, baseUrl = "http://10.0.2.2:3000/api/v2") }
        }

        compose.waitUntil(5_000) {
            compose.onAllNodesWithText("应用内浏览器登录仅支持生产服务器", substring = true)
                .fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithTag("embedded-login-webview").assertDoesNotExist()
        compose.onNodeWithText("无法打开登录页").assertExists()
    }
}
