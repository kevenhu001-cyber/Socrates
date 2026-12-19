package com.socrates.android.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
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
fun AccountProfileSheet(onDismiss: () -> Unit) {
    val vm: AuthViewModel = androidx.lifecycle.viewmodel.compose.viewModel()
    val s by vm.state.collectAsStateWithLifecycle()
    // Do not save password drafts into the Activity instance-state Bundle.
    var old by remember { mutableStateOf("") }
    var next by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    LaunchedEffect(Unit) { vm.loadAccount() }
    val sheetState = rememberModalBottomSheetState(confirmValueChange = { target -> !s.busy || target != SheetValue.Hidden })
    SocratesSheet(onDismissRequest = { if (!s.busy) onDismiss() }, sheetState = sheetState) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(24.dp),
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
