package com.socrates.android.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.socrates.android.data.ApiClient
import com.socrates.android.data.AuthOperations
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.util.Locale

data class AuthUiState(
    val busy: Boolean = false,
    val error: String? = null,
    val message: String? = null,
    val cooldown: Int = 0,
    val user: JSONObject? = null,
    val usage: JSONObject? = null,
)

class AuthViewModel(app: Application) : AndroidViewModel(app) {
    private val connectionPreferences = app.getSharedPreferences("socrates_native_settings", 0)
    // Recreate the lightweight facade per operation: the persisted base URL may change while this ViewModel lives.
    // Auth must target the same user-configured connection as chat; otherwise the screen can advertise a
    // custom server while credentials are sent to production.
    private val ops get() = AuthOperations(ApiClient(getApplication<Application>(),
        connectionPreferences.getString("baseUrl", ApiClient.DEFAULT_BASE_URL) ?: ApiClient.DEFAULT_BASE_URL))
    private val mutable = MutableStateFlow(AuthUiState())
    val state = mutable.asStateFlow()

    private fun emailValid(email: String) = AuthValidation.validEmail(email)
    private fun passValid(password: String) = AuthValidation.validPassword(password)

    private fun run(message: String? = null, action: suspend () -> Unit) {
        if (mutable.value.busy) return
        mutable.update { it.copy(busy = true, error = null, message = null) }
        viewModelScope.launch {
            try {
                action()
                mutable.update { it.copy(busy = false, message = message) }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (e: Exception) {
                mutable.update { it.copy(busy = false, error = e.message ?: "请求失败") }
            }
        }
    }

    private fun startCooldown() {
        mutable.update { it.copy(cooldown = 60) }
        viewModelScope.launch {
            while (mutable.value.cooldown > 0) {
                delay(1000)
                mutable.update { it.copy(cooldown = (it.cooldown - 1).coerceAtLeast(0)) }
            }
        }
    }

    fun login(email: String, password: String, onSuccess: (JSONObject) -> Unit) {
        if (!emailValid(email) || password.isBlank()) {
            mutable.update { it.copy(error = "请输入有效邮箱和密码", message = null) }
            return
        }
        run {
            val user = withContext(Dispatchers.IO) { ops.login(email.trim(), password) }
            mutable.update { it.copy(user = user) }
            onSuccess(user)
        }
    }

    fun loginCode(email: String, code: String, onSuccess: (JSONObject) -> Unit) {
        val normalizedCode = code.trim().uppercase(Locale.ROOT)
        if (!emailValid(email) || !AuthValidation.validCode(normalizedCode)) {
            mutable.update { it.copy(error = "请输入有效邮箱和 8 位验证码", message = null) }
            return
        }
        run {
            val user = withContext(Dispatchers.IO) { ops.loginWithCode(email.trim(), normalizedCode) }
            mutable.update { it.copy(user = user) }
            onSuccess(user)
        }
    }

    fun register(email: String, password: String, confirm: String) {
        if (!emailValid(email) || !passValid(password) || password != confirm) {
            mutable.update { it.copy(error = "请检查邮箱；密码需为 8–64 位且两次输入一致", message = null) }
            return
        }
        run("注册已提交。请查收邮箱并完成验证，然后使用密码登录。") {
            withContext(Dispatchers.IO) { ops.register(email.trim(), password) }
        }
    }

    fun resendVerification(email: String) {
        if (!emailValid(email)) {
            mutable.update { it.copy(error = "请输入有效邮箱", message = null) }
            return
        }
        if (mutable.value.cooldown > 0) return
        run("如该邮箱有待验证注册，验证邮件将重新发送。") {
            withContext(Dispatchers.IO) { ops.resendVerification(email.trim()) }
            startCooldown()
        }
    }

    fun sendCode(email: String) {
        if (!emailValid(email)) {
            mutable.update { it.copy(error = "请输入有效邮箱", message = null) }
            return
        }
        if (mutable.value.cooldown > 0) return
        run("验证码已发送，请查收邮箱。") {
            withContext(Dispatchers.IO) { ops.sendCode(email.trim()) }
            startCooldown()
        }
    }

    fun forgotPassword(email: String) {
        if (!emailValid(email)) {
            mutable.update { it.copy(error = "请输入有效邮箱", message = null) }
            return
        }
        run("如该邮箱已注册，密码重置邮件将发送至该地址。") {
            withContext(Dispatchers.IO) { ops.forgotPassword(email.trim()) }
        }
    }

    fun resetPassword(token: String, password: String, confirm: String) {
        if (token.isBlank() || !passValid(password) || password != confirm) {
            mutable.update { it.copy(error = "重置链接无效，或密码需为 8–64 位且两次输入一致", message = null) }
            return
        }
        run("密码已重置，请使用新密码登录。") {
            withContext(Dispatchers.IO) { ops.resetPassword(token, password) }
        }
    }

    fun loadAccount() {
        mutable.update { it.copy(user = null, usage = null) }
        run {
            val result = withContext(Dispatchers.IO) { ops.usage() }
            mutable.update { it.copy(user = result.optJSONObject("user"), usage = result) }
        }
    }

    fun changePassword(old: String, new: String, confirm: String) {
        if (old.isBlank() || !passValid(new) || new != confirm) {
            mutable.update { it.copy(error = "请检查当前密码；新密码需为 8–64 位且两次输入一致", message = null) }
            return
        }
        run("密码已更新。") {
            withContext(Dispatchers.IO) { ops.changePassword(old, new) }
        }
    }

    fun clearMessage() {
        mutable.update { it.copy(message = null, error = null) }
    }
}
