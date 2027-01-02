package com.socrates.android.ui

import android.content.Intent
import android.content.ActivityNotFoundException
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.staggeredgrid.LazyVerticalStaggeredGrid
import androidx.compose.foundation.lazy.staggeredgrid.StaggeredGridCells
import androidx.compose.foundation.lazy.staggeredgrid.items as staggeredItems
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.viewmodel.compose.viewModel
import com.socrates.android.data.FeatureItem
import com.socrates.android.data.LibrarySelectionState
import org.json.JSONObject
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

private val directoryTimeFormat = DateTimeFormatter.ofPattern("yyyy年M月d日 HH:mm")

private fun directoryTimestamp(value: String): String = runCatching {
    OffsetDateTime.parse(value).atZoneSameInstant(ZoneId.systemDefault()).format(directoryTimeFormat)
}.getOrDefault(value)

@Composable
fun FeatureSheet(kind: String, onDismiss: () -> Unit, onStartChat: (String) -> Unit, onDraftChat: (String) -> Unit, onAuthLost: () -> Unit = {}, onUseFile: (String, String, String) -> Unit = { _, _, _ -> }, onUseProject: (String, String) -> Unit = { _, _ -> }, onUseAssistant: (String, String, String?) -> Unit = { _, _, _ -> }, onOpenSession: (String) -> Unit = {}) {
    val vm: FeatureViewModel = viewModel()
    val state by vm.state.collectAsStateWithLifecycle()
    val execution by vm.taskExecution.state.collectAsStateWithLifecycle()
    val librarySelection by vm.librarySelection.state.collectAsStateWithLifecycle()
    val artifactReader by vm.artifactReader.state.collectAsStateWithLifecycle()
    val agentRunReader by vm.agentRunReader.state.collectAsStateWithLifecycle()
    val busy = state.busy || librarySelection.busy
    var selectingLibrary by remember(kind) { mutableStateOf(false) }
    var editing by remember(kind) { mutableStateOf(false) }
    var query by remember(kind) { mutableStateOf("") }
    var taskFilter by remember(kind) { mutableStateOf("已开启") }
    val listState = rememberLazyListState()
    val directoryState = rememberSaveableStateHolder()
    var libraryFilter by remember(kind) { mutableStateOf("全部") }
    var projectFilter by remember(kind) { mutableStateOf("全部") }
    val visible = remember(state.items, query, kind, taskFilter, libraryFilter, projectFilter) {
        FeatureDirectoryModels.filter(state.items, query, kind, taskFilter, libraryFilter, projectFilter)
    }
    LaunchedEffect(query, taskFilter, libraryFilter, projectFilter, kind) { listState.requestScrollToItem(0) }
    var credentialConnector by remember { mutableStateOf<FeatureItem?>(null) }
    var disconnectConnector by remember { mutableStateOf<FeatureItem?>(null) }
    val context = androidx.compose.ui.platform.LocalContext.current
    val lifecycle = LocalLifecycleOwner.current
    val picker = rememberLauncherForActivityResult(remember { ActivityResultContracts.OpenDocument() }) { uri -> uri?.let(vm::upload) }
    val goBack: () -> Unit = {
        if (!busy) {
            when {
                librarySelection.confirmation != null -> vm.librarySelection.cancelDelete()
                selectingLibrary -> { selectingLibrary = false; vm.librarySelection.clearSelection() }
                editing -> editing = false
                state.selected != null -> vm.select(null)
                else -> onDismiss()
            }
        }
    }
    LaunchedEffect(kind) { vm.open(kind) }
    DisposableEffect(vm, kind) { onDispose { vm.releaseDocumentPreview(); vm.taskExecution.clear(); vm.librarySelection.clear(); vm.artifactReader.clear(); vm.agentRunReader.clear() } }
    DisposableEffect(lifecycle, kind, vm) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME && kind == "插件") vm.refreshConnectorStatuses()
        }
        lifecycle.lifecycle.addObserver(observer)
        onDispose { lifecycle.lifecycle.removeObserver(observer) }
    }
    LaunchedEffect(state.notice) {
        if (state.notice == "已保存。" || state.notice == "图片已生成。") editing = false
    }
    LaunchedEffect(state.unauthorized) { if (state.unauthorized) { onAuthLost(); onDismiss() } }
    BackHandler(onBack = goBack)
    Dialog(onDismissRequest = goBack, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        SyncDialogSystemBars()
        val focus = LocalFocusManager.current
        val selectItem: (FeatureItem) -> Unit = { focus.clearFocus(); vm.select(it) }
        NativeSurfaceEntrance(Modifier.fillMaxSize(), background = SocratesDesign.Page) {
            Column(Modifier.fillMaxSize().wrapContentWidth().widthIn(max = 640.dp).fillMaxWidth()
                .windowInsetsPadding(AppSafeInsets).imePadding()) {
                SocratesPageHeader(
                    title = if (editing) if (state.selected == null) "新增$kind" else "编辑$kind" else kind,
                    onBack = goBack,
                    backDescription = if (state.selected != null || editing) "返回" else "关闭",
                    backEnabled = !busy,
                    trailing = {
                        if (kind == "定时任务" && state.selected == null && !editing) {
                            SocratesHeaderButton({ onDraftChat("请帮我安排定时任务：") }, "在聊天中安排任务", enabled = !state.busy) {
                                ReferenceIcon(ReferenceGlyph.Plus, null, Modifier.size(21.dp), tint = SocratesDesign.Ink)
                            }
                        } else if (kind in setOf("项目", "记忆", "助手", "图像") && state.selected == null && !editing) {
                            SocratesHeaderButton({ vm.select(null); editing = true }, "新增$kind", enabled = !state.busy) {
                                ReferenceIcon(ReferenceGlyph.Plus, null, Modifier.size(21.dp), tint = SocratesDesign.Ink)
                            }
                        }
                    },
                )
                state.error?.let { message ->
                    SocratesCard(Modifier.fillMaxWidth().padding(horizontal = 16.dp), containerColor = MaterialTheme.colorScheme.errorContainer) {
                        Row(Modifier.padding(start = 16.dp, end = 6.dp, top = 8.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text(message, Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite }, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onErrorContainer)
                            // A list retry must not reset a mutation or pretend to retry saving a form.
                            if (!editing && state.selected == null) SocratesTextButton(onClick = vm::load, enabled = !state.busy && !state.loading) {
                                ReferenceIcon(ReferenceGlyph.Refresh, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp)); Text("重试")
                            }
                        }
                    }
                }
                state.notice?.let { Text(it, Modifier.padding(horizontal = 20.dp, vertical = 6.dp).semantics { liveRegion = LiveRegionMode.Polite }, style = MaterialTheme.typography.bodySmall, color = SocratesDesign.Muted) }
                if (state.selected == null && !editing && kind in setOf("定时任务", "资料库", "项目")) {
                    val labels = when (kind) {
                        "定时任务" -> listOf("已开启", "已暂停", "已完成", "执行失败", "全部")
                        "资料库" -> remember(state.items) { FeatureDirectoryModels.libraryFilters(state.items) }
                        else -> listOf("全部", "我创建的", "与你共享")
                    }
                    val selected = when (kind) { "定时任务" -> taskFilter; "资料库" -> libraryFilter; else -> projectFilter }
                    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        labels.forEach { label -> SocratesFilterChip(selected = selected == label, onClick = {
                            when (kind) { "定时任务" -> taskFilter = label; "资料库" -> libraryFilter = label; else -> projectFilter = label }
                        }, label = { Text(label) }) }
                    }
                }
                if (kind == "资料库" && state.selected == null && !editing) {
                    LibrarySelectionToolbar(
                        state.items, visible, librarySelection, selectingLibrary, enabled = !busy && !state.loading,
                        onStart = { selectingLibrary = true },
                        onDone = { selectingLibrary = false; vm.librarySelection.clearSelection() },
                        onSelectVisible = { vm.librarySelection.selectVisible(visible) },
                        onClear = vm.librarySelection::clearSelection,
                        onDelete = vm.librarySelection::requestDelete, onRefresh = vm::load,
                    )
                }
                when {
                    state.kind != kind || (!editing && state.selected == null && state.loading && state.items.isEmpty()) ->
                        Box(Modifier.weight(1f).fillMaxWidth().padding(16.dp)) { DirectorySkeleton(kind) }
                    !editing && state.selected == null && state.items.isEmpty() && state.error != null ->
                        Spacer(Modifier.weight(1f)) // Don't announce a first-use empty state after a failed request.
                    editing -> if (kind == "图像") ImagePromptForm(state.prompt, vm::setPrompt, state.busy, vm::createImage) { editing = false }
                        else FeatureForm(kind, state.name, state.description, state.prompt, state.frequency, state.taskAt, state.systemPrompt, state.busy, vm::setName, vm::setDescription, vm::setPrompt, vm::setFrequency, vm::setTaskAt, vm::setSystemPrompt, { vm.save() }, { editing = false }, state.assistantDescription, vm::setAssistantDescription, state.assistantStarter, vm::setAssistantStarter)
                    state.selected != null -> FeatureDetail(kind, state.selected!!, vm, state.busy, state.connectorConfigured, onUseFile, onUseProject, onUseAssistant, onOpenSession, state.imageBytes, state.imageLoading, state.imageError,
                        documentPreview = state.documentPreview,
                        onConnectConnector = { item ->
                            if (item.raw.optJSONObject("credentialInput")?.optJSONArray("fields")?.length()?.let { it > 0 } == true) credentialConnector = item
                            else vm.connectConnector(item.id) { url -> context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
                        }, onRefreshConnector = vm::refreshConnectorStatus, onDisconnectConnector = { disconnectConnector = it }) { editing = true }
                    else -> directoryState.SaveableStateProvider(kind) {
                        FeatureList(kind, state.items, state.legacyPluginItems, state.connectorConfigured, state.openConnectorAvailable, state.loading, busy, vm, query, taskFilter, visible, onStartChat,
                            onScheduledTemplate = { template -> onDraftChat(template.prompt) }, onCreate = { editing = true; vm.select(null) }, onSelect = selectItem,
                            onConnectConnector = { item ->
                                if (item.raw.optJSONObject("credentialInput")?.optJSONArray("fields")?.length()?.let { it > 0 } == true) credentialConnector = item
                                else vm.connectConnector(item.id) { url -> context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
                            }, onLegacyPluginToggle = vm::toggle, onLegacyPluginDelete = vm::requestDelete,
                            listState = listState, onResetLibraryFilter = { query = ""; libraryFilter = "全部" },
                            selectingLibrary = selectingLibrary, librarySelection = librarySelection, onLibraryToggle = vm.librarySelection::toggle)
                    }
                }
                if (state.selected == null && !editing && kind in setOf("资料库", "项目", "图像", "插件", "记忆", "助手", "定时任务")) {
                    Column(Modifier.fillMaxWidth().padding(horizontal = SocratesDesign.PageGutter, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            DirectorySearch(query, { query = it }, "搜索$kind", Modifier.weight(1f).testTag("feature-search-$kind"))
                            if (kind == "资料库") SocratesIconButton(onClick = {
                                try { picker.launch(arrayOf("*/*")) } catch (_: ActivityNotFoundException) { vm.pickerUnavailable() }
                            }, modifier = Modifier.background(SocratesDesign.PhoneControl, CircleShape), enabled = !busy && !selectingLibrary && !state.loading) {
                                if (busy) SocratesSpinner(Modifier.size(20.dp)) else ReferenceIcon(ReferenceGlyph.Plus, "上传资料")
                            }
                        }
                        if (kind == "记忆") SocratesTextButton(onClick = { vm.setIncludeDisabledMemories(!state.includeDisabledMemories) }, enabled = !state.busy && !state.loading, modifier = Modifier.align(Alignment.End)) { Text(if (state.includeDisabledMemories) "含停用" else "仅启用") }
                    }
                }
            }
            if (kind == "资料库") librarySelection.confirmation?.let { keys ->
                LibraryDeleteConfirmation(keys, state.items, librarySelection.busy, vm::confirmLibraryDelete, vm.librarySelection::cancelDelete)
            }
            state.needsConfirmation?.let { id ->
                val target = state.selected?.takeIf { it.id == id } ?: (state.items + state.legacyPluginItems).firstOrNull { it.id == id }
                SocratesAlert(
                    onDismissRequest = { if (!state.busy) vm.cancelDelete() }, title = { Text("确认删除？") },
                    text = { Text("${target?.title ?: "此资源"} 将被永久删除。此操作无法撤销。") },
                    confirmButton = { SocratesButton(onClick = vm::deleteConfirmed, enabled = !state.busy, containerColor = MaterialTheme.colorScheme.error) { Text(if (state.busy) "删除中…" else "删除") } },
                    dismissButton = { SocratesTextButton(onClick = vm::cancelDelete, enabled = !state.busy) { Text("取消") } },
                )
            }
            credentialConnector?.let { item ->
                ConnectorCredentialsDialog(item, state.busy, onDismiss = { if (!state.busy) credentialConnector = null }, onConnect = { body ->
                    vm.connectConnector(item.id, body)
                    credentialConnector = null
                })
            }
            disconnectConnector?.let { item ->
                SocratesAlert(onDismissRequest = { if (!state.busy) disconnectConnector = null }, title = { Text("断开连接？") },
                    text = { Text("${item.title} 的已保存连接信息将被移除。") },
                    confirmButton = { SocratesButton(onClick = { vm.disconnectConnector(item.id); disconnectConnector = null }, enabled = !state.busy, containerColor = MaterialTheme.colorScheme.error) { Text("断开") } },
                    dismissButton = { SocratesTextButton(onClick = { disconnectConnector = null }, enabled = !state.busy) { Text("取消") } })
            }
        }
    }
    if (kind == "定时任务" && execution.taskId != null) TaskExecutionSheet(
        execution, vm.taskExecution::refresh, vm.taskExecution::loadSession, vm.taskExecution::clear,
    )
    if (kind == "资料库" && artifactReader.artifactId != null) ArtifactReaderSheet(
        artifactReader, vm.artifactReader::refresh, vm.artifactReader::loadVersions,
        vm.artifactReader::select, vm.artifactReader::clear,
    )
    if (kind == "Codex" && agentRunReader.runId != null) AgentRunReaderSheet(
        agentRunReader, vm.agentRunReader::refresh, vm.agentRunReader::clear,
    )
}

