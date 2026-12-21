package com.socrates.android.ui

import java.net.URI
import java.net.URLDecoder
import java.util.Locale

internal object AuthValidation {
    fun validEmail(value: String): Boolean = value.trim().let {
        it.length <= 254 && Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$").matches(it)
    }
    fun validPassword(value: String): Boolean = value.isNotBlank() && value.length in 8..64
    /** Server login codes are eight characters from an alphabet that excludes 0/O/1/I/l. */
    fun validCode(value: String): Boolean = Regex("[A-HJ-KM-NP-Z2-9]{8}").matches(value.trim().uppercase(Locale.ROOT))
    /** Either a live six-digit TOTP or a one-time recovery code (`xxxx-xxxx` hex). */
    fun validMfaCode(value: String): Boolean {
        val normalized = value.trim().uppercase(Locale.ROOT)
        return Regex("[0-9]{6}").matches(normalized) || Regex("[0-9A-F]{4}-[0-9A-F]{6}").matches(normalized)
    }
    fun resetToken(input: String): String {
        val value = input.trim()
        if (value.isEmpty()) return ""
        if (!value.contains("://")) return value
        val uri = runCatching { URI(value) }.getOrNull() ?: return ""
        val candidates = listOfNotNull(uri.rawQuery, uri.rawFragment?.substringAfter('?', uri.rawFragment))
        return candidates.asSequence().flatMap { it.split('&').asSequence() }
            .firstOrNull { it.substringBefore('=') == "token" }?.substringAfter('=', "")
            ?.let { runCatching { URLDecoder.decode(it, "UTF-8") }.getOrDefault("") }.orEmpty()
    }
}
