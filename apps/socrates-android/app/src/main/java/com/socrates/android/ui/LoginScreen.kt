package com.socrates.android.ui

import android.graphics.Bitmap
import android.net.Uri
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.socrates.android.data.ApiClient
import com.socrates.android.data.BrowserLoginHandoff
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.util.Locale

private enum class AuthMode { Email, Password, Code, Register, Forgot, Reset, Browser }

/** Native-first account access. The embedded browser is only an explicit login-state handoff. */
@Composable
fun AuthFlowSheet(
    onDismiss: () -> Unit,
    onAuthenticated: (JSONObject) -> Unit = {},
    baseUrl: String = ApiClient.DEFAULT_BASE_URL,
) {
    val context = LocalContext.current.applicationContext
    val authViewModel: AuthViewModel = viewModel()
    val authState by authViewModel.state.collectAsStateWithLifecycle()
    var mode by rememberSaveable { mutableStateOf(AuthMode.Email) }
    var email by rememberSaveable { mutableStateOf("") }
    var formError by rememberSaveable { mutableStateOf<String?>(null) }
    // Passwords, codes and reset tokens stay out of instance-state persistence.
    var password by remember { mutableStateOf("") }
    var confirmPassword by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var resetInput by remember { mutableStateOf("") }
    var browserTicket by rememberSaveable { mutableIntStateOf(0) }
    val browserAvailable = BrowserLoginHandoff.productionBase(baseUrl)

    fun close() {
        BrowserLogin.clear(context)
        onDismiss()
    }

    fun showMode(next: AuthMode) {
        formError = null
        authViewModel.clearMessage()
        mode = next
    }

    fun backToEmail() {
        password = ""
        confirmPassword = ""
        code = ""
        resetInput = ""
        BrowserLogin.clear(context)
        showMode(AuthMode.Email)
    }

    fun goBack() {
        when (mode) {
            AuthMode.Email -> close()
            AuthMode.Password -> backToEmail()
            AuthMode.Code, AuthMode.Register, AuthMode.Forgot -> showMode(AuthMode.Password)
            AuthMode.Reset -> showMode(AuthMode.Forgot)
            AuthMode.Browser -> backToEmail()
        }
    }

    fun validEmailOrExplain(): Boolean {
        return if (AuthValidation.validEmail(email)) {
            formError = null
            true
        } else {
            formError = "请输入有效邮箱"
            false
        }
    }

    fun submitEmail() {
        if (!validEmailOrExplain()) return
        password = ""
        confirmPassword = ""
        showMode(AuthMode.Password)
    }

    fun startCodeLogin() {
        if (!validEmailOrExplain()) return
        code = ""
        showMode(AuthMode.Code)
        authViewModel.sendCode(email.trim())
    }

    fun startBrowserHandoff() {
        if (!browserAvailable || authState.busy) return
        BrowserLogin.clear(context)
        browserTicket += 1
        showMode(AuthMode.Browser)
    }

    BackHandler { goBack() }

    Box(Modifier.fillMaxSize().background(SocratesDesign.Page).testTag("auth-flow-viewport")) {
        Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing).imePadding()) {
            AuthHeader(
                canGoBack = mode != AuthMode.Email,
                onBack = { goBack() },
                onClose = { close() },
            )
            if (mode == AuthMode.Browser) {
                key(browserTicket) {
                    BrowserLoginStateSurface(
                        baseUrl = baseUrl,
                        onAuthenticated = onAuthenticated,
                        modifier = Modifier.fillMaxWidth().weight(1f),
                    )
                }
            } else {
                BoxWithConstraints(Modifier.fillMaxWidth().weight(1f).testTag("auth-scroll-viewport")) {
                    Column(
                        Modifier.fillMaxWidth().verticalScroll(rememberScrollState())
                            .heightIn(min = maxHeight).padding(horizontal = 24.dp, vertical = 24.dp),
                        verticalArrangement = Arrangement.Center,
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Column(Modifier.widthIn(max = 400.dp).fillMaxWidth().testTag("auth-content")) {
                            val displayError = formError ?: authState.error
                            // Never reuse an input connection or field state across auth steps; an IME
                            // composition flush could otherwise carry typed text into a credential field.
                            key(mode) {
                            when (mode) {
                                AuthMode.Email -> {
                                    AuthIntro("欢迎使用 Socrates", "登录或创建账户，让思考继续。")
                                    Spacer(Modifier.height(28.dp))
                                    AuthFeedback(displayError, authState.message)
                                    SocratesField(
                                        email,
                                        { email = it; formError = null },
                                        Modifier.fillMaxWidth().testTag("auth-email-input"),
                                        enabled = !authState.busy,
                                        label = { Text("邮箱") },
                                        placeholder = { Text("name@example.com") },
                                        singleLine = true,
                                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Done),
                                        keyboardActions = KeyboardActions(onDone = { submitEmail() }),
                                    )
                                    Spacer(Modifier.height(16.dp))
                                    AuthPrimaryButton("继续", authState.busy, email.isNotBlank(), Modifier.fillMaxWidth().testTag("auth-continue")) { submitEmail() }
                                    Spacer(Modifier.height(24.dp))
                                    AuthDivider("或")
                                    Spacer(Modifier.height(16.dp))
                                    if (browserAvailable) {
                                        SocratesOutlinedButton(
                                            onClick = { startBrowserHandoff() },
                                            modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp).testTag("auth-browser-option"),
                                            enabled = !authState.busy,
                                        ) {
                                            ReferenceIcon(ReferenceGlyph.Globe, null, Modifier.size(19.dp), tint = SocratesDesign.Muted)
                                            Spacer(Modifier.width(10.dp))
                                            Text("使用浏览器登录状态", textAlign = TextAlign.Center)
                                        }
                                        Spacer(Modifier.height(12.dp))
                                        Text(
                                            "仅在复用网页已登录状态时打开安全浏览器交接；密码和验证码也可以直接在本页完成。",
                                            Modifier.fillMaxWidth(),
                                            style = MaterialTheme.typography.bodySmall,
                                            color = SocratesDesign.Muted,
                                            textAlign = TextAlign.Center,
                                        )
                                    } else {
                                        Text(
                                            "当前连接为自定义服务器，可直接使用邮箱登录；浏览器登录状态仅在生产服务器可用。",
                                            Modifier.fillMaxWidth().testTag("auth-browser-unavailable"),
                                            style = MaterialTheme.typography.bodySmall,
                                            color = SocratesDesign.Muted,
                                            textAlign = TextAlign.Center,
                                        )
                                    }
                                }

                                AuthMode.Password -> {
                                    AuthIntro("输入密码", "继续使用 ${email.trim()}")
                                    Spacer(Modifier.height(28.dp))
                                    AuthFeedback(displayError, authState.message)
                                    AuthPasswordField(
                                        value = password,
                                        onValueChange = { password = it },
                                        label = "密码",
                                        testTag = "auth-password-input",
                                        enabled = !authState.busy,
                                        imeAction = ImeAction.Done,
                                        onDone = { authViewModel.login(email.trim(), password, onAuthenticated) },
                                    )
                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                                        SocratesTextButton(onClick = { showMode(AuthMode.Forgot) }, enabled = !authState.busy) {
                                            Text("忘记密码？", color = SocratesDesign.Link)
                                        }
                                    }
                                    AuthPrimaryButton("继续", authState.busy, password.isNotBlank(), Modifier.fillMaxWidth().testTag("auth-password-continue")) {
                                        authViewModel.login(email.trim(), password, onAuthenticated)
                                    }
                                    Spacer(Modifier.height(12.dp))
                                    SocratesOutlinedButton(
                                        onClick = { startCodeLogin() },
                                        modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp).testTag("auth-use-code"),
                                        enabled = !authState.busy,
                                    ) { Text("使用邮箱验证码", textAlign = TextAlign.Center) }
                                    Spacer(Modifier.height(14.dp))
                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                                        Text("还没有账户？", style = MaterialTheme.typography.bodySmall, color = SocratesDesign.Muted)
                                        SocratesTextButton(onClick = {
                                            confirmPassword = ""
                                            showMode(AuthMode.Register)
                                        }, enabled = !authState.busy) { Text("创建账户", color = SocratesDesign.Link) }
                                    }
                                }

                                AuthMode.Code -> {
                                    AuthIntro("输入邮箱验证码", "验证码已发送至 ${email.trim()}，10 分钟内有效。")
                                    Spacer(Modifier.height(28.dp))
                                    AuthFeedback(displayError, authState.message)
                                    SocratesField(
                                        code,
                                        { input -> code = input.filter(::asciiAlphaNumeric).take(8).uppercase(Locale.ROOT) },
                                        Modifier.fillMaxWidth().testTag("auth-code-input"),
                                        enabled = !authState.busy,
                                        label = { Text("验证码") },
                                        placeholder = { Text("8 位验证码") },
                                        singleLine = true,
                                        keyboardOptions = KeyboardOptions(
                                            capitalization = KeyboardCapitalization.Characters,
                                            keyboardType = KeyboardType.Ascii,
                                            imeAction = ImeAction.Done,
                                        ),
                                        keyboardActions = KeyboardActions(onDone = { authViewModel.loginCode(email.trim(), code, onAuthenticated) }),
                                    )
                                    Spacer(Modifier.height(16.dp))
                                    AuthPrimaryButton("验证并登录", authState.busy, code.length == 8, Modifier.fillMaxWidth().testTag("auth-code-continue")) {
                                        authViewModel.loginCode(email.trim(), code, onAuthenticated)
                                    }
                                    Spacer(Modifier.height(8.dp))
                                    SocratesTextButton(
                                        onClick = { authViewModel.sendCode(email.trim()) },
                                        modifier = Modifier.fillMaxWidth().testTag("auth-resend-code"),
                                        enabled = !authState.busy && authState.cooldown == 0,
                                    ) {
                                        Text(if (authState.cooldown > 0) "重新发送（${authState.cooldown}s）" else "重新发送验证码", textAlign = TextAlign.Center)
                                    }
                                }

                                AuthMode.Register -> {
                                    AuthIntro("创建账户", "使用 ${email.trim()} 创建 Socrates 账户。")
                                    Spacer(Modifier.height(28.dp))
                                    AuthFeedback(displayError, authState.message)
                                    AuthPasswordField(
                                        value = password,
                                        onValueChange = { password = it },
                                        label = "密码（8–64 位）",
                                        testTag = "auth-register-password",
                                        enabled = !authState.busy,
                                        imeAction = ImeAction.Next,
                                    )
                                    Spacer(Modifier.height(12.dp))
                                    AuthPasswordField(
                                        value = confirmPassword,
                                        onValueChange = { confirmPassword = it },
                                        label = "确认密码",
                                        testTag = "auth-register-confirm",
                                        enabled = !authState.busy,
                                        imeAction = ImeAction.Done,
                                        onDone = { authViewModel.register(email.trim(), password, confirmPassword) },
                                    )
                                    Spacer(Modifier.height(16.dp))
                                    AuthPrimaryButton("创建账户", authState.busy, password.isNotBlank() && confirmPassword.isNotBlank(), Modifier.fillMaxWidth().testTag("auth-register-submit")) {
                                        authViewModel.register(email.trim(), password, confirmPassword)
                                    }
                                    Spacer(Modifier.height(8.dp))
                                    SocratesTextButton(
                                        onClick = { authViewModel.resendVerification(email.trim()) },
                                        modifier = Modifier.fillMaxWidth(),
                                        enabled = !authState.busy && authState.cooldown == 0,
                                    ) { Text(if (authState.cooldown > 0) "重新发送验证邮件（${authState.cooldown}s）" else "重新发送验证邮件", textAlign = TextAlign.Center) }
                                    SocratesTextButton(onClick = { showMode(AuthMode.Password) }, modifier = Modifier.fillMaxWidth(), enabled = !authState.busy) {
                                        Text("已验证？使用密码登录", color = SocratesDesign.Link, textAlign = TextAlign.Center)
                                    }
                                }

                                AuthMode.Forgot -> {
                                    AuthIntro("找回密码", "重置链接将发送至 ${email.trim()}。")
                                    Spacer(Modifier.height(28.dp))
                                    AuthFeedback(displayError, authState.message)
                                    AuthPrimaryButton("发送重置邮件", authState.busy, AuthValidation.validEmail(email), Modifier.fillMaxWidth().testTag("auth-forgot-submit")) {
                                        authViewModel.forgotPassword(email.trim())
                                    }
                                    Spacer(Modifier.height(8.dp))
                                    SocratesTextButton(onClick = { showMode(AuthMode.Reset) }, modifier = Modifier.fillMaxWidth(), enabled = !authState.busy) {
                                        Text("已有重置链接？粘贴并设置新密码", color = SocratesDesign.Link, textAlign = TextAlign.Center)
                                    }
                                }

                                AuthMode.Reset -> {
                                    AuthIntro("设置新密码", "粘贴邮件中的重置链接或令牌。")
                                    Spacer(Modifier.height(28.dp))
                                    AuthFeedback(displayError, authState.message)
                                    SocratesField(
                                        resetInput,
                                        { resetInput = it },
                                        Modifier.fillMaxWidth().testTag("auth-reset-token"),
                                        enabled = !authState.busy,
                                        label = { Text("重置链接或令牌") },
                                        singleLine = false,
                                        minLines = 2,
                                        maxLines = 4,
                                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Next),
                                    )
                                    Spacer(Modifier.height(12.dp))
                                    AuthPasswordField(
                                        value = password,
                                        onValueChange = { password = it },
                                        label = "新密码（8–64 位）",
                                        testTag = "auth-reset-password",
                                        enabled = !authState.busy,
                                        imeAction = ImeAction.Next,
                                    )
                                    Spacer(Modifier.height(12.dp))
                                    AuthPasswordField(
                                        value = confirmPassword,
                                        onValueChange = { confirmPassword = it },
                                        label = "确认新密码",
                                        testTag = "auth-reset-confirm",
                                        enabled = !authState.busy,
                                        imeAction = ImeAction.Done,
                                        onDone = {
                                            authViewModel.resetPassword(AuthValidation.resetToken(resetInput), password, confirmPassword)
                                        },
                                    )
                                    Spacer(Modifier.height(16.dp))
                                    AuthPrimaryButton("重置密码", authState.busy, resetInput.isNotBlank() && password.isNotBlank() && confirmPassword.isNotBlank(), Modifier.fillMaxWidth().testTag("auth-reset-submit")) {
                                        authViewModel.resetPassword(AuthValidation.resetToken(resetInput), password, confirmPassword)
                                    }
                                    Spacer(Modifier.height(8.dp))
                                    SocratesTextButton(onClick = { showMode(AuthMode.Password) }, modifier = Modifier.fillMaxWidth(), enabled = !authState.busy) {
                                        Text("返回密码登录", color = SocratesDesign.Link, textAlign = TextAlign.Center)
                                    }
                                }

                                AuthMode.Browser -> Unit
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AuthHeader(canGoBack: Boolean, onBack: () -> Unit, onClose: () -> Unit) {
    Box(Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = 16.dp).testTag("auth-header")) {
        if (canGoBack) {
            SocratesIconButton(onClick = onBack, modifier = Modifier.align(Alignment.CenterStart).testTag("auth-back")) {
                ReferenceIcon(ReferenceGlyph.ChevronLeft, "返回", tint = SocratesDesign.Ink)
            }
        }
        SocratesIconButton(onClick = onClose, modifier = Modifier.align(Alignment.CenterEnd).testTag("auth-close")) {
            ReferenceIcon(ReferenceGlyph.Close, "关闭登录", tint = SocratesDesign.Ink)
        }
    }
}

