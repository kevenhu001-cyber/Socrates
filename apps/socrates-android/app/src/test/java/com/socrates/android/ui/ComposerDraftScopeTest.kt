package com.socrates.android.ui

import com.socrates.android.data.ChatSession
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ComposerDraftScopeTest {
    @Test fun persistedProjectConversationUsesItsSessionIdentity() {
        val session = ChatSession(
            id = "session-1",
            wire = JSONObject().put("projectId", "project-1"),
            persisted = true,
        )
        assertEquals("session:session-1", composerDraftConversation(ChatUiState(current = session)))
    }

    @Test fun unsavedBoundShellsUseProjectOrAssistantIdentities() {
        val project = ChatSession(id = "local", wire = JSONObject().put("projectId", "project-1"))
        val assistant = ChatSession(id = "local", wire = JSONObject().put("assistantId", "assistant-1"))
        assertEquals("project:project-1", composerDraftConversation(ChatUiState(current = project)))
        assertEquals("assistant:assistant-1", composerDraftConversation(ChatUiState(current = assistant)))
    }

    @Test fun jsonNullBindingsDoNotTurnSavedDraftsIntoNullScopes() {
        val session = ChatSession(
            id = "session-1",
            wire = JSONObject().put("projectId", JSONObject.NULL).put("assistantId", JSONObject.NULL),
            persisted = true,
        )
        assertEquals("session:session-1", composerDraftConversation(ChatUiState(current = session)))
    }

    @Test fun accountIdentityUsesStableIdRatherThanDisplayName() {
        val first = ChatUiState(loggedIn = true, accountId = "user-1", accountName = "same")
        val renamed = first.copy(accountName = "different")
        val impostor = first.copy(accountId = "user-2")
        assertEquals(composerDraftAccount(first), composerDraftAccount(renamed))
        assertEquals("id:user-1", composerDraftAccount(first))
        assertEquals("id:user-2", composerDraftAccount(impostor))
    }

    @Test fun unknownLoggedInAccountCannotPersistOrRestoreDrafts() {
        assertNull(composerDraftAccount(ChatUiState(loggedIn = true, accountName = "shared-name")))
        assertEquals("guest", composerDraftAccount(ChatUiState(loggedIn = false)))
    }

    @Test fun widgetPromptInsertionPreservesAndDeduplicatesDrafts() {
        assertEquals("面板提示", composerPromptInsertion("", "面板提示"))
        assertEquals("已有草稿\n\n面板提示", composerPromptInsertion("已有草稿  \n", "面板提示"))
        assertEquals("已有草稿\n\n面板提示", composerPromptInsertion("已有草稿\n\n面板提示", "面板提示"))
    }
}
