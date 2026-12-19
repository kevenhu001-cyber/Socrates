package com.socrates.android.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.socrates.android.data.ApiClient
import com.socrates.android.data.AuthOperations
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

data class AuthUiState(
    val busy: Boolean = false,
    val error: String? = null,
    val message: String? = null,
    val user: JSONObject? = null,
    val usage: JSONObject? = null,
)

/** Account profile/security operations. Sign-in itself is browser-only —
 *  the login sheet hands off to the production web flow (ADR 0029). */
class AuthViewModel(app: Application) : AndroidViewModel(app) {
    private val ops get() = AuthOperations(ApiClient(getApplication<Application>()))
    private val mutable = MutableStateFlow(AuthUiState())
    val state = mutable.asStateFlow()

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
