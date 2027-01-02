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

    @Test fun loginUsesNativeMobileCredentialsAndNeverAutoLaunchesABrowser() {
        val login = source("LoginScreen.kt")
        val app = source("SocratesApp.kt")
        val viewModel = source("ChatViewModel.kt")
        val api = dataSource("ApiClient.kt")
        listOf(
            "native-login-surface",
            "native-login-email",
            "native-login-continue-email",
            "native-login-password",
            "native-login-method-code",
            "native-login-method-password",
            "native-login-send-code",
            "native-login-github",
            "native-login-google",
        ).forEach { assertTrue("Missing native login contract: $it", login.contains(it)) }
        assertFalse("Login must not auto-open a browser on entry", login.contains("LaunchedEffect(Unit)"))
        assertFalse(login.contains("onBrowserLogin"))
        assertTrue(app.contains("onPasswordLogin = vm::loginWithPassword"))
        assertTrue(app.contains("onCodeLogin = vm::loginWithEmailCode"))
        assertTrue(app.contains("onMfaVerify = vm::verifyMfa"))
        assertTrue(app.contains("vm.startMobileOAuth(provider)"))
        assertTrue(viewModel.contains("api.login(email.trim(), password)"))
        assertTrue(viewModel.contains("api.loginWithCode(email.trim(), code.trim().uppercase())"))
        assertTrue(viewModel.contains("api.verifyMfa(token, code.trim().uppercase())"))
        assertTrue(api.contains("\"/auth/mobile/send-code\""))
        assertTrue(api.contains("\"/auth/mobile/register\""))
        assertTrue(viewModel.contains("api.register(email.trim(), password)"))
        assertTrue(login.contains("native-login-toggle-register"))
        assertTrue(viewModel.contains("AuthValidation.validMfaCode(code)"))
    }

    @Test fun loginCannotReadBrowserCookiesOrRenderAuthInAnEmbeddedPage() {
        val login = source("LoginScreen.kt")
        val oauth = source("MobileOAuthLogin.kt")
        assertFalse(login.contains("android.webkit."))
        assertFalse(login.contains("WebView("))
        assertFalse(login.contains("AndroidView("))
        assertFalse(login.contains("startActivity("))
        assertFalse(login.contains("Intent.ACTION_VIEW"))
        assertFalse(oauth.contains("com.android.chrome"))
        assertFalse(oauth.contains("CookieManager"))
        assertTrue(oauth.contains("CustomTabsIntent.Builder()"))
        assertTrue(oauth.contains("CustomTabsClient.getPackageName"))
    }

    @Test fun providerOAuthUsesTheExactCustomSchemeAndOneTimeExchange() {
        val oauth = source("MobileOAuthLogin.kt")
        val viewModel = source("ChatViewModel.kt")
        val api = dataSource("ApiClient.kt")
        val manifest = listOf(
            File("src/main/AndroidManifest.xml"),
            File("app/src/main/AndroidManifest.xml"),
            File("apps/socrates-android/app/src/main/AndroidManifest.xml"),
        ).first { it.isFile }.readText()
        listOf(
            "const val CALLBACK = \"socrates://auth/callback\"",
            "/mobile/start?redirect_uri=",
            "Regex(\"mo\\\\.[0-9a-f]{64}\")",
        ).forEach { assertTrue("Missing OAuth boundary: $it", oauth.contains(it)) }
        assertTrue(manifest.contains("android:scheme=\"socrates\""))
        assertTrue(manifest.contains("android:host=\"auth\""))
        assertTrue(manifest.contains("android:path=\"/callback\""))
        assertTrue(viewModel.contains("api.exchangeMobileOAuth(token)"))
        assertTrue("OAuth callback must be bound to a pending attempt", viewModel.contains("if (!oauthInFlight && !oauthAttemptPending()) return"))
        assertTrue(viewModel.contains("markOAuthPending(true, nonce)"))
        assertTrue("callback must carry the echoed attempt nonce", viewModel.contains("callbackNonce == null || callbackNonce != pendingOAuthNonce()"))
        assertTrue("start URL must forward the nonce", oauth.contains("&nonce=" + "\$nonce"))
        assertTrue(oauth.contains("fun nonce(uri: Uri?)"))
        assertTrue(api.contains("\"/auth/mobile/oauth/exchange\""))
        assertTrue(api.contains("return currentUser()"))
    }

    @Test fun authenticationAlwaysTargetsTheOfficialBackend() {
        val auth = source("AuthViewModel.kt")
        val api = dataSource("ApiClient.kt")
        assertFalse(auth.contains("connectionPreferences.getString(\"baseUrl\""))
        assertTrue(api.contains("connectionPreferences.edit().remove(\"baseUrl\")"))
        assertTrue(api.contains("DEFAULT_BASE_URL"))
        assertFalse(api.contains("userConfigured ?: legacyEncrypted ?: initialBaseUrl"))
        assertTrue(api.contains("putString(BASE_URL_KEY, baseUrl).putString(TOKEN_KEY"))
    }

    @Test fun credentialDraftsDoNotPersistAcrossProcessDeath() {
        val login = source("LoginScreen.kt")
        assertTrue(login.contains("var email by rememberSaveable"))
        assertTrue(login.contains("var password by remember {"))
        assertTrue(login.contains("var emailCode by remember {"))
        assertTrue(login.contains("var mfaCode by remember {"))
        assertFalse(login.contains("var password by rememberSaveable"))
        assertFalse(login.contains("var emailCode by rememberSaveable"))
        assertFalse(login.contains("var mfaCode by rememberSaveable"))
    }

    @Test fun loginHasAccessibleGeometryAndFailureStates() {
        val login = source("LoginScreen.kt")
        listOf(
            "testTag(\"auth-flow-viewport\")",
            "testTag(\"auth-header\")",
            "testTag(\"auth-close\")",
            "testTag(\"native-login-surface\")",
            "native-login-error",
            "LiveRegionMode.Assertive",
            "semantics { heading() }",
            "windowInsetsPadding(WindowInsets.safeDrawing)",
            "verticalScroll(scroll)",
            "RoundedCornerShape(12.dp)",
            "ReferenceGlyph.Back",
        ).forEach { assertTrue("Missing login surface contract: $it", login.contains(it)) }
        assertTrue(login.contains("BackHandler(enabled = !busy) { back() }"))
        assertFalse(login.contains("BrandLoading("))
        assertFalse(login.contains("Dialog("))
    }

    @Test fun fullScreenContentAndSheetsAlsoAvoidHorizontalCutoutsAndIme() {
        val app = source("SocratesApp.kt")
        assertTrue(app.contains("Column(Modifier.fillMaxSize().windowInsetsPadding(AppSafeInsets))"))
        assertTrue(source("NativeSidebarSurface.kt").contains("windowInsetsPadding(AppSafeInsets)"))
        assertTrue(app.contains("AppSafeInsets.only(WindowInsetsSides.Horizontal + WindowInsetsSides.Bottom)"))
        assertTrue(source("SocratesControls.kt").contains("windowInsetsPadding(AppSafeInsets).imePadding(), contentAlignment = Alignment.BottomCenter"))
    }
}
