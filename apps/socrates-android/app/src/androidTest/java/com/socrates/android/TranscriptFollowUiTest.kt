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
        compose.onNodeWithContentDescription("删除消息").performClick()
        compose.runOnIdle { assertEquals("user-1", deleted) }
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
