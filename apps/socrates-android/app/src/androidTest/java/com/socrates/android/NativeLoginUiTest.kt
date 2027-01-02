package com.socrates.android

import android.net.Uri
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import com.socrates.android.ui.AuthFlowSheet
import com.socrates.android.ui.MobileOAuthLogin
import com.socrates.android.ui.SocratesTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

class NativeLoginUiTest {
    @get:Rule val compose = createComposeRule()

    private fun loginField(tag: String) = compose.onNode(
        hasSetTextAction() and (hasTestTag(tag) or hasAnyAncestor(hasTestTag(tag))),
        useUnmergedTree = true,
    )

    @Test fun openingTheSheetShowsNativeCredentialLoginWithoutBrowserHandoff() {
        var browserLaunches = 0
        compose.setContent {
            SocratesTheme { AuthFlowSheet(onDismiss = {}, onOAuth = { browserLaunches++ }) }
        }

        compose.onNodeWithTag("native-login-surface").assertIsDisplayed()
        compose.onNodeWithTag("native-login-email").assertIsDisplayed()
        compose.onNodeWithTag("native-login-password").assertDoesNotExist()
        compose.onNodeWithTag("native-login-continue-email").assertIsDisplayed().assertIsNotEnabled()
        compose.onNodeWithTag("embedded-login-webview").assertDoesNotExist()
        compose.onNodeWithText("浏览器 Cookie 不会进入应用", substring = true).assertDoesNotExist()
        compose.runOnIdle { assertEquals(0, browserLaunches) }
    }

    @Test fun passwordLoginSubmitsTheEnteredCredentials() {
        var submittedEmail = ""
        var submittedPassword = ""
        compose.setContent {
            SocratesTheme {
                AuthFlowSheet(onDismiss = {}, onPasswordLogin = { email, password ->
                    submittedEmail = email; submittedPassword = password
                })
            }
        }

        loginField("native-login-email").performTextInput("person@example.com")
        compose.onNodeWithTag("native-login-continue-email").performScrollTo().performClick()
        loginField("native-login-email").assertTextContains("person@example.com")
        loginField("native-login-password").performScrollTo().performTextInput("correct horse battery")
        compose.onNodeWithTag("native-login-primary").performScrollTo().performClick()
        compose.runOnIdle {
            assertEquals("person@example.com", submittedEmail)
            assertEquals("correct horse battery", submittedPassword)
        }
    }

    @Test fun emailCodeModeCanSendCodeThenSubmitIt() {
        val sent = mutableListOf<String>()
        val submissions = mutableListOf<Pair<String, String>>()
        compose.setContent {
            SocratesTheme {
                AuthFlowSheet(onDismiss = {}, onSendCode = { sent += it }, onCodeLogin = { email, code -> submissions += email to code })
            }
        }

        loginField("native-login-email").performTextInput("person@example.com")
        compose.onNodeWithTag("native-login-continue-email").performScrollTo().performClick()
        compose.onNodeWithTag("native-login-method-code").performScrollTo().performClick()
        loginField("native-login-email").assertTextContains("person@example.com")
        compose.onNodeWithTag("native-login-primary").assertIsNotEnabled()
        compose.onNodeWithTag("native-login-send-code").performScrollTo().performClick()
        compose.runOnIdle { assertEquals(listOf("person@example.com"), sent) }

        loginField("native-login-email-code").performScrollTo().performTextInput("ABCD2345")
        compose.onNodeWithTag("native-login-primary").performScrollTo().performClick()
        compose.runOnIdle { assertEquals(listOf("person@example.com" to "ABCD2345"), submissions) }
    }

    @Test fun registerModeSubmitsCredentialsAndHidesOAuth() {
        var registeredEmail = ""
        var registeredPassword = ""
        compose.setContent {
            SocratesTheme {
                AuthFlowSheet(onDismiss = {}, onRegister = { email, password ->
                    registeredEmail = email; registeredPassword = password
                })
            }
        }

        compose.onNodeWithTag("native-login-github").assertExists()
        compose.onNodeWithTag("native-login-toggle-register").performScrollTo().performClick()
        compose.onNodeWithText("验证邮件将发送到你的邮箱", substring = true).assertExists()
        compose.onNodeWithTag("native-login-github").assertDoesNotExist()
        loginField("native-login-email").performTextInput("new@example.com")
        loginField("native-login-password").performScrollTo().performTextInput("a-strong-password")
        compose.onNodeWithTag("native-login-primary").performScrollTo().performClick()
        compose.runOnIdle {
            assertEquals("new@example.com", registeredEmail)
            assertEquals("a-strong-password", registeredPassword)
        }
        compose.onNodeWithTag("native-login-toggle-register").performScrollTo().performClick()
        compose.onNodeWithTag("native-login-github").assertExists()
    }

    @Test fun oauthButtonsInvokeTheirOwnProvidersOnlyWhenTapped() {
        val providers = mutableListOf<String>()
        compose.setContent {
            SocratesTheme { AuthFlowSheet(onDismiss = {}, onOAuth = { providers += it }) }
        }

        compose.runOnIdle { assertEquals(emptyList<String>(), providers) }
        compose.onNodeWithTag("native-login-github").performClick()
        compose.onNodeWithTag("native-login-google").performClick()
        compose.runOnIdle { assertEquals(listOf("github", "google"), providers) }
    }


    @Test fun oauthCallbackAcceptsOnlyTheExactCustomSchemeContract() {
        val token = "mo." + "0123456789abcdef".repeat(4)
        val valid = Uri.parse("socrates://auth/callback?exchangeToken=$token")
        org.junit.Assert.assertTrue(MobileOAuthLogin.isCallback(valid))
        assertEquals(token, MobileOAuthLogin.exchangeToken(valid))
        org.junit.Assert.assertFalse(MobileOAuthLogin.isCallback(Uri.parse("https://app.topodrive.top/auth/callback?exchangeToken=$token")))
        org.junit.Assert.assertFalse(MobileOAuthLogin.isCallback(Uri.parse("socrates://evil/callback?exchangeToken=$token")))
        assertEquals(null, MobileOAuthLogin.exchangeToken(Uri.parse("socrates://auth/callback?exchangeToken=not-a-token")))
        assertEquals("access_denied", MobileOAuthLogin.error(Uri.parse("socrates://auth/callback?error=access_denied")))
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
