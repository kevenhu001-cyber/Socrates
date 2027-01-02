package com.socrates.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.socrates.android.R
import kotlinx.coroutines.CancellationException
import java.util.Locale

internal data class ComposerConnectorRequest(val replaceId: String? = null)

/** Actual existing vendor assets from the Web project; neutral directory initial
 * for services without a matching mark, never an invented brand logo. */
@Composable
private fun ComposerAppMark(id: String, name: String, size: Dp) {
    fun key(value: String): String = value.lowercase(Locale.ROOT).replace(Regex("^oc_?"), "")
        .replace(Regex("[^a-z0-9]"), "")
    fun resource(value: String): Pair<Int, Boolean>? = when (key(value)) {
        "gdrive", "googledrive" -> R.drawable.connector_mark_googledrive to false
        "github" -> R.drawable.connector_mark_github to true
        "notion" -> R.drawable.connector_mark_notion to true
        "slack" -> R.drawable.connector_mark_slack to false
        "figma" -> R.drawable.connector_mark_figma to false
        "gmail", "googlemail" -> R.drawable.connector_mark_gmail to false
        "googlecalendar", "gcalendar" -> R.drawable.connector_mark_googlecalendar to false
        else -> null
    }
    val mark = resource(id) ?: resource(name)
    if (mark == null) ConnectorMark(name, size)
    else Icon(painterResource(mark.first), contentDescription = null, modifier = Modifier.size(size),
        tint = if (mark.second) SocratesDesign.ChatInk else Color.Unspecified)
}

