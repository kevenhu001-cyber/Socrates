import { shellHost } from '../../ui/shellHosts.ts';
import type { SessionStartContext } from './input.ts';
type TutorStartContext = SessionStartContext & { sessionId: string | null };
import {
  callBridge,
  dispatchCall,
  dispatchKb,
  dispatchPatches,
  dispatchSearch,
  dispatchSession,
  kbBridge,
  sessionBridge,
} from '../../store/index.ts';
import { saveState, rememberDeletedSession } from '../../session/saveState.ts';
import { setCurrentSessionId } from '../../session/loader.ts';
import { setChatIdInURL } from '../../session/store.ts';
import { flushRecentsReconcile } from '../../session/recents.ts';
import { apiFetch } from '../../util/api/index.ts';
import { activateMainView } from '../../sidebar/mainViewController.ts';
import { focusComposer } from '../../composer/controller.ts';
import { clearComposerPlugins } from '../../composer/pluginSelection.ts';
import { buildMessageContent, resetAttachments } from '../../attachments/index.ts';
import { renderAttachmentChips } from '../../attachments/render.ts';
import { getActiveProvider } from '../../config/providerConfig.service.ts';
import { loadWebSearch } from '../webSearchLoader.ts';
import { generateTopicKBNodes } from '../topicKbNodes.ts';
import { applyConceptMap } from '../../tutor/conceptMap.ts';
import { normalizeConceptMap } from '@socrates/core/learningBlocks';
import { generateDiagnosticQuestions, type DiagQuestion } from '../diagnosticGenerator.ts';
import { aiGenerate } from '../mockDiagnostic.ts';
import { renderDiagQuestion, proceedToTeaching } from '../../tutor/diagnosticFlow.ts';
import { buildFallbackDiagnosticQuestions, shouldAutoSearchTutor } from '../../tutor/policy.ts';
import {
  clearDiagnosticScreen,
  showDiagnosticError,
  showDiagnosticLoading,
  updateDiagnosticProgress,
} from '../../tutor/diagnosticScreen.ts';
import { reportSwallow } from '../../util/reportSwallow.ts';
import { isWebSearchOn, renderRecents, translate } from './runtime.ts';
import { registerDiagnosticActions } from '../../tutor/diagnosticRegistry.ts';
import { getCurrentLanguage } from '../../i18n/languageState.ts';

function isCurrentTutorSession(context: TutorStartContext) {
  return (
    sessionBridge.getSnapshot().currentSessionId === context.sessionId &&
    !sessionBridge.getSnapshot().diagCancel
  );
}

function prepareTutorAttachments(context: TutorStartContext) {
  resetAttachments();
  renderAttachmentChips();

  if (typeof buildMessageContent !== 'function') {
    dispatchPatches({
      session: { tutorAttachments: [], tutorPartsTemplate: context.topic },
    });
    return;
  }

  buildMessageContent(context.topic, context.startAttachments)
    .then((built) => {
      if (!isCurrentTutorSession(context)) return;
      dispatchPatches({
        session: {
          tutorAttachments: (built && built.attachmentList) || [],
          tutorPartsTemplate: (built && built.parts) || context.topic,
        },
      });
    })
    .catch(() => {
      if (!isCurrentTutorSession(context)) return;
      dispatchPatches({
        session: { tutorAttachments: [], tutorPartsTemplate: context.topic },
      });
    });
}

