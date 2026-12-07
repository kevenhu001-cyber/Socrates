package com.socrates.android.data

import java.net.URI
import java.util.Locale

internal data class SourceLink(val url: String, val host: String)

/** Source metadata is model output. Only a deliberate tap can open a web URL. */
internal fun sourceLink(raw: String): SourceLink? {
    val value = raw.trim().takeIf { it.isNotEmpty() && it.length <= 8192 } ?: return null
    val uri = runCatching { URI(value) }.getOrNull() ?: return null
    val scheme = uri.scheme?.lowercase(Locale.ROOT) ?: return null
    val host = uri.host?.takeIf { it.isNotBlank() } ?: return null
    if (scheme !in setOf("https", "http") || uri.isOpaque || uri.rawUserInfo != null) return null
    val url = uri.toASCIIString()
    return SourceLink(
        scheme + url.substring(url.indexOf(':')),
        host.lowercase(Locale.ROOT).removePrefix("www."),
    )
}