@Composable
private fun AuthIntro(title: String, subtitle: String) {
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
        BrandMark(Modifier.size(44.dp).testTag("auth-brand"), tint = SocratesDesign.Ink)
        Spacer(Modifier.height(18.dp))
        Text(
            title,
            modifier = Modifier.fillMaxWidth().semantics { heading() },
            style = MaterialTheme.typography.headlineMedium.copy(fontSize = 30.sp, lineHeight = 38.sp),
            fontWeight = FontWeight.SemiBold,
            color = SocratesDesign.Ink,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(10.dp))
        Text(
            subtitle,
            modifier = Modifier.fillMaxWidth(),
            style = MaterialTheme.typography.bodyLarge,
            color = SocratesDesign.Muted,
            textAlign = TextAlign.Center,
        )
    }
}

@Composable
private fun AuthFeedback(error: String?, message: String?) {
    if (error != null) {
        Text(
            error,
            modifier = Modifier.fillMaxWidth().padding(bottom = 14.dp)
                .semantics { liveRegion = LiveRegionMode.Assertive },
            style = MaterialTheme.typography.bodyMedium,
            color = SocratesDesign.Danger,
            textAlign = TextAlign.Center,
        )
    } else if (message != null) {
        Text(
            message,
            modifier = Modifier.fillMaxWidth().padding(bottom = 14.dp)
                .semantics { liveRegion = LiveRegionMode.Polite },
            style = MaterialTheme.typography.bodyMedium,
            color = SocratesDesign.Link,
            textAlign = TextAlign.Center,
        )
    }
}

