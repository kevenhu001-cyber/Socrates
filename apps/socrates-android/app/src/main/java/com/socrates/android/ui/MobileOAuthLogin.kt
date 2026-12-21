package com.socrates.android.ui

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import androidx.browser.customtabs.CustomTabsClient
import androidx.browser.customtabs.CustomTabsIntent

/** Native provider sign-in uses the server's exact custom-scheme OAuth contract.
 * The callback carries only a one-time exchange token, never a session credential. */
object MobileOAuthLogin {
    const val CALLBACK = "socrates://auth/callback"
    private const val ORIGIN = "https://app.topodrive.top"

    fun customTab(context: Context, provider: String, nonce: String): Intent? {
        require(provider in setOf("github", "google")) { "Unsupported OAuth provider" }
        require(nonce.matches(Regex("[0-9a-f]{32,64}"))) { "Invalid OAuth attempt nonce" }
        val https = Intent(Intent.ACTION_VIEW, Uri.parse("https://")).addCategory(Intent.CATEGORY_BROWSABLE)
        val browsers = context.packageManager.queryIntentActivities(https, PackageManager.MATCH_DEFAULT_ONLY)
            .map { it.activityInfo.packageName }.distinct()
        val packageName = CustomTabsClient.getPackageName(context, browsers) ?: return null
        val target = "$ORIGIN/api/v2/auth/oauth/$provider/mobile/start?redirect_uri=${Uri.encode(CALLBACK)}&nonce=$nonce"
        return CustomTabsIntent.Builder()
            .setColorScheme(CustomTabsIntent.COLOR_SCHEME_SYSTEM)
            .setShareState(CustomTabsIntent.SHARE_STATE_OFF)
            .build().intent.apply {
                setPackage(packageName)
                data = Uri.parse(target)
            }
    }

    fun isCallback(uri: Uri?): Boolean =
        uri?.scheme == "socrates" && uri.encodedAuthority == "auth" && uri.encodedPath == "/callback"

    fun exchangeToken(uri: Uri?): String? {
        if (!isCallback(uri)) return null
        return uri?.getQueryParameter("exchangeToken")
            ?.takeIf { it.matches(Regex("mo\\.[0-9a-f]{64}")) }
    }

    fun nonce(uri: Uri?): String? {
        if (!isCallback(uri)) return null
        return uri?.getQueryParameter("nonce")?.takeIf { it.matches(Regex("[0-9a-f]{32,64}")) }
    }

    fun error(uri: Uri?): String? {
        if (!isCallback(uri)) return null
        return uri?.getQueryParameter("error")?.takeIf { it.matches(Regex("[A-Za-z0-9_-]{1,80}")) }
    }
}
