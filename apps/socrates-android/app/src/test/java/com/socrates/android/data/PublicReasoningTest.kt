package com.socrates.android.data

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PublicReasoningTest {
    @Test fun webHistoryPrefersLatestPublicSummaryAndOnlyCountsReasoning() {
        val wire = JSONObject("""
            {"reasoningContent":"private","publicReasoningSummary":"legacy",
              "reasoningDurationMs":40000,
              "turnRuntime":{"version":1,"durationMs":40000,"activities":[
                {"kind":"tool","startedAt":2000,"endedAt":35000},
                {"kind":"reasoning_summary","startedAt":1500,"endedAt":2400,"text":" first "},
                {"kind":"reasoning","startedAt":1000,"endedAt":2100,"text":"private"},
                {"kind":"reasoning_summary","startedAt":3200,"endedAt":3600,"text":" latest "},
                {"kind":"reasoning_summary","text":" "},
                {"kind":"synthesis","startedAt":35000,"endedAt":40000}
              ]}}
        """.trimIndent())
        assertEquals("latest", publicReasoningSummary(wire))
        assertEquals(1800L, publicReasoningDurationMs(wire))
    }

    @Test fun legacyWholeTurnDurationAndPrivateTextAreNeverRenderedAsPublicReasoning() {
        val wire = JSONObject("""{"reasoningContent":"private","reasoningDurationMs":11000}""")
        assertNull(publicReasoningSummary(wire))
        assertNull(publicReasoningDurationMs(wire))
        wire.put("publicReasoningSummary", "Old public summary")
        assertEquals("Old public summary", publicReasoningSummary(wire))
        assertNull(publicReasoningDurationMs(wire))
    }
}
