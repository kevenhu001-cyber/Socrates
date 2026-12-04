package com.socrates.android.data

import org.json.JSONArray
import org.json.JSONObject

data class ProviderEntry(
    val id: String,
    val label: String,
    val url: String,
    val model: String,
    val keyHint: String?,
    val hasKey: Boolean,
    val isActive: Boolean,
    val isBuiltIn: Boolean,
    val isMultimodal: Boolean,
    val providerId: String? = null,
) {
    val isSelectable: Boolean get() = isBuiltIn || (providerId != null && hasKey)

    companion object {
        fun fromJson(row: JSONObject) = ProviderEntry(
            row.optString("id"),
            row.optString("label"),
            row.optString("url"),
            row.optString("model"),
            row.nonEmptyString("keyHint"),
            row.optBoolean("hasKey"),
            row.optBoolean("isActive"),
            row.optBoolean("isBuiltIn"),
            row.optBoolean("isMultimodal"),
            row.nonEmptyString("providerId"),
        )
    }
}

data class ProviderPreset(val id: String, val label: String)

data class ProviderCatalogue(val providers: List<ProviderEntry>, val presets: List<ProviderPreset>) {
    companion object {
        fun fromJson(json: JSONObject) = ProviderCatalogue(
            (json.optJSONArray("providers") ?: JSONArray()).rows().map(ProviderEntry::fromJson),
            (json.optJSONArray("presets") ?: JSONArray()).rows().mapNotNull { row ->
                val id = row.nonEmptyString("id") ?: return@mapNotNull null
                val label = row.nonEmptyString("label") ?: return@mapNotNull null
                ProviderPreset(id, label)
            }.distinctBy(ProviderPreset::id),
        )
    }
}

private fun JSONObject.nonEmptyString(key: String): String? =
    if (isNull(key)) null else optString(key).takeIf(String::isNotBlank)

private fun JSONArray.rows(): List<JSONObject> =
    (0 until length()).mapNotNull { optJSONObject(it) }

/** Authenticated personal providers. Only the server can resolve their API endpoints. */
class ProviderRepository(private val api: ApiClient) {
    fun list(): ProviderCatalogue =
        ProviderCatalogue.fromJson(api.requestResource("GET", "api-keys"))

    fun activate(id: String) {
        api.requestResource("PATCH", "api-keys/${path(id)}", JSONObject().put("isActive", true))
    }

    fun create(providerId: String, label: String, model: String, key: String, multimodal: Boolean) {
        require(providerId.isNotEmpty()) { "请选择预置服务商" }
        require(key.isNotEmpty()) { "请输入 API 密钥" }
        val body = JSONObject().put("providerId", providerId).put("label", label)
            .put("model", model).put("key", key).put("isMultimodal", multimodal)
        api.requestResource("POST", "api-keys", body)
    }

    fun update(id: String, label: String, model: String, key: String?, multimodal: Boolean) {
        val body = JSONObject().put("label", label).put("model", model).put("isMultimodal", multimodal)
        key?.takeIf(String::isNotEmpty)?.let { body.put("key", it) }
        api.requestResource("PATCH", "api-keys/${path(id)}", body)
    }

    fun delete(id: String) { api.requestResource("DELETE", "api-keys/${path(id)}") }
    private fun path(id: String) = java.net.URLEncoder.encode(id, "UTF-8")
}
