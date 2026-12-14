package com.socrates.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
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
    SocratesDesign.PhoneBackdrop, SocratesDesign.CardSurface, SocratesDesign.Line,
    SocratesDesign.Ink, if (dark) SocratesDesign.Muted else SocratesDesign.Ink.copy(alpha = .58f),
    if (dark) Color(0xFFFF9C95) else Color(0xFFB02D1C),
)

internal data class SettingsEntry(
    val title: String,
    val icon: ReferenceGlyph? = null,
    val value: String? = null,
    val keywords: String = "",
    val destructive: Boolean = false,
    val identity: Boolean = false,
    val highlighted: Boolean = false,
    val subtitle: String? = null,
    val open: (() -> Unit)? = null,
)

private data class SettingsSection(
    val id: String,
    val heading: String? = null,
    val rows: List<SettingsEntry>,
    val note: String? = null,
)

private enum class SettingsPage(val title: String, val tag: String) {
    Index("设置", "native-settings-index"),
    General("常规", "native-settings-general"),
    Customize("自定义 Socrates", "native-settings-customize"),
}

private enum class SettingsPrompt { About, Switch, Logout }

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
    onSwitchAccount: (() -> Unit)? = null,
    onPlugins: (() -> Unit)? = null,
) {
    var page by rememberSaveable(signedIn) { mutableStateOf(SettingsPage.Index) }
    var prompt by remember(signedIn, accountName) { mutableStateOf<SettingsPrompt?>(null) }
    val general = page == SettingsPage.General
    var query by rememberSaveable { mutableStateOf("") }
    val browseScroll = rememberLazyListState()
    val searchScroll = rememberLazyListState()
    val customizeScroll = rememberLazyListState()
    val indexScroll = when {
        page == SettingsPage.Customize -> customizeScroll
        query.isBlank() -> browseScroll
        else -> searchScroll
    }
    val generalScroll = rememberLazyListState()
    val paint = settingsPaint(isSystemInDarkTheme())
    val back = {
        when {
            page != SettingsPage.Index -> page = SettingsPage.Index
            query.isNotEmpty() -> query = ""
            else -> onClose()
        }
    }

    Dialog(onDismissRequest = back, properties = DialogProperties(
        usePlatformDefaultWidth = false, decorFitsSystemWindows = false, dismissOnClickOutside = false,
    )) {
        SyncDialogSystemBars()
        val focus = LocalFocusManager.current
        fun open(action: () -> Unit): () -> Unit = { focus.clearFocus(); action() }
        val details = generalSections(baseUrl, open(onConnection))
        val customize = if (!signedIn) emptyList() else listOf(
            SettingsSection("personal", rows = buildList {
                add(SettingsEntry("记忆", ReferenceGlyph.Memory, keywords = "个性化 memory memories", open = open(onMemory)))
                if (onPlugins != null) add(SettingsEntry("插件", ReferenceGlyph.Plugin, keywords = "扩展 plugins connectors", open = open(onPlugins)))
            })
        )
        val index = indexSections(
            signedIn, accountName,
            onAccount = open(onAccount),
            onSwitch = onSwitchAccount?.let { open { prompt = SettingsPrompt.Switch } },
            onProviders = open(onProviders),
            onCustomize = open { page = SettingsPage.Customize },
            customizeHint = customize.flatMap { it.rows }.joinToString("、") { it.title },
            onVoice = open(onVoice),
            onAuth = open { if (signedIn) prompt = SettingsPrompt.Logout else onAuth() },
            onGeneral = open { page = SettingsPage.General },
        )
        val visible = when {
            general -> details
            page == SettingsPage.Customize -> customize
            query.isBlank() -> index
            else -> (index + details + customize).mapNotNull { section ->
                val matches = section.rows.filter {
                    settingsQueryMatches(query, section.heading.orEmpty(), it.title, it.value.orEmpty(), it.keywords)
                }
                if (matches.isEmpty()) null else section.copy(
                    heading = when (section) {
                        in details -> "常规 · ${section.heading}"
                        in customize -> SettingsPage.Customize.title
                        else -> section.heading
                    },
                    rows = matches, note = null,
                )
            }
        }
        Box(Modifier.fillMaxSize().background(paint.page).windowInsetsPadding(AppSafeInsets).imePadding(),
            contentAlignment = Alignment.TopCenter) {
            NativeSurfaceEntrance(Modifier.widthIn(max = 640.dp).fillMaxSize()) {
                Column(Modifier.fillMaxSize().semantics { paneTitle = page.title }.testTag(page.tag)) {
                    SettingsHeader(page.title, paint, open(back), open { prompt = SettingsPrompt.About })
                    // Transition only the changed content. Typing never remounts the field or the list.
                    key(page) {
                        NativeSurfaceEntrance(Modifier.weight(1f).fillMaxWidth(), distance = 4.dp,
                            duration = SocratesMotion.FastMillis, initialAlpha = .8f) {
                            Column(Modifier.fillMaxSize()) {
                                SettingsList(visible, paint, if (general) generalScroll else indexScroll, Modifier.weight(1f))
                            }
                        }
                    }
                }
                if (page == SettingsPage.Index) Box(Modifier.fillMaxSize(), contentAlignment = Alignment.BottomCenter) {
                    Box(Modifier.fillMaxWidth().background(Brush.verticalGradient(listOf(
                        paint.page.copy(alpha = 0f), paint.page.copy(alpha = .9f), paint.page,
                    ))).padding(start = 20.dp, end = 20.dp, top = 36.dp, bottom = 12.dp)) {
                        DirectorySearch(query, {
                            query = it
                            searchScroll.requestScrollToItem(0)
                        }, "搜索设置", Modifier.fillMaxWidth().testTag("native-settings-search"), floating = true)
                    }
                }
            }
        }
    }
    when (prompt) {
        SettingsPrompt.About -> SocratesAlert(
            onDismissRequest = { prompt = null },
            title = { Text("关于 Socrates") },
            text = { Text("应用版本 ${BuildConfig.VERSION_NAME}", color = paint.muted) },
            confirmButton = { SocratesTextButton({ prompt = null }) { Text("好") } },
        )
        SettingsPrompt.Switch, SettingsPrompt.Logout -> {
            val switching = prompt == SettingsPrompt.Switch
            SocratesAlert(
                onDismissRequest = { prompt = null },
                title = { Text(if (switching) "切换账户？" else "退出登录？") },
                text = {
                    val name = accountName.ifBlank { "当前账户" }
                    Text(if (switching) "将退出 $name，再登录其他账户。未发送的草稿会被清除。" else name, color = paint.muted)
                },
                dismissButton = { SocratesTextButton({ prompt = null }) { Text("取消") } },
                confirmButton = {
                    SocratesTextButton({
                        prompt = null
                        if (switching) onSwitchAccount?.invoke() else onAuth()
                    }) { Text(if (switching) "退出并切换" else "退出登录", color = paint.danger) }
                },
            )
        }
        null -> Unit
    }
}

