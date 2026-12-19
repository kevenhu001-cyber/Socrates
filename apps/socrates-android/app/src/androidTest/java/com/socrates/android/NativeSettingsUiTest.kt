package com.socrates.android

import androidx.compose.foundation.layout.width
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.compose.ui.test.assertHasClickAction
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import com.socrates.android.ui.NativeSettingsDialog
import com.socrates.android.ui.SettingsValueLabels
import com.socrates.android.ui.SocratesTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

class NativeSettingsUiTest {
    @get:Rule val compose = createComposeRule()
    private fun searchField() = compose.onNode(hasSetTextAction() and (hasTestTag("native-settings-search") or hasAnyAncestor(hasTestTag("native-settings-search"))), useUnmergedTree = true)

    @Test fun searchOpensGeneralAndReturningPreservesTheQuery() {
        launch(signedIn = true)

        compose.onNodeWithTag("native-settings-index").assertIsDisplayed()
        searchField().performTextInput("general")
        compose.onNodeWithText("常规").performClick()
        compose.onNodeWithTag("native-settings-general").assertIsDisplayed()
        compose.onNodeWithText("应用版本").assertIsDisplayed()
        compose.onNodeWithText("连接设置").assertDoesNotExist()
        compose.onNodeWithTag("native-settings-back").performClick()
        searchField().assertTextEquals("general")
        compose.onNodeWithText("模型与服务商").assertDoesNotExist()
        compose.onNodeWithContentDescription("清除搜索").performClick()
        compose.onNodeWithText("模型与服务商").assertIsDisplayed()
    }

    @Test fun signedOutSettingsListEveryOptionAndGateAccountRowsBehindLogin() {
        var loginOpens = 0
        launch(signedIn = false, onAuth = { loginOpens++ })

        compose.onNodeWithText("常规").assertIsDisplayed()
        compose.onNodeWithText("关于 Socrates").assertIsDisplayed()
        compose.onNodeWithText("自定义 Socrates").assertIsDisplayed()
        compose.onNodeWithText("语音").assertIsDisplayed()
        compose.onNodeWithText("模型与服务商").assertIsDisplayed()
        compose.onNodeWithText("账户").assertIsDisplayed()
        compose.onNodeWithText("登录 Socrates").assertIsDisplayed()
        compose.onNodeWithText("退出登录").assertDoesNotExist()
        compose.onNodeWithText("连接设置").assertDoesNotExist()

        // Account-scoped rows stay visible but route to the login flow.
        compose.onNodeWithText("语音").performClick()
        compose.runOnIdle { assertEquals(1, loginOpens) }
        compose.onNodeWithText("模型与服务商").performClick()
        compose.runOnIdle { assertEquals(2, loginOpens) }
        compose.onNodeWithText("登录 Socrates").performClick()
        compose.runOnIdle { assertEquals(3, loginOpens) }
    }

    @Test fun aLargeFontStacksAccountMetadataUnderItsLabel() {
        compose.setContent {
            CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, 1.7f)) {
                SocratesTheme {
                    SettingsValueLabels("账号资料与安全", "测试账号", Color.Black, Color.DarkGray, Modifier.width(280.dp))
                }
            }
        }
        val title = compose.onNodeWithText("账号资料与安全", useUnmergedTree = true).fetchSemanticsNode().boundsInRoot
        val value = compose.onNodeWithText("测试账号", useUnmergedTree = true).fetchSemanticsNode().boundsInRoot
        assertTrue(value.top >= title.bottom)
    }

    @Test fun signedOutSearchFindsGatedSettingsAndRoutesThemToLogin() {
        var loginOpens = 0
        launch(signedIn = false, onAuth = { loginOpens++ })
        searchField().performTextInput("api key")
        compose.onNodeWithText("模型与服务商").assertIsDisplayed().performClick()
        compose.runOnIdle { assertEquals(1, loginOpens) }
    }

    private fun launch(
        signedIn: Boolean, onAuth: () -> Unit = {},
        onClose: () -> Unit = {},
    ) {
        compose.setContent {
            SocratesTheme {
                NativeSettingsDialog(
                    signedIn = signedIn, accountName = "测试账号",
                    onClose = onClose, onAccount = {}, onProviders = {}, onMemory = {}, onVoice = {},
                    onAuth = onAuth,
                )
            }
        }
    }
}
