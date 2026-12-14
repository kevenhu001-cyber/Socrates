package com.socrates.android.ui

import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.socrates.android.data.ApiClient
import com.socrates.android.data.BrowserLoginHandoff

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AuthFlowSheet(
    onDismiss: () -> Unit,
    onBrowserLogin: () -> Unit,
    onEmailLogin: (String, String) -> Unit,
    onReset: () -> Unit = {},
    baseUrl: String = ApiClient.DEFAULT_BASE_URL,
    busy: Boolean = false,
    error: String? = null,
) {
    val supportsBrowser = BrowserLoginHandoff.productionBase(baseUrl)
    var emailMode by rememberSaveable(baseUrl) { mutableStateOf(!supportsBrowser) }
    var email by rememberSaveable(baseUrl) { mutableStateOf("") }
    var password by remember(baseUrl) { mutableStateOf("") }
    val focus = LocalFocusManager.current
    val canSubmit = AuthValidation.validEmail(email) && password.isNotBlank()
    fun changeMode(value: Boolean) {
        focus.clearFocus()
        password = ""
        onReset()
        emailMode = value
    }
    fun dismiss() {
        if (busy) return
        if (emailMode && supportsBrowser) changeMode(false) else onDismiss()
    }
    fun submit() {
        if (busy || !canSubmit) return
        focus.clearFocus()
        onEmailLogin(email.trim(), password)
    }

    SocratesSheet(onDismissRequest = ::dismiss, containerColor = SocratesDesign.Surface) {
        Box(Modifier.fillMaxWidth().testTag("auth-flow-viewport"), contentAlignment = Alignment.TopCenter) {
            Column(
                Modifier.widthIn(max = 360.dp).fillMaxWidth().verticalScroll(rememberScrollState())
                    .padding(horizontal = 20.dp).padding(top = 12.dp, bottom = 26.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                BrandMark(Modifier.size(36.dp).testTag("auth-brand"), tint = SocratesDesign.Ink)
                Spacer(Modifier.height(14.dp))
                Text(
                    if (emailMode) "邮箱登录" else "登录或注册",
                    modifier = Modifier.testTag("auth-title").semantics { heading() },
                    color = SocratesDesign.Ink,
                    style = MaterialTheme.typography.headlineSmall.copy(fontSize = 24.sp, lineHeight = 32.sp),
                    fontWeight = FontWeight.SemiBold,
                    textAlign = TextAlign.Center,
                )
                Text(
                    android.net.Uri.parse(baseUrl).host.orEmpty(),
                    modifier = Modifier.padding(top = 4.dp, bottom = 22.dp),
                    color = SocratesDesign.Muted,
                    style = MaterialTheme.typography.bodyMedium,
                    textAlign = TextAlign.Center,
                )
                if (emailMode) {
                    SocratesField(
                        email, { email = it; if (error != null) onReset() },
                        Modifier.fillMaxWidth().testTag("auth-email-input").semantics { contentDescription = "电子邮件地址" },
                        placeholder = { Text("电子邮件地址") }, enabled = !busy, shape = CircleShape, singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
                    )
                    Spacer(Modifier.height(10.dp))
                    SocratesField(
                        password, { password = it; if (error != null) onReset() },
                        Modifier.fillMaxWidth().testTag("auth-password-input").semantics { contentDescription = "密码" },
                        placeholder = { Text("密码") }, enabled = !busy, shape = CircleShape, singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                        keyboardActions = KeyboardActions(onDone = { submit() }),
                    )
                    Spacer(Modifier.height(14.dp))
                }
                if (error != null) Text(
                    error, modifier = Modifier.padding(bottom = 14.dp).semantics { liveRegion = LiveRegionMode.Assertive },
                    color = SocratesDesign.Danger, style = MaterialTheme.typography.bodyMedium, textAlign = TextAlign.Center,
                )
                SocratesButton(
                    onClick = { if (emailMode) submit() else onBrowserLogin() },
                    modifier = Modifier.fillMaxWidth().testTag(if (emailMode) "auth-email-submit" else "auth-browser-option"),
                    enabled = !busy && (!emailMode || canSubmit), shape = CircleShape,
                    containerColor = SocratesDesign.Ink, contentColor = SocratesDesign.Surface,
                    disabledContainerColor = if (busy) SocratesDesign.Ink else SocratesDesign.PhoneControl,
                    disabledContentColor = if (busy) SocratesDesign.Surface else SocratesDesign.Muted,
                ) {
                    if (busy) {
                        SocratesSpinner(Modifier.size(18.dp), color = SocratesDesign.Surface)
                        Spacer(Modifier.width(8.dp))
                    } else if (!emailMode) {
                        ReferenceIcon(ReferenceGlyph.Globe, null, Modifier.size(20.dp))
                        Spacer(Modifier.width(8.dp))
                    }
                    Text(
                        when {
                            busy -> "正在登录…"
                            emailMode -> "登录"
                            error != null -> "重试浏览器登录"
                            else -> "使用浏览器继续"
                        },
                        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                        style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold,
                    )
                }
                if (supportsBrowser) {
                    Spacer(Modifier.height(10.dp))
                    SocratesButton(
                        onClick = { changeMode(!emailMode) },
                        modifier = Modifier.fillMaxWidth().border(1.dp, SocratesDesign.LineStrong, CircleShape)
                            .testTag("auth-change-method"),
                        enabled = !busy, shape = CircleShape, containerColor = Color.Transparent, contentColor = SocratesDesign.Ink,
                    ) {
                        ReferenceIcon(if (emailMode) ReferenceGlyph.Globe else ReferenceGlyph.Mail, null, Modifier.size(20.dp))
                        Spacer(Modifier.width(8.dp))
                        Text(if (emailMode) "返回登录选项" else "使用邮箱登录", style = MaterialTheme.typography.bodyLarge)
                    }
                }
            }
            SocratesIconButton(onClick = onDismiss, enabled = !busy, modifier = Modifier.align(Alignment.TopEnd).padding(end = 8.dp)) {
                ReferenceIcon(ReferenceGlyph.Close, "关闭登录", Modifier.size(20.dp), tint = SocratesDesign.Ink)
            }
        }
    }
}
