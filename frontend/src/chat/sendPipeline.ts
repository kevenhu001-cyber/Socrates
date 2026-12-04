/* chat/sendPipeline.ts — public entry point for submitting a chat turn. */
import { turnState, shouldQueueChatSend } from './turn/state.ts';
import { loadWebSearch } from './webSearchLoader.ts';
import { shouldRefreshSearch } from './webSearchPolicy.ts';
import { shouldAutoSearchTutor } from '../tutor/policy.ts';
import { sessionStore } from '../store/index.ts';
import { reportSwallow } from '../util/reportSwallow.ts';
import { assembleSendPayload, captureSendInput, commitSendInput } from './send/input.ts';
import type { CommitSendOptions } from './send/input.ts';
import { dispatchSendTurn, scheduleSendTurn } from './send/dispatch.ts';
import { askChatTurn } from './turn/controller.ts';
import { prefetchStreamingTurn } from './turn/loadStreamingTurn.ts';
import { isWebSearchOn } from './send/runtime.ts';
import { enqueuePrompt } from './promptQueue.ts';
import { clearComposer } from '../composer/controller.ts';
import { resetAttachments } from '../attachments/index.ts';
import { renderAttachmentChips } from '../attachments/render.ts';
import { cancelSessionLoadIntent, hasPendingSessionLoadIntent } from '../session/loadIntent';

/* RN-14: a question the learner typed joins the question chain ("You
   asked"). Loaded lazily so the send path's first frame stays as it was. */
function noteTypedQuestion(text: string): void {
  void import('../tutor/questionChain.ts')
    .then(({ noteOwnQuestion }) => noteOwnQuestion(text))
    .catch((error) => reportSwallow(error, 'chat/sendPipeline.noteTypedQuestion'));
}

function refreshTutorWebContext(text: string): void {
  const topic = sessionStore.getState().topic;
  if (!isWebSearchOn() || !topic || !shouldRefreshSearch()) return;
  const query = String(topic) + ' ' + text;
  if (!shouldAutoSearchTutor(query)) return;
  void loadWebSearch()
    .then(({ fetchWebContext }) => fetchWebContext(query, { background: true }))
    .catch((error) => reportSwallow(error, 'chat/sendPipeline.refreshTutorWebContext'));
}

let _prefetchScheduled = false;
function schedulePrefetchStreamingTurn(): void {
  if (_prefetchScheduled) return;
  _prefetchScheduled = true;
  const run = (): void => {
    _prefetchScheduled = false;
    prefetchStreamingTurn();
  };
  if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(run, { timeout: 1000 });
  } else if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(run);
  } else {
    setTimeout(run, 0);
  }
}

export async function submitChatMessage(
  textOverride?: string | null,
  options?: CommitSendOptions,
): Promise<void> {
  const sendOptions = options || {};

  /* Prompt Queueing (ChatGPT-style) — when a streaming turn is in flight,
     follow-up prompts from the user are queued instead of aborting the stream.
     When the stream finishes naturally, the queued prompt is automatically dequeued. */
  if (shouldQueueChatSend() && !sendOptions.bypassQueue) {
    const input = captureSendInput(textOverride);
    if (!input || !input.text.trim()) return;
    if (hasPendingSessionLoadIntent()) cancelSessionLoadIntent();
    const currentSessionId = (sessionStore.getState().currentSessionId as string) || null;
    enqueuePrompt({ text: input.text, sessionId: currentSessionId });
    if (input.isComposerSubmit) {
      noteTypedQuestion(input.text);
      clearComposer('chat');
      resetAttachments();
      renderAttachmentChips();
    }
    return;
  }

  /* prefetchStreamingTurn() warms the
     dynamic import for the streaming turn module so the first
     click doesn't pay the parse cost. Calling it on every click
     frame is wasted work after the first call (the import is
     cached). Defer it to the next idle slot so the click frame
     stays focused on the user bubble / Stop button transition. */
  schedulePrefetchStreamingTurn();

  const input = captureSendInput(textOverride);
  if (!input) return;
  // A deliberate send from the still-visible conversation is a new user
  // intent. Automatic queue drains must not cancel a newer navigation.
  if (!sendOptions.bypassQueue && hasPendingSessionLoadIntent()) cancelSessionLoadIntent();

  const committed = commitSendInput(input, sendOptions);
  if (input.isComposerSubmit && !sendOptions.origin) noteTypedQuestion(input.text);
  // Upload completion and the streaming chunk load are independent.
  const [precreatedTurn, payload] = await Promise.all([
    committed.precreatedTurn,
    assembleSendPayload(input, committed.userClientId),
  ]);

  if (precreatedTurn) {
    precreatedTurn.setRetryTarget(() => askChatTurn(input.text, payload.chatContent));
  }

  turnState.pendingChatContent = payload.chatContent;
  turnState.pendingAttachments = payload.attachments;

  refreshTutorWebContext(input.text);

  const dispatch = (): Promise<void> =>
    dispatchSendTurn({
      text: input.text,
      chatContent: payload.chatContent,
      deepResearchOn: input.deepResearchOn,
      precreatedController: precreatedTurn?.controller || null,
      options: sendOptions,
      submitChatMessage,
    });
  scheduleSendTurn(dispatch);
}