private fun indexSections(
    signedIn: Boolean,
    accountName: String,
    onAccount: () -> Unit,
    onSwitch: (() -> Unit)?,
    onProviders: () -> Unit,
    onCustomize: () -> Unit,
    customizeHint: String,
    onVoice: () -> Unit,
    onAuth: () -> Unit,
    onGeneral: () -> Unit,
): List<SettingsSection> = buildList {
    add(SettingsSection("account", rows = buildList {
        if (signedIn) {
            add(SettingsEntry("账户", ReferenceGlyph.Person, accountName.takeIf { it.isNotBlank() && it != "登录" },
                keywords = "账号资料与安全 帐号 密码 邮箱 用量 account profile password email", identity = true, open = onAccount))
            if (onSwitch != null) add(SettingsEntry("切换账户", ReferenceGlyph.Refresh,
                keywords = "切换账号 switch account", open = onSwitch))
            add(SettingsEntry("模型与服务商", ReferenceGlyph.MoreApps,
                keywords = "模型与服务 供应商 提供商 密钥 model provider api key", highlighted = true, open = onProviders))
        } else add(SettingsEntry("登录 Socrates", ReferenceGlyph.Person, keywords = "登入 login sign in",
            highlighted = true, open = onAuth))
    }))
    if (signedIn) add(SettingsSection("customize", rows = listOf(
        SettingsEntry(SettingsPage.Customize.title, ReferenceGlyph.StuffTools, subtitle = customizeHint,
            keywords = "个性化 customize personalize", open = onCustomize),
    )))
    add(SettingsSection("preferences", rows = buildList {
        add(SettingsEntry("常规", ReferenceGlyph.Settings, keywords = "偏好设置 通用 general", open = onGeneral))
        if (signedIn) add(SettingsEntry("语音", ReferenceGlyph.VoiceWave,
            keywords = "语音输入偏好 录音 麦克风 听写 识别语言 voice dictation microphone", open = onVoice))
    }))
    if (signedIn) add(SettingsSection("login", rows = listOf(
        SettingsEntry("退出登录", ReferenceGlyph.SignOut, keywords = "登出 logout sign out", destructive = true, open = onAuth),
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
private fun SettingsHeader(title: String, paint: SettingsPaint, back: () -> Unit, about: () -> Unit) {
    Box(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 12.dp)) {
        SettingsHeaderButton(ReferenceGlyph.Back, "返回", back, Modifier.align(Alignment.CenterStart))
        Text(title, Modifier.align(Alignment.Center).padding(horizontal = 56.dp).semantics { heading() },
            color = paint.ink, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold,
            textAlign = TextAlign.Center)
        SettingsHeaderButton(ReferenceGlyph.Info, "关于 Socrates", about, Modifier.align(Alignment.CenterEnd))
    }
}

private fun Modifier.floatingControl(): Modifier {
    val shade = Color.Black.copy(alpha = .2f)
    return shadow(12.dp, CircleShape, ambientColor = shade, spotColor = shade)
        .background(SocratesDesign.FloatSurface, CircleShape)
}

@Composable
private fun SettingsHeaderButton(glyph: ReferenceGlyph, label: String, action: () -> Unit, modifier: Modifier) {
    Box(modifier.size(48.dp), contentAlignment = Alignment.Center) {
        Box(Modifier.size(44.dp).floatingControl())
        val tag = if (glyph == ReferenceGlyph.Back) "native-settings-back" else "native-settings-about"
        SocratesIconButton(action, Modifier.fillMaxSize().testTag(tag).semantics { contentDescription = label }) {
            val size = if (glyph == ReferenceGlyph.Back) 30.dp else 24.dp
            ReferenceIcon(glyph, null, Modifier.size(size), tint = SocratesDesign.Ink)
        }
    }
}

@Composable
private fun SettingsList(sections: List<SettingsSection>, paint: SettingsPaint, state: LazyListState, modifier: Modifier) {
    LazyColumn(modifier.fillMaxWidth(), state = state,
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 18.dp, bottom = 88.dp),
        verticalArrangement = Arrangement.spacedBy(32.dp)) {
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
        val shape = RoundedCornerShape(26.dp)
        Column(Modifier.fillMaxWidth().clip(shape).background(paint.group).border(1.dp, paint.line, shape)) {
            rows.forEachIndexed { index, row ->
                Box {
                    SettingsRow(row, paint)
                    if (index > 0) SocratesDivider(color = paint.line)
                }
            }
        }
        note?.let {
            Text(it, Modifier.padding(horizontal = 12.dp), color = paint.muted,
                style = MaterialTheme.typography.bodySmall)
        }
    }
}

private fun accountInitials(name: String): String =
    name.substringBefore('@').trim().split(Regex("""\s+""")).filter(String::isNotEmpty)
        .take(2).joinToString("") { it.substring(0, it.offsetByCodePoints(0, 1)) }.uppercase()

@Composable
private fun SettingsRow(row: SettingsEntry, paint: SettingsPaint) {
    val color = when {
        row.destructive -> paint.danger
        row.highlighted -> if (isSystemInDarkTheme()) SocratesDesign.Link else SocratesDesign.Accent
        else -> paint.ink
    }
    val action = row.open?.let { Modifier.clickable(role = Role.Button, onClick = it) } ?: Modifier
    val minHeight = if (row.subtitle == null) 54.dp else 70.dp
    Row(Modifier.fillMaxWidth().heightIn(min = minHeight).then(action).padding(horizontal = 16.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        row.icon?.let { glyph ->
            if (row.identity && row.value != null) {
                val initials = remember(row.value) { accountInitials(row.value) }
                Box(Modifier.size(24.dp).background(SocratesDesign.Avatar, CircleShape).clearAndSetSemantics {},
                    contentAlignment = Alignment.Center) {
                    Text(initials, color = Color.White, style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.Normal, maxLines = 1)
                }
            } else ReferenceIcon(glyph, null, Modifier.size(24.dp), tint = color)
        }
        when {
            row.value != null -> SettingsValueLabels(row.title, row.value, color, paint.muted, Modifier.weight(1f))
            row.subtitle != null -> Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(row.title, color = color, style = MaterialTheme.typography.bodyLarge)
                Text(row.subtitle, color = paint.muted, style = MaterialTheme.typography.bodyMedium)
            }
            else -> Text(row.title, Modifier.weight(1f), color = color, style = MaterialTheme.typography.bodyLarge)
        }
        // A destructive action is not another destination.
        if (row.open != null && !row.destructive) ReferenceIcon(ReferenceGlyph.ChevronRight, null, Modifier.size(16.dp), tint = SocratesDesign.Faint)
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
                Text(value, Modifier.weight(1f), color = muted, textAlign = TextAlign.End, style = MaterialTheme.typography.bodyLarge)
            }
        }
    }
}

