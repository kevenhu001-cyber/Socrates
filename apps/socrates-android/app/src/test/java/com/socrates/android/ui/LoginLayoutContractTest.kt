package com.socrates.android.ui

import java.io.File
import org.junit.Assert.*
import org.junit.Test

/** Source wiring contracts only; these are not rendered/pixel or device assertions. */
class LoginLayoutContractTest {
    private val sourceDirectory = listOf(
        File("src/main/java/com/socrates/android/ui"),
        File("app/src/main/java/com/socrates/android/ui"),
        File("apps/socrates-android/app/src/main/java/com/socrates/android/ui"),
    ).first { it.isDirectory }
    private fun source(name: String) = File(sourceDirectory, name).readText()
    private fun dataSource(name: String): String {
        val directory = listOf(
            File("src/main/java/com/socrates/android/data"),
            File("app/src/main/java/com/socrates/android/data"),
            File("apps/socrates-android/app/src/main/java/com/socrates/android/data"),
        ).first { it.isDirectory }
        return File(directory, name).readText()
    }

    @Test fun loginDefaultsToANativeEmailFirstFlow() {
        val login = source("LoginScreen.kt")
        listOf(
            "mutableStateOf(AuthMode.Email)",
            "欢迎使用 Socrates",
            "auth-email-input",
            "auth-password-input",
            "authViewModel.login(email.trim(), password, onAuthenticated)",
            "authViewModel.loginCode(email.trim(), code, onAuthenticated)",
            "使用邮箱验证码",
            "创建账户",
            "找回密码",
            "设置新密码",
        ).forEach { assertTrue("Missing native-login contract: $it", login.contains(it)) }
        assertTrue(login.contains("val authViewModel: AuthViewModel = viewModel()"))
        assertTrue(login.contains("collectAsStateWithLifecycle()"))
    }

    @Test fun loginCannotReadBrowserCookiesOrRenderTheHandoffInAnEmbeddedPage() {
        val login = source("LoginScreen.kt")
        val browserLogin = source("BrowserLogin.kt")
        assertFalse(login.contains("android.webkit."))
        assertFalse(login.contains("WebView("))
        assertFalse(login.contains("AndroidView("))
        assertFalse(login.contains("startActivity("))
        assertFalse(login.contains("Intent.ACTION_VIEW"))
        assertFalse(browserLogin.contains("com.android.chrome"))
        assertFalse(browserLogin.contains("code_verifier="))
        assertTrue(browserLogin.contains("CustomTabsIntent.Builder()"))
        assertTrue(browserLogin.contains("CustomTabsClient.getPackageName"))
    }

    @Test fun browserIsOnlyAnExplicitProductionLoginStateHandoff() {
        val login = source("LoginScreen.kt")
        val app = source("SocratesApp.kt")
        val viewModel = source("ChatViewModel.kt")
        listOf(
            "使用浏览器继续",
            "auth-browser-option",
            "startBrowserHandoff()",
            "BrowserLoginHandoff.productionBase(baseUrl)",
            "AuthMode.Browser",
            "custom-tab-login-surface",
        ).forEach { assertTrue("Missing browser-handoff boundary: $it", login.contains(it)) }
        assertTrue(app.contains("vm.startBrowserLogin { tab.launch(it) }"))
        assertTrue(viewModel.contains("BrowserLogin.customTab"))
        assertTrue(viewModel.contains("BrowserLogin.consume"))
        assertTrue(viewModel.contains("exchangeBrowserLogin(accepted.code, accepted.verifier)"))
    }

    @Test fun browserPreparationIsPkceEncryptedAndBrowserOwned() {
        val browserLogin = source("BrowserLogin.kt")
        listOf(
            "EncryptedSharedPreferences.create",
            "BrowserLoginHandoff.newVerifier()",
            "BrowserLoginHandoff.newState()",
            "native_login=1&state=",
            "code_challenge=",
            "setPackage(provider)",
        ).forEach { assertTrue("Missing browser-login contract: $it", browserLogin.contains(it)) }
        assertFalse(browserLogin.contains("CookieManager"))
        assertFalse(browserLogin.contains("code_verifier="))
    }

    @Test fun authenticationUsesTheSameConfiguredConnectionAsChat() {
        val auth = source("AuthViewModel.kt")
        val api = dataSource("ApiClient.kt")
        assertTrue(auth.contains("getSharedPreferences(\"socrates_native_settings\", 0)"))
        assertTrue(auth.contains("connectionPreferences.getString(\"baseUrl\", ApiClient.DEFAULT_BASE_URL)"))
        assertTrue(api.contains("userConfigured ?: legacyEncrypted ?: initialBaseUrl"))
        assertTrue(api.contains("putString(BASE_URL_KEY, baseUrl).putString(TOKEN_KEY"))
    }

    @Test fun credentialDraftsAreNotWrittenToInstanceState() {
        val login = source("LoginScreen.kt")
        listOf("password", "confirmPassword", "code", "resetInput").forEach { name ->
            assertTrue("Missing in-memory credential draft: $name", login.contains("var $name by remember { mutableStateOf"))
            assertFalse("Credential draft must not be saveable: $name", login.contains("var $name by rememberSaveable"))
        }
        assertTrue(login.contains("var email by rememberSaveable"))
    }

    @Test fun loginHasAccessibleGeometryAndFailureStates() {
        val login = source("LoginScreen.kt")
        listOf(
            "testTag(\"auth-flow-viewport\")",
            "testTag(\"auth-scroll-viewport\")",
            "testTag(\"auth-content\")",
            "testTag(\"auth-brand\")",
            "testTag(\"auth-close\")",
            "LiveRegionMode.Assertive",
            "LiveRegionMode.Polite",
            "semantics { heading() }",
            "windowInsetsPadding(WindowInsets.safeDrawing)",
        ).forEach { assertTrue("Missing login surface contract: $it", login.contains(it)) }
        assertTrue(login.contains("BackHandler { goBack() }"))
        assertFalse(login.contains("Dialog("))
    }

    @Test fun fullScreenContentAndSheetsAlsoAvoidHorizontalCutoutsAndIme() {
        // AppSafeInsets is safeDrawing plus the bottom gesture exclusion zone.
        val app = source("SocratesApp.kt")
        assertTrue(app.contains("Column(Modifier.fillMaxSize().windowInsetsPadding(AppSafeInsets))"))
        assertTrue(source("NativeSidebarSurface.kt").contains("windowInsetsPadding(AppSafeInsets)"))
        assertTrue(app.contains("AppSafeInsets.only(WindowInsetsSides.Horizontal + WindowInsetsSides.Bottom)"))
        assertTrue(source("SocratesControls.kt").contains("windowInsetsPadding(AppSafeInsets).imePadding(), contentAlignment = Alignment.BottomCenter"))
    }
}
