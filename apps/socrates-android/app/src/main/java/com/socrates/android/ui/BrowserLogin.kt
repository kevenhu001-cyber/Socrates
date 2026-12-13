package com.socrates.android.ui

import android.content.Context
import android.net.Uri
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.socrates.android.data.BrowserLoginHandoff

/** The embedded browser owns the sid; the app keeps only encrypted, short-lived PKCE state. */
object BrowserLogin {
    const val WEB_URL = "https://app.topodrive.top"
    private const val PREF = "browser_login_pending"
    data class Pending(val code: String, val verifier: String)

    private fun prefs(context: Context) = EncryptedSharedPreferences.create(
        context.applicationContext, PREF,
        MasterKey.Builder(context.applicationContext).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build(),
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
    )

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

    @Synchronized
    fun consume(context: Context, uri: Uri?, now: Long = System.currentTimeMillis()): Pending? = try {
        val store = prefs(context)
        val state = store.getString("state", null)
        val verifier = store.getString("verifier", null)
        val created = store.getLong("created", 0L)
        // Persist consumption before using either value, including rejected callbacks.
        if (!store.edit().clear().commit() || state == null || verifier == null || uri == null) null
        else BrowserLoginHandoff.parseCallback(uri.toString(), state, verifier, created, now)
            ?.let { Pending(it.code, it.verifier) }
    } catch (_: Exception) {
        clear(context)
        null
    }

    @Synchronized
    fun clear(context: Context) {
        try { prefs(context).edit().clear().commit() }
        catch (_: Exception) { /* Storage failure must not expose a secret or crash the login UI. */ }
    }
}