function cancelDiagnostic() {
  dispatchSession({ type: 'session/set', key: 'diagCancel', value: true });
  const cancelledSessionId = sessionBridge.getSnapshot().currentSessionId;
  dispatchPatches({
    session: {
      topic: '',
      domain: null,
      phase: 'topic',
      teachingPlan: null,
      diagQuestions: [],
      diagAnswers: [],
      diagIndex: 0,
      tutorAttachments: [],
      tutorPartsTemplate: null,
    },
    kb: { kbNodes: [], currentNode: 0 },
  });
  setCurrentSessionId(null);
  setChatIdInURL(null);

  if (cancelledSessionId) {
    rememberDeletedSession(cancelledSessionId);
    Promise.resolve(saveState.saveInFlight)
      .catch((error) => reportSwallow(error, 'chat/sessionBootstrap.deleteSession.saveInFlight'))
      .then(() =>
        apiFetch('/api/sessions/' + encodeURIComponent(cancelledSessionId), { method: 'DELETE' }),
      )
      .then(() => flushRecentsReconcile())
      .then(() => renderRecents())
      .catch((error) => reportSwallow(error, 'chat/sessionBootstrap.deleteSession.recentsChain'));
  }

  const diagnosticView = shellHost('diagnosticView');
  if (diagnosticView) clearDiagnosticScreen();
  activateMainView('topicSetup', document);
  clearComposerPlugins('topic');
  clearComposerPlugins('chat');
  focusComposer('topic');
}

function renderDiagnosticFailure(fallbackError: unknown) {
  if (!shellHost('diagnosticView')) return;
  const reason = callBridge.getSnapshot().lastCallError || fallbackError || '';
  showDiagnosticError(String(reason));
}

function completeDiagnosticQuestions(questions: DiagQuestion[] | null) {
  if (!questions || !questions.length) return false;
  dispatchSession({ type: 'session/set', key: 'diagQuestions', value: questions });
  dispatchCall({ type: 'call/set', key: 'lastCallSource', value: 'real' });
  updateDiagnosticProgress(100, translate('diag.ready'));
  renderDiagQuestion();
  return true;
}

function recordDiagnosticFailureReason() {
  if (callBridge.getSnapshot().lastCallError) return;
  const provider = getActiveProvider();
  let message = 'no provider configured';
  if (provider && !provider.model) message = 'active provider missing model';
  else if (provider && provider.isBuiltIn)
    message = 'built-in provider call failed (network or server error)';
  else if (provider)
    message = "active provider '" + (provider.label || provider.id) + "' call failed";
  dispatchCall({ type: 'call/set', key: 'lastCallError', value: message });
}

async function runDiagnosticGeneration(context: TutorStartContext, reinjectLoading: boolean) {
  if (!isCurrentTutorSession(context) || sessionBridge.getSnapshot().phase !== 'diagnostic') return;
  dispatchPatches({
    session: { diagIndex: 0, diagAnswers: [] },
    call: { lastCallError: null },
  });
  if (reinjectLoading) showDiagnosticLoading();
  updateDiagnosticProgress(20, translate('chat.generatingQuestions'));

  let questions = null;
  let generationError = null;
  try {
    questions = await generateDiagnosticQuestions(
      context.topic,
      context.language,
      (step, total, question) => {
        if (!isCurrentTutorSession(context)) return;
        const percent = 20 + Math.round((75 * step) / total);
        const label = question ? 'chat.generatedQ' : 'chat.generatingQ';
        updateDiagnosticProgress(
          percent,
          translate(label).replace('{n}', String(step)).replace('{total}', String(total)),
        );
      },
      () => !isCurrentTutorSession(context),
      context.tutorExploration.count,
    );
  } catch (error) {
    generationError = (error && (error as Error).message) || String(error);
  }

  if (!isCurrentTutorSession(context)) return;
  if (completeDiagnosticQuestions(questions)) return;
  recordDiagnosticFailureReason();
  renderDiagnosticFailure(generationError);
}

function installDiagnosticActions(context: TutorStartContext) {
  registerDiagnosticActions({
    retry: () => runDiagnosticGeneration(context, true),
    builtin: () => {
      if (!isCurrentTutorSession(context) || sessionBridge.getSnapshot().phase !== 'diagnostic')
        return;
      dispatchPatches({ session: { diagIndex: 0, diagAnswers: [] } });
      dispatchSession({
        type: 'session/set',
        key: 'diagQuestions',
        value: buildFallbackDiagnosticQuestions(
          context.topic,
          context.tutorExploration.count,
          getCurrentLanguage() === 'zh' || context.language === 'zh',
        ),
      });
      dispatchCall({ type: 'call/set', key: 'lastCallSource', value: 'mock' });
      if (!callBridge.getSnapshot().lastCallError) {
        dispatchCall({
          type: 'call/set',
          key: 'lastCallError',
          value: 'Using built-in questions',
        });
      }
      renderDiagQuestion();
    },
  });
}

