package com.socrates.android.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.socrates.android.R

/** Native mobile authentication. Password and email-code sign-in use the mobile
 * token endpoints directly; GitHub/Google use the server's custom-scheme OAuth
 * contract and a one-time exchange token. No WebView and no production App Link
 * verification are involved. */
@Composable
fun AuthFlowSheet(
    onDismiss: () -> Unit,
    onPasswordLogin: (email: String, password: String) -> Unit = { _, _ -> },
    onSendCode: (email: String) -> Unit = {},
    onCodeLogin: (email: String, code: String) -> Unit = { _, _ -> },
    onMfaVerify: (code: String) -> Unit = {},
    onOAuth: (provider: String) -> Unit = {},
    onRegister: (email: String, password: String) -> Unit = { _, _ -> },
    onReset: () -> Unit = {},
    busy: Boolean = false,
    error: String? = null,
    message: String? = null,
    mfaRequired: Boolean = false,
) {
    fun close() {
        onReset()
        onDismiss()
    }

    BackHandler(enabled = !busy) { close() }

    Box(Modifier.fillMaxSize().background(SocratesDesign.ChatPage).testTag("auth-flow-viewport")) {
        Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing)) {
            AuthHeader(onClose = ::close, busy = busy)
            NativeLoginSurface(
                busy = busy,
                error = error,
                message = message,
                mfaRequired = mfaRequired,
                onPasswordLogin = onPasswordLogin,
                onSendCode = onSendCode,
                onCodeLogin = onCodeLogin,
                onMfaVerify = onMfaVerify,
                onOAuth = onOAuth,
                onRegister = onRegister,
                modifier = Modifier.fillMaxWidth().weight(1f),
            )
        }
    }
}

