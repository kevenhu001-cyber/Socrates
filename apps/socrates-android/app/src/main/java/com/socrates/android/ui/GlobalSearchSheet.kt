@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package com.socrates.android.ui

import androidx.compose.foundation.clickable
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
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.socrates.android.data.*

@Composable
fun GlobalSearchSheet(
    state: GlobalSearchState, sessions: List<ChatSession>, opening: Boolean, canOpen: Boolean,
    openError: String?, onEdit: (String, SearchScope) -> Unit, onSubmit: () -> Unit,
    onOpen: (SearchHit) -> Unit, onDismiss: () -> Unit,
) {
    val sessionsById = remember(sessions) { sessions.associateBy { it.id } }
    val queryLength = state.query.trim().length
    val overLimit = queryLength > GlobalSearchRepository.MAX_QUERY
    val canSubmit = !opening && !state.loading && queryLength > 0 && !overLimit
    val focus = LocalFocusManager.current
    fun submit() { if (canSubmit) { focus.clearFocus(); onSubmit() } }

    SocratesSheet(onDismissRequest = onDismiss) {
        LazyColumn(Modifier.fillMaxWidth().heightIn(max = 680.dp),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 16.dp)) {
            item(key = "header") {
                Row(Modifier.fillMaxWidth().padding(start = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("搜索全部会话", Modifier.weight(1f).semantics { heading() }, style = MaterialTheme.typography.titleLarge)
                    SocratesTextButton(onClick = onDismiss) { Text("关闭", color = SocratesDesign.Muted) }
                }
            }
            item(key = "query") {
                Column(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    SocratesField(state.query, { onEdit(it, state.scope) }, Modifier.fillMaxWidth(),
                        label = { Text("关键词") }, placeholder = { Text("搜索对话或消息") },
                        leadingIcon = { ReferenceIcon(ReferenceGlyph.Search, null, Modifier.size(18.dp)) },
                        singleLine = true, enabled = !opening, shape = CircleShape, isError = overLimit,
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                        keyboardActions = KeyboardActions(onSearch = { submit() }))
                    if (overLimit) Text("最多输入 ${GlobalSearchRepository.MAX_QUERY} 个字符，当前 $queryLength 个。",
                        Modifier.padding(start = 4.dp).semantics { liveRegion = LiveRegionMode.Polite },
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        SearchScope.entries.forEach { scope ->
                            SocratesFilterChip(state.scope == scope, { if (state.scope != scope) onEdit(state.query, scope) },
                                { Text(scope.label) }, enabled = !opening)
                        }
                    }
                    SocratesButton(onClick = { submit() }, enabled = canSubmit, shape = CircleShape,
                        modifier = Modifier.align(Alignment.End).heightIn(min = 48.dp)) { Text("搜索") }
                }
            }
            if (state.loading) item(key = "loading") {
                Row(Modifier.padding(8.dp).semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite },
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    SocratesSpinner(Modifier.size(16.dp)); Text("正在搜索…", style = MaterialTheme.typography.bodyMedium)
                }
            }
            state.error?.let { error -> item(key = "search-error") {
                Column(Modifier.padding(horizontal = 4.dp)) {
                    Text(error, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, color = MaterialTheme.colorScheme.error)
                    if (canSubmit) SocratesTextButton(onClick = { submit() }) { Text("重试搜索") }
                }
            } }
            openError?.let { item(key = "open-error") {
                Text(it, Modifier.padding(4.dp).semantics { liveRegion = LiveRegionMode.Polite }, color = MaterialTheme.colorScheme.error)
            } }
            if (opening || !canOpen) item(key = "open-state") {
                Text(if (opening) "正在打开会话…" else "当前操作结束后即可打开搜索结果。",
                    Modifier.padding(4.dp).semantics { liveRegion = LiveRegionMode.Polite },
                    style = MaterialTheme.typography.bodySmall, color = SocratesDesign.Muted)
            }
            if (!state.loading && state.error == null) item(key = "summary") {
                val summary = when {
                    !state.searched -> "可搜索包含归档在内的会话标题、主题和消息正文。"
                    state.hits.isEmpty() -> "没有匹配结果，可调整关键词或检索范围。"
                    state.hits.size >= GlobalSearchRepository.LIMIT -> "显示前 ${state.hits.size} 项结果"
                    else -> "找到 ${state.hits.size} 项结果"
                }
                Text(summary, Modifier.padding(horizontal = 4.dp, vertical = 8.dp).semantics { liveRegion = LiveRegionMode.Polite },
                    style = MaterialTheme.typography.bodySmall, color = SocratesDesign.Muted)
            }
            items(state.hits, key = { it.key }, contentType = { "hit" }) { hit ->
                val session = sessionsById[hit.sessionId]
                val title = hit.title.ifBlank { session?.title.orEmpty().ifBlank { session?.topic.orEmpty().ifBlank { "打开所属会话" } } }
                Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(SocratesDesign.RowRadius))
                    .clickable(enabled = canOpen && !opening, role = Role.Button) { onOpen(hit) }
                    .padding(horizontal = 4.dp, vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    ReferenceIcon(if (hit.kind == "message") ReferenceGlyph.Document else ReferenceGlyph.Compose, null,
                        Modifier.padding(top = 2.dp).size(18.dp), SocratesDesign.Muted)
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(title, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium,
                            maxLines = 2, overflow = TextOverflow.Ellipsis)
                        Text(if (hit.kind == "message") "消息全文匹配" else "会话标题 / 主题匹配",
                            style = MaterialTheme.typography.labelSmall, color = SocratesDesign.Muted)
                        if (hit.snippet.isNotBlank()) Text(hit.snippet, style = MaterialTheme.typography.bodyMedium,
                            maxLines = 4, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
        }
    }
}
