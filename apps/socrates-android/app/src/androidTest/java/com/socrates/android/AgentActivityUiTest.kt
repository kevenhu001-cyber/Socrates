package com.socrates.android

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.socrates.android.ui.SocratesTheme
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

        compose.onNodeWithText("正在搜索 2 个网站").assertIsDisplayed()
        compose.onNodeWithText("example.com").assertIsDisplayed()
        compose.onNodeWithText("搜索 Socrates Android").assertDoesNotExist()
        compose.onNodeWithText("正在搜索 2 个网站").performClick()
        compose.onNodeWithText("搜索 Socrates Android").assertIsDisplayed()
        compose.onNodeWithText("搜索 agent UI").assertIsDisplayed()
        compose.onNodeWithText("Example").assertIsDisplayed()
        compose.onNodeWithText("匹配：Socrates Android agent 设计").assertIsDisplayed()
        compose.onNodeWithText("检索网页 · Socrates Android").assertDoesNotExist()
    }

    @Test fun completionReplacesRunningLabelWithoutResettingExpandedActivity() {
        fun call(status: String) = JSONObject()
            .put("id", "search-1").put("name", "web_search").put("status", status)
            .put("input", JSONObject().put("query", "native motion"))
        val activity = mutableStateOf(listOf(call("running")))
        show { WebActivityRunCard("search", activity.value) }

        compose.onNodeWithText("正在搜索 1 个网站").assertIsDisplayed()
        compose.onNodeWithText("正在搜索 1 个网站").performClick()
        compose.onNodeWithText("搜索 native motion").assertIsDisplayed()

        compose.runOnIdle { activity.value = listOf(call("completed")) }
        compose.onNodeWithText("正在搜索 1 个网站").assertDoesNotExist()
        compose.onNodeWithText("已搜索 1 个网站").assertIsDisplayed()
        compose.onNodeWithText("搜索 native motion").assertIsDisplayed()
    }
}
