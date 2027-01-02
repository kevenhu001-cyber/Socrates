package com.socrates.android.ui

import android.app.Application
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.socrates.android.data.*
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import org.json.JSONObject
import org.json.JSONArray
import java.io.ByteArrayOutputStream
import java.io.File
import java.security.MessageDigest
import java.time.Instant
import java.util.UUID

private const val MAX_ATTACHMENT = 20 * 1024 * 1024

data class ResourceRow(val id: String, val title: String, val detail: String)
data class ChatUiState(
    val sessions: List<ChatSession> = emptyList(), val current: ChatSession? = null,
    val messages: List<ChatMessage> = emptyList(), val streaming: Boolean = false,
    val busy: Boolean = false, val authBusy: Boolean = false, val loggedIn: Boolean = false,
    val showAuth: Boolean = false, val error: String? = null, val sheetError: String? = null,
    val sheetMessage: String? = null, val authMfaRequired: Boolean = false,
    val baseUrl: String = ApiClient.DEFAULT_BASE_URL, val accountName: String = "登录", val accountId: String = "",
    val activity: String = "", val attachments: List<PendingAttachment> = emptyList(),
    val resources: List<ResourceRow> = emptyList(), val resourceLoading: Boolean = false,
    val resourceError: String? = null,
    val reasoningEffort: String = "medium",
    val composerDirective: String? = null,
    val incognito: Boolean = false,
    val feedbackRatings: Map<String, String> = emptyMap(),
    val tagsSaving: Boolean = false, val tagsError: String? = null,
    val composerDraft: ComposerDraft = ComposerDraft(),
    val searchJump: SearchJump? = null,
    val searchOpening: Boolean = false,
    val openingSession: String? = null,
    val freshUserMessageId: String? = null,
    val queuedMessages: List<QueuedChatMessage> = emptyList(),
    val queuedMessagesPaused: Boolean = false,
    val editingQueuedMessageId: String? = null,
)

data class SearchJump(val messageId: String, val key: String = UUID.randomUUID().toString())

internal fun composerDraftConversation(ui: ChatUiState): String {
    val current = ui.current
    return when {
        current == null -> "home"
        !current.persisted && current.wire?.optString("projectId")?.isNotBlank() == true -> "project:" + current.wire.optString("projectId")
        !current.persisted && current.wire?.optString("assistantId")?.isNotBlank() == true -> "assistant:" + current.wire.optString("assistantId")
        !current.persisted -> "home"
        else -> "session:" + current.id
    }
}

internal fun composerDraftAccount(ui: ChatUiState): String? =
    if (ui.loggedIn) ui.accountId.takeIf { it.isNotBlank() }?.let { "id:$it" } else "guest"

internal fun userFacingError(error: Throwable, fallback: String = "操作失败，请重试。"): String {
    val chain = generateSequence(error) { it.cause }.take(6).toList()
    val messages = chain.mapNotNull { it.message }.joinToString(" ")
    return when {
        chain.any { it is java.net.UnknownHostException } || messages.contains("Unable to resolve host", ignoreCase = true) ->
            "无法解析服务器地址。请检查网络或服务器地址后重试。"
        chain.any { it is java.net.ConnectException } || messages.contains("Failed to connect", ignoreCase = true) ->
            "无法连接服务器。请检查网络或服务器地址后重试。"
        chain.any { it is java.net.SocketTimeoutException } || messages.contains("timeout", ignoreCase = true) ->
            "连接服务器超时。请检查网络后重试。"
        chain.any { it is javax.net.ssl.SSLException } ->
            "无法建立安全连接。请检查服务器证书或网络后重试。"
        messages.contains("CLEARTEXT communication", ignoreCase = true) ->
            "服务器使用了未加密连接。请检查服务器地址或改用 HTTPS。"
        else -> error.message?.takeIf { it.isNotBlank() } ?: fallback
    }
}

internal fun turnActivityLabel(event: ChatActivity): String? {
    fun toolLabel(name: String): String = when (name) {
        "read_attachment" -> "正在读取附件"
        "web_search", "search_web" -> "正在搜索网络"
        "browse", "browser" -> "正在浏览网页"
        "code_interpreter" -> "正在运行代码"
        else -> if (name.isBlank()) "正在使用工具" else "正在使用 ${name.replace('_', ' ')}"
    }
    val payload = event.payload
    return when (event.event) {
        "turn_activity" -> when (payload.optString("type")) {
            "thinking" -> "正在思考"
            "tool" -> toolLabel(payload.optString("toolName"))
            "synthesizing" -> "正在整理回复"
            "public_reasoning_summary" -> payload.optString("text").takeIf(String::isNotBlank)?.take(180) ?: "正在总结思考"
            "done" -> "完成"
            else -> null
        }
        "tool_use" -> toolLabel(payload.optString("name").ifBlank { payload.optString("toolName") })
        "tool_progress" -> payload.optString("summary").ifBlank { payload.optString("message") }.takeIf(String::isNotBlank)?.take(180)
        "tool_result" -> "正在整理工具结果"
        "public_reasoning_summary" -> payload.optString("text").takeIf(String::isNotBlank)?.take(180) ?: "正在总结思考"
        "turn_summary" -> payload.optString("summary").takeIf(String::isNotBlank)?.take(180) ?: "正在整理回复"
        else -> null
    }
}

class ChatViewModel(application: Application) : AndroidViewModel(application) {
    private val preferences = application.getSharedPreferences("socrates_native_settings", 0)
    private val _state = MutableStateFlow(ChatUiState(
        reasoningEffort = storedReasoningEffort(),
        composerDirective = storedComposerDirective(),
    ))
    val state = _state.asStateFlow()
    private val api: ApiClient = ApiClient(application) {
        turnEpoch++; loadEpoch++; accountEpoch++
        globalSearch.clear()
        AndroidWidgetContext.clear()
        transcriptExport.clear()
        voicePreferences.clear()
        _state.update { before -> ChatUiState(baseUrl = before.baseUrl, showAuth = true,
            reasoningEffort = before.reasoningEffort, composerDirective = before.composerDirective,
            error = "登录已过期，请重新登录。") }
    }
    val globalSearch: GlobalSearchController = GlobalSearchController(viewModelScope) { query, scope ->
        withContext(Dispatchers.IO) {
            GlobalSearchRepository { method, path, body -> api.requestResource(method, path, body) }.search(query, scope)
        }
    }
    private val voicePreferencesRepository = VoicePreferencesRepository { method, path, body -> api.requestResource(method, path, body) }
    val voicePreferences = VoicePreferencesController(viewModelScope,
        loadPreference = { withContext(Dispatchers.IO) { voicePreferencesRepository.load() } },
        savePreference = { language -> withContext(Dispatchers.IO) { voicePreferencesRepository.save(language) } },
        onAuthLost = { _state.update { before -> ChatUiState(baseUrl = before.baseUrl, showAuth = true,
            reasoningEffort = before.reasoningEffort, composerDirective = before.composerDirective) } })
    val transcriptExport = TranscriptExportController(viewModelScope)
    fun openTranscriptExport() {
        val current = _state.value
        if (current.streaming || current.busy || current.messages.isEmpty()) return
        if (!transcriptExport.open(current.current?.title.orEmpty(), current.messages))
            error("请先完成或取消已有的文件选择，再重新导出。")
    }
    private var turnJob: Job? = null
    private var ordinaryOpenJob: Job? = null
    private var searchOpenJob: Job? = null
    private var searchOpenEpoch: Long? = null
    @Volatile private var turnEpoch = 0L
    @Volatile private var loadEpoch = 0L
    @Volatile private var stopped = false
    @Volatile private var activeServerTurnId: String? = null
    @Volatile private var activeClientTurnId: String? = null
    @Volatile private var activeTurnSessionId: String? = null
    @Volatile private var accountEpoch = 0L
    init {
        _state.update { restoreComposerDraft(it.copy(baseUrl = api.baseUrl, loggedIn = api.isLoggedIn)) }
        if (api.isLoggedIn) { voicePreferences.load(); refresh() }
    }
    fun error(message: String) { _state.update { it.copy(error = message) } }
    fun clearError() { _state.update { it.copy(error = null) } }
    private var browserState: String? = null
    private var canRestoreBrowserLogin = true
    private var pendingMfaToken: String? = null
    private var oauthInFlight = false
    private var oauthCancelJob: Job? = null

    fun showAuth(show: Boolean) {
        if (!show) {
            if (_state.value.authBusy) return
            clearLoginAttempt()
        }
        _state.update {
            it.copy(
                showAuth = show,
                sheetError = null,
                sheetMessage = if (show) it.sheetMessage else null,
                authMfaRequired = if (show) it.authMfaRequired else false,
            )
        }
    }

    fun clearLoginAttempt() {
        // Reject late legacy App Link returns immediately, before encrypted-store cleanup runs.
        canRestoreBrowserLogin = false
        val pending = browserState
        browserState = null
        pendingMfaToken = null
        oauthInFlight = false
        oauthCancelJob?.cancel()
        markOAuthPending(false)
        if (pending != null) viewModelScope.launch(Dispatchers.IO) { BrowserLogin.clear(getApplication(), pending) }
        _state.update { it.copy(sheetError = null, sheetMessage = null, authMfaRequired = false) }
    }

