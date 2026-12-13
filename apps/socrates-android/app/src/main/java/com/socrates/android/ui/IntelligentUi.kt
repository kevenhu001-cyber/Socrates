package com.socrates.android.ui

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.round
import kotlin.math.sqrt


internal fun intelligentUiSurfaceMap(wire: JSONObject?): Map<String, List<JSONObject>> {
    val runtime = wire?.optJSONObject("turnRuntime") ?: return emptyMap()
    val surfaces = runtime.optJSONArray("uiSurfaces") ?: return emptyMap()
    val result = linkedMapOf<String, List<JSONObject>>()
    for (index in 0 until surfaces.length()) {
        val surface = surfaces.optJSONObject(index) ?: continue
        val id = surface.optString("toolCallId")
        val phase = surface.optString("phase")
        if (id.isBlank() || phase !in setOf("committed", "streaming")) continue
        val nodes = surface.optJSONArray("nodes") ?: continue
        val list = (0 until nodes.length()).mapNotNull { nodes.optJSONObject(it) }
        if (list.isNotEmpty()) result[id] = list
    }
    return result
}

internal fun intelligentUiInputNodes(call: JSONObject): List<JSONObject> {
    val input = call.optJSONObject("input") ?: call.optJSONObject("args") ?: return emptyList()
    val nodes = input.optJSONArray("nodes") ?: return emptyList()
    return (0 until nodes.length()).mapNotNull { nodes.optJSONObject(it) }
}

/** Native renderer for the public render_intelligent_ui node contract.
 * Interactive controls share one local state map; unsupported advanced surfaces
 * degrade to readable content instead of disappearing. */
@Composable
internal fun IntelligentUiSurface(source: String, onPrompt: (String) -> Unit = {}) {
    val document = remember(source) { parseIntelligentUiDocument(source) }
    if (document == null) {
        NativeCodeLike(source.ifBlank { "无法解析交互内容" })
        return
    }
    IntelligentUiDocument(document, onPrompt)
}

internal fun parseIntelligentUiDocument(source: String): JSONObject? {
    val direct = runCatching {
        val tokener = JSONTokener(source)
        JSONObject(tokener).takeUnless { tokener.more() }
    }.getOrNull()
    if (direct != null) {
        if (direct.optJSONArray("nodes") != null) return direct
        if (direct.optString("type").isNotBlank()) {
            return JSONObject().put("version", 1).put("nodes", JSONArray().put(direct))
        }
    }
    val nodes = JSONArray()
    val seen = mutableSetOf<String>()
    source.lineSequence().forEach { line ->
        val node = runCatching { JSONObject(line.trim()) }.getOrNull() ?: return@forEach
        val id = node.optString("id")
        if (node.optString("type").isBlank() || id in seen) return@forEach
        seen += id
        nodes.put(node)
    }
    if (nodes.length() == 0) return null
    return JSONObject().put("version", 1).put("nodes", nodes)
}

@Composable
internal fun IntelligentUiDocument(document: JSONObject, onPrompt: (String) -> Unit = {}) {
    val nodes = remember(document.toString()) {
        val array = document.optJSONArray("nodes") ?: JSONArray()
        (0 until array.length()).mapNotNull { array.optJSONObject(it) }
    }
    if (nodes.isEmpty()) return
    val state = remember(document.toString()) {
        mutableStateMapOf<String, Any?>().apply {
            fun acceptState(value: JSONObject?) {
                value?.keys()?.forEach { key -> this@apply[key] = value.opt(key) }
            }
            acceptState(document.optJSONObject("state"))
            nodes.forEach { node ->
                acceptState(node.optJSONObject("state"))
                val bind = node.optString("bind")
                if (bind.isNotBlank() && !containsKey(bind) && node.has("value")) this[bind] = node.opt("value")
            }
        }
    }
    val children = remember(nodes) { nodes.groupBy { it.optString("parent") } }
    val roots = remember(nodes) { nodes.filter { it.optString("parent").isBlank() } }
    Column(
        Modifier.fillMaxWidth().padding(top = 8.dp).testTag("intelligent-ui-surface"),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        roots.forEach { node -> IntelligentUiNodeView(node, children, state, onPrompt) }
    }
}

