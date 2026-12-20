package com.socrates.android.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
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
    Box(Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = 8.dp).testTag("auth-header")) {
        SocratesHeaderButton(onClose, "关闭登录", Modifier.align(Alignment.CenterStart).testTag("auth-close")) {
            ReferenceIcon(ReferenceGlyph.Back, null, Modifier.size(22.dp), tint = SocratesDesign.Ink)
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
    BoxWithConstraints(modifier.fillMaxSize().testTag("custom-tab-login-surface")) {
        val compactHeight = maxHeight < 620.dp
        val scrollable = compactHeight || error != null || LocalConfiguration.current.fontScale > 1f
        val topGap = if (compactHeight) 32.dp else maxHeight * .16f
        val actionGap = if (compactHeight) 72.dp else maxHeight * .42f
        Column(
            Modifier.fillMaxWidth()
                .then(if (scrollable) Modifier.verticalScroll(rememberScrollState()) else Modifier.fillMaxHeight())
                .padding(horizontal = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            if (scrollable) Spacer(Modifier.height(topGap)) else Spacer(Modifier.weight(.42f))
            BrandMark(Modifier.size(44.dp).testTag("auth-brand"), animated = busy)
            Spacer(Modifier.height(20.dp))
            Text(
                "登录 Socrates",
                Modifier.semantics { heading() },
                style = MaterialTheme.typography.headlineMedium,
                fontWeight = FontWeight.SemiBold,
                color = SocratesDesign.Ink,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(10.dp))
            Text(
                "密码、Google、GitHub、邮箱验证码与两步验证都在浏览器中完成。",
                Modifier.widthIn(max = 420.dp).fillMaxWidth(),
                style = MaterialTheme.typography.bodyLarge,
                color = SocratesDesign.Muted,
                textAlign = TextAlign.Center,
            )
            if (scrollable) Spacer(Modifier.height(actionGap)) else Spacer(Modifier.weight(1f))

            if (error != null) {
                Row(
                    Modifier.widthIn(max = 420.dp).fillMaxWidth()
                        .background(SocratesDesign.Danger.copy(alpha = if (isSystemInDarkTheme()) .16f else .08f), RoundedCornerShape(12.dp))
                        .padding(horizontal = 12.dp, vertical = 10.dp)
                        .semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Assertive }
                        .testTag("custom-tab-login-error"),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    ReferenceIcon(ReferenceGlyph.Alert, null, Modifier.size(18.dp), tint = SocratesDesign.Danger)
                    Text(error, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, color = SocratesDesign.Danger)
                }
                Spacer(Modifier.height(12.dp))
            }

            SocratesButton(
                onClick = onRetry,
                enabled = !busy,
                modifier = Modifier.widthIn(max = 420.dp).fillMaxWidth().heightIn(min = 56.dp).testTag("custom-tab-login-retry"),
                shape = CircleShape,
                containerColor = SocratesDesign.Ink,
                contentColor = SocratesDesign.Page,
                contentPadding = PaddingValues(horizontal = 20.dp, vertical = 14.dp),
            ) {
                if (busy) {
                    SocratesSpinner(Modifier.size(20.dp), color = SocratesDesign.Disabled)
                    Spacer(Modifier.width(10.dp))
                    Text("等待浏览器返回", style = MaterialTheme.typography.titleSmall, textAlign = TextAlign.Center)
                } else {
                    Text(
                        if (error == null) "继续" else "重试浏览器登录",
                        style = MaterialTheme.typography.titleSmall,
                        textAlign = TextAlign.Center,
                    )
                }
            }
            Spacer(Modifier.height(12.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                ReferenceIcon(ReferenceGlyph.Info, null, Modifier.size(14.dp), tint = SocratesDesign.Muted)
                Spacer(Modifier.width(6.dp))
                Text(
                    "浏览器 Cookie 不会进入应用。",
                    style = MaterialTheme.typography.bodySmall,
                    color = SocratesDesign.Muted,
                    textAlign = TextAlign.Center,
                )
            }
            Spacer(Modifier.height(18.dp))
        }
    }
}