    private fun authFailure(error: Throwable, fallback: String): String {
        val raw = userFacingError(error, fallback)
        return when {
            raw.contains("Invalid email or password", ignoreCase = true) -> "邮箱或密码不正确。"
            raw.contains("Invalid or expired code", ignoreCase = true) -> "验证码无效或已过期。"
            raw.contains("Invalid authentication code", ignoreCase = true) -> "两步验证码不正确。"
            raw.contains("Please verify your email", ignoreCase = true) || raw == "UNVERIFIED" ->
                "请先完成邮箱验证，再登录。"
            raw.contains("Invalid OAuth exchange token", ignoreCase = true) -> "第三方登录返回无效，请重新尝试。"
            raw.contains("OAuth exchange token expired", ignoreCase = true) -> "第三方登录已过期，请重新尝试。"
            else -> raw
        }
    }

    private fun beginAuthAttempt(action: suspend () -> Unit) {
        val before = _state.value
        if (!before.showAuth || before.authBusy || before.loggedIn) return
        _state.update { it.copy(authBusy = true, sheetError = null, sheetMessage = null) }
        viewModelScope.launch {
            try {
                action()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                _state.update { it.copy(authBusy = false, sheetError = authFailure(error, "登录失败，请重试。")) }
            }
        }
    }

    private fun completePrimaryMobileAuth(result: JSONObject) {
        if (result.optBoolean("mfaRequired")) {
            val token = result.optString("mfaToken")
            if (token.isBlank()) {
                _state.update { it.copy(authBusy = false, sheetError = "服务器返回的两步验证状态不完整。") }
                return
            }
            pendingMfaToken = token
            _state.update { it.copy(authBusy = false, authMfaRequired = true, sheetMessage = "请输入身份验证器中的 6 位验证码。") }
        } else {
            pendingMfaToken = null
            authenticated(result)
        }
    }

    fun loginWithPassword(email: String, password: String) {
        if (!AuthValidation.validEmail(email) || password.isBlank()) {
            _state.update { it.copy(sheetError = "请输入有效邮箱和密码。") }
            return
        }
        pendingMfaToken = null
        beginAuthAttempt {
            val result = withContext(Dispatchers.IO) { api.login(email.trim(), password) }
            completePrimaryMobileAuth(result)
        }
    }

    fun sendLoginCode(email: String) {
        if (!AuthValidation.validEmail(email)) {
            _state.update { it.copy(sheetError = "请先输入有效邮箱。") }
            return
        }
        beginAuthAttempt {
            withContext(Dispatchers.IO) { api.sendLoginCode(email.trim()) }
            _state.update { it.copy(authBusy = false, sheetMessage = "验证码已发送；请查看邮箱。", sheetError = null) }
        }
    }

    fun register(email: String, password: String) {
        if (!AuthValidation.validEmail(email) || !AuthValidation.validPassword(password)) {
            _state.update { it.copy(sheetError = "请输入有效邮箱和 8–64 位密码。") }
            return
        }
        beginAuthAttempt {
            withContext(Dispatchers.IO) { api.register(email.trim(), password) }
            _state.update {
                it.copy(
                    authBusy = false,
                    sheetError = null,
                    sheetMessage = "如果该邮箱可以注册，验证邮件已发送。请先到邮箱完成验证，再回来登录。",
                )
            }
        }
    }

    fun loginWithEmailCode(email: String, code: String) {
        if (!AuthValidation.validEmail(email) || !AuthValidation.validCode(code)) {
            _state.update { it.copy(sheetError = "请输入有效邮箱和 8 位验证码。") }
            return
        }
        pendingMfaToken = null
        beginAuthAttempt {
            val result = withContext(Dispatchers.IO) { api.loginWithCode(email.trim(), code.trim().uppercase()) }
            completePrimaryMobileAuth(result)
        }
    }

    fun verifyMfa(code: String) {
        val token = pendingMfaToken
        if (token.isNullOrBlank() || !AuthValidation.validMfaCode(code)) {
            _state.update { it.copy(sheetError = "请输入身份验证器的 6 位验证码，或一次性恢复码。") }
            return
        }
        beginAuthAttempt {
            val user = withContext(Dispatchers.IO) { api.verifyMfa(token, code.trim().uppercase()) }
            pendingMfaToken = null
            authenticated(user)
        }
    }

    /* A custom-scheme callback is only meaningful while this app actually
     * started a provider flow. The pending marker is persisted so a process
     * death inside the browser does not strand the user, and expires so a
     * never-finished attempt cannot hold the door open indefinitely. */
    private fun markOAuthPending(pending: Boolean, nonce: String? = null) {
        preferences.edit().apply {
            if (pending) {
                putLong("oauthPendingSince", System.currentTimeMillis())
                if (nonce != null) putString("oauthPendingNonce", nonce)
            } else {
                remove("oauthPendingSince")
                remove("oauthPendingNonce")
            }
        }.apply()
    }
    private fun pendingOAuthNonce(): String? =
        if (oauthAttemptPending()) preferences.getString("oauthPendingNonce", null) else null
    private fun oauthAttemptPending(): Boolean {
        val since = preferences.getLong("oauthPendingSince", 0L)
        val valid = since > 0L && System.currentTimeMillis() - since < 10 * 60 * 1000L
        if (since > 0L && !valid) preferences.edit().remove("oauthPendingSince").apply()
        return valid
    }

    fun startMobileOAuth(provider: String, launchTab: (Intent) -> Unit) {
        val before = _state.value
        if (!before.showAuth || before.authBusy || before.loggedIn || oauthInFlight) return
        _state.update { it.copy(authBusy = true, sheetError = null, sheetMessage = null) }
        viewModelScope.launch {
            try {
                val nonce = ByteArray(16).also(java.security.SecureRandom()::nextBytes)
                    .joinToString("") { "%02x".format(it) }
                val tab = withContext(Dispatchers.IO) { MobileOAuthLogin.customTab(getApplication(), provider, nonce) }
                if (tab == null) {
                    _state.update { it.copy(authBusy = false, sheetError = "没有可用的浏览器标签页。请启用支持 Custom Tabs 的浏览器后重试。") }
                    return@launch
                }
                oauthInFlight = true
                markOAuthPending(true, nonce)
                launchTab(tab)
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                _state.update { it.copy(authBusy = false, sheetError = "无法打开第三方登录页，请重试。") }
            }
        }
    }

    fun browserTabClosed() {
        // A tab result is not authentication. It can precede the callback in onNewIntent;
        // success clears this flag before the sheet closes.
        if (oauthInFlight) {
            /* The Custom Tab result can precede the provider callback in
             * onNewIntent when the redirect itself closes the tab. Give the
             * callback a short grace window before treating this as a user
             * cancellation, otherwise a successful sign-in would be discarded. */
            oauthCancelJob?.cancel()
            oauthCancelJob = viewModelScope.launch {
                delay(2_500)
                if (oauthInFlight) {
                    oauthInFlight = false
                    markOAuthPending(false)
                    _state.update { it.copy(authBusy = false, sheetError = "第三方登录未完成。请重新选择登录方式。") }
                }
            }
        } else if (browserState != null) _state.update {
            it.copy(authBusy = false, sheetError = "登录未完成。请重新发起登录。")
        }
    }

    fun finishMobileOAuth(uri: Uri?) {
        if (!MobileOAuthLogin.isCallback(uri) || _state.value.loggedIn) return
        // Never consume an exchange token the app did not ask for: an external
        // caller could otherwise sign the victim into an attacker-controlled account.
        if (!oauthInFlight && !oauthAttemptPending()) return
        /* The server echoes back the per-attempt nonce inside the HMAC-signed
         * provider state. A callback without the exact match is not ours —
         * treating it as noise closes the account-swap window for good. */
        val callbackNonce = MobileOAuthLogin.nonce(uri)
        if (callbackNonce == null || callbackNonce != pendingOAuthNonce()) return
        oauthCancelJob?.cancel()
        markOAuthPending(false)
        val providerError = MobileOAuthLogin.error(uri)
        val token = MobileOAuthLogin.exchangeToken(uri)
        if (providerError != null || token == null) {
            oauthInFlight = false
            _state.update {
                it.copy(
                    showAuth = true,
                    authBusy = false,
                    sheetError = if (providerError == "access_denied") "已取消第三方登录。" else "第三方登录未完成，请重新尝试。",
                )
            }
            return
        }
        oauthInFlight = false
        _state.update { it.copy(showAuth = true, authBusy = true, sheetError = null, sheetMessage = null) }
        viewModelScope.launch {
            try {
                val user = withContext(Dispatchers.IO) { api.exchangeMobileOAuth(token) }
                authenticated(user)
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                _state.update { it.copy(authBusy = false, sheetError = authFailure(error, "未能完成第三方登录，请重新尝试。")) }
            }
        }
    }

