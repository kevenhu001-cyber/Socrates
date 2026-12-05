/* chat/editBranch.ts — extracted from legacy entry.
 * Edit / regenerate / branch operations. Zero-behavior-change lift.
 * app-local turn entries (askChatTurn, saveCurrentSession, resetApp)
 * resolve via window.* at call time to avoid circular imports.
 */
import { shellHost } from '../ui/shellHosts.ts';
import {
  dispatchPatches,
  dispatchSession,
  sessionStore,
  updateSessionMessage,
} from '../store/index.ts';
import { turnState, type StreamingTurnController } from './turn/state.ts';
import { quietTurn } from './turn/ui.ts';
import { cancelActiveTurn } from './turn/cancelActiveTurn.ts';
import { reportSwallow } from '../util/reportSwallow.ts';
import {
  findMessageIndex,
  messageApiPath,
  MessageEntry,
  rollbackMessagesAfter,
} from './turn/messageActions.ts';
import { formatMsg } from '../render/markdown.ts';
import { buildUserContentParts } from '../chat/history.ts';
import { apiFetch } from '../util/api/index.ts';
import { showToast } from '../ui/toast.js';
import { publishReactChatRuntime } from '../ui/chatRuntimePublisher';
import { queueMessageOp } from '../session/mutationOutbox.ts';
import {
  prepareUserEditBranch,
  prepareAssistantRegenerateBranch,
  switchMessageBranch as applyMessageBranch,
  type MessageBranchInfo,
} from './branchManager.ts';
import { captureSessionLoadIntent } from '../session/loadIntent';
import { saveCurrentSession } from '../session/persistence.ts';
import { t } from '../i18n/index.ts';
import { resetApp } from '../app/lifecycle/index.ts';
import { askChatTurn } from './turn/controller.ts';

function _t(key: string) {
  try {
    const v = t(key);
    if (v && v !== key) return v;
  } catch (e) {
    reportSwallow(e, 'editBranch._t.readGlobal');
  }
  return key;
}

/* P0.1 A4 — record a failed edit/regenerate for later replay.
   `anchorId` is the user turn the operation targets, `dropped` is what
   rollbackMessagesAfter removed locally, and `newText` is the rewritten
   turn (null when the text did not change, as in a plain regenerate).
   The deletes go first so a reconnect that already produced fresh turns
   keeps them: the queued ops name rows explicitly instead of re-asserting
   the server's "delete everything after" rule, which would eat exactly
   the turns the user made while the network was down. */
function queueEditReplay(
  sid: string | null,
  anchorId: string | undefined,
  dropped: MessageEntry[],
  newText: string | null | undefined,
) {
  (dropped || []).forEach(function (m: MessageEntry) {
    if (m && m.clientId) queueMessageOp(sid, m.clientId, 'delete');
  });
  if (anchorId && typeof newText === 'string') {
    queueMessageOp(sid, anchorId, 'patch', newText);
  }
}
function _saveCurrentSession() {
  try {
    saveCurrentSession();
  } catch (e) {
    reportSwallow(e, 'editBranch._saveCurrentSession');
  }
}
function _resetApp() {
  return Promise.resolve(resetApp());
}

let editReplaySequence = 0;

function replayEditedTurnAfterPatch(
  patchPromise: Promise<unknown>,
  editedText: string,
  userId: string,
  content: unknown,
  branchInfo?: MessageBranchInfo,
): void {
  const runner =
    (typeof window !== 'undefined' &&
      (window as unknown as { askChatTurn?: typeof askChatTurn }).askChatTurn) ||
    askChatTurn;
  const sessionId = sessionStore.getState().currentSessionId;
  const sequence = ++editReplaySequence;
  const intentCurrent = captureSessionLoadIntent();
  const bridge = (
    window as unknown as {
      addStreamingMessage?: (options: {
        onRetry: () => void;
        branchInfo?: MessageBranchInfo;
      }) => StreamingTurnController | Promise<StreamingTurnController>;
    }
  ).addStreamingMessage;
  // Mount the replacement answer now: its reserve and send anchor must not
  // wait for a slow PATCH while the browser clamps the truncated transcript.
  let pending: Promise<StreamingTurnController | null> = Promise.resolve(null);
  if (bridge) {
    try {
      pending = Promise.resolve(
        bridge({ onRetry: () => quietTurn(runner(editedText, content)), branchInfo }),
      ).catch((error) => {
        reportSwallow(error, 'editBranch.precreate');
        return null;
      });
    } catch (error) {
      reportSwallow(error, 'editBranch.precreate');
    }
  }
  void Promise.all([patchPromise, pending]).then(([, controller]) => {
    const messages = sessionStore.getState().messages;
    const users = messages.filter((message) => message.role === 'user');
    const latestUser = users[users.length - 1];
    if (
      sequence !== editReplaySequence ||
      !intentCurrent() ||
      sessionStore.getState().currentSessionId !== sessionId ||
      (latestUser?.clientId || latestUser?.id) !== userId ||
      latestUser.rawText !== editedText ||
      controller?.isFinished?.()
    )
      return;
    try {
      quietTurn(runner(editedText, content, controller, branchInfo));
    } catch (error) {
      reportSwallow(error, 'editBranch.commit.replay');
    }
  });
}

