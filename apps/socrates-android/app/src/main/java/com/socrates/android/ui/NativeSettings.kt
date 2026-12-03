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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import androidx.core.view.WindowCompat
import com.socrates.android.BuildConfig

/** Scoped to these screens: chat and existing settings editors keep their colors. */
private data class SettingsPaint(
    val page: Color, val group: Color, val line: Color, val ink: Color, val muted: Color, val danger: Color,
) {
    companion object {
        val Dark = SettingsPaint(Color.Black, Color(0xFF303030), Color(0xFF454545),
            Color(0xFFF5F5F5), Color(0xFFB5B5B5), Color(0xFFFF9C95))
        val Light = SettingsPaint(Color.White, Color(0xFFF3F3F3), Color(0xFFDEDEDE),
            Color(0xFF1F1F1F), Color(0xFF5F5F5), Color(0xFFB02D1C))
    }
}

private data class SettingsEntry(
    val title: String,
    val icon: ReferenceGlyph? = null,
    val value: String? = null,
    val keywords: String = "",
    val destructive: Boolean = false,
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
    val indexScroll = rememberLazyListState()
    val generalScroll = rememberLazyListState()
    val dark = isSystemInDarkTheme()
    val paint = if (dark) SettingsPaint.Dark else SettingsPaint.Light
    val back = { if (general) general = false else onClose() }

    Dialog(onDismissRequest = back, properties = DialogProperties(
        usePlatformDefaultWidth = false, decorFitsSystemWindows = false, dismissOnClickOutside = false,
    )) {
        val view = LocalView.current
        SideEffect {
            (view.parent as? DialogWindowProvider)?.window?.let { window ->
                WindowCompat.getInsetsController(window, window.decorView).apply {
                    isAppearanceLightStatusBars = !dark
                    isAppearanceLightNavigationBars = !dark
                }
            }
        }
        val focus = LocalFocusManager.current
        Column(Modifier.fillMaxSize().background(paint.page).windowInsetsPadding(AppSafeInsets).imePadding()
            .testTag(if (general) "native-settings-general" else "native-settings-index")) {
            SettingsHeader(if (general) "常规" else "设置", paint, back)
            val sections = if (general) generalSections(baseUrl, onConnection) else indexSections(
                signedIn, accountName, onAccount, onProviders, onMemory, onVoice, onAuth,
                onGeneral = { focus.clearFocus(); general = true },
            )
            val visible = if (general || query.isBlank()) sections else sections.mapNotNull { section ->
                val matching = section.rows.filter { row ->
                    "${row.title} ${row.keywords}".contains(query.trim(), ignoreCase = true)
                }
                if (matching.isEmpty()) null else section.copy(rows = matching)
            }
            // Keep the index scroll and search query when a user returns from General.
            SettingsList(visible, paint, if (general) generalScroll else indexScroll, Modifier.weight(1f))
            if (!general) SettingsSearch(query, { query = it }, paint)
        }
    }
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
        SettingsEntry("账号资料与安全", ReferenceGlyph.Person, accountName, keywords = "帐号", open = onAccount),
    )))
    add(SettingsSection("preferences", rows = buildList {
        add(SettingsEntry("常规", ReferenceGlyph.Settings, keywords = "连接设置 服务器 API 应用版本", open = onGeneral))
        if (signedIn) {
            add(SettingsEntry("模型与服务商", ReferenceGlyph.Plugin, open = onProviders))
            add(SettingsEntry("记忆", ReferenceGlyph.Reasoning, open = onMemory))
            add(SettingsEntry("语音输入偏好", ReferenceGlyph.Mic, open = onVoice))
        }
    }))
    add(SettingsSection("login", rows = listOf(
        SettingsEntry(
            if (signedIn) "退出登录" else "登录 Socrates",
            if (signedIn) ReferenceGlyph.SignOut else ReferenceGlyph.Person,
            destructive = signedIn, open = onAuth,
        ),
    )))
}

