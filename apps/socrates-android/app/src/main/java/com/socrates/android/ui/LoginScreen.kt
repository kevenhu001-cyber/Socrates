package com.socrates.android.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.socrates.android.R

private enum class LoginStage { Entry, Password, Code, Register }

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
    var stage by rememberSaveable { mutableStateOf(LoginStage.Entry) }
    val focus = LocalFocusManager.current
    fun navigate(next: LoginStage) {
        focus.clearFocus()
        onReset()
        stage = next
    }
    fun close() {
        focus.clearFocus()
        onReset()
        onDismiss()
    }
    fun back() {
        if (stage == LoginStage.Entry && !mfaRequired) close()
        else navigate(LoginStage.Entry)
    }

    BackHandler(enabled = !busy) { back() }

    Box(Modifier.fillMaxSize().background(SocratesDesign.ChatPage).testTag("auth-flow-viewport")) {
        Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing).imePadding()) {
            AuthHeader(onBack = ::back, busy = busy, isEntry = stage == LoginStage.Entry && !mfaRequired)
            NativeLoginSurface(
                stage = stage, onStageChange = ::navigate,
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
private fun AuthHeader(onBack: () -> Unit, busy: Boolean, isEntry: Boolean) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(horizontal = 12.dp).testTag("auth-header"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier.size(48.dp).clip(CircleShape)
                .clickable(enabled = !busy, role = Role.Button, onClick = onBack)
                .semantics { contentDescription = if (isEntry) "关闭登录" else "返回登录方式" }
                .testTag("auth-close"),
            contentAlignment = Alignment.Center,
        ) {
            ReferenceIcon(ReferenceGlyph.Back, null, Modifier.size(20.dp), tint = SocratesDesign.Ink)
        }
    }
}

private val AuthControlShape = RoundedCornerShape(10.dp)

