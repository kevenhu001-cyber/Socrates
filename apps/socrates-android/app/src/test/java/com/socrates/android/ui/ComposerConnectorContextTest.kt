package com.socrates.android.ui

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class ComposerConnectorContextTest {
    private val drive = ComposerConnector("gdrive", "Google Drive")
    private val github = ComposerConnector("github", "GitHub")
    private val notion = ComposerConnector("notion", "Notion")

    @Test fun catalogOffersOnlyActuallyConnectedAvailableChatApps() {
        val result = ComposerConnectorContext.catalog(JSONObject("""
            {
              "connectors": [
                {"id":"gdrive","service":"drive","name":"Google Drive","connection":{"status":"connected"},"chatActions":[{"name":"search"}]},
                {"id":"oc_drive","service":"drive","name":"Google Drive","connection":{"status":"connected"},"chatActions":[{"name":"file"}]},
                {"id":"github","name":"GitHub","connection":{"status":"connected"}},
                {"id":"notion","name":"Notion","connection":{"status":"expired"},"chatActions":[{"name":"search"}]},
                {"id":"outlook","name":"Outlook","connection":{"status":"connected"},"available":false},
                {"id":"calendar","name":"Calendar","connection":{"status":"connected"},"chatActions":[]},
                {"id":"crm","name":"CRM","connection":{"status":"initiated"}},
                {"id":"github2","name":"GitHub","connection":{"status":"failed"}},
                {"id":"slack","name":"Slack","connection":{"status":"disconnected"}},
                {"id":"shop","name":"Shop"},
                {"id":"bad","name":"Bad","connection":{"status":"connected"},"chatActions":{}}
              ]
            }
        """.trimIndent()))
        assertEquals(listOf(drive, github), result.connected)
        assertEquals(setOf("Notion", "Outlook", "Calendar", "CRM", "Bad"),
            result.unavailable.map { it.name }.toSet())
        assertEquals("不支持对话工具", result.unavailable.first { it.name == "Calendar" }.reason)
        assertEquals("授权已过期", result.unavailable.first { it.name == "Notion" }.reason)
    }

    @Test fun missingCatalogIsNotMisrepresentedAsEmptyAndRealEmptyCatalogIsAllowed() {
        assertThrows(IllegalArgumentException::class.java) {
            ComposerConnectorContext.catalog(JSONObject())
        }
        val empty = ComposerConnectorContext.catalog(JSONObject().put("connectors", JSONArray()))
        assertTrue(empty.connected.isEmpty())
        assertTrue(empty.unavailable.isEmpty())
    }

    @Test fun replaceKeepsTokenPositionAndNeverCreatesDuplicates() {
        val original = listOf(drive, github)
        assertEquals(listOf(notion, github), ComposerConnectorContext.replace(original, drive.id, notion))
        assertEquals(original, ComposerConnectorContext.replace(original, drive.id, github))
        assertEquals(original, ComposerConnectorContext.replace(original, "missing", notion))
        assertEquals(listOf(github), ComposerConnectorContext.remove(original, drive.id))
        assertEquals(listOf(github), ComposerConnectorContext.toggle(original, drive))
        assertEquals(listOf(drive, github, notion), ComposerConnectorContext.toggle(original, notion))
        assertEquals(listOf(drive, github), original)
    }

    @Test fun providerDirectiveUsesEphemeralTurnMarkerWithoutWritingAppNamesIntoDraftOrSession() {
        val preference = "Use my connected app context when relevant to this request: GitHub, Notion."
        assertNull(ComposerConnectorContext.instruction(emptyList()))
        assertEquals("[Current turn instructions]\n$preference",
            ComposerConnectorContext.instruction(listOf(github, notion)))
        assertEquals("[Current turn instructions]\nUse my connected app context when relevant to this request: GitHub.",
            ComposerConnectorContext.instruction(listOf(github, github)))
        val draft = ComposerDraft("My question", connectors = listOf(github, notion))
        assertEquals("My question", draft.currentText)
        assertEquals(listOf(github, notion), draft.copy(text = "Revised question").connectors)
    }
}
