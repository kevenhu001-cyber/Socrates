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

    @Test fun loginIsBrowserOnlyAndLaunchesTheHandoffOnEntry() {
        /* The built-in credential form is gone: opening the sheet arms the
         * production web login once, and the surface only offers retry. */
        val login = source("LoginScreen.kt")
        listOf(
            "fun AuthFlowSheet(",
            "onBrowserLogin: () -> Unit",
            "LaunchedEffect(Unit)",
            "onBrowserLogin()",
            "custom-tab-login-surface",
            "custom-tab-login-retry",
            "custom-tab-login-error",
            "auth-close",
        ).forEach { assertTrue("Missing browser-login contract: $it", login.contains(it)) }
        listOf(
            "auth-email-input", "auth-password-input", "auth-code-input",
            "auth-register", "auth-forgot", "auth-reset", "auth-mfa",
            "AuthMode", "rememberSaveable { mutableStateOf(\"\") }",
        ).forEach { assertFalse("Native credential UI must be gone: $it", login.contains(it)) }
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
            "custom-tab-login-surface",
            "custom-tab-login-retry",
            "onBrowserLogin()",
        ).forEach { assertTrue("Missing browser-handoff boundary: $it", login.contains(it)) }
        assertTrue(app.contains("vm.startBrowserLogin { tab.launch(it) }"))
        assertTrue(viewModel.contains("BrowserLoginHandoff.productionBase"))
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

    @Test fun authenticationAlwaysTargetsTheOfficialBackend() {
        /* ADR 0029 — custom servers are gone; a previously persisted URL is
         * dropped on startup so credentials can never replay elsewhere. */
        val auth = source("AuthViewModel.kt")
        val api = dataSource("ApiClient.kt")
        assertFalse(auth.contains("connectionPreferences.getString(\"baseUrl\""))
        assertTrue(api.contains("connectionPreferences.edit().remove(\"baseUrl\")"))
        assertTrue(api.contains("DEFAULT_BASE_URL"))
        assertFalse(api.contains("userConfigured ?: legacyEncrypted ?: initialBaseUrl"))
        assertTrue(api.contains("putString(BASE_URL_KEY, baseUrl).putString(TOKEN_KEY"))
    }

    @Test fun theSheetHoldsNoCredentialDrafts() {
        /* Browser-only login: no email/password/code fields exist, so there
         * is nothing credential-shaped to persist into instance state. */
        val login = source("LoginScreen.kt")
        listOf("password", "confirmPassword", "resetInput", "SocratesField", "KeyboardOptions", "ImeAction").forEach { name ->
            assertFalse("Credential draft must not exist: $name", login.contains(name))
        }
    }

    @Test fun loginHasAccessibleGeometryAndFailureStates() {
        val login = source("LoginScreen.kt")
        listOf(
            "testTag(\"auth-flow-viewport\")",
            "testTag(\"auth-header\")",
            "testTag(\"auth-close\")",
            "testTag(\"custom-tab-login-surface\")",
            "LiveRegionMode.Assertive",
            "semantics { heading() }",
            "windowInsetsPadding(WindowInsets.safeDrawing)",
        ).forEach { assertTrue("Missing login surface contract: $it", login.contains(it)) }
        assertTrue(login.contains("BackHandler { close() }"))
        assertTrue(login.contains("Spacer(Modifier.weight(1f))"))
        assertTrue(login.contains("if (error == null) \"继续\" else \"重试浏览器登录\""))
        assertTrue(login.contains("RoundedCornerShape(12.dp)"))
        assertTrue(login.contains("ReferenceGlyph.Back"))
        assertFalse(login.contains("BrandLoading("))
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
