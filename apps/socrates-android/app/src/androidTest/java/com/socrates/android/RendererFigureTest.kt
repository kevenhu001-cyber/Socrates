package com.socrates.android

import android.view.View
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.WebChromeClient
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import com.socrates.android.ui.RichResultView
import org.json.JSONObject
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

class RendererFigureTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private fun findWebView(view: View): WebView? {
        if (view is WebView) return view
        if (view is ViewGroup) {
            for (index in 0 until view.childCount) {
                findWebView(view.getChildAt(index))?.let { return it }
            }
        }
        return null
    }

    @Test fun simpleSvgFigureReportsReadyWithoutError() {
        val payload = JSONObject()
            .put("kind", "figure")
            .put("language", "svg")
            .put("source", "<svg viewBox=\"0 0 100 60\" xmlns=\"http://www.w3.org/2000/svg\"><rect width=\"100\" height=\"60\" fill=\"#eef\"/><circle cx=\"50\" cy=\"30\" r=\"20\" fill=\"#3a83f7\"/></svg>")
        compose.setContent { MaterialTheme { RichResultView(payload, "svg") } }
        compose.waitForIdle()
        val webView = findWebView(compose.activity.window.decorView)
        assertNotNull(webView)
        webView!!
        val console = java.lang.StringBuilder()
        compose.runOnUiThread {
            webView.webChromeClient = object : WebChromeClient() {
                override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                    synchronized(console) { console.append(message.message()).append('|') }
                    return false
                }
            }
        }
        compose.waitUntil(4_000) { webView.height > 0 }
        val initialHeight = webView.height
        val compact = runCatching { compose.waitUntil(10_000) { webView.height < initialHeight * 9 / 10 } }.isSuccess
        if (!compact) {
            val latch = java.util.concurrent.CountDownLatch(1)
            val dom = java.util.concurrent.atomic.AtomicReference<String>()
            compose.runOnUiThread {
                webView.evaluateJavascript("document.documentElement.outerHTML") { value -> dom.set(value); latch.countDown() }
            }
            latch.await(2, java.util.concurrent.TimeUnit.SECONDS)
            throw AssertionError("svg did not become compact; initial=$initialHeight final=${webView.height}; console=" + synchronized(console) { console.toString() }.take(1200) + "; dom=" + dom.get()?.take(1800))
        }
        assertTrue("expected compact measured SVG height, initial=$initialHeight final=${webView.height}", webView.height < initialHeight * 9 / 10)
        compose.onNodeWithText("这个可视化无法渲染。").assertDoesNotExist()
    }
    @Test fun visualizationPayloadUpdatesInPlaceWithoutReloadingTheRenderer() {
        val value = mutableStateOf(1.0)
        fun payload(): JSONObject {
            val series = org.json.JSONArray().put(JSONObject().put("name", "值").put("data", org.json.JSONArray().put(value.value)))
            val spec = JSONObject()
                .put("version", 1)
                .put("template", "bar")
                .put("title", "动态图表")
                .put("payload", JSONObject().put("categories", org.json.JSONArray().put("A")).put("series", series))
            return JSONObject().put("kind", "visualization").put("spec", spec)
        }
        compose.setContent { MaterialTheme { RichResultView(payload(), "bar") } }
        compose.waitForIdle()
        val webView = findWebView(compose.activity.window.decorView)!!
        compose.waitUntil(10_000) {
            evaluateJavascript(webView, "typeof window.SocratesAndroidUpdatePayload")?.contains("function") == true
        }
        evaluateJavascript(webView, """
            window.updateResult = 'pending';
            window.androidReloadMarker = 'alive';
            (function(){
              var card = document.querySelector('.visualization-card');
              var original = card && card._visualizationUpdate;
              if (original) card._visualizationUpdate = function(next) {
                window.updateResult = original.call(card, next);
                return window.updateResult;
              };
            })();
            'installed'
        """.trimIndent())
        compose.runOnIdle { value.value = 3.0 }
        compose.waitUntil(10_000) {
            evaluateJavascript(webView, "String(window.updateResult)")?.contains("true") == true
        }
        val marker = evaluateJavascript(webView, "String(window.androidReloadMarker)")
        assertTrue(marker?.contains("alive") == true)
        compose.onNodeWithText("这个可视化无法渲染。").assertDoesNotExist()
    }

    private fun evaluateJavascript(webView: WebView, script: String): String? {
        val latch = java.util.concurrent.CountDownLatch(1)
        val result = java.util.concurrent.atomic.AtomicReference<String?>()
        compose.runOnUiThread { webView.evaluateJavascript(script) { value -> result.set(value); latch.countDown() } }
        latch.await(3, java.util.concurrent.TimeUnit.SECONDS)
        return result.get()
    }

    @Test fun streamedSvgUpdatesInPlaceAndRemeasures() {
        val source = mutableStateOf("<svg viewBox=\"0 0 100 20\" xmlns=\"http://www.w3.org/2000/svg\"><rect width=\"100\" height=\"20\" fill=\"#eef\"/>")
        compose.setContent {
            MaterialTheme {
                RichResultView(JSONObject().put("kind", "figure").put("language", "svg").put("source", source.value), "svg")
            }
        }
        compose.waitForIdle()
        val webView = findWebView(compose.activity.window.decorView)!!
        compose.waitUntil(4_000) { webView.height > 0 }
        val fallbackHeight = webView.height
        compose.waitUntil(10_000) { webView.height < fallbackHeight * 9 / 10 }
        val progressiveHeight = webView.height
        compose.runOnIdle {
            source.value = "<svg viewBox=\"0 0 100 100\" xmlns=\"http://www.w3.org/2000/svg\"><rect width=\"100\" height=\"100\" fill=\"#eef\"/><circle cx=\"50\" cy=\"50\" r=\"36\" fill=\"#3a83f7\"/></svg>"
        }
        compose.waitUntil(10_000) { kotlin.math.abs(webView.height - progressiveHeight) > 48 }
        compose.onNodeWithText("这个可视化无法渲染。").assertDoesNotExist()
    }

}
