package com.socrates.android.ui

import android.app.Application
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.socrates.android.data.ApiClient
import com.socrates.android.data.ProviderEntry
import com.socrates.android.data.ProviderRepository
import com.socrates.android.data.ProviderPreset
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private data class ProviderState(val providers: List<ProviderEntry> = emptyList(), val presets: List<ProviderPreset> = emptyList(), val loading: Boolean = true, val busy: Boolean = false, val error: String? = null, val revision: Int = 0)
private class ProviderViewModel(app: Application) : AndroidViewModel(app) {
    private val repository = ProviderRepository(ApiClient(app))
    private val _state = MutableStateFlow(ProviderState()); val state = _state.asStateFlow()
    fun load() = viewModelScope.launch {
        _state.value = _state.value.copy(loading = true, error = null)
        try { val value = withContext(Dispatchers.IO) { repository.list() }; _state.value = _state.value.copy(providers = value.providers, presets = value.presets, loading = false) }
        catch (e: Exception) { _state.value = _state.value.copy(loading = false, error = e.message ?: "加载服务商失败") }
    }
    fun create(providerId: String, label: String, model: String, key: String, vision: Boolean) = mutate { repository.create(providerId, label, model, key, vision) }
    fun update(id: String, label: String, model: String, key: String?, vision: Boolean) = mutate { repository.update(id, label, model, key, vision) }
    fun activate(id: String) = mutate { repository.activate(id) }
    fun delete(id: String) = mutate { repository.delete(id) }
    private fun mutate(action: () -> Unit) = viewModelScope.launch {
        if (_state.value.busy) return@launch
        _state.value = _state.value.copy(busy = true, error = null)
        try { withContext(Dispatchers.IO) { action() }; _state.value = _state.value.copy(busy = false, revision = _state.value.revision + 1); load().join() }
        catch (e: Exception) { _state.value = _state.value.copy(busy = false, error = e.message ?: "操作失败") }
    }
}

