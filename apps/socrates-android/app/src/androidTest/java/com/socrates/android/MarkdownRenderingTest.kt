package com.socrates.android

import io.noties.markwon.image.AsyncDrawableSpan
import android.text.Spanned
import android.widget.TextView
import androidx.activity.compose.setContent
import androidx.activity.ComponentActivity
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.unit.Density
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertHasNoClickAction
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.click
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.socrates.android.ui.AndroidWidgetContext
import android.graphics.Bitmap
import com.socrates.android.ui.IntelligentUiDocument
import com.socrates.android.ui.LocalIntelligentImageLoader
import com.socrates.android.ui.MarkdownSource
import com.socrates.android.ui.MarkdownTables
import com.socrates.android.ui.NativeMarkdownBlock
import com.socrates.android.ui.NativeMarkdown
import com.socrates.android.ui.ToolActivityCard
import com.socrates.android.ui.createNativeMarkdownMarkwon
import com.socrates.android.ui.parseIntelligentUiDocument
import com.socrates.android.ui.renderMarkdownBlocks
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Integration coverage for the production native Markwon renderer; the content below is test-only. */
@RunWith(AndroidJUnit4::class)
class MarkdownRenderingTest {
    @get:Rule
    val composeRule = createAndroidComposeRule<ComponentActivity>()

    private val fixture = """# Rendering fixture

A **bold** and *italic* phrase, plus ~~removed~~ text.

- Parent item
  - Nested child
    1. Ordered grandchild

| Name | Value |
| --- | --- |
| Alpha | 1 |
| Beta | 2 |

- [x] Finished task
- [ ] Pending task

[Reference link](https://example.invalid/test)

Inline math: \(x_i + 1\) and ${'$'}a^2 + b^2${'$'}.

\[\frac{1}{2} + \sqrt{x}\]

$$
\int_0^1 x^2 \, dx
$$
""".trimIndent()

