package com.socrates.android.ui

import android.webkit.WebView
import androidx.compose.runtime.staticCompositionLocalOf

/** Owns renderer WebViews across an inline/full-screen move. Compose state can be
 * recreated when a Dialog window enters, but the expensive renderer document must not be. */
internal class IntelligentRendererHost {
    private val entries = mutableMapOf<String, Entry>()

    fun entry(context: android.content.Context, key: String): Entry =
        entries.getOrPut(key) { Entry(context) }

    fun destroy() {
        entries.values.forEach { entry ->
            entry.listener = null
            entry.repairListener = null
            clearRestrictedWidgetContext(entry.webView)
            entry.webView.stopLoading()
            entry.webView.loadUrl("about:blank")
            entry.webView.destroy()
        }
        entries.clear()
    }

    class Entry(context: android.content.Context) {
        var listener: ((height: Int, error: String, token: String) -> Unit)? = null
        var repairListener: ((String) -> Unit)? = null
        var ready = false
            private set
        var error = ""
            private set
        var heightCss = 0
            private set
        var token = ""
            private set
        var expectedToken: String? = null

        val webView: WebView = createRestrictedResultWebView(context, onReady = { height, nextError, nextToken ->
            if (nextToken != expectedToken) return@createRestrictedResultWebView
            ready = true
            error = nextError
            heightCss = height
            token = nextToken
            listener?.invoke(height, nextError, nextToken)
        }, onRepairPrompt = { prompt -> repairListener?.invoke(prompt) })

        fun reset() {
            clearRestrictedWidgetContext(webView)
            ready = false
            error = ""
            heightCss = 0
            token = ""
        }
    }
}

internal val LocalIntelligentRendererHost = staticCompositionLocalOf<IntelligentRendererHost?> { null }
