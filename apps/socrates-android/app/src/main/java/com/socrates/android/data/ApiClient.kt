package com.socrates.android.data

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import com.socrates.android.BuildConfig
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.HttpUrl.Companion.toHttpUrl
import okio.BufferedSource
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.URLEncoder
import java.util.UUID
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong

internal fun newClientMessageId(): String = "msg-${UUID.randomUUID()}"

data class ChatMessage(
    val id: String = newClientMessageId(), val role: String, val content: String,
    val reasoning: String = "", val createdAt: String? = null,
    val imageDataUrl: String? = null, val attachmentName: String? = null,
    val wire: JSONObject? = null,
)
data class ChatSession(
    val id: String = UUID.randomUUID().toString(), val title: String = "", val topic: String = "",
    val mode: String = "chat", val phase: String = "chat", val kind: String = "chat",
    val messages: List<ChatMessage> = emptyList(), val createdAt: String? = null, val updatedAt: String? = null,
    val wire: JSONObject? = null,
    /** Local draft shells are bound to a project/assistant but must not use a session draft key. */
    val persisted: Boolean = false,
)
data class SessionPage(val sessions: List<ChatSession>, val nextCursor: String?)
data class UploadedFile(val id: String, val name: String, val mimeType: String, val size: Long)
data class ChatActivity(val event: String, val payload: JSONObject)
class ApiException(val statusCode: Int, message: String, val responseBody: String? = null) : IOException(message)
class ChatStream internal constructor(private val cancelAction: () -> Unit) {
    private val cancelled = AtomicBoolean(false)
    fun cancel() { if (cancelled.compareAndSet(false, true)) cancelAction() }
    val isCancelled: Boolean get() = cancelled.get()
}

/** Incremental SSE event decoder; feed complete lines (without CR/LF), then call finish(). */
internal class SseDecoder(
    private val onDelta: (String) -> Unit,
    private val onReasoning: (String) -> Unit,
    private val onActivity: (ChatActivity) -> Unit,
    private val onRawDelta: (String) -> Unit = {},
) {
    private var event = "message"
    private val data = StringBuilder()
    var done: Boolean = false
        private set
    private val inlineThink = InlineThinkScanner(onDelta, onReasoning)

    fun acceptLine(rawLine: String) {
        if (done) return
        val line = rawLine.removeSuffix("\r")
        if (line.isEmpty()) { dispatch(); return }
        if (line.startsWith(":")) return
        val colon = line.indexOf(':')
        val field = if (colon < 0) line else line.substring(0, colon)
        val value = if (colon < 0) "" else line.substring(colon + 1).removePrefix(" ")
        when (field) {
            "event" -> event = value
            "data" -> data.append(value).append('\n')
        }
    }
    fun finish() { if (!done && data.isNotEmpty()) dispatch(); inlineThink.finish() }
    private fun dispatch() {
        val raw = data.toString().removeSuffix("\n")
        val current = event
        event = "message"; data.setLength(0)
        if (raw == "[DONE]") { inlineThink.finish(); done = true; return }
        if (raw.isEmpty()) return
        if (current == "error") throw IOException(errorMessage(raw))
        if (current != "message") {
            val rows = runCatching { JSONArray(raw) }.getOrNull()
            if (rows != null) {
                for (index in 0 until rows.length()) rows.optJSONObject(index)?.let { onActivity(ChatActivity(current, it)) }
                return
            }
        }
        val json = try { JSONObject(raw) } catch (_: Exception) { null }
        if (json == null) {
            if (current == "message") emitContent(raw) else onActivity(ChatActivity(current, JSONObject().put("data", raw)))
            return
        }
        if (current != "message") { onActivity(ChatActivity(current, json)); return }
        if (json.has("error") && !json.isNull("error")) throw IOException(errorMessage(raw))
        if (json.opt("delta") is String) { emitContent(json.getString("delta")); return }
        val choices = json.optJSONArray("choices")
        val delta = choices?.optJSONObject(0)?.optJSONObject("delta") ?: json.optJSONObject("delta")
        if (delta != null) {
            delta.optString("content").takeIf(String::isNotEmpty)?.let(::emitContent)
            listOf("reasoning_content", "reasoning", "thinking").forEach { key -> emitText(delta.opt(key), onReasoning) }
            return
        }
        // Non-chat structured server events are surfaced as activities.
        onActivity(ChatActivity("message", json))
    }
    private fun emitContent(raw: String) {
        if (raw.isEmpty()) return
        onRawDelta(raw)
        inlineThink.push(raw)
    }
    private fun errorMessage(raw: String): String {
        val obj = try { JSONObject(raw) } catch (_: Exception) { null }
        return obj?.optString("message")?.takeIf { it.isNotBlank() }
            ?: obj?.optString("error")?.takeIf { it.isNotBlank() } ?: raw
    }
    private fun emitText(value: Any?, sink: (String) -> Unit) {
        when (value) {
            is String -> if (value.isNotEmpty()) sink(value)
            is JSONObject -> value.optString("text").takeIf(String::isNotEmpty)?.let(sink)
            is JSONArray -> for (i in 0 until value.length()) emitText(value.opt(i), sink)
        }
    }
}

