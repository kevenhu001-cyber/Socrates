package com.socrates.android.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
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
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.graphics.Color
import com.socrates.android.R
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp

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
            AuthHeader(onClose = { if (!busy) close() })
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
private fun AuthHeader(onClose: () -> Unit) {
    Box(Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = 8.dp).testTag("auth-header")) {
        SocratesHeaderButton(onClose, "关闭登录", Modifier.align(Alignment.CenterStart).testTag("auth-close")) {
            ReferenceIcon(ReferenceGlyph.Back, null, Modifier.size(22.dp), tint = SocratesDesign.Ink)
        }
    }
}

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
    val primaryEnabled = !busy && when {
        mfaRequired -> AuthValidation.validMfaCode(cleanMfa)
        registerMode -> AuthValidation.validEmail(cleanEmail) && AuthValidation.validPassword(password)
        codeMode -> AuthValidation.validEmail(cleanEmail)
        else -> AuthValidation.validEmail(cleanEmail) && password.isNotBlank()
    }
    val primaryAction = {
        focus.clearFocus()
        when {
            mfaRequired -> onMfaVerify(cleanMfa)
            registerMode -> onRegister(cleanEmail, password)
            codeMode -> if (AuthValidation.validCode(cleanEmailCode)) onCodeLogin(cleanEmail, cleanEmailCode) else onSendCode(cleanEmail)
            else -> onPasswordLogin(cleanEmail, password)
        }
    }

    Column(
        modifier.fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 24.dp)
            .testTag("native-login-surface"),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Spacer(Modifier.height(18.dp))
        BrandMark(Modifier.size(40.dp).testTag("auth-brand"), animated = busy)
        Spacer(Modifier.height(14.dp))
        Text(
            if (mfaRequired) "两步验证" else if (registerMode) "创建账户" else "登录 Socrates",
            Modifier.semantics { heading() },
            style = MaterialTheme.typography.headlineMedium,
            fontWeight = FontWeight.SemiBold,
            color = SocratesDesign.Ink,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(8.dp))
        Text(
            if (mfaRequired) "输入身份验证器验证码或一次性恢复码。"
            else if (registerMode) "验证邮件会发到你的邮箱，完成验证后即可登录。"
            else "使用邮箱或第三方账号继续。",
            Modifier.widthIn(max = 420.dp).fillMaxWidth(),
            style = MaterialTheme.typography.bodyLarge,
            color = SocratesDesign.Muted,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(20.dp))

        Column(Modifier.widthIn(max = 420.dp).fillMaxWidth()) {
            if (!mfaRequired) {
                if (!registerMode) {
                    AuthMethodSelector(
                        codeMode = codeMode,
                        enabled = !busy,
                        onSelect = { codeMode = it },
                    )
                    Spacer(Modifier.height(18.dp))
                }
                SocratesField(
                    value = email,
                    onValueChange = { email = it },
                    modifier = Modifier.fillMaxWidth().testTag("native-login-email"),
                    enabled = !busy,
                    label = { Text("邮箱") },
                    placeholder = { Text("name@example.com") },
                    singleLine = true,
                    minHeight = 52.dp,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
                )
                Spacer(Modifier.height(14.dp))
                if (!codeMode || registerMode) {
                    SocratesField(
                        value = password,
                        onValueChange = { password = it },
                        modifier = Modifier.fillMaxWidth().testTag("native-login-password"),
                        enabled = !busy,
                        label = { Text("密码") },
                        placeholder = { Text("输入密码") },
                        singleLine = true,
                        minHeight = 52.dp,
                        visualTransformation = if (passwordVisible) androidx.compose.ui.text.input.VisualTransformation.None else PasswordVisualTransformation(),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                        keyboardActions = KeyboardActions(onDone = { if (primaryEnabled) primaryAction() }),
                        trailingIcon = {
                            val description = if (passwordVisible) "隐藏密码" else "显示密码"
                            Box(
                                Modifier.size(40.dp).clip(CircleShape)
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
                } else if (!registerMode) {
                    SocratesField(
                        value = emailCode,
                        onValueChange = { emailCode = it.filter(Char::isLetterOrDigit).take(8) },
                        modifier = Modifier.fillMaxWidth().testTag("native-login-email-code"),
                        enabled = !busy,
                        label = { Text("邮箱验证码") },
                        placeholder = { Text("8 位验证码") },
                        singleLine = true,
                        minHeight = 52.dp,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Done),
                        keyboardActions = KeyboardActions(onDone = { if (primaryEnabled) primaryAction() }),
                        supportingText = {
                            Text("没有验证码时，点击下方按钮会先发送到邮箱。", color = SocratesDesign.Muted, style = MaterialTheme.typography.bodySmall)
                        },
                    )
                }
            } else {
                SocratesField(
                    value = mfaCode,
                    onValueChange = {
                        mfaCode = it.filter { c -> c.isDigit() || c in 'a'..'f' || c in 'A'..'F' || c == '-' }
                            .take(11).uppercase()
                    },
                    modifier = Modifier.fillMaxWidth().testTag("native-login-mfa-code"),
                    enabled = !busy,
                    label = { Text("身份验证器验证码") },
                    placeholder = { Text("6 位数字或恢复码") },
                    singleLine = true,
                    minHeight = 52.dp,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = { if (primaryEnabled) primaryAction() }),
                )
            }

            Spacer(Modifier.height(16.dp))
            AuthStatus(error, message)
            SocratesButton(
                onClick = primaryAction,
                enabled = primaryEnabled,
                modifier = Modifier.fillMaxWidth().heightIn(min = 54.dp).testTag("native-login-primary"),
                shape = CircleShape,
                containerColor = SocratesDesign.Ink,
                contentColor = SocratesDesign.Page,
                contentPadding = PaddingValues(horizontal = 20.dp, vertical = 14.dp),
            ) {
                if (busy) {
                    SocratesSpinner(Modifier.size(20.dp), color = SocratesDesign.Disabled)
                    Spacer(Modifier.width(10.dp))
                }
                Text(
                    when {
                        busy -> if (registerMode) "正在创建" else "正在登录"
                        mfaRequired -> "验证并登录"
                        registerMode -> "创建账户"
                        codeMode && AuthValidation.validCode(cleanEmailCode) -> "验证并登录"
                        codeMode -> "发送验证码"
                        else -> "登录"
                    },
                    style = MaterialTheme.typography.titleSmall,
                    textAlign = TextAlign.Center,
                )
            }

            if (!mfaRequired) {
                Spacer(Modifier.height(14.dp))
                Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                    Text(
                        if (registerMode) "已有账户？返回登录" else "没有账户？创建账户",
                        Modifier.clip(CircleShape)
                            .clickable(enabled = !busy, role = Role.Button) {
                                registerMode = !registerMode
                                password = ""
                                emailCode = ""
                            }
                            .padding(horizontal = 14.dp, vertical = 10.dp)
                            .testTag("native-login-toggle-register"),
                        style = MaterialTheme.typography.bodyMedium,
                        color = SocratesDesign.Ink,
                        fontWeight = FontWeight.Medium,
                    )
                }
            }

            if (!mfaRequired && !registerMode) {
                Spacer(Modifier.height(10.dp))
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.weight(1f).height(1.dp).background(SocratesDesign.LineSubtle))
                    Text("或", Modifier.padding(horizontal = 12.dp), style = MaterialTheme.typography.bodySmall, color = SocratesDesign.Muted)
                    Box(Modifier.weight(1f).height(1.dp).background(SocratesDesign.LineSubtle))
                }
                Spacer(Modifier.height(16.dp))
                OAuthButton("使用 GitHub 继续", "github", busy, onOAuth, Modifier.testTag("native-login-github"))
                Spacer(Modifier.height(10.dp))
                OAuthButton("使用 Google 继续", "google", busy, onOAuth, Modifier.testTag("native-login-google"))
                Spacer(Modifier.height(14.dp))
                Text(
                    "第三方账号首次登录会自动创建账户。",
                    Modifier.fillMaxWidth(),
                    style = MaterialTheme.typography.bodySmall,
                    color = SocratesDesign.Muted,
                    textAlign = TextAlign.Center,
                )
            }
        }
        Spacer(Modifier.height(24.dp))
    }
}

