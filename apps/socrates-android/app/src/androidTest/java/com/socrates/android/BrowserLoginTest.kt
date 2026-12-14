package com.socrates.android

import android.net.Uri
import androidx.test.platform.app.InstrumentationRegistry
import com.socrates.android.data.ApiClient
import com.socrates.android.ui.BrowserLogin
import org.junit.After
import org.junit.Assert.*
import org.junit.Test

/** Device-backed PKCE storage checks; no browser or production network is opened. */
class BrowserLoginTest {
    private val context get() = InstrumentationRegistry.getInstrumentation().targetContext

    @After fun clearPending() = BrowserLogin.clear(context)

    @Test fun prepareCreatesALoginUrlWithoutLeakingTheVerifier() {
        val url = BrowserLogin.prepare(context, ApiClient.DEFAULT_BASE_URL, now = 1_000L)
        val uri = Uri.parse(url)
        assertEquals("https", uri.scheme)
        assertEquals("app.topodrive.top", uri.authority)
        assertEquals("/", uri.path)
        assertEquals("1", uri.getQueryParameter("native_login"))
        assertEquals("1000", uri.getQueryParameter("created_at"))
        assertTrue(uri.getQueryParameter("state").orEmpty().matches(Regex("[a-f0-9]{64}")))
        assertTrue(uri.getQueryParameter("code_challenge").orEmpty().matches(Regex("[A-Za-z0-9_-]{43}")))
        assertNull(uri.getQueryParameter("code_verifier"))
        assertNull(uri.getQueryParameter("verifier"))
        assertNull(uri.fragment)
        assertNull(uri.userInfo)
    }

    @Test fun preparedCallbackIsSingleUseAndReturnsOnlyTheExchangeMaterial() {
        val url = BrowserLogin.prepare(context, ApiClient.DEFAULT_BASE_URL, now = 2_000L)
        val state = Uri.parse(url).getQueryParameter("state").orEmpty()
        val code = "a".repeat(64)
        val callback = Uri.parse("https://app.topodrive.top/auth/android/callback#code=$code&state=$state")

        val first = BrowserLogin.consume(context, callback, now = 3_000L)
        assertNotNull(first)
        assertEquals(code, first?.code)
        assertTrue(first?.verifier.orEmpty().matches(Regex("[A-Za-z0-9_-]{43}")))
        assertNull(BrowserLogin.consume(context, callback, now = 3_001L))
    }

    @Test fun dismissingAnOldTabCannotInvalidateItsReplacement() {
        fun prepare() = Uri.parse(BrowserLogin.prepare(context, ApiClient.DEFAULT_BASE_URL, now = 1_000L))
            .getQueryParameter("state")!!
        fun callback(state: String) = Uri.parse("https://app.topodrive.top/auth/android/callback#code=${"a".repeat(64)}&state=$state")
        val first = prepare()
        val retry = prepare()
        BrowserLogin.clear(context, first)
        assertNull(BrowserLogin.consume(context, callback(first), now = 2_000L))
        assertNotNull(BrowserLogin.consume(context, callback(retry), now = 2_000L))
        val cancelled = prepare()
        BrowserLogin.clear(context, cancelled)
        assertNull(BrowserLogin.consume(context, callback(cancelled), now = 2_000L))
    }

    @Test fun customServersCannotCreateAProductionBrowserHandoff() {
        assertThrows(IllegalArgumentException::class.java) {
            BrowserLogin.prepare(context, "http://10.0.2.2:3000/api/v2")
        }
    }
}
