@file:OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)

package com.socrates.android.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.socrates.android.data.ChatSession
import com.socrates.android.data.SessionActions
import com.socrates.android.data.SessionHistory

@Composable
internal fun NativeSidebarSurface(
    ui: ChatUiState, onNew: () -> Unit, onSelect: (ChatSession) -> Unit, onClose: () -> Unit,
    onHome: () -> Unit, onLearning: () -> Unit, onMore: () -> Unit, onProfile: () -> Unit,
    onRefresh: () -> Unit, onSessionMenu: (ChatSession) -> Unit, onRestore: (ChatSession) -> Unit,
    onGlobalSearch: (String) -> Unit, onAuth: () -> Unit,
) {
    var searching by rememberSaveable(ui.loggedIn, ui.baseUrl, ui.accountName) { mutableStateOf(false) }
    var query by rememberSaveable(ui.loggedIn, ui.baseUrl, ui.accountName) { mutableStateOf("") }
    var archived by rememberSaveable(ui.loggedIn, ui.baseUrl, ui.accountName) { mutableStateOf(false) }
    var tag by rememberSaveable(ui.loggedIn, ui.baseUrl, ui.accountName) { mutableStateOf<String?>(null) }
    val sessions = remember(ui.sessions, query, archived, tag) {
        SessionHistory.filter(ui.sessions, query, archived, tag)
    }
    val requestFocus = remember { FocusRequester() }
    val focus = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    var focusOnOpen by remember { mutableStateOf(false) }
    fun toggleSearch() {
        searching = !searching
        focusOnOpen = searching
        if (!searching) {
            focus.clearFocus()
            query = ""
            tag = null
            archived = false
        }
    }
    BackHandler(enabled = searching) { toggleSearch() }

    // Opening search from deep in history must reveal its field without losing the reading position.
    val history = rememberLazyListState()
    val searchResults = rememberLazyListState()
    val listState = if (searching) searchResults else history
    val previousSearching = remember { mutableStateOf(searching) }
    LaunchedEffect(searching) {
        if (searching && !previousSearching.value) searchResults.scrollToItem(0)
        previousSearching.value = searching
    }
    val insets = AppSafeInsets.asPaddingValues()
    val top = if (searching) 12.dp else (53.dp - insets.calculateTopPadding()).coerceAtLeast(12.dp)
    val bottom = (34.dp - insets.calculateBottomPadding()).coerceAtLeast(8.dp)
    val dockHeight = 64.dp + bottom
    Box(Modifier.fillMaxSize().windowInsetsPadding(AppSafeInsets)
        .semantics { dismiss("关闭导航") { onClose(); true } }) {
        LazyColumn(
            Modifier.testTag("sidebar-list").fillMaxSize(),
            state = listState,
            contentPadding = PaddingValues(start = 0.dp, end = 0.dp, top = top, bottom = dockHeight + 12.dp),
        ) {
            if (searching) {
                item(key = "sidebar-search") {
                    val knownTags = remember(ui.sessions) { SessionHistory.knownTags(ui.sessions) }
                    NativeSurfaceEntrance(distance = 4.dp, duration = SocratesMotion.FastMillis, initialAlpha = .6f) {
                        Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                SocratesIconButton(onClick = { toggleSearch() }, modifier = Modifier.size(48.dp)) {
                                    ReferenceIcon(ReferenceGlyph.Back, "退出搜索", Modifier.size(22.dp), SocratesDesign.Ink)
                                }
                                SocratesField(query, { query = it }, Modifier.weight(1f).focusRequester(requestFocus),
                                    placeholder = { Text("搜索历史会话") }, singleLine = true, shape = CircleShape,
                                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                                    keyboardActions = KeyboardActions(onDone = { keyboard?.hide(); focus.clearFocus() }))
                            }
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
            } else {
                item(key = "phone-directory") {
                    Column(Modifier.padding(start = 16.dp, end = 16.dp, bottom = 8.dp)) {
                        SidebarHeader()
                        PhoneDirectoryDestination(ReferenceGlyph.Home, "主页", onHome)
                        PhoneDirectoryDestination(ReferenceGlyph.Memory, "学习中心", onLearning)
                        PhoneDirectoryDestination(ReferenceGlyph.MoreApps, "更多", onMore)
                    }
                }
            }
            if (ui.loggedIn) {
                if (!searching) item(key = "history-label") {
                    Text("最近使用", Modifier.padding(start = 28.dp, end = 16.dp, top = 7.dp, bottom = 2.dp).semantics { heading() },
                        fontSize = 13.sp, lineHeight = 18.sp, fontWeight = FontWeight.Medium, color = SocratesDesign.Muted)
                }
                if (searching) item(key = "history") {
                    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(start = 16.dp, end = 8.dp),
                        verticalAlignment = Alignment.CenterVertically) {
                        Text(if (archived) "归档对话" else "聊天", Modifier.weight(1f).semantics { heading() },
                            fontSize = 13.sp, lineHeight = 18.sp, fontWeight = FontWeight.Medium, color = SocratesDesign.Muted)
                        SocratesTextButton(onClick = { archived = !archived }) {
                            Text(if (archived) "返回聊天" else "查看归档", color = SocratesDesign.Muted)
                        }
                    }
                }
                if (sessions.isEmpty()) item(key = "empty") {
                    val filtered = query.isNotBlank() || tag != null
                    val waiting = ui.busy && ui.sessions.isEmpty()
                    Column(Modifier.fillMaxWidth().padding(horizontal = 28.dp, vertical = 8.dp)) {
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
                items(sessions, key = { "session-${it.id}" }, contentType = { "session" }) { session ->
                    SidebarSession(session, selected = ui.current?.id == session.id, searching = searching && (query.isNotBlank() || tag != null || archived),
                        archived = archived, onSelect = { onSelect(session) }, onManage = { onSessionMenu(session) },
                        onRestore = { onRestore(session) })
                }
            } else {
                item(key = "guest-state") {
                    Column(
                        Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 18.dp)
                            .clip(RoundedCornerShape(SocratesDesign.DialogRadius))
                            .background(SocratesDesign.CardSurface)
                            .border(Dp.Hairline, SocratesDesign.LineSubtle, RoundedCornerShape(SocratesDesign.DialogRadius))
                            .padding(horizontal = 16.dp, vertical = 14.dp)
                            .testTag("sidebar-guest-state"),
                    ) {
                        Text("登录后同步聊天历史", fontSize = 16.sp, lineHeight = 23.sp,
                            fontWeight = FontWeight.Medium, color = SocratesDesign.Ink)
                        Spacer(Modifier.height(4.dp))
                        Text("会话、资料库、模型配置和跨设备记录会显示在这里。",
                            fontSize = 13.sp, lineHeight = 19.sp, color = SocratesDesign.Muted)
                        Spacer(Modifier.height(12.dp))
                        SocratesButton(onClick = onAuth, modifier = Modifier.fillMaxWidth()) {
                            Text("登录或创建账户", fontSize = 14.sp, fontWeight = FontWeight.Medium)
                        }
                    }
                }
            }
        }

        // Only the list scrolls under the fixed dock. Don't route taps between controls into a faded row.
        val surface = SocratesDesign.SidebarSurface
        Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(dockHeight + 12.dp)
            .background(Brush.verticalGradient(0f to surface.copy(alpha = 0f), .55f to surface.copy(alpha = .82f), 1f to surface)))
        Box(Modifier.align(Alignment.BottomCenter).blockPointerFallthrough().padding(bottom = bottom)) {
            SidebarDock(onNew, onProfile, ::toggleSearch, searching)
        }
    }
}


