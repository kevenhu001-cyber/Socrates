package com.socrates.android

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.unit.dp
import com.socrates.android.data.ChatMessage
import com.socrates.android.data.ChatSession
import com.socrates.android.ui.*
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

/** Real Compose measurement and touch; no accounts, network, TTS playback, or generated replies. */
class TranscriptFollowUiTest {
    @get:Rule val compose = createComposeRule()

    @Test fun userMessageActionsIncludeDelete() {
        var deleted = ""
        compose.setContent {
            val context = LocalContext.current
            val speech = remember { SpeechPlayback(context) {} }
            DisposableEffect(speech) { onDispose { speech.dispose() } }
            SocratesTheme {
                Box(Modifier.width(340.dp).height(440.dp)) {
                    Transcript(
                        ChatUiState(
                            current = ChatSession("local"),
                            messages = listOf(ChatMessage(id = "user-1", role = "user", content = "删除这条消息")),
                        ),
                        speech = speech,
                        onMessageAction = { action, message -> if (action == "delete") deleted = message.id },
                    )
                }
            }
        }
        compose.onNodeWithText("删除这条消息").performClick()
        compose.onNodeWithText("删除消息").performClick()
        compose.runOnIdle { assertEquals("user-1", deleted) }
    }

    @Test fun toolOnlyAssistantReplyKeepsDeleteAction() {
        var deleted = ""
        val wire = org.json.JSONObject().put("toolCalls", org.json.JSONArray().put(
            org.json.JSONObject().put("id", "tool-1").put("name", "web_search").put("input", org.json.JSONObject())
        ))
        compose.setContent {
            val context = LocalContext.current
            val speech = remember { SpeechPlayback(context) {} }
            DisposableEffect(speech) { onDispose { speech.dispose() } }
            SocratesTheme {
                Box(Modifier.width(340.dp).height(440.dp)) {
                    Transcript(
                        ChatUiState(
                            current = ChatSession("local"),
                            messages = listOf(ChatMessage(id = "assistant-1", role = "assistant", content = "", wire = wire)),
                        ),
                        speech = speech,
                        onMessageAction = { action, message -> if (action == "delete") deleted = message.id },
                    )
                }
            }
        }
        compose.onNodeWithContentDescription("消息操作").performClick()
        compose.onNodeWithText("删除消息").performClick()
        compose.runOnIdle { assertEquals("assistant-1", deleted) }
    }

    @Test fun historicalAssistantRegenerationIsLabeledAsNewChat() {
        compose.setContent {
            val context = LocalContext.current
            val speech = remember { SpeechPlayback(context) {} }
            DisposableEffect(speech) { onDispose { speech.dispose() } }
            SocratesTheme {
                Box(Modifier.width(340.dp).height(520.dp)) {
                    Transcript(
                        ChatUiState(
                            current = ChatSession("local", persisted = true),
                            messages = listOf(
                                ChatMessage(id = "u1", role = "user", content = "第一问"),
                                ChatMessage(id = "a1", role = "assistant", content = "第一答"),
                                ChatMessage(id = "u2", role = "user", content = "第二问"),
                                ChatMessage(id = "a2", role = "assistant", content = "第二答"),
                            ),
                        ),
                        speech = speech,
                    )
                }
            }
        }
        compose.onAllNodesWithContentDescription("消息操作")[0].performClick()
        compose.onNodeWithText("在新对话中重新生成").assertIsDisplayed()
    }