    private fun show(markdown: String = fixture, streaming: Boolean = false, onPrompt: (String) -> Unit = {}) {
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            composeRule.activity.setContent {
                MaterialTheme { NativeMarkdown(text = markdown, streaming = streaming, onPrompt = onPrompt) }
            }
        }
        composeRule.waitForIdle()
    }

    private fun renderedViews(): List<TextView> {
        val result = mutableListOf<TextView>()
        val collect = {
            fun visit(view: android.view.View) {
                if (view is TextView) result += view
                if (view is android.view.ViewGroup) {
                    for (i in 0 until view.childCount) visit(view.getChildAt(i))
                }
            }
            visit(composeRule.activity.window.decorView)
        }
        if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) collect()
        else InstrumentationRegistry.getInstrumentation().runOnMainSync(collect)
        return result
    }

    private fun awaitMarkdown(predicate: (List<TextView>) -> Boolean) {
        composeRule.waitUntil(timeoutMillis = 45_000) { predicate(renderedViews()) }
    }

    @Test fun headingsAndEmphasisAreRenderedIntoNativeTextViewSpans() {
        show()
        awaitMarkdown { views -> views.any { it.text.toString().contains("Rendering fixture") && it.text is Spanned } }
        val text = renderedViews().first { it.text.toString().contains("Rendering fixture") }.text as Spanned
        assertTrue("heading should have a size/style span", text.getSpans(0, text.length, Any::class.java).any { span ->
            span.javaClass.name.contains("Heading") || span.javaClass.name.contains("RelativeSize") || span.javaClass.name.contains("Style")
        })
        assertTrue(text.toString().contains("bold") && text.toString().contains("italic"))
    }

    @Test fun nestedListsAndTableCellsRemainPresentInRenderedText() {
        show()
        awaitMarkdown { views -> views.any { it.text.toString().contains("Ordered grandchild") } &&
            views.any { it.text.toString() == "Alpha" } }
        val all = renderedViews().joinToString("\n") { it.text.toString() }
        listOf("Parent item", "Nested child", "Ordered grandchild", "Name", "Value", "Alpha", "Beta").forEach {
            assertTrue("missing rendered content: $it", all.contains(it))
        }
    }

    @Test fun taskItemsAndHyperlinkAreRendered() {
        show()
        awaitMarkdown { views -> listOf("Finished task", "Pending task", "Reference link").all { label ->
            views.any { it.text.toString().contains(label) }
        } }
        val view = renderedViews().first { it.text.toString().contains("Reference link") }
        val spanned = view.text as Spanned
        assertTrue(spanned.getSpans(0, spanned.length, Any::class.java).any {
            it.javaClass.name.contains("URLSpan") || it.javaClass.name.contains("Link")
        })
        assertTrue(renderedViews().any { it.text.toString().contains("Reference link") })
    }

    @Test fun normalizedInlineAndDisplayMathProduceLatexDrawableSpansNotTexText() {
        show()
        awaitMarkdown { views -> views.any { v ->
            val s = v.text
            s is Spanned && s.getSpans(0, s.length, Any::class.java).any { isLatexDrawableSpan(it) }
        } }
        val spans = renderedViews().flatMap { view ->
            val s = view.text
            if (s is Spanned) s.getSpans(0, s.length, Any::class.java).toList() else emptyList()
        }
        assertTrue("expected a JLatexMath/Markwon drawable span", spans.any(::isLatexDrawableSpan))
    }

    @Test fun referenceCircuitMathFinishesActualNativeDrawing() {
        val math = """### 正确答案

设 \(b\) 为参考节点，\(V_b=0\)。

\[
\boxed{\begin{aligned}U_{\mathrm{Th}}&=-40\mathrm{V}\\R_{\mathrm{Th}}&=40\Omega\end{aligned}}
\]

- 两条支路并联，**每条都是** \(20\Omega+60\Omega=80\Omega\)。
""".trimIndent()
        show(math)
        awaitMarkdown { views -> views.flatMap { view ->
            val t = view.text
            if (t is Spanned) t.getSpans(0, t.length, AsyncDrawableSpan::class.java).toList() else emptyList()
        }.let { spans -> spans.size >= 4 && spans.all { it.drawable.result != null } } }
    }

    @Test fun webMacrosInsideRepairedEnvironmentFinishNativeDrawing() {
        val source = "x + \\Re z + \\R + \\Rightarrow y"
        val expected = "x + \\Re z + \\mathbb{R} + \\Rightarrow y"
        show("前文 \\($source\\) 后文\n\n\\[\\begin{align}u&=\\R+\\norm{x}\\tag{1}\\end{align}\\]")
        awaitMarkdown { views ->
            val formulas = views.flatMap { view ->
                val t = view.text
                if (t is Spanned) t.getSpans(0, t.length, AsyncDrawableSpan::class.java).toList() else emptyList()
            }
            formulas.size == 2 && formulas.all { it.drawable.result != null } &&
                formulas.any { it.drawable.destination == expected } &&
                views.any { it.text.toString().contains("前文 \\($expected\\) 后文") }
        }
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val bitmap = requireNotNull(instrumentation.uiAutomation.takeScreenshot())
        val directory = java.io.File(instrumentation.targetContext.filesDir, "ui-evidence").apply { mkdirs() }
        java.io.File(directory, "native-math.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        bitmap.recycle()
    }

    @Test fun markdownImagesAndLatexHaveIndependentCompletedDrawables() {
        val image = android.graphics.Bitmap.createBitmap(2, 2, android.graphics.Bitmap.Config.ARGB_8888)
        val bytes = java.io.ByteArrayOutputStream().also { image.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
        image.recycle()
        val encoded = android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP)
        show("![真实测试图片](data:image/png;base64,$encoded)\n\n\\(x^2+y^2=z^2\\)")
        awaitMarkdown { views -> views.any { view ->
            val t = view.text
            t is Spanned && t.getSpans(0, t.length, AsyncDrawableSpan::class.java).let { spans ->
                spans.size >= 2 && spans.all { it.drawable.result != null } &&
                    spans.any { it.javaClass.name.contains("JLatex") } && spans.any { !it.javaClass.name.contains("JLatex") }
            }
        } }
    }

    @Test fun normalizationAcceptsAllFourModelMathDelimiters() {
        val cases = listOf(
            "\\(x_i\\)" to "${'$'}${'$'}x_i${'$'}${'$'}",
            "\\[x^2\\]" to "\n\n$$\nx^2\n$$\n\n",
            "${'$'}a+b${'$'}" to "${'$'}${'$'}a+b${'$'}${'$'}",
            "${'$'}${'$'}c+d${'$'}${'$'}" to "\n\n$$\nc+d\n$$\n\n"
        )
        cases.forEach { (source, expected) -> assertTrue("failed normalization for $source", MarkdownSource.normalize(source).contains(expected)) }
    }

    @Test fun normalizationExpandsWebMathMacrosAndRepairsAmsEnvironments() {
        val inline = MarkdownSource.normalize("\\(\\R+\\norm{x}+\\inner{a}{b}\\)")
        assertTrue(inline, inline.contains("\\mathbb{R}"))
        assertTrue(inline, inline.contains("\\left\\Vert x \\right\\Vert"))
        assertTrue(inline, inline.contains("\\left\\langle a,b \\right\\rangle"))

        val display = MarkdownSource.normalize("\\[\\begin{align}x&=1\\tag{1}\\nonumber\\end{align}\\]")
        assertTrue(display, display.contains("\\begin{aligned}"))
        assertTrue(display.contains("\\end{aligned}"))
        assertTrue(display.contains("\\qquad(1)"))
        assertTrue(!display.contains("\\tag") && !display.contains("\\nonumber"))
    }

    @Test fun repeatedCachedMathKeepsIndependentMutableDrawablesAndInvalidMathStillResolves() {
        show("Repeated math: \\(x+1\\) and again \\(x+1\\).")
        awaitMarkdown { views ->
            val spans = views.filterIsInstance<TextView>().flatMap { view ->
                val spanned = view.text as? Spanned ?: return@flatMap emptyList()
                spanned.getSpans(0, spanned.length, AsyncDrawableSpan::class.java).toList()
            }
            spans.size >= 2 && spans.all { it.drawable.hasResult() }
        }
        val spans = renderedViews().flatMap { view ->
            val spanned = view.text as? Spanned ?: return@flatMap emptyList()
            spanned.getSpans(0, spanned.length, AsyncDrawableSpan::class.java).toList()
        }
        assertTrue("expected at least two repeated math spans", spans.size >= 2)
        assertTrue("cached math must not share one mutable drawable wrapper", spans[0].drawable !== spans[1].drawable)
        assertTrue("cached math must not share one mutable rendered drawable", spans[0].drawable.result !== spans[1].drawable.result)

        show("Invalid math: \\(\\definitelynotacommand{x}\\).")
        awaitMarkdown { views -> views.any { view ->
            val spanned = view.text as? Spanned ?: return@any false
            spanned.getSpans(0, spanned.length, AsyncDrawableSpan::class.java).any { it.drawable.hasResult() }
        } }
    }

    @Test fun fixtureUsesNativeTextViewsAndDoesNotTurnTexIntoVisibleSource() {
        show()
        awaitMarkdown { views -> views.any { it.text.toString().contains("Rendering fixture") } }
        val texts = renderedViews().map { view ->
            val value = view.text
            if (value is Spanned) {
                val visible = StringBuilder(value)
                value.getSpans(0, value.length, AsyncDrawableSpan::class.java)
                    .sortedByDescending { value.getSpanStart(it) }
                    .forEach { visible.replace(value.getSpanStart(it), value.getSpanEnd(it), "[公式]") }
                visible.toString()
            } else value.toString()
        }
        assertTrue("production renderer should attach native TextViews", texts.any { it.contains("Rendering fixture") })
        assertTrue("TeX command should be covered by drawable spans", texts.none { it.contains("\\frac") || it.contains("\\int") })
    }

    @Test fun mathUnderlyingTextCarriesCopyableTexWithoutMakingItVisible() {
        show("Inline \\(x^2\\).")
        awaitMarkdown { views -> views.any { view ->
            val value = view.text
            value is Spanned && value.getSpans(0, value.length, AsyncDrawableSpan::class.java).isNotEmpty()
        } }
        val spanned = renderedViews().mapNotNull { it.text as? Spanned }
            .first { it.getSpans(0, it.length, AsyncDrawableSpan::class.java).isNotEmpty() }
        assertTrue(spanned.toString(), spanned.toString().contains("\\(x^2\\)"))
        val visible = StringBuilder(spanned)
        spanned.getSpans(0, spanned.length, AsyncDrawableSpan::class.java)
            .sortedByDescending { spanned.getSpanStart(it) }
            .forEach { visible.replace(spanned.getSpanStart(it), spanned.getSpanEnd(it), "[公式]") }
        assertTrue(visible.toString(), visible.toString().contains("Inline [公式]."))
    }

    @Test fun literalPricesAndProseCoexistWithCompletedNativeMath() {
        show("价格 ${'$'}5-${'$'}10；${'$'}only${'$'}；概率 ${'$'}1/2${'$'}；变量 ${'$'}x${'$'}。")
        awaitMarkdown { views -> views.any { view ->
            val value = view.text
            value is Spanned && value.toString().contains("${'$'}5-${'$'}10") &&
                value.toString().contains("${'$'}only${'$'}") &&
                value.getSpans(0, value.length, AsyncDrawableSpan::class.java).let { spans ->
                    spans.size == 2 && spans.all { it.drawable.result != null }
                }
        } }
    }

    @Test fun rejectedPriceCandidateDoesNotHideFollowingFormula() {
        show("花费 ${'$'}5，概率 ${'$'}1/2${'$'}。")
        awaitMarkdown { views -> views.any { view ->
            val value = view.text
            value is Spanned && value.toString().contains("花费 ${'$'}5，概率") &&
                value.getSpans(0, value.length, AsyncDrawableSpan::class.java).let { spans ->
                    spans.size == 1 && spans.single().drawable.result != null
                }
        } }
    }

    @Test fun doubleTickCodeRemainsLiteralBesideNativeMath() {
        show("代码 ``a ` ${'$'}x${'$'} \\(b\\)``；公式 ${'$'}y${'$'}。")
        awaitMarkdown { views -> views.any { view ->
            val value = view.text
            value is Spanned && value.toString().contains("a ` ${'$'}x${'$'} \\(b\\)") &&
                value.getSpans(0, value.length, AsyncDrawableSpan::class.java).let { spans ->
                    spans.size == 1 && spans.single().drawable.result != null
                }
        } }
    }

    @Test fun unfinishedBacktickDoesNotSuppressNativeMath() {
        show("未闭合 `；公式 ${'$'}y${'$'}。")
        awaitMarkdown { views -> views.any { view ->
            val value = view.text
            value is Spanned && value.toString().contains("未闭合 `") &&
                value.getSpans(0, value.length, AsyncDrawableSpan::class.java).let { spans ->
                    spans.size == 1 && spans.single().drawable.result != null
                }
        } }
    }

    @Test fun streamingExplicitMathHidesUnfinishedTailBesideRenderedPrefix() {
        show("前文 **强调**；\\[x_i + \\frac{1}", streaming = true)
        composeRule.onNodeWithText("公式生成中 ⋯").assertExists()
        composeRule.onNodeWithText("\\[x_i + \\frac{1}").assertDoesNotExist()
        awaitMarkdown { views -> views.any { it.text.toString().contains("前文 强调") } }
        assertTrue(renderedViews().none { it.text.toString().contains("\\frac") })
    }

    @Test fun arrivingCloserReplacesPendingStatusWithCompletedNativeMath() {
        val source = mutableStateOf("前文 \\(x_i")
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            composeRule.activity.setContent { MaterialTheme { NativeMarkdown(source.value, streaming = true) } }
        }
        composeRule.waitForIdle()
        composeRule.onNodeWithText("公式生成中 ⋯").assertExists()
        composeRule.runOnIdle { source.value = "前文 \\(x_i\\)" }
        awaitMarkdown { views -> views.any { view ->
            val t = view.text
            t is Spanned && t.getSpans(0, t.length, AsyncDrawableSpan::class.java)
                .any { it.javaClass.name.contains("JLatex") && it.drawable.result != null }
        } }
        composeRule.onNodeWithText("公式生成中 ⋯").assertDoesNotExist()
        composeRule.onNodeWithText("\\(x_i").assertDoesNotExist()
    }

    @Test fun backgroundMarkdownRenderPrecompilesNewlyClosedMathBeforePaint() {
        // This is the streaming path: frames are parsed off the main thread before publication.
        // The newly closed formula must already have a bitmap in that frame, not a placeholder beat.
        val density = Density(2f, 1f)
        val markwon = createNativeMarkdownMarkwon(composeRule.activity, density, 32f)
        val normalized = MarkdownSource.normalize("前文 \\(x_i+\\frac{1}{2}\\)")
        val blocks = renderMarkdownBlocks(markwon, normalized, MarkdownTables.pipeToken(normalized)) {}
        val spans = blocks.filterIsInstance<NativeMarkdownBlock.Prose>().flatMap { block ->
            val spanned = block.text as? Spanned ?: return@flatMap emptyList()
            spanned.getSpans(0, spanned.length, AsyncDrawableSpan::class.java).toList()
        }.filter { it.javaClass.name.contains("JLatex") }
        assertTrue("closed streaming formula never produced a math span", spans.isNotEmpty())
        assertTrue("background frames must precompile new math before paint", spans.all { it.drawable.hasResult() })
    }

    @Test fun completedFormulaSurvivesStreamingTailReparseWithoutRecompilation() {
        val source = mutableStateOf("前文 \\(x_i\\)\n\n- 已完成项\n")
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            composeRule.activity.setContent { MaterialTheme { NativeMarkdown(source.value, streaming = true) } }
        }
        composeRule.waitForIdle()
        awaitMarkdown { views -> views.any { view ->
            val t = view.text
            t is Spanned && t.getSpans(0, t.length, AsyncDrawableSpan::class.java)
                .any { it.javaClass.name.contains("JLatex") && it.drawable.result != null }
        } }
        val firstSpanned = renderedViews().mapNotNull { it.tag as? Spanned }
            .first { spanned -> spanned.getSpans(0, spanned.length, AsyncDrawableSpan::class.java).any { it.javaClass.name.contains("JLatex") } }
        val firstResult = firstSpanned.getSpans(0, firstSpanned.length, AsyncDrawableSpan::class.java)
            .first { it.javaClass.name.contains("JLatex") }.drawable.result

        composeRule.runOnIdle { source.value = "前文 \\(x_i\\)\n\n- 已完成项\n\n后续正文继续流入。" }
        awaitMarkdown { views ->
            views.any { it.text.toString().contains("后续正文继续流入") } && views.any { view ->
                val t = view.text
                t is Spanned && t.getSpans(0, t.length, AsyncDrawableSpan::class.java)
                    .any { it.javaClass.name.contains("JLatex") && it.drawable.result != null }
            }
        }
        val reparsedSpanned = renderedViews().mapNotNull { it.tag as? Spanned }
            .first { spanned -> spanned.getSpans(0, spanned.length, AsyncDrawableSpan::class.java).any { it.javaClass.name.contains("JLatex") && it.drawable.result != null } }
        val reparsedResult = reparsedSpanned.getSpans(0, reparsedSpanned.length, AsyncDrawableSpan::class.java)
            .first { it.javaClass.name.contains("JLatex") && it.drawable.result != null }.drawable.result
        assertTrue("streaming reparse must preserve stable native text identity", firstSpanned === reparsedSpanned)
        assertEquals("streaming reparse must reuse the completed formula bitmap", firstResult, reparsedResult)
    }

    @Test fun stoppingStreamRemovesPendingStatusWithoutFabricatingCloser() {
        val streaming = mutableStateOf(true)
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            composeRule.activity.setContent { MaterialTheme { NativeMarkdown("\\[x_i", streaming = streaming.value) } }
        }
        composeRule.waitForIdle()
        composeRule.onNodeWithText("公式生成中 ⋯").assertExists()
        composeRule.runOnIdle { streaming.value = false }
        composeRule.onNodeWithText("公式生成中 ⋯").assertDoesNotExist()
        composeRule.onNodeWithText("\\[x_i").assertExists()
        // Final CommonMark treats the original \[ as an escaped literal [, not as repaired TeX.
        awaitMarkdown { views -> views.any { it.text.toString() == "[x_i" } }
        assertTrue(renderedViews().none { view ->
            val t = view.text
            t is Spanned && t.getSpans(0, t.length, AsyncDrawableSpan::class.java).isNotEmpty()
        })
    }

    @Test fun streamingPricesDoNotShowPendingMath() {
        show("价格 ${'$'}5-${'$'}10；变量 ${'$'}x${'$'}。", streaming = true)
        composeRule.onNodeWithText("公式生成中 ⋯").assertDoesNotExist()
        awaitMarkdown { views -> views.any { it.text.toString().contains("${'$'}5-${'$'}10") } }
    }

    @Test fun streamingCodeFenceDoesNotShowPendingMath() {
        show("```tex\n\\[x_i", streaming = true)
        composeRule.onNodeWithText("公式生成中 ⋯").assertDoesNotExist()
        composeRule.onNodeWithText("\\[x_i").assertExists()
    }

    @Test fun overIndentedCloserKeepsTexInsideCodeUntilValidCloser() {
        show("```tex\n    ```\n\\[x_i\n```\n正文 \\(y\\)", streaming = true)
        composeRule.onNodeWithText("    ```\n\\[x_i\n").assertExists()
        composeRule.onNodeWithText("公式生成中 ⋯").assertDoesNotExist()
        awaitMarkdown { views -> views.any { view ->
            val t = view.text
            t is Spanned && t.toString().contains("正文") &&
                t.getSpans(0, t.length, AsyncDrawableSpan::class.java).let { spans ->
                    spans.size == 1 && spans.single().drawable.result != null
                }
        } }
    }

    @Test fun codePanelKeepsTrailingSpacesAndBlankLines() {
        show("```txt\nvalue  \n\n\n```")
        composeRule.onNodeWithText("value  \n\n\n").assertExists()
    }

    @Test fun unclosedCodePanelDoesNotAddAnEofNewline() {
        show("```tex\n\\[x_i", streaming = true)
        composeRule.onNodeWithText("\\[x_i").assertExists()
        composeRule.onNodeWithText("\\[x_i\n").assertDoesNotExist()
        composeRule.onNodeWithText("公式生成中 ⋯").assertDoesNotExist()
    }

    @Test fun codePanelRemovesOnlyTheOpeningFenceIndent() {
        show("  ~~~txt\n  one\n   two\nzero\n  ~~~")
        composeRule.onNodeWithText("one\n two\nzero\n").assertExists()
    }

    @Test fun gfmTableCreatesIndependentNativeCellsWithoutTableRowSpans() {
        show("Before\n\nA|B\n---|---\nleft|right\n\nAfter")
        awaitMarkdown { views -> listOf("Before", "A", "B", "left", "right", "After").all { value -> views.any { it.text.toString() == value } } }
        assertTrue(renderedViews().none { view ->
            val value = view.text
            value is Spanned && value.getSpans(0, value.length, Any::class.java).any { it.javaClass.name.contains("TableRowSpan") }
        })
    }

    @Test fun tableCellsRetainEmphasisReferenceLinksAndLiteralCode() {
        show("A|B\n---|---\n**bold** [link][ref]|`a\\|b`\n\n[ref]: https://example.invalid/ref")
        awaitMarkdown { views -> views.any { it.text.toString() == "bold link" } && views.any { it.text.toString() == "a|b" } }
        val value = renderedViews().first { it.text.toString() == "bold link" }.text as Spanned
        assertTrue(value.getSpans(0, value.length, Any::class.java).any { it.javaClass.name.contains("StrongEmphasis") })
        assertTrue(value.getSpans(0, value.length, Any::class.java).any { it.javaClass.name.contains("Link") })
    }

    @Test fun tableMathPipesRestoreOriginalTexAndFinishNativeDrawables() {
        show("Math|Literal\n---|---\n\\(|x|+\\|y\\|\\)|`\\(x\\)`")
        awaitMarkdown { views -> views.any { view ->
            val value = view.text
            view.parent is android.widget.TableRow && value is Spanned &&
                value.getSpans(0, value.length, AsyncDrawableSpan::class.java).let { spans ->
                spans.size == 1 && spans.single().drawable.result != null
            }
        } && views.any { it.text.toString() == "\\(x\\)" } }
        assertTrue(renderedViews().none { it.text.toString().contains("SOCRATESMATHPIPE") })
        assertTrue(renderedViews().any { (it.parent as? android.widget.TableRow)?.parent is android.widget.TableLayout })
    }

    @Test fun tableMathRemainsInsideEmphasisAndReferenceLinkBesideLiteralCode() {
        show("Math|Code\n---|---\n**[${'$'}x_i${'$'}][ref]**|`${'$'}y${'$'}`\n\n[ref]: https://example.invalid/ref")
        awaitMarkdown { views -> views.any { view ->
            val value = view.text
            view.parent is android.widget.TableRow && value is Spanned &&
                value.getSpans(0, value.length, AsyncDrawableSpan::class.java).let { spans ->
                    spans.size == 1 && spans.single().drawable.result != null
                } && value.getSpans(0, value.length, Any::class.java).let { spans ->
                    spans.any { it.javaClass.name.contains("Link") } && spans.any { it.javaClass.name.contains("StrongEmphasis") }
                }
        } && views.any { it.text.toString() == "${'$'}y${'$'}" } }
    }

    @Test fun overlongTableMathIsLiteralWhileAdjacentCellStillDrawsMath() {
        val body = "x".repeat(com.socrates.android.ui.MarkdownTableMath.MAX_MATH_LENGTH + 1)
        show("Math|Other\n---|---\n\\($body\\)|${'$'}y${'$'}")
        val literal = "${'$'}${'$'}$body${'$'}${'$'}"
        awaitMarkdown { views -> views.any { it.parent is android.widget.TableRow && it.text.toString() == literal } &&
            views.any { view ->
                val value = view.text
                view.parent is android.widget.TableRow && value is Spanned &&
                    value.getSpans(0, value.length, AsyncDrawableSpan::class.java).let { spans ->
                        spans.size == 1 && spans.single().drawable.result != null
                    }
            }
        }
        val value = renderedViews().first { it.text.toString() == literal }.text as Spanned
        assertTrue(value.getSpans(0, value.length, AsyncDrawableSpan::class.java).isEmpty())
    }

    @Test fun tableMathCountBudgetCannotBeBypassedByDefaultLatexPlugin() {
        val limit = com.socrates.android.ui.MarkdownTableMath.MAX_MATH_PER_CELL
        show("Math|Other\n---|---\n" + List(limit) { "${'$'}x${'$'}" }.joinToString(" ") + " ${'$'}5 fee \\(y\\)|value")
        awaitMarkdown { views -> views.any { view ->
            val value = view.text
            view.parent is android.widget.TableRow && value is Spanned && value.toString().contains("${'$'}5 fee ${'$'}${'$'}y${'$'}${'$'}") &&
                value.getSpans(0, value.length, AsyncDrawableSpan::class.java).let { spans ->
                    spans.size == limit && spans.all { it.drawable.result != null }
                }
        } }
    }

    @Test fun tableRemainsHorizontallyScrollableWithSharedColumnWidths() {
        show("A|B|C|D\n---|---|---|---\n" + List(4) { "long-".repeat(30) }.joinToString("|"))
        awaitMarkdown { views -> views.any { it.text.toString().startsWith("long-") } }
        composeRule.runOnIdle {
            val cell = renderedViews().first { it.text.toString() == "A" }
            val layout = cell.parent.parent as android.widget.TableLayout
            val scroll = layout.parent as android.widget.HorizontalScrollView
            assertTrue(layout.width > scroll.width)
            val header = layout.getChildAt(0) as android.widget.TableRow
            val body = layout.getChildAt(1) as android.widget.TableRow
            for (column in 0 until header.childCount) assertTrue(header.getChildAt(column).width == body.getChildAt(column).width)
            scroll.scrollTo(layout.width, 0)
            assertTrue(scroll.scrollX > 0)
        }
    }

    @Test fun settlingStreamKeepsTableHostAndHorizontalScroll() {
        val streaming = mutableStateOf(true)
        // Prose after the table confirms the completed frame really finished rendering.
        val source = mutableStateOf("A|B|C|D\n---|---|---|---\n" + List(4) { "long-".repeat(30) }.joinToString("|"))
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            composeRule.activity.setContent { MaterialTheme { NativeMarkdown(source.value, streaming = streaming.value) } }
        }
        awaitMarkdown { views -> views.any { it.text.toString().startsWith("long-") } }
        lateinit var original: android.widget.HorizontalScrollView
        var originalScroll = 0
        composeRule.runOnIdle {
            val header = renderedViews().first { it.text.toString() == "A" }
            val layout = header.parent.parent as android.widget.TableLayout
            original = layout.parent as android.widget.HorizontalScrollView
            original.scrollTo(layout.width, 0)
            originalScroll = original.scrollX
            assertTrue(originalScroll > 0)
            source.value += "\n\n已完成"
            streaming.value = false
        }
        awaitMarkdown { views -> views.any { it.text.toString() == "已完成" } }
        composeRule.runOnIdle {
            val header = renderedViews().first { it.text.toString() == "A" }
            val current = header.parent.parent.parent as android.widget.HorizontalScrollView
            assertTrue("settling must not recreate the native table", current === original)
            assertEquals(originalScroll, current.scrollX)
        }
    }

    @Test fun arrivingRowsReplaceTableCellsWithoutLeavingOldViews() {
        val source = mutableStateOf("A|B\n---|---\nold|one")
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            composeRule.activity.setContent { MaterialTheme { NativeMarkdown(source.value, streaming = true) } }
        }
        awaitMarkdown { views -> views.any { it.text.toString() == "old" } }
        composeRule.runOnIdle { source.value = "A|B\n---|---\nnew|two\nnext|three" }
        awaitMarkdown { views -> views.any { it.text.toString() == "new" } && views.any { it.text.toString() == "next" } && views.none { it.text.toString() == "old" } }
    }

    @Test fun malformedTableStaysProseInsteadOfInventingCells() {
        show("A|B\n--x|---\nleft|right")
        awaitMarkdown { views -> views.any { it.text.toString().contains("left|right") } }
        assertTrue(renderedViews().none { it.parent is android.widget.TableRow })
    }

    @Test fun tablesInsideFencedCodeRemainLiteralCodePanels() {
        show("```text\nA|B\n---|---\nleft|right\n```")
        composeRule.onNodeWithText("A|B\n---|---\nleft|right\n").assertExists()
        assertTrue(renderedViews().none { it.parent is android.widget.TableRow })
    }

    @Test fun nestedListsUseIndependentContainersAndParserOrdinals() {
        show("7. Parent\n   - Child\n     1. Grandchild\n42. Next")
        awaitMarkdown { views -> views.any { it.text.toString() == "Grandchild" } }
        composeRule.onAllNodesWithTag("markdown-list", useUnmergedTree = true).assertCountEquals(3)
        composeRule.onNodeWithText("7.", useUnmergedTree = true).assertExists()
        composeRule.onNodeWithText("8.", useUnmergedTree = true).assertExists()
        composeRule.onNodeWithText("42.", useUnmergedTree = true).assertDoesNotExist()
        assertTrue(renderedViews().none { view ->
            val s = view.text
            s is Spanned && s.getSpans(0, s.length, Any::class.java).any { it.javaClass.name.contains("BulletListItemSpan") }
        })
    }

    @Test fun nestedQuotesAndListsDoNotDoubleApplyTextViewContainerSpans() {
        show("> Outer\n>\n> > - **[label][ref]** \\(x\\)\n\n[ref]: https://example.invalid/ref")
        awaitMarkdown { views -> views.any { view ->
            val s = view.text
            s is Spanned && s.toString().contains("label") &&
                s.getSpans(0, s.length, AsyncDrawableSpan::class.java).any { it.drawable.result != null }
        } }
        composeRule.onAllNodesWithTag("markdown-quote", useUnmergedTree = true).assertCountEquals(2)
        composeRule.onAllNodesWithTag("markdown-list", useUnmergedTree = true).assertCountEquals(1)
        val s = renderedViews().first { it.text.toString().contains("label") }.text as Spanned
        val spans = s.getSpans(0, s.length, Any::class.java)
        assertTrue(spans.any { it.javaClass.name.contains("Link") })
        assertTrue(spans.any { it.javaClass.name.contains("StrongEmphasis") })
        assertTrue(spans.none { it.javaClass.name.contains("BlockQuoteSpan") || it.javaClass.name.contains("BulletListItemSpan") })
    }

    @Test fun parsedTaskStatesAreReadOnlyAndRetainNestedContent() {
        show("- [x] Finished\n  - Nested\n- [ ] Pending")
        awaitMarkdown { views -> listOf("Finished", "Nested", "Pending").all { label -> views.any { it.text.toString() == label } } }
        val tasks = composeRule.onAllNodes(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Checkbox), useUnmergedTree = true)
        tasks.assertCountEquals(2)
        tasks[0].assertHasNoClickAction()
        tasks[1].assertHasNoClickAction()
        composeRule.onAllNodes(SemanticsMatcher.expectValue(SemanticsProperties.ToggleableState, androidx.compose.ui.state.ToggleableState.On), useUnmergedTree = true).assertCountEquals(1)
        composeRule.onAllNodes(SemanticsMatcher.expectValue(SemanticsProperties.ToggleableState, androidx.compose.ui.state.ToggleableState.Off), useUnmergedTree = true).assertCountEquals(1)
    }

    @Test fun tableWithinQuoteRetainsItsContainerAndUsesNativeCells() {
        show("> A|B\n> ---|---\n> left|right")
        awaitMarkdown { views -> listOf("A", "B", "left", "right").all { value ->
            views.any { it.parent is android.widget.TableRow && it.text.toString() == value }
        } }
        composeRule.onAllNodesWithTag("markdown-quote", useUnmergedTree = true).assertCountEquals(1)
        assertTrue(renderedViews().none { view ->
            val value = view.text
            value is Spanned && value.getSpans(0, value.length, Any::class.java).any {
                it.javaClass.name.contains("TableRowSpan") || it.javaClass.name.contains("BlockQuoteSpan")
            }
        })
    }

    @Test fun tableInOrderedListQuoteKeepsCustomContainersAndSharedColumnGeometry() {
        val longCell = "long-".repeat(30)
        show("7. > A|B|C\n   > ---|---|---\n   > $longCell|$longCell|$longCell\n8. after")
        awaitMarkdown { views -> views.count { it.parent is android.widget.TableRow && it.text.toString() == longCell } == 3 &&
            views.any { it.text.toString() == "after" } }
        composeRule.onAllNodesWithTag("markdown-quote", useUnmergedTree = true).assertCountEquals(1)
        composeRule.onAllNodesWithTag("markdown-list", useUnmergedTree = true).assertCountEquals(1)
        composeRule.onNodeWithText("7.", useUnmergedTree = true).assertExists()
        composeRule.onNodeWithText("8.", useUnmergedTree = true).assertExists()
        composeRule.runOnIdle {
            val layout = renderedViews().first { it.text.toString() == "A" }.parent.parent as android.widget.TableLayout
            val scroll = layout.parent as android.widget.HorizontalScrollView
            assertTrue(scroll.width > 0 && scroll.width < composeRule.activity.window.decorView.width)
            assertTrue(layout.width > scroll.width)
            val header = layout.getChildAt(0) as android.widget.TableRow
            val body = layout.getChildAt(1) as android.widget.TableRow
            for (column in 0 until header.childCount) assertTrue(header.getChildAt(column).width == body.getChildAt(column).width)
            scroll.scrollTo(layout.width, 0)
            assertTrue(scroll.scrollX > 0)
        }
    }

    @Test fun nestedTableCellsKeepMathReferenceEmphasisAndLiteralCode() {
        show("> - Math|Code\n>   ---|---\n>   **[\\(|x|\\)][ref]**|`${'$'}y${'$'}`\n\n[ref]: https://example.invalid/ref")
        awaitMarkdown { views -> views.any { view ->
            val value = view.text
            view.parent is android.widget.TableRow && value is Spanned &&
                value.getSpans(0, value.length, AsyncDrawableSpan::class.java).let { spans ->
                    spans.size == 1 && spans.single().drawable.result != null
                } && value.getSpans(0, value.length, Any::class.java).let { spans ->
                    spans.any { it.javaClass.name.contains("Link") } && spans.any { it.javaClass.name.contains("StrongEmphasis") }
                }
        } && views.any { it.parent is android.widget.TableRow && it.text.toString() == "${'$'}y${'$'}" } }
        assertTrue(renderedViews().none { it.text.toString().contains("SOCRATESMATHPIPE") })
    }

    @Test fun nestedTableOverlongMathStillFallsBackPerCell() {
        val body = "x".repeat(com.socrates.android.ui.MarkdownTableMath.MAX_MATH_LENGTH + 1)
        show("- Math|Other\n  ---|---\n  \\($body\\)|${'$'}y${'$'}")
        val literal = "${'$'}${'$'}$body${'$'}${'$'}"
        awaitMarkdown { views -> views.any { it.parent is android.widget.TableRow && it.text.toString() == literal } &&
            views.any { view ->
                val value = view.text
                view.parent is android.widget.TableRow && value is Spanned &&
                    value.getSpans(0, value.length, AsyncDrawableSpan::class.java).let { spans ->
                        spans.size == 1 && spans.single().drawable.result != null
                    }
            }
        }
        val value = renderedViews().first { it.text.toString() == literal }.text as Spanned
        assertTrue(value.getSpans(0, value.length, AsyncDrawableSpan::class.java).isEmpty())
    }

    @Test fun streamingNestedTableReplacementDoesNotLeaveCellsOrHostsBehind() {
        val source = mutableStateOf("> - A|B\n>   ---|---\n>   old|one")
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            composeRule.activity.setContent { MaterialTheme { NativeMarkdown(source.value, streaming = true) } }
        }
        awaitMarkdown { views -> views.any { it.parent is android.widget.TableRow && it.text.toString() == "old" } }
        composeRule.runOnIdle { source.value = "> - A|B\n>   ---|---\n>   new|two\n>   next|three" }
        awaitMarkdown { views -> views.none { it.text.toString() == "old" } &&
            listOf("new", "next").all { label -> views.any { it.parent is android.widget.TableRow && it.text.toString() == label } } }
        composeRule.runOnIdle { source.value = "> - replacement" }
        awaitMarkdown { views -> views.any { it.text.toString() == "replacement" } && views.none { it.parent is android.widget.TableRow } }
        composeRule.onAllNodesWithTag("markdown-quote", useUnmergedTree = true).assertCountEquals(1)
        composeRule.onAllNodesWithTag("markdown-list", useUnmergedTree = true).assertCountEquals(1)
    }

    @Test fun malformedAndCodeTableTextInsideContainersDoesNotInventNativeCells() {
        show("> A|B\n> --x|---\n> left|right\n\n- ~~~text\n  C|D\n  ---|---\n  code|literal\n  ~~~")
        awaitMarkdown { views -> views.any { it.text.toString().contains("left|right") } &&
            views.any { it.text.toString().contains("code|literal") } }
        assertTrue(renderedViews().none { it.parent is android.widget.TableRow })
    }

    @Test fun streamingContainerReplacementReleasesPreviousLeafViews() {
        val source = mutableStateOf("> - old \\(x\\)")
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            composeRule.activity.setContent { MaterialTheme { NativeMarkdown(source.value, streaming = true) } }
        }
        awaitMarkdown { views -> views.any { it.text.toString().contains("old") } }
        composeRule.runOnIdle { source.value = "- new\n  > replacement \\(y\\)" }
        awaitMarkdown { views -> views.none { it.text.toString().contains("old") } && views.any { it.text.toString().contains("replacement") } }
        composeRule.onAllNodesWithTag("markdown-quote", useUnmergedTree = true).assertCountEquals(1)
        composeRule.onAllNodesWithTag("markdown-list", useUnmergedTree = true).assertCountEquals(1)
    }

    @Test fun settledSoftBreaksRenderAsNewlinesWithoutLosingInlineSpans() {
        show("第一行🙂\n**第二行**\n[第三行](https://example.invalid)")
        awaitMarkdown { views -> views.any { it.text.toString() == "第一行🙂\n第二行\n第三行" } }
        val text = renderedViews().first { it.text.toString().contains("第一行🙂") }.text as Spanned
        assertTrue(text.getSpans(0, text.length, Any::class.java).any { it.javaClass.name.contains("StrongEmphasis") })
        assertTrue(text.getSpans(0, text.length, Any::class.java).any { it.javaClass.name.contains("Link") })
    }

    @Test fun streamingAndSettledSoftBreakTextMatchesAcrossUpdates() {
        val source = mutableStateOf("first\nsec")
        val streaming = mutableStateOf(true)
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            composeRule.activity.setContent { MaterialTheme { NativeMarkdown(source.value, streaming = streaming.value) } }
        }
        awaitMarkdown { views -> views.any { it.text.toString() == "first\nsec" } }
        composeRule.runOnIdle { source.value = "first\nsecond\nthird" }
        awaitMarkdown { views -> views.any { it.text.toString() == "first\nsecond\nthird" } }
        composeRule.runOnIdle { streaming.value = false }
        awaitMarkdown { views -> views.any { it.text.toString() == "first\nsecond\nthird" } }
    }

    @Test fun nestedContainerSoftBreaksStayWithinTheirLeafTextView() {
        show("> - first\n>   second\n> - next\n>   final")
        awaitMarkdown { views -> views.any { it.text.toString() == "first\nsecond" } &&
            views.any { it.text.toString() == "next\nfinal" } }
        composeRule.onAllNodesWithTag("markdown-quote", useUnmergedTree = true).assertCountEquals(1)
        composeRule.onAllNodesWithTag("markdown-list", useUnmergedTree = true).assertCountEquals(1)
    }

    @Test fun explicitHardBreaksAreNotDoubledBySoftBreakPlugin() {
        show("one  \ntwo\\\nthree\nfour")
        awaitMarkdown { views -> views.any { it.text.toString() == "one\ntwo\nthree\nfour" } }
    }

    @Test fun softBreakPluginDoesNotTurnInlineCodeNewlinesIntoVisualBreaks() {
        show("`first\nsecond`\nthird")
        awaitMarkdown { views -> views.any { it.text.toString() == "first second\nthird" } }
    }

    @Test fun fencedIntelligentUiPromptReachesComposerCallback() {
        var prompted = ""
        val markdown = """```sui
{"id":"root","type":"panel","title":"测试面板"}
{"id":"prompt","type":"button","parent":"root","label":"填写提示词","action":{"type":"prompt","prompt":"面板生成的提示词"}}
```""".trimIndent()
        show(markdown, onPrompt = { prompted = it })
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("填写提示词").fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithText("填写提示词").performClick()
        composeRule.waitForIdle()
        assertEquals("面板生成的提示词", prompted)
    }

    @Test fun intelligentUiControlStateSurvivesStreamingPatchAndReachesWidgetContext() {
        val initial = """{"id":"root","type":"panel","title":"实验"}
{"id":"choice","type":"choice","parent":"root","label":"难度","bind":"difficulty","value":"standard","options":[{"value":"standard","label":"标准"},{"value":"advanced","label":"高级"}]}""".trimIndent()
        val patched = initial + "\n" + """{"id":"note","type":"text","parent":"root","text":"补丁新增说明"}"""
        val sourceState = mutableStateOf(initial)
        AndroidWidgetContext.clear()
        try {
            InstrumentationRegistry.getInstrumentation().runOnMainSync {
                composeRule.activity.setContent {
                    MaterialTheme {
                        val current = sourceState.value
                        val document = remember(current) { parseIntelligentUiDocument(current)!! }
                        IntelligentUiDocument(document)
                    }
                }
            }
            composeRule.waitUntil(timeoutMillis = 10_000) {
                composeRule.onAllNodesWithText("高级").fetchSemanticsNodes().isNotEmpty()
            }
            composeRule.onNodeWithText("高级").performClick()
            composeRule.waitUntil(timeoutMillis = 10_000) {
                AndroidWidgetContext.instruction().contains("难度: 高级")
            }

            InstrumentationRegistry.getInstrumentation().runOnMainSync { sourceState.value = patched }
            composeRule.waitUntil(timeoutMillis = 10_000) {
                composeRule.onAllNodesWithText("补丁新增说明").fetchSemanticsNodes().isNotEmpty()
            }
            composeRule.waitForIdle()

            org.junit.Assert.assertTrue(AndroidWidgetContext.instruction().contains("难度: 高级"))

            composeRule.onNodeWithText("重置参数").performClick()
            composeRule.waitUntil(timeoutMillis = 10_000) { AndroidWidgetContext.instruction().isEmpty() }
        } finally {
            AndroidWidgetContext.clear()
        }
    }

    @Test fun intelligentSurfaceResolvesToolRecordReferences() {
        val output = JSONObject().put("answer", "来自工具结果")
        val call = JSONObject()
            .put("id", "call-1")
            .put("name", "render_intelligent_ui")
            .put("status", "completed")
            .put("output", output)
        val nodes = listOf(
            JSONObject().put("id", "root").put("type", "text")
                .put("text", JSONObject().put("tool", "call-1").put("path", "output.answer")),
        )
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            composeRule.activity.setContent {
                MaterialTheme { ToolActivityCard(call, nodes, toolRecords = listOf(call)) }
            }
        }
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("来自工具结果", substring = true).fetchSemanticsNodes().isNotEmpty()
        }
    }

    @Test fun intelligentPanelCrowdedBadgesDoNotHideReset() {
        val badges = (1..5).joinToString("\n") { index ->
            """{"id":"badge${'$'}index","type":"badge","parent":"root","label":"非常长的状态标签${'$'}index"}"""
        }
        val source = """{"id":"root","type":"panel","title":"拥挤面板"}
${'$'}badges
{"id":"toggle","type":"toggle","parent":"root","label":"启用","bind":"enabled"}""".trimIndent()
        AndroidWidgetContext.clear()
        try {
            InstrumentationRegistry.getInstrumentation().runOnMainSync {
                composeRule.activity.setContent {
                    MaterialTheme { IntelligentUiDocument(parseIntelligentUiDocument(source)!!) }
                }
            }
            composeRule.waitUntil(timeoutMillis = 10_000) {
                composeRule.onAllNodesWithTag("intelligent-toggle").fetchSemanticsNodes().isNotEmpty()
            }
            composeRule.onNodeWithTag("intelligent-toggle").performClick()
            composeRule.waitUntil(timeoutMillis = 10_000) {
                composeRule.onAllNodesWithText("重置参数").fetchSemanticsNodes().isNotEmpty()
            }
            composeRule.onNodeWithText("重置参数").assertIsDisplayed()
        } finally {
            AndroidWidgetContext.clear()
        }
    }

    @Test fun intelligentGridRootKeepsResetVisibleAfterControlEdit() {
        val source = """{"id":"root","type":"grid","columns":2}
{"id":"toggle","type":"toggle","parent":"root","label":"启用","bind":"enabled"}""".trimIndent()
        AndroidWidgetContext.clear()
        try {
            InstrumentationRegistry.getInstrumentation().runOnMainSync {
                composeRule.activity.setContent {
                    MaterialTheme { IntelligentUiDocument(parseIntelligentUiDocument(source)!!) }
                }
            }
            composeRule.waitUntil(timeoutMillis = 10_000) {
                composeRule.onAllNodesWithTag("intelligent-toggle").fetchSemanticsNodes().isNotEmpty()
            }
            composeRule.onNodeWithTag("intelligent-toggle").performClick()
            composeRule.waitUntil(timeoutMillis = 10_000) {
                composeRule.onAllNodesWithText("重置参数").fetchSemanticsNodes().isNotEmpty()
            }
            composeRule.onNodeWithText("重置参数").assertIsDisplayed()
        } finally {
            AndroidWidgetContext.clear()
        }
    }

    @Test fun unboundIntelligentUiTabsSwitchLocally() {
        val source = """{"id":"root","type":"panel","title":"视图"}
{"id":"tabs","type":"tabs","parent":"root","tabs":[{"id":"one","label":"第一"},{"id":"two","label":"第二"}]}
{"id":"oneText","type":"text","parent":"tabs","tab":"one","text":"第一内容"}
{"id":"twoText","type":"text","parent":"tabs","tab":"two","text":"第二内容"}""".trimIndent()
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            composeRule.activity.setContent {
                MaterialTheme { IntelligentUiDocument(parseIntelligentUiDocument(source)!!) }
            }
        }
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("第一内容").fetchSemanticsNodes().isNotEmpty()
        }
        AndroidWidgetContext.clear()
        composeRule.onNodeWithText("第二").performClick()
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("第二内容").fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.waitUntil(timeoutMillis = 10_000) { AndroidWidgetContext.instruction().contains("第二") }
        composeRule.waitForIdle()
        assertEquals(0, composeRule.onAllNodesWithText("第一内容").fetchSemanticsNodes().size)
        composeRule.onNodeWithContentDescription("展开选项卡").performClick()
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodesWithContentDescription("关闭选项卡").fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithText("第二内容").assertIsDisplayed()
        composeRule.onNodeWithContentDescription("关闭选项卡").performClick()
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodesWithContentDescription("展开选项卡").fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithText("第二内容").assertIsDisplayed()
        assertEquals(0, composeRule.onAllNodesWithText("第一内容").fetchSemanticsNodes().size)
        AndroidWidgetContext.clear()
    }



    @Test fun invalidIntelligentUiOffersAiRepairAndSourceDisclosure() {
        var prompted = ""
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            composeRule.activity.setContent {
                MaterialTheme {
                    com.socrates.android.ui.IntelligentUiSurface("{not-json", onPrompt = { prompted = it })
                }
            }
        }
        composeRule.onNodeWithText("该交互结果无法显示。").assertIsDisplayed()
        composeRule.onNodeWithText("查看源数据").performClick()
        composeRule.onNodeWithText("{not-json").assertIsDisplayed()
        composeRule.onNodeWithText("让 AI 修复").performClick()
        composeRule.waitForIdle()
        assertTrue(prompted.contains("render_intelligent_ui"))
    }

    @Test fun intelligentUiMediaNodesRenderImagesFieldsAndEntityActions() {
        val source = """{"id":"root","type":"panel","title":"媒体"}
{"id":"media","type":"image","parent":"root","src":"https://images.example.test/diagram.png","alt":"示意图","caption":"图示说明 ${'$'}x^2${'$'}"}
{"id":"entity","type":"entity","parent":"root","title":"**居里夫人**","subtitle":"物理学家","description":"两获诺贝尔奖","image":"https://images.example.test/marie.png","fields":[{"label":"领域","value":"放射化学"}],"actionLabel":"继续 **了解**","action":{"type":"prompt","prompt":"继续介绍居里夫人"}}
{"id":"gallery","type":"image-gallery","parent":"root","label":"图片集","columns":"NaN","images":[{"src":"https://images.example.test/one.png","alt":"第一张","caption":"第一 **说明**"},{"src":"https://images.example.test/two.png","alt":"第二张","caption":"第二说明","sourceUrl":"https://example.test/source"}]}""".trimIndent()
        var prompted = ""
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            composeRule.activity.setContent {
                MaterialTheme {
                    CompositionLocalProvider(LocalIntelligentImageLoader provides { _: String ->
                        Bitmap.createBitmap(32, 24, Bitmap.Config.ARGB_8888)
                    }) {
                        IntelligentUiDocument(parseIntelligentUiDocument(source)!!, onPrompt = { prompted = it })
                    }
                }
            }
        }
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("居里夫人").fetchSemanticsNodes().isNotEmpty() &&
                composeRule.onAllNodesWithText("第一 说明").fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithText("图示说明", substring = true).assertIsDisplayed()
        composeRule.waitUntil(timeoutMillis = 10_000) {
            renderedViews().any { view ->
                val spanned = view.text as? Spanned ?: return@any false
                spanned.getSpans(0, spanned.length, AsyncDrawableSpan::class.java)
                    .any { it.javaClass.name.contains("JLatex") && it.drawable.result != null }
            }
        }
        val singleImage = composeRule.onNodeWithContentDescription("示意图").fetchSemanticsNode().boundsInRoot
        assertEquals((32f * composeRule.density.density).toDouble(), singleImage.width.toDouble(), 2.0)
        composeRule.onNodeWithText("放射化学").assertIsDisplayed()
        val firstTile = composeRule.onNodeWithContentDescription("第一张").fetchSemanticsNode().boundsInRoot
        val secondTile = composeRule.onNodeWithContentDescription("第二张").fetchSemanticsNode().boundsInRoot
        assertEquals(firstTile.top.toDouble(), secondTile.top.toDouble(), 1.0)
        assertTrue(secondTile.left > firstTile.left)
        composeRule.onNodeWithText("继续 了解").performClick()
        composeRule.waitForIdle()
        assertEquals("继续介绍居里夫人", prompted)
        composeRule.onNodeWithContentDescription("第一张").performClick()
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodesWithText("关闭").fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithText("关闭").performClick()
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodesWithText("关闭").fetchSemanticsNodes().isEmpty()
        }
    }


    @Test fun arrivingImageSearchGalleryAutoOpensTheToolCard() {
        val callState = mutableStateOf(JSONObject().put("id", "img-live").put("name", "image_search").put("status", "running"))
        val surfaceState = mutableStateOf(listOf<JSONObject>())
        val gallery = JSONObject("""{"id":"images","type":"image-gallery","images":[{"src":"https://images.example.test/one.png","alt":"第一张","caption":"到来的图片"}]}""")
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            composeRule.activity.setContent {
                MaterialTheme {
                    CompositionLocalProvider(LocalIntelligentImageLoader provides { _: String ->
                        Bitmap.createBitmap(32, 24, Bitmap.Config.ARGB_8888)
                    }) {
                        ToolActivityCard(callState.value, surfaceState.value)
                    }
                }
            }
        }
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodesWithText("检索图片", substring = true).fetchSemanticsNodes().isNotEmpty()
        }
        assertEquals(0, composeRule.onAllNodesWithText("到来的图片").fetchSemanticsNodes().size)

        InstrumentationRegistry.getInstrumentation().runOnMainSync { surfaceState.value = listOf(gallery) }
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodesWithText("到来的图片").fetchSemanticsNodes().isNotEmpty()
        }

        composeRule.onNodeWithText("检索图片", substring = true).performClick()
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodesWithText("到来的图片").fetchSemanticsNodes().isEmpty()
        }
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            callState.value = JSONObject(callState.value.toString()).put("status", "completed")
        }
        composeRule.waitForIdle()
        assertEquals(0, composeRule.onAllNodesWithText("到来的图片").fetchSemanticsNodes().size)
    }

    @Test fun intelligentUiStepsRenderBothTitleAndWorkedBody() {
        val source = """{"id":"root","type":"panel","title":"推导"}
{"id":"steps","type":"steps","parent":"root","items":[{"title":"代入数值","content":"把 x=2 代入原式，得到 **4**。"}]}""".trimIndent()
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            composeRule.activity.setContent {
                MaterialTheme { IntelligentUiDocument(parseIntelligentUiDocument(source)!!) }
            }
        }
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("代入数值", substring = true).fetchSemanticsNodes().isNotEmpty() &&
                composeRule.onAllNodesWithText("把 x=2 代入原式", substring = true).fetchSemanticsNodes().isNotEmpty()
        }
    }

    @Test fun nonFiniteSliderStateFallsBackWithoutCrashing() {
        val source = """{"id":"root","type":"panel","title":"滑杆","state":{"gain":"NaN"}}
{"id":"slider","type":"slider","parent":"root","label":"增益","bind":"gain","min":0,"max":100}""".trimIndent()
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            composeRule.activity.setContent {
                MaterialTheme { IntelligentUiDocument(parseIntelligentUiDocument(source)!!) }
            }
        }
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithTag("intelligent-slider").fetchSemanticsNodes().isNotEmpty() &&
                composeRule.onAllNodesWithText("0").fetchSemanticsNodes().isNotEmpty()
        }
    }

    @Test fun invertedSliderRangeFallsBackToMinimumWithoutCrashing() {
        val source = """{"id":"root","type":"panel","title":"滑杆"}
{"id":"slider","type":"slider","parent":"root","label":"增益","bind":"gain","min":10,"max":5}""".trimIndent()
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            composeRule.activity.setContent {
                MaterialTheme { IntelligentUiDocument(parseIntelligentUiDocument(source)!!) }
            }
        }
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithTag("intelligent-slider").fetchSemanticsNodes().isNotEmpty() &&
                composeRule.onAllNodesWithText("10").fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithTag("intelligent-slider").assertIsDisplayed()
    }

    @Test fun checkedToggleStartsOnAndReturningPublishesNoWidgetEdit() {
        val source = """{"id":"root","type":"panel","title":"开关"}
{"id":"toggle","type":"toggle","parent":"root","label":"启用","bind":"enabled","checked":true}""".trimIndent()
        AndroidWidgetContext.clear()
        try {
            InstrumentationRegistry.getInstrumentation().runOnMainSync {
                composeRule.activity.setContent {
                    MaterialTheme { IntelligentUiDocument(parseIntelligentUiDocument(source)!!) }
                }
            }
            composeRule.waitUntil(timeoutMillis = 10_000) {
                composeRule.onAllNodesWithTag("intelligent-toggle").fetchSemanticsNodes().isNotEmpty()
            }
            composeRule.onNodeWithTag("intelligent-toggle").assertIsOn()
            composeRule.waitUntil(timeoutMillis = 10_000) { AndroidWidgetContext.instruction().isEmpty() }

            composeRule.onNodeWithTag("intelligent-toggle").performClick()
            composeRule.waitUntil(timeoutMillis = 10_000) { AndroidWidgetContext.instruction().contains("启用: false") }
            composeRule.onNodeWithTag("intelligent-toggle").assertIsOff()
            composeRule.onNodeWithTag("intelligent-toggle").performClick()
            composeRule.waitUntil(timeoutMillis = 10_000) { AndroidWidgetContext.instruction().isEmpty() }
            composeRule.onNodeWithTag("intelligent-toggle").assertIsOn()
        } finally {
            AndroidWidgetContext.clear()
        }
    }

    @Test fun returningImplicitControlDefaultsPublishesNoWidgetEdit() {
        val source = """{"id":"root","type":"panel","title":"隐式默认"}
{"id":"toggle","type":"toggle","parent":"root","label":"启用","bind":"enabled"}
{"id":"tabs","type":"tabs","parent":"root","bind":"tab","tabs":[{"id":"one","label":"第一"},{"id":"two","label":"第二"}]}
{"id":"oneText","type":"text","parent":"tabs","tab":"one","text":"第一内容"}
{"id":"twoText","type":"text","parent":"tabs","tab":"two","text":"第二内容"}""".trimIndent()
        AndroidWidgetContext.clear()
        try {
            InstrumentationRegistry.getInstrumentation().runOnMainSync {
                composeRule.activity.setContent {
                    MaterialTheme { IntelligentUiDocument(parseIntelligentUiDocument(source)!!) }
                }
            }
            composeRule.waitUntil(timeoutMillis = 10_000) {
                composeRule.onAllNodesWithText("启用").fetchSemanticsNodes().isNotEmpty()
            }

            composeRule.onNodeWithTag("intelligent-toggle").performClick()
            composeRule.waitUntil(timeoutMillis = 10_000) { AndroidWidgetContext.instruction().contains("启用: true") }
            composeRule.onNodeWithText("重置参数").assertIsDisplayed()
            composeRule.onNodeWithTag("intelligent-toggle").performClick()
            composeRule.waitUntil(timeoutMillis = 10_000) { AndroidWidgetContext.instruction().isEmpty() }
            composeRule.onAllNodesWithText("重置参数").assertCountEquals(0)

            composeRule.onNodeWithText("第二").performClick()
            composeRule.waitUntil(timeoutMillis = 10_000) { AndroidWidgetContext.instruction().contains("第二") }
            composeRule.onNodeWithText("重置参数").assertIsDisplayed()
            composeRule.onNodeWithText("第一").performClick()
            composeRule.waitUntil(timeoutMillis = 10_000) { AndroidWidgetContext.instruction().isEmpty() }
            composeRule.onAllNodesWithText("重置参数").assertCountEquals(0)
        } finally {
            AndroidWidgetContext.clear()
        }
    }

    @Test fun intelligentControlLabelsRenderInlineMarkdownAndMath() {
        val source = """{"id":"root","type":"panel","title":"控件"}
{"id":"toggle","type":"toggle","parent":"root","label":"启用 ${'$'}x^2${'$'}","bind":"enabled"}
{"id":"badge","type":"badge","parent":"root","label":"**重点** [来源](https://example.test)"}
{"id":"table","type":"table","parent":"root","columns":[{"key":"formula","label":"公式"}],"rows":[{"formula":"${'$'}x^2${'$'}"}]}""".trimIndent()
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            composeRule.activity.setContent {
                MaterialTheme { IntelligentUiDocument(parseIntelligentUiDocument(source)!!) }
            }
        }
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("重点", substring = true).fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.waitUntil(timeoutMillis = 10_000) {
            renderedViews().any { view ->
                val spanned = view.text as? Spanned ?: return@any false
                spanned.getSpans(0, spanned.length, AsyncDrawableSpan::class.java)
                    .any { it.javaClass.name.contains("JLatex") && it.drawable.result != null }
            }
        }
        assertEquals(0, composeRule.onAllNodesWithText("${'$'}x^2${'$'}", substring = true).fetchSemanticsNodes().size)
        assertTrue(renderedViews().any { it.text?.contains("来源") == true && it.movementMethod != null && it.isFocusable })
    }

    @Test fun richAccordionTitleTapStillTogglesSection() {
        val source = """{"id":"root","type":"accordion","items":[{"title":"**加粗标题**","content":"展开后的解释","defaultOpen":false}]}""".trimIndent()
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            composeRule.activity.setContent {
                MaterialTheme { IntelligentUiDocument(parseIntelligentUiDocument(source)!!) }
            }
        }
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("加粗标题", substring = true).fetchSemanticsNodes().isNotEmpty()
        }
        assertEquals(0, composeRule.onAllNodesWithText("展开后的解释", substring = true).fetchSemanticsNodes().size)
        composeRule.onNodeWithText("加粗标题", substring = true).performTouchInput { click(center) }
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("展开后的解释", substring = true).fetchSemanticsNodes().isNotEmpty()
        }
    }

    @Test fun accordionBlankSpaceAfterTrailingLinkStillTogglesSection() {
        val source = """{"id":"root","type":"accordion","items":[{"title":"打开 [链接](https://example.test)","content":"链接旁展开内容","defaultOpen":false}]}""".trimIndent()
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            composeRule.activity.setContent {
                MaterialTheme { IntelligentUiDocument(parseIntelligentUiDocument(source)!!) }
            }
        }
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("链接", substring = true).fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithText("链接", substring = true).performTouchInput { click(center) }
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("链接旁展开内容", substring = true).fetchSemanticsNodes().isNotEmpty()
        }
    }

    @Test fun intelligentProgressShowsReadoutAndUselessButtonsDisappear() {
        val source = """{"id":"root","type":"panel","title":"动作"}
{"id":"progress","type":"progress","parent":"root","label":"完成度","value":25,"max":200}
{"id":"fractional","type":"progress","parent":"root","label":"分数进度","value":0.5,"max":0.5}
{"id":"noop","type":"button","parent":"root","label":"无动作"}
{"id":"unlabeled","type":"button","parent":"root","action":{"type":"prompt","prompt":"继续"}}
{"id":"valid","type":"button","parent":"root","label":"继续分析","action":{"type":"prompt","prompt":"继续"}}""".trimIndent()
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            composeRule.activity.setContent {
                MaterialTheme { IntelligentUiDocument(parseIntelligentUiDocument(source)!!) }
            }
        }
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("13%").fetchSemanticsNodes().isNotEmpty() &&
                composeRule.onAllNodesWithText("100%").fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithText("继续分析").assertIsDisplayed()
        assertEquals(1, composeRule.onAllNodesWithTag("intelligent-button").fetchSemanticsNodes().size)
        assertEquals(0, composeRule.onAllNodesWithText("无动作").fetchSemanticsNodes().size)
    }

    @Test fun intelligentPanelGroupsHeaderMetricsAndFooterActions() {
        val source = """{"id":"root","type":"panel","title":"学习面板","description":"实时概览"}
{"id":"badge","type":"badge","parent":"root","label":"Q=5"}
{"id":"m1","type":"metric","parent":"root","label":"准确率","value":"90%"}
{"id":"m2","type":"metric","parent":"root","label":"样本","value":"12"}
{"id":"explanation","type":"text","parent":"root","text":"解释正文"}
{"id":"action","type":"button","parent":"root","label":"继续分析","action":{"type":"prompt","prompt":"继续"}}""".trimIndent()
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            composeRule.activity.setContent {
                MaterialTheme { IntelligentUiDocument(parseIntelligentUiDocument(source)!!) }
            }
        }
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("继续分析").fetchSemanticsNodes().isNotEmpty()
        }
        val titleBounds = composeRule.onNodeWithText("学习面板").fetchSemanticsNode().boundsInRoot
        val badgeBounds = composeRule.onNodeWithText("Q=5").fetchSemanticsNode().boundsInRoot
        assertTrue(badgeBounds.left > titleBounds.left)
        assertTrue(badgeBounds.top < composeRule.onNodeWithText("准确率").fetchSemanticsNode().boundsInRoot.top)
        val firstMetricTop = composeRule.onNodeWithText("准确率").fetchSemanticsNode().boundsInRoot.top
        val secondMetricTop = composeRule.onNodeWithText("样本").fetchSemanticsNode().boundsInRoot.top
        assertEquals(firstMetricTop.toDouble(), secondMetricTop.toDouble(), 1.0)
        val explanationBottom = composeRule.onNodeWithText("解释正文").fetchSemanticsNode().boundsInRoot.bottom
        val actionTop = composeRule.onNodeWithText("继续分析").fetchSemanticsNode().boundsInRoot.top
        assertTrue(actionTop >= explanationBottom)
    }

    @Test fun intelligentCalloutRendersNestedChildren() {
        val source = """{"id":"root","type":"panel","title":"容器"}
{"id":"callout","type":"callout","parent":"root","title":"提示","text":"先看这里"}
{"id":"nested","type":"text","parent":"callout","text":"嵌套内容"}""".trimIndent()
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            composeRule.activity.setContent {
                MaterialTheme { IntelligentUiDocument(parseIntelligentUiDocument(source)!!) }
            }
        }
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("嵌套内容").fetchSemanticsNodes().isNotEmpty()
        }
    }

    @Test fun blankIntelligentTableCellsKeepTheirColumnSlot() {
        val source = """{"id":"root","type":"panel","title":"表格"}
{"id":"table","type":"table","parent":"root","columns":[{"key":"a","label":"甲列"},{"key":"b","label":"乙列"}],"rows":[{"a":"","b":"右侧值"}]}""".trimIndent()
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            composeRule.activity.setContent {
                MaterialTheme { IntelligentUiDocument(parseIntelligentUiDocument(source)!!) }
            }
        }
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("右侧值").fetchSemanticsNodes().isNotEmpty()
        }
        val headerLeft = composeRule.onNodeWithText("乙列").fetchSemanticsNode().boundsInRoot.left
        val valueLeft = composeRule.onNodeWithText("右侧值").fetchSemanticsNode().boundsInRoot.left
        assertEquals(headerLeft.toDouble(), valueLeft.toDouble(), 1.0)
    }

    @Test fun intelligentChoicesAndTabsUseOnlyBoundedValidEntries() {
        val options = (1..9).joinToString(",") { """{"value":"o$it","label":"选$it"}""" }
        val source = """{"id":"root","type":"panel","title":"边界"}
{"id":"choice","type":"choice","parent":"root","label":"选择","bind":"choice","options":[$options]}
{"id":"tabs","type":"tabs","parent":"root","tabs":[{"id":"one","label":"有效"},{"id":"bad id","label":"无效"},{"id":"one","label":"重复"}]}
{"id":"body","type":"text","parent":"tabs","tab":"one","text":"有效内容"}""".trimIndent()
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            composeRule.activity.setContent {
                MaterialTheme { IntelligentUiDocument(parseIntelligentUiDocument(source)!!) }
            }
        }
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithText("选8").fetchSemanticsNodes().isNotEmpty() &&
                composeRule.onAllNodesWithText("有效内容").fetchSemanticsNodes().isNotEmpty()
        }
        assertEquals(0, composeRule.onAllNodesWithText("选9").fetchSemanticsNodes().size)
        assertEquals(0, composeRule.onAllNodesWithText("无效").fetchSemanticsNodes().size)
        assertEquals(0, composeRule.onAllNodesWithText("重复").fetchSemanticsNodes().size)
    }

    private fun isLatexDrawableSpan(span: Any): Boolean {
        val name = span.javaClass.name
        return name.contains("JLatexMathSpan") || name.contains("AsyncDrawableSpan") ||
            (name.contains("DrawableSpan") && name.contains("latex", ignoreCase = true))
    }
}
