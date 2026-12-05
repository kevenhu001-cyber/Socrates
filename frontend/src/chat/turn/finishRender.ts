/** Finalize raw text, canvas metadata and turn state. Tool offsets are
 * already committed by the tool runtime when each call first arrives. */
import { settleTurnRuntime } from '@socrates/core/turnRuntime';
import { dispatchUi, uiStore } from '../../store/index.ts';
import { buildAssistantHtml } from '../../render/assistantHtml.ts';
import { stripChatArtifacts } from '../../util/stripChatArtifacts.ts';
import { readTurnMessage } from './runtimeState.ts';
import type { TurnRuntimeState } from './runtimeState.ts';
import { getActiveTemplate, type ActiveTemplate } from '../templateSystemPrompt.ts';

export interface FinishRenderResult {
  visibleFinal: string;
}

export interface FinishRender {
  run(): FinishRenderResult;
}

function seedCanvasPendingId(template: ActiveTemplate | null): void {
  if (template?.outputMode !== 'canvas') return;
  dispatchUi({
    type: 'ui/set',
    key: '_canvasPendingId',
    value: 'canvas-' + Math.random().toString(36).slice(2, 10),
  });
}

function finalizeOwnedMessage(
  state: TurnRuntimeState,
  template: ActiveTemplate | null,
  finalHtml: string | null,
): void {
  if (!state.ownsMessageSlot()) return;
  const outputMode = template?.outputMode || 'chat';
  const current = readTurnMessage(state.msgIdx);
  const previousToolRunRevision = (current && current._toolRunRev) || 0;
  const patch: Record<string, unknown> = {
    html: finalHtml,
    rawText: state.full,
    type: 'assistant',
    reasoningContent: state.fullReasoning || null,
    reasoningDurationSec:
      state.fullReasoning && state.reasoningDurationSec ? state.reasoningDurationSec : undefined,
    outputMode,
    _liveStatus: null,
    _streamSettled: true,
    _playbackState: 'done',
    turnRuntime: settleTurnRuntime(current?.turnRuntime),
    _toolRunRev: previousToolRunRevision + 1,
  };
  if (outputMode === 'canvas') {
    patch.canvasId =
      uiStore.getState()._canvasPendingId || 'canvas-' + Math.random().toString(36).slice(2, 10);
    patch._extensionIcon = template?.icon || '';
  }
  state.patchOwnedMessage(patch);
  dispatchUi({ type: 'ui/set', key: '_canvasPendingId', value: null });
}

/**
 * Build the finish-time render bound to one turn's state.
 *
 * Reads `state.full`, `state.fullReasoning`,
 * `state.clientId`, `state.msgIdx`, and `state.list`.
 */
export function createFinishRender(state: TurnRuntimeState): FinishRender {
  function run(): FinishRenderResult {
    const template = getActiveTemplate();
    /* seed a stable canvasId on state BEFORE the
       buildAssistantHtml call so the canvas wrapper inside that
       function reuses the same id. */
    seedCanvasPendingId(template);
    // Ordinary chat persists raw text. Its progressive DOM is already painted;
    // building final HTML here repeats all parsing and can register widgets twice.
    const visibleFinal = stripChatArtifacts(state.full)
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/<think>[\s\S]*$/gi, '');
    const canvasMode = template?.outputMode === 'canvas';
    const finalHtml = canvasMode ? buildAssistantHtml(visibleFinal) : null;
    finalizeOwnedMessage(state, template, finalHtml);
    /* Return the render result so the caller can run the post-render
       wiring (memory / a11y / save / stats / stop-button restore) with
       the same `visibleFinal` value used to build the html. */
    return { visibleFinal };
  }
  return { run };
}
