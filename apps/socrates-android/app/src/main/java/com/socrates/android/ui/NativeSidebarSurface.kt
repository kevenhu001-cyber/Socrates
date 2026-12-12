@file:OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)

package com.socrates.android.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.socrates.android.data.ChatSession
import com.socrates.android.data.SessionActions
import com.socrates.android.data.SessionHistory
import java.time.ZonedDateTime
import kotlinx.coroutines.delay

@Composable
internal fun NativeSidebarSurface(
    ui: ChatUiState, onNew: () -> Unit, onSelect: (ChatSession) -> Unit, onClose: () -> Unit,
    onHome: () -> Unit, onLearning: () -> Unit, onMore: () -> Unit, onAccount: () -> Unit, onProfile: () -> Unit,
    onRefresh: () -> Unit, onSessionMenu: (ChatSession) -> Unit, onRestore: (ChatSession) -> Unit,
    onGlobalSearch: (String) -> Unit,
) {
    var searching by rememberSaveable(ui.loggedIn, ui.baseUrl, ui.accountName) { mutableStateOf(false) }
    var query by rememberSaveable(ui.loggedIn, ui.baseUrl, ui.accountName) { mutableStateOf("") }
    var archived by rememberSaveable(ui.loggedIn, ui.baseUrl, ui.accountName) { mutableStateOf(false) }
    var tag by rememberSaveable(ui.loggedIn, ui.baseUrl, ui.accountName) { mutableStateOf<String?>(null) }
    var now by remember { mutableStateOf(ZonedDateTime.now()) }
    LaunchedEffect(Unit) {
        while (true) {
            val midnight = now.toLocalDate().plusDays(1).atStartOfDay(now.zone)
            delay(java.time.Duration.between(ZonedDateTime.now(), midnight).toMillis().coerceAtLeast(1L))
            now = ZonedDateTime.now()
        }
    }
    val knownTags = remember(ui.sessions) { SessionHistory.knownTags(ui.sessions) }
    val grouped = remember(ui.sessions, query, archived, tag, now) {
        SessionHistory.filter(ui.sessions, query, archived, tag).groupBy { SessionHistory.groupLabel(it, now) }
    }
    val requestFocus = remember { FocusRequester() }
    val focus = LocalFocusManager.current
    var focusOnOpen by remember { mutableStateOf(false) }
    LazyColumn(
        Modifier.testTag("sidebar-list").fillMaxSize().windowInsetsPadding(AppSafeInsets),
        contentPadding = PaddingValues(start = 12.dp, end = 12.dp, bottom = 8.dp),
        verticalArrangement = SidebarFooterArrangement,
    ) {
        item(key = "sidebar-header") {
            Row(Modifier.fillMaxWidth().heightIn(min = 44.dp).padding(end = 4.dp),
                horizontalArrangement = Arrangement.End, verticalAlignment = Alignment.CenterVertically) {
                SocratesIconButton(onClick = onClose, modifier = Modifier.size(48.dp)) {
                    ReferenceIcon(ReferenceGlyph.ChevronLeft, "关闭导航", Modifier.size(20.dp))
                }
            }
        }
        item(key = "sidebar-search") {
            AnimatedVisibility(searching) {
                Column(Modifier.padding(horizontal = 4.dp, vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    SocratesField(query, { query = it }, Modifier.fillMaxWidth().focusRequester(requestFocus),
                        placeholder = { Text("搜索历史会话") }, singleLine = true, shape = CircleShape,
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                        keyboardActions = KeyboardActions(onDone = { focus.clearFocus() }))
                    if (focusOnOpen) LaunchedEffect(Unit) { requestFocus.requestFocus(); focusOnOpen = false }
                    if (knownTags.isNotEmpty() || tag != null) {
                        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            SocratesFilterChip(tag == null, { tag = null }, { Text("全部标签") })
                            (knownTags + listOfNotNull(tag)).distinct().forEach { label ->
                                SocratesFilterChip(tag == label, { tag = if (tag == label) null else label }, { Text(label, maxLines = 1) })
                            }
                        }
                    }
                    SidebarDestination(ReferenceGlyph.Globe, "在服务器搜索消息全文") { onGlobalSearch(query.trim()) }
                }
            }
        }
        if (!searching) {
            item(key = "phone-directory") {
                Column(Modifier.padding(bottom = 14.dp)) {
                    PhoneDirectoryDestination(ReferenceGlyph.Home, "主页", onHome)
                    PhoneDirectoryDestination(ReferenceGlyph.Memory, "学习中心", onLearning)
                    PhoneDirectoryDestination(ReferenceGlyph.MoreApps, "更多", onMore)
                }
            }
        }
        if (ui.loggedIn) {
            item(key = "history") {
                SocratesDivider(Modifier.padding(vertical = 6.dp))
                Row(Modifier.fillMaxWidth().padding(start = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(if (archived) "归档对话" else "最近对话", Modifier.weight(1f).semantics { heading() }, style = MaterialTheme.typography.titleSmall)
                    SocratesTextButton(onClick = { archived = !archived }) {
                        Text(if (archived) "返回最近对话" else "查看归档", style = MaterialTheme.typography.labelMedium, color = SocratesDesign.Muted)
                    }
                }
            }
            if (grouped.isEmpty()) item(key = "empty") {
                val filtered = query.isNotBlank() || tag != null
                val waiting = ui.busy && ui.sessions.isEmpty()
                Column(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 8.dp)) {
                    Text(when {
                        waiting -> "正在载入会话…"
                        filtered -> "没有匹配的对话"
                        archived -> "没有已归档的对话"
                        else -> "还没有对话"
                    }, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, style = MaterialTheme.typography.bodyMedium, color = SocratesDesign.Muted)
                    if (filtered && !waiting) SocratesTextButton(onClick = { query = ""; tag = null }) { Text("清除筛选") }
                    else if (!ui.busy) SocratesTextButton(onClick = onRefresh) { Text("刷新") }
                }
            }
            grouped.forEach { (label, sessions) ->
                item(key = "group-$label") {
                    Text(label, Modifier.padding(start = 10.dp, top = 12.dp, bottom = 4.dp).semantics { heading() },
                        style = MaterialTheme.typography.labelMedium, color = SocratesDesign.Muted)
                }
                items(sessions, key = { "session-${it.id}" }, contentType = { "session" }) { session ->
                    SidebarSession(session, selected = ui.current?.id == session.id, showPreview = query.isNotBlank(),
                        archived = archived, onSelect = { onSelect(session) }, onManage = { onSessionMenu(session) },
                        onRestore = { onRestore(session) })
                }
            }
        }
        item(key = "sidebar-footer") {
            Row(Modifier.fillMaxWidth().padding(start = 4.dp, end = 4.dp, top = 8.dp, bottom = 26.dp),
                horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                SocratesButton(onClick = onNew, modifier = Modifier.height(48.dp),
                    shape = CircleShape, containerColor = SocratesDesign.PhoneNew, contentColor = SocratesDesign.OnAccent,
                    contentPadding = PaddingValues(horizontal = 20.dp)) {
                    ReferenceIcon(ReferenceGlyph.NewChat, null, Modifier.size(24.dp))
                    Spacer(Modifier.width(10.dp)); Text("新建", style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Medium)
                }
                Row(Modifier.height(48.dp).clip(CircleShape).background(SocratesDesign.PhoneControl)
                    .border(1.dp, SocratesDesign.PhoneEdge, CircleShape).padding(horizontal = 2.dp),
                    verticalAlignment = Alignment.CenterVertically) {
                    SocratesIconButton(onClick = onAccount, modifier = Modifier.size(44.dp, 48.dp).semantics { contentDescription = "账号" }) {
                        Box(Modifier.size(32.dp).clip(CircleShape).background(SocratesDesign.Avatar).clearAndSetSemantics {},
                            contentAlignment = Alignment.Center) {
                            Text(if (ui.loggedIn) ui.accountName.take(1).uppercase().ifBlank { "S" } else "S",
                                style = MaterialTheme.typography.labelLarge, color = SocratesDesign.OnAccent, maxLines = 1)
                        }
                    }
                    SocratesIconButton(onClick = {
                        focusOnOpen = !searching
                        searching = !searching
                        if (!searching) { focus.clearFocus(); query = ""; tag = null }
                    }, modifier = Modifier.size(44.dp, 48.dp)) {
                        ReferenceIcon(ReferenceGlyph.Search, "搜索对话", Modifier.size(24.dp), SocratesDesign.Ink)
                    }
                    SocratesIconButton(onClick = onProfile, modifier = Modifier.size(44.dp, 48.dp)) {
                        ReferenceIcon(ReferenceGlyph.Settings, "设置", Modifier.size(20.dp), SocratesDesign.Ink)
                    }
                }
            }
        }
    }
}

