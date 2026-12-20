package com.socrates.android.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONObject

/** Browser-first account access: the sheet opens the production web login in
 *  a Custom Tab and exchanges the PKCE handoff for mobile credentials. No
 *  credentials ever enter Android-owned storage, and MFA/passkey/Turnstile
 *  all run inside the browser flow. */
@Composable
fun AuthFlowSheet(
    onDismiss: () -> Unit,
    onAuthenticated: (JSONObject) -> Unit = {},
    onBrowserLogin: () -> Unit = {},
    onReset: () -> Unit = {},
    busy: Boolean = false,
    error: String? = null,
) {
    // Arm the handoff exactly once per sheet opening; retry re-invokes it.
    var launched by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        if (!launched) {
            launched = true
            onBrowserLogin()
        }
    }

    fun close() {
        onReset()
        onDismiss()
    }

    BackHandler { close() }

    Box(Modifier.fillMaxSize().background(SocratesDesign.Page).testTag("auth-flow-viewport")) {
        Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing)) {
            AuthHeader(onClose = { close() })
            CustomTabLoginSurface(
                busy = busy,
                error = error,
                onRetry = onBrowserLogin,
                modifier = Modifier.fillMaxWidth().weight(1f),
            )
        }
    }
}

@Composable
private fun AuthHeader(onClose: () -> Unit) {
    Box(Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = 8.dp).testTag("auth-header")) {
        SocratesHeaderButton(onClose, "关闭登录", Modifier.align(Alignment.CenterEnd).testTag("auth-close")) {
            ReferenceIcon(ReferenceGlyph.Close, null, Modifier.size(22.dp), tint = SocratesDesign.Ink)
        }
    }
}

/** Explicit browser-login-state handoff. Credentials still never enter Android-owned storage. */
@Composable
private fun CustomTabLoginSurface(
    busy: Boolean,
    error: String?,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier.fillMaxSize().padding(horizontal = 24.dp).testTag("custom-tab-login-surface"),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        BrandMark(Modifier.size(44.dp).testTag("auth-brand"), animated = busy)
        Spacer(Modifier.height(16.dp))
        Text(
            "登录 Socrates",
            Modifier.semantics { heading() },
            style = MaterialTheme.typography.headlineMedium.copy(fontSize = 28.sp, lineHeight = 36.sp),
            fontWeight = FontWeight.SemiBold,
            color = SocratesDesign.Ink,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(10.dp))
        Text(
            "在浏览器中完成登录，支持密码、Google、GitHub、邮箱验证码与两步验证。",
            Modifier.fillMaxWidth(),
            style = MaterialTheme.typography.bodyMedium.copy(lineHeight = 21.sp),
            color = SocratesDesign.Muted,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(28.dp))

        if (busy) {
            BrandLoading(size = 40.dp, label = "正在打开浏览器")
            Spacer(Modifier.height(10.dp))
            Text(
                "正在浏览器中完成登录",
                style = MaterialTheme.typography.bodyMedium,
                color = SocratesDesign.Muted,
                textAlign = TextAlign.Center,
            )
        } else {
            SocratesButton(
                onClick = onRetry,
                modifier = Modifier.widthIn(max = 400.dp).fillMaxWidth().heightIn(min = 56.dp).testTag("custom-tab-login-retry"),
                shape = CircleShape,
                containerColor = SocratesDesign.Ink,
                contentColor = SocratesDesign.Page,
                contentPadding = PaddingValues(horizontal = 20.dp, vertical = 14.dp),
            ) {
                Text(
                    if (error == null) "打开浏览器登录" else "重试浏览器登录",
                    Modifier.weight(1f),
                    style = MaterialTheme.typography.titleMedium,
                    textAlign = TextAlign.Center,
                )
            }
            Spacer(Modifier.height(10.dp))
            Text(
                "浏览器 Cookie 不会进入应用。",
                style = MaterialTheme.typography.bodySmall,
                color = SocratesDesign.Muted,
                textAlign = TextAlign.Center,
            )
        }

        if (error != null) {
            Spacer(Modifier.height(14.dp))
            Text(
                error,
                Modifier.semantics { liveRegion = LiveRegionMode.Assertive }.testTag("custom-tab-login-error"),
                style = MaterialTheme.typography.bodyMedium,
                color = SocratesDesign.Danger,
                textAlign = TextAlign.Center,
            )
        }
    }
}