@Composable
private fun IntelligentUiNodeView(
    node: JSONObject,
    children: Map<String, List<JSONObject>>,
    state: MutableMap<String, Any?>,
    onPrompt: (String) -> Unit,
) {
    val id = node.optString("id")
    val type = node.optString("type").lowercase()
    val childNodes = children[id].orEmpty()
    if (node.has("when") && !truthy(resolveValue(node.opt("when"), state))) return
    when (type) {
        "panel", "stack" -> IntelligentPanel(node, childNodes, children, state, onPrompt)
        "grid" -> IntelligentPanel(node, childNodes, children, state, onPrompt, flat = true)
        "text" -> NativeMarkdown(resolveText(node.opt("text") ?: node.opt("value"), state), Modifier.fillMaxWidth())
        "metric" -> IntelligentMetric(node, state)
        "progress" -> IntelligentProgress(node, state)
        "divider" -> Box(Modifier.fillMaxWidth().height(1.dp).background(SocratesDesign.Line))
        "callout" -> IntelligentCallout(node, state)
        "badge" -> IntelligentBadge(node, state)
        "slider" -> IntelligentSocratesSlider(node, state)
        "choice" -> IntelligentChoice(node, state)
        "toggle" -> IntelligentToggle(node, state)
        "button" -> IntelligentButton(node, state, onPrompt)
        "table" -> IntelligentTable(node, state)
        "steps" -> IntelligentSteps(node, state)
        "accordion" -> IntelligentAccordion(node, state)
        "tabs" -> IntelligentTabs(node, childNodes, children, state, onPrompt)
        "visualization", "chart" -> IntelligentVisualization(node, state)
        "learning" -> IntelligentLearning(node, state)
        "openui" -> UnsupportedSurfaceCard("交互式 OpenUI 内容暂以源码形式显示", node.optString("source"))
        "physics", "demonstration" -> UnsupportedSurfaceCard("动态演示在此设备上暂以说明形式显示", node.toString(2))
        else -> {
            if (childNodes.isNotEmpty()) IntelligentPanel(node, childNodes, children, state, onPrompt)
            else UnsupportedSurfaceCard("暂不支持的界面节点", node.toString(2))
        }
    }
}