@Composable
private fun SidebarHeader() {
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(start = 12.dp, end = 2.dp),
        verticalAlignment = Alignment.CenterVertically) {
        Text("Socrates", Modifier.weight(1f).semantics { heading() },
            fontSize = 20.sp, lineHeight = 26.sp, fontWeight = FontWeight.SemiBold, color = SocratesDesign.Ink)
    }
}

@Composable
private fun SidebarDock(onNew: () -> Unit, onProfile: () -> Unit, onSearch: () -> Unit, searching: Boolean) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(52.dp).background(SocratesDesign.PhoneControl, CircleShape)
            .border(1.dp, SocratesDesign.LineSubtle, CircleShape), contentAlignment = Alignment.Center) {
            SocratesIconButton(onClick = onProfile, modifier = Modifier.size(52.dp)) {
                ReferenceIcon(ReferenceGlyph.Settings, "设置", Modifier.size(21.dp), SocratesDesign.Ink)
            }
        }
        Box(Modifier.weight(1f).height(52.dp).clip(CircleShape)
            .background(SocratesDesign.PhoneControl)
            .border(1.dp, SocratesDesign.LineSubtle, CircleShape)
            .clickable(role = Role.Button, onClickLabel = "搜索对话", onClick = onSearch)
            .semantics { contentDescription = "搜索对话" }
            .padding(horizontal = 18.dp), contentAlignment = Alignment.Center) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                val ink = if (searching) SocratesDesign.Accent else SocratesDesign.Ink
                ReferenceIcon(ReferenceGlyph.Search, null, Modifier.size(20.dp), ink)
                Spacer(Modifier.width(9.dp))
                Text("搜索", fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium, color = ink, maxLines = 1)
            }
        }
        Box(Modifier.size(52.dp).background(SocratesDesign.PhoneNew, CircleShape), contentAlignment = Alignment.Center) {
            SocratesIconButton(onClick = onNew, modifier = Modifier.size(52.dp)) {
                ReferenceIcon(ReferenceGlyph.NewChat, "新聊天", Modifier.size(21.dp), SocratesDesign.ChatPage)
            }
        }
    }
}

