package com.socrates.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.socrates.android.BuildConfig

/** Scoped to these screens: chat and existing settings editors keep their colors. */
private data class SettingsPaint(
    val page: Color, val group: Color, val line: Color, val ink: Color, val muted: Color, val danger: Color,
)

private fun settingsPaint(dark: Boolean) = SettingsPaint(
    SocratesDesign.Page, SocratesDesign.PhoneControl, SocratesDesign.Line,
    SocratesDesign.Ink, SocratesDesign.Muted,
    if (dark) Color(0xFFFF9C95) else Color(0xFFB02D1C),
)

internal data class SettingsEntry(
    val title: String,
    val icon: ReferenceGlyph? = null,
    val value: String? = null,
    val keywords: String = "",
    val destructive: Boolean = false,
    val identity: Boolean = false,
    val open: (() -> Unit)? = null,
)

private data class SettingsSection(
    val id: String,
    val heading: String? = null,
    val rows: List<SettingsEntry>,
    val note: String? = null,
)

@Composable
internal fun NativeSettingsDialog(
    signedIn: Boolean,
    accountName: String,
    baseUrl: String,
    onClose: () -> Unit,
    onAccount: () -> Unit,
    onProviders: () -> Unit,
    onMemory: () -> Unit,
    onVoice: () -> Unit,
    onConnection: () -> Unit,
    onAuth: () -> Unit,
) {
    var general by rememberSaveable { mutableStateOf(false) }
    var query by rememberSaveable { mutableStateOf("") }
    val browseScroll = rememberLazyListState()
    val searchScroll = rememberLazyListState()
    val indexScroll = if (query.isBlank()) browseScroll else searchScroll
    var confirmLogout by remember(signedIn) { mutableStateOf(false) }
    val generalScroll = rememberLazyListState()
    val paint = settingsPaint(isSystemInDarkTheme())
    val back = {
        when {
            general -> general = false
            query.isNotEmpty() -> query = ""
            else -> onClose()
        }
    }

    Dialog(onDismissRequest = back, properties = DialogProperties(
        usePlatformDefaultWidth = false, decorFitsSystemWindows = false, dismissOnClickOutside = false,
    )) {
        SyncDialogSystemBars()
        val focus = LocalFocusManager.current
        Box(Modifier.fillMaxSize().background(paint.page).windowInsetsPadding(AppSafeInsets).imePadding(),
            contentAlignment = Alignment.TopCenter) {
            NativeSurfaceEntrance(Modifier.widthIn(max = 640.dp).fillMaxSize()) {
                Column(Modifier.fillMaxSize()
                    .semantics { paneTitle = if (general) "常规" else "设置" }
                    .testTag(if (general) "native-settings-general" else "native-settings-index")) {
                    SettingsHeader(if (general) "常规" else "设置", paint) { focus.clearFocus(); back() }
                    val details = generalSections(baseUrl) { focus.clearFocus(); onConnection() }
                    val index = indexSections(
                        signedIn, accountName,
                        onAccount = { focus.clearFocus(); onAccount() },
                        onProviders = { focus.clearFocus(); onProviders() },
                        onMemory = { focus.clearFocus(); onMemory() },
                        onVoice = { focus.clearFocus(); onVoice() },
                        onAuth = {
                            focus.clearFocus()
                            if (signedIn) confirmLogout = true else onAuth()
                        },
                        onGeneral = { focus.clearFocus(); general = true },
                    )
                    val visible = when {
                        general -> details
                        query.isBlank() -> index
                        else -> (index + details).mapNotNull { section ->
                            val matches = section.rows.filter {
                                settingsQueryMatches(query, section.heading.orEmpty(), it.title, it.value.orEmpty(), it.keywords)
                            }
                            if (matches.isEmpty()) null else section.copy(
                                heading = if (section in details) "常规 · ${section.heading}" else section.heading,
                                rows = matches, note = null,
                            )
                        }
                    }
                    // Keep the index scroll and search query when a user returns from General.
                    SettingsList(visible, paint, if (general) generalScroll else indexScroll, Modifier.weight(1f))
                    if (!general) DirectorySearch(query, {
                        query = it
                        searchScroll.requestScrollToItem(0)
                    }, "搜索设置", Modifier.fillMaxWidth()
                        .padding(start = 12.dp, end = 12.dp, top = 8.dp, bottom = 12.dp)
                        .testTag("native-settings-search"))
                }
            }
        }
    }
    if (confirmLogout) SocratesAlert(
        onDismissRequest = { confirmLogout = false },
        title = { Text("退出登录？") },
        text = { Text(accountName.ifBlank { "当前账号" }, color = paint.muted) },
        dismissButton = { SocratesTextButton({ confirmLogout = false }) { Text("取消") } },
        confirmButton = {
            SocratesTextButton({ confirmLogout = false; onAuth() }) { Text("退出登录", color = paint.danger) }
        },
    )
}