@Composable
private fun IntelligentPanel(
    node: JSONObject,
    childNodes: List<JSONObject>,
    children: Map<String, List<JSONObject>>,
    state: MutableMap<String, Any?>,
    onPrompt: (String) -> Unit,
    flat: Boolean = false,
) {
    Column(
        Modifier.fillMaxWidth()
            .background(if (flat) SocratesDesign.Surface else SocratesDesign.CardSurface, RoundedCornerShape(16.dp))
            .border(1.dp, SocratesDesign.LineSubtle, RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        val title = node.optString("title").ifBlank { node.optString("label") }
        if (title.isNotBlank()) Text(title, color = SocratesDesign.Ink, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
        childNodes.forEach { child -> IntelligentUiNodeView(child, children, state, onPrompt) }
    }
}

@Composable
private fun IntelligentMetric(node: JSONObject, state: MutableMap<String, Any?>) {
    Row(
        Modifier.fillMaxWidth().background(SocratesDesign.CardSurface, RoundedCornerShape(14.dp)).padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(resolveText(node.opt("label"), state), color = SocratesDesign.Muted, style = MaterialTheme.typography.labelMedium)
            val detail = resolveText(node.opt("detail") ?: node.opt("description"), state)
            if (detail.isNotBlank()) Text(detail, color = SocratesDesign.Faint, style = MaterialTheme.typography.bodySmall)
        }
        val display = resolveText(node.opt("displayValue"), state).ifBlank {
            resolveText(node.opt("prefix"), state) + resolveText(node.opt("value"), state) + resolveText(node.opt("suffix"), state)
        }
        Text(display, color = SocratesDesign.Ink, fontSize = 22.sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun IntelligentProgress(node: JSONObject, state: MutableMap<String, Any?>) {
    val value = resolveNumber(node.opt("value"), state) ?: 0.0
    val maxValue = resolveNumber(node.opt("max"), state) ?: 100.0
    val fraction = if (maxValue > 0) (value / maxValue).coerceIn(0.0, 1.0).toFloat() else 0f
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(5.dp)) {
        val label = resolveText(node.opt("label"), state)
        if (label.isNotBlank()) Text(label, color = SocratesDesign.Muted, style = MaterialTheme.typography.labelMedium)
        SocratesProgress(progress = { fraction }, modifier = Modifier.fillMaxWidth())
    }
}

@Composable
private fun IntelligentCallout(node: JSONObject, state: MutableMap<String, Any?>) {
    Column(
        Modifier.fillMaxWidth().background(SocratesDesign.Selected, RoundedCornerShape(14.dp))
            .border(1.dp, SocratesDesign.LineSubtle, RoundedCornerShape(14.dp)).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        val title = resolveText(node.opt("title"), state)
        if (title.isNotBlank()) Text(title, color = SocratesDesign.Ink, fontWeight = FontWeight.SemiBold)
        NativeMarkdown(resolveText(node.opt("text") ?: node.opt("body") ?: node.opt("content"), state), Modifier.fillMaxWidth())
    }
}

@Composable
private fun IntelligentBadge(node: JSONObject, state: MutableMap<String, Any?>) {
    val label = resolveText(node.opt("label") ?: node.opt("text"), state)
    if (label.isBlank()) return
    Box(Modifier.background(SocratesDesign.PillSelected, RoundedCornerShape(999.dp)).padding(horizontal = 10.dp, vertical = 5.dp)) {
        Text(label, color = SocratesDesign.Muted, style = MaterialTheme.typography.labelMedium)
    }
}

@Composable
private fun IntelligentSocratesSlider(node: JSONObject, state: MutableMap<String, Any?>) {
    val bind = node.optString("bind")
    val min = resolveNumber(node.opt("min"), state) ?: 0.0
    val max = resolveNumber(node.opt("max"), state) ?: 100.0
    val step = resolveNumber(node.opt("step"), state) ?: 1.0
    val initial = resolveNumber(node.opt("value"), state) ?: min
    val current = (state[bind] as? Number)?.toDouble() ?: initial
    Column(Modifier.fillMaxWidth()) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(resolveText(node.opt("label"), state), Modifier.weight(1f), color = SocratesDesign.Ink)
            Text(formatScalar(state[bind] ?: current), color = SocratesDesign.Muted, style = MaterialTheme.typography.labelMedium)
        }
        SocratesSlider(
            value = current.toFloat().coerceIn(min.toFloat(), max.toFloat()),
            onValueChange = { next ->
                if (bind.isNotBlank()) state[bind] = next.toDouble().coerceIn(min, max)
            },
            range = min.toFloat()..max.toFloat(),
            step = step.toFloat(),
            modifier = Modifier.fillMaxWidth().testTag("intelligent-slider"),
        )
    }
}

@Composable
private fun IntelligentChoice(node: JSONObject, state: MutableMap<String, Any?>) {
    val bind = node.optString("bind")
    val options = node.optJSONArray("options") ?: return
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        val label = resolveText(node.opt("label"), state)
        if (label.isNotBlank()) Text(label, color = SocratesDesign.Ink)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (index in 0 until options.length()) {
                val option = options.optJSONObject(index) ?: continue
                val value = option.opt("value")
                val selected = state[bind] == value || (state[bind] == null && node.opt("value") == value)
                SocratesFilterChip(selected = selected, onClick = { if (bind.isNotBlank()) state[bind] = value }, label = {
                    Text(resolveText(option.opt("label") ?: value, state))
                })
            }
        }
    }
}

@Composable
private fun IntelligentToggle(node: JSONObject, state: MutableMap<String, Any?>) {
    val bind = node.optString("bind")
    val checked = (state[bind] as? Boolean) ?: node.optBoolean("value", false)
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(resolveText(node.opt("label"), state), Modifier.weight(1f), color = SocratesDesign.Ink)
        SocratesSwitch(checked = checked, onCheckedChange = { if (bind.isNotBlank()) state[bind] = it }, modifier = Modifier.testTag("intelligent-toggle"))
    }
}

