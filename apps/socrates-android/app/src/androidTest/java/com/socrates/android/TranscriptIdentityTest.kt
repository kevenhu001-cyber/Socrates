package com.socrates.android

import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.socrates.android.data.ChatMessage
import com.socrates.android.data.ChatWire
import com.socrates.android.data.ChatSession
import com.socrates.android.ui.AndroidWidgetContext
import com.socrates.android.ui.ChatUiState
import com.socrates.android.ui.SpeechPlayback
import com.socrates.android.ui.Transcript
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

class TranscriptIdentityTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()
    private var speech: SpeechPlayback? = null

    private fun assistantWire(id: String): JSONObject {
        val nodes = JSONArray()
            .put(JSONObject().put("id", "root").put("type", "panel").put("title", "实验"))
            .put(JSONObject().put("id", "choice").put("type", "choice").put("parent", "root").put("label", "难度").put("bind", "difficulty")
                .put("value", "standard")
                .put("options", JSONArray()
                    .put(JSONObject().put("value", "standard").put("label", "标准"))
                    .put(JSONObject().put("value", "advanced").put("label", "高级"))))
        return JSONObject()
            .put("id", id)
            .put("clientId", "client-1")
            .put("role", "assistant")
            .put("rawText", "")
            .put("content", "")
            .put("toolCalls", JSONArray().put(JSONObject()
                .put("id", "call-1")
                .put("name", "render_intelligent_ui")
                .put("input", JSONObject().put("nodes", nodes))))
    }

    @Test fun canonicalAdoptionPreservesWidgetStateWhenRenderIdStaysStable() {
        AndroidWidgetContext.clear()
        val message = mutableStateOf(ChatWire.hydrateMessage(assistantWire("client-1")))
        val ui = mutableStateOf(ChatUiState(current = ChatSession(id = "session-a"), messages = listOf(message.value)))
        compose.setContent {
            speech = speech ?: SpeechPlayback(compose.activity) {}
            MaterialTheme { Transcript(ui.value, speech = speech!!) }
        }
        try {
            compose.waitUntil(10_000) {
                compose.onAllNodesWithText("生成交互内容", substring = true).fetchSemanticsNodes().isNotEmpty()
            }
            compose.onNodeWithText("生成交互内容", substring = true).performClick()
            compose.waitUntil(10_000) {
                compose.onAllNodesWithText("高级").fetchSemanticsNodes().isNotEmpty()
            }
            compose.onNodeWithText("高级").performClick()
            compose.waitUntil(10_000) { AndroidWidgetContext.instruction().contains("难度: 高级") }

            val canonical: ChatMessage = ChatWire.hydrateMessage(assistantWire("server-row-1"))
            compose.runOnIdle {
                message.value = canonical
                ui.value = ui.value.copy(messages = listOf(canonical))
            }

            compose.waitUntil(10_000) {
                compose.onAllNodesWithText("高级").fetchSemanticsNodes().isNotEmpty()
            }
            compose.waitForIdle()
            assertTrue(AndroidWidgetContext.instruction().contains("难度: 高级"))
        } finally {
            AndroidWidgetContext.clear()
        }
    }


    @Test fun switchingSessionsDoesNotCarryWidgetStateAcrossCopiedClientIds() {
        AndroidWidgetContext.clear()
        val sourceMessage = ChatWire.hydrateMessage(assistantWire("source-row-1"))
        val branchMessage = ChatWire.hydrateMessage(assistantWire("branch-row-1"))
        val ui = mutableStateOf(ChatUiState(
            current = ChatSession(id = "source-session"),
            messages = listOf(sourceMessage),
        ))
        compose.setContent {
            speech = speech ?: SpeechPlayback(compose.activity) {}
            MaterialTheme { Transcript(ui.value, speech = speech!!) }
        }
        try {
            compose.waitUntil(10_000) {
                compose.onAllNodesWithText("生成交互内容", substring = true).fetchSemanticsNodes().isNotEmpty()
            }
            compose.onNodeWithText("生成交互内容", substring = true).performClick()
            compose.waitUntil(10_000) {
                compose.onAllNodesWithText("高级").fetchSemanticsNodes().isNotEmpty()
            }
            compose.onNodeWithText("高级").performClick()
            compose.waitUntil(10_000) { AndroidWidgetContext.instruction().contains("难度: 高级") }

            compose.runOnIdle {
                ui.value = ChatUiState(current = ChatSession(id = "branch-session"), messages = listOf(branchMessage))
            }

            compose.waitUntil(10_000) {
                compose.onAllNodesWithText("生成交互内容", substring = true).fetchSemanticsNodes().isNotEmpty()
            }
            compose.waitForIdle()
            org.junit.Assert.assertEquals(0, compose.onAllNodesWithText("高级").fetchSemanticsNodes().size)
            compose.waitUntil(10_000) { AndroidWidgetContext.instruction().isEmpty() }
        } finally {
            AndroidWidgetContext.clear()
        }
    }

    @After fun tearDown() {
        speech?.dispose()
        speech = null
    }
}