    /* Legacy verified-HTTPS handoff support is retained only so a return already
     * in flight from an older installed build cannot strand the user. New login
     * sheets no longer start this flow. */
    fun finishBrowserLogin(uri: Uri?) {
        val before = _state.value
        if (before.loggedIn) return
        val pending = browserState
        if (pending == null) {
            if (before.authBusy || !canRestoreBrowserLogin) return
        } else if (!BrowserLogin.targetsRequest(uri, pending)) return
        canRestoreBrowserLogin = false
        browserState = null
        _state.update { it.copy(showAuth = true, authBusy = true, sheetError = null) }
        viewModelScope.launch {
            try {
                val accepted = withContext(Dispatchers.IO) { BrowserLogin.consume(getApplication(), uri) }
                if (accepted == null) {
                    _state.update { it.copy(authBusy = false, sheetError = "登录链接无效或已过期，请重新登录。") }
                    return@launch
                }
                val user = withContext(Dispatchers.IO) { api.exchangeBrowserLogin(accepted.code, accepted.verifier) }
                authenticated(user)
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                _state.update { it.copy(authBusy = false, sheetError = "未能完成登录，请重新尝试。") }
            }
        }
    }

    /** Called only after the shared ApiClient has persisted a successful token pair. */
    fun authenticated(user: JSONObject) {
        stop(); turnJob?.cancel(); turnEpoch++; accountEpoch++; loadEpoch++
        globalSearch.clear()
        AndroidWidgetContext.clear()
        transcriptExport.clear()
        voicePreferences.clear()
        _state.update { before ->
            val guestText = before.composerDraft.currentText.takeIf {
                !before.loggedIn && before.current == null && before.attachments.isEmpty() && before.messages.isEmpty()
            }.orEmpty()
            restoreComposerDraft(ChatUiState(
                baseUrl = api.baseUrl,
                loggedIn = true,
                composerDraft = ComposerDraft(guestText),
                accountName = user.optString("displayName").takeIf { n -> n.isNotBlank() && n != "null" }
                    ?: user.optString("email").substringBefore('@').ifBlank { "我的帐号" },
                accountId = user.optString("id").takeIf { it.isNotBlank() && it != "null" } ?: "",
                reasoningEffort = before.reasoningEffort,
                composerDirective = before.composerDirective,
                incognito = before.incognito,
            ))
        }
        voicePreferences.load()
        refresh()
    }
    private fun storedReasoningEffort(): String =
        SessionActions.reasoningEffort(preferences.getString("reasoningEffort", "medium") ?: "medium")
    private fun storedComposerDirective(): String? =
        preferences.getString("composerDirective", null)?.let { stored ->
            ChatModePresets.forDirective(stored)?.instruction
        }
    fun setReasoningEffort(value: String) {
        val normalized = SessionActions.reasoningEffort(value)
        preferences.edit().putString("reasoningEffort", normalized).apply()
        _state.update { it.copy(reasoningEffort = normalized) }
    }
    fun setComposerDirective(directive: String?) {
        val normalized = ChatModePresets.forDirective(directive)?.instruction
        preferences.edit().apply {
            if (normalized == null) remove("composerDirective") else putString("composerDirective", normalized)
        }.apply()
        _state.update { it.copy(composerDirective = normalized) }
    }
    internal fun toggleComposerMode(preset: ChatModePreset) {
        setComposerDirective(if (_state.value.composerDirective == preset.instruction) null else preset.instruction)
    }

