package com.socrates.android

import android.content.Context
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import com.socrates.android.data.ApiClient
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import java.util.concurrent.CopyOnWriteArrayList

/** Explicit local HTTP fixture: exercises the shipped editor, ViewModel, persistence and SSE stack. */
class ChatFlowIntegrationTest {
    @get:Rule val compose = createEmptyComposeRule()
    private lateinit var server: MockWebServer
    private lateinit var api: ApiClient
    private lateinit var activity: MainActivity
    private var scenario: ActivityScenario<MainActivity>? = null
    private val requests = CopyOnWriteArrayList<RecordedRequest>()
    @Volatile private var streamMode = "complete"
    @Volatile private var initialSessionBody: String? = null
    @Volatile private var streamAssistantClientId: String? = null

    private fun canonicalTurnRuntime(): JSONObject = JSONObject()
        .put("version", 1).put("turnId", "turn-fixture").put("seq", 2)
        .put("lifecycle", "done").put("generation", "done")
        .put("activities", org.json.JSONArray()
            .put(JSONObject().put("id", "reasoning-summary").put("kind", "reasoning_summary").put("phase", "done")
                .put("text", "公开摘要内容").put("startedAt", 0).put("endedAt", 1200))
            .put(JSONObject().put("id", "tool-search-1").put("kind", "tool").put("phase", "done")
                .put("toolName", "web_search").put("startedAt", 0).put("endedAt", 900)))
        .put("sources", org.json.JSONArray().put(JSONObject().put("id", "source-1").put("title", "结果来源").put("url", "https://example.invalid/source")))
        .put("uiSurfaces", org.json.JSONArray())

    private fun canonicalSessionBody(initial: String): String {
        val user = JSONObject().put("role", "user").put("content", "你好，帮我解释一下光合作用").put("rawText", "你好，帮我解释一下光合作用")
        val outputs = org.json.JSONArray()
            .put(JSONObject().put("kind", "text").put("stream", "result").put("text", "完整工具结果"))
            .put(JSONObject().put("kind", "artifact").put("fileId", "html-artifact").put("mimeType", "text/html").put("name", "本地报告.html"))
            .put(JSONObject().put("kind", "future_format").put("data", JSONObject().put("answer", 42)))
        val toolCall = JSONObject()
            .put("id", "search-1").put("name", "web_search").put("textOffset", 2).put("progressPhase", "completed")
            .put("input", JSONObject().put("query", "测试结果"))
            .put("results", org.json.JSONArray().put(JSONObject().put("title", "结果来源").put("url", "https://example.invalid/source")))
            .put("outputs", outputs)
        val assistant = JSONObject().put("role", "assistant").put("content", "这是真实 HTTP 流测试回复").put("rawText", "这是真实 HTTP 流测试回复")
            .put("reasoningContent", "私密思考").put("clientId", streamAssistantClientId ?: "assistant-fixture").put("turnRuntime", canonicalTurnRuntime()).put("toolCalls", org.json.JSONArray().put(toolCall))
        return JSONObject(initial).put("messages", org.json.JSONArray().put(user).put(assistant)).toString()
    }

