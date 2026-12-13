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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import com.socrates.android.data.ApiClient
import com.socrates.android.data.BrowserLoginHandoff
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

/** Embedded first-party sign-in. The WebView owns the browser session; Android receives only the PKCE handoff. */
@Composable
fun AuthFlowSheet(
    onDismiss: () -> Unit,
    onAuthenticated: (JSONObject) -> Unit = {},
    baseUrl: String = ApiClient.DEFAULT_BASE_URL,
) {
    val context = LocalContext.current.applicationContext
    val scope = rememberCoroutineScope()
    var loginUrl by rememberSaveable(baseUrl) { mutableStateOf("") }
    var error by rememberSaveable(baseUrl) { mutableStateOf<String?>(null) }
    var currentHost by remember { mutableStateOf("app.topodrive.top") }
    var progress by remember { mutableIntStateOf(0) }
    var exchanging by remember { mutableStateOf(false) }
    var completed by remember { mutableStateOf(false) }

    fun close() {
        if (!completed) BrowserLogin.clear(context)
        onDismiss()
    }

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
                error = "登录凭据交换失败。请关闭登录页，从应用重新发起登录。"
            }
        }
    }

    LaunchedEffect(baseUrl) {
        if (!BrowserLoginHandoff.productionBase(baseUrl)) {
            error = "应用内浏览器登录仅支持生产服务器；自定义服务器帐号保持不变，请在连接设置切回生产服务器。"
            return@LaunchedEffect
        }
        try {
            if (loginUrl.isBlank()) {
                val prepared = withContext(Dispatchers.IO) { BrowserLogin.prepare(context, baseUrl) }
                loginUrl = prepared
            }
            error = null
        } catch (_: Exception) {
            error = "无法安全创建登录请求，请重试。"
        }
    }

    Box(
        Modifier.fillMaxSize().background(SocratesDesign.Page).testTag("embedded-login-viewport"),
    ) {
        BackHandler(onBack = ::close)
        Box(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing)) {
            Box(
                Modifier.fillMaxSize().padding(top = 66.dp).testTag("embedded-login-host"),
            ) {
                when {
                    loginUrl.isBlank() -> LoginLoading(error != null)
                    else -> AndroidView(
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
                                            error = "登录页面加载失败，请检查网络后重试。"
                                        }
                                    }
                                }
                                webChromeClient = object : WebChromeClient() {
                                    override fun onProgressChanged(view: WebView, newProgress: Int) {
                                        progress = newProgress.coerceIn(0, 100)
                                    }
                                }
                                // Let Compose finish sizing the embedded view before Chromium lays
                                // out its document; loading in the factory can race the first frame
                                // and leave the WebView compositing over the native chrome.
                                post { loadUrl(loginUrl) }
                            }
                        },
                        modifier = Modifier.fillMaxSize().testTag("embedded-login-webview"),
                        onRelease = { it.destroy() },
                    )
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

            // Native chrome is composed after the WebView deliberately. Android
            // web content can overdraw its first frame during a load/error race;
            // the close control must remain visually and interactively on top.
            Column(Modifier.fillMaxWidth().align(Alignment.TopCenter).background(SocratesDesign.Page)) {
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = 16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    BrandMark(Modifier.size(28.dp).testTag("embedded-login-brand"), tint = SocratesDesign.Ink)
                    Spacer(Modifier.width(9.dp))
                    Column(Modifier.weight(1f)) {
                        Text(
                            "安全登录",
                            fontFamily = androidx.compose.ui.text.font.FontFamily.Serif,
                            fontSize = 18.sp,
                            lineHeight = 24.sp,
                            fontWeight = FontWeight.Bold,
                            color = SocratesDesign.Ink,
                            modifier = Modifier.semantics { heading() },
                        )
                        Text(
                            if (exchanging) "正在完成登录" else currentHost,
                            style = MaterialTheme.typography.bodySmall,
                            color = SocratesDesign.Muted,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                        )
                    }
                    SocratesIconButton(onClick = ::close, enabled = !exchanging) {
                        ReferenceIcon(ReferenceGlyph.Close, "关闭登录", tint = SocratesDesign.Ink)
                    }
                }
                val shownProgress = if (exchanging || completed) 1f else progress / 100f
                val animatedProgress by animateFloatAsState(shownProgress, SocratesMotion.enter(SocratesMotion.MediumMillis), label = "login progress")
                Box(Modifier.fillMaxWidth().height(2.dp).background(SocratesDesign.LineSubtle).testTag("embedded-login-progress")) {
                    Box(Modifier.fillMaxWidth(animatedProgress.coerceIn(0f, 1f)).fillMaxHeight().background(SocratesDesign.Accent))
                }
                error?.let {
                    Text(
                        it,
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 10.dp)
                            .semantics { liveRegion = LiveRegionMode.Assertive },
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.error,
                    )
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
            if (hasError) "无法打开登录页" else "正在打开安全登录页…",
            color = if (hasError) SocratesDesign.Muted else SocratesDesign.Ink,
            style = MaterialTheme.typography.bodyMedium,
        )
    }
}

private fun isAndroidLoginCallback(uri: Uri): Boolean =
    uri.scheme == "https" && uri.encodedAuthority == "app.topodrive.top" &&
        uri.encodedPath == "/auth/android/callback"