/** Native synchronous data client. Network methods run on caller's thread; use Dispatchers.IO. */
class ApiClient(context: Context, initialBaseUrl: String = DEFAULT_BASE_URL, private val onAuthLost: (() -> Unit)? = null) {
    companion object {
        const val DEFAULT_BASE_URL = "https://app.topodrive.top/api/v2"
        private const val PREFS_NAME = "socrates_api_session"
        private val TOKEN_REFRESH_LOCK = Any()
        /* Negative start: elapsedRealtime() counts from boot, and zero would read as a refresh at boot time. */
        @Volatile private var lastFileRefreshRetryAt = -FILE_REFRESH_RETRY_WINDOW_MS
        private const val FILE_REFRESH_RETRY_WINDOW_MS = 60_000L
        private val AUTH_SCOPE_LOCK = Any()
        private val authSessionEpoch = java.util.concurrent.atomic.AtomicLong(0)
        @Volatile private var authGeneration: Long = 0
        private const val TOKEN_KEY = "mobile_token_pair"
        private const val BASE_URL_KEY = "base_url"
    }
    private val appContext = context.applicationContext
    private val connectionPreferences = appContext.getSharedPreferences("socrates_native_settings", 0)
    private val prefs: SharedPreferences by lazy {
        val key = MasterKey.Builder(appContext).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build()
        EncryptedSharedPreferences.create(appContext, PREFS_NAME, key,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM)
    }
    private val streamHttp = OkHttpClient.Builder().connectTimeout(30, TimeUnit.SECONDS).readTimeout(0, TimeUnit.MILLISECONDS).writeTimeout(60, TimeUnit.SECONDS).build()
    private val http = streamHttp.newBuilder().readTimeout(30, TimeUnit.SECONDS).build()
    @Volatile private var activeStream: okhttp3.Call? = null
    private val streamCancelGeneration = AtomicLong(0)
    private fun configuredBaseUrl(initialBaseUrl: String): String {
        /* ADR 0029 — the app only talks to the official backend. A
         * previously persisted custom-server URL is ignored (and cleared
         * below on first write) so credentials can never be replayed
         * against a self-hosted deployment. `initialBaseUrl` remains the
         * test/debug override; production callers pass nothing. */
        connectionPreferences.edit().remove("baseUrl").apply()
        return validateBaseUrl(initialBaseUrl)
    }
    @Volatile var baseUrl: String = configuredBaseUrl(initialBaseUrl)
        set(value) {
            val valid = validateBaseUrl(value)
            if (valid != field) synchronized(this) {
                if (valid != field) { authGeneration++; cancelActiveStream(); prefs.edit().remove(TOKEN_KEY).putString(BASE_URL_KEY, valid).apply(); connectionPreferences.edit().remove("baseUrl").apply(); field = valid }
            }
        }
    val isLoggedIn: Boolean get() = try { tokens().optString("accessToken").isNotBlank() } catch (_: Exception) { false }
    private fun tokens(): JSONObject = try {
        if (prefs.getString(BASE_URL_KEY, baseUrl) != baseUrl) JSONObject()
        else JSONObject(prefs.getString(TOKEN_KEY, "{}") ?: "{}").let { pair ->
            if (pair.has("_server") && pair.optString("_server") != baseUrl) JSONObject() else pair
        }
    } catch (_: Exception) { JSONObject() }
    private fun saveTokens(json: JSONObject, newSession: Boolean = false) = synchronized(AUTH_SCOPE_LOCK) {
        prefs.edit().putString(BASE_URL_KEY, baseUrl).putString(TOKEN_KEY, JSONObject(json.toString()).put("_server", baseUrl).toString()).apply()
        if (newSession) authSessionEpoch.incrementAndGet()
    }
    private fun clearTokens() = synchronized(AUTH_SCOPE_LOCK) { prefs.edit().remove(TOKEN_KEY).apply(); authSessionEpoch.incrementAndGet(); Unit }
    private fun requireTokens(json: JSONObject) {
        if (json.optString("accessToken").isBlank() || json.optString("refreshToken").isBlank()) throw ApiException(502, "服务器返回的登录凭据不完整。")
    }

    private fun validateBaseUrl(input: String): String {
        val normalized = input.trim().trimEnd('/')
        val uri = Uri.parse(normalized)
        val loopback = uri.host?.lowercase() in setOf("localhost", "127.0.0.1", "::1", "10.0.2.2")
        require(uri.userInfo == null && uri.query == null && uri.fragment == null) { "API 地址不能包含帐号、查询参数或片段。" }
        require(uri.host != null && (uri.scheme == "https" || (BuildConfig.DEBUG && uri.scheme == "http" && loopback))) {
            "Backend URL must use HTTPS (debug HTTP is allowed only for loopback)."
        }
        return normalized
    }

