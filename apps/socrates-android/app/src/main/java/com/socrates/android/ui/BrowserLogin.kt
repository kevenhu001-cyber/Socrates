package com.socrates.android.ui

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import androidx.browser.customtabs.CustomTabsClient
import androidx.browser.customtabs.CustomTabsIntent
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.socrates.android.data.BrowserLoginHandoff

/** The user's browser owns the session cookie; the app keeps only encrypted, short-lived PKCE state. */
object BrowserLogin {
    private const val WEB_URL = BrowserLoginHandoff.ORIGIN
    private const val PREF = "browser_login_pending"
    data class Pending(val code: String, val verifier: String)

    private fun prefs(context: Context) = EncryptedSharedPreferences.create(
        context.applicationContext, PREF,
        MasterKey.Builder(context.applicationContext).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build(),
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
    )

    /** Resolve a general-purpose browser before issuing PKCE. Never launch a bare VIEW intent. */
    fun customTab(context: Context, baseUrl: String): Intent? {
        val https = Intent(Intent.ACTION_VIEW, Uri.parse("https://")).addCategory(Intent.CATEGORY_BROWSABLE)
        val browsers = context.packageManager.queryIntentActivities(https, PackageManager.MATCH_DEFAULT_ONLY)
            .map { it.activityInfo.packageName }.distinct()
        // AndroidX checks the user's default first, then other installed Custom Tabs providers.
        val provider = CustomTabsClient.getPackageName(context, browsers) ?: return null
        return CustomTabsIntent.Builder()
            .setColorScheme(CustomTabsIntent.COLOR_SCHEME_SYSTEM)
            .setShareState(CustomTabsIntent.SHARE_STATE_OFF)
            .build().intent.apply {
                setPackage(provider)
                data = Uri.parse(prepare(context, baseUrl))
            }
    }

    @Synchronized
    fun prepare(context: Context, baseUrl: String, now: Long = System.currentTimeMillis()): String {
        require(BrowserLoginHandoff.productionBase(baseUrl)) { "浏览器登录仅支持生产服务器，请先切回生产连接。" }
        val verifier = BrowserLoginHandoff.newVerifier()
        val state = BrowserLoginHandoff.newState()
        check(prefs(context).edit().clear().putString("state", state).putString("verifier", verifier)
            .putLong("created", now).commit()) { "无法安全保存登录请求。" }
        val challenge = BrowserLoginHandoff.challenge(verifier)
        return "$WEB_URL/?native_login=1&state=$state&code_challenge=$challenge&created_at=$now"
    }

    // Routing only. The strict HTTPS, state, expiry and PKCE checks still run in parseCallback.
    internal fun targetsRequest(uri: Uri?, state: String): Boolean =
        uri?.encodedFragment?.split('&')?.contains("state=$state") == true

    @Synchronized
    fun consume(context: Context, uri: Uri?, now: Long = System.currentTimeMillis()): Pending? = try {
        val store = prefs(context)
        val state = store.getString("state", null)
        val verifier = store.getString("verifier", null)
        val created = store.getLong("created", 0L)
        // A return from a previous tab must not consume a newer pending verifier.
        if (state == null || verifier == null || uri == null || !targetsRequest(uri, state)) null
        else if (!store.edit().clear().commit()) null
        else BrowserLoginHandoff.parseCallback(uri.toString(), state, verifier, created, now)
            ?.let { Pending(it.code, it.verifier) }
    } catch (_: Exception) {
        clear(context)
        null
    }

    @Synchronized
    fun clear(context: Context, expectedState: String? = null) {
        try {
            val store = prefs(context)
            // A delayed dismissal must not erase a newer tab's verifier.
            if (expectedState == null || expectedState == store.getString("state", null)) {
                store.edit().clear().commit()
            }
        }
        catch (_: Exception) { /* Storage failure must not expose a secret or crash the login UI. */ }
    }
}
