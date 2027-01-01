package com.socrates.android

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.socrates.android.ui.SocratesTheme
import com.socrates.android.ui.ToolActivityCard
import com.socrates.android.ui.WebActivityRunCard
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Rule
import org.junit.Test

/** Compiled source regressions; not device validation until explicitly executed. */
class AgentActivityUiTest {
    @get:Rule val compose = createComposeRule()

    private fun show(content: @Composable () -> Unit) {
        compose.setContent { SocratesTheme { Column(Modifier.verticalScroll(rememberScrollState())) { content() } } }
    }

    @Test fun groupedSearchRunShowsAggregatedStatusSourcesAndExpandableCalls() {
        val first = JSONObject()
            .put("id", "s1").put("name", "web_search").put("status", "completed")
            .put("input", JSONObject().put("query", "Socrates Android"))
            .put("results", JSONArray().put(JSONObject().put("title", "Example").put("url", "https://example.com/a")))
            .put("output", "匹配：Socrates Android agent 设计")
        val second = JSONObject()
            .put("id", "s2").put("name", "arxiv_search").put("status", "running")
            .put("input", JSONObject().put("query", "agent UI"))
        show { WebActivityRunCard("search", listOf(first, second), baseUrl = "https://app.topodrive.top/api/v2") }

        compose.onNodeWithText("正在搜索 · 2 次").assertIsDisplayed()
        compose.onNodeWithText("example.com").assertIsDisplayed()
        compose.onNodeWithText("搜索 Socrates Android").assertDoesNotExist()
        compose.onNodeWithText("正在搜索 · 2 次").performClick()
        compose.onNodeWithText("搜索 Socrates Android").assertIsDisplayed()
        compose.onNodeWithText("搜索 agent UI").assertIsDisplayed()
        compose.onNodeWithText("Example").assertIsDisplayed()
        compose.onNodeWithText("匹配：Socrates Android agent 设计").assertIsDisplayed()
        compose.onNodeWithText("检索网页 · Socrates Android").assertDoesNotExist()
    }

    @Test fun completionReplacesRunningLabelWithoutResettingExpandedActivity() {
        fun call(id: Int, status: String, query: String) = JSONObject()
            .put("id", "search-$id").put("name", "web_search").put("status", status)
            .put("input", JSONObject().put("query", query))
        val first = call(1, "completed", "native motion")
        val second = call(2, "running", "native scroll")
        val third = call(3, "running", "native rendering")
        val activity = mutableStateOf(listOf(first))
        show {
            // The production turn's stable first-call key holds this same
            // disclosure state as the first search becomes a grouped run.
            val expansion = remember { mutableStateOf<Boolean?>(null) }
            val calls = activity.value
            if (calls.size == 1) ToolActivityCard(calls.first(), expansion = expansion)
            else WebActivityRunCard("search", calls, expansion = expansion)
        }

        compose.onNodeWithText("检索网页 · native motion").performClick()
        compose.onNodeWithText("输入").assertIsDisplayed()

        compose.runOnIdle { activity.value = listOf(first, second) }
        compose.onNodeWithText("正在搜索 · 2 次").assertIsDisplayed()
        compose.onNodeWithText("搜索 native motion").assertIsDisplayed()
        compose.onNodeWithText("搜索 native scroll").assertIsDisplayed()

        compose.runOnIdle { activity.value = listOf(first, second, third) }
        compose.onNodeWithText("正在搜索 · 3 次").assertIsDisplayed()
        compose.onNodeWithText("搜索 native rendering").assertIsDisplayed()

        compose.runOnIdle { activity.value = listOf(first, call(2, "completed", "native scroll"), call(3, "completed", "native rendering")) }
        compose.onNodeWithText("正在搜索 · 3 次").assertDoesNotExist()
        compose.onNodeWithText("已搜索 · 3 次").assertIsDisplayed()
        compose.onNodeWithText("搜索 native motion").assertIsDisplayed()
        compose.onNodeWithText("搜索 native rendering").assertIsDisplayed()
    }
}