    /** Browser handoff is deliberately pinned to production, independent of the configurable API base URL. */
    fun exchangeBrowserLogin(code: String, verifier: String): JSONObject {
        val generation = authGeneration
        val sessionEpoch = authSessionEpoch.get()
        val expectedBase = synchronized(this) { baseUrl.also { if (!BrowserLoginHandoff.productionBase(it)) throw ApiException(400, "浏览器登录仅支持生产服务器；自定义服务器帐号保持不变。") } }
        require(code.matches(Regex("[0-9a-f]{64}")) && verifier.matches(Regex("[A-Za-z0-9_-]{43,128}"))) { "浏览器登录回调无效。" }
        val request = Request.Builder().url("https://app.topodrive.top/api/v2/auth/mobile/browser/exchange")
            .post(JSONObject().put("code", code).put("codeVerifier", verifier).toString().toRequestBody(JSON_MEDIA))
            .header("Content-Type", "application/json").build()
        val exchangeHttp = http.newBuilder().followRedirects(false).followSslRedirects(false).build()
        val result = exchangeHttp.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) throw ApiException(response.code, "浏览器登录交换失败。")
            JSONObject(body)
        }
        synchronized(this) {
            synchronized(AUTH_SCOPE_LOCK) {
                if (generation != authGeneration || sessionEpoch != authSessionEpoch.get() ||
                    baseUrl != expectedBase || !BrowserLoginHandoff.productionBase(baseUrl)) {
                    throw ApiException(409, "服务器连接或登录状态已改变，请重新开始登录。")
                }
                requireTokens(result)
                saveTokens(result, newSession = true)
            }
        }
        // A successful exchange need not include a profile. The normal chat refresh loads it.
        return result.optJSONObject("user") ?: JSONObject()
    }

    /* ADR 0029 — when the account has TOTP enabled the primary endpoints
     * answer {user, mfaRequired, mfaToken} instead of a token pair. The
     * caller inspects mfaRequired and completes via verifyMfa; only a
     * fully authenticated result saves credentials. */
    private fun saveLoginResult(result: JSONObject): JSONObject {
        if (result.optBoolean("mfaRequired")) return result
        requireTokens(result); saveTokens(result, newSession = true)
        return result.optJSONObject("user") ?: JSONObject()
    }
    fun login(email: String, password: String): JSONObject {
        val generation = authGeneration
        val result = jsonRequest("POST", "/auth/mobile/login", JSONObject().put("email", email).put("password", password), authenticated = false)
        synchronized(this) {
            if (generation != authGeneration) throw ApiException(409, "连接或登录状态已改变，请重试。")
            return saveLoginResult(result)
        }
    }
    fun loginWithCode(email: String, code: String): JSONObject {
        val generation = authGeneration
        val result = jsonRequest("POST", "/auth/mobile/login-with-code", JSONObject().put("email", email).put("code", code), authenticated = false)
        synchronized(this) {
            if (generation != authGeneration) throw ApiException(409, "连接或登录状态已改变，请重试。")
            return saveLoginResult(result)
        }
    }
    fun verifyMfa(mfaToken: String, code: String): JSONObject {
        val generation = authGeneration
        val result = jsonRequest("POST", "/auth/mobile/mfa/verify", JSONObject().put("mfaToken", mfaToken).put("code", code), authenticated = false)
        synchronized(this) {
            if (generation != authGeneration) throw ApiException(409, "连接或登录状态已改变，请重试。")
            requireTokens(result); saveTokens(result, newSession = true)
            return result.optJSONObject("user") ?: JSONObject()
        }
    }
    /** Consume the one-time provider-OAuth capability, persist the mobile pair,
     * then load the profile through the normal authenticated endpoint. */
    fun exchangeMobileOAuth(exchangeToken: String): JSONObject {
        require(exchangeToken.matches(Regex("mo\\.[0-9a-f]{64}"))) { "第三方登录返回无效。" }
        val generation = authGeneration
        val result = jsonRequest("POST", "/auth/mobile/oauth/exchange", JSONObject().put("exchangeToken", exchangeToken), authenticated = false)
        synchronized(this) {
            if (generation != authGeneration) throw ApiException(409, "连接或登录状态已改变，请重试。")
            requireTokens(result); saveTokens(result, newSession = true)
        }
        return currentUser()
    }
    fun sendLoginCode(email: String): JSONObject = jsonRequest("POST", "/auth/mobile/send-code", JSONObject().put("email", email), authenticated = false)
    /** Start email registration. The server response shape is constant whether
     * the address is new or taken; the account exists only after email verification. */
    fun register(email: String, password: String): JSONObject =
        jsonRequest("POST", "/auth/mobile/register", JSONObject().put("email", email).put("password", password), authenticated = false)
    fun currentUser(): JSONObject = jsonRequest("GET", "/auth/me").optJSONObject("user") ?: JSONObject()
    fun logout() {
        val captured = synchronized(this) {
            val base = baseUrl; val refresh = tokens().optString("refreshToken")
            authGeneration++; cancelActiveStream(); clearTokens()
            base to refresh
        }
        if (captured.second.isNotBlank()) try {
            val body = JSONObject().put("refreshToken", captured.second).toString().toRequestBody(JSON_MEDIA)
            val request = Request.Builder().url(captured.first + "/auth/mobile/logout").post(body).header("Content-Type", "application/json").build()
            http.newCall(request).execute().close()
        } catch (_: IOException) { /* local logout already completed */ }
    }
    /** Immediately clears local credentials and closes any active stream without making a network request. */
    @Synchronized fun invalidateSession() { authGeneration++; cancelActiveStream(); clearTokens(); onAuthLost?.invoke() }

    fun listSessions(includeArchived: Boolean = true): List<ChatSession> {
        val output = mutableListOf<ChatSession>()
        val seen = mutableSetOf<String>()
        var cursor: String? = null
        do {
            val page = listSessionPage(cursor, includeArchived)
            output += page.sessions
            cursor = page.nextCursor
            if (cursor != null && !seen.add(cursor)) throw IOException("Session pagination cursor did not advance")
        } while (cursor != null)
        return output
    }

    fun listSessionPage(cursor: String? = null, includeArchived: Boolean = false): SessionPage {
        val path = buildString {
            append("/sessions?limit=50&cursorVersion=2")
            if (includeArchived) append("&archived=true")
            if (cursor != null) append("&cursor=").append(encode(cursor))
        }
        val json = jsonRequest("GET", path)
        val rows = json.optJSONArray("sessions") ?: JSONArray()
        return SessionPage(
            (0 until rows.length()).map { parseSession(rows.optJSONObject(it) ?: JSONObject()) },
            json.optString("nextCursor").takeIf { it.isNotBlank() && it != "null" },
        )
    }
    fun getSession(id: String): ChatSession = parseSession(jsonRequest("GET", "/sessions/${encodePath(id)}"))
    fun saveSession(session: ChatSession): ChatSession {
        val messages = JSONArray()
        session.messages.forEach { messages.put(ChatWire.message(it)) }
        val body = session.wire?.let { JSONObject(it.toString()) } ?: JSONObject()
        body.put("id", session.id).put("title", session.title).put("topic", session.topic).put("mode", session.mode).put("phase", session.phase).put("kind", session.kind).put("messages", messages)
        session.createdAt?.let { body.put("createdAt", it) }; session.updatedAt?.let { body.put("updatedAt", it) }
        // The server intentionally returns a scalar summary, not messages/examData/teachingPlan.
        val summary = jsonRequest("POST", "/sessions", body)
        summary.keys().forEach { key -> body.put(key, summary.opt(key)) }
        return parseSession(body)
    }

    fun streamChat(sessionId: String?, messages: List<ChatMessage>, onDelta: (String) -> Unit, onReasoning: (String) -> Unit = {}, onActivity: (ChatActivity) -> Unit = {}, onDone: (Throwable?) -> Unit = {}, context: JSONObject? = null, onRawDelta: (String) -> Unit = {}): ChatStream {
        val wireMessages = JSONArray()
        context?.optString("_systemPrompt")?.takeIf { it.isNotBlank() }?.let {
            wireMessages.put(JSONObject().put("role", "system").put("content", it))
        }
        // Separate current-turn preference from the frozen application/system prefix.
        context?.optString("_connectorContext")?.takeIf { it.isNotBlank() }?.let {
            wireMessages.put(JSONObject().put("role", "system").put("content", it))
        }
        context?.optString("_widgetContext")?.takeIf { it.isNotBlank() }?.let {
            wireMessages.put(JSONObject().put("role", "system").put("content", it))
        }
        messages.takeLast(60).forEach { msg ->
            if (msg.role in setOf("user", "assistant", "system")) wireMessages.put(ChatWire.providerMessage(msg).apply {
                if (msg.reasoning.isNotBlank()) put("reasoning_content", msg.reasoning)
            })
        }
        val ephemeral = context?.optBoolean("ephemeral") == true
        val durableSessionId = sessionId?.takeUnless { ephemeral }
        val payload = JSONObject().put("mode", if (context?.optString("mode") == "tutor") "tutor" else "chat").put("messages", wireMessages).apply {
            if (durableSessionId != null) put("sessionId", durableSessionId)
            put("clientTimeZone", java.time.ZoneId.systemDefault().id)
            SessionActions.addReasoningEffort(this, context?.optString("reasoning_effort")?.takeIf { it.isNotBlank() })
            if (ephemeral) {
                put("ephemeral", true)
            } else {
                listOf("projectId", "assistantId").forEach { key -> (context?.opt(key) as? String)?.takeIf { it.isNotBlank() }?.let { put(key, it) } }
                context?.optJSONObject("clientTurn")?.let { put("clientTurn", JSONObject(it.toString())) }
            }
        }
        val query = durableSessionId?.let { "?sessionId=${encode(it)}" }.orEmpty()
        val request = authorizedRequest("POST", "/chat/stream$query", payload.toString().toRequestBody(JSON_MEDIA)).header("Accept", "text/event-stream").build()
        val handle = ChatStream { cancelStream() }
        val cancelGeneration = streamCancelGeneration.get()
        val clientTurnId = context?.optJSONObject("clientTurn")?.optString("id")?.takeIf(String::isNotBlank)
        var boundTurnId: String? = null
        val visibleEmitted = AtomicInteger(0)
        val reasoningEmitted = AtomicInteger(0)
        val trackedDelta: (String) -> Unit = { delta -> visibleEmitted.addAndGet(delta.length); onDelta(delta) }
        val trackedReasoning: (String) -> Unit = { delta -> reasoningEmitted.addAndGet(delta.length); onReasoning(delta) }
        val trackedActivity: (ChatActivity) -> Unit = { activity ->
            if (activity.event == "turn_bound") {
                boundTurnId = activity.payload.optString("turnId").takeIf(String::isNotBlank)
            }
            onActivity(activity)
        }
        var failure: Throwable? = null
        try {
            var call = streamHttp.newCall(request); activeStream = call
            var response = call.execute()
            if (response.code == 401 && !isAuthEndpoint(request)) {
                response.close()
                if (!refreshTokens(request.header("Authorization")?.removePrefix("Bearer "))) throw ApiException(401, "Session expired")
                call = streamHttp.newCall(request.newBuilder().header("Authorization", "Bearer ${tokens().optString("accessToken")}").build()); activeStream = call
                response = call.execute()
            }
            response.use {
                if (it.code == 401 && !isAuthEndpoint(request)) { invalidateSession(); throw ApiException(401, "Session expired") }
                if (!it.isSuccessful) throw apiException(it.code, it.body?.string().orEmpty())
                val source = it.body?.source() ?: throw IOException("Empty SSE response")
                consumeSse(source, trackedDelta, trackedReasoning, trackedActivity, onRawDelta)
            }
        } catch (error: Throwable) {
            if (!handle.isCancelled && streamCancelGeneration.get() == cancelGeneration) {
                failure = if (durableSessionId != null && (boundTurnId != null || clientTurnId != null)) {
                    try {
                        recoverDurableTurn(boundTurnId, clientTurnId, durableSessionId, visibleEmitted, reasoningEmitted, trackedDelta, onReasoning, onActivity, cancelGeneration)
                        null
                    } catch (recoveryError: Throwable) {
                        android.util.Log.w("SocratesApi", "Durable turn recovery failed", recoveryError)
                        error
                    }
                } else error
            }
        }
        finally { activeStream = null; onDone(failure) }
        return handle
    }
    fun cancelStream() { cancelActiveStream() }
    private fun cancelActiveStream() { streamCancelGeneration.incrementAndGet(); activeStream?.cancel(); activeStream = null }

    /** Explicit Stop is separate from closing the SSE socket: a durable turn keeps running otherwise. */
    fun interruptChatTurn(turnId: String) {
        require(turnId.isNotBlank() && turnId.length <= 200) { "Invalid chat turn id" }
        jsonRequest("POST", "/chat-turns/${encodePath(turnId)}/interrupt", JSONObject())
    }

    /** Interrupt by the idempotency key when Stop happens before the turn_bound frame.
     * Returns false when the server has not materialized the turn yet. */
    fun interruptClientChatTurn(clientTurnId: String, sessionId: String): Boolean {
        require(clientTurnId.isNotBlank() && clientTurnId.length <= 200) { "Invalid client turn id" }
        repeat(30) {
            val turnId = runCatching { findChatTurnId(clientTurnId, sessionId) }.getOrNull()
            if (turnId != null) {
                interruptChatTurn(turnId)
                return true
            }
            Thread.sleep(300)
        }
        return false
    }

    private fun findChatTurnId(clientTurnId: String, sessionId: String): String? {
        val payload = jsonRequest("GET", "/chat-turns?sessionId=${encode(sessionId)}&limit=10")
        val turns = payload.optJSONArray("turns") ?: return null
        for (index in 0 until turns.length()) {
            val turn = turns.optJSONObject(index) ?: continue
            if (turn.optString("clientTurnId") == clientTurnId) return turn.optString("id").takeIf(String::isNotBlank)
        }
        return null
    }

    /** Reattach through the durable-turn snapshot after the live socket drops. The full
     * text is replayed through a fresh inline-think scanner and only the unseen visible
     * suffix is emitted, so private reasoning cannot leak because a network failure split
     * a `<think>` tag. */
    private fun recoverDurableTurn(
        initialTurnId: String?,
        clientTurnId: String?,
        sessionId: String,
        visibleEmitted: AtomicInteger,
        reasoningEmitted: AtomicInteger,
        onDelta: (String) -> Unit,
        onReasoning: (String) -> Unit,
        onActivity: (ChatActivity) -> Unit,
        cancelGeneration: Long,
    ): Boolean {
        var turnId = initialTurnId
        var lastSequence = 0
        var recoveredReasoningLength = 0
        val emittedToolResults = mutableMapOf<String, String>()
        var terminalFailure: String? = null
        repeat(90) {
            if (streamCancelGeneration.get() != cancelGeneration) return true
            try {
                if (turnId == null && clientTurnId != null) turnId = findChatTurnId(clientTurnId, sessionId)
                val currentTurnId = turnId
                if (currentTurnId == null) {
                    Thread.sleep(1000)
                    return@repeat
                }
                val payload = jsonRequest("GET", "/chat-turns/${encodePath(currentTurnId)}")
                val turn = payload.optJSONObject("turn") ?: throw IOException("Invalid chat turn response")
                val events = payload.optJSONArray("events")
                if (events != null) {
                    for (index in 0 until events.length()) {
                        val frame = events.optJSONObject(index) ?: continue
                        val sequence = frame.optInt("sequence", 0)
                        if (sequence <= lastSequence) continue
                        lastSequence = maxOf(lastSequence, sequence)
                        val event = frame.optString("event")
                        if (event in setOf("content", "reasoning", "turn_bound")) continue
                        val data = JSONObject((frame.optJSONObject("data") ?: JSONObject()).toString())
                        if (!data.has("turnId")) data.put("turnId", currentTurnId)
                        if (!data.has("sequence") && sequence > 0) data.put("sequence", sequence)
                        val toolUses = if (event == "tool_use") data.optJSONArray("value") else null
                        if (toolUses != null) {
                            for (toolIndex in 0 until toolUses.length()) {
                                val tool = toolUses.optJSONObject(toolIndex) ?: continue
                                val copy = JSONObject(tool.toString())
                                if (!copy.has("turnId")) copy.put("turnId", currentTurnId)
                                if (!copy.has("sequence") && sequence > 0) copy.put("sequence", sequence)
                                onActivity(ChatActivity(event, copy))
                            }
                        } else if (event.isNotBlank()) onActivity(ChatActivity(event, data))
                    }
                }

                val fullText = turn.optString("fullText").takeIf { it != "null" }.orEmpty()
                if (fullText.isNotEmpty()) {
                    val visible = StringBuilder()
                    val scanner = InlineThinkScanner({ visible.append(it) }, {})
                    scanner.push(fullText)
                    scanner.finish()
                    val already = visibleEmitted.get().coerceAtMost(visible.length)
                    if (visible.length > already) {
                        val suffix = visible.substring(already)
                        onDelta(suffix)
                    }
                }
                val fullReasoning = turn.optString("fullReasoning").takeIf { it != "null" }.orEmpty()
                val reasoningAlready = maxOf(reasoningEmitted.get(), recoveredReasoningLength).coerceAtMost(fullReasoning.length)
                if (fullReasoning.length > reasoningAlready) {
                    recoveredReasoningLength = fullReasoning.length
                    onReasoning(fullReasoning.substring(reasoningAlready))
                }
                turn.optJSONArray("toolCalls")?.let { calls ->
                    for (index in 0 until calls.length()) {
                        val call = calls.optJSONObject(index) ?: continue
                        val result = JSONObject(call.toString())
                        if (!result.has("ok")) result.put("ok", !result.optBoolean("isError"))
                        // A running turn is polled once per second. Only a changed checkpoint is a new
                        // tool result; otherwise the activity strip would repeatedly jump back to
                        // "整理工具结果" even though no new work happened.
                        val resultId = result.optString("id").ifBlank { result.optString("toolCallId") }.ifBlank { "index-$index" }
                        val fingerprint = result.toString()
                        if (emittedToolResults[resultId] != fingerprint) {
                            emittedToolResults[resultId] = fingerprint
                            onActivity(ChatActivity("tool_result", result))
                        }
                    }
                }
                turn.optJSONObject("turnRuntime")?.let { runtime ->
                    onActivity(ChatActivity("turn_runtime_snapshot", JSONObject(runtime.toString())))
                }
                when (turn.optString("status")) {
                    "completed", "interrupted" -> return true
                    "failed" -> terminalFailure = turn.optString("error").ifBlank { "Turn failed" }
                }
            } catch (error: IOException) {
                if (error is ApiException && error.statusCode in 400..499 && error.statusCode !in setOf(408, 409, 429)) throw error
                // Network recovery is expected to cross offline intervals; keep polling until the bounded budget expires.
            }
            terminalFailure?.let { throw IOException(it) }
            Thread.sleep(1000)
        }
        throw IOException("Turn recovery timed out")
    }
    /** Diagnostic questions are local-only in the shared contract; scope encrypted drafts by server and verified account. */
    private fun learningDraftKey(owner: String, sessionId: String): String {
        require(owner.isNotBlank() && sessionId.isNotBlank())
        val digest = java.security.MessageDigest.getInstance("SHA-256").digest("$baseUrl|$owner|$sessionId".toByteArray())
        return "learning-draft:" + digest.joinToString("") { "%02x".format(it) }
    }
    fun saveLearningDraft(owner: String, sessionId: String, data: JSONObject) {
        prefs.edit().putString(learningDraftKey(owner, sessionId), data.toString()).apply()
    }
    fun readLearningDraft(owner: String, sessionId: String): JSONObject? =
        prefs.getString(learningDraftKey(owner, sessionId), null)?.let { runCatching { JSONObject(it) }.getOrNull() }

    /** Read an owned file without exposing tokens in URLs or loading an unbounded response. */
    fun downloadFile(id: String, maxBytes: Int = 8 * 1024 * 1024): ByteArray {
        require(maxBytes in 1..(20 * 1024 * 1024))
        val output = java.io.ByteArrayOutputStream()
        downloadFileTo(id, maxBytes, { output })
        return output.toByteArray()
    }

    /** Authenticated same-server intelligent-media proxy read. Only the fixed image endpoint is accepted;
     * arbitrary URLs from model/server content are never turned into credentialed requests. */
    fun downloadIntelligentUiImage(rawPath: String, maxBytes: Int = 8 * 1024 * 1024): ByteArray {
        require(maxBytes in 1..(8 * 1024 * 1024))
        val path = intelligentUiServerImagePath(rawPath) ?: throw IOException("不支持的智能界面图片地址")
        execute(authorizedRequest("GET", path).header("Accept", "image/*").build()).use { response ->
            if (!response.isSuccessful) throw apiException(response.code, response.body?.string().orEmpty())
            val body = response.body ?: throw IOException("图片内容为空")
            if (body.contentLength() > maxBytes) throw IOException("图片超过大小上限")
            body.byteStream().use { input ->
                val output = java.io.ByteArrayOutputStream(minOf(maxBytes, 32 * 1024))
                val buffer = ByteArray(8192)
                var total = 0
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    total += count
                    require(total <= maxBytes) { "图片超过大小上限" }
                    output.write(buffer, 0, count)
                }
                require(total > 0) { "图片内容为空" }
                return output.toByteArray()
            }
        }
    }

    /** Authenticated backend favicon proxy. The proxy validates and pins the remote
     * origin server-side; Android only ever names a public origin and never follows
     * arbitrary model-supplied image URLs with credentials. */
    fun downloadFavicon(siteUrl: String, maxBytes: Int = 96 * 1024): ByteArray {
        require(maxBytes in 1..(256 * 1024))
        val uri = Uri.parse(siteUrl)
        require(uri.scheme in setOf("http", "https") && !uri.host.isNullOrBlank() && uri.userInfo == null) { "无效的网站地址" }
        val target = url("/favicons").toHttpUrl().newBuilder().addQueryParameter("url", siteUrl).build()
        execute(authorizedRequest("GET", "/favicons").url(target).header("Accept", "image/*").build()).use { response ->
            if (!response.isSuccessful) throw apiException(response.code, response.body?.string().orEmpty())
            val body = response.body ?: throw IOException("网站图标内容为空")
            if (body.contentLength() > maxBytes) throw IOException("网站图标超过大小上限")
            body.byteStream().use { input ->
                val output = java.io.ByteArrayOutputStream(minOf(maxBytes, 16 * 1024))
                val buffer = ByteArray(4096)
                var total = 0
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    total += count
                    require(total <= maxBytes) { "网站图标超过大小上限" }
                    output.write(buffer, 0, count)
                }
                require(total > 0) { "网站图标内容为空" }
                return output.toByteArray()
            }
        }
    }

    /** Originals stream to a user-selected document; previews retain their smaller in-memory ceilings. */
    internal fun downloadFileTo(
        id: String, maxBytes: Int, open: () -> java.io.OutputStream, checkActive: () -> Unit = {},
    ) {
        require(id.matches(Regex("[A-Za-z0-9_-]{1,128}"))) { "无效的文件 ID" }
        require(maxBytes in 1..(25 * 1024 * 1024))
        /* The raw route answers 404 — not 401 — for an expired access token
           (optionalAuth treats it as anonymous), so the shared execute() never
           refreshes. Retry once with a current token; the refresh itself is
           time-bounded because a genuinely missing file must not burn the
           sign-in rate-limit quota, while a plain retry stays cheap and
           still succeeds once any recent refresh renewed the token. */
        var request = authorizedRequest("GET", "/files/$id/raw").build()
        var response = execute(request)
        if (response.code == 404) {
            val observed = request.header("Authorization")?.removePrefix("Bearer ")
            response.close()
            val now = android.os.SystemClock.elapsedRealtime()
            synchronized(TOKEN_REFRESH_LOCK) {
                if (now - lastFileRefreshRetryAt >= FILE_REFRESH_RETRY_WINDOW_MS) {
                    lastFileRefreshRetryAt = now
                    refreshTokens(observed)
                }
            }
            request = authorizedRequest("GET", "/files/$id/raw").build()
            response = execute(request)
        }
        response.use { response ->
            if (!response.isSuccessful) throw apiException(response.code, response.body?.string().orEmpty())
            val body = response.body ?: throw IOException("文件内容为空")
            require(body.contentLength() <= maxBytes) { "文件超过本次读取上限（$maxBytes 字节）" }
            checkActive()
            open().use { output ->
                val input = body.byteStream()
                val buffer = ByteArray(8192)
                var total = 0
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    checkActive()
                    total += count
                    require(total <= maxBytes) { "文件超过本次读取上限（$maxBytes 字节）" }
                    output.write(buffer, 0, count)
                }
                output.flush()
            }
        }
    }

    fun uploadFile(file: File, sessionId: String? = null, mimeType: String = "application/octet-stream", displayName: String = file.name): UploadedFile {
        require(file.isFile) { "File does not exist: ${file.path}" }
        val safeName = displayName.replace(Regex("[\\\\/\\p{Cc}\\p{Cf}]"), "_").trim().takeUnless { it.isBlank() || it == "." || it == ".." } ?: "upload"
        val multipart = MultipartBody.Builder().setType(MultipartBody.FORM).addFormDataPart("file", safeName, file.asRequestBody(mimeType.toMediaType())).apply { sessionId?.let { addFormDataPart("sessionId", it) } }.build()
        val json = parseJson(execute(authorizedRequest("POST", "/files", multipart).build())); val f = json.optJSONObject("file") ?: json
        return UploadedFile(f.optString("id"), f.optString("name", safeName), f.optString("mimeType", mimeType), f.optLong("size", file.length()))
    }
    fun extractFile(file: File, mimeType: String = "application/octet-stream"): JSONObject {
        require(file.isFile) { "File does not exist: ${file.path}" }
        val multipart = MultipartBody.Builder().setType(MultipartBody.FORM).addFormDataPart("file", file.name, file.asRequestBody(mimeType.toMediaType())).build()
        return parseJson(execute(authorizedRequest("POST", "/files/extract", multipart).build()))
    }
    /** Read a server resource using a non-empty relative path (absolute URLs and traversal are rejected). */
    fun readResource(path: String): JSONObject {
        return requestResource("GET", path)
    }
    /** Dedicated bounded, read-only artifact routes; never accepts a URL from server content. */
    fun readArtifactResource(id: String, versions: Boolean = false): JSONObject {
        ArtifactReaderPolicy.requireId(id)
        val path = "/artifacts/$id" + if (versions) "/versions" else ""
        return readScopedResource(path, ::readArtifactJson)
    }
    /** Explicit snapshot GET only: no SSE subscription, execution, retry or approval endpoints. */
    fun readAgentRunResource(id: String): JSONObject {
        AgentRunReaderPolicy.requireId(id)
        return readScopedResource("/agent-runs/$id", ::readAgentRunJson)
    }
    private fun readScopedResource(path: String, decode: (okhttp3.Response) -> JSONObject): JSONObject {
        val epoch: Long
        val generation: Long
        val server: String
        var request: Request
        synchronized(AUTH_SCOPE_LOCK) {
            epoch = authSessionEpoch.get(); generation = authGeneration; server = baseUrl
            request = authorizedRequest("GET", path).build()
        }
        val isCurrent = { authSessionEpoch.get() == epoch && authGeneration == generation && baseUrl == server }
        return readScopedJson(
            isCurrent = isCurrent,
            // Requests carry a captured token; never rebuild with a different login's credentials.
            send = { http.newCall(request).execute() },
            refresh = {
                val refreshed = refreshTokens(request.header("Authorization")?.removePrefix("Bearer "), isCurrent)
                synchronized(AUTH_SCOPE_LOCK) {
                    if (refreshed && isCurrent()) { request = authorizedRequest("GET", path).build(); true } else false
                }
            },
            invalidate = {
                val invalidated = synchronized(AUTH_SCOPE_LOCK) {
                    if (!isCurrent()) false else {
                        authGeneration++; cancelActiveStream(); clearTokens(); true
                    }
                }
                if (invalidated) onAuthLost?.invoke()
            },
            decode = decode,
        )
    }
    /** Same-origin API operations shared by native feature modules. Never accepts absolute URLs. */
    fun requestResource(method: String, path: String, body: JSONObject? = null, authenticated: Boolean = true): JSONObject {
        val clean = path.trim()
        require(clean.isNotBlank() && !clean.startsWith("/") && !clean.contains(":") && !clean.contains('\\') && !clean.contains('#') && !clean.contains('%') && clean.substringBefore('?').split('/').none { it == ".." || it == "." || it.isBlank() }) { "Resource path must be relative" }
        require(method in setOf("GET", "POST", "PUT", "PATCH", "DELETE")) { "Unsupported HTTP method" }
        val payload = if (method in setOf("POST", "PUT", "PATCH")) body ?: JSONObject() else body
        return jsonRequest(method, "/$clean", payload, authenticated)
    }
    /** Encode values separately from a validated same-origin resource path. */
    fun requestResourceQuery(method: String, path: String, query: Map<String, String>, body: JSONObject? = null): JSONObject {
        require(path.matches(Regex("[A-Za-z0-9_/-]+")) && path.split('/').all { it.isNotBlank() }) { "Resource path must be relative" }
        require(method in setOf("GET", "POST", "PUT", "PATCH", "DELETE"))
        val target = url("/$path").toHttpUrl().newBuilder().apply { query.forEach { (key, value) -> addQueryParameter(key, value) } }.build()
        val payload = if (method in setOf("POST", "PUT", "PATCH")) body ?: JSONObject() else body
        return parseJson(execute(authorizedRequest(method, "/$path", payload?.toString()?.toRequestBody(JSON_MEDIA)).url(target).build()))
    }
    private fun jsonRequest(method: String, path: String, body: JSONObject? = null, authenticated: Boolean = true): JSONObject {
        val request: Request = if (authenticated) authorizedRequest(method, path, body?.toString()?.toRequestBody(JSON_MEDIA)).build()
            else Request.Builder().url(url(path)).method(method, body?.toString()?.toRequestBody(JSON_MEDIA)).header("Accept", "application/json").apply { if (body != null) header("Content-Type", "application/json") }.build()
        return parseJson(execute(request))
    }
    private fun authorizedRequest(method: String, path: String, body: RequestBody? = null): Request.Builder = Request.Builder().url(url(path)).method(method, body).header("Accept", "application/json").apply {
        val access = tokens().optString("accessToken"); if (access.isNotBlank()) header("Authorization", "Bearer $access")
        if (body != null && body.contentType()?.subtype != "form-data") header("Content-Type", "application/json")
    }
    private fun isAuthEndpoint(request: Request): Boolean {
        val path = request.url.encodedPath
        return path.contains("/auth/mobile/") || listOf("send-code", "register", "forgot-password", "reset-password", "resend-verification", "password").any { path.endsWith("/auth/$it") }
    }
    private fun execute(request: Request): okhttp3.Response {
        val first = http.newCall(request).execute()
        if (first.code != 401 || isAuthEndpoint(request)) return first
        first.close()
        val oldAccess = request.header("Authorization")?.removePrefix("Bearer ")
        if (!refreshTokens(oldAccess)) throw ApiException(401, "Session expired")
        val retry = request.newBuilder().header("Authorization", "Bearer ${tokens().optString("accessToken")}").build()
        val response = http.newCall(retry).execute()
        if (response.code == 401 && !isAuthEndpoint(retry)) { response.close(); invalidateSession(); throw ApiException(401, "Session expired") }
        return response
    }
    /** One refresh request at a time. Only definitive 401/403 invalidates credentials; transient failures preserve them. */
    private fun refreshTokens(observedAccess: String? = null, isCurrentScope: (() -> Boolean)? = null): Boolean {
      synchronized(TOKEN_REFRESH_LOCK) {
        if (isCurrentScope?.invoke() == false) return false
        val generation = authGeneration
        val sessionEpoch = authSessionEpoch.get()
        val refreshBase = baseUrl
        val current = tokens(); val access = current.optString("accessToken")
        if (!observedAccess.isNullOrBlank() && access.isNotBlank() && access != observedAccess) return true
        val refresh = current.optString("refreshToken"); if (refresh.isBlank()) return false
        val body = JSONObject().put("refreshToken", refresh).toString().toRequestBody(JSON_MEDIA)
        val req = Request.Builder().url(refreshBase + "/auth/mobile/refresh").post(body).header("Content-Type", "application/json").build()
        return http.newCall(req).execute().use { response ->
            // Only credential writes are locked; account UI does not wait on network IO.
            val result = if (response.isSuccessful) parseJson(response) else null
            val errorText = if (!response.isSuccessful && response.code !in setOf(401, 403)) response.body?.string().orEmpty() else ""
            synchronized(AUTH_SCOPE_LOCK) {
                if (generation != authGeneration || sessionEpoch != authSessionEpoch.get() || refreshBase != baseUrl || isCurrentScope?.invoke() == false) false
                else if (response.code == 401 || response.code == 403) { clearTokens(); authGeneration++; onAuthLost?.invoke(); false }
                else if (!response.isSuccessful) throw apiException(response.code, errorText)
                else { requireTokens(result!!); saveTokens(result); true }
            }
        }
    }
    }
    private fun parseJson(response: okhttp3.Response): JSONObject {
        response.use { val text = it.body?.string().orEmpty(); if (!it.isSuccessful) throw apiException(it.code, text); if (text.isBlank()) return JSONObject()
            return try { JSONObject(text) } catch (_: Exception) { throw ApiException(it.code, "Invalid JSON response", text) } }
    }
    private fun apiException(status: Int, text: String): ApiException {
        val message = try { JSONObject(text).optString("message").ifBlank { JSONObject(text).optString("error") } } catch (_: Exception) { "" }
        return ApiException(status, message.ifBlank { "HTTP $status" }, text)
    }
    private fun intelligentUiServerImagePath(raw: String): String? {
        val value = raw.trim()
        if (value.isEmpty() || value.length > 2048 || value.any { it.isISOControl() || it.isWhitespace() }) return null
        return when {
            value.startsWith("/api/v2/intelligent-ui/image?") -> value.removePrefix("/api/v2")
            value.startsWith("/api/intelligent-ui/image?") -> value.removePrefix("/api")
            else -> null
        }
    }

    private fun url(path: String) = baseUrl + if (path.startsWith('/')) path else "/$path"
    private fun consumeSse(source: BufferedSource, onDelta: (String) -> Unit, onReasoning: (String) -> Unit, onActivity: (ChatActivity) -> Unit, onRawDelta: (String) -> Unit) {
        val decoder = SseDecoder(onDelta, onReasoning, onActivity, onRawDelta)
        while (!decoder.done && !source.exhausted()) decoder.acceptLine(source.readUtf8Line() ?: break)
        decoder.finish()
        if (!decoder.done) throw IOException("回复连接提前断开，已保留收到的内容。")
    }
    private fun parseSession(json: JSONObject): ChatSession {
        val array = json.optJSONArray("messages") ?: JSONArray()
        val messages = (0 until array.length()).map { i -> ChatWire.hydrateMessage(array.optJSONObject(i) ?: JSONObject()) }
        return ChatSession(id = json.optString("id"), title = json.optString("title"), topic = json.optString("topic"), mode = json.optString("mode", "chat"), phase = json.optString("phase", "chat"), kind = json.optString("kind", "chat"), messages = messages, createdAt = json.optString("createdAt").takeIf { it.isNotBlank() && it != "null" }, updatedAt = json.optString("updatedAt").takeIf { it.isNotBlank() && it != "null" }, wire = JSONObject(json.toString()), persisted = true)
    }
    private fun encode(value: String) = URLEncoder.encode(value, "UTF-8")
    private fun encodePath(value: String) = Uri.encode(value)
    private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()
}