@Composable
private fun AuthMethodSelector(codeMode: Boolean, enabled: Boolean, onSelect: (Boolean) -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).height(IntrinsicSize.Min).clip(CircleShape)
            .background(SocratesDesign.PhoneControl)
            .padding(4.dp)
            .testTag("native-login-method-selector"),
    ) {
        listOf(false to "密码", true to "邮箱验证码").forEach { (code, label) ->
            val active = codeMode == code
            Box(
                Modifier.weight(1f).fillMaxHeight().heightIn(min = 48.dp).clip(CircleShape)
                    .background(if (active) (if (isSystemInDarkTheme()) SocratesDesign.ComposerControlSurface else SocratesDesign.Surface) else Color.Transparent)
                    .selectable(active, enabled = enabled, role = Role.Tab) { onSelect(code) }
                    .semantics { selected = active }
                    .testTag(if (code) "native-login-method-code" else "native-login-method-password"),
                contentAlignment = Alignment.Center,
            ) {
                Text(label, style = MaterialTheme.typography.bodyMedium, fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
                    color = if (active) SocratesDesign.Ink else SocratesDesign.Muted)
            }
        }
    }
}

@Composable
private fun OAuthButton(label: String, provider: String, busy: Boolean, onOAuth: (String) -> Unit, modifier: Modifier = Modifier) {
    SocratesButton(
        onClick = { onOAuth(provider) },
        enabled = !busy,
        modifier = modifier.fillMaxWidth().heightIn(min = 52.dp),
        containerColor = SocratesDesign.PhoneControl,
        contentColor = SocratesDesign.ChatInk,
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
    ) {
        Icon(
            painterResource(if (provider == "github") R.drawable.connector_mark_github else R.drawable.auth_google_mark),
            contentDescription = null,
            modifier = Modifier.size(19.dp),
            tint = if (provider == "github") SocratesDesign.ChatInk else Color.Unspecified,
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
    Spacer(Modifier.height(12.dp))
}