    fun toggleIncognito(): Boolean {
        val before = _state.value
        if (before.streaming || before.busy || before.openingSession != null || before.searchOpening) {
            error("请先完成当前操作或停止回复，再切换隐秘聊天。")
            return false
        }
        val target = !before.incognito
        if (target && before.attachments.isNotEmpty()) {
            error("请先发送或移除附件，再开启隐秘聊天。")
            return false
        }
        loadEpoch++
        _state.update { ui ->
            var next = ui.copy(
                incognito = target,
                current = null,
                messages = emptyList(),
                attachments = emptyList(),
                activity = "",
                composerDraft = ComposerDraft(focusInitial = false),
                searchJump = null,
                openingSession = null,
                freshUserMessageId = null,
                queuedMessages = emptyList(),
                queuedMessagesPaused = false,
                editingQueuedMessageId = null,
            )
            if (target) {
                val preset = ChatModePresets.forDirective(next.composerDirective)
                if (preset?.ephemeral == false) {
                    preferences.edit().remove("composerDirective").apply()
                    next = next.copy(composerDirective = null)
                }
                next
            } else restoreComposerDraft(next)
        }
        return true
    }
    fun clearTagsError() { _state.update { it.copy(tagsError = null) } }
    fun saveSessionTags(session: ChatSession, tags: List<String>, onSaved: () -> Unit) {
        val before = _state.value
        if (!before.loggedIn || before.streaming || before.busy || before.tagsSaving) return
        val epoch = accountEpoch
        if (!_state.compareAndSet(before, before.copy(tagsSaving = true, tagsError = null))) return
        viewModelScope.launch {
            try {
                val saved = withContext(Dispatchers.IO) {
                    SessionTagRepository { method, path, body -> api.requestResource(method, path, body) }.save(session.id, tags)
                }
                if (epoch != accountEpoch) return@launch
                // Merge into the latest records, not the editor's stale summary or message snapshot.
                _state.update { ui -> ui.copy(
                    sessions = ui.sessions.map { if (it.id == session.id) SessionHistory.withTags(it, saved) else it },
                    current = ui.current?.let { if (it.id == session.id) SessionHistory.withTags(it, saved) else it },
                    tagsSaving = false, tagsError = null,
                ) }
                onSaved()
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) { if (epoch == accountEpoch) _state.update { it.copy(tagsError = userFacingError(e, "标签保存失败，请重试。")) } }
            finally { if (epoch == accountEpoch) _state.update { it.copy(tagsSaving = false) } }
        }
    }
    fun togglePinned(session: ChatSession) {
        if (_state.value.streaming || _state.value.busy || !_state.value.loggedIn) return
        updateSessionAction(session, "pin")
    }
    fun archiveSession(session: ChatSession) {
        if (_state.value.streaming || _state.value.busy || !_state.value.loggedIn) return
        updateSessionAction(session, "archive")
    }
    fun restoreSession(session: ChatSession) {
        if (_state.value.streaming || _state.value.busy || !_state.value.loggedIn) return
        updateSessionAction(session, "restore")
    }
    private fun updateSessionAction(session: ChatSession, action: String) {
        val epoch = accountEpoch
        val before = _state.value
        if (!before.loggedIn || before.streaming || before.busy) return
        if (!_state.compareAndSet(before, before.copy(busy = true))) return
        val latest = before.current?.takeIf { it.id == session.id } ?: before.sessions.firstOrNull { it.id == session.id } ?: session
        val pinned = !SessionActions.isPinned(latest)
        viewModelScope.launch {
            var reload = false
            try {
                val response = withContext(Dispatchers.IO) { when (action) {
                    "pin" -> api.requestResource("PATCH", "sessions/${session.id}", JSONObject().put("pinned", pinned))
                    "archive" -> api.requestResource("POST", "sessions/${session.id}/archive")
                    else -> api.requestResource("DELETE", "sessions/${session.id}/archive")
                } }
                if (epoch != accountEpoch) return@launch
                // Merge the changed field into each newest record, never replace its wire with an old snapshot.
                val archivedAt = (response.opt("archivedAt") as? String) ?: Instant.now().toString()
                fun updated(row: ChatSession): ChatSession = row.copy(wire = when (action) {
                    "pin" -> SessionActions.pinned(row.wire, pinned)
                    "archive" -> SessionActions.archived(row.wire, archivedAt)
                    else -> SessionActions.archived(row.wire, null)
                })
                _state.update { state -> state.copy(
                    current = state.current?.let { if (it.id == session.id) updated(it) else it },
                    sessions = state.sessions.map { if (it.id == session.id) updated(it) else it }) }
                reload = true
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) { if (epoch == accountEpoch) _state.update { it.copy(error = userFacingError(e, "会话操作失败")) } }
            finally { if (epoch == accountEpoch) _state.update { it.copy(busy = false) } }
            if (reload && epoch == accountEpoch) refresh()
        }
    }
    fun renameSession(session: ChatSession, title: String) {
        if (title.isBlank() || _state.value.streaming) return
        val epoch = accountEpoch
        viewModelScope.launch {
            try {
                withContext(Dispatchers.IO) { api.requestResource("PATCH", "sessions/${session.id}", JSONObject().put("title", title.trim().take(200))) }
                if (epoch == accountEpoch) _state.update { ui -> ui.copy(sessions = ui.sessions.map { if (it.id == session.id) it.copy(title = title.trim()) else it }, current = ui.current?.let { if (it.id == session.id) it.copy(title = title.trim()) else it }) }
            } catch (e: Exception) { if (epoch == accountEpoch) error(userFacingError(e, "重命名失败")) }
        }
    }
    fun deleteSession(session: ChatSession) {
        if (_state.value.streaming) { error("请先停止回复，再删除会话。"); return }
        val epoch = accountEpoch
        viewModelScope.launch {
            try {
                withContext(Dispatchers.IO) { api.requestResource("DELETE", "sessions/${session.id}") }
                if (epoch == accountEpoch) _state.update { ui -> ui.copy(sessions = ui.sessions.filterNot { it.id == session.id },
                    current = ui.current?.takeUnless { it.id == session.id }, messages = if (ui.current?.id == session.id) emptyList() else ui.messages,
                    composerDraft = if (ui.current?.id == session.id) ComposerDraft() else ui.composerDraft,
                    attachments = if (ui.current?.id == session.id) emptyList() else ui.attachments,
                    queuedMessages = if (ui.current?.id == session.id) emptyList() else ui.queuedMessages,
                    queuedMessagesPaused = if (ui.current?.id == session.id) false else ui.queuedMessagesPaused,
                    editingQueuedMessageId = if (ui.current?.id == session.id) null else ui.editingQueuedMessageId) }
            } catch (e: Exception) { if (epoch == accountEpoch) error(userFacingError(e, "删除失败")) }
        }
    }
    fun logout() {
        if (_state.value.authBusy) return
        clearLoginAttempt()
        stop(); turnEpoch++; loadEpoch++; accountEpoch++
        globalSearch.clear()
        AndroidWidgetContext.clear()
        transcriptExport.clear()
        voicePreferences.clear()
        _state.update { before -> ChatUiState(baseUrl = api.baseUrl, authBusy = true,
            reasoningEffort = before.reasoningEffort, composerDirective = before.composerDirective) }
        viewModelScope.launch {
            try { withContext(Dispatchers.IO) { api.logout() } }
            finally { _state.update { it.copy(authBusy = false) } }
        }
    }
    fun refresh() {
        if (_state.value.busy || _state.value.streaming) return
        if (attachmentLoad?.let(::attachmentScopeValid) == true) return
        if (!api.isLoggedIn) { showAuth(true); return }
        val epoch = ++loadEpoch
        _state.update { it.copy(busy = true) }
        viewModelScope.launch {
            try {
                val result = withContext(Dispatchers.IO) {
                    val user = api.currentUser()
                    if (epoch == loadEpoch) _state.update { ui ->
                        restoreComposerDraft(ui.copy(
                            accountName = user.optString("displayName").takeIf { n -> n.isNotBlank() && n != "null" } ?: user.optString("email").substringBefore('@').ifBlank { "我的帐号" },
                            accountId = user.optString("id").takeIf { it.isNotBlank() && it != "null" } ?: ui.accountId,
                        ))
                    }
                    api.listSessions()
                }
                if (epoch == loadEpoch) _state.update { it.copy(sessions = result, busy = false) }
            } catch (e: Exception) { if (epoch == loadEpoch) _state.update { it.copy(busy = false, error = userFacingError(e, "无法加载会话")) } }
        }
    }
    private fun draftScope(ui: ChatUiState): String? {
        val conversation = composerDraftConversation(ui)
        val account = composerDraftAccount(ui) ?: return null
        val digest = MessageDigest.getInstance("SHA-256")
            .digest("${ui.baseUrl}\n$account\n$conversation".toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }
        return "composer-draft-v1:$digest"
    }
    private fun persistComposerDraft(ui: ChatUiState, text: String) {
        if (ui.incognito) return
        val scope = draftScope(ui) ?: return
        preferences.edit().apply {
            if (text.isBlank()) remove(scope) else putString(scope, text)
        }.apply()
    }
    private fun removeComposerDraft(ui: ChatUiState) {
        val scope = draftScope(ui) ?: return
        preferences.edit().remove(scope).apply()
    }
    private fun restoreComposerDraft(ui: ChatUiState): ChatUiState {
        if (ui.incognito || ui.composerDraft.initialText.isNotBlank() || ui.composerDraft.currentText.isNotBlank()) return ui
        val scope = draftScope(ui) ?: return ui
        val saved = preferences.getString(scope, null)?.takeIf(String::isNotBlank) ?: return ui
        return ui.copy(composerDraft = ui.composerDraft.copy(initialText = saved, text = null, focusInitial = false))
    }
    fun newChat(starter: String = ""): Boolean {
        if (_state.value.streaming) { error("请先停止当前回复，再开启新对话。"); return false }
        loadEpoch++
        _state.update { restoreComposerDraft(ChatWorkspace.open(it, starter = starter)) }
        return true
    }
    fun startBoundChat(id: String, title: String, assistant: Boolean = false, source: String? = null): Boolean {
        if (_state.value.streaming) { error("请先停止当前回复，再切换工作区。"); return false }
        if (!api.isLoggedIn) { showAuth(true); return false }
        loadEpoch++
        _state.update { restoreComposerDraft(ChatWorkspace.bound(it, id, title, assistant, source).copy(incognito = false)) }
        return true
    }
    fun selectSession(session: ChatSession) {
        val before = _state.value
        if (!before.loggedIn || !api.isLoggedIn) { showAuth(true); return }
        if (!GlobalSearchRepository.validId(session.id)) { error("无法打开这个会话。"); return }
        if (before.current?.id == session.id) { cancelOrdinaryOpen(); return }
        if (before.streaming || before.tagsSaving || before.authBusy || (before.busy && before.openingSession == null)) {
            error("请先完成当前操作或停止回复，再切换对话。"); return
        }
        if (before.openingSession == session.id) return
        val owner = accountEpoch
        val epoch = ++loadEpoch
        ordinaryOpenJob?.cancel()
        _state.update { it.copy(busy = true, openingSession = session.id) }
        ordinaryOpenJob = viewModelScope.launch {
            fun owns(ui: ChatUiState) = accountEpoch == owner && loadEpoch == epoch && ui.loggedIn &&
                ui.openingSession == session.id && ui.composerDraft.key == before.composerDraft.key
            try {
                val full = withContext(Dispatchers.IO) { api.getSession(session.id) }
                check(full.id == session.id) { "返回的会话不匹配，请重试。" }
                _state.update { if (owns(it)) restoreComposerDraft(ChatWorkspace.open(it, full).copy(incognito = false)) else it }
            } catch (cancelled: CancellationException) { throw cancelled }
            catch (e: Exception) { _state.update {
                if (owns(it)) it.copy(busy = false, openingSession = null, error = userFacingError(e, "无法打开会话，请重试。")) else it
            } }
        }
    }

    fun cancelOrdinaryOpen() {
        if (_state.value.openingSession == null) return
        loadEpoch++
        ordinaryOpenJob?.cancel()
        _state.update { it.copy(busy = false, openingSession = null) }
    }

    fun updateComposerDraft(text: String) {
        _state.update { ui ->
            if (ui.composerDraft.currentText == text) ui
            else {
                persistComposerDraft(ui, text)
                ui.copy(composerDraft = ui.composerDraft.copy(text = text))
            }
        }
    }

    /** Read the real account-scoped catalog only when the picker is opened.
     * A response from an old account/draft cannot populate or mutate a new one. */
    internal suspend fun loadComposerConnectors(draftKey: String): ComposerConnectorCatalog {
        val owner = accountEpoch
        val before = _state.value
        check(before.loggedIn && api.isLoggedIn && before.composerDraft.key == draftKey) { "请先登录并重新打开应用列表。" }
        val catalog = withContext(Dispatchers.IO) {
            ComposerConnectorContext.catalog(api.requestResource("GET", "project-connectors"))
        }
        val current = _state.value
        check(accountEpoch == owner && current.loggedIn && current.composerDraft.key == draftKey) { "对话已切换，请重新打开应用列表。" }
        return catalog
    }

    private fun changeComposerConnectors(draftKey: String, change: (List<ComposerConnector>) -> List<ComposerConnector>): Boolean {
        while (true) {
            val current = _state.value
            if (!current.loggedIn || !api.isLoggedIn || current.busy || current.composerDraft.key != draftKey) return false
            val changed = change(current.composerDraft.connectors)
            if (changed == current.composerDraft.connectors) return false
            val next = current.copy(composerDraft = current.composerDraft.copy(connectors = changed))
            if (_state.compareAndSet(current, next)) return true
        }
    }

    internal fun toggleComposerConnector(draftKey: String, app: ComposerConnector): Boolean =
        changeComposerConnectors(draftKey) { ComposerConnectorContext.toggle(it, app) }

    internal fun replaceComposerConnector(draftKey: String, previousId: String, app: ComposerConnector): Boolean =
        changeComposerConnectors(draftKey) { ComposerConnectorContext.replace(it, previousId, app) }

    internal fun removeComposerConnector(draftKey: String, id: String): Boolean =
        changeComposerConnectors(draftKey) { ComposerConnectorContext.remove(it, id) }

    fun updateProjectAssignment(moved: ChatSession) {
        val project = moved.wire?.opt("projectId") ?: return
        _state.update { ui ->
            fun merge(row: ChatSession) = if (moved.id == row.id) row.copy(
                wire = JSONObject(row.wire?.toString() ?: "{}").put("projectId", project),
            ) else row
            ui.copy(current = ui.current?.let(::merge), sessions = ui.sessions.map(::merge))
        }
    }

