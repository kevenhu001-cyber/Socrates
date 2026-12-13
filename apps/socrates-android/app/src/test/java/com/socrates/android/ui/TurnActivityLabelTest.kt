package com.socrates.android.ui

import com.socrates.android.data.ChatActivity
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TurnActivityLabelTest {
    @Test fun turnActivityUsesSemanticPublicStates() {
        assertEquals("正在思考", turnActivityLabel(ChatActivity("turn_activity", JSONObject().put("type", "thinking"))))
        assertEquals("正在读取附件", turnActivityLabel(ChatActivity("turn_activity", JSONObject().put("type", "tool").put("toolName", "read_attachment"))))
        assertEquals("正在整理回复", turnActivityLabel(ChatActivity("turn_activity", JSONObject().put("type", "synthesizing"))))
    }

    @Test fun unknownRuntimeEventsDoNotMasqueradeAsToolUse() {
        assertNull(turnActivityLabel(ChatActivity("turn_bound", JSONObject().put("turnId", "turn"))))
        assertNull(turnActivityLabel(ChatActivity("turn_event", JSONObject().put("type", "future"))))
    }

    @Test fun explicitToolEventsKeepHumanReadableLabels() {
        assertEquals("正在搜索网络", turnActivityLabel(ChatActivity("tool_use", JSONObject().put("name", "web_search"))))
        assertEquals("正在整理工具结果", turnActivityLabel(ChatActivity("tool_result", JSONObject().put("id", "tool"))))
    }
}