@Composable
private fun IntelligentButton(node: JSONObject, state: MutableMap<String, Any?>, onPrompt: (String) -> Unit) {
    val context = LocalContext.current
    val action = node.optJSONObject("action")
    val label = resolveText(node.opt("label"), state).ifBlank { "继续" }
    SocratesButton(onClick = {
        when (action?.optString("type")) {
            "set" -> action.optString("key").takeIf(String::isNotBlank)?.let { state[it] = resolveValue(action.opt("value"), state) }
            "increment" -> action.optString("key").takeIf(String::isNotBlank)?.let {
                val amount = resolveNumber(action.opt("amount"), state) ?: 1.0
                state[it] = ((state[it] as? Number)?.toDouble() ?: 0.0) + amount
            }
            "prompt" -> resolveText(action.opt("prompt"), state).takeIf(String::isNotBlank)?.let(onPrompt)
            "open_url" -> action.optString("url").takeIf { it.startsWith("https://") || it.startsWith("http://") }?.let {
                runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(it))) }
            }
        }
    }, modifier = Modifier.fillMaxWidth().testTag("intelligent-button")) {
        Text(label, maxLines = 2, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun IntelligentTable(node: JSONObject, state: MutableMap<String, Any?>) {
    val columns = node.optJSONArray("columns") ?: return
    val rows = node.optJSONArray("rows") ?: JSONArray()
    Column(Modifier.fillMaxWidth().border(1.dp, SocratesDesign.LineSubtle, RoundedCornerShape(12.dp))) {
        Row(Modifier.fillMaxWidth().background(SocratesDesign.Selected).padding(horizontal = 10.dp, vertical = 8.dp)) {
            for (index in 0 until columns.length()) {
                val column = columns.opt(index)
                val label = if (column is JSONObject) column.optString("label").ifBlank { column.optString("key") } else column.toString()
                Text(label, Modifier.weight(1f), color = SocratesDesign.Muted, style = MaterialTheme.typography.labelMedium)
            }
        }
        for (rowIndex in 0 until rows.length()) {
            val row = rows.optJSONObject(rowIndex) ?: continue
            Row(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 8.dp)) {
                for (index in 0 until columns.length()) {
                    val column = columns.opt(index)
                    val key = if (column is JSONObject) column.optString("key").ifBlank { column.optString("label") } else column.toString()
                    Text(resolveText(row.opt(key), state), Modifier.weight(1f), color = SocratesDesign.Ink, style = MaterialTheme.typography.bodySmall)
                }
            }
        }
    }
}

@Composable
private fun IntelligentSteps(node: JSONObject, state: MutableMap<String, Any?>) {
    val items = node.optJSONArray("items") ?: node.optJSONArray("steps") ?: return
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        for (index in 0 until items.length()) {
            val item = items.opt(index)
            Row {
                Text("${index + 1}.", color = SocratesDesign.Muted, modifier = Modifier.width(28.dp))
                when (item) {
                    is JSONObject -> NativeMarkdown(resolveText(item.opt("content") ?: item.opt("text") ?: item.opt("title"), state), Modifier.weight(1f))
                    else -> Text(resolveText(item, state), Modifier.weight(1f), color = SocratesDesign.Ink)
                }
            }
        }
    }
}

@Composable
private fun IntelligentAccordion(node: JSONObject, state: MutableMap<String, Any?>) {
    val items = node.optJSONArray("items") ?: node.optJSONArray("sections") ?: return
    Column(Modifier.fillMaxWidth().border(1.dp, SocratesDesign.LineSubtle, RoundedCornerShape(12.dp))) {
        for (index in 0 until items.length()) {
            val item = items.optJSONObject(index) ?: continue
            var open by remember(node.optString("id"), index) { mutableStateOf(item.optBoolean("defaultOpen", index == 0)) }
            Column(Modifier.fillMaxWidth()) {
                SocratesTextButton(onClick = { open = !open }, modifier = Modifier.fillMaxWidth()) {
                    Text(resolveText(item.opt("title"), state), Modifier.weight(1f), color = SocratesDesign.Ink)
                    Text(if (open) "⌃" else "⌄", color = SocratesDesign.Muted)
                }
                if (open) Box(Modifier.padding(horizontal = 12.dp, vertical = 6.dp)) {
                    NativeMarkdown(resolveText(item.opt("content") ?: item.opt("text") ?: item.opt("body"), state), Modifier.fillMaxWidth())
                }
            }
        }
    }
}

@Composable
private fun IntelligentTabs(
    node: JSONObject,
    childNodes: List<JSONObject>,
    children: Map<String, List<JSONObject>>,
    state: MutableMap<String, Any?>,
    onPrompt: (String) -> Unit,
) {
    val tabs = node.optJSONArray("tabs") ?: return
    val bind = node.optString("bind")
    val first = tabs.optJSONObject(0)?.optString("id").orEmpty()
    val selected = state[bind] as? String ?: first
    Column(Modifier.fillMaxWidth()) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (index in 0 until tabs.length()) {
                val tab = tabs.optJSONObject(index) ?: continue
                val id = tab.optString("id")
                SocratesFilterChip(selected = selected == id, onClick = { if (bind.isNotBlank()) state[bind] = id }, label = {
                    Text(resolveText(tab.opt("label") ?: id, state))
                })
            }
        }
        Spacer(Modifier.height(8.dp))
        childNodes.filter { it.optString("tab").isBlank() || it.optString("tab") == selected }
            .forEach { child -> IntelligentUiNodeView(child, children, state, onPrompt) }
    }
}

