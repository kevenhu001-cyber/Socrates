/* Finish, persist, publish, and release one streaming turn. */
import { kbBridge, sessionBridge } from '../../store/index.ts';
import { turnState } from '../turn/state.ts';
import { setChatStopState, markTurnEnded } from '../turn/ui.ts';
import { publishReactChatRuntime } from '../../ui/chatRuntimePublisher';
import { announceTranscript } from '../../ui/liveRegion.js';
import { saveCurrentSessionAfterPaint } from '../../session/persistence.ts';
import { appendLocalMemory } from '../../storage/localMemory.ts';
import { reportSwallow } from '../../util/reportSwallow.ts';
import { dequeuePrompt } from '../promptQueue.ts';
import { readTurnMessage, stopTurnPlayback } from './runtimeState.ts';
import type { TurnRuntimeState } from './runtimeState.ts';
import type { FinishRender, FinishRenderResult } from './finishRender.ts';
import type { FinishViewport } from './finishViewport.ts';

interface BranchState {
  currentIndex: number;
  variants: Array<{
    rawText?: string;
    html?: string | null;
    reasoningContent?: string | null;
    toolCalls?: unknown;
    turnRuntime?: unknown;
  }>;
}

function updateActiveBranchVariant(state: TurnRuntimeState, visibleFinal: string | null): void {
  const current = readTurnMessage(state.msgIdx);
  const branch = current?.branchInfo as BranchState | undefined;
  if (!current || !branch || !Array.isArray(branch.variants)) return;
  const active = branch.variants[branch.currentIndex];
  if (!active) return;
  // Session snapshots are deeply frozen. Replace the active variant rather
  // than mutating it and throwing before the finished turn is released.
  state.patchOwnedMessage(
    {
      branchInfo: {
        ...branch,
        variants: branch.variants.map((variant, index) =>
          index === branch.currentIndex
            ? {
                ...variant,
                rawText: state.full,
                html: visibleFinal,
                reasoningContent: state.fullReasoning || null,
                toolCalls: current.toolCalls,
                turnRuntime: current.turnRuntime,
              }
            : variant,
        ),
      },
    },
    true,
  );
}

function releaseFinishedTurn(state: TurnRuntimeState): void {
  if (turnState.activeChatCtl !== state.ret) return;
  turnState.chatStreaming = false;
  try {
    setChatStopState(false);
  } catch (error) {
    reportSwallow(error, 'streamingTurn.finishAfterRender.setChatStopState');
  }
  try {
    markTurnEnded();
  } catch (error) {
    reportSwallow(error, 'streamingTurn.finishAfterRender.markTurnEnded');
  }
  turnState.activeChatCtl = null;

  const currentSessionId = sessionBridge.getSnapshot().currentSessionId as string | null;
  const nextPrompt = dequeuePrompt(currentSessionId);
  if (!nextPrompt) return;
  setTimeout(() => {
    try {
      const win = window as Window & {
        submitChatMessage?: (text: string, options: { bypassQueue: boolean }) => unknown;
      };
      if (typeof win.submitChatMessage === 'function') {
        void win.submitChatMessage(nextPrompt.text, { bypassQueue: true });
      }
    } catch (error) {
      reportSwallow(error, 'streamingTurn.finishAfterRender.drainPromptQueue');
    }
  }, 50);
}

/**
 * Run non-visual finish work once the settled frame has painted: one
 * animation frame, then a macrotask. A hidden tab gets no frames, so it runs
 * the work on the next macrotask; a fallback timer bounds a throttled rAF.
 */
function runAfterFinishPaint(work: () => void): void {
  let done = false;
  let fallback: ReturnType<typeof setTimeout> | null = null;
  const run = (): void => {
    if (done) return;
    done = true;
    if (fallback !== null) clearTimeout(fallback);
    work();
  };
  const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
  if (hidden || typeof requestAnimationFrame !== 'function') {
    setTimeout(run, 0);
    return;
  }
  fallback = setTimeout(run, 250);
  requestAnimationFrame(() => {
    setTimeout(run, 0);
  });
}