@Composable
private fun authText(size: Int = 14, weight: FontWeight = FontWeight.Normal): TextStyle =
    MaterialTheme.typography.bodyMedium.copy(fontSize = size.sp, lineHeight = (size + 6).sp, fontWeight = weight)

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun NativeLoginSurface(
    stage: LoginStage,
    onStageChange: (LoginStage) -> Unit,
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
    val codeMode = stage == LoginStage.Code
    val registerMode = stage == LoginStage.Register
    val entryMode = stage == LoginStage.Entry && !mfaRequired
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
    val scroll = rememberScrollState()
    LaunchedEffect(stage) {
        password = ""
        passwordVisible = false
        emailCode = ""
        mfaCode = ""
    }
    LaunchedEffect(stage, mfaRequired) { scroll.scrollTo(0) }
    BoxWithConstraints(modifier.fillMaxWidth().testTag("native-login-surface"), contentAlignment = Alignment.TopCenter) {
        val viewportHeight = maxHeight
        val compact = viewportHeight < 420.dp
        val gap = 12.dp
        Column(
            Modifier.fillMaxWidth().verticalScroll(scroll),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Column(
                Modifier.padding(horizontal = 24.dp).widthIn(max = 320.dp).fillMaxWidth()
                    .heightIn(min = viewportHeight).padding(vertical = 16.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                BrandMark(Modifier.size(if (compact) 28.dp else 38.dp).testTag("auth-brand"), animated = busy)
                Spacer(Modifier.height(if (compact) 12.dp else 20.dp))
                Text(
                    when {
                        mfaRequired -> "两步验证"
                        registerMode -> "创建账户"
                        codeMode -> "邮箱验证码登录"
                        entryMode -> "登录 Socrates"
                        else -> "使用邮箱登录"
                    },
                    Modifier.semantics { heading() },
                    style = authText(20, FontWeight.Medium),
                    color = SocratesDesign.Ink,
                    textAlign = TextAlign.Center,
                )
                if (mfaRequired || registerMode || codeMode) {
                    Spacer(Modifier.height(6.dp))
                    Text(
                        if (mfaRequired) "输入身份验证器验证码或一次性恢复码。"
                        else if (registerMode) "验证邮件将发送到你的邮箱。"
                        else "获取验证码并完成登录。",
                        style = authText(13),
                        color = SocratesDesign.Muted,
                        textAlign = TextAlign.Center,
                    )
                }
                Spacer(Modifier.height(if (compact) 16.dp else 24.dp))

                if (entryMode) {
                    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        OAuthButton("继续使用 Google", "google", busy, onOAuth, Modifier.testTag("native-login-google"))
                        OAuthButton("继续使用 GitHub", "github", busy, onOAuth, Modifier.testTag("native-login-github"))
                    }
                    Spacer(Modifier.height(10.dp))
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.weight(1f).height(1.dp).background(SocratesDesign.LineSubtle))
                        Text("或", Modifier.padding(horizontal = 12.dp), style = authText(12), color = SocratesDesign.Muted)
                        Box(Modifier.weight(1f).height(1.dp).background(SocratesDesign.LineSubtle))
                    }
                    Spacer(Modifier.height(14.dp))
                    SocratesField(
                        value = email,
                        onValueChange = { email = it },
                        modifier = Modifier.fillMaxWidth().testTag("native-login-email").semantics { contentDescription = "邮箱" },
                        enabled = !busy,
                        placeholder = { Text("输入邮箱地址", style = authText()) },
                        singleLine = true,
                        shape = AuthControlShape,
                        quiet = true,
                        textStyle = authText(),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Done),
                        keyboardActions = KeyboardActions(onDone = { if (validEmail && !busy) onStageChange(LoginStage.Password) }),
                    )
                    Spacer(Modifier.height(8.dp))
                    AuthAction("继续使用邮箱", { onStageChange(LoginStage.Password) },
                        enabled = validEmail && !busy, primary = true, modifier = Modifier.testTag("native-login-continue-email"))
                    Spacer(Modifier.height(4.dp))
                    AuthStatus(error, message)
                    SocratesTextButton(
                        onClick = { onStageChange(LoginStage.Register) },
                        modifier = Modifier.testTag("native-login-toggle-register"),
                        enabled = !busy,
                    ) { Text("没有账户？ 创建账户", style = authText(13)) }
                } else {
                    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(gap)) {
                        if (!mfaRequired) {
                            SocratesField(
                                value = email,
                                onValueChange = { email = it },
                                modifier = Modifier.fillMaxWidth().testTag("native-login-email"),
                                enabled = !busy,
                                label = { Text("邮箱", style = authText(12)) },
                                placeholder = { Text("name@example.com", style = authText()) },
                                singleLine = true,
                                shape = AuthControlShape,
                                quiet = true,
                                textStyle = authText(),
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
                            )
                            if (!codeMode || registerMode) {
                                SocratesField(
                                    value = password,
                                    onValueChange = { password = it },
                                    modifier = Modifier.fillMaxWidth().testTag("native-login-password"),
                                    enabled = !busy,
                                    label = { Text("密码", style = authText(12)) },
                                    placeholder = { Text("输入密码", style = authText()) },
                                    singleLine = true,
                                    shape = AuthControlShape,
                                    quiet = true,
                                    textStyle = authText(),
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
                                SocratesField(
                                    value = emailCode,
                                    onValueChange = { emailCode = it.filter(Char::isLetterOrDigit).take(8) },
                                    modifier = Modifier.fillMaxWidth().testTag("native-login-email-code"),
                                    enabled = !busy,
                                    label = { Text("邮箱验证码", style = authText(12)) },
                                    placeholder = { Text("8 位验证码", style = authText()) },
                                    singleLine = true, shape = AuthControlShape, quiet = true, textStyle = authText(),
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Done),
                                    keyboardActions = KeyboardActions(onDone = { if (primaryEnabled) primaryAction() }),
                                )
                                AuthAction("发送验证码", sendCode, enabled = codeEnabled, modifier = Modifier.testTag("native-login-send-code"))
                            }
                        } else {
                            SocratesField(
                                value = mfaCode,
                                onValueChange = {
                                    mfaCode = it.filter { c -> c.isDigit() || c in 'a'..'f' || c in 'A'..'F' || c == '-' }
                                        .take(11).uppercase()
                                },
                                modifier = Modifier.fillMaxWidth().testTag("native-login-mfa-code"),
                                enabled = !busy, label = { Text("身份验证器验证码", style = authText(12)) },
                                placeholder = { Text("6 位数字或恢复码", style = authText()) },
                                singleLine = true, shape = AuthControlShape, quiet = true, textStyle = authText(),
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Done),
                                keyboardActions = KeyboardActions(onDone = { if (primaryEnabled) primaryAction() }),
                            )
                        }
                        AuthStatus(error, message)
                        AuthAction(
                            label = when {
                                busy -> if (registerMode) "正在创建" else "正在验证"
                                mfaRequired || codeMode -> "验证并登录"
                                registerMode -> "创建账户"
                                else -> "登录"
                            },
                            onClick = primaryAction,
                            enabled = primaryEnabled,
                            primary = true,
                            busy = busy,
                            modifier = Modifier.testTag("native-login-primary"),
                        )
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
                                    onClick = { onStageChange(if (codeMode) LoginStage.Password else LoginStage.Code) },
                                    modifier = Modifier.testTag(if (codeMode) "native-login-method-password" else "native-login-method-code"),
                                    enabled = !busy,
                                    contentPadding = PaddingValues(horizontal = 6.dp, vertical = 10.dp),
                                ) {
                                    Text(if (codeMode) "返回密码登录" else "邮箱验证码登录", style = authText(13))
                                }
                            }
                            SocratesTextButton(
                                onClick = { onStageChange(if (registerMode) LoginStage.Entry else LoginStage.Register) },
                                modifier = Modifier.testTag("native-login-toggle-register"),
                                enabled = !busy,
                                contentPadding = PaddingValues(horizontal = 6.dp, vertical = 10.dp),
                            ) {
                                Text(if (registerMode) "已有账户？登录" else "创建账户", style = authText(13))
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AuthAction(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    primary: Boolean = false,
    busy: Boolean = false,
    icon: (@Composable () -> Unit)? = null,
) {
    val background = if (!enabled) SocratesDesign.Selected else if (primary) SocratesDesign.Ink else SocratesDesign.PhoneControl
    val foreground = if (!enabled) SocratesDesign.Disabled else if (primary) SocratesDesign.Page else SocratesDesign.Ink
    var focused by remember { mutableStateOf(false) }
    // The optical 40dp face matches Claude; the 48dp outer region is the actual touch target.
    Box(
        modifier.fillMaxWidth().heightIn(min = 48.dp).clip(AuthControlShape)
            .onFocusChanged { focused = it.isFocused }
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .padding(vertical = 4.dp),
        contentAlignment = Alignment.Center,
    ) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 40.dp).clip(AuthControlShape).background(background)
                .then(if (focused) Modifier.border(2.dp, SocratesDesign.Focus, AuthControlShape) else Modifier)
                .padding(horizontal = 16.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (busy) SocratesSpinner(Modifier.size(16.dp), color = foreground)
            icon?.invoke()
            Text(label, style = authText(14, FontWeight.Medium), color = foreground, textAlign = TextAlign.Center)
        }
    }
}

@Composable
private fun OAuthButton(label: String, provider: String, busy: Boolean, onOAuth: (String) -> Unit, modifier: Modifier = Modifier) {
    AuthAction(label, { onOAuth(provider) }, modifier = modifier, enabled = !busy) {
        Icon(
            painterResource(if (provider == "github") R.drawable.connector_mark_github else R.drawable.auth_google_mark),
            contentDescription = null,
            modifier = Modifier.size(17.dp),
            tint = if (provider == "github") SocratesDesign.Ink else Color.Unspecified,
        )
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
        Text(text, Modifier.weight(1f), style = authText(13),
            color = if (danger) SocratesDesign.Danger else SocratesDesign.ToneSuccess)
    }
}