@Composable
private fun IntelligentVisualization(node: JSONObject, state: MutableMap<String, Any?>) {
    val template = node.optString("template").ifBlank { node.optString("kind") }.ifBlank { "bar" }
    var payload = substituteExpressions(node.opt("payload"), state)
    if (payload == null || payload == JSONObject.NULL) {
        val points = node.optJSONArray("points")
        if (points != null) {
            val categories = JSONArray()
            val data = JSONArray()
            for (index in 0 until points.length()) {
                val point = points.optJSONObject(index) ?: continue
                categories.put(resolveText(point.opt("label"), state))
                data.put(resolveNumber(point.opt("value"), state) ?: 0.0)
            }
            payload = JSONObject().put("categories", categories).put("series", JSONArray().put(JSONObject().put("name", node.optString("label").ifBlank { "值" }).put("data", data)))
        }
    }
    val spec = JSONObject()
        .put("version", 1)
        .put("template", template)
        .put("title", substituteString(node.optString("title"), state))
        .put("accessibilitySummary", substituteString(node.optString("accessibilitySummary"), state))
        .put("payload", payload ?: JSONObject())
    RichResultView(JSONObject().put("kind", "visualization").put("spec", spec), template)
}

@Composable
private fun IntelligentLearning(node: JSONObject, state: MutableMap<String, Any?>) {
    when (node.optString("kind")) {
        "quiz" -> IntelligentQuiz(node, state)
        "flashcard" -> {
            var flipped = remember(node.optString("id")) { mutableStateOf(false) }
            IntelligentCallout(JSONObject().put("title", if (flipped.value) "答案" else resolveText(node.opt("front"), state)).put("text", if (flipped.value) node.opt("back") else "轻点查看答案"), state)
            SocratesTextButton(onClick = { flipped.value = !flipped.value }) { Text(if (flipped.value) "隐藏答案" else "查看答案") }
        }
        else -> IntelligentCallout(
            JSONObject()
                .put("title", resolveText(node.opt("title") ?: node.opt("term") ?: node.opt("q") ?: node.opt("problem"), state))
                .put("text", resolveText(node.opt("body") ?: node.opt("text") ?: node.opt("solution") ?: node.opt("back"), state)),
            state,
        )
    }
}

@Composable
private fun IntelligentQuiz(node: JSONObject, state: MutableMap<String, Any?>) {
    val options = node.optJSONArray("options") ?: JSONArray()
    var selected by remember(node.optString("id")) { mutableStateOf("") }
    Column(Modifier.fillMaxWidth().background(SocratesDesign.CardSurface, RoundedCornerShape(14.dp)).padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        NativeMarkdown(resolveText(node.opt("q") ?: node.opt("question"), state), Modifier.fillMaxWidth())
        for (index in 0 until options.length()) {
            val option = options.optJSONObject(index) ?: continue
            val letter = option.optString("letter")
            SocratesFilterChip(selected = selected == letter, onClick = { selected = letter }, label = {
                Text("$letter · ${resolveText(option.opt("text"), state)}")
            })
        }
        if (selected.isNotBlank()) {
            val correct = node.optString("correct")
            val isCorrect = correct.isNotBlank() && if (node.optBoolean("multi")) correct.contains(selected) else correct == selected
            Text(if (isCorrect) "回答正确" else "再想想", color = if (isCorrect) SocratesDesign.Accent else SocratesDesign.Danger, style = MaterialTheme.typography.labelMedium)
        }
    }
}

@Composable
private fun UnsupportedSurfaceCard(title: String, body: String) {
    Column(Modifier.fillMaxWidth().background(SocratesDesign.CardSurface, RoundedCornerShape(14.dp)).padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(title, color = SocratesDesign.Muted, style = MaterialTheme.typography.labelMedium)
        if (body.isNotBlank()) NativeCodeLike(body.take(4000))
    }
}

@Composable
private fun NativeCodeLike(source: String) {
    Text(source, color = SocratesDesign.Muted, style = MaterialTheme.typography.bodySmall, maxLines = 10, overflow = TextOverflow.Ellipsis)
}

