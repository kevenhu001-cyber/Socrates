package com.socrates.android.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ChatModePresetsTest {
    @Test fun presetsMirrorWebComposerModes() {
        assertEquals(listOf("image", "research", "site", "write", "analyze", "explore", "study"), ChatModePresets.all.map { it.id })
        assertTrue(ChatModePresets.all.all { it.label.isNotBlank() && it.hint.isNotBlank() && it.example.isNotBlank() && it.instruction.isNotBlank() })
        assertEquals(ChatModePresets.all.size, ChatModePresets.all.map { it.instruction }.toSet().size)
    }

    @Test fun directiveLookupAndSystemPromptMatchFrontendContract() {
        val preset = ChatModePresets.forDirective(ChatModePresets.research.instruction)
        assertNotNull(preset)
        assertEquals("research", preset?.id)
        val prompt = ChatModePresets.systemPrompt(ChatModePresets.research.instruction)
        assertTrue(prompt?.startsWith("[User custom instructions]\n") == true)
        assertTrue(prompt?.contains("start_deep_research") == true)
        assertNull(ChatModePresets.forDirective("not a preset"))
        assertNull(ChatModePresets.systemPrompt(null))
    }

    @Test fun durableOnlyModesAreUnavailableInEphemeralChat() {
        assertFalse(ChatModePresets.research.ephemeral)
        assertFalse(ChatModePresets.site.ephemeral)
        assertTrue(ChatModePresets.all.filterNot { it.id == "research" || it.id == "site" }.all { it.ephemeral })
    }

    @Test fun toolBackedModesCarryTheirExactToolContracts() {
        assertTrue(ChatModePresets.image.instruction.contains("最多检查 8 次"))
        assertTrue(ChatModePresets.image.instruction.contains("Markdown 图片语法"))
        assertTrue(ChatModePresets.site.instruction.contains("create_site"))
        assertTrue(ChatModePresets.site.instruction.contains("自包含的 HTML 文档"))
    }
}
