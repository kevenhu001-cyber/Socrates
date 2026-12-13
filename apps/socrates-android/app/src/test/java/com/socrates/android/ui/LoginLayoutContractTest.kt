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

    @Test fun loginUsesAnEmbeddedWebViewAndNeverLaunchesExternalChrome() {
        val login = source("LoginScreen.kt")
        val browserLogin = source("BrowserLogin.kt")
        assertTrue(login.contains("fun AuthFlowSheet("))
        assertTrue(login.contains("AndroidView("))
        assertTrue(login.contains("WebView(viewContext)"))
        assertTrue(login.contains("webViewClient = object : WebViewClient()"))
        assertFalse(login.contains("BrowserLogin.open("))
        assertFalse(login.contains("BrowserLogin.start("))
        assertFalse(login.contains("startActivity("))
        assertFalse(browserLogin.contains("com.android.chrome"))
        assertFalse(browserLogin.contains("Intent.ACTION_VIEW"))
    }

    @Test fun embeddedBrowserIsHardenedAndInterceptsOnlyTheExactProductionCallback() {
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

    @Test fun loginPreparationIsPkceEncryptedAndMovedOffTheMainThread() {
        val login = source("LoginScreen.kt")
        val browserLogin = source("BrowserLogin.kt")
        assertTrue(login.contains("withContext(Dispatchers.IO) { BrowserLogin.prepare(context, baseUrl) }"))
        assertTrue(browserLogin.contains("EncryptedSharedPreferences.create"))
        assertTrue(browserLogin.contains("BrowserLoginHandoff.newVerifier()"))
        assertTrue(browserLogin.contains("BrowserLoginHandoff.newState()"))
        assertTrue(browserLogin.contains("native_login=1&state="))
        assertTrue(browserLogin.contains("code_challenge="))
        assertFalse(browserLogin.contains("code_verifier="))
    }

    @Test fun loginHasNativeBrandProgressHostCloseAndAccessibleFailureStates() {
        val login = source("LoginScreen.kt")
        listOf(
            "BrandMark(Modifier.size(28.dp).testTag(\"embedded-login-brand\")",
            "testTag(\"embedded-login-progress\")",
            "testTag(\"embedded-login-host\")",
            "testTag(\"embedded-login-webview\")",
            "安全登录",
            "正在安全返回 Socrates…",
            "关闭登录",
            "LiveRegionMode.Assertive",
            "LiveRegionMode.Polite",
            "semantics { heading() }",
        ).forEach { assertTrue("Missing login surface contract: $it", login.contains(it)) }
        assertTrue(login.contains("BackHandler(onBack = ::close)"))
        assertFalse(login.contains("Dialog("))
        assertTrue(login.contains("windowInsetsPadding(WindowInsets.safeDrawing)"))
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
