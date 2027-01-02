package com.socrates.android.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

internal const val FIRST_RUN_SEEN = "first_run_welcome_seen_v1"

/** Optional introduction, not a second authentication mechanism or launch gate. */
@Composable
internal fun FirstRunScreen(onLogin: () -> Unit, onSkip: () -> Unit) {
    var step by rememberSaveable { mutableIntStateOf(0) }
    BackHandler { if (step > 0) step-- else onSkip() }
    Box(
        Modifier.fillMaxSize().background(SocratesDesign.ChatPage)
            .windowInsetsPadding(AppSafeInsets).testTag("first-run-screen"),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            Modifier.widthIn(max = 448.dp).fillMaxSize().padding(horizontal = 24.dp),
        ) {
            Row(
                Modifier.fillMaxWidth().padding(top = 8.dp)
                    .semantics { contentDescription = "第 ${step + 1} 步，共 3 步" },
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                repeat(3) { index ->
                    Box(
                        Modifier.weight(1f).height(3.dp).clip(CircleShape)
                            .background(if (index <= step) SocratesDesign.ChatInk else SocratesDesign.PhoneControl),
                    )
                }
            }
            Row(
                Modifier.fillMaxWidth().heightIn(min = 56.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (step > 0) {
                    SocratesHeaderButton({ step-- }, "上一步", Modifier.size(48.dp)) {
                        ReferenceIcon(ReferenceGlyph.Back, null, Modifier.size(22.dp), SocratesDesign.ChatInk)
                    }
                }
                BrandMark(Modifier.size(28.dp), tint = SocratesDesign.ChatInk)
                Spacer(Modifier.width(8.dp))
                Text("Socrates", Modifier.weight(1f), style = MaterialTheme.typography.titleLarge,
                    color = SocratesDesign.ChatInk, maxLines = 1, overflow = TextOverflow.Ellipsis)
                SocratesTextButton(onSkip, Modifier.testTag("first-run-skip")) {
                    Text("跳过", color = SocratesDesign.ChatMuted, style = MaterialTheme.typography.bodyMedium)
                }
            }

            BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
                val availableHeight = maxHeight
                val compact = availableHeight < 430.dp
                key(step) {
                    Column(
                        Modifier.fillMaxWidth().verticalScroll(rememberScrollState())
                            .heightIn(min = availableHeight).padding(vertical = if (compact) 8.dp else 12.dp),
                        verticalArrangement = Arrangement.Center,
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        when (step) {
                            0 -> WelcomePreview(compact)
                            1 -> ConversationPreview(compact)
                            else -> LearningPreview(compact)
                        }
                        Spacer(Modifier.height(if (compact) 18.dp else 28.dp))
                        NativeSurfaceEntrance(distance = 6.dp, delayMillis = 50) {
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text(
                                    when (step) {
                                        0 -> "理解，始于提问。"
                                        1 -> "让问题走得更远"
                                        else -> "不仅是答案，更是理解"
                                    },
                                    Modifier.semantics { heading() },
                                    style = if (compact) MaterialTheme.typography.headlineMedium else MaterialTheme.typography.headlineLarge,
                                    color = SocratesDesign.ChatInk,
                                    textAlign = TextAlign.Center,
                                )
                                Spacer(Modifier.height(if (compact) 6.dp else 10.dp))
                                Text(
                                    when (step) {
                                        0 -> "跟随你的好奇心，探索、学习与思考。"
                                        1 -> "通过对话、资料与图解，把复杂的问题拆开。"
                                        else -> "用练习检验理解，让知识在每次学习中累积。"
                                    },
                                    style = if (compact) MaterialTheme.typography.bodyMedium else MaterialTheme.typography.bodyLarge,
                                    color = SocratesDesign.ChatMuted,
                                    textAlign = TextAlign.Center,
                                )
                            }
                        }
                    }
                }
            }

            Column(
                Modifier.fillMaxWidth().padding(top = 14.dp, bottom = 12.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                SocratesButton(
                    onClick = { if (step < 2) step++ else onLogin() },
                    modifier = Modifier.fillMaxWidth().heightIn(min = 54.dp).testTag("first-run-primary"),
                    containerColor = SocratesDesign.ChatInk, contentColor = SocratesDesign.ChatPage,
                    contentPadding = PaddingValues(horizontal = 18.dp, vertical = 14.dp),
                ) {
                    Text(
                        if (step == 0) "开始了解" else if (step == 1) "下一步" else "登录并开始",
                        style = MaterialTheme.typography.titleSmall,
                        textAlign = TextAlign.Center,
                    )
                }
                SocratesButton(
                    onClick = if (step == 2) onSkip else onLogin,
                    modifier = Modifier.fillMaxWidth().heightIn(min = 54.dp).testTag("first-run-secondary"),
                    containerColor = SocratesDesign.PhoneControl, contentColor = SocratesDesign.ChatInk,
                    contentPadding = PaddingValues(horizontal = 18.dp, vertical = 14.dp),
                ) {
                    Text(if (step == 2) "先看看" else "已有账户，直接登录", style = MaterialTheme.typography.titleSmall, textAlign = TextAlign.Center)
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun WelcomePreview(compact: Boolean) {
    NativeSurfaceEntrance(distance = 8.dp, initialScale = .97f) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            // Own brand geometry and the existing opaque glass lighting, not Loop's characters.
            Box(
                Modifier.size(if (compact) 180.dp else 212.dp).clip(RoundedCornerShape(if (compact) 46.dp else 54.dp))
                    .background(SocratesDesign.ComposerGlassSurface)
                    .background(SocratesDesign.ComposerMaterial),
                contentAlignment = Alignment.Center,
            ) {
                Box(
                    Modifier.size(if (compact) 126.dp else 148.dp).clip(RoundedCornerShape(if (compact) 36.dp else 42.dp))
                        .background(SocratesDesign.ComposerControlSurface),
                    contentAlignment = Alignment.Center,
                ) {
                    BrandMark(Modifier.size(if (compact) 80.dp else 94.dp), tint = SocratesDesign.ChatInk)
                }
            }
            Spacer(Modifier.height(16.dp))
            FlowRow(horizontalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(ReferenceGlyph.NewChat to "对话", ReferenceGlyph.Learning to "学习", ReferenceGlyph.Folder to "资料").forEach { (icon, label) ->
                    Row(horizontalArrangement = Arrangement.spacedBy(5.dp), verticalAlignment = Alignment.CenterVertically) {
                        ReferenceIcon(icon, null, Modifier.size(18.dp), SocratesDesign.ChatMuted)
                        Text(label, style = MaterialTheme.typography.bodyMedium, color = SocratesDesign.ChatMuted)
                    }
                }
            }
        }
    }
}

@Composable
private fun ConversationPreview(compact: Boolean) {
    val previewText = if (compact) MaterialTheme.typography.bodyMedium else MaterialTheme.typography.bodyLarge
    Column(Modifier.fillMaxWidth().padding(horizontal = 2.dp)) {
        Text("对话示例", style = MaterialTheme.typography.bodySmall, color = SocratesDesign.ChatMuted)
        Spacer(Modifier.height(if (compact) 10.dp else 16.dp))
        NativeSurfaceEntrance(Modifier.align(Alignment.End), distance = 6.dp) {
            Text(
                "为什么月亮会有阴晴圆缺？",
                Modifier.background(SocratesDesign.UserBubble, RoundedCornerShape(20.dp)).padding(horizontal = 14.dp, vertical = if (compact) 10.dp else 12.dp),
                style = previewText, color = SocratesDesign.OnUserBubble,
            )
        }
        Spacer(Modifier.height(if (compact) 12.dp else 20.dp))
        NativeSurfaceEntrance(distance = 8.dp, delayMillis = 100) {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.Top) {
                BrandMark(Modifier.padding(top = 2.dp).size(22.dp), tint = SocratesDesign.ChatInk)
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(if (compact) 6.dp else 10.dp)) {
                    Text(
                        "月球本身不发光。月球绕地球运行时，我们看到的受阳光照亮的部分会改变，因此形成不同的月相。",
                        style = previewText, color = SocratesDesign.ChatInk,
                    )
                    Text("想象一下：如果观察位置改变，看到的月相会怎样？",
                        style = MaterialTheme.typography.bodyMedium, color = SocratesDesign.ChatMuted)
                }
            }
        }
    }
}