/** Selected chips sit inside the existing editor, never on an idle applications rail. */
@Composable
internal fun ComposerConnectorTokens(
    connectors: List<ComposerConnector>,
    enabled: Boolean,
    onReplace: (String) -> Unit,
    onRemove: (String) -> Unit,
) {
    if (connectors.isEmpty()) return
    Row(
        Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(start = 8.dp, end = 8.dp, top = 4.dp)
            .testTag("composer-connector-context"),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        connectors.forEach { connector ->
            key(connector.id) {
                Box(contentAlignment = Alignment.Center) {
                    Box(Modifier.matchParentSize().padding(vertical = 6.dp)
                        .background(SocratesDesign.ComposerControlSurface, CircleShape))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Row(
                            Modifier.heightIn(min = SocratesDesign.Touch).clip(CircleShape)
                                .clickable(enabled = enabled, role = Role.Button, onClick = { onReplace(connector.id) })
                                .semantics { contentDescription = "替换 ${connector.name}" }
                                .padding(start = 10.dp, end = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            ComposerAppMark(connector.id, connector.name, 20.dp)
                            Spacer(Modifier.width(6.dp))
                            Text(connector.name, Modifier.widthIn(max = 136.dp),
                                fontSize = 14.sp, lineHeight = 20.sp, color = SocratesDesign.ChatInk,
                                maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Spacer(Modifier.width(5.dp))
                            ReferenceIcon(ReferenceGlyph.ChevronRight, null, Modifier.size(12.dp).graphicsLayer { rotationZ = 90f }, SocratesDesign.Muted)
                        }
                        SocratesIconButton(onClick = { onRemove(connector.id) }, enabled = enabled,
                            modifier = Modifier.size(SocratesDesign.Touch)) {
                            ReferenceIcon(ReferenceGlyph.Close, "移除 ${connector.name}", Modifier.size(14.dp), SocratesDesign.Muted)
                        }
                    }
                }
            }
        }
    }
}

/** Only authenticated, currently usable catalog entries can be picked. Unavailable
 * entries are informational; connection management remains in the existing app directory. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ComposerConnectorPicker(
    request: ComposerConnectorRequest,
    draftKey: String,
    selectedApps: List<ComposerConnector>,
    bottomClearance: Dp,
    load: suspend (String) -> ComposerConnectorCatalog,
    onToggle: (ComposerConnector) -> Boolean,
    onReplace: (String, ComposerConnector) -> Boolean,
    onRemove: (String) -> Boolean,
    onManage: (() -> Unit)?,
    onDismiss: () -> Unit,
) {
    var catalog by remember(draftKey, request) { mutableStateOf<ComposerConnectorCatalog?>(null) }
    var loadFailed by remember(draftKey, request) { mutableStateOf(false) }
    var retry by remember(draftKey, request) { mutableIntStateOf(0) }
    var changeFailed by remember(draftKey, request) { mutableStateOf(false) }
    LaunchedEffect(draftKey, request, retry) {
        loadFailed = false
        catalog = null
        try {
            catalog = load(draftKey)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            loadFailed = true
        }
    }
    val replacing = request.replaceId
    val original = selectedApps.firstOrNull { it.id == replacing }
    val available = catalog?.connected.orEmpty().filter { candidate ->
        replacing == null || selectedApps.none { it.id == candidate.id }
    }
    SocratesSheet(
        onDismissRequest = onDismiss, floating = true, dimBehind = false,
        modifier = Modifier.widthIn(max = 340.dp),
        containerColor = SocratesDesign.FloatSurface, cornerRadius = 16.dp,
        floatingOffset = 0.dp, floatingBottomPadding = bottomClearance,
    ) {
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val listHeight = (maxHeight - bottomClearance - 112.dp).coerceIn(72.dp, 300.dp)
            Column(Modifier.fillMaxWidth().padding(horizontal = 8.dp).testTag("composer-app-picker")) {
                Text(if (replacing == null) "已连接的应用" else "替换 ${original?.name.orEmpty()}",
                    Modifier.padding(horizontal = 8.dp, vertical = 4.dp), fontSize = 16.sp, lineHeight = 22.sp,
                    color = SocratesDesign.Ink, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(if (replacing == null) "选择下一条消息的应用上下文" else "替换本次消息的应用上下文",
                    Modifier.padding(horizontal = 8.dp, vertical = 2.dp), fontSize = 13.sp, lineHeight = 18.sp, color = SocratesDesign.Muted)
                when {
                    loadFailed -> {
                        Text("无法加载应用，请重试。", Modifier.padding(8.dp), fontSize = 14.sp, color = SocratesDesign.Muted)
                        SocratesTextButton(onClick = { retry++ }) { Text("重试") }
                    }
                    catalog == null -> Box(Modifier.fillMaxWidth().height(72.dp)
                        .semantics { contentDescription = "正在加载应用" }, contentAlignment = Alignment.Center) {
                        SocratesSpinner()
                    }
                    else -> Column(Modifier.fillMaxWidth().heightIn(max = listHeight).verticalScroll(rememberScrollState())) {
                        if (available.isEmpty()) Text(
                            if (replacing != null) "没有其他可用应用" else "暂无可用应用。可前往应用管理连接。",
                            Modifier.padding(8.dp), fontSize = 14.sp, lineHeight = 20.sp, color = SocratesDesign.Muted,
                        )
                        available.forEach { app ->
                            val active = selectedApps.any { it.id == app.id }
                            SocratesMenuItem(
                                text = { Text(app.name, fontSize = 14.sp, lineHeight = 20.sp, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                                onClick = {
                                    changeFailed = if (replacing == null) !onToggle(app) else !onReplace(replacing, app)
                                    if (replacing != null && !changeFailed) onDismiss()
                                },
                                modifier = Modifier.clip(RoundedCornerShape(SocratesDesign.ControlRadius))
                                    .then(if (active) Modifier.background(SocratesDesign.Selected) else Modifier)
                                    .semantics { selected = active },
                                leadingIcon = { ComposerAppMark(app.id, app.name, 24.dp) },
                                trailingIcon = if (active) ({ ReferenceIcon(ReferenceGlyph.Check, "已选择", Modifier.size(16.dp), SocratesDesign.Ink) }) else null,
                            )
                        }
                        val unavailable = catalog?.unavailable.orEmpty()
                        if (replacing == null && unavailable.isNotEmpty()) {
                            Text("暂不可用", Modifier.padding(start = 8.dp, top = 8.dp, bottom = 4.dp),
                                fontSize = 13.sp, lineHeight = 18.sp, color = SocratesDesign.Muted)
                            unavailable.forEach { app ->
                                SocratesMenuItem(
                                    text = {
                                        Column {
                                            Text(app.name, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                            Text(app.reason, fontSize = 12.sp, lineHeight = 18.sp, color = SocratesDesign.Muted)
                                        }
                                    },
                                    onClick = {}, enabled = false,
                                    leadingIcon = { ComposerAppMark(app.id, app.name, 24.dp) },
                                )
                            }
                        }
                    }
                }
                if (changeFailed) Text("对话状态已变化，请重新打开应用列表。", Modifier.padding(8.dp), fontSize = 13.sp, color = SocratesDesign.Muted)
                Text("只影响本条消息的应用偏好，不更改应用权限。", Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                    fontSize = 12.sp, lineHeight = 17.sp, color = SocratesDesign.Muted)
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    if (replacing != null && original != null) {
                        SocratesTextButton(onClick = {
                            changeFailed = !onRemove(replacing)
                            if (!changeFailed) onDismiss()
                        }) { Text("移除应用") }
                    } else if (onManage != null) {
                        SocratesTextButton(onClick = onManage) { Text("管理应用") }
                    }
                    Spacer(Modifier.weight(1f))
                    SocratesButton(onClick = onDismiss, contentPadding = PaddingValues(horizontal = 15.dp, vertical = 8.dp)) { Text("完成") }
                }
            }
        }
    }
}