@Composable
private fun SidebarDestination(icon: ReferenceGlyph, label: String, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(SocratesDesign.RowRadius))
        .clickable(role = Role.Button, onClick = onClick).padding(horizontal = 10.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically) {
        ReferenceIcon(icon, null, Modifier.size(20.dp), SocratesDesign.Ink)
        Spacer(Modifier.width(12.dp))
        Text(label, style = MaterialTheme.typography.bodyLarge, color = SocratesDesign.Ink)
    }
}

@Composable
private fun PhoneDirectoryDestination(icon: ReferenceGlyph, label: String, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).clip(RoundedCornerShape(SocratesDesign.RowRadius))
        .clickable(role = Role.Button, onClick = onClick).padding(horizontal = 10.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically) {
        ReferenceIcon(icon, null, Modifier.size(26.dp), SocratesDesign.Ink)
        Spacer(Modifier.width(16.dp))
        Text(label, fontSize = 21.sp, lineHeight = 30.sp, fontWeight = FontWeight.Medium, color = SocratesDesign.Ink)
    }
}

@Composable
private fun SidebarSession(session: ChatSession, selected: Boolean, showPreview: Boolean, archived: Boolean,
    onSelect: () -> Unit, onManage: () -> Unit, onRestore: () -> Unit) {
    val title = session.title.ifBlank { session.topic.ifBlank { "新对话" } }
    val tags = SessionHistory.tags(session)
    val preview = if (showPreview) session.wire?.opt("preview") as? String else null
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(SocratesDesign.RowRadius))
        .background(if (selected) SocratesDesign.Selected else Color.Transparent), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f).heightIn(min = 48.dp)
            .combinedClickable(role = Role.Button, onClick = onSelect, onLongClickLabel = "管理会话", onLongClick = onManage)
            .semantics { this.selected = selected }.padding(horizontal = 10.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.Center) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (SessionActions.isPinned(session)) {
                    ReferenceIcon(ReferenceGlyph.PinFilled, "已置顶", Modifier.size(14.dp), SocratesDesign.Muted)
                    Spacer(Modifier.width(6.dp))
                }
                Text(title, style = MaterialTheme.typography.bodyMedium, fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                    maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            if (tags.isNotEmpty()) Text(tags.joinToString(" · "), style = MaterialTheme.typography.bodySmall,
                color = SocratesDesign.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (!preview.isNullOrBlank()) Text(preview, style = MaterialTheme.typography.bodySmall,
                color = SocratesDesign.Muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        if (archived) SocratesTextButton(onClick = onRestore) { Text("恢复", style = MaterialTheme.typography.labelMedium) }
        else SocratesIconButton(onClick = onManage, modifier = Modifier.size(48.dp)) {
            ReferenceIcon(ReferenceGlyph.MoreHorizontal, "管理会话：$title", Modifier.size(18.dp), SocratesDesign.Muted)
        }
    }
}