private fun resolveText(value: Any?, state: Map<String, Any?>): String {
    if (value == null || value == JSONObject.NULL) return ""
    return when (val resolved = resolveValue(value, state)) {
        null, JSONObject.NULL -> ""
        is String -> substituteString(resolved, state)
        else -> formatScalar(resolved)
    }
}

private fun resolveNumber(value: Any?, state: Map<String, Any?>): Double? {
    return when (val resolved = resolveValue(value, state)) {
        is Number -> resolved.toDouble()
        is String -> resolved.toDoubleOrNull()
        is Boolean -> if (resolved) 1.0 else 0.0
        else -> null
    }
}

private fun resolveValue(value: Any?, state: Map<String, Any?>): Any? {
    if (value !is JSONObject) return value
    value.optString("state").takeIf(String::isNotBlank)?.let { return state[it] }
    val op = value.optString("op")
    if (op.isNotBlank()) {
        val args = value.optJSONArray("args") ?: JSONArray()
        val values = (0 until args.length()).map { resolveValue(args.opt(it), state) }
        val numbers = values.mapNotNull { (it as? Number)?.toDouble() ?: (it as? String)?.toDoubleOrNull() }
        return when (op) {
            "add" -> numbers.sum()
            "sub" -> numbers.firstOrNull()?.minus(numbers.getOrElse(1) { 0.0 })
            "mul" -> numbers.fold(1.0) { a, b -> a * b }
            "div" -> if (numbers.size >= 2 && numbers[1] != 0.0) numbers[0] / numbers[1] else null
            "round" -> numbers.firstOrNull()?.let(::round)
            "floor" -> numbers.firstOrNull()?.let(::floor)
            "ceil" -> numbers.firstOrNull()?.let(::ceil)
            "min" -> numbers.minOrNull()
            "max" -> numbers.maxOrNull()
            "sqrt" -> numbers.firstOrNull()?.takeIf { it >= 0 }?.let(::sqrt)
            "abs" -> numbers.firstOrNull()?.let(::abs)
            "pow" -> if (numbers.size >= 2) numbers[0].pow(numbers[1]) else null
            "eq" -> values.getOrNull(0) == values.getOrNull(1)
            "neq" -> values.getOrNull(0) != values.getOrNull(1)
            "gt" -> numbers.size >= 2 && numbers[0] > numbers[1]
            "gte" -> numbers.size >= 2 && numbers[0] >= numbers[1]
            "lt" -> numbers.size >= 2 && numbers[0] < numbers[1]
            "lte" -> numbers.size >= 2 && numbers[0] <= numbers[1]
            "and" -> values.all { it as? Boolean == true }
            "or" -> values.any { it as? Boolean == true }
            "not" -> values.firstOrNull() as? Boolean != true
            "if" -> if (values.getOrNull(0) as? Boolean == true) values.getOrNull(1) else values.getOrNull(2)
            "concat" -> values.joinToString("") { formatScalar(it) }
            else -> null
        }
    }
    return value
}

private fun substituteExpressions(value: Any?, state: Map<String, Any?>): Any? = when (value) {
    is JSONObject -> {
        val copy = JSONObject()
        value.keys().forEach { key -> copy.put(key, substituteExpressions(value.opt(key), state)) }
        copy
    }
    is JSONArray -> {
        val copy = JSONArray()
        for (index in 0 until value.length()) copy.put(substituteExpressions(value.opt(index), state))
        copy
    }
    is String -> substituteString(value, state)
    else -> resolveValue(value, state)
}

private fun substituteString(value: String, state: Map<String, Any?>): String {
    if (!value.contains('{')) return value
    return Regex("\\{([A-Za-z0-9._-]+)}").replace(value) { match ->
        state[match.groupValues[1]]?.let(::formatScalar) ?: match.value
    }
}

private fun truthy(value: Any?): Boolean = when (value) {
    null, JSONObject.NULL -> false
    is Boolean -> value
    is Number -> value.toDouble() != 0.0
    is String -> value.isNotBlank()
    else -> true
}

private fun formatScalar(value: Any?): String = when (value) {
    null, JSONObject.NULL -> ""
    is Double -> if (value % 1.0 == 0.0) value.toLong().toString() else value.toString()
    is Float -> if (value % 1.0f == 0f) value.toLong().toString() else value.toString()
    is Number, is Boolean -> value.toString()
    is JSONArray, is JSONObject -> value.toString()
    else -> value.toString()
}