    fun openSessionById(id: String) {
        if (id.isBlank() || id.length > 128) return
        if (!api.isLoggedIn) { showAuth(true); return }
        selectSession(ChatSession(id = id))
    }
    fun openSearchHit(hit: SearchHit, onOpened: (ChatSession, Boolean) -> Unit, onFailure: (String) -> Unit) {
        val before = _state.value
        if (!before.loggedIn) { showAuth(true); return }
        if (before.streaming || before.busy || before.tagsSaving) { onFailure("请先等待当前操作完成或停止回复，再打开搜索结果。"); return }
        if (!GlobalSearchRepository.validId(hit.sessionId)) return
        val epoch = ++loadEpoch
        val account = accountEpoch
        searchOpenEpoch = epoch
        _state.update { it.copy(busy = true, searchOpening = true) }
        searchOpenJob = viewModelScope.launch {
            try {
                val full = withContext(Dispatchers.IO) { api.getSession(hit.sessionId) }
                if (epoch != loadEpoch || account != accountEpoch) return@launch
                val messageId = SearchNavigation.messageId(full, hit)
                val learning = full.kind == "exam" || full.mode == "tutor"
                // Do not replace the current conversation or draft until the real session loads successfully.
                // Learning opens in its own screen; leaving incognito there must not expose the private transcript.
                _state.update { ui ->
                    val opened = ChatWorkspace.openSearch(ui, full, messageId, learning)
                    restoreComposerDraft(if (learning) opened else opened.copy(incognito = false))
                }
                onOpened(full, hit.kind == "message" && (messageId == null || learning))
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) { if (epoch == loadEpoch && account == accountEpoch) onFailure(userFacingError(e, "无法打开会话，请重试。")) }
            finally {
                if (epoch == loadEpoch && account == accountEpoch) _state.update { it.copy(busy = false, searchOpening = false) }
                if (searchOpenEpoch == epoch) searchOpenEpoch = null
            }
        }
    }
    fun cancelSearchOpening() {
        if (searchOpenEpoch != null && searchOpenEpoch == loadEpoch) {
            loadEpoch++
            _state.update { it.copy(busy = false, searchOpening = false) }
        }
        searchOpenEpoch = null
        searchOpenJob?.cancel()
    }
    fun send(text: String): Boolean {
        val snapshot = _state.value
        // RikkaHub-style inbox semantics: input submitted during a turn (or behind a paused
        // queue) waits outside the transcript, then turns run one at a time in author order.
        if (snapshot.streaming || snapshot.queuedMessages.isNotEmpty() || snapshot.queuedMessagesPaused) {
            val accepted = queueFollowUp(text)
            if (accepted) dispatchQueuedMessage()
            return accepted
        }
        return sendInternal(text)
    }

    private fun queueFollowUp(text: String): Boolean {
        val snapshot = _state.value
        if (snapshot.busy || attachmentLoad?.let(::attachmentScopeValid) == true) {
            error("请先等待当前操作完成，再排队消息。")
            return false
        }
        if (!api.isLoggedIn) { showAuth(true); return false }
        if (snapshot.current?.let { it.kind == "exam" } == true) {
            error("测验请使用作答与评分页面，不能作为普通聊天发送。")
            return false
        }
        if (ChatMessageQueue.normalize(text).isEmpty()) return false
        while (true) {
            val ui = _state.value
            if (!ui.loggedIn || ui.busy || ui.composerDraft.key != snapshot.composerDraft.key) return false
            val queued = try { ChatMessageQueue.enqueue(ui.queuedMessages, text, ui.composerDraft.connectors) }
            catch (e: IllegalArgumentException) { error(e.message ?: "无法排队消息。"); return false }
            val next = ui.copy(
                queuedMessages = queued,
                queuedMessagesPaused = if (ui.queuedMessages.isEmpty()) false else ui.queuedMessagesPaused,
                composerDraft = ui.composerDraft.copy(connectors = emptyList()),
            )
            if (_state.compareAndSet(ui, next)) {
                removeComposerDraft(ui)
                return true
            }
        }
    }

    private fun dispatchQueuedMessage() {
        while (true) {
            val ui = _state.value
            if (ui.streaming || ui.busy || ui.queuedMessagesPaused) return
            val next = ChatMessageQueue.nextDispatchable(ui.queuedMessages, ui.editingQueuedMessageId) ?: return
            if (!_state.compareAndSet(ui, ui.copy(queuedMessages = ChatMessageQueue.remove(ui.queuedMessages, next.id)))) continue
            val owner = accountEpoch
            if (!sendInternal(next.text, consumeComposer = false, queuedConnectors = next.connectors,
                    expectedDraftKey = ui.composerDraft.key)) {
                _state.update { current ->
                    if (owner != accountEpoch || current.composerDraft.key != ui.composerDraft.key ||
                        current.queuedMessages.any { it.id == next.id }) current
                    else current.copy(queuedMessages = listOf(next) + current.queuedMessages)
                }
            }
            return
        }
    }

    fun removeQueuedMessage(id: String) {
        _state.update { ui ->
            val remaining = ChatMessageQueue.remove(ui.queuedMessages, id)
            ui.copy(
                queuedMessages = remaining,
                queuedMessagesPaused = if (remaining.isEmpty()) false else ui.queuedMessagesPaused,
                editingQueuedMessageId = if (ui.editingQueuedMessageId == id) null else ui.editingQueuedMessageId,
            )
        }
        dispatchQueuedMessage()
    }

    fun beginQueuedMessageEdit(id: String): String? {
        val message = _state.value.queuedMessages.firstOrNull { it.id == id } ?: return null
        _state.update { it.copy(editingQueuedMessageId = id) }
        return message.text
    }

    fun finishQueuedMessageEdit(id: String, revised: String?) {
        _state.update { ui ->
            val messages = if (revised == null) ui.queuedMessages
                else try { ChatMessageQueue.replace(ui.queuedMessages, id, revised) }
                catch (_: IllegalArgumentException) { ui.queuedMessages }
            ui.copy(queuedMessages = messages, editingQueuedMessageId = if (ui.editingQueuedMessageId == id) null else ui.editingQueuedMessageId)
        }
        dispatchQueuedMessage()
    }

    fun resumeQueuedMessages() {
        _state.update { if (it.queuedMessages.isEmpty()) it else it.copy(queuedMessagesPaused = false) }
        dispatchQueuedMessage()
    }