    @Test fun incognitoHistoricalAssistantCannotRegenerate() {
        compose.setContent {
            val context = LocalContext.current
            val speech = remember { SpeechPlayback(context) {} }
            DisposableEffect(speech) { onDispose { speech.dispose() } }
            SocratesTheme {
                Box(Modifier.width(340.dp).height(520.dp)) {
                    Transcript(
                        ChatUiState(
                            current = ChatSession("local"), incognito = true,
                            messages = listOf(
                                ChatMessage(id = "u1", role = "user", content = "第一问"),
                                ChatMessage(id = "a1", role = "assistant", content = "第一答"),
                                ChatMessage(id = "u2", role = "user", content = "第二问"),
                                ChatMessage(id = "a2", role = "assistant", content = "第二答"),
                            ),
                        ),
                        speech = speech,
                    )
                }
            }
        }
        compose.onNodeWithContentDescription("有帮助").assertDoesNotExist()
        compose.onNodeWithContentDescription("没有帮助").assertDoesNotExist()
        compose.onAllNodesWithContentDescription("消息操作")[0].performClick()
        compose.onNodeWithText("重新生成").assertDoesNotExist()
        compose.onNodeWithText("在新对话中重新生成").assertDoesNotExist()
        compose.onNodeWithText("从此处创建分支").assertDoesNotExist()
    }

    @Test fun transientTurnJumperAppearsAfterReadingScrollAndJumpsToTheFirstTurn() {
        val history = (1..12).flatMap {
            listOf(
                ChatMessage(id = "u$it", role = "user", content = "第 $it 问"),
                ChatMessage(id = "a$it", role = "assistant", content = "第 $it 答\n" + "用于形成可滚动高度的正文。".repeat(8)),
            )
        }
        compose.setContent {
            val context = LocalContext.current
            val speech = remember { SpeechPlayback(context) {} }
            DisposableEffect(speech) { onDispose { speech.dispose() } }
            SocratesTheme {
                Box(Modifier.width(340.dp).height(440.dp)) {
                    Transcript(ChatUiState(current = ChatSession("local"), messages = history), speech = speech)
                }
            }
        }
        val list = compose.onNodeWithTag("chat-transcript")
        fun position() = list.fetchSemanticsNode().config[SemanticsProperties.VerticalScrollAxisRange].value()
        compose.onNodeWithTag("chat-transcript-end").assertIsDisplayed()
        list.performTouchInput { swipeDown(durationMillis = 480) }
        compose.onNodeWithContentDescription("跳转到第一条消息").assertIsDisplayed()
        compose.onNodeWithContentDescription("上一条我的消息").assertIsDisplayed()
        compose.onNodeWithContentDescription("下一条我的消息").assertIsDisplayed()
        compose.onNodeWithContentDescription("跳转到第一条消息").performClick()
        compose.waitForIdle()
        assertEquals(0f, position(), .001f)
    }

    @Test fun readingSurvivesStreamGrowthAndViewportShrinkThenCanRejoin() {
        val history = (1..24).map { ChatMessage(id = "h$it", role = "user", content = "之前的消息 $it") }
        val body = mutableStateOf("正在回答")
        val height = mutableStateOf(440.dp)
        compose.setContent {
            val context = LocalContext.current
            val speech = remember { SpeechPlayback(context) {} }
            DisposableEffect(speech) { onDispose { speech.dispose() } }
            SocratesTheme {
                Box(Modifier.width(340.dp).height(height.value)) {
                    Transcript(ChatUiState(current = ChatSession("local"), streaming = true,
                        messages = history + ChatMessage(id = "reply", role = "assistant", content = body.value)), speech = speech)
                }
            }
        }
        val list = compose.onNodeWithTag("chat-transcript")
        fun position() = list.fetchSemanticsNode().config[SemanticsProperties.VerticalScrollAxisRange].value()
        compose.onNodeWithTag("chat-transcript-end").assertIsDisplayed()
        list.performTouchInput { swipeDown(durationMillis = 480) }
        compose.onNodeWithContentDescription("滚动到底部").assertIsDisplayed()
        val reading = position()
        compose.runOnIdle {
            body.value += "\n这是逐段增长的测试回复。".repeat(40)
            height.value = 300.dp
        }
        compose.waitForIdle()
        assertEquals("保留所读位置", reading, position(), .001f)
        compose.onNodeWithContentDescription("滚动到底部").performClick()
        compose.onNodeWithTag("chat-transcript-end").assertIsDisplayed()
        compose.runOnIdle { body.value += "\n再追加几段文字。".repeat(8) }
        compose.onNodeWithTag("chat-transcript-end").assertIsDisplayed()
    }
}
