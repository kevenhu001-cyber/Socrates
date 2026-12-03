package com.socrates.android

import androidx.compose.ui.test.assertHasClickAction
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import com.socrates.android.ui.NativeSettingsDialog
import com.socrates.android.ui.SocratesTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

class NativeSettingsUiTest {
    @get:Rule val compose = createComposeRule()

    @Test fun searchOpensGeneralAndReturningPreservesTheQuery() {
        var connectionOpens = 0
        launch(signedIn = true, onConnection = { connectionOpens++ })

        compose.onNodeWithTag("native-settings-index").assertIsDisplayed()
        compose.onNodeWithTag("native-settings-search").performTextInput("服务器")
        compose.onNodeWithText("常规").performClick()
        compose.onNodeWithTag("native-settings-general").assertIsDisplayed()
        compose.onNodeWithText("socrates.example").assertIsDisplayed()
        compose.onNodeWithText("应用版本").assertIsDisplayed()
        compose.onNodeWithText("连接设置").assertIsDisplayed().assertHasClickAction().performClick()
        compose.runOnIdle { assertEquals(1, connectionOpens) }
        compose.onNodeWithTag("native-settings-back").performClick()
        compose.onNodeWithText("服务器").assertIsDisplayed()
        compose.onNodeWithText("模型与服务商").assertDoesNotExist()
        compose.onNodeWithContentDescription("清除搜索").performClick()
        compose.onNodeWithText("模型与服务商").assertIsDisplayed()
    }

    @Test fun signedOutSettingsKeepConnectionAndLoginWithoutShowingPrivatePreferences() {
        var loginOpens = 0
        launch(signedIn = false, onAuth = { loginOpens++ })

        compose.onNodeWithText("账号资料与安全").assertDoesNotExist()
        compose.onNodeWithText("记忆").assertDoesNotExist()
        compose.onNodeWithText("常规").assertIsDisplayed()
        compose.onNodeWithText("登录 Socrates").performClick()
        compose.runOnIdle { assertEquals(1, loginOpens) }
    }

    private fun launch(signedIn: Boolean, onConnection: () -> Unit = {}, onAuth: () -> Unit = {}) {
        compose.setContent {
            SocratesTheme {
                NativeSettingsDialog(
                    signedIn = signedIn, accountName = "测试账号", baseUrl = "https://socrates.example/api/v2",
                    onClose = {}, onAccount = {}, onProviders = {}, onMemory = {}, onVoice = {},
                    onConnection = onConnection, onAuth = onAuth,
                )
            }
        }
    }
}
