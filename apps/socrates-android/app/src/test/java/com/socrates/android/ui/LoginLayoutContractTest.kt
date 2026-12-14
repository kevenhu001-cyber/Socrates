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

    @Test fun browserIsOnlyAnExplicitProductionLoginStateHandoff() {
        val login = source("LoginScreen.kt")
        listOf(
            "使用浏览器登录状态",
            "auth-browser-option",
            "startBrowserHandoff()",
            "BrowserLoginHandoff.productionBase(baseUrl)",
            "AuthMode.Browser",
            "正在读取浏览器登录状态…",
        ).forEach { assertTrue("Missing browser-handoff boundary: $it", login.contains(it)) }
        assertFalse(login.contains("startActivity("))
        assertFalse(login.contains("Intent.ACTION_VIEW"))
    }

    @Test fun embeddedBrowserRemainsHardenedWhenUsedForLoginState() {
        val login = source("LoginScreen.kt")
        listOf(
            "settings.javaScriptEnabled = true",
            "settings.domStorageEnabled = true",
            "settings.allowFileAccess = false",
            "settings.allowContentAccess = false",
            "settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW",
            "settings.safeBrowsingEnabled = true",
            "settings.setSupportMultipleWindows(false)",
            "setAcceptThirdPartyCookies(this, false)",
            "request.isForMainFrame && isAndroidLoginCallback(uri)",
            "uri.scheme != \"https\"",
            "uri.encodedAuthority == \"app.topodrive.top\"",
            "uri.encodedPath == \"/auth/android/callback\"",
        ).forEach { assertTrue("Missing embedded-login contract: $it", login.contains(it)) }
        assertTrue(login.contains("BrowserLogin.consume(context, Uri.parse(raw))"))
        assertTrue(login.contains("exchangeBrowserLogin(accepted.code, accepted.verifier)"))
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