private fun indexSections(
    signedIn: Boolean,
    accountName: String,
    onAccount: () -> Unit,
    onProviders: () -> Unit,
    onMemory: () -> Unit,
    onVoice: () -> Unit,
    onAuth: () -> Unit,
    onGeneral: () -> Unit,
): List<SettingsSection> = buildList {
    if (signedIn) add(SettingsSection("account", rows = listOf(
        SettingsEntry("账号资料与安全", ReferenceGlyph.Person, accountName.takeIf { it.isNotBlank() },
            keywords = "帐号 账户 安全 密码 邮箱 用量 account profile password email", identity = true, open = onAccount),
    )))
    add(SettingsSection("preferences", "偏好设置", buildList {
        add(SettingsEntry("常规", ReferenceGlyph.Settings, keywords = "通用 general", open = onGeneral))
        if (signedIn) {
            add(SettingsEntry("记忆", ReferenceGlyph.Memory, keywords = "个性化 memory memories", open = onMemory))
            add(SettingsEntry("语音输入偏好", ReferenceGlyph.Mic, keywords = "录音 麦克风 听写 识别语言 voice dictation microphone", open = onVoice))
        }
    }))
    if (signedIn) add(SettingsSection("models", "模型与服务", listOf(
        SettingsEntry("模型与服务商", ReferenceGlyph.MoreApps, keywords = "供应商 提供商 密钥 model provider api key", open = onProviders),
    )))
    add(SettingsSection("login", rows = listOf(
        SettingsEntry(
            if (signedIn) "退出登录" else "登录 Socrates",
            if (signedIn) ReferenceGlyph.SignOut else ReferenceGlyph.Person,
            keywords = if (signedIn) "登出 logout sign out" else "登入 login sign in",
            destructive = signedIn, open = onAuth,
        ),
    )))
}

private fun generalSections(baseUrl: String, onConnection: () -> Unit): List<SettingsSection> = listOf(
    SettingsSection("connection", "服务连接", listOf(SettingsEntry(
        "连接设置", value = runCatching { java.net.URI(baseUrl).host }.getOrNull() ?: baseUrl,
        keywords = "服务器 地址 域名 server url host endpoint api", open = onConnection,
    )), note = "切换服务器会退出当前原生账号。"),
    SettingsSection("about", "关于", listOf(
        SettingsEntry("应用版本", value = BuildConfig.VERSION_NAME, keywords = "版本号 version about"),
    )),
)

@Composable
private fun SettingsHeader(title: String, paint: SettingsPaint, back: () -> Unit) {
    Box(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 16.dp)) {
        Box(Modifier.align(Alignment.CenterStart).size(48.dp).clip(CircleShape).clickable(role = Role.Button, onClick = back)
            .semantics { contentDescription = "返回" }.testTag("native-settings-back"), contentAlignment = Alignment.Center) {
            Box(Modifier.size(40.dp).background(paint.group, CircleShape), contentAlignment = Alignment.Center) {
                ReferenceIcon(ReferenceGlyph.Back, null, Modifier.size(20.dp), tint = paint.ink)
            }
        }
        Text(title, Modifier.align(Alignment.Center).padding(horizontal = 56.dp).semantics { heading() },
            color = paint.ink, style = MaterialTheme.typography.titleMedium)
    }
}

@Composable
private fun SettingsList(sections: List<SettingsSection>, paint: SettingsPaint, state: LazyListState, modifier: Modifier) {
    LazyColumn(modifier.fillMaxWidth(), state = state, contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(20.dp)) {
        if (sections.isEmpty()) {
            item {
                Column(Modifier.fillMaxWidth().padding(vertical = 28.dp, horizontal = 16.dp)
                    .semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite },
                    horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("未找到相关设置", color = paint.ink, style = MaterialTheme.typography.titleSmall)
                    Text("试试“连接”或“版本”。", color = paint.muted, style = MaterialTheme.typography.bodyMedium)
                }
            }
        }
        items(sections, key = { it.id }) { section ->
            DirectoryGroup(section.heading, section.rows, section.note)
        }
    }
}