    private fun sendInternal(text: String, replay: ChatMessage? = null, consumeComposer: Boolean = true,
        queuedConnectors: List<ComposerConnector> = emptyList(), expectedDraftKey: String? = null): Boolean {
        val snapshot = _state.value
        if (expectedDraftKey != null && snapshot.composerDraft.key != expectedDraftKey) return false
        val composerAttachments = if (consumeComposer) snapshot.attachments else emptyList()
        // Capture selected apps before any asynchronous save/stream step, including
        // queue replay. A fresh selection made during a running turn cannot leak in.
        val turnConnectors = when {
            replay != null -> emptyList()
            consumeComposer -> snapshot.composerDraft.connectors.toList()
            else -> queuedConnectors.toList()
        }
        val replayHasAttachments = replay?.let {
            it.imageDataUrl != null || (it.wire?.optJSONArray("attachments")?.length() ?: 0) > 0
        } == true
        if (snapshot.streaming || snapshot.busy || attachmentLoad?.let(::attachmentScopeValid) == true ||
            (text.isBlank() && composerAttachments.isEmpty() && !replayHasAttachments)) return false
        if (!api.isLoggedIn) { showAuth(true); return false }
        if (snapshot.current?.let { it.kind == "exam" } == true) {
            error("测验请使用作答与评分页面，不能作为普通聊天发送。"); return false
        }
        if (snapshot.incognito && composerAttachments.isNotEmpty()) {
            error("隐秘聊天中不可用附件。"); return false
        }
        val user = try {
            replay?.copy(content = text.trim()) ?: AttachmentDraft.message(text, composerAttachments)
        } catch (e: IllegalArgumentException) { error(e.message ?: "附件无法发送。"); return false }
        var session = (snapshot.current ?: ChatSession(title = text.trim().take(40).ifBlank { composerAttachments.firstOrNull()?.name ?: "新对话" }, createdAt = Instant.now().toString())).copy(messages = snapshot.messages + user)
        val assistant = ChatMessage(role = "assistant", content = "")
        val epoch = ++turnEpoch; stopped = false; activeServerTurnId = null
        val ephemeral = snapshot.incognito
        val clientTurnId = UUID.randomUUID().toString()
        activeClientTurnId = if (ephemeral) null else clientTurnId
        activeTurnSessionId = if (ephemeral) null else session.id
        if (replay == null && consumeComposer) removeComposerDraft(snapshot)
        _state.update { ui -> ui.copy(current = session, messages = session.messages + assistant,
            attachments = if (replay == null && consumeComposer) emptyList() else snapshot.attachments,
            composerDraft = if (replay == null && consumeComposer && ui.composerDraft.key == snapshot.composerDraft.key)
                ui.composerDraft.copy(connectors = emptyList()) else ui.composerDraft,
            streaming = true, activity = "正在思考", freshUserMessageId = user.id) }
        turnJob = viewModelScope.launch {
            var failure: Throwable? = null
            var sessionSaved = false
            val textBuffer = StringBuilder(); val rawTextBuffer = StringBuilder(); val reasoningBuffer = StringBuilder(); val lock = Any()
            val tools = ToolHistory()
            var latestActivity = "正在思考"
            var revision = 0L
            var publishedRevision = -1L
            fun publish() {
                val chunk = synchronized(lock) {
                    if (revision == publishedRevision) null else {
                        publishedRevision = revision
                        Triple(textBuffer.toString(), reasoningBuffer.toString(), tools.snapshot(rawTextBuffer.toString())) to latestActivity
                    }
                } ?: return
                val (snapshot, activity) = chunk
                val (body, reason, toolWire) = snapshot
                if (turnEpoch == epoch) _state.update { ui -> ui.copy(messages = ui.messages.map { if (it.id == assistant.id) it.copy(content = body, reasoning = reason, wire = toolWire) else it }, activity = activity) }
            }
            val ticker = launch { while (isActive) { delay(32); publish() } }
            try {
                withContext(Dispatchers.IO) {
                    if (!ephemeral) {
                        val unsavedSessionId = session.id
                        val saved = api.saveSession(session)
                        sessionSaved = true
                        session = session.copy(id = saved.id.ifBlank { session.id }, persisted = true, wire = (session.wire?.let { JSONObject(it.toString()) } ?: JSONObject()).apply { saved.wire?.let { wire -> wire.keys().forEach { key -> put(key, wire.get(key)) } } })
                        activeTurnSessionId = session.id
                        // Adopt the durable id as soon as it exists so follow-up drafts are scoped
                        // to this conversation instead of the pre-send home/project draft bucket.
                        if (turnEpoch == epoch) _state.update { ui ->
                            val open = ui.current
                            if (ui.streaming && open?.id == unsavedSessionId) {
                                ui.copy(current = open.copy(id = session.id, persisted = true, wire = session.wire))
                            } else ui
                        }
                    }
                    val turnContext = JSONObject(session.wire?.toString() ?: "{}").apply {
                        put("mode", session.mode)
                        put("reasoning_effort", _state.value.reasoningEffort)
                        if (ephemeral) {
                            put("ephemeral", true)
                            remove("projectId")
                            remove("assistantId")
                        } else {
                            put("clientTurn", JSONObject()
                                .put("id", clientTurnId)
                                .put("userClientId", ChatWire.message(user).optString("clientId", user.id))
                                .put("assistantClientId", assistant.id)
                                .put("input", JSONObject().put("text", user.content)))
                        }
                        val baseSystemPrompt = if (session.mode == "tutor") LearningModels.tutorSystemPrompt(session)
                            else ChatModePresets.systemPrompt(snapshot.composerDirective)
                        baseSystemPrompt?.let { put("_systemPrompt", it) }
                        ComposerConnectorContext.instruction(turnConnectors)?.let { put("_connectorContext", it) }
                        AndroidWidgetContext.instruction().takeIf { it.isNotBlank() }?.let { put("_widgetContext", it) }
                    }
                    if (!stopped && turnEpoch == epoch) api.streamChat(if (ephemeral) null else session.id, session.messages,
                        onDelta = { synchronized(lock) { textBuffer.append(it); revision++ } },
                        onReasoning = { synchronized(lock) { reasoningBuffer.append(it); revision++ } },
                        onActivity = { event -> synchronized(lock) {
                            tools.accept(event)
                            if (activeServerTurnId == null) activeServerTurnId = event.payload.optString("turnId").takeIf(String::isNotBlank)
                            turnActivityLabel(event)?.let { latestActivity = it }
                            revision++
                        } },
                        onRawDelta = { raw -> synchronized(lock) { rawTextBuffer.append(raw); revision++ } },
                        onDone = { failure = it }, context = turnContext)
                }
            } catch (e: Exception) { failure = e }
            finally {
                ticker.cancel(); publish()
                if (turnEpoch == epoch) {
                    activeServerTurnId = null
                    activeClientTurnId = null
                    activeTurnSessionId = null
                    var full = session.copy(messages = _state.value.messages.filter { it.content.isNotBlank() || it.role == "user" || (it.wire?.optJSONArray("toolCalls")?.length() ?: 0) > 0 }, updatedAt = Instant.now().toString())
                    if (session.mode == "tutor" && failure == null && !stopped) full = LearningModels.advanceTutorProgress(full, user.content)
                    try {
                        if (sessionSaved) {
                            var persisted = false
                            // Durable turns are finalized server-side with canonical turnRuntime/citations.
                            // Adopt that record instead of overwriting it with the client's streaming reconstruction.
                            if (session.mode != "tutor") {
                                val canonical = runCatching { withContext(Dispatchers.IO) { api.getSession(session.id) } }.getOrNull()
                                if (canonical != null && canonical.messages.size >= full.messages.size) {
                                    val localAssistant = full.messages.lastOrNull { it.role == "assistant" }
                                    val canonicalAssistant = canonical.messages.lastOrNull { it.role == "assistant" }
                                    val userIndex = canonical.messages.indexOfLast { it.role == "user" && it.content == user.content }
                                    val assistantIndex = canonical.messages.indexOfLast { it.role == "assistant" }
                                    val sameAnswer = localAssistant != null && canonicalAssistant != null &&
                                        canonicalAssistant.content.trim() == localAssistant.content.trim()
                                    // The server may sanitize or rebase the streamed answer before persisting it;
                                    // a matching assistant client id still identifies this exact turn and makes the
                                    // canonical row authoritative. Without that id, fall back to content equality so
                                    // an older assistant in an existing conversation is never mistaken for this turn.
                                    val sameTurn = canonicalAssistant?.wire?.optString("clientId") == assistant.id
                                    if (userIndex >= 0 && assistantIndex > userIndex && (sameTurn || sameAnswer)) {
                                        full = canonical
                                        persisted = true
                                    }
                                }
                            }
                            if (!persisted) withContext(Dispatchers.IO) { api.saveSession(full) }
                        }
                    } catch (e: Exception) { if (failure == null) failure = e }
                    if (turnEpoch == epoch) {
                        val pauseQueue = failure != null && !stopped
                        _state.update { ui -> ui.copy(streaming = false, current = full, messages = full.messages,
                            sessions = if (ephemeral) ui.sessions else listOf(full) + ui.sessions.filterNot { it.id == full.id },
                            activity = "", freshUserMessageId = null,
                            queuedMessagesPaused = if (pauseQueue && ui.queuedMessages.isNotEmpty()) true else ui.queuedMessagesPaused,
                            error = if (!stopped) failure?.let { userFacingError(it, "回复失败，请重试。") } else null) }
                        dispatchQueuedMessage()
                    }
                }
            }
        }
        return true
    }
    /** Durable user edits fork like the Web client; ephemeral turns have no fork target and rewind locally. */
    fun editAndReplay(anchor: ChatMessage, revised: String) {
        val durable = _state.value.current?.persisted == true
        if (!_state.value.incognito && !durable) { error("当前会话尚未保存，不能安全编辑。"); return }
        replayUserTurn(anchor, revised, forkDurableEdit = durable)
    }

    private fun rewindLatestTurn(anchor: ChatMessage, revised: String) {
        replayUserTurn(anchor, revised, forkDurableEdit = false)
    }

    private fun replayUserTurn(anchor: ChatMessage, revised: String, forkDurableEdit: Boolean) {
        val ui = _state.value; val session = ui.current ?: return
        if (ui.streaming || ui.busy || revised.isBlank()) return
        if (session.kind == "exam") { error("教学与测验请使用对应学习流程。"); return }
        val index = ui.messages.indexOfFirst { it.id == anchor.id }
        if (index < 0 || anchor.role != "user") return
        if (ui.incognito) {
            val rewound = ui.messages.take(index)
            _state.update { it.copy(messages = rewound, current = session.copy(messages = rewound)) }
            sendInternal(revised, anchor)
            return
        }
        if (forkDurableEdit) {
            forkAndReplay(anchor, anchor, revised, "已创建分支，但编辑重发未能开始。")
            return
        }
        val epoch = accountEpoch
        _state.update { it.copy(busy = true) }
        viewModelScope.launch {
            try {
                withContext(Dispatchers.IO) {
                    api.requestResourceQuery("PATCH", "messages/${anchor.id}", mapOf("sessionId" to session.id), JSONObject().put("content", revised.trim()).put("discardFollowing", true))
                }
                if (epoch == accountEpoch) {
                    _state.update { it.copy(busy = false, messages = ui.messages.take(index), current = session.copy(messages = ui.messages.take(index))) }
                    sendInternal(revised, anchor)
                }
            } catch (e: Exception) { if (epoch == accountEpoch) _state.update { it.copy(busy = false, error = userFacingError(e, "编辑失败；未发起重新生成，请刷新确认会话状态。")) } }
        }
    }
    fun regenerate(message: ChatMessage) {
        val ui = _state.value
        val anchor = ChatWire.userAnchor(ui.messages, message.id) ?: return
        // Incognito has no fork target, so only the live tail may be rewound locally.
        if (ui.incognito && ui.messages.lastOrNull()?.id != message.id) return
        val durable = ui.current?.persisted == true
        if (!ui.incognito && !durable) return
        // Durable historical regeneration must fork instead of erasing later user turns.
        if (!ui.incognito && ui.messages.lastOrNull()?.id != message.id) {
            forkAndReplay(message, anchor, anchor.content, "已创建分支，但重新生成未能开始。")
        } else rewindLatestTurn(anchor, anchor.content)
    }