/** Full-screen provider manager. A parent can open it with ProviderSheet(accountKey, onDismiss = { ... }). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProviderSheet(accountKey: String, onDismiss: () -> Unit) {
    val app = LocalContext.current.applicationContext as Application
    val server = remember { ApiClient(app).baseUrl }
    val vm: ProviderViewModel = viewModel(key = "providers-$accountKey-$server", factory = object : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST") override fun <T : ViewModel> create(modelClass: Class<T>): T = ProviderViewModel(app) as T
    })
    val state by vm.state.collectAsStateWithLifecycle()
    LaunchedEffect(vm) { vm.load() }
    var editing by remember { mutableStateOf(false) }; var selected by remember { mutableStateOf<ProviderEntry?>(null) }
    var label by remember { mutableStateOf("") }; var preset by remember { mutableStateOf<ProviderPreset?>(null) }; var model by remember { mutableStateOf("") }
    // Secret deliberately remains transient, non-saveable Compose state; never logged or returned by server.
    var secret by remember { mutableStateOf("") }; var multimodal by remember { mutableStateOf(true) }
    var deleting by remember { mutableStateOf<ProviderEntry?>(null) }
    LaunchedEffect(state.revision) { if (state.revision > 0) { editing = false; selected = null; secret = "" } }
    fun edit(entry: ProviderEntry?) { selected = entry; editing = true; label = entry?.label.orEmpty(); preset = null; model = entry?.model.orEmpty(); secret = ""; multimodal = entry?.isMultimodal ?: true }
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        Box(Modifier.fillMaxSize().background(SocratesDesign.Page)) {
            BackHandler { if (deleting != null) deleting = null else if (editing) editing = false else if (selected != null) selected = null else onDismiss() }
            CompositionLocalProvider(LocalContentColor provides SocratesDesign.Ink) {
            Column(Modifier.fillMaxSize().windowInsetsPadding(AppSafeInsets)) {
                Row(Modifier.fillMaxWidth().heightIn(min = 60.dp).padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    SocratesIconButton(onClick = { if (editing) editing = false else if (selected != null) selected = null else onDismiss() }) { ReferenceIcon(ReferenceGlyph.Back, "返回") }
                    Text(if (editing) if (selected == null) "新增服务商" else "编辑服务商" else "模型与服务商", Modifier.weight(1f), style = MaterialTheme.typography.titleLarge)
                    if (!editing && selected == null && state.presets.isNotEmpty()) SocratesTextButton(onClick = { edit(null) }) { Text("添加") }
                }
                state.error?.let { Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) { Text(it, Modifier.weight(1f), color = MaterialTheme.colorScheme.error); SocratesTextButton(onClick = vm::load) { ReferenceIcon(ReferenceGlyph.Refresh, null); Text("重试") } } }
                when {
                    state.loading && state.providers.isEmpty() -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { SocratesSpinner() }
                    editing && selected == null && preset == null -> Column(
                        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        SettingsGroupLabel("预置服务商")
                        if (state.presets.isEmpty()) Text("当前服务器没有返回可用的预置服务商。")
                        state.presets.forEach { item ->
                            SocratesTextButton(onClick = {
                                preset = item
                                label = item.label
                                secret = ""
                            }, modifier = Modifier.fillMaxWidth()) { Text(item.label) }
                        }
                    }
                    editing -> Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        SocratesField(label, { label = it }, Modifier.fillMaxWidth(), label = { Text("名称") }, singleLine = true)
                        preset?.let { Text(it.label, style = MaterialTheme.typography.titleMedium) }
                        SocratesField(model, { model = it }, Modifier.fillMaxWidth(), label = { Text("模型 ID（由服务商提供）") }, singleLine = true)
                        SocratesField(secret, { secret = it }, Modifier.fillMaxWidth(), label = { Text(if (selected == null) "API 密钥" else "更换密钥（留空保持不变）") }, visualTransformation = PasswordVisualTransformation(), singleLine = true)
                        Row(verticalAlignment = Alignment.CenterVertically) { Text("支持图像/多模态", Modifier.weight(1f)); SocratesSwitch(multimodal, { multimodal = it }) }
                        Text("密钥仅保留在此临时表单内存中；服务器只返回密钥提示。", style = MaterialTheme.typography.bodySmall)
                        SocratesButton(
                            onClick = {
                                val old = selected
                                val currentPreset = preset
                                if (old != null) {
                                    vm.update(old.id, label.trim(), model.trim(), secret.ifEmpty { null }, multimodal)
                                } else if (currentPreset != null) {
                                    vm.create(currentPreset.id, label.ifBlank { currentPreset.label }, model.trim(), secret, multimodal)
                                }
                            },
                            enabled = !state.busy && model.isNotBlank() &&
                                (selected != null || (preset != null && secret.isNotEmpty())),
                            modifier = Modifier.fillMaxWidth(),
                        ) { Text(if (state.busy) "保存中…" else "保存") }
                    }
                    selected != null -> Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        val entry = requireNotNull(selected)
                        Text(entry.label, style = MaterialTheme.typography.headlineSmall)
                        Text("模型：${entry.model}")
                        Text(if (entry.hasKey) "密钥已配置 · ${entry.keyHint.orEmpty()}" else "未设置密钥")
                        if (!entry.isActive && entry.isSelectable) {
                            SocratesButton(onClick = { vm.activate(entry.id) }, enabled = !state.busy) { Text("设为当前服务商") }
                        }
                        if (!entry.isBuiltIn) {
                            if (entry.providerId != null) {
                                SocratesOutlinedButton(onClick = { edit(entry) }) { Text("编辑") }
                            } else {
                                Text("旧地址已不再支持。请添加一个预置服务商并填写新的密钥。")
                            }
                            SocratesTextButton(onClick = { deleting = entry }) { ReferenceIcon(ReferenceGlyph.Trash, null); Text("删除服务商") }
                        } else Text("内置服务商由系统管理，不能在此编辑或删除。")
                    }
                    else -> Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        SettingsGroupLabel("服务商")
                        if (state.providers.isEmpty()) Text("没有个人服务商。可从预置目录添加。", Modifier.padding(12.dp), color = SocratesDesign.Muted)
                        Column(Modifier.fillMaxWidth().background(SocratesDesign.Surface, RoundedCornerShape(SocratesDesign.DialogRadius)).padding(horizontal = 12.dp)) {
                            state.providers.forEachIndexed { index, p ->
                                if (index > 0) SocratesDivider()
                                NativeProviderRow(p, state.busy, onOpen = { selected = p }, onActivate = { vm.activate(p.id) })
                            }
                        }
                        Text("启用的服务商决定聊天使用的模型。没有个人启用项时，服务端使用系统默认模型。系统模型配置由管理员管理，不在此调用管理员接口。", style = MaterialTheme.typography.bodySmall, color = SocratesDesign.Muted)
                    }
                }
            }
            }
        }
    }
    deleting?.let { target -> SocratesAlert(onDismissRequest = { deleting = null }, title = { Text("删除服务商？") }, text = { Text("${target.label} 将被永久删除。") }, confirmButton = { SocratesTextButton(onClick = { deleting = null; selected = null; vm.delete(target.id) }) { Text("删除") } }, dismissButton = { SocratesTextButton(onClick = { deleting = null }) { Text("取消") } }) }
}

/** Details and activation are independent touch targets, not nested buttons. */
@Composable
internal fun NativeProviderRow(provider: ProviderEntry, busy: Boolean, onOpen: () -> Unit, onActivate: () -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        SocratesTextButton(onClick = onOpen, modifier = Modifier.weight(1f), contentPadding = PaddingValues(horizontal = 0.dp, vertical = 12.dp)) {
            ReferenceIcon(ReferenceGlyph.Plugin, null, Modifier.size(20.dp), tint = SocratesDesign.Muted)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(provider.label, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(provider.model, style = MaterialTheme.typography.bodySmall, color = SocratesDesign.Muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Text(if (provider.hasKey) "密钥已配置" else "未配置密钥", style = MaterialTheme.typography.labelSmall, color = SocratesDesign.Muted)
            }
        }
        if (provider.isActive) {
            ReferenceIcon(ReferenceGlyph.Check, "当前服务商", Modifier.size(18.dp), tint = SocratesDesign.Ink)
        } else if (provider.isSelectable) {
            SocratesTextButton(onClick = onActivate, enabled = !busy, contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)) { Text("启用") }
        }
    }
}