@Composable
private fun SidebarDestination(icon: ReferenceGlyph, label: String, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(SocratesDesign.RowRadius))
        .clickable(role = Role.Button, onClick = onClick).padding(horizontal = 12.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically) {
        ReferenceIcon(icon, null, Modifier.size(20.dp), SocratesDesign.Ink)
        Spacer(Modifier.width(12.dp))
        Text(label, style = MaterialTheme.typography.bodyLarge, color = SocratesDesign.Ink)
    }
}

@Composable
private fun PhoneDirectoryDestination(icon: ReferenceGlyph, label: String, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(SocratesDesign.RowRadius))
        .clickable(role = Role.Button, onClick = onClick).padding(horizontal = 12.dp, vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically) {
        ReferenceIcon(icon, null, Modifier.size(20.dp), SocratesDesign.Ink)
        Spacer(Modifier.width(12.dp))
        Text(label, fontSize = 16.sp, lineHeight = 22.sp, fontWeight = FontWeight.Medium, color = SocratesDesign.Ink)
    }
}

@Composable
private fun SidebarSession(session: ChatSession, selected: Boolean, searching: Boolean, archived: Boolean,
    onSelect: () -> Unit, onManage: () -> Unit, onRestore: () -> Unit) {
    val title = session.title.ifBlank { session.topic.ifBlank { "新对话" } }
    Row(Modifier.fillMaxWidth()
        .background(if (selected) SocratesDesign.PillSelected else Color.Transparent), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f).heightIn(min = 56.dp)
            .combinedClickable(role = Role.Button, onClick = onSelect, onLongClickLabel = "管理会话", onLongClick = onManage)
            .semantics { this.selected = selected }.padding(start = 28.dp, end = 8.dp, top = 8.dp, bottom = 8.dp),
            verticalArrangement = Arrangement.Center) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(title, Modifier.weight(1f, fill = false), fontSize = 16.sp, lineHeight = 24.sp,
                    color = SocratesDesign.Ink, fontWeight = if (selected) FontWeight.Medium else FontWeight.Normal,
                    maxLines = if (searching) 2 else 1, overflow = TextOverflow.Ellipsis)
                if (SessionActions.isPinned(session)) {
                    Spacer(Modifier.width(8.dp))
                    ReferenceIcon(ReferenceGlyph.PinFilled, "已置顶", Modifier.size(14.dp), SocratesDesign.Muted)
                }
            }
            if (searching) {
                val metadata = remember(session) {
                    val date = SessionHistory.groupLabel(session).takeUnless { it == "日期未知" || it == "已置顶" }
                    (listOfNotNull(date) + SessionHistory.tags(session)).joinToString(" · ")
                }
                val preview = session.wire?.opt("preview") as? String
                if (metadata.isNotEmpty()) Text(metadata, style = MaterialTheme.typography.bodySmall,
                    color = SocratesDesign.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (!preview.isNullOrBlank()) Text(preview, style = MaterialTheme.typography.bodySmall,
                    color = SocratesDesign.Muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
        if (archived) SocratesTextButton(onClick = onRestore) { Text("恢复", style = MaterialTheme.typography.labelMedium) }
    }
}