@Composable
private fun LearningPreview(compact: Boolean) {
    var selected by rememberSaveable { mutableIntStateOf(-1) }
    NativeSurfaceEntrance(distance = 8.dp) {
        Column(Modifier.fillMaxWidth()) {
            Text("互动练习示例 · 可以试着选择", style = MaterialTheme.typography.bodySmall, color = SocratesDesign.ChatMuted)
            Spacer(Modifier.height(if (compact) 8.dp else 12.dp))
            Text("在真空中，不同频率的光传播速度相同吗？",
                style = if (compact) MaterialTheme.typography.titleSmall else MaterialTheme.typography.titleMedium, color = SocratesDesign.ChatInk)
            Spacer(Modifier.height(if (compact) 10.dp else 16.dp))
            Column(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp))
                    .background(SocratesDesign.PhoneControl).padding(6.dp).selectableGroup(),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                listOf("相同", "不同").forEachIndexed { index, answer ->
                    val active = selected == index
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(16.dp))
                            .background(if (active) SocratesDesign.Selected else Color.Transparent)
                            .selectable(active, role = Role.RadioButton) { selected = index }
                            .padding(horizontal = 12.dp, vertical = 8.dp).testTag("first-run-choice-$index"),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Text(if (index == 0) "A" else "B", style = MaterialTheme.typography.bodyMedium, color = SocratesDesign.ChatMuted)
                        Text(answer, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge, color = SocratesDesign.ChatInk)
                        if (active) ReferenceIcon(ReferenceGlyph.Check, null, Modifier.size(19.dp), SocratesDesign.ChatInk)
                    }
                }
            }
            // The miniature is a real local exercise, never a fabricated AI response.
            Box(Modifier.fillMaxWidth().heightIn(min = if (compact) 42.dp else 54.dp).padding(top = if (compact) 8.dp else 10.dp)
                .semantics { liveRegion = LiveRegionMode.Polite }) {
                if (selected >= 0) {
                    Text(
                        if (selected == 0) "答对了！真空中的光速与频率无关。" else "再想想：在真空中，光速是常量。",
                        style = MaterialTheme.typography.bodyMedium,
                        color = if (selected == 0) SocratesDesign.ToneSuccess else SocratesDesign.ChatMuted,
                    )
                }
            }
        }
    }
}
