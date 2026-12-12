package com.socrates.android.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.compose.ui.graphics.Color

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ConnectionSheet(baseUrl: String, busy: Boolean, error: String?, onSave: (String) -> Unit, onDismiss: () -> Unit) {
    var address by rememberSaveable(baseUrl) { mutableStateOf(baseUrl) }
    SocratesSheet(onDismissRequest = onDismiss, containerColor = SocratesDesign.Surface) {
        Column(Modifier.fillMaxWidth().imePadding().verticalScroll(rememberScrollState()).padding(24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Text("连接 Socrates", style = MaterialTheme.typography.headlineSmall)
            Text("切换服务器会退出当前原生帐号，避免凭据被发送到其他服务器。浏览器登录仅支持生产服务器，不会把生产帐号保存到自定义服务器。", color = SocratesDesign.Muted)
            SocratesField(address, { address = it }, Modifier.fillMaxWidth(), enabled = !busy, label = { Text("API 地址（包含 /api/v2）") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri))
            Text("生产环境仅支持 HTTPS；调试版本允许连接本机开发服务。", style = MaterialTheme.typography.bodySmall, color = SocratesDesign.Muted)
            error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            SocratesButton(onClick = { onSave(address.trim()) }, enabled = !busy && address.isNotBlank(), modifier = Modifier.fillMaxWidth()) { Text("保存连接") }
        }
    }
}

@Composable
fun WorkSpace(onOpenChat: () -> Unit, onAttach: () -> Unit, onSettings: () -> Unit, onFeature: (String) -> Unit = {}) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Spacer(Modifier.height(24.dp))
        Text("把想法，变成进展。", style = MaterialTheme.typography.headlineMedium)
        Text("与 Socrates 一起思考、整理和探索。", color = SocratesDesign.Muted)
        Spacer(Modifier.height(12.dp))
        listOf(Triple("继续对话", "连接你的 Socrates 会话", onOpenChat), Triple("添加资料", "从设备选择文件作为对话背景", onAttach), Triple("连接设置", "管理你的 Socrates API 服务", onSettings)).forEach { (title, subtitle, action) ->
            SocratesCard(onClick = action, containerColor = SocratesDesign.CardSurface, modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(24.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(title, style = MaterialTheme.typography.titleMedium)
                    Text(subtitle, color = SocratesDesign.Muted, style = MaterialTheme.typography.bodyMedium)
                }
            }
        }
        listOf("项目", "资料库", "助手", "定时任务", "图像", "记忆", "模型与服务商", "教学与测验", "插件", "Codex").forEach { feature ->
            SocratesCard(onClick = { onFeature(feature) }, containerColor = SocratesDesign.CardSurface, modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(24.dp)) { Text(feature, style = MaterialTheme.typography.titleMedium) }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AccountProfileSheet(onDismiss: () -> Unit) {
    val vm: AuthViewModel = androidx.lifecycle.viewmodel.compose.viewModel()
    val s by vm.state.collectAsStateWithLifecycle()
    // Do not save password drafts into the Activity instance-state Bundle.
    var old by remember { mutableStateOf("") }
    var next by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    LaunchedEffect(Unit) { vm.loadAccount() }
    val sheetState = rememberModalBottomSheetState(confirmValueChange = { target -> !s.busy || target != SheetValue.Hidden })
    SocratesSheet(onDismissRequest = { if (!s.busy) onDismiss() }, sheetState = sheetState, containerColor = SocratesDesign.Surface) {
        Column(Modifier.fillMaxWidth().imePadding().verticalScroll(rememberScrollState()).padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("账号资料与安全", Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineSmall)
            val user = s.user
            if (user != null) {
                fun field(key: String) = user.optString(key).takeUnless { user.isNull(key) || it.isBlank() }
                val usage = s.usage?.optJSONObject("usage")
                // An unavailable count is not zero. Only show the value sent by the server.
                val sessions = usage?.opt("sessionCount") as? Number
                Column(Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("邮箱：${field("email") ?: "未提供"}")
                    Text("显示名称：${field("displayName") ?: "未设置"}")
                    Text("方案：${field("tier") ?: "未提供"}")
                    Text("会话数：${sessions?.toString() ?: "暂不可用"}")
                }
            } else if (s.busy) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    SocratesSpinner(Modifier.size(20.dp))
                    Text("正在读取账号资料…", color = SocratesDesign.Muted)
                }
            } else if (s.error != null) {
                SocratesTextButton(onClick = vm::loadAccount) { Text("重新读取账号资料") }
            }
            SocratesDivider()
            Text("修改密码", Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium)
            val passwordInput = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Next)
            SocratesField(old, { old = it }, Modifier.fillMaxWidth(), enabled = !s.busy, label = { Text("当前密码") },
                visualTransformation = PasswordVisualTransformation(), keyboardOptions = passwordInput, singleLine = true)
            SocratesField(next, { next = it }, Modifier.fillMaxWidth(), enabled = !s.busy, label = { Text("新密码（8–64 位）") },
                visualTransformation = PasswordVisualTransformation(), keyboardOptions = passwordInput, singleLine = true)
            SocratesField(confirm, { confirm = it }, Modifier.fillMaxWidth(), enabled = !s.busy, label = { Text("确认新密码") },
                visualTransformation = PasswordVisualTransformation(), keyboardOptions = passwordInput.copy(imeAction = ImeAction.Done), singleLine = true)
            s.error?.let { Text(it, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, color = MaterialTheme.colorScheme.error) }
            s.message?.let { Text(it, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, color = MaterialTheme.colorScheme.primary) }
            SocratesButton(onClick = { vm.changePassword(old, next, confirm) },
                enabled = !s.busy && old.isNotBlank() && next.isNotBlank() && confirm.isNotBlank(), modifier = Modifier.fillMaxWidth()) {
                Text("更新密码")
            }
        }
    }
}