@Composable
internal fun DirectoryGroup(headingText: String?, rows: List<SettingsEntry>, note: String? = null) {
    val paint = settingsPaint(isSystemInDarkTheme())
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        headingText?.let {
            Text(it, Modifier.padding(horizontal = 12.dp).semantics { heading() },
                color = paint.muted, style = MaterialTheme.typography.labelMedium)
        }
        val shape = RoundedCornerShape(22.dp)
        Column(Modifier.fillMaxWidth().clip(shape).background(paint.group)) {
            rows.forEachIndexed { index, row ->
                if (index > 0) SocratesDivider(Modifier.padding(start = if (row.icon == null) 16.dp else 48.dp, end = 1.dp), paint.line)
                SettingsRow(row, paint)
            }
        }
        note?.let {
            Text(it, Modifier.padding(horizontal = 12.dp), color = paint.muted,
                style = MaterialTheme.typography.bodySmall)
        }
    }
}

@Composable
private fun SettingsRow(row: SettingsEntry, paint: SettingsPaint) {
    val color = if (row.destructive) paint.danger else paint.ink
    val action = row.open?.let { Modifier.clickable(role = Role.Button, onClick = it) } ?: Modifier
    Row(Modifier.fillMaxWidth().heightIn(min = 52.dp).then(action).padding(horizontal = 14.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        row.icon?.let { glyph ->
            if (row.identity) Box(Modifier.size(32.dp).background(paint.line, CircleShape), contentAlignment = Alignment.Center) {
                ReferenceIcon(glyph, null, Modifier.size(19.dp), tint = color)
            } else ReferenceIcon(glyph, null, Modifier.size(20.dp), tint = color)
        }
        val value = row.value
        if (value == null) Text(row.title, Modifier.weight(1f), color = color, style = MaterialTheme.typography.bodyLarge)
        else SettingsValueLabels(row.title, value, color, paint.muted, Modifier.weight(1f))
        // A destructive action is not another destination.
        if (row.open != null && !row.destructive) ReferenceIcon(ReferenceGlyph.ChevronRight, null, Modifier.size(14.dp), tint = paint.muted)
    }
}

/** Never truncate the server or account name in a fixed trailing-value slot. */
@Composable
internal fun SettingsValueLabels(title: String, value: String, ink: Color, muted: Color, modifier: Modifier = Modifier) {
    BoxWithConstraints(modifier) {
        if (maxWidth < 220.dp || LocalDensity.current.fontScale >= 1.3f) {
            Column {
                Text(title, color = ink, style = MaterialTheme.typography.bodyLarge)
                Text(value, color = muted, style = MaterialTheme.typography.bodyMedium)
            }
        } else {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(title, Modifier.weight(1f), color = ink, style = MaterialTheme.typography.bodyLarge)
                Text(value, Modifier.weight(1f), color = muted, textAlign = TextAlign.End, style = MaterialTheme.typography.bodyMedium)
            }
        }
    }
}

@Composable
internal fun DirectorySearch(query: String, onChange: (String) -> Unit, label: String, modifier: Modifier = Modifier) {
    val focus = LocalFocusManager.current
    BasicTextField(query, onChange, modifier.semantics { contentDescription = label },
        singleLine = true, textStyle = MaterialTheme.typography.bodyMedium.copy(color = SocratesDesign.Ink),
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
        keyboardActions = KeyboardActions(onSearch = { focus.clearFocus() }), cursorBrush = SolidColor(SocratesDesign.Ink),
        decorationBox = { field ->
            Row(Modifier.heightIn(min = 48.dp).clip(CircleShape).background(SocratesDesign.PhoneControl).padding(start = 14.dp, end = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                ReferenceIcon(ReferenceGlyph.Search, null, Modifier.size(18.dp), tint = SocratesDesign.Muted)
                Box(Modifier.weight(1f)) {
                    if (query.isEmpty()) Text(label, color = SocratesDesign.Muted, style = MaterialTheme.typography.bodyMedium)
                    field()
                }
                if (query.isNotEmpty()) Box(Modifier.size(48.dp).clip(CircleShape)
                    .clickable(role = Role.Button) { onChange("") }.semantics { contentDescription = "清除搜索" },
                    contentAlignment = Alignment.Center) {
                    ReferenceIcon(ReferenceGlyph.Close, null, Modifier.size(16.dp), tint = SocratesDesign.Muted)
                }
            }
        })
}