@Composable
private fun AuthPrimaryButton(
    label: String,
    busy: Boolean,
    enabled: Boolean,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    SocratesButton(
        onClick = onClick,
        modifier = modifier.heightIn(min = 52.dp),
        enabled = enabled && !busy,
        shape = CircleShape,
        contentPadding = PaddingValues(horizontal = 20.dp, vertical = 14.dp),
    ) {
        if (busy) {
            SocratesSpinner(Modifier.size(18.dp), color = SocratesDesign.OnAccent)
            Spacer(Modifier.width(10.dp))
        }
        Text(label, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
    }
}

@Composable
private fun AuthDivider(label: String) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        SocratesDivider(Modifier.weight(1f))
        Text(label, Modifier.padding(horizontal = 12.dp), style = MaterialTheme.typography.bodySmall, color = SocratesDesign.Muted)
        SocratesDivider(Modifier.weight(1f))
    }
}

@Composable
private fun AuthPasswordField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    testTag: String,
    enabled: Boolean,
    imeAction: ImeAction,
    onDone: (() -> Unit)? = null,
) {
    var visible by remember { mutableStateOf(false) }
    SocratesField(
        value,
        onValueChange,
        Modifier.fillMaxWidth().testTag(testTag),
        enabled = enabled,
        label = { Text(label) },
        singleLine = true,
        visualTransformation = if (visible) VisualTransformation.None else PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = imeAction),
        keyboardActions = KeyboardActions(onDone = { onDone?.invoke() }),
        trailingIcon = {
            SocratesIconButton(onClick = { visible = !visible }, enabled = enabled) {
                ReferenceIcon(
                    if (visible) ReferenceGlyph.EyeOff else ReferenceGlyph.Eye,
                    if (visible) "隐藏密码" else "显示密码",
                    Modifier.size(18.dp),
                    tint = SocratesDesign.Muted,
                )
            }
        },
    )
}

