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

    @Test fun loginCannotReadBrowserCookiesOrRenderCredentialsOnAnEmbeddedPage() {
        val auth = source("LoginScreen.kt") + source("BrowserLogin.kt")
        assertFalse(auth.contains("android.webkit."))
        assertFalse(auth.contains("com.android.chrome"))
        assertFalse(auth.contains("code_verifier="))
        assertTrue(auth.contains("CustomTabsIntent.Builder()"))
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