    private fun forkAndReplay(message: ChatMessage, anchor: ChatMessage, text: String, failureMessage: String) {
        val ui = _state.value
        val session = ui.current ?: return
        if (ui.streaming || ui.busy) return
        if (session.kind == "exam") { error("教学与测验请使用对应学习流程。"); return }
        if (ui.messages.none { it.id == message.id }) return
        if (!api.isLoggedIn) { showAuth(true); return }
        if (attachmentLoad?.let(::attachmentScopeValid) == true) { error("请先等待当前操作完成。"); return }
        val promptHasAttachments = anchor.imageDataUrl != null || (anchor.wire?.optJSONArray("attachments")?.length() ?: 0) > 0
        if (text.isBlank() && !promptHasAttachments) return
        val fork = ChatWire.regenerationFork(session.copy(messages = ui.messages), anchor.id)
        val prompt = ChatWire.forkMessage(anchor).copy(content = text.trim())
        _state.update { ChatWorkspace.open(it, fork) }
        if (!sendInternal(text, prompt)) {
            _state.update { it.copy(error = failureMessage) }
        }
    }
    /** Delete locally first like the Web client; durable deletion restores the snapshot on failure. */
    fun deleteMessage(message: ChatMessage) {
        val before = _state.value
        val session = before.current ?: return
        if (before.streaming || before.busy) return
        if (session.kind == "exam") { error("教学与测验请使用对应学习流程。"); return }
        if (before.messages.none { it.id == message.id }) return
        val previousMessages = before.messages
        val previousSession = session
        val nextMessages = previousMessages.filterNot { it.id == message.id }
        fun apply(ui: ChatUiState, messages: List<ChatMessage>, source: ChatSession, busy: Boolean, errorText: String? = null): ChatUiState {
            val updated = source.copy(messages = messages)
            return ui.copy(
                current = updated,
                messages = messages,
                sessions = ui.sessions.map { if (it.id == updated.id) updated else it },
                busy = busy,
                error = errorText ?: ui.error,
            )
        }
        if (before.incognito) {
            _state.update { apply(it, nextMessages, session, false) }
            return
        }
        if (!_state.compareAndSet(before, apply(before, nextMessages, session, true))) return
        val epoch = accountEpoch
        viewModelScope.launch {
            try {
                withContext(Dispatchers.IO) {
                    api.requestResourceQuery("DELETE", "messages/${message.id}", mapOf("sessionId" to session.id))
                }
                if (epoch == accountEpoch) _state.update { it.copy(busy = false) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (epoch == accountEpoch) _state.update { ui ->
                    if (ui.current?.id == previousSession.id) apply(ui, previousMessages, previousSession, false, userFacingError(e, "删除消息失败"))
                    else ui.copy(busy = false)
                }
            }
        }
    }

    fun branch(message: ChatMessage) {
        val ui = _state.value; val current = ui.current ?: return
        if (ui.streaming || ui.busy) return
        if (ui.incognito) { error("隐秘聊天没有可分支的已保存会话。"); return }
        val epoch = accountEpoch
        _state.update { it.copy(busy = true) }
        viewModelScope.launch {
            try {
                val branch = ChatWire.branch(current.copy(messages = ui.messages), message.id)
                val saved = withContext(Dispatchers.IO) { api.saveSession(branch) }
                val adopted = branch.copy(id = saved.id, wire = saved.wire, persisted = true)
                if (epoch == accountEpoch) _state.update { restoreComposerDraft(ChatWorkspace.open(it, adopted)).copy(sessions = listOf(adopted) + it.sessions) }
            } catch (e: Exception) { if (epoch == accountEpoch) _state.update { it.copy(busy = false, error = userFacingError(e, "创建分支失败")) } }
        }
    }
    fun feedback(message: ChatMessage, rating: String) {
        if (rating !in setOf("up", "down", "none")) return
        val epoch = accountEpoch
        val before = _state.value
        val session = before.current ?: return
        if (!before.loggedIn || before.streaming || before.busy || before.incognito || before.messages.none { it.id == message.id }) return
        if (!_state.compareAndSet(before, before.copy(busy = true))) return
        viewModelScope.launch {
            try {
                withContext(Dispatchers.IO) {
                    api.requestResourceQuery("PUT", "messages/${message.id}/feedback", mapOf("sessionId" to session.id), JSONObject().put("rating", rating))
                }
                if (epoch == accountEpoch) _state.update { it.copy(
                    feedbackRatings = it.feedbackRatings + ("${session.id}:${message.id}" to rating), error = "反馈已保存。") }
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) { if (epoch == accountEpoch) _state.update { it.copy(error = userFacingError(e, "反馈失败")) } }
            finally { if (epoch == accountEpoch) _state.update { it.copy(busy = false) } }
        }
    }
    fun stop() {
        stopped = true
        _state.update { if (it.queuedMessages.isEmpty()) it else it.copy(queuedMessagesPaused = true) }
        val turnId = activeServerTurnId
        val clientTurnId = activeClientTurnId
        val sessionId = activeTurnSessionId
        api.cancelStream()
        if (turnId != null) viewModelScope.launch(Dispatchers.IO) {
            runCatching { api.interruptChatTurn(turnId) }
        } else if (clientTurnId != null && sessionId != null) viewModelScope.launch(Dispatchers.IO) {
            runCatching { api.interruptClientChatTurn(clientTurnId, sessionId) }
        }
    }
    @Volatile private var attachmentLoad: AttachmentLoadScope? = null
    // Kept only in this ViewModel: a process-recreated picker must not import into a new account/draft.
    private val attachmentPicker = AttachmentPickerGate()
    fun beginAttachmentPicker(): String? {
        val ui = _state.value
        if (!ui.loggedIn || !api.isLoggedIn) { showAuth(true); return null }
        if (ui.incognito) { error("隐秘聊天中不可用附件。"); return null }
        if (ui.busy || ui.streaming || attachmentLoad?.let(::attachmentScopeValid) == true) {
            error("请先等待当前操作完成，再添加附件。"); return null
        }
        if (ui.attachments.size >= AttachmentDraft.MAX_COUNT) {
            error("每条消息最多添加 ${AttachmentDraft.MAX_COUNT} 个附件。"); return null
        }
        return attachmentPicker.begin(accountEpoch, ui.composerDraft.key)
    }
    fun cancelAttachmentPicker(ticket: String?) {
        attachmentPicker.cancel(ticket)
    }
    fun attachPicked(uris: List<Uri>, ticket: String) {
        val picker = attachmentPicker.consume(ticket, accountEpoch, _state.value.composerDraft.key) ?: return
        if (uris.isEmpty()) return
        val selected = try { AttachmentBatch.selection(uris, _state.value.attachments.size) }
        catch (e: IllegalArgumentException) { error(e.message ?: "所选附件超过剩余名额。"); return }
        val scope = beginAttachment(picker.draftKey) ?: return
        val existing = _state.value.attachments
        viewModelScope.launch {
            try {
                val attachments = withContext(Dispatchers.IO) {
                    AttachmentBatch.load(selected, existing, { requireAttachmentScope(scope) }) { uri, staged ->
                        readDeviceAttachment(uri, scope, staged)
                    }
                }
                if (!attachmentScopeValid(scope)) return@launch
                _state.update { ui ->
                    if (!scope.matches(accountEpoch, ui.composerDraft.key, attachmentLoad)) ui
                    else ui.copy(attachments = attachments, busy = false)
                }
                attachmentLoad = null
            } catch (e: Exception) {
                failAttachment(scope, if (e is CancellationException) e else
                    IllegalArgumentException("本次所选附件未加入草稿，原有附件保留。${e.message ?: "附件处理失败"}。已上传的文件可能仍在资料库中。", e))
                if (e is CancellationException) throw e
            }
        }
    }
    private fun attachmentScopeValid(scope: AttachmentLoadScope): Boolean =
        scope.matches(accountEpoch, _state.value.composerDraft.key, attachmentLoad)
    private fun requireAttachmentScope(scope: AttachmentLoadScope) {
        if (!attachmentScopeValid(scope)) throw CancellationException("Attachment draft scope changed")
    }
    private fun beginAttachment(draftKey: String): AttachmentLoadScope? {
        val before = _state.value
        if (draftKey != before.composerDraft.key) return null // Deliberately ignore a picker from an old chat/account.
        if (before.busy || before.streaming || attachmentLoad?.let(::attachmentScopeValid) == true) {
            error("当前操作尚未完成，未添加所选附件。请完成后重新选择。"); return null
        }
        if (!api.isLoggedIn) { showAuth(true); return null }
        if (before.incognito) { error("隐秘聊天中不可用附件。"); return null }
        if (before.attachments.size >= AttachmentDraft.MAX_COUNT) { error("每条消息最多添加 ${AttachmentDraft.MAX_COUNT} 个附件。"); return null }
        val scope = AttachmentLoadScope(accountEpoch, draftKey)
        if (!_state.compareAndSet(before, before.copy(busy = true))) return null
        attachmentLoad = scope
        return scope
    }
    private fun finishAttachment(scope: AttachmentLoadScope, attachment: PendingAttachment) {
        if (!attachmentScopeValid(scope)) return
        _state.update { ui ->
            if (!scope.matches(accountEpoch, ui.composerDraft.key, attachmentLoad)) return@update ui
            try { ui.copy(attachments = AttachmentDraft.append(ui.attachments, attachment), busy = false) }
            catch (e: IllegalArgumentException) { ui.copy(busy = false, error = e.message) }
        }
        attachmentLoad = null
    }
    private fun failAttachment(scope: AttachmentLoadScope, error: Exception) {
        if (!attachmentScopeValid(scope)) return
        _state.update { ui ->
            if (!scope.matches(accountEpoch, ui.composerDraft.key, attachmentLoad)) ui
            else ui.copy(busy = false, error = if (error is CancellationException) null else error.message ?: "附件处理失败")
        }
        attachmentLoad = null
    }
    fun removeAttachment(key: String) {
        _state.update { if (it.busy || it.streaming || attachmentLoad?.let(::attachmentScopeValid) == true) it else it.copy(attachments = AttachmentDraft.remove(it.attachments, key)) }
    }
    fun moveAttachment(draftKey: String, key: String, step: Int) {
        _state.update { ui ->
            if (ui.composerDraft.key != draftKey || ui.busy || ui.streaming || attachmentLoad?.let(::attachmentScopeValid) == true) ui
            else ui.copy(attachments = AttachmentDraft.move(ui.attachments, key, step))
        }
    }
    /** Returns a local validation error; never performs a file write or network request. */
    fun editAttachmentText(draftKey: String, key: String, originalText: String, text: String): String? {
        while (true) {
            val ui = _state.value
            if (ui.composerDraft.key != draftKey) return "聊天已切换，未应用本次修改。"
            if (ui.busy || ui.streaming || attachmentLoad?.let(::attachmentScopeValid) == true) return "当前操作尚未完成，未应用本次修改。"
            val attachment = ui.attachments.firstOrNull { it.key == key } ?: return "该附件已不在当前草稿中。"
            if (attachment.text != originalText) return "附件文字已改变，请重新打开后编辑。"
            val edited = try { AttachmentDraft.editText(ui.attachments, key, text) }
            catch (e: IllegalArgumentException) { return e.message ?: "无法应用文字修改。" }
            if (_state.compareAndSet(ui, ui.copy(attachments = edited))) return null
        }
    }
    fun useLibraryFile(id: String, name: String, mime: String) {
        if (!GlobalSearchRepository.validId(id)) { error("无效的文件 ID。"); return }
        val scope = beginAttachment(_state.value.composerDraft.key) ?: return
        viewModelScope.launch {
            try {
                val attachment = withContext(Dispatchers.IO) {
                    requireAttachmentScope(scope)
                    val file = api.requestResource("GET", "files/$id")
                    requireAttachmentScope(scope)
                    val actualMime = file.optString("mimeType").ifBlank { mime }
                    val actualName = file.optString("name").ifBlank { name }
                    if (actualMime.startsWith("image/")) {
                        val bytes = api.downloadFile(id)
                        requireAttachmentScope(scope)
                        require(bytes.isNotEmpty()) { "图片内容为空" }
                        AttachmentImage.dataUrl(bytes).let { data -> PendingAttachment(actualName, imageDataUrl = data, wire = ChatWire.attachment(actualName, actualMime, bytes.size.toLong(), id, dataUrl = data)) }
                    } else {
                        val result = api.requestResource("GET", "files/$id/content")
                        requireAttachmentScope(scope)
                        val text = result.optString("text").take(100_000)
                        require(text.isNotBlank()) { "该文件没有可读取的文本，暂不能用于对话。" }
                        PendingAttachment(actualName, text = text, wire = ChatWire.attachment(actualName, actualMime, file.optLong("size"), id, text))
                    }
                }
                finishAttachment(scope, attachment)
            } catch (e: Exception) { failAttachment(scope, e); if (e is CancellationException) throw e }
        }
    }
    /** Same per-file path for camera, photos and documents; the batch retains one busy/scope lease. */
    private fun readDeviceAttachment(uri: Uri, scope: AttachmentLoadScope, staged: List<PendingAttachment>): PendingAttachment {
        requireAttachmentScope(scope)
        val resolver = getApplication<Application>().contentResolver
        var name = "attachment"
        resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                name = cursor.getString(0) ?: name
                if (!cursor.isNull(1)) require(cursor.getLong(1) <= MAX_ATTACHMENT) { "附件不能超过 20 MB" }
            }
        }
        val bytes = resolver.openInputStream(uri)?.use { input ->
            val output = ByteArrayOutputStream()
            val buffer = ByteArray(8192)
            var total = 0
            while (true) {
                requireAttachmentScope(scope)
                val read = input.read(buffer)
                if (read < 0) break
                total += read
                require(total <= MAX_ATTACHMENT) { "附件不能超过 20 MB" }
                output.write(buffer, 0, read)
            }
            output.toByteArray()
        } ?: throw java.io.IOException("无法读取文件")
        require(bytes.size <= MAX_ATTACHMENT) { "附件不能超过 20 MB" }
        val mime = resolver.getType(uri) ?: "application/octet-stream"
        val directory = File(getApplication<Application>().cacheDir, "uploads").apply { mkdirs() }
        val local = File(directory, "${System.nanoTime()}-${name.replace(Regex("[^\\p{L}\\p{N}._-]"), "_").take(100)}")
        return try {
            local.writeBytes(bytes)
            if (mime.startsWith("image/")) {
                require(bytes.size <= 8 * 1024 * 1024) { "图片不能超过 8 MB" }
                requireAttachmentScope(scope)
                val dataUrl = AttachmentImage.dataUrl(bytes)
                AttachmentDraft.append(staged, PendingAttachment(name, imageDataUrl = dataUrl))
                requireAttachmentScope(scope)
                val uploaded = api.uploadFile(local, mimeType = mime, displayName = name)
                requireAttachmentScope(scope)
                PendingAttachment(name, imageDataUrl = dataUrl, wire = ChatWire.attachment(name, mime, bytes.size.toLong(), uploaded.id, dataUrl = dataUrl))
            } else {
                requireAttachmentScope(scope)
                val extracted = api.extractFile(local, mime)
                requireAttachmentScope(scope)
                require(extracted.optBoolean("ok", true)) { extracted.optString("error", "文件解析失败") }
                val text = extracted.optString("text").take(100_000)
                require(text.isNotBlank()) { "该文件没有可提取的文本，请尝试其他格式。" }
                AttachmentDraft.append(staged, PendingAttachment(name, text = text))
                requireAttachmentScope(scope)
                val uploaded = api.uploadFile(local, mimeType = mime, displayName = name)
                requireAttachmentScope(scope)
                PendingAttachment(name, text = text, wire = ChatWire.attachment(name, mime, bytes.size.toLong(), uploaded.id, text))
            }
        } finally { local.delete() }
    }
    fun loadResource(path: String, key: String) {
        if (!api.isLoggedIn) { showAuth(true); return }
        _state.update { it.copy(resources = emptyList(), resourceLoading = true, resourceError = null) }
        viewModelScope.launch {
            try {
                val rows = withContext(Dispatchers.IO) {
                    val root = api.readResource(path.trimStart('/')); val array = root.optJSONArray(key)
                    (0 until (array?.length() ?: 0)).mapNotNull { index -> array?.optJSONObject(index)?.let { item ->
                        ResourceRow(item.optString("id"), item.optString("title").ifBlank { item.optString("name").ifBlank { item.optString("displayName", "未命名") } }, item.optString("description").ifBlank { item.optString("mimeType").ifBlank { item.optString("status") } })
                    } }
                }
                _state.update { it.copy(resources = rows, resourceLoading = false) }
            } catch (e: Exception) { _state.update { it.copy(resourceLoading = false, resourceError = userFacingError(e, "无法读取目录")) } }
        }
    }
    override fun onCleared() { attachmentPicker.clear(); attachmentLoad = null; api.cancelStream(); super.onCleared() }
}