@Composable
internal fun DirectorySearch(
    query: String,
    onChange: (String) -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    floating: Boolean = false,
) {
    val focus = LocalFocusManager.current
    val text = if (floating) MaterialTheme.typography.bodyLarge else MaterialTheme.typography.bodyMedium
    val surface = if (floating) Modifier.floatingControl() else Modifier.background(SocratesDesign.PhoneControl, CircleShape)
    BasicTextField(query, onChange, modifier.semantics { contentDescription = label },
        singleLine = true, textStyle = text.copy(color = SocratesDesign.Ink),
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
        keyboardActions = KeyboardActions(onSearch = { focus.clearFocus() }), cursorBrush = SolidColor(SocratesDesign.Ink),
        decorationBox = { field ->
            Row(Modifier.heightIn(min = 48.dp).then(surface).clip(CircleShape).padding(start = 14.dp, end = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(if (floating) 18.dp else 10.dp),
                verticalAlignment = Alignment.CenterVertically) {
                ReferenceIcon(ReferenceGlyph.Search, null, Modifier.size(if (floating) 20.dp else 18.dp),
                    tint = if (floating) SocratesDesign.Faint else SocratesDesign.Muted)
                Box(Modifier.weight(1f)) {
                    if (query.isEmpty()) Text(label, color = SocratesDesign.Muted, style = text)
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