@Composable
private fun AuthHeader(onClose: () -> Unit, busy: Boolean) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 12.dp).testTag("auth-header"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        SocratesHeaderButton(onClose, "关闭登录", Modifier.testTag("auth-close"), enabled = !busy) {
            ReferenceIcon(ReferenceGlyph.Back, null, Modifier.size(22.dp), tint = SocratesDesign.Ink)
        }
        Spacer(Modifier.width(8.dp))
        BrandMark(Modifier.size(26.dp).testTag("auth-brand"), animated = busy)
        Spacer(Modifier.width(8.dp))
        Text("Socrates", style = MaterialTheme.typography.titleLarge, color = SocratesDesign.Ink)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun NativeLoginSurface(
    busy: Boolean,
    error: String?,
    message: String?,
    mfaRequired: Boolean,
    onPasswordLogin: (String, String) -> Unit,
    onSendCode: (String) -> Unit,
    onCodeLogin: (String, String) -> Unit,
    onMfaVerify: (String) -> Unit,
    onOAuth: (String) -> Unit,
    onRegister: (String, String) -> Unit,
    modifier: Modifier = Modifier,
) {
    var email by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var passwordVisible by remember { mutableStateOf(false) }
    var emailCode by remember { mutableStateOf("") }
    var mfaCode by remember { mutableStateOf("") }
    var codeMode by rememberSaveable { mutableStateOf(false) }
    var registerMode by rememberSaveable { mutableStateOf(false) }
    val focus = LocalFocusManager.current

    val cleanEmail = email.trim()
    val cleanEmailCode = emailCode.trim().uppercase()
    val cleanMfa = mfaCode.trim()
    val validEmail = AuthValidation.validEmail(cleanEmail)
    val codeEnabled = !busy && validEmail
    val primaryEnabled = !busy && when {
        mfaRequired -> AuthValidation.validMfaCode(cleanMfa)
        registerMode -> validEmail && AuthValidation.validPassword(password)
        codeMode -> validEmail && AuthValidation.validCode(cleanEmailCode)
        else -> validEmail && password.isNotBlank()
    }
    val primaryAction = {
        focus.clearFocus()
        when {
            mfaRequired -> onMfaVerify(cleanMfa)
            registerMode -> onRegister(cleanEmail, password)
            codeMode -> onCodeLogin(cleanEmail, cleanEmailCode)
            else -> onPasswordLogin(cleanEmail, password)
        }
    }
    val sendCode = {
        focus.clearFocus()
        onSendCode(cleanEmail)
    }
    fun openCodeMode(code: Boolean) {
        focus.clearFocus()
        password = ""
        passwordVisible = false
        emailCode = ""
        codeMode = code
        registerMode = false
    }

    val scroll = rememberScrollState()
    LaunchedEffect(codeMode, registerMode, mfaRequired) { scroll.scrollTo(0) }
    BoxWithConstraints(modifier.fillMaxWidth().testTag("native-login-surface"), contentAlignment = Alignment.TopCenter) {
        val compact = maxHeight < 650.dp
        val gap = if (compact) 10.dp else 12.dp
        Column(
            Modifier.widthIn(max = 420.dp).fillMaxWidth().verticalScroll(scroll)
                .padding(horizontal = 24.dp, vertical = if (compact) 10.dp else 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(
                when {
                    mfaRequired -> "两步验证"
                    registerMode -> "创建账户"
                    codeMode -> "邮箱验证码登录"
                    else -> "欢迎回来"
                },
                Modifier.semantics { heading() },
                style = MaterialTheme.typography.headlineMedium.copy(fontSize = if (compact) 26.sp else 30.sp),
                fontWeight = FontWeight.SemiBold,
                color = SocratesDesign.Ink,
                textAlign = TextAlign.Center,
            )
            if (mfaRequired || registerMode || codeMode) {
                Spacer(Modifier.height(6.dp))
                Text(
                    if (mfaRequired) "输入身份验证器验证码或一次性恢复码。"
                    else if (registerMode) "验证邮件会发到你的邮箱，完成验证后即可登录。"
                    else "输入邮箱，获取并验证登录验证码。",
                    style = MaterialTheme.typography.bodyMedium,
                    color = SocratesDesign.Muted,
                    textAlign = TextAlign.Center,
                )
            }
            Spacer(Modifier.height(if (compact) 14.dp else 22.dp))

            if (!mfaRequired && !registerMode && !codeMode) {
                Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OAuthButton("使用 GitHub 登录", "github", busy, onOAuth, Modifier.testTag("native-login-github"))
                    OAuthButton("使用 Google 登录", "google", busy, onOAuth, Modifier.testTag("native-login-google"))
                }
                Spacer(Modifier.height(gap))
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.weight(1f).height(1.dp).background(SocratesDesign.LineSubtle))
                    Text("或", Modifier.padding(horizontal = 12.dp), style = MaterialTheme.typography.bodySmall, color = SocratesDesign.Muted)
                    Box(Modifier.weight(1f).height(1.dp).background(SocratesDesign.LineSubtle))
                }
                Spacer(Modifier.height(gap))
            }

            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(gap)) {
                if (!mfaRequired) {
                    SocratesField(
                        value = email,
                        onValueChange = { email = it },
                        modifier = Modifier.fillMaxWidth().testTag("native-login-email"),
                        enabled = !busy,
                        label = { Text("邮箱") },
                        placeholder = { Text("name@example.com") },
                        singleLine = true,
                        shape = RoundedCornerShape(14.dp),
                        quiet = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
                    )
                    if (!codeMode || registerMode) {
                        SocratesField(
                            value = password,
                            onValueChange = { password = it },
                            modifier = Modifier.fillMaxWidth().testTag("native-login-password"),
                            enabled = !busy,
                            label = { Text("密码") },
                            placeholder = { Text("输入密码") },
                            singleLine = true,
                            shape = RoundedCornerShape(14.dp),
                            quiet = true,
                            visualTransformation = if (passwordVisible) VisualTransformation.None else PasswordVisualTransformation(),
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                            keyboardActions = KeyboardActions(onDone = { if (primaryEnabled) primaryAction() }),
                            trailingIcon = {
                                val description = if (passwordVisible) "隐藏密码" else "显示密码"
                                Box(
                                    Modifier.size(48.dp).clip(CircleShape)
                                        .clickable(enabled = !busy, role = Role.Button) { passwordVisible = !passwordVisible }
                                        .semantics { this.contentDescription = description }
                                        .testTag("native-login-password-visibility"),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    ReferenceIcon(if (passwordVisible) ReferenceGlyph.EyeOff else ReferenceGlyph.Eye, null,
                                        Modifier.size(20.dp), tint = SocratesDesign.Muted)
                                }
                            },
                        )
                    } else {
                        val codeField: @Composable (Modifier) -> Unit = { fieldModifier ->
                            SocratesField(
                                value = emailCode,
                                onValueChange = { emailCode = it.filter(Char::isLetterOrDigit).take(8) },
                                modifier = fieldModifier.testTag("native-login-email-code"),
                                enabled = !busy,
                                label = { Text("邮箱验证码") },
                                placeholder = { Text("8 位验证码") },
                                singleLine = true, shape = RoundedCornerShape(14.dp), quiet = true,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Done),
                                keyboardActions = KeyboardActions(onDone = { if (primaryEnabled) primaryAction() }),
                            )
                        }
                        val sendButton: @Composable (Modifier) -> Unit = { buttonModifier ->
                            SocratesButton(
                                onClick = sendCode, enabled = codeEnabled,
                                modifier = buttonModifier.heightIn(min = 48.dp).testTag("native-login-send-code"),
                                containerColor = SocratesDesign.PhoneControl, contentColor = SocratesDesign.Ink,
                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp),
                            ) { Text("发送验证码", style = MaterialTheme.typography.bodyMedium) }
                        }
                        BoxWithConstraints(Modifier.fillMaxWidth()) {
                            if (maxWidth >= 300.dp && LocalDensity.current.fontScale <= 1.3f) {
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Bottom) {
                                    codeField(Modifier.weight(1f))
                                    sendButton(Modifier)
                                }
                            } else {
                                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    codeField(Modifier.fillMaxWidth())
                                    sendButton(Modifier.fillMaxWidth())
                                }
                            }
                        }
                    }
                } else {
                    SocratesField(
                        value = mfaCode,
                        onValueChange = {
                            mfaCode = it.filter { c -> c.isDigit() || c in 'a'..'f' || c in 'A'..'F' || c == '-' }
                                .take(11).uppercase()
                        },
                        modifier = Modifier.fillMaxWidth().testTag("native-login-mfa-code"),
                        enabled = !busy, label = { Text("身份验证器验证码") },
                        placeholder = { Text("6 位数字或恢复码") },
                        singleLine = true, shape = RoundedCornerShape(14.dp), quiet = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Done),
                        keyboardActions = KeyboardActions(onDone = { if (primaryEnabled) primaryAction() }),
                    )
                }
                AuthStatus(error, message)
                SocratesButton(
                    onClick = primaryAction,
                    enabled = primaryEnabled,
                    modifier = Modifier.fillMaxWidth().heightIn(min = 50.dp).testTag("native-login-primary"),
                    shape = CircleShape,
                    containerColor = SocratesDesign.Ink,
                    contentColor = SocratesDesign.Page,
                    contentPadding = PaddingValues(horizontal = 16.dp, vertical = 10.dp),
                ) {
                    if (busy) {
                        SocratesSpinner(Modifier.size(20.dp), color = SocratesDesign.Disabled)
                        Spacer(Modifier.width(10.dp))
                    }
                    Text(
                        when {
                            busy -> if (registerMode) "正在创建" else "正在验证"
                            mfaRequired -> "验证并登录"
                            registerMode -> "创建账户"
                            codeMode -> "验证并登录"
                            else -> "登录"
                        },
                        style = MaterialTheme.typography.titleSmall,
                        textAlign = TextAlign.Center,
                    )
                }
            }

            if (!mfaRequired) {
                Spacer(Modifier.height(4.dp))
                FlowRow(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                ) {
                    if (!registerMode) {
                        SocratesTextButton(
                            onClick = { openCodeMode(!codeMode) },
                            modifier = Modifier.testTag(if (codeMode) "native-login-method-password" else "native-login-method-code"),
                            enabled = !busy,
                            contentPadding = PaddingValues(horizontal = 6.dp, vertical = 10.dp),
                        ) {
                            Text(if (codeMode) "返回密码登录" else "邮箱验证码登录", style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                    SocratesTextButton(
                        onClick = {
                            focus.clearFocus()
                            registerMode = !registerMode
                            codeMode = false
                            password = ""
                            passwordVisible = false
                            emailCode = ""
                        },
                        modifier = Modifier.testTag("native-login-toggle-register"),
                        enabled = !busy,
                        contentPadding = PaddingValues(horizontal = 6.dp, vertical = 10.dp),
                    ) {
                        Text(if (registerMode) "已有账户？登录" else "创建账户", style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }
        }
    }
}

@Composable
private fun OAuthButton(label: String, provider: String, busy: Boolean, onOAuth: (String) -> Unit, modifier: Modifier = Modifier) {
    SocratesButton(
        onClick = { onOAuth(provider) },
        enabled = !busy,
        modifier = modifier.fillMaxWidth().heightIn(min = 48.dp),
        containerColor = SocratesDesign.PhoneControl,
        contentColor = SocratesDesign.Ink,
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 10.dp),
    ) {
        Icon(
            painterResource(if (provider == "github") R.drawable.connector_mark_github else R.drawable.auth_google_mark),
            contentDescription = null,
            modifier = Modifier.size(20.dp),
            tint = if (provider == "github") SocratesDesign.Ink else Color.Unspecified,
        )
        Spacer(Modifier.width(10.dp))
        Text(label, style = MaterialTheme.typography.titleSmall, textAlign = TextAlign.Center)
    }
}

@Composable
private fun AuthStatus(error: String?, message: String?) {
    val text = error ?: message
    if (text == null) return
    val danger = error != null
    Row(
        Modifier.fillMaxWidth()
            .background(
                (if (danger) SocratesDesign.Danger else SocratesDesign.ToneSuccess).copy(alpha = if (isSystemInDarkTheme()) .16f else .08f),
                RoundedCornerShape(12.dp),
            )
            .padding(horizontal = 12.dp, vertical = 10.dp)
            .semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Assertive }
            .testTag(if (danger) "native-login-error" else "native-login-message"),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        ReferenceIcon(if (danger) ReferenceGlyph.Alert else ReferenceGlyph.Info, null, Modifier.size(18.dp),
            tint = if (danger) SocratesDesign.Danger else SocratesDesign.ToneSuccess)
        Text(text, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium,
            color = if (danger) SocratesDesign.Danger else SocratesDesign.ToneSuccess)
    }
}
