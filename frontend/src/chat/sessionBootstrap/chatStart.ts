import { dispatchSession, sessionStore } from '../../store/index.ts';
import type { StreamingTurnController } from '../turn/state.ts';
import { resetSessionTransients } from '../../session/loader.ts';
import { ensureSessionSavedBeforeStream } from '../../session/persistence.ts';
import { askChatTurn } from '../turn/controller.ts';
import { loadStreamingTurn } from '../turn/loadStreamingTurn.ts';
import { isExpectedTurnAbort } from '../turn/ui.ts';
import { setActiveTemplate } from '../templateSlash.ts';
import { addMessage } from '../messages.ts';
import { activateMainView } from '../../legacy/mainViewController.ts';
import { clearComposer } from '../../composer/controller.ts';
import { playSendGlyph } from '../../legacy/sendGlyph.ts';
import { clearLegacyMsgListChildren } from '../../legacy/messageListDom.ts';
import { buildMessageContent, resetAttachments } from '../../attachments/index.ts';
import { renderAttachmentChips } from '../../attachments/render.ts';
import { publishReactChatRuntime } from '../../legacy/reactBridge.ts';
import { reportSwallow } from '../../util/reportSwallow.ts';
import type { SessionStartContext } from './input.ts';

/** Resolved value of the first-turn content build. */
interface BuiltMessageContent {
  parts: unknown;
  attachmentList?: unknown[];
}

function patchFirstTurnAttachments(clientId: string, topic: string, attachments: unknown[]): void {
  if (!attachments.length || !clientId) return;
  const messages = sessionStore.getState().messages as Array<{ clientId?: string }>;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.clientId !== clientId) continue;
    dispatchSession({
      type: 'session/update-message',
      index,
      clientId,
      patch: {
        attachments,
        rawText: topic,
        html: '',
      },
    });
    publishReactChatRuntime({ type: 'state-synced', reason: 'start-attachment-patch' });
    break;
  }
}

async function assembleAndSendFirstTurn(
  context: SessionStartContext,
  userClientId: string,
  contentPromise: Promise<BuiltMessageContent>,
  controller: StreamingTurnController | null,
  isCurrent: () => boolean,
): Promise<void> {
  try {
    const built = await contentPromise;
    if (!isCurrent() || controller?.isFinished()) return;

    const chatContent = built.parts || context.topicForModel;
    const attachments = Array.isArray(built.attachmentList) ? built.attachmentList : [];
    patchFirstTurnAttachments(userClientId, context.topic, attachments);

    if (context.deepResearchOn) {
      const sessionId = sessionStore.getState().currentSessionId;
      await ensureSessionSavedBeforeStream(sessionId, () => !isCurrent());
      if (!isCurrent()) return;
      const { startDeepResearch } = await import('../../agent/researchAgent.ts');
      if (isCurrent()) await startDeepResearch(context.topicForModel);
      return;
    }
    await askChatTurn(context.topic, chatContent, controller);
  } catch (error) {
    if (!isExpectedTurnAbort(error)) reportSwallow(error, 'chat/sessionBootstrap.firstTurn');
  }
}

export async function startChatSession(context: SessionStartContext): Promise<void> {
  const sessionId = sessionStore.getState().currentSessionId;
  const isCurrent = () => sessionStore.getState().currentSessionId === sessionId;
  resetSessionTransients();
  if (context.activeTemplate) setActiveTemplate(context.activeTemplate);
  playSendGlyph();
  activateMainView('chatView', document);
  try {
    clearComposer('topic');
  } catch (error) {
    reportSwallow(error, 'chat/sessionBootstrap.clearTopicComposer');
  }
  clearLegacyMsgListChildren();

  const userClientId = addMessage(
    'user',
    sessionStore.getState().topic,
    null,
    null,
    context.immediateAttachments,
  );
  // Clear the submitted chips before the lazy streaming module can yield.
  resetAttachments();
  renderAttachmentChips();
  // Prepare attachments while the streaming chunk loads; retries share the
  // immutable payload instead of reading the next draft or redoing uploads.
  const contentPromise: Promise<BuiltMessageContent> = buildMessageContent(
    context.topicForModel,
    context.startAttachments,
  ).catch((error) => {
    reportSwallow(error, 'chat/sessionBootstrap.buildFirstContent');
    return { parts: context.topicForModel, attachmentList: context.immediateAttachments };
  });

  let firstTurnController: StreamingTurnController | null = null;
  if (!context.deepResearchOn) {
    try {
      const { addStreamingMessage } = await loadStreamingTurn();
      if (!isCurrent()) return;
      firstTurnController = addStreamingMessage({
        async onRetry() {
          const built = await contentPromise;
          if (isCurrent()) return askChatTurn(context.topic, built.parts);
        },
      });
    } catch (error) {
      reportSwallow(error, 'chat/sessionBootstrap.createFirstPlaceholder');
    }
  }
  setTimeout(
    () =>
      assembleAndSendFirstTurn(
        context,
        userClientId,
        contentPromise,
        firstTurnController,
        isCurrent,
      ),
    0,
  );
}
