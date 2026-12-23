package com.socrates.android.ui

import android.content.Context
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.javascriptengine.IsolateStartupParameters
import androidx.javascriptengine.JavaScriptSandbox
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject

// AndroidX supports one sandbox connection per process. Each answer gets a separate isolate.
private object ProgramSandbox {
    private var connection: JavaScriptSandbox? = null
    private var users = 0

    @Synchronized fun acquire(context: Context): JavaScriptSandbox {
        check(JavaScriptSandbox.isSupported())
        val engine = connection ?: JavaScriptSandbox.createConnectedInstanceAsync(context)
            .get(6, TimeUnit.SECONDS)
        connection = engine
        users++
        return engine
    }

    @Synchronized fun release() {
        if (--users == 0) {
            connection?.close()
            connection = null
        }
    }
}

internal val LocalProgramSession = staticCompositionLocalOf<ProgramSession> { error("Missing UI session") }

internal class ProgramSession {
    val mutex = Mutex()
    var snapshot by mutableStateOf("[]")
        private set
    private var values = mapOf<String, String>()

    fun merge(changes: JSONArray, event: Boolean): Boolean {
        require(changes.length() <= 32)
        val next = values.toMutableMap()
        repeat(changes.length()) { i ->
            val pair = changes.getJSONArray(i)
            require(pair.length() == 2)
            val name = pair.get(0) as? String ?: throw IllegalArgumentException("Invalid state key")
            require(name.matches(Regex("[a-zA-Z][a-zA-Z0-9_]{0,39}")))
            val encoded = pair.get(1) as? String ?: throw IllegalArgumentException("Invalid state value")
            require(encoded.length <= 16000)
            require(runCatching { JSONArray("[$encoded]").length() == 1 }.getOrDefault(false))
            if (event || name !in next) next[name] = encoded
        }
        require(next.size <= 32)
        if (next == values) return false
        val data = JSONArray()
        next.forEach { (name, encoded) -> data.put(JSONArray().put(name).put(encoded)) }
        val json = data.toString()
        require(json.length <= 16000)
        values = next
        snapshot = json
        return true
    }
}

private val groups = setOf("box", "stack", "grid", "panel")
private data class ProgramRow(val id: String, val type: String, val label: String, val value: Any?,
                              val min: Double, val max: Double, val step: Double, val columns: Int,
                              val children: MutableList<ProgramRow> = mutableListOf())

private fun programRows(rows: JSONArray): List<ProgramRow> {
    require(rows.length() <= 80)
    val roots = mutableListOf<ProgramRow>()
    val byId = mutableMapOf<String, ProgramRow>()
    repeat(rows.length()) { i ->
        val row = rows.getJSONObject(i)
        val id = row.getString("id")
        require(id.length in 1..320 && id !in byId)
        val kind = row.getString("type")
        require(kind in groups || kind in setOf("button", "slider", "checkbox", "divider", "text", "metric", "input", "progress", "badge"))
        val label = row.getString("label")
        require(label.length <= 4000)
        val min = row.optDouble("min", 0.0)
        val max = row.optDouble("max", 100.0)
        val step = row.optDouble("step", 1.0)
        val value = row.opt("value")
        if (kind == "slider" || kind == "progress") {
            require(min >= -1e9 && max <= 1e9 && min < max && step.isFinite() && step >= 1e-6)
            require((max-min)/step <= 1e6 && value is Number && value.toDouble() in min..max)
        }
        if (kind == "checkbox") require(value is Boolean)
        if (kind == "input") require(value is String && value.length <= 2000)
        val columns = row.optInt("columns", 2)
        require(columns in 1..4)
        val item = ProgramRow(id, kind, label, value, min, max, step, columns)
        val parent = row.getString("parent")
        if (parent.isEmpty()) roots.add(item) else {
            val group = byId.getValue(parent)
            require(group.type in groups)
            group.children.add(item)
        }
        byId[id] = item
    }
    return roots
}

private sealed class ProgramMessage {
    data class Load(val source: String) : ProgramMessage()
    data class Event(val id: String, val value: Any?) : ProgramMessage()
    object Refresh : ProgramMessage()
}