private fun asciiAlphaNumeric(value: Char): Boolean =
    value in 'A'..'Z' || value in 'a'..'z' || value in '0'..'9'

/** Explicit browser-login-state handoff. Credentials still never enter Android-owned storage. */
@Composable
private fun BrowserLoginStateSurface(
    baseUrl: String,
    onAuthenticated: (JSONObject) -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current.applicationContext
    val scope = rememberCoroutineScope()
    var loginUrl by rememberSaveable(baseUrl) { mutableStateOf("") }
    var error by rememberSaveable(baseUrl) { mutableStateOf<String?>(null) }
    var currentHost by remember { mutableStateOf("app.topodrive.top") }
    var progress by remember { mutableIntStateOf(0) }
    var exchanging by remember { mutableStateOf(false) }
    var completed by remember { mutableStateOf(false) }
    var retry by remember { mutableIntStateOf(0) }

    fun acceptCallback(raw: String) {
        if (exchanging || completed) return
        val accepted = BrowserLogin.consume(context, Uri.parse(raw))
        if (accepted == null) {
            error = "登录回调无效、已使用或已过期，请重新发起登录。"
            return
        }
        exchanging = true
        error = null
        scope.launch {
            try {
                val user = withContext(Dispatchers.IO) {
                    ApiClient(context).exchangeBrowserLogin(accepted.code, accepted.verifier)
                }
                completed = true
                onAuthenticated(user)
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                exchanging = false
                error = "登录凭据交换失败。请返回并使用邮箱登录，或重新尝试浏览器登录状态。"
            }
        }
    }

    LaunchedEffect(baseUrl, retry) {
        loginUrl = ""
        if (!BrowserLoginHandoff.productionBase(baseUrl)) {
            error = "浏览器登录状态仅支持生产服务器；当前服务器可直接使用邮箱登录。"
            return@LaunchedEffect
        }
        try {
            val prepared = withContext(Dispatchers.IO) { BrowserLogin.prepare(context, baseUrl) }
            loginUrl = prepared
            error = null
        } catch (_: Exception) {
            error = "无法安全创建登录状态请求，请重试。"
        }
    }

    Column(modifier.fillMaxSize().testTag("embedded-login-viewport")) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 40.dp).padding(horizontal = 20.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            ReferenceIcon(ReferenceGlyph.Globe, null, Modifier.size(18.dp), tint = SocratesDesign.Muted)
            Spacer(Modifier.width(8.dp))
            Text("浏览器登录状态", style = MaterialTheme.typography.bodyMedium, color = SocratesDesign.Ink)
            Spacer(Modifier.width(10.dp))
            Text(
                if (exchanging) "正在完成登录" else currentHost,
                Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite },
                style = MaterialTheme.typography.bodySmall,
                color = SocratesDesign.Muted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                textAlign = TextAlign.End,
            )
        }
        val shownProgress = if (exchanging || completed) 1f else progress / 100f
        val animatedProgress by animateFloatAsState(shownProgress, SocratesMotion.enter(SocratesMotion.MediumMillis), label = "login progress")
        Box(Modifier.fillMaxWidth().height(2.dp).background(SocratesDesign.LineSubtle).testTag("embedded-login-progress")) {
            Box(Modifier.fillMaxWidth(animatedProgress.coerceIn(0f, 1f)).fillMaxHeight().background(SocratesDesign.Accent))
        }
        error?.let {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    it,
                    Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Assertive },
                    style = MaterialTheme.typography.bodyMedium,
                    color = SocratesDesign.Danger,
                )
                SocratesTextButton(onClick = { retry += 1 }, enabled = !exchanging) { Text("重试") }
            }
        }
        Box(Modifier.fillMaxWidth().weight(1f).testTag("embedded-login-host")) {
            when {
                loginUrl.isBlank() -> LoginLoading(error != null)
                else -> key(retry) {
                    AndroidView(
                        factory = { viewContext ->
                            WebView(viewContext).apply {
                                layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                                settings.javaScriptEnabled = true
                                settings.domStorageEnabled = true
                                settings.cacheMode = WebSettings.LOAD_DEFAULT
                                settings.allowFileAccess = false
                                settings.allowContentAccess = false
                                settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                                settings.mediaPlaybackRequiresUserGesture = true
                                settings.safeBrowsingEnabled = true
                                settings.useWideViewPort = true
                                settings.loadWithOverviewMode = true
                                settings.setSupportMultipleWindows(false)
                                CookieManager.getInstance().setAcceptCookie(true)
                                CookieManager.getInstance().setAcceptThirdPartyCookies(this, false)
                                webViewClient = object : WebViewClient() {
                                    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                                        val uri = request.url
                                        if (request.isForMainFrame && isAndroidLoginCallback(uri)) {
                                            view.stopLoading()
                                            acceptCallback(uri.toString())
                                            return true
                                        }
                                        return uri.scheme != "https"
                                    }

                                    override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                                        val uri = Uri.parse(url)
                                        if (isAndroidLoginCallback(uri)) {
                                            view.stopLoading()
                                            acceptCallback(url)
                                            return
                                        }
                                        currentHost = uri.host?.takeIf { it.isNotBlank() } ?: currentHost
                                        progress = 8
                                    }

                                    override fun onPageFinished(view: WebView, url: String) {
                                        progress = 100
                                        Uri.parse(url).host?.takeIf { it.isNotBlank() }?.let { currentHost = it }
                                    }

                                    override fun onReceivedError(view: WebView, request: WebResourceRequest, failure: WebResourceError) {
                                        if (request.isForMainFrame) {
                                            error = "登录状态页面加载失败，请检查网络后重试。"
                                        }
                                    }
                                }
                                webChromeClient = object : WebChromeClient() {
                                    override fun onProgressChanged(view: WebView, newProgress: Int) {
                                        progress = newProgress.coerceIn(0, 100)
                                    }
                                }
                                // Let Compose finish sizing the embedded view before Chromium lays
                                // out its document; loading in the factory can race the first frame.
                                post { loadUrl(loginUrl) }
                            }
                        },
                        modifier = Modifier.fillMaxSize().testTag("embedded-login-webview"),
                        onRelease = { it.destroy() },
                    )
                }
            }
            if (exchanging) {
                Column(
                    Modifier.fillMaxSize().background(SocratesDesign.Page.copy(alpha = .82f)),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center,
                ) {
                    BrandLoading(size = 44.dp)
                    Spacer(Modifier.height(14.dp))
                    Text("正在安全返回 Socrates…", color = SocratesDesign.Ink, style = MaterialTheme.typography.bodyMedium)
                }
            }
        }
    }
}

@Composable
private fun LoginLoading(hasError: Boolean) {
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        BrandLoading(size = 44.dp)
        Spacer(Modifier.height(14.dp))
        Text(
            if (hasError) "无法打开登录状态页" else "正在读取浏览器登录状态…",
            color = if (hasError) SocratesDesign.Muted else SocratesDesign.Ink,
            style = MaterialTheme.typography.bodyMedium,
        )
    }
}

private fun isAndroidLoginCallback(uri: Uri): Boolean =
    uri.scheme == "https" && uri.encodedAuthority == "app.topodrive.top" &&
        uri.encodedPath == "/auth/android/callback"
