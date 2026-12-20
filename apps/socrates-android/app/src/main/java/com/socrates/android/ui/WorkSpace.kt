package com.socrates.android.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
fun WorkSpace(onOpenChat: () -> Unit, onAttach: () -> Unit, onSettings: () -> Unit, onFeature: (String) -> Unit) {
    fun destination(title: String, icon: ReferenceGlyph) = SettingsEntry(title, icon, open = { onFeature(title) })

    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
        Column(
            Modifier.widthIn(max = 640.dp).fillMaxSize().verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 20.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp),
        ) {
            Text("把想法，变成进展。", Modifier.padding(horizontal = 8.dp).semantics { heading() },
                fontSize = 28.sp, lineHeight = 36.sp, fontWeight = FontWeight.SemiBold, color = SocratesDesign.Ink)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                SocratesButton(onClick = onOpenChat, modifier = Modifier.weight(1f)) { Text("继续对话") }
                SocratesOutlinedButton(onClick = onAttach, modifier = Modifier.weight(1f)) { Text("添加资料") }
            }
            DirectoryGroup("内容", listOf(
                destination("项目", ReferenceGlyph.Folder),
                destination("资料库", ReferenceGlyph.Document),
                destination("图像", ReferenceGlyph.Image),
            ))
            DirectoryGroup("工具", listOf(
                destination("助手", ReferenceGlyph.Person),
                destination("教学与测验", ReferenceGlyph.Learning),
                destination("定时任务", ReferenceGlyph.Clock),
                destination("插件", ReferenceGlyph.Plugin),
                destination("Codex", ReferenceGlyph.Code),
            ))
            DirectoryGroup("管理", listOf(
                destination("记忆", ReferenceGlyph.Memory),
                destination("模型与服务商", ReferenceGlyph.MoreApps),
                SettingsEntry("连接设置", ReferenceGlyph.Settings, open = onSettings),
            ))
        }
    }
}