@Composable
internal fun IsolatedProgram(source: String) {
    val context = LocalContext.current.applicationContext
    val session = LocalProgramSession.current
    var revision by remember { mutableIntStateOf(0) }
    val messages = remember(revision) { Channel<ProgramMessage>(64) }
    var rows by remember(revision) { mutableStateOf<List<ProgramRow>?>(null) }
    var failed by remember(revision) { mutableStateOf(false) }
    var ownSnapshot by remember(revision) { mutableStateOf<String?>(session.snapshot) }
    val currentSource by rememberUpdatedState(source)
    LaunchedEffect(messages, revision) {
        try {
            withContext(Dispatchers.IO) {
                require(source.length in 1..24000)
                val runtime = context.assets.open("runtime.txt").bufferedReader().use { it.readText() }
                val sandbox = ProgramSandbox.acquire(context)
                try {
                    check(sandbox.isFeatureSupported(JavaScriptSandbox.JS_FEATURE_ISOLATE_TERMINATION))
                    check(sandbox.isFeatureSupported(JavaScriptSandbox.JS_FEATURE_ISOLATE_MAX_HEAP_SIZE))
                    val limits = IsolateStartupParameters().apply {
                        setMaxHeapSizeBytes(8L * 1024 * 1024)
                        setMaxEvaluationReturnSizeBytes(128000)
                    }
                    val vm = sandbox.createIsolate(limits)
                    try {
                        fun evaluate(js: String) = vm.evaluateJavaScriptAsync(js).get(1, TimeUnit.SECONDS)
                        evaluate("const ui=$runtime(function(){throw Error('empty')});''")
                        var loaded = ""
                        fun load(next: String) {
                            if (next == loaded) return
                            require(next.length in 1..24000)
                            evaluate("ui.load(function(useState,h,Fragment,render,useSharedState){\n$next\n});''")
                            loaded = next
                        }
                        suspend fun redraw(id: String, value: Any?) {
                            session.mutex.withLock {
                                evaluate("ui.sync(${session.snapshot});''")
                                if (id.isNotEmpty()) {
                                    val args = JSONArray().put(id).put(value)
                                    evaluate("ui.draw();ui.event(...$args);''")
                                }
                                val json = evaluate("ui.draw()")
                                require(json.length <= 32000)
                                val frame = JSONObject(json)
                                val next = programRows(frame.getJSONArray("rows"))
                                if (session.merge(frame.getJSONArray("changes"), id.isNotEmpty())) {
                                    ownSnapshot = session.snapshot
                                }
                                rows = next
                            }
                        }
                        load(currentSource)
                        redraw("", null)
                        while (isActive) {
                            val message = messages.receive()
                            when (message) {
                                is ProgramMessage.Load -> {
                                    load(message.source)
                                    redraw("", null)
                                }
                                is ProgramMessage.Event -> redraw(message.id, message.value)
                                ProgramMessage.Refresh -> redraw("", null)
                            }
                        }
                    } finally { vm.close() }
                } finally { ProgramSandbox.release() }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            failed = true
        }
    }
    LaunchedEffect(source) {
        if (failed) {
            failed = false
            revision++
        }
    }
    LaunchedEffect(source, messages) { messages.trySend(ProgramMessage.Load(source)) }
    LaunchedEffect(session.snapshot, messages) {
        val own = ownSnapshot
        ownSnapshot = null
        if (own != session.snapshot) messages.trySend(ProgramMessage.Refresh)
    }
    if (failed) {
        Text("无法运行交互界面。")
        SocratesTextButton(onClick = { revision++ }) { Text("重试") }
        return
    }
    if (rows == null) Text("正在加载交互界面…")
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        rows.orEmpty().forEach { row ->
            key(row.id) {
                ProgramItem(row) { id, value -> messages.trySend(ProgramMessage.Event(id, value)) }
            }
        }
    }
}

@Composable
private fun ProgramItem(row: ProgramRow, dispatch: (String, Any?) -> Unit) {
    fun send(value: Any?) = dispatch(row.id, value)
    when (row.type) {
        in groups -> Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (row.label.isNotEmpty()) Text(row.label, style = MaterialTheme.typography.titleSmall)
            if (row.type == "grid") {
                row.children.chunked(row.columns).forEach { line ->
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        line.forEach { child ->
                            key(child.id) { Column(Modifier.weight(1f)) { ProgramItem(child, dispatch) } }
                        }
                        repeat(row.columns - line.size) { Spacer(Modifier.weight(1f)) }
                    }
                }
            } else row.children.forEach { child -> key(child.id) { ProgramItem(child, dispatch) } }
        }
        "button" -> SocratesButton(onClick = { send(null) }) { Text(row.label) }
        "checkbox" -> Row {
            Checkbox(row.value == true, onCheckedChange = { send(it) })
            Text(row.label)
        }
        "slider", "progress" -> {
            Text("${row.label}  ${row.value}")
            val fraction = (((row.value as Number).toDouble()-row.min)/(row.max-row.min)).toFloat()
            if (row.type == "progress") LinearProgressIndicator(progress = { fraction }) else
                Slider(value = fraction, onValueChange = {
                    val ticks = kotlin.math.round(it*(row.max-row.min)/row.step)
                    send((row.min + ticks*row.step).coerceIn(row.min, row.max))
                }, modifier = Modifier.fillMaxWidth())
        }
        "input" -> SocratesField(value = row.value as String,
            onValueChange = { if (it.length <= 2000) send(it) }, label = { Text(row.label) })
        "badge" -> Badge { Text(row.label) }
        "divider" -> HorizontalDivider()
        else -> Text(row.label)
    }
}