export function commitUserMessageEdit(messageId: string, text: string) {
  const idx = findMessageIndex(messageId);
  if (idx < 0) {
    showToast(_t('toast.messageNotFound'));
    return;
  }
  let entry = sessionStore.getState().messages[idx];
  if (!entry || entry.role !== 'user') return;
  const next = String(text || '').trim();
  if (!next) return;
  /* Editing rewinds this user turn and replays it. Later messages no longer
     follow the same conversation, so state remains the only transcript writer. */
  cancelActiveTurn('msg-edit');
  const editedText = next;
  const ownerSessionId = sessionStore.getState().currentSessionId;
  const branchRes = prepareUserEditBranch(messageId, editedText);
  const branchInfo = branchRes ? branchRes.branchInfo : null;
  const updatedEntry = updateSessionMessage(idx, entry.clientId, {
    rawText: editedText,
    html: formatMsg(editedText),
    branchInfo,
  });
  if (!updatedEntry) return;
  entry = updatedEntry;
  const dropped = rollbackMessagesAfter(messageId);
  const patchPromise = apiFetch(messageApiPath(messageId), {
    method: 'PATCH',
    body: { content: editedText, regenerate: false, discardFollowing: true },
  }).catch(function (error) {
    /* A just-created local message may not have reached the session upsert yet. */
    if (error && error.status === 404) return;
    queueEditReplay(ownerSessionId, messageId, dropped, editedText);
    console.log('[msg-edit] PATCH failed — queued for replay');
    showToast(_t('toast.savedOffline'));
  });

  /* Carry original attachments into the replayed request. */
  const content = buildUserContentParts(editedText, entry.attachments);
  replayEditedTurnAfterPatch(patchPromise, editedText, String(entry.clientId), content);
  void patchPromise;
}

/* remove every message whose position in stateStore.read("messages")
   is greater than `userMessageId`. Removes both the state entry
   and its DOM node. Returns the number of messages dropped.
   Used by commitUserMessageEdit so the conversation "rewinds" to the
   edited turn before the new answer is generated. */
export function regenerateAssistantMessage(messageId: string) {
  const regen = prepareAssistantRegenerateBranch(messageId);
  if (!regen) return;
  const userText = regen.userEntry.rawText;
  const userId = regen.userEntry.clientId || regen.userEntry.id;
  if (!userText || !userId) return;
  const ownerSessionId = sessionStore.getState().currentSessionId;
  cancelActiveTurn('msg-regen');
  const dropped = rollbackMessagesAfter(userId);
  const patchPromise = apiFetch(messageApiPath(userId), {
    method: 'PATCH',
    body: { content: userText, regenerate: false, discardFollowing: true },
  }).catch((error) => {
    if (error?.status !== 404) queueEditReplay(ownerSessionId, userId, dropped, null);
  });
  // Use the same session/anchor/sequence guard as editing, and carry the
  // original multimodal payload explicitly instead of a shared pending slot.
  replayEditedTurnAfterPatch(
    patchPromise,
    userText,
    userId,
    buildUserContentParts(userText, regen.userEntry.attachments),
    regen.branchInfo,
  );
}
/* Branch from a message — fork the conversation at this point.
   Saves the current session first, then creates a new session
   whose history only includes messages up to and including the
   branched message. The user can then continue in a different
   direction without affecting the original thread. */
