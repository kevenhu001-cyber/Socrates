package com.socrates.android.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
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
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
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
    Box(Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = 16.dp).testTag("auth-header")) {
        SocratesIconButton(onClick = onClose, modifier = Modifier.align(Alignment.CenterEnd).testTag("auth-close")) {
            ReferenceIcon(ReferenceGlyph.Close, "关闭登录", tint = SocratesDesign.Ink)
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
        modifier.fillMaxSize().padding(horizontal = 32.dp).testTag("custom-tab-login-surface"),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        if (busy) BrandLoading(size = 44.dp)
        else Box(
            Modifier.size(56.dp).background(SocratesDesign.PhoneControl, androidx.compose.foundation.shape.CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            ReferenceIcon(ReferenceGlyph.Globe, null, Modifier.size(25.dp), tint = SocratesDesign.Ink)
        }
        Spacer(Modifier.height(18.dp))
        Text(
            if (busy) "正在浏览器中完成登录" else "继续浏览器登录",
            Modifier.semantics { heading() },
            style = MaterialTheme.typography.titleLarge,
            color = SocratesDesign.Ink,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(10.dp))
        Text(
            "在浏览器标签页确认账号后会自动返回 Socrates；浏览器 Cookie 不会进入应用。",
            style = MaterialTheme.typography.bodyMedium,
            color = SocratesDesign.Muted,
            textAlign = TextAlign.Center,
        )
        if (error != null) {
            Spacer(Modifier.height(16.dp))
            Text(
                error,
                Modifier.semantics { liveRegion = LiveRegionMode.Assertive }.testTag("custom-tab-login-error"),
                style = MaterialTheme.typography.bodyMedium,
                color = SocratesDesign.Danger,
                textAlign = TextAlign.Center,
            )
        }
        if (!busy) {
            Spacer(Modifier.height(18.dp))
            SocratesOutlinedButton(onClick = onRetry, modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp).testTag("custom-tab-login-retry")) {
                Text(if (error == null) "重新打开浏览器" else "重试浏览器登录", textAlign = TextAlign.Center)
            }
        }
    }
}