export interface FinishLifecycle {
  finish(): void;
}

export function createFinishLifecycle(
  state: TurnRuntimeState,
  ownerSessionId: string | null,
  finishRender: FinishRender,
  finishViewport: FinishViewport,
): FinishLifecycle {
  function finish(): void {
    if (state._disposed) return;

    /* A late [DONE] can arrive after the session changes. Abandon it before
       saving, updating memory, or writing into a reused message index. */
    if (
      sessionBridge.getSnapshot().currentSessionId !== ownerSessionId ||
      !state.ownsMessageSlot()
    ) {
      stopTurnPlayback(state);
      state.toolRuntime.dispose();
      publishReactChatRuntime({
        type: 'stream-aborted',
        messageId: state.clientId,
        textLength: state.full.length,
        reason: 'session-replaced',
      });
      return;
    }
    if (state.finished) return;

    // The terminal snapshot commits the entire arrived answer in one write.
    // Do not publish a redundant final streaming frame before capturing the viewport.
    finishBody();
  }

  function finishBody(): void {
    if (state.finished) return;
    // Measure the painted turn before completion changes status or tool rows.
    finishViewport.capture();
    stopTurnPlayback(state);
    state.toolRuntime.dispose();

    let renderResult: FinishRenderResult | undefined;
    try {
      renderResult = finishRender.run();
    } catch {
      console.log('[finish] render error');
      const current = readTurnMessage(state.msgIdx);
      const toolRunRev = (current && current._toolRunRev) || 0;
      state.patchOwnedMessage({
        html: null,
        rawText: state.full,
        type: 'assistant',
        reasoningContent: state.fullReasoning || null,
        _liveStatus: null,
        _streamSettled: true,
        _playbackState: 'done',
        reasoningDurationSec: state.reasoningDurationSec,
        _toolRunRev: toolRunRev + 1,
      });
    }

    finishAfterRender(renderResult);
    publishReactChatRuntime({
      type: 'stream-finished',
      messageId: state.clientId,
      textLength: state.full.length,
    });
  }

  function finishAfterRender(renderResult: FinishRenderResult | undefined): void {
    const visibleFinal = renderResult ? renderResult.visibleFinal : null;
    updateActiveBranchVariant(state, visibleFinal);

    /* the settled snapshot reaches React as a
       microtask after this task, so any synchronous work left here delays
       the final frame and the finished answer visibly hangs for a beat.
       Bookkeeping that nothing on screen depends on (the local transcript
       mirror, the screen-reader announcement, the session save) runs right
       after that frame paints instead. */
    const full = state.full;
    const finishedSessionId = sessionBridge.getSnapshot().currentSessionId as string | null;
    runAfterFinishPaint(() => {
      if (sessionBridge.getSnapshot().currentSessionId !== finishedSessionId) return;
      try {
        appendLocalMemory('assistant', full);
      } catch (error) {
        reportSwallow(error, 'streamingTurn.finishAfterRender.appendLocalMemory');
      }
      try {
        if (typeof visibleFinal === 'string' && visibleFinal.trim()) {
          announceTranscript(visibleFinal);
        }
      } catch (error) {
        reportSwallow(error, 'streamingTurn.finishAfterRender.announceTranscript');
      }
    });

    const kbNodes = kbBridge.getSnapshot().kbNodes as readonly unknown[];
    if (
      sessionBridge.getSnapshot().phase === 'chat' ||
      (sessionBridge.getSnapshot().topic && kbNodes.length)
    ) {
      saveCurrentSessionAfterPaint();
    }

    /* An older turn must not clear the Stop control installed by a newer
       turn that started before this one finished unwinding. */
    releaseFinishedTurn(state);

    finishViewport.settle();
  }

  return { finish };
}
