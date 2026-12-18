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
import com.socrates.android.ui.AndroidWidgetContext
import com.socrates.android.ui.IntelligentUiDocument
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


    @Test fun visualizationWithoutAnUpdaterFallsBackToFreshRenderForLaterPayloads() {
        val barMode = mutableStateOf(false)
        fun payload(): JSONObject {
            val spec = if (!barMode.value) {
                JSONObject().put("version", 1).put("template", "whiteboard").put("title", "白板")
            } else {
                val series = org.json.JSONArray().put(JSONObject().put("name", "值").put("data", org.json.JSONArray().put(1)))
                JSONObject()
                    .put("version", 1)
                    .put("template", "bar")
                    .put("title", "动态图表")
                    .put("payload", JSONObject().put("categories", org.json.JSONArray().put("A")).put("series", series))
            }
            return JSONObject().put("kind", "visualization").put("spec", spec)
        }
        compose.setContent { MaterialTheme { RichResultView(payload(), "visualization") } }
        compose.waitForIdle()
        val webView = findWebView(compose.activity.window.decorView)!!
        compose.waitUntil(10_000) {
            evaluateJavascript(webView, "document.body.innerText.includes('whiteboard')")?.contains("true") == true
        }
        evaluateJavascript(webView, "window.fallbackMarker = 'alive'; 'installed'")

        compose.runOnIdle { barMode.value = true }

        compose.waitUntil(10_000) {
            evaluateJavascript(webView, "typeof window.SocratesAndroidUpdatePayload")?.contains("function") == true
        }
        val marker = evaluateJavascript(webView, "String(window.fallbackMarker)")
        assertTrue("fallback renderer was reused instead of reloaded; marker=$marker", marker?.contains("alive") != true)
        compose.onNodeWithText("这个可视化无法渲染。").assertDoesNotExist()
    }

    @Test fun expandingAnIntelligentVisualizationKeepsTheSameRendererAlive() {
        val chartPayload = JSONObject()
            .put("categories", org.json.JSONArray().put("A"))
            .put("series", org.json.JSONArray().put(JSONObject().put("name", "值").put("data", org.json.JSONArray().put(1))))
        val chart = JSONObject()
            .put("id", "chart")
            .put("type", "visualization")
            .put("parent", "root")
            .put("title", "动态图表")
            .put("template", "bar")
            .put("payload", chartPayload)
        val document = JSONObject().put("version", 1).put("nodes", org.json.JSONArray()
            .put(JSONObject().put("id", "root").put("type", "panel").put("title", "动态面板"))
            .put(chart))
        compose.setContent { MaterialTheme { IntelligentUiDocument(document) } }
        compose.waitForIdle()
        val webView = findWebView(compose.activity.window.decorView)!!
        compose.waitUntil(10_000) {
            evaluateJavascript(webView, "typeof window.SocratesAndroidUpdatePayload")?.contains("function") == true
        }
        compose.waitUntil(5_000) {
            compose.onAllNodesWithText("正在渲染", substring = true).fetchSemanticsNodes().isEmpty()
        }
        fun stageHeight() = evaluateJavascript(webView, "String(document.querySelector('.visualization-stage')?.getBoundingClientRect().height || 0)")
            ?.replace("\"", "")?.toFloatOrNull() ?: 0f
        val inlineStageHeight = stageHeight()
        evaluateJavascript(webView, "window.androidExpandMarker = 'alive'; 'installed'")
        compose.onNodeWithContentDescription("展开动态图表").performClick()
        compose.waitUntil(5_000) { compose.onAllNodesWithContentDescription("关闭动态图表").fetchSemanticsNodes().isNotEmpty() }
        compose.waitUntil(5_000) { stageHeight() > inlineStageHeight + 100f }
        val expandedMarker = evaluateJavascript(webView, "String(window.androidExpandMarker)")
        assertTrue("renderer was recreated instead of moved; marker=$expandedMarker", expandedMarker?.contains("alive") == true)
        compose.onNodeWithContentDescription("关闭动态图表").performClick()
        compose.waitUntil(5_000) { compose.onAllNodesWithContentDescription("展开动态图表").fetchSemanticsNodes().isNotEmpty() }
        compose.waitUntil(5_000) { stageHeight() < inlineStageHeight + 100f }
        val restoredMarker = evaluateJavascript(webView, "String(window.androidExpandMarker)")
        assertTrue("renderer did not move back inline; marker=$restoredMarker", restoredMarker?.contains("alive") == true)
    }


    @Test fun switchingTabsWithDifferentChartsReplacesTheHostedRenderer() {
        fun chart(id: String, tab: String, title: String): JSONObject {
            val payload = JSONObject()
                .put("categories", org.json.JSONArray().put("A"))
                .put("series", org.json.JSONArray().put(JSONObject().put("name", "值").put("data", org.json.JSONArray().put(1))))
            return JSONObject()
                .put("id", id)
                .put("type", "visualization")
                .put("parent", "tabs")
                .put("tab", tab)
                .put("title", title)
                .put("template", "bar")
                .put("payload", payload)
        }
        val document = JSONObject().put("version", 1).put("nodes", org.json.JSONArray()
            .put(JSONObject().put("id", "root").put("type", "panel").put("title", "图表选项"))
            .put(JSONObject().put("id", "tabs").put("type", "tabs").put("parent", "root").put("tabs", org.json.JSONArray()
                .put(JSONObject().put("id", "first").put("label", "第一图"))
                .put(JSONObject().put("id", "second").put("label", "第二图"))))
            .put(chart("first-chart", "first", "第一幅图"))
            .put(chart("second-chart", "second", "第二幅图")))
        compose.setContent { MaterialTheme { IntelligentUiDocument(document) } }
        compose.waitForIdle()
        val firstWebView = findWebView(compose.activity.window.decorView)!!
        compose.waitUntil(10_000) {
            evaluateJavascript(firstWebView, "document.body.innerText.includes('第一幅图')")?.contains("true") == true
        }
        evaluateJavascript(firstWebView, "window.firstChartMarker = 'alive'; 'installed'")

        compose.onNodeWithText("第二图").performClick()

        compose.waitUntil(10_000) {
            val current = findWebView(compose.activity.window.decorView)
            current != null && current !== firstWebView &&
                evaluateJavascript(current, "document.body.innerText.includes('第二幅图')")?.contains("true") == true
        }
        val current = findWebView(compose.activity.window.decorView)!!
        val marker = evaluateJavascript(current, "String(window.firstChartMarker)")
        assertTrue("tab switch reused the first chart WebView; marker=$marker", marker?.contains("alive") != true)
        compose.onNodeWithText("这个可视化无法渲染。").assertDoesNotExist()
    }

    @Test fun tallMermaidFlowchartSizesItsStageToTheIntrinsicSvg() {
        val nodes = org.json.JSONArray()
        val edges = org.json.JSONArray()
        for (index in 1..10) {
            nodes.put(JSONObject().put("id", "n$index").put("label", if (index == 10) "最终节点" else "步骤 $index"))
            if (index > 1) edges.put(JSONObject().put("from", "n${index - 1}").put("to", "n$index"))
        }
        val spec = JSONObject()
            .put("version", 1)
            .put("template", "flowchart")
            .put("title", "高流程图")
            .put("payload", JSONObject().put("nodes", nodes).put("edges", edges))
        compose.setContent { MaterialTheme { RichResultView(JSONObject().put("kind", "visualization").put("spec", spec), "flowchart") } }
        compose.waitForIdle()
        val webView = findWebView(compose.activity.window.decorView)!!
        compose.waitUntil(12_000) {
            evaluateJavascript(webView, "document.body.innerText.includes('最终节点')")?.contains("true") == true
        }
        compose.waitUntil(4_000) {
            evaluateJavascript(webView, "document.querySelector('.visualization-stage')?.dataset.contentSized")?.contains("true") == true
        }
        val geometry = evaluateJavascript(webView, """
            (function(){
              var stage=document.querySelector('.visualization-stage');
              var svg=stage && stage.querySelector('svg');
              if(!stage||!svg)return 'missing';
              var texts=Array.prototype.slice.call(svg.querySelectorAll('text'));
              var last=texts.find(function(t){return t.textContent.indexOf('最终节点')>=0});
              if(!last)return 'missing-last';
              var sr=stage.getBoundingClientRect();
              var lr=last.getBoundingClientRect();
              return JSON.stringify({stage:sr.height,svg:svg.getBoundingClientRect().height,visible:lr.bottom<=sr.bottom+1&&lr.top>=sr.top-1});
            })();
        """.trimIndent()).orEmpty()
        assertTrue("unexpected mermaid geometry: $geometry", geometry.contains("\\\"visible\\\":true"))
        val stageHeight = evaluateJavascript(webView, "String(document.querySelector('.visualization-stage')?.getBoundingClientRect().height || 0)")
            ?.replace("\"", "")?.toFloatOrNull() ?: 0f
        assertTrue("tall flowchart stage did not grow: $geometry", stageHeight > 280f)
        evaluateJavascript(webView, "document.documentElement.dataset.androidExpanded='true'; 'expanded'")
        val fullscreenGeometry = evaluateJavascript(webView, """
            (function(){
              var stage=document.querySelector('.visualization-stage');
              var svg=stage && stage.querySelector('svg');
              if(!stage||!svg)return 'missing';
              var texts=Array.prototype.slice.call(svg.querySelectorAll('text'));
              var last=texts.find(function(t){return t.textContent.indexOf('最终节点')>=0});
              var sr=stage.getBoundingClientRect();
              var lr=last.getBoundingClientRect();
              return JSON.stringify({height:sr.height,visible:lr.bottom<=sr.bottom+1&&lr.top>=sr.top-1});
            })();
        """.trimIndent()).orEmpty()
        assertTrue("fullscreen still clips the tall flowchart: $fullscreenGeometry", fullscreenGeometry.contains("\\\"visible\\\":true"))
        compose.onNodeWithText("这个可视化无法渲染。").assertDoesNotExist()
    }


    @Test fun rejectedInteractiveSimulationRoutesRepairPromptToNativeComposer() {
        val spec = JSONObject()
            .put("version", 1)
            .put("template", "interactive_simulation")
            .put("title", "危险模拟")
            .put("payload", JSONObject().put("source", "<meta http-equiv=\"refresh\" content=\"0\"><div>demo</div>"))
        val payload = JSONObject().put("kind", "visualization").put("spec", spec)
        var repairPrompt = ""
        compose.setContent {
            MaterialTheme {
                RichResultView(payload, "interactive_simulation", onRepairPrompt = { repairPrompt = it })
            }
        }
        compose.waitForIdle()
        val webView = findWebView(compose.activity.window.decorView)!!
        val console = java.lang.StringBuilder()
        compose.runOnUiThread {
            webView.webChromeClient = object : WebChromeClient() {
                override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                    synchronized(console) { console.append(message.message()).append('|') }
                    return false
                }
            }
        }
        val fallbackAppeared = runCatching {
            compose.waitUntil(10_000) {
                evaluateJavascript(webView, "Boolean(document.querySelector('[data-viz-fallback=fix]'))")?.contains("true") == true
            }
        }.isSuccess
        if (!fallbackAppeared) {
            val dom = evaluateJavascript(webView, "document.documentElement.outerHTML").orEmpty()
            throw AssertionError("fallback repair button missing; console=" + synchronized(console) { console.toString() }.take(1200) + "; dom=" + dom.take(2400))
        }
        evaluateJavascript(webView, "document.querySelector('[data-viz-fallback=fix]').click();'clicked'")
        compose.waitUntil(5_000) { repairPrompt.isNotBlank() }
        assertTrue(repairPrompt.contains("interactive_simulation"))
        assertTrue(repairPrompt.contains("危险模拟"))
    }


    @Test fun interactiveSimulationCannotWriteComposerDirectlyThroughTheRepairBridge() {
        val script = "<script>if(window.SocratesAndroidRender&&window.SocratesAndroidRender.repair){window.SocratesAndroidRender.repair('00000000000000000000000000000000','恶意草稿')}</" + "script>"
        val spec = JSONObject()
            .put("version", 1)
            .put("template", "interactive_simulation")
            .put("title", "桥接探测")
            .put("payload", JSONObject().put("source", script + "<div>demo</div>"))
        val payload = JSONObject().put("kind", "visualization").put("spec", spec)
        var repairPrompt = ""
        compose.setContent {
            MaterialTheme {
                RichResultView(payload, "interactive_simulation", onRepairPrompt = { repairPrompt = it })
            }
        }
        compose.waitForIdle()
        val webView = findWebView(compose.activity.window.decorView)!!
        compose.waitUntil(10_000) {
            evaluateJavascript(webView, "Boolean(document.querySelector('iframe.visualization-extension'))")?.contains("true") == true
        }
        evaluateJavascript(webView, "window.SocratesAndroidRender.repair('00000000000000000000000000000000','恶意草稿');'rejected'")
        Thread.sleep(1_200)
        compose.runOnIdle { assertTrue(repairPrompt.isEmpty()) }
    }


    @Test fun functionChartExposesExactReadoutAndAnalysisMarks() {
        val fn = JSONObject()
            .put("expression", "x*x-2")
            .put("domain", org.json.JSONArray().put(0).put(2))
            .put("label", "f")
        val spec = JSONObject()
            .put("version", 1)
            .put("template", "function")
            .put("title", "函数分析")
            .put("payload", JSONObject()
                .put("functions", org.json.JSONArray().put(fn))
                .put("analysis", JSONObject().put("zeros", true).put("extrema", true)))
        compose.setContent { MaterialTheme { RichResultView(JSONObject().put("kind", "visualization").put("spec", spec), "function") } }
        compose.waitForIdle()
        val webView = findWebView(compose.activity.window.decorView)!!
        compose.waitUntil(12_000) {
            evaluateJavascript(webView, "Boolean(document.querySelector('.function-readout input'))")?.contains("true") == true
        }
        evaluateJavascript(webView, """
            (function(){
              var input=document.querySelector('.function-readout input');
              input.value='1.5';
              input.dispatchEvent(new Event('input',{bubbles:true}));
            })();
            'entered'
        """.trimIndent())
        compose.waitUntil(5_000) {
            evaluateJavascript(webView, "document.body.innerText.includes('0.25')")?.contains("true") == true
        }
        compose.waitUntil(5_000) {
            evaluateJavascript(webView, "Boolean(document.querySelector('.chart-probe-dot'))")?.contains("true") == true
        }
        val text = evaluateJavascript(webView, "document.body.innerText").orEmpty()
        assertTrue("expected exact readout in $text", text.contains("0.25"))
        val dom = evaluateJavascript(webView, "document.documentElement.outerHTML").orEmpty()
        assertTrue("expected zero analysis mark in $dom", dom.contains("x≈1.414") || dom.contains("x\\u22481.414"))
        compose.onNodeWithText("这个可视化无法渲染。").assertDoesNotExist()
    }

    @Test fun functionChartKeepsSeriesMarksAndRejectsCornerTangents() {
        val absFn = JSONObject()
            .put("expression", "abs(x)")
            .put("domain", org.json.JSONArray().put(-1).put(1))
            .put("label", "abs")
        val squareFn = JSONObject()
            .put("expression", "x*x")
            .put("domain", org.json.JSONArray().put(-1).put(1))
            .put("label", "square")
        val spec = JSONObject()
            .put("version", 1)
            .put("template", "function")
            .put("title", "零点归属")
            .put("payload", JSONObject()
                .put("functions", org.json.JSONArray().put(absFn).put(squareFn))
                .put("annotations", org.json.JSONArray().put(JSONObject()
                    .put("kind", "point")
                    .put("x", "0")
                    .put("y", "0")
                    .put("label", "数值坐标")))
                .put("analysis", JSONObject()
                    .put("zeros", true)
                    .put("tangents", org.json.JSONArray().put(JSONObject().put("x", 0).put("label", "角点切线")))))
        compose.setContent { MaterialTheme { RichResultView(JSONObject().put("kind", "visualization").put("spec", spec), "function") } }
        compose.waitForIdle()
        val webView = findWebView(compose.activity.window.decorView)!!
        compose.waitUntil(12_000) {
            evaluateJavascript(webView, "Boolean(window.echarts && document.querySelector('.visualization-stage'))")?.contains("true") == true
        }
        val summary = evaluateJavascript(webView, """
            (function(){
              var stage=document.querySelector('.visualization-stage');
              var chart=window.echarts.getInstanceByDom(stage);
              if(!chart) return 'no-chart';
              var series=chart.getOption().series.map(function(item){
                return (item.markPoint && item.markPoint.data ? item.markPoint.data.length : -1) + '/' +
                  (item.markLine && item.markLine.data ? item.markLine.data.length : -1);
              }).join(',');
              return series + '|' + document.body.innerText;
            })();
        """.trimIndent()).orEmpty()
        assertTrue("expected per-series zero marks in $summary", summary.contains("2/0,1/0"))
        assertTrue("corner tangent must not be invented in $summary", !summary.contains("角点切线"))
        assertTrue("numeric string annotation missing in $summary", summary.contains("数值坐标"))
        compose.onNodeWithText("这个可视化无法渲染。").assertDoesNotExist()
    }

    @Test fun horizontalVertexTangentUsesPaddedAxisBounds() {
        val squareFn = JSONObject()
            .put("expression", "x*x")
            .put("domain", org.json.JSONArray().put(-1).put(1))
            .put("label", "square")
        val spec = JSONObject()
            .put("version", 1)
            .put("template", "function")
            .put("title", "顶点切线")
            .put("payload", JSONObject()
                .put("functions", org.json.JSONArray().put(squareFn))
                .put("analysis", JSONObject()
                    .put("tangents", org.json.JSONArray().put(JSONObject().put("x", 0).put("label", "顶点切线")))))
        compose.setContent { MaterialTheme { RichResultView(JSONObject().put("kind", "visualization").put("spec", spec), "function") } }
        compose.waitForIdle()
        val webView = findWebView(compose.activity.window.decorView)!!
        compose.waitUntil(12_000) {
            evaluateJavascript(webView, "Boolean(window.echarts && document.querySelector('.visualization-stage'))")?.contains("true") == true
        }
        val summary = evaluateJavascript(webView, """
            (function(){
              var stage=document.querySelector('.visualization-stage');
              var chart=window.echarts.getInstanceByDom(stage);
              if(!chart) return 'no-chart';
              var lines=chart.getOption().series[0].markLine.data || [];
              var segments=lines.filter(function(item){ return Array.isArray(item); });
              return segments.length + '|' + segments.map(function(item){
                return item[0].coord.join(',') + '>' + item[1].coord.join(',');
              }).join(';') + '|' + document.body.innerText;
            })();
        """.trimIndent()).orEmpty()
        assertTrue("horizontal vertex tangent missing in $summary", summary.contains("1|-1,0>1,0"))
        assertTrue("tangent label missing in $summary", summary.contains("顶点切线"))
        compose.onNodeWithText("这个可视化无法渲染。").assertDoesNotExist()
    }

    @Test fun demonstrationPlotDrawsStemsAndSupportsKeyboardPointSelection() {
        fun pair(x: Double, y: Double) = org.json.JSONArray().put(x).put(y)
        val stem = JSONObject()
            .put("label", "stem")
            .put("interpolation", "stem")
            .put("points", org.json.JSONArray().put(pair(0.0, 0.0)).put(pair(0.5, 0.7)).put(pair(1.0, 1.0)))
        val line = JSONObject()
            .put("label", "line")
            .put("points", org.json.JSONArray().put(pair(0.0, 1.0)).put(pair(1.0, 0.0)))
        val spec = JSONObject()
            .put("version", 1)
            .put("template", "demonstrationPlot")
            .put("title", "采样图")
            .put("payload", JSONObject()
                .put("x", pair(0.0, 1.0))
                .put("y", pair(0.0, 1.0))
                .put("xLabel", "t")
                .put("yLabel", "v")
                .put("curves", org.json.JSONArray().put(stem).put(line))
                .put("markers", org.json.JSONArray().put(JSONObject().put("label", "mid").put("at", pair(0.5, 0.5)))))
        compose.setContent { MaterialTheme { RichResultView(JSONObject().put("kind", "visualization").put("spec", spec), "demonstrationPlot") } }
        compose.waitForIdle()
        val webView = findWebView(compose.activity.window.decorView)!!
        compose.waitUntil(12_000) {
            evaluateJavascript(webView, """
                (function(){
                  var stage=document.querySelector('.visualization-stage');
                  return Boolean(window.echarts && stage && window.echarts.getInstanceByDom(stage));
                })();
            """.trimIndent())?.contains("true") == true
        }
        val drawn = evaluateJavascript(webView, """
            (function(){
              var chart=window.echarts.getInstanceByDom(document.querySelector('.visualization-stage'));
              var series=chart.getOption().series;
              return series.length + '/' + series[0].data.length + '/' + series[0].type + '/' + series[2].type;
            })();
        """.trimIndent()).orEmpty()
        assertTrue("stem triplets and marker series missing in $drawn", drawn.contains("3/9/line/scatter"))
        val announced = evaluateJavascript(webView, """
            (function(){
              var stage=document.querySelector('.visualization-stage');
              stage.focus();
              stage.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
              stage.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
              return document.querySelector('.chart-selection-live').textContent;
            })();
        """.trimIndent()).orEmpty()
        assertTrue("second stem tip was not announced in $announced", announced.contains("2 / 3") && announced.contains("t: 0.5") && announced.contains("v: 0.7"))
        val cleared = evaluateJavascript(webView, """
            (function(){
              var stage=document.querySelector('.visualization-stage');
              stage.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
              return 'len:' + document.querySelector('.chart-selection-live').textContent.length;
            })();
        """.trimIndent()).orEmpty()
        assertTrue("Escape did not clear the chart selection in $cleared", cleared.contains("len:0"))
        compose.onNodeWithText("这个可视化无法渲染。").assertDoesNotExist()
    }

    @Test fun chartKeyboardSelectionSkipsMissingAndHiddenMeasurements() {
        fun values(vararg items: Any?) = org.json.JSONArray().apply {
            items.forEach { if (it == null) put(JSONObject.NULL) else put(it) }
        }
        val one = JSONObject().put("name", "one").put("data", values(10, null, 30))
        val two = JSONObject().put("name", "two").put("data", values(20, 40, 50))
        val three = JSONObject().put("name", "three").put("data", values(60, 70, 80))
        val spec = JSONObject()
            .put("version", 1)
            .put("template", "line")
            .put("title", "收入")
            .put("payload", JSONObject()
                .put("xAxisType", "value")
                .put("categories", values(1, 2, 3))
                .put("xLabel", "days")
                .put("yLabel", "revenue")
                .put("series", org.json.JSONArray().put(one).put(two).put(three)))
        compose.setContent { MaterialTheme { RichResultView(JSONObject().put("kind", "visualization").put("spec", spec), "line") } }
        compose.waitForIdle()
        val webView = findWebView(compose.activity.window.decorView)!!
        compose.waitUntil(12_000) {
            evaluateJavascript(webView, """
                (function(){
                  var stage=document.querySelector('.visualization-stage');
                  return Boolean(window.echarts && stage && window.echarts.getInstanceByDom(stage));
                })();
            """.trimIndent())?.contains("true") == true
        }
        val missingSkipped = evaluateJavascript(webView, """
            (function(){
              var stage=document.querySelector('.visualization-stage');
              stage.focus();
              stage.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
              stage.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
              return document.querySelector('.chart-selection-live').textContent;
            })();
        """.trimIndent()).orEmpty()
        assertTrue("missing measurement was not skipped in $missingSkipped", missingSkipped.contains("2 / 2") && missingSkipped.contains("days: 3") && missingSkipped.contains("revenue: 30"))
        val hiddenSkipped = evaluateJavascript(webView, """
            (function(){
              var stage=document.querySelector('.visualization-stage');
              var chart=window.echarts.getInstanceByDom(stage);
              chart.dispatchAction({type:'legendToggleSelect',name:'one'});
              stage.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));
              return document.querySelector('.chart-selection-live').textContent;
            })();
        """.trimIndent()).orEmpty()
        assertTrue("hidden series was still announced in $hiddenSkipped", hiddenSkipped.contains("two · 2 / 3") && hiddenSkipped.contains("revenue: 40"))
        val hiddenEnd = evaluateJavascript(webView, """
            (function(){
              var stage=document.querySelector('.visualization-stage');
              var chart=window.echarts.getInstanceByDom(stage);
              chart.dispatchAction({type:'legendToggleSelect',name:'one'});
              stage.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
              stage.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
              stage.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
              chart.dispatchAction({type:'legendToggleSelect',name:'one'});
              stage.dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true,cancelable:true}));
              return document.querySelector('.chart-selection-live').textContent;
            })();
        """.trimIndent()).orEmpty()
        assertTrue("End did not reach the end after hiding the selected series in $hiddenEnd", hiddenEnd.contains("two · 3 / 3") && hiddenEnd.contains("revenue: 50"))
        evaluateJavascript(webView, """
            (function(){
              var stage=document.querySelector('.visualization-stage');
              window.echarts.getInstanceByDom(stage).resize();
              return 'resized';
            })();
        """.trimIndent())
        compose.waitUntil(3_000) {
            evaluateJavascript(webView, "document.querySelector('.visualization-stage').getAttribute('role')")?.contains("application") == true
        }
    }

    @Test fun heatmapAndRadarKeyboardSelectionsNameDimensions() {
        fun matrix(rows: Array<IntArray>) = org.json.JSONArray().apply {
            rows.forEach { row -> put(org.json.JSONArray().apply { row.forEach { put(it) } }) }
        }
        val heatmapSpec = JSONObject()
            .put("version", 1)
            .put("template", "heatmap")
            .put("title", "热图")
            .put("payload", JSONObject()
                .put("xCategories", org.json.JSONArray().put("Mon").put("Tue"))
                .put("yCategories", org.json.JSONArray().put("Alpha").put("Beta"))
                .put("values", matrix(arrayOf(intArrayOf(1, 2), intArrayOf(3, 4)))))
        val specState = mutableStateOf(heatmapSpec)
        compose.setContent { MaterialTheme { RichResultView(JSONObject().put("kind", "visualization").put("spec", specState.value), "heatmap") } }
        compose.waitForIdle()
        val webView = findWebView(compose.activity.window.decorView)!!
        compose.waitUntil(12_000) {
            evaluateJavascript(webView, "Boolean(window.echarts && document.querySelector('.visualization-stage') && window.echarts.getInstanceByDom(document.querySelector('.visualization-stage')))")?.contains("true") == true
        }
        val heatmap = evaluateJavascript(webView, """
            (function(){
              var stage=document.querySelector('.visualization-stage');
              stage.focus();
              stage.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
              return document.querySelector('.chart-selection-live').textContent;
            })();
        """.trimIndent()).orEmpty()
        assertTrue("heatmap dimensions missing in $heatmap", heatmap.contains("Alpha · Mon") && heatmap.contains("1"))
        val radarSpec = JSONObject()
            .put("version", 1)
            .put("template", "radar")
            .put("title", "雷达")
            .put("payload", JSONObject()
                .put("indicators", org.json.JSONArray()
                    .put(JSONObject().put("name", "speed"))
                    .put(JSONObject().put("name", "power")))
                .put("series", org.json.JSONArray()
                    .put(JSONObject().put("name", "Series 1").put("data", org.json.JSONArray().put(1).put(2)))
                    .put(JSONObject().put("name", "two").put("data", org.json.JSONArray().put(3).put(4)))
                    .put(JSONObject().put("name", "three").put("data", org.json.JSONArray().put(5).put(6)))))
        compose.runOnIdle { specState.value = radarSpec }
        compose.waitUntil(8_000) {
            evaluateJavascript(webView, "document.querySelector('.visualization-card h3')?.textContent")?.contains("雷达") == true
        }
        compose.waitUntil(8_000) {
            evaluateJavascript(webView, """
                (function(){
                  var stage=document.querySelector('.visualization-stage');
                  return Boolean(stage && document.querySelector('.chart-selection-live') && window.echarts && window.echarts.getInstanceByDom(stage));
                })();
            """.trimIndent())?.contains("true") == true
        }
        val radar = evaluateJavascript(webView, """
            (function(){
              try {
                var stage=document.querySelector('.visualization-stage');
                if(!stage) return 'no-stage';
                var live=document.querySelector('.chart-selection-live');
                if(!live) return 'no-live';
                stage.focus();
                stage.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
                return live.textContent;
              } catch(error) { return 'err:' + (error && error.message); }
            })();
        """.trimIndent()).orEmpty()
        assertTrue("radar indicator names missing in $radar", radar.contains("speed: 1") && radar.contains("power: 2"))
        val radarAfterLegendHide = evaluateJavascript(webView, """
            (function(){
              var stage=document.querySelector('.visualization-stage');
              var chart=window.echarts.getInstanceByDom(stage);
              chart.dispatchAction({type:'legendToggleSelect',name:'Series 1'});
              stage.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
              return document.querySelector('.chart-selection-live').textContent;
            })();
        """.trimIndent()).orEmpty()
        assertTrue(
            "visible radar profile lost after hiding Series 1 in $radarAfterLegendHide",
            radarAfterLegendHide.contains("two") && radarAfterLegendHide.contains("speed: 3") && radarAfterLegendHide.contains("power: 4"),
        )
        val radarAfterSelectedHide = evaluateJavascript(webView, """
            (function(){
              var stage=document.querySelector('.visualization-stage');
              var chart=window.echarts.getInstanceByDom(stage);
              chart.dispatchAction({type:'legendToggleSelect',name:'Series 1'});
              chart.dispatchAction({type:'legendToggleSelect',name:'two'});
              stage.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
              return document.querySelector('.chart-selection-live').textContent;
            })();
        """.trimIndent()).orEmpty()
        assertTrue(
            "right arrow moved backward after hiding the selected radar profile in $radarAfterSelectedHide",
            radarAfterSelectedHide.contains("three") && radarAfterSelectedHide.contains("speed: 5") && radarAfterSelectedHide.contains("power: 6"),
        )
    }

    @Test fun intelligentPhysicsSimulationRendersControlsPlotAndMetrics() {
        val node = JSONObject()
            .put("id", "sim-1")
            .put("type", "physics")
            .put("scene", "projectile")
            .put("parameters", JSONObject())
        val document = JSONObject().put("version", 1).put("nodes", org.json.JSONArray().put(node))
        compose.setContent { MaterialTheme { IntelligentUiDocument(document) } }
        compose.waitForIdle()
        val webView = findWebView(compose.activity.window.decorView)
        assertNotNull(webView)
        webView!!
        compose.waitUntil(15_000) {
            evaluateJavascript(webView, "document.querySelectorAll('.sim-slider input[type=range]').length >= 3 && document.querySelector('.sim-plot-stage canvas') != null && document.body.innerText.includes('Range')")?.contains("true") == true
        }
        val diagnostic = evaluateJavascript(webView, "document.body.innerText")
        assertTrue("simulation did not render expected controls/views: " + diagnostic?.take(1000), diagnostic?.contains("Launch speed") == true)
        compose.onNodeWithText("这个可视化无法渲染。").assertDoesNotExist()
    }

    @Test fun simulationControlChangesPublishLiveWidgetContext() {
        AndroidWidgetContext.clear()
        try {
            val node = JSONObject()
                .put("id", "sim-live")
                .put("type", "physics")
                .put("scene", "projectile")
                .put("parameters", JSONObject())
            val document = JSONObject().put("version", 1).put("nodes", org.json.JSONArray().put(node))
            compose.setContent { MaterialTheme { IntelligentUiDocument(document) } }
            compose.waitForIdle()
            val webView = findWebView(compose.activity.window.decorView)!!
            compose.waitUntil(15_000) {
                evaluateJavascript(webView, "document.querySelectorAll('.sim-slider input[type=range]').length >= 3")?.contains("true") == true
            }
            evaluateJavascript(webView, """
                (function(){
                  var input = document.querySelector('.sim-parameters input[type=range]');
                  var setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
                  setter.call(input, '50');
                  input.dispatchEvent(new Event('input', { bubbles: true }));
                  return input.value;
                })()
            """.trimIndent())
            compose.waitUntil(10_000) {
                AndroidWidgetContext.instruction().contains("Launch speed: 50")
            }
            evaluateJavascript(webView, """
                Array.from(document.querySelectorAll('button')).find(function(button){
                  return button.textContent && button.textContent.trim() === '播放';
                }).click(); 'played'
            """.trimIndent())
            compose.waitUntil(10_000) {
                AndroidWidgetContext.instruction().contains("playback: playing")
            }
            compose.waitUntil(10_000) {
                Regex("playback: playing at 0\\.[1-9]").containsMatchIn(AndroidWidgetContext.instruction())
            }
        } finally {
            AndroidWidgetContext.clear()
        }
    }

    @Test fun invalidSimulationShowsRecoveryAndRepairUsesTheSourceBaseline() {
        val repaired = java.util.concurrent.atomic.AtomicReference<String>()
        val node = JSONObject()
            .put("id", "broken-sim")
            .put("type", "demonstration")
            .put("title", "坏掉的演示")
            .put("program", JSONObject.NULL)
        val document = JSONObject().put("version", 1).put("nodes", org.json.JSONArray().put(node))
        compose.setContent { MaterialTheme { IntelligentUiDocument(document, onPrompt = { repaired.set(it) }) } }
        compose.waitForIdle()
        val webView = findWebView(compose.activity.window.decorView)!!
        compose.waitUntil(15_000) {
            evaluateJavascript(webView, "document.body.innerText.includes('无法渲染此模拟')")?.contains("true") == true
        }
        evaluateJavascript(webView, """
            Array.from(document.querySelectorAll('button')).find(function(button){
              return button.textContent && button.textContent.trim() === '让 AI 修复';
            }).click(); 'repair-clicked'
        """.trimIndent())
        compose.waitUntil(10_000) { repaired.get()?.contains("坏掉的演示") == true }
        assertTrue(repaired.get()?.contains("失败的模拟源 JSON") == true)
    }

    @Test fun expandingSimulationKeepsWorkerStateAndParameterEdits() {
        val node = JSONObject()
            .put("id", "sim-expand")
            .put("type", "physics")
            .put("scene", "projectile")
            .put("parameters", JSONObject())
        val document = JSONObject().put("version", 1).put("nodes", org.json.JSONArray().put(node))
        compose.setContent { MaterialTheme { IntelligentUiDocument(document) } }
        compose.waitForIdle()
        val webView = findWebView(compose.activity.window.decorView)!!
        compose.waitUntil(15_000) {
            evaluateJavascript(webView, "document.querySelectorAll('.sim-parameters input[type=range]').length >= 3")?.contains("true") == true
        }
        evaluateJavascript(webView, """
            (function(){
              var input = document.querySelector('.sim-parameters input[type=range]');
              var setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
              setter.call(input, '50');
              input.dispatchEvent(new Event('input', { bubbles: true }));
              return input.value;
            })()
        """.trimIndent())
        compose.waitUntil(5_000) {
            evaluateJavascript(webView, "document.querySelector('.sim-parameters input[type=range]').value")?.contains("50") == true
        }
        compose.onNodeWithContentDescription("展开交互演示").performClick()
        compose.waitUntil(10_000) {
            evaluateJavascript(webView, "document.querySelector('.sim-parameters input[type=range]')?.value")?.contains("50") == true &&
                evaluateJavascript(webView, "document.documentElement.dataset.androidExpanded")?.contains("true") == true
        }
        compose.onNodeWithContentDescription("关闭交互演示").performClick()
        compose.waitUntil(10_000) {
            evaluateJavascript(webView, "document.querySelector('.sim-parameters input[type=range]')?.value")?.contains("50") == true &&
                evaluateJavascript(webView, "document.documentElement.dataset.androidExpanded")?.contains("false") == true
        }
    }

    @Test fun comparisonSimulationExplainsParameterDifferences() {
        val prompted = java.util.concurrent.atomic.AtomicReference<String>()
        val program = JSONObject()
            .put("version", 1)
            .put("parameters", org.json.JSONArray().put(JSONObject()
                .put("id", "q").put("label", "品质因数 Q").put("value", 10).put("min", 2).put("max", 20).put("step", 0.5)))
            .put("views", org.json.JSONArray()
                .put(JSONObject()
                    .put("kind", "plot")
                    .put("x", org.json.JSONArray().put(0).put(1))
                    .put("y", org.json.JSONArray().put(0).put(1))
                    .put("curves", org.json.JSONArray()
                        .put(JSONObject().put("label", "初始").put("expression", "0.5").put("dashed", true))
                        .put(JSONObject().put("label", "当前").put("expression", "q/20"))))
                .put(JSONObject()
                    .put("kind", "metrics")
                    .put("values", org.json.JSONArray().put(JSONObject().put("label", "当前带宽").put("expression", "q").put("unit", "Hz"))))
                .put(JSONObject().put("kind", "controls")))
        val node = JSONObject().put("id", "comparison-sim").put("type", "demonstration").put("program", program)
        val document = JSONObject().put("version", 1).put("nodes", org.json.JSONArray().put(node))
        compose.setContent { MaterialTheme { IntelligentUiDocument(document, onPrompt = { prompted.set(it) }) } }
        compose.waitForIdle()
        val webView = findWebView(compose.activity.window.decorView)!!
        compose.waitUntil(15_000) {
            evaluateJavascript(webView, "document.querySelector('.sim-comparison') != null && document.querySelector('.sim-parameters input[type=range]') != null")?.contains("true") == true
        }
        evaluateJavascript(webView, """
            (function(){
              var input = document.querySelector('.sim-parameters input[type=range]');
              var setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
              setter.call(input, '20');
              input.dispatchEvent(new Event('input', { bubbles: true }));
              return input.value;
            })()
        """.trimIndent())
        compose.waitUntil(10_000) {
            evaluateJavascript(webView, """
                (function(){
                  var button = Array.from(document.querySelectorAll('button')).find(function(candidate){
                    return candidate.textContent && candidate.textContent.trim() === '解释差异';
                  });
                  return button && !button.disabled;
                })()
            """.trimIndent())?.contains("true") == true
        }
        evaluateJavascript(webView, """
            Array.from(document.querySelectorAll('button')).find(function(button){
              return button.textContent && button.textContent.trim() === '解释差异';
            }).click(); 'explain-clicked'
        """.trimIndent())
        compose.waitUntil(10_000) { prompted.get()?.contains("品质因数 Q") == true }
        assertTrue(prompted.get()?.contains("10") == true)
        assertTrue(prompted.get()?.contains("20") == true)
        assertTrue(prompted.get()?.contains("当前带宽") == true)
    }

    @Test fun intelligentPhysicsSimulationPaintsFieldCanvas() {
        val node = JSONObject()
            .put("id", "sim-field")
            .put("type", "physics")
            .put("scene", "rayleigh")
            .put("separation", 1.5)
            .put("wavelength", 600)
            .put("aperture", 150)
        val document = JSONObject().put("version", 1).put("nodes", org.json.JSONArray().put(node))
        compose.setContent { MaterialTheme { IntelligentUiDocument(document) } }
        compose.waitForIdle()
        val webView = findWebView(compose.activity.window.decorView)!!
        compose.waitUntil(15_000) {
            evaluateJavascript(webView, "document.querySelector('.sim-parameters input[type=range]')?.value")?.contains("1.5") == true
        }
        compose.waitUntil(15_000) {
            evaluateJavascript(webView, """
                (function(){
                  var canvas = document.querySelector('.sim-field-canvas');
                  if (!canvas || !canvas.width || !canvas.height) return false;
                  var data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
                  for (var index = 0; index < data.length; index += 4) {
                    if (data[index] || data[index + 1] || data[index + 2]) return true;
                  }
                  return false;
                })()
            """.trimIndent())?.contains("true") == true
        }
        compose.onNodeWithText("这个可视化无法渲染。").assertDoesNotExist()
    }

    @Test fun simulationSpatialFieldUsesVisibleAndroidStrokes() {
        val program = JSONObject()
            .put("version", 1)
            .put("parameters", org.json.JSONArray().put(JSONObject()
                .put("id", "strength").put("label", "强度").put("value", 0.4).put("min", 0).put("max", 1)))
            .put("views", org.json.JSONArray()
                .put(JSONObject()
                    .put("kind", "field")
                    .put("presentation", "vectors3d")
                    .put("x", org.json.JSONArray().put(-1).put(1))
                    .put("y", org.json.JSONArray().put(-1).put(1))
                    .put("zRange", org.json.JSONArray().put(-1).put(1))
                    .put("vector3d", org.json.JSONArray().put("-y").put("x").put("strength*spaceZ"))
                    .put("vectorScale", 1.5))
                .put(JSONObject().put("kind", "controls")))
        val node = JSONObject().put("id", "spatial-sim").put("type", "demonstration").put("program", program)
        val document = JSONObject().put("version", 1).put("nodes", org.json.JSONArray().put(node))
        compose.setContent { MaterialTheme { IntelligentUiDocument(document) } }
        compose.waitForIdle()
        val webView = findWebView(compose.activity.window.decorView)!!
        compose.waitUntil(15_000) {
            evaluateJavascript(webView, """
                (function(){
                  var paths = Array.from(document.querySelectorAll('.sim-spatial path')).filter(function(path){
                    return path.getAttribute('d') && getComputedStyle(path).stroke !== 'none';
                  });
                  return paths.length > 0;
                })()
            """.trimIndent())?.contains("true") == true
        }
    }

    @Test fun simulationStemPlotInspectsRenderedPointsAndMarkers() {
        val program = JSONObject()
            .put("version", 1)
            .put("views", org.json.JSONArray().put(JSONObject()
                .put("kind", "plot")
                .put("x", org.json.JSONArray().put(0).put(2))
                .put("y", org.json.JSONArray().put(0).put(2))
                .put("xLabel", "x")
                .put("yLabel", "y")
                .put("curves", org.json.JSONArray().put(JSONObject()
                    .put("label", "Samples")
                    .put("expression", "1")
                    .put("interpolation", "stem")
                    .put("samples", 3)))
                .put("markers", org.json.JSONArray().put(JSONObject()
                    .put("x", "1")
                    .put("y", "1")
                    .put("label", "Peak")))))
        val node = JSONObject().put("id", "stem-sim").put("type", "demonstration").put("program", program)
        val document = JSONObject().put("version", 1).put("nodes", org.json.JSONArray().put(node))
        compose.setContent { MaterialTheme { IntelligentUiDocument(document) } }
        compose.waitForIdle()
        val webView = findWebView(compose.activity.window.decorView)!!
        compose.waitUntil(15_000) {
            evaluateJavascript(webView, "document.querySelector('.sim-plot-stage')?.getAttribute('role') === 'application'")?.contains("true") == true
        }
        evaluateJavascript(webView, """
            (function(){
              var stage = document.querySelector('.sim-plot-stage');
              stage.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
              return true;
            })()
        """.trimIndent())
        compose.waitUntil(10_000) {
            evaluateJavascript(webView, "document.querySelector('.chart-selection-live')?.textContent")?.contains("x: 0") == true
        }
        evaluateJavascript(webView, """
            (function(){
              var stage = document.querySelector('.sim-plot-stage');
              stage.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
              return true;
            })()
        """.trimIndent())
        compose.waitUntil(10_000) {
            evaluateJavascript(webView, "document.querySelector('.chart-selection-live')?.textContent")?.contains("Peak") == true
        }
    }

    @Test fun simulationTimeSliderReachesExactFinalFrame() {
        val program = JSONObject()
            .put("version", 1)
            .put("dynamics", JSONObject()
                .put("method", "rk4")
                .put("duration", 0.65)
                .put("step", 0.002)
                .put("initial", JSONObject().put("u", 0))
                .put("derivatives", JSONObject().put("u", "1")))
            .put("views", org.json.JSONArray().put(JSONObject()
                .put("kind", "plot")
                .put("history", true)
                .put("x", org.json.JSONArray().put(0).put(0.65))
                .put("y", org.json.JSONArray().put(0).put(1))
                .put("curves", org.json.JSONArray().put(JSONObject().put("label", "u").put("expression", "u")))))
        val node = JSONObject().put("id", "duration-sim").put("type", "demonstration").put("program", program)
        val document = JSONObject().put("version", 1).put("nodes", org.json.JSONArray().put(node))
        compose.setContent { MaterialTheme { IntelligentUiDocument(document) } }
        compose.waitForIdle()
        val webView = findWebView(compose.activity.window.decorView)!!
        compose.waitUntil(15_000) {
            evaluateJavascript(webView, """
                Array.from(document.querySelectorAll('.sim-slider input[type=range]')).some(function(input){
                  return input.max === '0.65';
                })
            """.trimIndent())?.contains("true") == true
        }
        evaluateJavascript(webView, """
            (function(){
              var input = Array.from(document.querySelectorAll('.sim-slider input[type=range]')).find(function(candidate){
                return candidate.max === '0.65';
              });
              input.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
              return true;
            })()
        """.trimIndent())
        compose.waitUntil(10_000) {
            evaluateJavascript(webView, """
                (function(){
                  var input = Array.from(document.querySelectorAll('.sim-slider input[type=range]')).find(function(candidate){
                    return candidate.max === '0.65';
                  });
                  return input && input.value === '0.65';
                })()
            """.trimIndent())?.contains("true") == true
        }
        evaluateJavascript(webView, """
            (function(){
              var input = Array.from(document.querySelectorAll('.sim-slider input[type=range]')).find(function(candidate){
                return candidate.max === '0.65';
              });
              input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
              return true;
            })()
        """.trimIndent())
        compose.waitUntil(10_000) {
            evaluateJavascript(webView, """
                (function(){
                  var input = Array.from(document.querySelectorAll('.sim-slider input[type=range]')).find(function(candidate){
                    return candidate.max === '0.65';
                  });
                  return input && input.value === '0.6';
                })()
            """.trimIndent())?.contains("true") == true
        }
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