export function branchFromMessage(messageId: string, opts: { reExplain?: boolean }) {
  opts = opts || {};
  /* P1.1 — educational reExplain: when the branch is triggered by the
     re-explain button, inject a pedagogical directive into the system
     prompt so the model explains the topic from a different angle. */
  const reExplain = !!opts.reExplain;
  const branchIdx = findMessageIndex(messageId);
  if (branchIdx < 0) {
    showToast(_t('toast.messageNotFound'));
    return;
  }
  /* Save the current session first so the original branch is
     persisted. */
  _saveCurrentSession();
  /* Build the new session state from messages up to this point.
     We copy the relevant fields from the current state. */
  const branchMessages = sessionStore
    .getState()
    .messages.slice(0, branchIdx + 1)
    .map(function (m) {
      return {
        clientId: m.clientId,
        role: m.role,
        rawText: m.rawText,
        html: m.html,
        type: m.type,
        attachments: Array.isArray(m.attachments) ? m.attachments.slice(0, 20) : [],
      };
    });
  const branchTopic = sessionStore.getState().topic || '';
  const branchTitle = (sessionStore.getState().sessionTitle || branchTopic) + ' (branch)';
  /* P1.1 — branchedFrom metadata: record the source session id and
     the message id where the branch was taken, so the sidebar can
     display "Branched from ..." and the user can navigate back. */
  const branchedFrom = {
    sessionId: sessionStore.getState().currentSessionId || null,
    messageId: messageId,
    reExplain: reExplain,
  };
  /* Reset the app to a clean state, then inject the branched
     messages. We set a flag so the new session starts with the
     branch context instead of a blank topic. */
  const _branchContext = {
    messages: branchMessages,
    topic: String(branchTopic),
    title: String(branchTitle),
    branchedFrom,
  };
  turnState.pendingBranchContext = _branchContext;
  /* Navigate to a new session. resetApp clears state, then we
     re-hydrate from the branch context. */
  _resetApp().then(function (resetProceeded: boolean | void) {
    /* The new-session confirm can be cancelled; resetApp returns false in
       that case. Do NOT continue the branch (push messages / fire a turn)
       against the user's explicit choice. */
    if (resetProceeded === false) {
      if (turnState.pendingBranchContext === _branchContext) turnState.pendingBranchContext = null;
      return;
    }
    /* After resetApp completes, restore the branch context. */
    if (turnState.pendingBranchContext === _branchContext) {
      const ctx = _branchContext;
      turnState.pendingBranchContext = null;
      dispatchSession({ type: 'session/replace-messages', payload: ctx.messages });
      dispatchPatches({
        session: {
          topic: ctx.topic,
          sessionTitle: ctx.title,
          branchedFrom: ctx.branchedFrom || null,
        },
      });
      /* React owns #msgList. Push a state-synced event so the React
         message list picks up the branched messages from the snapshot.
         The legacy DOM rebuild (innerHTML + per-msg divs + toolbars)
         was reachable only when msg-list was not migrated, which is no
         longer possible after the always-on React runtime landed. */
      publishReactChatRuntime({ type: 'state-synced', reason: 'branch-context-restored' });
      /* Clear the greeting/topic setup so the user sees the
         branched conversation immediately. */
      const ts = shellHost('topicSetup');
      if (ts) ts.classList.add('hidden');
      const cv = shellHost('chatView');
      if (cv) cv.classList.remove('hidden');
      /* P1.1 — when reExplain is set, append a follow-up message that
         prompts the model to re-explain the last assistant message from
         a different angle. We push a short user message into the
         branched conversation so the model sees it on the next turn. */
      if (reExplain) {
        const reExplainMsg =
          'Please re-explain that from a different angle. Use a different approach, analogy, or teaching method to help me understand better.';
        dispatchSession({
          type: 'session/append-message',
          payload: {
            clientId: 're-explain-' + Date.now(),
            role: 'user',
            rawText: reExplainMsg,
            /* The React message list renders entry.html; without it the
             re-explain prompt appeared as an empty user bubble. */
            html: formatMsg(reExplainMsg),
            type: 'text',
          },
        });
        publishReactChatRuntime({ type: 'state-synced', reason: 're-explain-prompt' });
        /* Fire the re-explain question immediately. */
        const runner =
          (typeof window !== 'undefined' &&
            (window as unknown as { askChatTurn?: typeof askChatTurn }).askChatTurn) ||
          askChatTurn;
        const anchor = sessionStore.getState().messages.slice(-1)[0];
        const intentCurrent = captureSessionLoadIntent();
        setTimeout(function () {
          if (
            !intentCurrent() ||
            !anchor ||
            sessionStore.getState().messages.slice(-1)[0] !== anchor
          )
            return;
          try {
            quietTurn(runner(reExplainMsg));
          } catch (e) {
            reportSwallow(e, 'editBranch.branchTitle.reExplain');
          }
        }, 100);
      }
      _saveCurrentSession();
      showToast(
        reExplain ? 'Re-explaining from a different angle' : 'Branched from previous conversation',
      );
    }
  });
}

export function switchMessageBranch(messageId: string, targetIndex: number): boolean {
  if (!applyMessageBranch(messageId, targetIndex)) return false;
  ++editReplaySequence;
  return true;
}