private fun generalSections(baseUrl: String, onConnection: () -> Unit): List<SettingsSection> = listOf(
    SettingsSection("connection", "服务连接", listOf(SettingsEntry(
        "连接设置", value = runCatching { java.net.URI(baseUrl).host }.getOrNull() ?: baseUrl,
        open = onConnection,
    )), note = "切换服务器会退出当前原生账号。"),
    SettingsSection("about", "关于", listOf(
        SettingsEntry("应用版本", value = BuildConfig.VERSION_NAME),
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
    LazyColumn(modifier.fillMaxWidth(), state = state, contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(20.dp)) {
        if (sections.isEmpty()) {
            item { Text("未找到相关设置", Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                color = paint.muted, style = MaterialTheme.typography.bodyMedium) }
        }
        items(sections, key = { it.id }) { section ->
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                section.heading?.let {
                    Text(it, Modifier.padding(horizontal = 12.dp).semantics { heading() },
                        color = paint.muted, style = MaterialTheme.typography.labelMedium)
                }
                val shape = RoundedCornerShape(24.dp)
                Column(Modifier.fillMaxWidth().clip(shape).background(paint.group).border(1.dp, paint.line, shape)) {
                    section.rows.forEachIndexed { index, row ->
                        if (index > 0) SocratesDivider(Modifier.padding(start = if (row.icon == null) 16.dp else 48.dp, end = 1.dp), paint.line)
                        SettingsRow(row, paint)
                    }
                }
                section.note?.let {
                    Text(it, Modifier.padding(horizontal = 12.dp), color = paint.muted,
                        style = MaterialTheme.typography.bodySmall)
                }
            }
        }
    }
}

@Composable
private fun SettingsRow(row: SettingsEntry, paint: SettingsPaint) {
    val color = if (row.destructive) paint.danger else paint.ink
    val action = row.open?.let { Modifier.clickable(role = Role.Button, onClick = it) } ?: Modifier
    Row(Modifier.fillMaxWidth().heightIn(min = 50.dp).then(action).padding(horizontal = 16.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        row.icon?.let { ReferenceIcon(it, null, Modifier.size(20.dp), tint = color) }
        Text(row.title, Modifier.weight(1f), color = color, style = MaterialTheme.typography.bodyMedium)
        row.value?.let {
            Text(it, Modifier.weight(0.9f, fill = false), color = paint.muted, style = MaterialTheme.typography.bodySmall,
                maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (row.open != null) ReferenceIcon(ReferenceGlyph.ChevronRight, null, Modifier.size(14.dp), tint = paint.muted)
    }
}

@Composable
private fun SettingsSearch(query: String, onChange: (String) -> Unit, paint: SettingsPaint) {
    val focus = LocalFocusManager.current
    BasicTextField(query, onChange, Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 12.dp)
        .testTag("native-settings-search").semantics { contentDescription = "搜索设置" },
        singleLine = true, textStyle = MaterialTheme.typography.bodyMedium.copy(color = paint.ink),
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
        keyboardActions = KeyboardActions(onSearch = { focus.clearFocus() }), cursorBrush = SolidColor(paint.ink),
        decorationBox = { field ->
            Row(Modifier.heightIn(min = 48.dp).clip(CircleShape).background(paint.group).padding(start = 14.dp, end = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                ReferenceIcon(ReferenceGlyph.Search, null, Modifier.size(18.dp), tint = paint.muted)
                Box(Modifier.weight(1f)) {
                    if (query.isEmpty()) Text("搜索设置", color = paint.muted, style = MaterialTheme.typography.bodyMedium)
                    field()
                }
                if (query.isNotEmpty()) Box(Modifier.size(48.dp).clip(CircleShape)
                    .clickable(role = Role.Button) { onChange("") }.semantics { contentDescription = "清除搜索" },
                    contentAlignment = Alignment.Center) {
                    ReferenceIcon(ReferenceGlyph.Close, null, Modifier.size(16.dp), tint = paint.muted)
                }
            }
        })
}