@Composable
private fun ColumnScope.FeatureList(kind: String, items: List<FeatureItem>, legacyPluginItems: List<FeatureItem>, connectorConfigured: Boolean, openConnectorAvailable: Boolean, loading: Boolean, busy: Boolean, vm: FeatureViewModel, query: String, taskFilter: String, filtered: List<FeatureItem>, onStartChat: (String) -> Unit, onScheduledTemplate: (ScheduledTemplate) -> Unit, onCreate: () -> Unit, onSelect: (FeatureItem) -> Unit, onConnectConnector: (FeatureItem) -> Unit, onLegacyPluginToggle: (FeatureItem) -> Unit, onLegacyPluginDelete: (FeatureItem) -> Unit, listState: LazyListState, onResetLibraryFilter: () -> Unit, selectingLibrary: Boolean = false, librarySelection: LibrarySelectionState = LibrarySelectionState(), onLibraryToggle: (FeatureItem) -> Unit = {}) {
    val directoryState by vm.state.collectAsStateWithLifecycle()
    if (kind == "插件") {
        PluginDirectoryList(items, legacyPluginItems, connectorConfigured, openConnectorAvailable, loading, busy, query, onSelect, onConnectConnector, onLegacyPluginToggle, onLegacyPluginDelete)
        return
    }
    if (kind == "定时任务") {
        if (filtered.isEmpty() && !loading) {
            Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 26.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Spacer(Modifier.height(42.dp))
                Text(when {
                    query.isNotBlank() -> "没有符合条件的定时任务"
                    taskFilter == "已暂停" -> "暂无已暂停的自动化流程"
                    taskFilter == "已完成" -> "暂无已完成的自动化流程"
                    taskFilter == "执行失败" -> "暂无执行失败的任务"
                    else -> "尚无已安排的自动化流程"
                }, color = SocratesDesign.Muted, textAlign = TextAlign.Center, style = MaterialTheme.typography.titleMedium)
                if (query.isBlank()) ScheduledRecommendations(onSelect = onScheduledTemplate)
            }
        } else LazyColumn(Modifier.weight(1f).fillMaxWidth(), state = listState, contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            items(filtered, key = { it.id }) { item -> FeatureResourceRow(kind, item, busy, { onSelect(item) }, { vm.toggle(item) }, { }) }
            if (query.isBlank()) item { ScheduledRecommendations(onSelect = onScheduledTemplate) }
        }
        return
    }
    if (items.isEmpty() && !loading) {
        Box(Modifier.weight(1f).fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(Modifier.size(48.dp).background(SocratesDesign.PhoneControl, CircleShape), contentAlignment = Alignment.Center) {
                    ReferenceIcon(featureGlyph(kind), null, Modifier.size(22.dp), tint = SocratesDesign.Muted)
                }
                Text(when (kind) {
                    "项目" -> "开始你的第一个项目"
                    "助手" -> "创建你的第一个助手"
                    "资料库" -> "还没有资料"
                    else -> "暂无$kind"
                }, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
                Text(when (kind) {
                    "项目" -> "把相关对话和文件放在一起。"
                    "图像" -> "生成的图片会保存在这里。"
                    "资料库" -> "点下方的加号上传文件，随时在对话中使用。"
                    "助手" -> "设置指令和开场白，重复使用常用的工作流程。"
                    "记忆" -> "添加希望 Socrates 记住的偏好。"
                    else -> "创建或连接资源后，它们会显示在这里。"
                }, color = SocratesDesign.Muted, textAlign = TextAlign.Center, style = MaterialTheme.typography.bodyMedium)
                if (kind in setOf("项目", "助手", "图像", "记忆")) SocratesButton(onClick = onCreate, enabled = !busy) {
                    Text(if (kind == "图像") "生成图像" else "新建$kind")
                }
            }
        }
        return
    }
    if (filtered.isEmpty() && !loading) {
        Box(Modifier.weight(1f).fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text("没有符合条件的$kind", color = SocratesDesign.Muted, textAlign = TextAlign.Center)
                if (kind == "资料库") SocratesTextButton(onClick = onResetLibraryFilter) { Text("查看全部资料") }
            }
        }
        // Filtering the currently loaded page must not hide the memory pagination control.
        if (kind == "记忆" && directoryState.memoryCursor != null) SocratesTextButton(onClick = vm::loadMoreMemories, modifier = Modifier.align(Alignment.CenterHorizontally), enabled = !busy) { Text("加载更多记忆") }
        return
    }
    if (kind == "资料库") {
        LazyColumn(Modifier.weight(1f).fillMaxWidth(), state = listState, contentPadding = PaddingValues(horizontal = SocratesDesign.PageGutter, vertical = 8.dp)) {
            items(filtered, key = { "${it.raw.optString("_collection").ifBlank { "files" }}/${it.id}" }) { item ->
                LibraryFileRow(item, selectingLibrary, librarySelection, !busy && !loading, { onSelect(item) }, { onLibraryToggle(item) })
                SocratesDivider()
            }
        }
    } else if (kind == "图像") {
        LazyVerticalStaggeredGrid(columns = StaggeredGridCells.Fixed(2), modifier = Modifier.weight(1f).fillMaxWidth(), contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(14.dp), verticalItemSpacing = 14.dp) {
            staggeredItems(filtered, key = { it.id }) { item ->
                SocratesCard(Modifier.fillMaxWidth().height(214.dp)) {
                    Box(Modifier.fillMaxSize().clickable(enabled = !busy, role = Role.Button) { onSelect(item) }) {
                        GalleryThumbnail(item, vm, Modifier.fillMaxSize())
                        Text(item.title, Modifier.align(Alignment.BottomStart).fillMaxWidth().background(Brush.verticalGradient(listOf(Color.Transparent, Color(0x77000000)))).padding(horizontal = 12.dp, vertical = 14.dp), style = MaterialTheme.typography.titleMedium, color = Color.White, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
        }
    } else {
        LazyColumn(Modifier.weight(1f).fillMaxWidth(), state = listState, contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            items(filtered, key = { it.id }) { item ->
                FeatureResourceRow(kind, item, busy, { onSelect(item) }, { vm.toggle(item) }, { onStartChat("请帮我处理这个编程任务：${item.title}。注意：当前原生端不提供 Codex 工作区执行能力。") })
            }
        }
    }
    if (kind == "记忆" && directoryState.memoryCursor != null) SocratesTextButton(onClick = vm::loadMoreMemories, modifier = Modifier.align(Alignment.CenterHorizontally), enabled = !loading && !busy) { Text(if (loading) "正在加载…" else "加载更多记忆") }
}

private data class ScheduledTemplate(val title: String, val description: String, val prompt: String, val icon: ReferenceGlyph)

private val scheduledTemplates = listOf(
    ScheduledTemplate("每日简报", "每天早晨根据我提供的目标提示我做计划。", "请每天早晨根据我提供的目标，提醒我安排当天的计划。", ReferenceGlyph.Document),
    ScheduledTemplate("回顾提醒", "提醒我回顾还有哪些事没做完。", "请安排一次提醒，帮我回顾还没做完的工作。", ReferenceGlyph.Clock),
    ScheduledTemplate("每周研究复盘", "每周用检查清单回顾我的研究进展。", "请安排每周研究复盘，提供回顾进展和规划下一步的检查清单。", ReferenceGlyph.Search),
    ScheduledTemplate("每周 AI 概念", "用简短的例子讲解一个 AI 概念。", "请每周安排一次 AI 概念讲解，并提供一个简短的例子。", ReferenceGlyph.Learning),
    ScheduledTemplate("项目复盘", "提醒我回顾项目进展和待解决事项。", "请每周提醒我回顾项目进展、待解决事项和下一个里程碑。", ReferenceGlyph.Folder),
)

@Composable
private fun ScheduledRecommendations(onSelect: (ScheduledTemplate) -> Unit) {
    Column(Modifier.fillMaxWidth().padding(top = 20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("推荐", style = MaterialTheme.typography.titleMedium, color = SocratesDesign.Muted)
        scheduledTemplates.forEach { template ->
            SocratesCard(Modifier.fillMaxWidth(), onClick = { onSelect(template) }, containerColor = SocratesDesign.PhoneControl) {
                Row(Modifier.fillMaxWidth().heightIn(min = 68.dp).padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    ReferenceIcon(template.icon, modifier = Modifier.size(22.dp))
                    Column(Modifier.weight(1f).padding(start = 14.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text(template.title, style = MaterialTheme.typography.bodyLarge)
                        Text(template.description, color = SocratesDesign.Muted, style = MaterialTheme.typography.bodySmall)
                    }
                    ReferenceIcon(ReferenceGlyph.Plus, "使用${template.title}模板", tint = SocratesDesign.Muted)
                }
            }
        }
    }
}

@Composable
private fun ColumnScope.PluginDirectoryList(
    connectors: List<FeatureItem>, legacyItems: List<FeatureItem>, configured: Boolean, openConnectorAvailable: Boolean,
    loading: Boolean, busy: Boolean, query: String, onSelect: (FeatureItem) -> Unit,
    onConnect: (FeatureItem) -> Unit, onLegacyToggle: (FeatureItem) -> Unit, onLegacyDelete: (FeatureItem) -> Unit,
) {
    var connectedOnly by rememberSaveable { mutableStateOf(false) }
    val term = query.trim()
    val (installed, available) = connectors.filter { item ->
        term.isBlank() || listOf(item.title, item.description, item.raw.optString("capabilities")).any { it.contains(term, true) }
    }.partition { it.raw.optJSONObject("connection")?.optString("status") == "connected" }
    val legacyVisible = legacyItems.filter { !connectedOnly && (term.isBlank() || it.title.contains(term, true) || it.description.contains(term, true)) }
    val rows = if (connectedOnly) installed else available
    val scroll = key(connectedOnly, term) { rememberScrollState() }
    Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(scroll).padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (installed.isNotEmpty() && !connectedOnly) {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("已连接应用", style = MaterialTheme.typography.titleMedium, color = SocratesDesign.Muted, modifier = Modifier.weight(1f))
                    SocratesTextButton(onClick = { connectedOnly = true }) { Text("查看已连接 ›") }
                }
                Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    installed.forEach { item ->
                        Column(Modifier.width(68.dp).clip(RoundedCornerShape(SocratesDesign.RowRadius)).clickable(enabled = !busy, role = Role.Button) { onSelect(item) }, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(5.dp)) {
                            ConnectorMark(item.title)
                            Text(item.title, style = MaterialTheme.typography.labelSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
        }
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SocratesFilterChip(selected = !connectedOnly, onClick = { connectedOnly = false }, label = { Text("全部") })
            SocratesFilterChip(selected = connectedOnly, onClick = { connectedOnly = true }, label = { Text("已连接") })
        }
        if (loading && connectors.isEmpty()) Box(Modifier.fillMaxWidth().padding(30.dp), contentAlignment = Alignment.Center) { SocratesSpinner() }
        else if (rows.isNotEmpty()) {
            if (!connectedOnly) Text("应用目录", style = MaterialTheme.typography.labelMedium, color = SocratesDesign.Muted)
            rows.forEach { item -> ConnectorCatalogRow(item, configured, busy, onSelect, onConnect) }
        } else if (installed.isEmpty() && legacyVisible.isEmpty()) {
            Text(when {
                term.isNotEmpty() -> "没有匹配的应用"
                connectedOnly -> "尚未连接应用"
                else -> "暂无可用应用"
            }, Modifier.fillMaxWidth().padding(vertical = 28.dp), color = SocratesDesign.Muted, textAlign = TextAlign.Center)
        }
        if (!configured && !openConnectorAvailable && connectors.isNotEmpty()) Text("连接器服务尚未完成服务器配置。", color = SocratesDesign.Muted, style = MaterialTheme.typography.bodySmall)
        if (legacyVisible.isNotEmpty()) {
            SocratesDivider()
            Text("我的插件", style = MaterialTheme.typography.titleMedium, color = SocratesDesign.Muted)
            legacyVisible.forEach { item -> PluginRow(item, onSelect, { onLegacyToggle(item) }, { onLegacyDelete(item) }, enabled = !busy) }
        }
    }
}

@Composable
private fun ConnectorCatalogRow(item: FeatureItem, configured: Boolean, busy: Boolean, onSelect: (FeatureItem) -> Unit, onConnect: (FeatureItem) -> Unit) {
    val status = item.raw.optJSONObject("connection")?.optString("status").orEmpty()
    val connected = status == "connected"
    val initiated = status == "initiated"
    val available = !item.raw.has("available") || item.raw.optBoolean("available")
    val connectable = available && (item.id.startsWith("oc_") || configured)
    Row(Modifier.fillMaxWidth().heightIn(min = 66.dp), verticalAlignment = Alignment.CenterVertically) {
        Row(Modifier.weight(1f).clip(RoundedCornerShape(SocratesDesign.RowRadius)).clickable(enabled = !busy, role = Role.Button) { onSelect(item) }.padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            ConnectorMark(item.title)
            Column(Modifier.weight(1f).padding(start = 14.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(item.title, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(item.description.ifBlank { item.raw.optJSONArray("capabilities")?.let { array -> (0 until array.length()).map { array.optString(it) }.joinToString(" · ") }.orEmpty() }, color = SocratesDesign.Muted, style = MaterialTheme.typography.bodySmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
        if (connected || initiated) SocratesTextButton(onClick = { onSelect(item) }, enabled = !busy) { Text(if (connected) "管理" else "授权中") }
        else if (connectable) SocratesIconButton(onClick = { onConnect(item) }, enabled = !busy) { ReferenceIcon(ReferenceGlyph.Plus, "连接${item.title}", tint = SocratesDesign.Ink) }
        else Text("不可用", Modifier.padding(horizontal = 8.dp), style = MaterialTheme.typography.labelSmall, color = SocratesDesign.Muted)
    }
}

/** Existing neutral directory mark; a smaller rendition is shared by the composer picker. */
@Composable
internal fun ConnectorMark(name: String, size: Dp = 44.dp) {
    val shape = RoundedCornerShape(if (size < 44.dp) 6.dp else SocratesDesign.RowRadius)
    Box(Modifier.size(size).background(SocratesDesign.PhoneControl, shape)
        .border(Dp.Hairline, SocratesDesign.LineSubtle, shape), contentAlignment = Alignment.Center) {
        val label = name.trim().take(1).uppercase()
        if (size < 44.dp) Text(label, fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.SemiBold, color = SocratesDesign.Ink)
        else Text(label, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, color = SocratesDesign.Ink)
    }
}

@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
@Composable
private fun ConnectorCredentialsDialog(item: FeatureItem, busy: Boolean, onDismiss: () -> Unit, onConnect: (JSONObject) -> Unit) {
    val fields = item.raw.optJSONObject("credentialInput")?.optJSONArray("fields")
    val values = remember(item.id) { mutableStateMapOf<String, String>().apply { if (fields != null) for (index in 0 until fields.length()) fields.optJSONObject(index)?.optString("key")?.takeIf { it.isNotBlank() }?.let { put(it, "") } } }
    SocratesSheet(onDismissRequest = onDismiss) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 22.dp, vertical = 20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("连接 ${item.title}", style = MaterialTheme.typography.headlineSmall)
            Text(item.description, color = SocratesDesign.Muted, style = MaterialTheme.typography.bodyMedium)
            if (fields != null) for (index in 0 until fields.length()) {
                val field = fields.optJSONObject(index) ?: continue
                val key = field.optString("key")
                val type = field.optString("type")
                SocratesField(values[key].orEmpty(), { values[key] = it }, Modifier.fillMaxWidth().testTag("connector-credential-$key"), enabled = !busy,
                    label = { Text(field.optString("label").ifBlank { key }) }, singleLine = true,
                    visualTransformation = if (type == "password" || key.contains("key", true) || key.contains("secret", true)) PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None)
                field.optString("help").takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = SocratesDesign.Muted) }
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                SocratesTextButton(onClick = onDismiss, enabled = !busy) { Text("取消") }
                SocratesButton(onClick = {
                    val body = if (item.raw.optString("authType") == "api_key") JSONObject().put("apiKey", values.values.firstOrNull().orEmpty())
                    else JSONObject().put("values", JSONObject().apply { values.forEach { (key, value) -> put(key, value) } })
                    onConnect(body)
                }, enabled = !busy && values.values.all { it.isNotBlank() }) { Text(if (busy) "连接中…" else "连接") }
            }
        }
    }
}

private fun featureGlyph(kind: String): ReferenceGlyph = when (kind) {
    "项目" -> ReferenceGlyph.Folder
    "资料库" -> ReferenceGlyph.Document
    "图像" -> ReferenceGlyph.Image
    "助手" -> ReferenceGlyph.Person
    "记忆" -> ReferenceGlyph.Memory
    "定时任务" -> ReferenceGlyph.Clock
    "插件" -> ReferenceGlyph.Plugin
    else -> ReferenceGlyph.MoreApps
}

@Composable
private fun FeatureResourceRow(kind: String, item: FeatureItem, busy: Boolean, onSelect: () -> Unit, onToggle: () -> Unit, onStartChat: () -> Unit) {
    val status = item.raw.optString("status")
    val toggleable = kind == "记忆" || kind == "定时任务" && status in setOf("pending", "active", "paused")
    val checked = if (kind == "记忆") item.raw.optBoolean("enabled", true) else ScheduledTaskPresentation.isActive(status)
    Column(Modifier.fillMaxWidth()) {
        Row(Modifier.fillMaxWidth().heightIn(min = 64.dp).clip(RoundedCornerShape(SocratesDesign.RowRadius))
            .clickable(enabled = !busy, role = Role.Button, onClick = onSelect)
            .padding(horizontal = 8.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
            ReferenceIcon(featureGlyph(kind), null, Modifier.size(24.dp), tint = SocratesDesign.Muted)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(item.title, style = MaterialTheme.typography.bodyLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (kind != "定时任务" && item.description.isNotBlank()) Text(item.description, style = MaterialTheme.typography.bodySmall, color = SocratesDesign.Muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (kind == "定时任务") {
                    val statusLabel = listOf(ScheduledTaskPresentation.statusLabel(status), ScheduledTaskPresentation.frequencyLabel(item.raw.optString("frequency"))).filter { it.isNotBlank() }.joinToString(" · ")
                    if (statusLabel.isNotBlank()) Text(statusLabel, style = MaterialTheme.typography.labelSmall, color = SocratesDesign.Muted)
                }
            }
            if (toggleable) SocratesSwitch(checked, { onToggle() }, enabled = !busy, modifier = Modifier.heightIn(min = 48.dp).semantics { contentDescription = if (kind == "记忆") "启用记忆：${item.title}" else "启用任务：${item.title}" })
            else ReferenceIcon(ReferenceGlyph.ChevronRight, modifier = Modifier.size(16.dp), tint = SocratesDesign.Muted)
        }
        if (kind == "Codex") SocratesTextButton(onClick = onStartChat, enabled = !busy, modifier = Modifier.padding(start = 46.dp)) { Text("转到编程对话") }
    }
}

@Composable
private fun ColumnScope.FeatureBody(content: @Composable ColumnScope.() -> Unit) {
    NativeSurfaceEntrance(Modifier.weight(1f).fillMaxWidth(), distance = 4.dp, duration = SocratesMotion.FastMillis) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp), content = content)
    }
}

@Composable
private fun ColumnScope.FeatureDetail(kind: String, item: FeatureItem, vm: FeatureViewModel, busy: Boolean, connectorConfigured: Boolean, onUseFile: (String, String, String) -> Unit, onUseProject: (String, String) -> Unit, onUseAssistant: (String, String, String?) -> Unit, onOpenSession: (String) -> Unit, imageBytes: ByteArray?, imageLoading: Boolean, imageError: String?, documentPreview: DocumentPreviewState, onConnectConnector: (FeatureItem) -> Unit, onRefreshConnector: (String) -> Unit, onDisconnectConnector: (FeatureItem) -> Unit, onEdit: () -> Unit) {
    val context = androidx.compose.ui.platform.LocalContext.current
    var projectResources by remember(item.id) { mutableStateOf(false) }
    if (projectResources) ProjectResourcesSheet(item.id, onDismiss = { projectResources = false }, onOpenSession = onOpenSession)
    FeatureBody {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            if (kind == "插件") ConnectorMark(item.title)
            Text(item.title, Modifier.weight(1f).semantics { heading() },
                style = if (kind == "记忆") MaterialTheme.typography.bodyLarge else MaterialTheme.typography.headlineSmall)
        }
        if (kind == "图像" || (kind == "资料库" && isLibraryImage(item))) {
            FileImageReader(item.title, imageBytes, imageLoading, imageError) { vm.select(item) }
        } else if (kind == "资料库") DocumentPreview(item, documentPreview, vm::loadDocumentText, vm::loadDocumentPdf)
        if (kind == "资料库" && item.raw.optString("_collection") == "artifacts") {
            SocratesOutlinedButton(onClick = { vm.openArtifactReader(item) }, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
                Text("阅读完整原文与历史版本")
            }
            val source = item.raw.optString("source")
            val artifactType = item.raw.optString("type").lowercase()
            when {
                source.isBlank() -> Unit
                artifactType.contains("html") -> RichResultView(JSONObject().put("kind", "artifact").put("mimeType", "text/html").put("content", source).put("name", item.title), artifactType)
                artifactType.contains("visual") -> {
                    val spec = runCatching { JSONObject(source) }.getOrNull()
                    if (spec != null) RichResultView(JSONObject().put("kind", "visualization").put("spec", spec), spec.optString("template"))
                    else SelectionContainer { Text(source, style = MaterialTheme.typography.bodySmall) }
                }
                else -> SocratesCard(Modifier.fillMaxWidth()) {
                    Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Artifact 内容 · ${item.raw.optString("type").ifBlank { "文本" }}", style = MaterialTheme.typography.labelMedium, color = SocratesDesign.Muted)
                        SelectionContainer { Text(source, style = MaterialTheme.typography.bodySmall, maxLines = 24, overflow = TextOverflow.Ellipsis) }
                    }
                }
            }
        }
        val details = when (kind) {
            "项目" -> listOf("描述" to item.raw.optString("description"), "系统提示" to item.raw.optString("systemPrompt"))
            "记忆" -> listOf("状态" to if (item.raw.optBoolean("enabled", true)) "已启用" else "已停用")
            "资料库", "图像" -> listOf(
                "类型" to if (kind == "图像") "图片" else libraryFormatLabel(item),
                "大小" to item.raw.optLong("size", -1).takeIf { it >= 0 }?.let {
                    android.text.format.Formatter.formatFileSize(context, it)
                }.orEmpty(),
                "上传时间" to directoryTimestamp(item.raw.optString("uploadedAt")),
            )
            "助手" -> AssistantConfig.fromSource(item.raw.optString("source")).let { listOf("描述" to it.description, "助手指令" to it.instructions, "开场白" to it.starter, "更新时间" to directoryTimestamp(item.raw.optString("updatedAt"))) }
            "定时任务" -> listOf("执行内容" to item.raw.optString("prompt"), "频率" to ScheduledTaskPresentation.frequencyLabel(item.raw.optString("frequency")), "状态" to ScheduledTaskPresentation.statusLabel(item.raw.optString("status")), "下次运行" to directoryTimestamp(item.raw.optString("nextRunAt")), "最近运行" to directoryTimestamp(item.raw.optString("lastRunAt")), "执行次数" to item.raw.optString("runCount"))
            "插件" -> if (item.raw.optString("_recordType") == "connector") {
                val capabilities = item.raw.optJSONArray("capabilities")?.let { array -> (0 until array.length()).map { array.optString(it) }.filter { it.isNotBlank() }.joinToString("、") }.orEmpty()
                val connection = item.raw.optJSONObject("connection")
                listOf("说明" to item.raw.optString("description"), "认证方式" to item.raw.optString("authType"), "状态" to when (connection?.optString("status")) { "connected" -> "已连接"; "initiated" -> "等待授权"; "expired" -> "授权已过期"; "failed", "error" -> "连接失败"; else -> "未连接" }, "帐号" to connection?.optString("displayName").orEmpty(), "可用能力" to capabilities)
            } else listOf("说明" to item.raw.optString("description"), "类型" to item.raw.optString("type"), "状态" to if (item.raw.optBoolean("isEnabled", true)) "已启用" else "已停用")
            else -> listOf("任务" to item.raw.optString("task"), "状态" to item.raw.optString("status"), "结果摘要" to item.raw.optString("summary"), "错误" to item.raw.optString("error"))
        }
        val visibleDetails = details.filter { it.second.isNotBlank() && it.second != "null" }
        if (visibleDetails.isNotEmpty()) SocratesCard(Modifier.fillMaxWidth()) {
            SelectionContainer {
                Column(Modifier.fillMaxWidth().padding(18.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    visibleDetails.forEach { (label, value) -> Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(label, style = MaterialTheme.typography.labelMedium, color = SocratesDesign.Muted)
                        Text(value, style = MaterialTheme.typography.bodyMedium)
                    } }
                }
            }
        }
        // Full-width actions wrap naturally with large text instead of overflowing a phone row.
        val connector = kind == "插件" && item.raw.optString("_recordType") == "connector"
        val connectionStatus = item.raw.optJSONObject("connection")?.optString("status")
        val connectorAvailable = !item.raw.has("available") || item.raw.optBoolean("available")
        val connectorConnectable = connectorAvailable && (item.id.startsWith("oc_") || connectorConfigured)
        val editable = kind in setOf("项目", "记忆", "资料库", "定时任务", "助手") || kind == "插件" && !connector && !item.raw.optBoolean("isBuiltin", false)
        if ((kind == "图像" || kind == "资料库") && item.raw.optString("_collection") != "artifacts" &&
            item.raw.optString("kind") != "folder") key(item.id) {
            val mime = DocumentPreviewPolicy.mime(item.raw).ifBlank {
                android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(item.title.substringAfterLast('.', "").lowercase())
                    ?: "application/octet-stream"
            }
            val createDocument = rememberLauncherForActivityResult(remember(mime) { ActivityResultContracts.CreateDocument(mime) }) { uri ->
                if (uri != null) vm.saveOriginal(item, uri)
            }
            SocratesButton(onClick = { onUseFile(item.id, item.title, mime) }, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
                Text("在对话中附加")
            }
            SocratesOutlinedButton(onClick = {
                try { createDocument.launch(item.title) } catch (_: ActivityNotFoundException) { vm.pickerUnavailable() }
            }, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
                ReferenceIcon(ReferenceGlyph.ArrowDown, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp)); Text("下载原文件")
            }
        }
        if (kind == "项目") {
            SocratesButton(onClick = { onUseProject(item.id, item.title) }, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text("开始项目对话") }
            SocratesOutlinedButton(onClick = { projectResources = true }, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text("管理项目会话") }
        }
        if (kind == "助手") SocratesButton(onClick = { onUseAssistant(item.id, item.title, item.raw.optString("source")) }, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text("使用此助手") }
        if (connector && connectionStatus != "connected" && connectionStatus != "initiated" && connectorConnectable) SocratesButton(onClick = { onConnectConnector(item) }, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text(if (busy) "连接中…" else "连接 ${item.title}") }
        if (connector && connectionStatus != "connected" && connectionStatus != "initiated" && !connectorConnectable) Text("此连接器尚未在服务器配置，暂不可连接。", color = SocratesDesign.Muted, style = MaterialTheme.typography.bodySmall)
        if (connector && connectionStatus in setOf("connected", "initiated")) {
            SocratesOutlinedButton(onClick = { onRefreshConnector(item.id) }, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text(if (busy) "处理中…" else if (connectionStatus == "initiated") "刷新授权状态" else "刷新连接状态") }
            SocratesTextButton(onClick = { onDisconnectConnector(item) }, enabled = !busy, modifier = Modifier.align(Alignment.CenterHorizontally)) { Text("断开连接", color = MaterialTheme.colorScheme.error) }
        }
        if (kind == "插件" && !connector) SocratesOutlinedButton(onClick = { vm.toggle(item) }, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text(if (item.raw.optBoolean("isEnabled", true)) "停用插件" else "启用插件") }
        if (kind == "定时任务") SocratesOutlinedButton(onClick = { vm.runTask(item) }, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text(if (busy) "处理中…" else "立即运行") }
        if (kind == "定时任务") SocratesOutlinedButton(onClick = { vm.openTaskExecution(item) }, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text("查看执行结果") }
        if (kind == "定时任务") SocratesOutlinedButton(onClick = { vm.toggle(item) }, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text(if (ScheduledTaskPresentation.isActive(item.raw.optString("status"))) "暂停任务" else "恢复任务") }
        if (editable) SocratesOutlinedButton(onClick = onEdit, enabled = !busy, modifier = Modifier.fillMaxWidth()) { ReferenceIcon(ReferenceGlyph.Compose, modifier = Modifier.size(18.dp)); Spacer(Modifier.width(8.dp)); Text("编辑") }
        if (kind != "Codex" && !connector && !(kind == "插件" && item.raw.optBoolean("isBuiltin", false))) SocratesTextButton(onClick = { vm.requestDelete(item) }, enabled = !busy, modifier = Modifier.align(Alignment.CenterHorizontally)) { ReferenceIcon(ReferenceGlyph.Trash, modifier = Modifier.size(18.dp), tint = MaterialTheme.colorScheme.error); Spacer(Modifier.width(8.dp)); Text("删除", color = MaterialTheme.colorScheme.error) }
    }
}

@Composable
private fun ColumnScope.FeatureForm(kind: String, name: String, description: String, prompt: String, frequency: String, taskAt: String, systemPrompt: String, busy: Boolean, setName: (String) -> Unit, setDescription: (String) -> Unit, setPrompt: (String) -> Unit, setFrequency: (String) -> Unit, setTaskAt: (String) -> Unit, setSystemPrompt: (String) -> Unit, save: () -> Unit, cancel: () -> Unit, assistantDescription: String, setAssistantDescription: (String) -> Unit, assistantStarter: String, setAssistantStarter: (String) -> Unit) {
    FeatureBody {
        if (kind != "记忆") SocratesField(name, setName, Modifier.fillMaxWidth(), enabled = !busy, label = { Text(if (kind == "定时任务") "任务名称" else "名称") }, singleLine = true)
        when (kind) {
            "项目" -> {
                SocratesField(description, setDescription, Modifier.fillMaxWidth(), enabled = !busy, label = { Text("描述") }, minLines = 2)
                SocratesField(systemPrompt, setSystemPrompt, Modifier.fillMaxWidth(), enabled = !busy, label = { Text("项目指令") }, minLines = 4)
            }
            "记忆" -> SocratesField(description, setDescription, Modifier.fillMaxWidth(), enabled = !busy, label = { Text("记忆内容") }, minLines = 4)
            "插件" -> SocratesField(description, setDescription, Modifier.fillMaxWidth(), enabled = !busy, label = { Text("描述") }, minLines = 3)
            "助手" -> {
                SocratesField(assistantDescription, setAssistantDescription, Modifier.fillMaxWidth(), enabled = !busy, label = { Text("描述") }, minLines = 2)
                SocratesField(description, setDescription, Modifier.fillMaxWidth(), enabled = !busy, label = { Text("助手指令") }, minLines = 4)
                SocratesField(assistantStarter, setAssistantStarter, Modifier.fillMaxWidth(), enabled = !busy, label = { Text("开场白") }, minLines = 2)
            }
            "定时任务" -> {
                SocratesField(prompt, setPrompt, Modifier.fillMaxWidth(), enabled = !busy, label = { Text("执行内容") }, minLines = 3)
                SocratesField(taskAt, setTaskAt, Modifier.fillMaxWidth(), enabled = !busy, label = { Text("首次运行时间（含时区）") }, supportingText = { Text("使用 ISO 8601 日期时间并包含时区；默认约一小时后。", style = MaterialTheme.typography.bodySmall, color = SocratesDesign.Muted) }, singleLine = true)
                Text("重复频率", style = MaterialTheme.typography.labelMedium, color = SocratesDesign.Muted)
                Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("once" to "一次", "hourly" to "每小时", "daily" to "每天", "weekly" to "每周", "monthly" to "每月").forEach { (value, label) -> SocratesFilterChip(selected = frequency == value, onClick = { setFrequency(value) }, enabled = !busy, label = { Text(label) }) }
                }
                Text("任务会在你设置的首次运行时间后进入调度；启停状态由服务端保存。", style = MaterialTheme.typography.bodySmall, color = SocratesDesign.Muted)
            }
            "资料库" -> Text("资料内容在本页只读，支持重命名、查看与删除。", color = SocratesDesign.Muted, style = MaterialTheme.typography.bodySmall)
        }
        val valid = (if (kind == "记忆") description.isNotBlank() else name.isNotBlank()) && (kind != "助手" || description.isNotBlank()) && (kind != "定时任务" || prompt.isNotBlank() && taskAt.isNotBlank())
        SocratesButton(onClick = save, modifier = Modifier.fillMaxWidth(), enabled = !busy && valid) {
            if (busy) { SocratesSpinner(Modifier.size(18.dp), color = Color.White); Spacer(Modifier.width(8.dp)) }
            Text(if (busy) "保存中…" else "保存")
        }
        SocratesTextButton(onClick = cancel, enabled = !busy, modifier = Modifier.align(Alignment.CenterHorizontally)) { Text("取消") }
    }
}

@Composable
private fun PluginRow(item: FeatureItem, onSelect: (FeatureItem) -> Unit, onToggle: () -> Unit, onDelete: () -> Unit, enabled: Boolean) {
    var menu by remember(item.id) { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth().heightIn(min = 78.dp), verticalAlignment = Alignment.CenterVertically) {
        Row(Modifier.weight(1f).clip(RoundedCornerShape(SocratesDesign.RowRadius)).clickable(enabled = enabled, role = Role.Button) { onSelect(item) }.padding(vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            ConnectorMark(item.title)
            Column(Modifier.weight(1f).padding(start = 16.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(item.title, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(item.description.ifBlank { item.raw.optString("type") }, style = MaterialTheme.typography.bodySmall, color = SocratesDesign.Muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
        Box {
            SocratesIconButton(onClick = { menu = true }, enabled = enabled) { ReferenceIcon(ReferenceGlyph.MoreHorizontal, "${item.title}操作", tint = SocratesDesign.Muted) }
            SocratesMenu(menu, { menu = false }) {
                SocratesMenuItem({ Text("详情") }, { menu = false; onSelect(item) }, enabled = enabled)
                SocratesMenuItem({ Text(if (item.raw.optBoolean("isEnabled", true)) "停用" else "启用") }, { menu = false; onToggle() }, enabled = enabled)
                if (!item.raw.optBoolean("isBuiltin", false)) SocratesMenuItem({ Text("删除", color = MaterialTheme.colorScheme.error) }, { menu = false; onDelete() }, enabled = enabled)
            }
        }
    }
}

@Composable
private fun ColumnScope.ImagePromptForm(prompt: String, setPrompt: (String) -> Unit, busy: Boolean, create: () -> Unit, cancel: () -> Unit) {
    FeatureBody {
        Text("生成图像", Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineSmall)
        Text("描述你想生成的图片。生成能力依赖帐号已配置的图像模型。", color = SocratesDesign.Muted, style = MaterialTheme.typography.bodyMedium)
        SocratesField(prompt, setPrompt, Modifier.fillMaxWidth(), enabled = !busy, label = { Text("图片描述") }, minLines = 4)
        SocratesButton(onClick = create, modifier = Modifier.fillMaxWidth(), enabled = !busy && prompt.isNotBlank()) {
            if (busy) { SocratesSpinner(Modifier.size(18.dp), color = Color.White); Spacer(Modifier.width(8.dp)) }
            Text(if (busy) "生成中…" else "生成")
        }
        SocratesTextButton(onClick = cancel, enabled = !busy, modifier = Modifier.align(Alignment.CenterHorizontally)) { Text("取消") }
    }
}
