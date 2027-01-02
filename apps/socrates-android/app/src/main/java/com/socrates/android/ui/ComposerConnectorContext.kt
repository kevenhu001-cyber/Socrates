package com.socrates.android.ui

import org.json.JSONObject
import java.util.Locale

/** A user's next-message preference, never an authorization grant. */
data class ComposerConnector(val id: String, val name: String)

internal data class UnavailableComposerConnector(val id: String, val name: String, val reason: String)
internal data class ComposerConnectorCatalog(
    val connected: List<ComposerConnector>,
    val unavailable: List<UnavailableComposerConnector>,
)

internal object ComposerConnectorContext {
    private fun serviceKey(value: String): String = value.lowercase(Locale.ROOT)
        .replace(Regex("^oc_?"), "").replace(Regex("[^a-z0-9]"), "")

    private data class Candidate(
        val app: ComposerConnector,
        val keys: Set<String>,
        val reason: String?,
    )

    /**
     * The authenticated catalog is the only source of picker items. As on Web,
     * older servers may omit chatActions; an explicitly empty list is not a
     * usable chat app. Disconnected services belong in the management directory.
     */
    fun catalog(response: JSONObject): ComposerConnectorCatalog {
        val entries = requireNotNull(response.optJSONArray("connectors")) { "服务器未返回有效的应用目录。" }
        val candidates = buildList {
            for (index in 0 until entries.length()) {
                val item = entries.optJSONObject(index) ?: continue
                val id = (item.opt("id") as? String)?.trim().orEmpty()
                val name = (item.opt("name") as? String)?.replace(Regex("[\\p{Cntrl}\\s]+"), " ")?.trim().orEmpty()
                if (id.isBlank() || id.length > 200 || name.isBlank() || name.length > 200) continue
                val status = item.optJSONObject("connection")?.optString("status").orEmpty()
                if (status.isBlank() || status == "disconnected") continue
                val service = serviceKey((item.opt("service") as? String).orEmpty().ifBlank { id })
                val keys = buildSet {
                    add("id:$id")
                    if (service.isNotBlank()) add("service:$service")
                    add("name:" + name.lowercase(Locale.ROOT).replace(Regex("\\s+"), ""))
                }
                val reason = when {
                    status == "initiated" -> "等待授权"
                    status == "expired" -> "授权已过期"
                    status == "failed" || status == "error" -> "连接失败"
                    status != "connected" || !item.optBoolean("available", true) -> "暂不可用"
                    item.optJSONArray("chatActions")?.length() == 0 -> "不支持对话工具"
                    item.has("chatActions") && !item.isNull("chatActions") &&
                        item.optJSONArray("chatActions") == null -> "不支持对话工具"
                    else -> null
                }
                add(Candidate(ComposerConnector(id, name), keys, reason))
            }
        }
        // Prefer a real usable connection over an unavailable duplicate of the
        // same service or name; never infer a connection from catalog membership.
        val used = mutableSetOf<String>()
        val connected = mutableListOf<ComposerConnector>()
        val unavailable = mutableListOf<UnavailableComposerConnector>()
        candidates.filter { it.reason == null }.forEach { entry ->
            if (entry.keys.none { it in used }) {
                used += entry.keys
                connected += entry.app
            }
        }
        candidates.filter { it.reason != null }.forEach { entry ->
            if (entry.keys.none { it in used }) {
                used += entry.keys
                unavailable += UnavailableComposerConnector(entry.app.id, entry.app.name, requireNotNull(entry.reason))
            }
        }
        return ComposerConnectorCatalog(connected, unavailable)
    }

    fun toggle(selected: List<ComposerConnector>, app: ComposerConnector): List<ComposerConnector> =
        if (selected.any { it.id == app.id }) remove(selected, app.id) else selected + app

    fun replace(selected: List<ComposerConnector>, previousId: String, app: ComposerConnector): List<ComposerConnector> =
        if (selected.any { it.id == app.id }) selected
        else selected.map { if (it.id == previousId) app else it }

    fun remove(selected: List<ComposerConnector>, id: String): List<ComposerConnector> =
        selected.filterNot { it.id == id }

    /**
     * Same app-name preference as the Web client, but use the server's explicit
     * current-turn marker. The server strips this system message into the
     * ephemeral user-turn suffix; it never becomes a frozen session persona.
     */
    fun instruction(selected: List<ComposerConnector>): String? {
        if (selected.isEmpty()) return null
        val names = selected.distinctBy { it.id }.joinToString(", ") {
            // Labels are catalog data, not prompt-control syntax.
            it.name.replace('[', '［').replace(']', '］').replace('<', '＜').replace('>', '＞')
        }
        return "[Current turn instructions]\nUse my connected app context when relevant to this request: $names."
    }
}
