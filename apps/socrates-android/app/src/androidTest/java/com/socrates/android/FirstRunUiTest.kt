package com.socrates.android

import android.content.res.Configuration
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import com.socrates.android.ui.FIRST_RUN_SEEN
import java.io.File
import org.junit.Rule
import org.junit.Test

/** Actual launch route; exercises the optional local guide without network or account writes. */
class FirstRunUiTest {
    @get:Rule val compose = createEmptyComposeRule()

    @Test fun optionalGuideLeadsToNativeLoginAndDoesNotRepeat() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val preferences = context.getSharedPreferences("socrates_native_settings", 0)
        preferences.edit().remove(FIRST_RUN_SEEN).commit()
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            compose.onNodeWithTag("first-run-screen").assertIsDisplayed()
            compose.onNodeWithTag("first-run-skip").assertIsDisplayed()
            capture("welcome")
            compose.onNodeWithTag("first-run-primary").performClick()
            compose.onNodeWithText("让问题走得更远").assertIsDisplayed()
            compose.onNodeWithText("通过对话、资料与图解，把复杂的问题拆开。").assertIsDisplayed()
            capture("conversation")
            compose.onNodeWithTag("first-run-primary").performClick()
            compose.onNodeWithTag("first-run-choice-0").performClick()
            compose.onNodeWithText("答对了！真空中的光速与频率无关。").assertIsDisplayed()
            compose.onNodeWithText("用练习检验理解，让知识在每次学习中累积。").assertIsDisplayed()
            capture("learning")
            compose.onNodeWithTag("first-run-primary").performClick()
            compose.onNodeWithTag("native-login-email").assertIsDisplayed()
            compose.onNodeWithTag("native-login-password").assertIsDisplayed()
            capture("login")
            compose.onNodeWithTag("auth-close").performClick()
            compose.onNodeWithTag("chat-header").assertIsDisplayed()
            scenario.recreate()
            compose.onNodeWithTag("chat-header").assertIsDisplayed()
            compose.onNodeWithTag("first-run-screen").assertDoesNotExist()
        }
        preferences.edit().remove(FIRST_RUN_SEEN).commit()
        ActivityScenario.launch(MainActivity::class.java).use {
            compose.onNodeWithTag("first-run-secondary").performClick()
            compose.onNodeWithTag("native-login-email").assertIsDisplayed()
            compose.onNodeWithTag("auth-close").performClick()
            compose.onNodeWithTag("chat-header").assertIsDisplayed()
        }
        preferences.edit().remove(FIRST_RUN_SEEN).commit()
        ActivityScenario.launch(MainActivity::class.java).use {
            compose.onNodeWithTag("first-run-skip").performClick()
            compose.onNodeWithTag("chat-header").assertIsDisplayed()
        }
    }

    private fun capture(name: String) {
        compose.waitForIdle()
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        // Wait for the rendered surface rather than racing a Compose semantics update.
        // The frame capture on the displayed node forces PixelCopy after layout.
        compose.onNodeWithTag(if (name == "login") "auth-flow-viewport" else "first-run-screen")
            .captureToImage()
        android.os.SystemClock.sleep(500)
        instrumentation.waitForIdleSync()
        val context = instrumentation.targetContext
        val dark = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
        val folder = File(context.filesDir, "ui-evidence").apply { mkdirs() }
        requireNotNull(instrumentation.uiAutomation.takeScreenshot()).let { bitmap ->
            File(folder, "first-run-${if (dark) "dark" else "light"}-$name.png").outputStream().use {
                bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it)
            }
            bitmap.recycle()
        }
    }
}
