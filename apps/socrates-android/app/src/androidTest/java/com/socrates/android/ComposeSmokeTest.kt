package com.socrates.android

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ComposeSmokeTest {
    @get:Rule val composeRule = createAndroidComposeRule<MainActivity>()

    @Test fun launcherShowsTheComposeChatWithoutAnIntentExtra() {
        if (composeRule.onAllNodesWithTag("first-run-skip").fetchSemanticsNodes().isNotEmpty()) {
            composeRule.onNodeWithTag("first-run-skip").performClick()
        }
        composeRule.onNodeWithTag("chat-header").assertIsDisplayed()
    }
}