async function prepareKnowledgeNodes(context: TutorStartContext) {
  try {
    updateDiagnosticProgress(10, translate('diag.analyzingTopic'));
    const generated = await generateTopicKBNodes(context.topic, context.language);
    if (!isCurrentTutorSession(context)) return;
    const topicNodes = generated ? generated.names.slice() : null;
    if (generated && topicNodes && topicNodes.length >= 3) {
      while (topicNodes.length < kbBridge.getSnapshot().kbNodes.length) {
        topicNodes.push(kbBridge.getSnapshot().kbNodes[topicNodes.length].name);
      }
      const namedNodes = kbBridge
        .getSnapshot()
        .kbNodes.map((node, index) =>
          topicNodes[index] ? Object.assign({}, node, { name: topicNodes[index] }) : node,
        );
      /* RN-6: the same call wrote each node's definition and the links
         between them; apply them by position (names were just set). */
      const withConcepts =
        generated.map.status === 'ok'
          ? applyConceptMap(
              namedNodes,
              normalizeConceptMap(
                {
                  nodes: generated.map.nodes.map((node) => ({
                    name: node.name,
                    definition: node.definition,
                  })),
                  links: generated.map.links.map((link) => ({ ...link, why: link.why })),
                },
                namedNodes.map((node) => node.name),
              ),
            )
          : namedNodes;
      dispatchKb({ type: 'kb/set', key: 'kbNodes', value: withConcepts });
      const count = kbBridge.getSnapshot().kbNodes.length;
      updateDiagnosticProgress(
        15,
        getCurrentLanguage() === 'zh'
          ? '已识别 ' + count + ' 个知识点'
          : 'Identified ' + count + ' knowledge points',
      );
      return;
    }
    updateDiagnosticProgress(15, translate('chat.knowledgeReady'));
  } catch {
    if (isCurrentTutorSession(context))
      updateDiagnosticProgress(15, translate('chat.knowledgeReady'));
  }
}

function startTutorWebSearch(context: TutorStartContext) {
  if (!isWebSearchOn() || !shouldAutoSearchTutor(context.topic)) return;
  try {
    void loadWebSearch()
      .then(({ fetchWebContext }) => fetchWebContext(context.topic, {}))
      .then((result) => {
        if (!isCurrentTutorSession(context)) return;
        dispatchSearch({
          type: 'search/set',
          key: 'searchContext',
          value: result.context || '',
        });
      })
      .catch((error) => reportSwallow(error, 'chat/sessionBootstrap.autoSearch.fetchWebContext'));
  } catch (error) {
    reportSwallow(error, 'chat/sessionBootstrap.autoSearch.guard');
  }
}

export async function startTutorSession(input: SessionStartContext) {
  const context: TutorStartContext = {
    ...input,
    sessionId: sessionBridge.getSnapshot().currentSessionId,
  };
  // Topic generation renames this skeleton; it must also exist on API failure.
  dispatchKb({
    type: 'kb/set',
    key: 'kbNodes',
    value: aiGenerate(context.topic).nodes,
  });
  activateMainView('diagnosticView', document);
  prepareTutorAttachments(context);
  registerDiagnosticActions({
    cancel: () => {
      if (isCurrentTutorSession(context)) cancelDiagnostic();
    },
  });
  showDiagnosticLoading();
  startTutorWebSearch(context);

  await prepareKnowledgeNodes(context);
  if (!isCurrentTutorSession(context)) return;
  if (!context.tutorExploration.enabled) {
    updateDiagnosticProgress(100, translate('diag.ready'));
    proceedToTeaching();
    return;
  }

  installDiagnosticActions(context);
  await runDiagnosticGeneration(context, false);
}