    @Before fun setup() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                requests += request
                val path = request.requestUrl?.encodedPath.orEmpty()
                if (path.endsWith("/chat/stream") && request.method == "POST") {
                    streamAssistantClientId = runCatching {
                        JSONObject(request.body.clone().readUtf8()).getJSONObject("clientTurn").getString("assistantClientId")
                    }.getOrNull()
                }
                val response = when {
                    path.endsWith("/auth/mobile/login") -> """{"accessToken":"ui-test-access","refreshToken":"ui-test-refresh","user":{"email":"fixture@example.com","displayName":"测试帐号"}}"""
                    path.endsWith("/auth/me") -> """{"user":{"email":"fixture@example.com","displayName":"测试帐号"}}"""
                    path.endsWith("/sessions") && request.method == "GET" -> """{"sessions":[]}"""
                    path.endsWith("/sessions") && request.method == "POST" -> request.body.clone().readUtf8().also { initialSessionBody = it }
                    path.contains("/sessions/") && request.method == "GET" -> initialSessionBody?.let(::canonicalSessionBody) ?: "{}"
                    path.endsWith("/files/html-artifact/raw") -> return MockResponse().setHeader("Content-Type", "text/html")
                        .setBody("<!doctype html><meta charset=utf-8><h2>本地 HTML Artifact</h2>")
                    path.endsWith("/chat-turns/turn-fixture") -> """{"turn":{"id":"turn-fixture","status":"completed","fullText":"这是恢复后的完整回复","fullReasoning":"","toolCalls":[],"turnRuntime":{"version":1,"turnId":"turn-fixture","seq":3,"lifecycle":"done","generation":"done","activities":[{"id":"summary-recovered","kind":"reasoning_summary","phase":"done","startedAt":0,"endedAt":1000,"text":"恢复摘要"}],"uiSurfaces":[]}},"events":[{"turnId":"turn-fixture","sequence":1,"event":"tool_use","data":{"value":[{"id":"recovered-search","name":"web_search","input":{"query":"恢复查询"},"textOffset":0}]}},{"turnId":"turn-fixture","sequence":2,"event":"tool_result","data":{"id":"recovered-search","name":"web_search","ok":true,"outputs":[{"kind":"text","text":"恢复工具结果"}]}},{"turnId":"turn-fixture","sequence":3,"event":"turn_done","data":{"fullTextLength":12}}]}"""
                    path.endsWith("/chat/stream") && streamMode == "recover" -> return MockResponse().setHeader("Content-Type", "text/event-stream")
                        .setChunkedBody("""event: turn_bound
data: {"turnId":"turn-fixture"}

data: {"choices":[{"delta":{"content":"这是"}}]}

""".trimIndent(), 19)
                    path.endsWith("/chat/stream") -> return MockResponse().setHeader("Content-Type", "text/event-stream")
                        .setChunkedBody("""event: turn_bound
data: {"turnId":"turn-fixture"}

data: {"choices":[{"delta":{"content":"这是"}}]}

event: tool_use
data: [{"id":"search-1","name":"web_search","input":{"query":"测试结果"},"textOffset":2}]

event: tool_progress
data: {"id":"search-1","name":"web_search","phase":"searching","userMessage":"正在搜索"}

event: tool_result
data: {"id":"search-1","name":"web_search","ok":true,"textOffset":2,"results":[{"title":"结果来源","url":"https://example.invalid/source"}],"outputs":[{"kind":"text","stream":"result","text":"完整工具结果"},{"kind":"artifact","fileId":"html-artifact","mimeType":"text/html","name":"本地报告.html"},{"kind":"future_format","data":{"answer":42}}]}

event: public_reasoning_summary
data: {"text":"公开摘要内容"}

data: {"choices":[{"delta":{"content":"<thi"}}]}

data: {"choices":[{"delta":{"content":"nk>私密思考</think>真实 HTTP 流测试回复"}}]}

data: [DONE]

""".trimIndent(), 19)
                    else -> "{}"
                }
                return MockResponse().setHeader("Content-Type", "application/json").setBody(response)
            }
        }
        server.start()
        val context = ApplicationProvider.getApplicationContext<Context>()
        api = ApiClient(context)
        api.invalidateSession()
        api.baseUrl = server.url("/api/v2").toString().trimEnd('/')
        api.login("fixture@example.com", "fixture-password")
        scenario = ActivityScenario.launch(MainActivity::class.java)
        scenario!!.onActivity { activity = it }
    }

    @After fun teardown() {
        scenario?.close()
        api.invalidateSession()
        api.baseUrl = ApiClient.DEFAULT_BASE_URL
        server.shutdown()
    }

    @Test fun typedMessageIsSentWithBearerAndStreamedReplyIsRenderedAndSaved() {
        compose.waitUntil(15_000) { compose.onAllNodesWithContentDescription("消息输入框").fetchSemanticsNodes().isNotEmpty() }
        // Startup sync must finish before send; idle alone does not wait for HTTP.
        compose.waitUntil(15_000) { requests.any { it.requestUrl?.encodedPath?.endsWith("/sessions") == true && it.method == "GET" } }
        compose.waitForIdle()
        val editor = compose.onNodeWithContentDescription("消息输入框")
        editor.performClick()
        editor.assertIsFocused()
        editor.performTextInput("你好，帮我解释一下光合作用")
        editor.assertIsFocused()
        compose.waitUntil(15_000) { compose.onAllNodesWithContentDescription("发送消息").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithContentDescription("发送消息").performClick()
        closeKeyboard()
        compose.waitUntil(20_000) {
            compose.onAllNodesWithText("真实 HTTP 流测试回复", substring = true).fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithText("这是", substring = true).assertIsDisplayed()
        compose.onNodeWithText("真实 HTTP 流测试回复", substring = true).assertIsDisplayed()
        compose.onNodeWithText("私密思考", substring = true).assertDoesNotExist()
        compose.onNodeWithText("思考了 1s", substring = true).performScrollTo().assertIsDisplayed().performClick()
        compose.onNodeWithText("公开摘要内容", substring = true).performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("检索网页", substring = true).performScrollTo().assertIsDisplayed().performClick()
        compose.onNodeWithText("web_search").assertDoesNotExist()
        compose.onNodeWithText("查询：测试结果", substring = true).assertIsDisplayed()
        compose.onNodeWithText("完整工具结果", substring = true).assertIsDisplayed()
        compose.onNodeWithText("暂时不能预览的结构化结果", substring = true).performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("future_format", substring = true).assertDoesNotExist()
        compose.waitUntil(15_000) { requests.any { it.requestUrl?.encodedPath?.endsWith("/files/html-artifact/raw") == true } }
        compose.onNodeWithTag("socrates-rich-result").performScrollTo().assertIsDisplayed()
        compose.waitUntil(15_000) { compose.onAllNodesWithContentDescription("复制回复").fetchSemanticsNodes().isNotEmpty() }
        capture("chat-tool-card")
        compose.waitUntil(15_000) { requests.any { it.method == "GET" && it.requestUrl?.encodedPath?.contains("/sessions/") == true } }
        compose.waitUntil(5_000) { requests.count { it.method == "POST" && it.requestUrl?.encodedPath?.endsWith("/sessions") == true } == 1 }
        val chat = requests.single { it.requestUrl?.encodedPath?.endsWith("/chat/stream") == true }
        assertEquals("Bearer ui-test-access", chat.getHeader("Authorization"))
        val body = JSONObject(chat.body.clone().readUtf8())
        val wireUser = body.getJSONArray("messages").getJSONObject(0)
        assertEquals("你好，帮我解释一下光合作用", wireUser.getString("content"))
        assertTrue(wireUser.getString("clientId").isNotBlank())
        val clientTurn = body.getJSONObject("clientTurn")
        assertTrue(clientTurn.getString("id").isNotBlank())
        assertEquals(wireUser.getString("clientId"), clientTurn.getString("userClientId"))
        assertTrue(clientTurn.getString("assistantClientId").isNotBlank())
        assertEquals("你好，帮我解释一下光合作用", clientTurn.getJSONObject("input").getString("text"))
        assertTrue(body.getString("sessionId").isNotBlank())
        assertEquals(1, requests.count { it.method == "POST" && it.requestUrl?.encodedPath?.endsWith("/sessions") == true })
        compose.onNodeWithContentDescription("对话菜单").performClick()
        capture("chat-session-menu")
        listOf("分享会话链接", "分享聊天文本", "添加到主屏幕", "归档", "删除").forEach {
            compose.waitUntil(5_000) { compose.onAllNodesWithText(it).fetchSemanticsNodes().isNotEmpty() }
            compose.onNodeWithText(it).assertExists()
        }
    }

    @Test fun droppedLiveSocketRecoversDurableTurnSnapshot() {
        streamMode = "recover"
        compose.waitUntil(15_000) { compose.onAllNodesWithContentDescription("消息输入框").fetchSemanticsNodes().isNotEmpty() }
        compose.waitUntil(15_000) { requests.any { it.requestUrl?.encodedPath?.endsWith("/sessions") == true && it.method == "GET" } }
        val editor = compose.onNodeWithContentDescription("消息输入框")
        editor.performClick()
        editor.performTextInput("测试断线恢复")
        compose.waitUntil(15_000) { compose.onAllNodesWithContentDescription("发送消息").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithContentDescription("发送消息").performClick()
        closeKeyboard()
        compose.waitUntil(20_000) {
            compose.onAllNodesWithText("这是恢复后的完整回复", substring = true).fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithText("这是恢复后的完整回复", substring = true).assertIsDisplayed()
        compose.onNodeWithText("回复连接提前断开", substring = true).assertDoesNotExist()
        compose.onNodeWithText("检索网页", substring = true).performScrollTo().assertIsDisplayed().performClick()
        compose.onNodeWithText("查询：恢复查询", substring = true).assertExists()
        compose.onNodeWithText("\"query\": \"恢复查询\"", substring = true).assertDoesNotExist()
        compose.onNodeWithText("恢复工具结果", substring = true).performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("思考了 1s", substring = true).performScrollTo().assertIsDisplayed().performClick()
        compose.onNodeWithText("恢复摘要", substring = true).performScrollTo().assertIsDisplayed()
        compose.waitUntil(15_000) {
            requests.any { it.method == "GET" && it.requestUrl?.encodedPath?.endsWith("/chat-turns/turn-fixture") == true }
        }
        compose.waitUntil(15_000) { requests.count { it.method == "POST" && it.requestUrl?.encodedPath?.endsWith("/sessions") == true } >= 2 }
        val saved = requests.last { it.method == "POST" && it.requestUrl?.encodedPath?.endsWith("/sessions") == true }
        val savedAssistant = JSONObject(saved.body.clone().readUtf8()).getJSONArray("messages").getJSONObject(1)
        assertEquals("这是恢复后的完整回复", savedAssistant.getString("content"))
    }

    private fun closeKeyboard() {
        activity.runOnUiThread {
            activity.window.decorView.clearFocus()
            val input = activity.getSystemService(Context.INPUT_METHOD_SERVICE) as android.view.inputmethod.InputMethodManager
            input.hideSoftInputFromWindow(activity.window.decorView.windowToken, 0)
        }
        compose.waitForIdle()
    }

    private fun capture(name: String) {
        closeKeyboard()
        val bitmap = requireNotNull(androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().uiAutomation.takeScreenshot())
        val directory = java.io.File(activity.filesDir, "ui-evidence").apply { mkdirs() }
        java.io.File(directory, "$name.png").outputStream().use { bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
        bitmap.recycle()
    }
}
