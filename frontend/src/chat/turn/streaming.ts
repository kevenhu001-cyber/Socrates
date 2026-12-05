import { shellHost } from '../../ui/shellHosts.ts';
import type { TurnRuntimeState } from './runtimeState.ts';
import type { MessageOwnership } from './messageOwnership.ts';
import type { ToolRuntime } from '../toolRuntime/index.ts';
interface StreamingOptions {
  branchInfo?: import('../branchManager.ts').MessageBranchInfo;
  clientId?: string;
  onRetry?: (() => unknown) | null;
}
interface StreamingState extends TurnRuntimeState {
  firstDelta: boolean;
  thinkStarted: number;
}
interface StreamingContext {
  state: StreamingState;
  clientId: string;
  msgIdx: number;
  stillOwnsSlot: () => boolean;
  patchOwnedMessage: MessageOwnership['patchOwnedMessage'];
  statusChrome: StatusChrome;
  rendering: ReturnType<typeof createStreamingRenderController>;
  setLiveStatus: StatusChrome['setLiveStatus'];
  toolRuntime: ToolRuntime;
  finishLifecycle: ReturnType<typeof createFinishLifecycle>;
  abortPath: ReturnType<typeof createAbortPath>;
  errorPath: ReturnType<typeof createErrorPath>;
}
/* chat/turn/streaming.ts — streaming turn factory (addStreamingMessage).
 * React owns the bubble: prose paints from `rawText`, tool rows from
 * `toolCalls[].textOffset`, and the turn chrome from `_liveStatus`.
 * This module owns the data those render from (full/fullReasoning,
 * status stamps, tool runtime wiring), plus session guards, viewport
 * anchoring, persistence (save/session stats) and retry/resend.
 * It never paints message content itself.
 *
 * What used to live in this single function and where it went during the
 * 2026-10 split:
 *   finish/drain/persistence/status-release lifecycle — chat/turn/finishLifecycle.js
 *   finish-time viewport capture + RAF settle — chat/turn/finishViewport.js
 *   live-status chrome and per-turn status publication — chat/turn/statusChrome.js
 *   finish-time metadata + canvas mode writeback — chat/turn/finishRender.js
 *   user-stop (abort) body — chat/turn/abortPath.js
 *   replaceWithError body — chat/turn/errorPath.js
 */
import { normalizeTurnRuntime, reduceTurnEvent } from '@socrates/core/turnRuntime';
import { normalizePublicTurnActivity } from '../toolPresentation/turnActivityModel';
import { dispatchBatch, sessionBridge, updateSessionMessage } from '../../store/index.ts';
import { turnState, streamRetryViewport } from './state.ts';
import { setChatStopState, markTurnInProgress, quietTurn } from './ui.ts';
import { claimLiveSearchRetry } from '../liveTurn.ts';
import { generateId } from '../../util/ids.ts';
import { publishReactChatRuntime } from '../../ui/chatRuntimePublisher';
import { updateMessageSnapshot } from './messageSnapshot';
import { createStreamingRenderController } from './streamRender.ts';
import { scheduleActiveTurnToTop } from './anchor/schedule.ts';
import {
  turnAnchorReserve,
  turnAnchorTopOffset,
  type RetryViewportOffset,
} from './anchor/ownership.ts';
import { createToolRuntime } from '../toolRuntime/index.ts';
import { createStatusChrome, StatusChrome } from './statusChrome.ts';
import { createFinishRender } from './finishRender.ts';
import { createFinishViewport } from './finishViewport.ts';
import { createAbortPath } from './abortPath.ts';
import { createErrorPath } from './errorPath.ts';
import { createMessageOwnership } from './messageOwnership.ts';
import { createFinishLifecycle } from './finishLifecycle.ts';
import { toolRunLabel } from '../toolPresentation/toolPresentationModel';
import { reportSwallow } from '../../util/reportSwallow.ts';
import { addMessage } from '../messages.ts';
import { t } from '../../i18n/index.ts';
import { askChatTurn } from './controller.ts';
import { getAppMode } from '../../config/providers.ts';

function _t(key: string, fallback?: string | null) {
  try {
    const v = t(key);
    if (v && v !== key) return v;
  } catch (e) {
    reportSwallow(e, 'streamingTurn._t.prefLookup');
  }
  return fallback != null ? fallback : key;
}
function _appMode() {
  return getAppMode();
}
/* Smooth streaming decouples the network-arrival stream from the visual
   playback stream: upstream deltas only fill a buffer, and an adaptive
   playback clock reveals characters at a steady visual rate so an upstream
   burst or stall never reaches the reader as a jump or a freeze. It is on by
   default; localStorage 'socrates:smoothStream' === 'off' falls back to
   painting the whole arrived text every frame — the pre-player behaviour —
   for debugging or if a provider interaction ever misbehaves. */
function _smoothStreamEnabled() {
  try {
    if (
      typeof localStorage !== 'undefined' &&
      localStorage.getItem('socrates:smoothStream') === 'off'
    )
      return false;
  } catch (e) {
    reportSwallow(e, 'streamingTurn._smoothStreamEnabled.readPref', 'expected');
  }
  return true;
}

function prepareStreamingShell(opts: StreamingOptions) {
  const list = shellHost('msgList')!;
  const clientId =
    opts.clientId ||
    opts.branchInfo?.variants[opts.branchInfo.currentIndex]?.clientId ||
    'msg-' + generateId();
  dispatchBatch({
    ui: { type: 'ui/set', key: '_userScrolledAway', value: false },
    session: {
      type: 'session/append-message',
      payload: {
        clientId: clientId,
        role: 'assistant',
        rawText: '',
        html: null,
        type: 'streaming',
        actions: null,
        branchInfo: opts.branchInfo || null,
        _turnAnchorMinHeight: undefined,
        _turnAnchorMode: undefined,
        _turnViewportTarget: undefined,
      },
    },
  });
  const msgIdx = sessionBridge.getSnapshot().messages.length - 1;
  publishReactChatRuntime({ type: 'stream-started', messageId: clientId });
  if (list && typeof turnAnchorReserve === 'function') {
    /* The session this send belongs to. A `session/replace-messages` (history
       load, session switch) between the append and this frame leaves a list
       that no longer contains `clientId`; without this guard the stamp would
       look up a row that is not there and drop the reserve silently. */
    const sessionAtSend = sessionBridge.getSnapshot().currentSessionId;
    requestAnimationFrame(function stampTurnReserve() {
      try {
        if (!list || typeof list.getBoundingClientRect !== 'function') return;
        if (sessionBridge.getSnapshot().currentSessionId !== sessionAtSend) return;
        const styles =
          typeof window !== 'undefined' && window.getComputedStyle
            ? window.getComputedStyle(list)
            : null;
        const bottomPadding = styles ? parseFloat(styles.paddingBottom) || 0 : 0;
        /* `.msg.user:last-of-type` never matched: after a send the last
           same-type sibling is the assistant placeholder, so the reserve
           was always computed from a zero-height prompt. Take the last user
           row explicitly; it is mounted by the time this frame runs. */
        const userRows = list.querySelectorAll('.msg.user');
        const latestUser = userRows.length ? userRows[userRows.length - 1] : null;
        const promptHeight = latestUser ? latestUser.getBoundingClientRect().height : 0;
        const reserve = turnAnchorReserve(list.clientHeight, promptHeight, bottomPadding);
        if (reserve > 0) {
          /* `session/update-message` is index-addressed: the reducer refuses
             an action without an integer `index`, so a clientId-only dispatch
             was a silent no-op and the send-time reserve never applied. Resolve
             the row by client id at stamp time (the list can grow between the
             append and this frame) and let the shared helper supply the index. */
          const entry = (sessionBridge.getSnapshot().messages as Array<{ clientId?: string }>).find(
            (message) => message && message.clientId === clientId,
          );
          updateMessageSnapshot(
            entry,
            {
              _turnAnchorMinHeight: reserve,
              _turnAnchorMode: 'turn',
              _turnViewportTarget: turnAnchorTopOffset(styles),
            },
            true,
          );
        }
      } catch (error) {
        reportSwallow(error, 'streamingTurn.stampTurnReserve.measure');
      }
    });
  }
  return {
    list: list,
    clientId: clientId,
    msgIdx: msgIdx,
    onRetry: opts.onRetry,
  };
}

function createTurnRecordingApi(context: StreamingContext) {
  return {
    recordTurnSnapshot: function (payload: unknown) {
      if (!context.stillOwnsSlot()) return;
      const message = sessionBridge.getSnapshot().messages[context.msgIdx];
      const runtime = normalizeTurnRuntime(payload);
      if (
        !runtime ||
        (message.turnRuntime &&
          (message.turnRuntime.turnId !== runtime.turnId || message.turnRuntime.seq >= runtime.seq))
      )
        return;
      context.patchOwnedMessage({ turnRuntime: runtime }, true);
      publishReactChatRuntime({ type: 'tool-run-updated', messageId: context.clientId });
    },
    recordTurnEvent: function (payload: unknown) {
      if (!context.stillOwnsSlot()) return;
      const message = sessionBridge.getSnapshot().messages[context.msgIdx];
      const runtime = reduceTurnEvent(message.turnRuntime, payload);
      if (!runtime || runtime === message.turnRuntime) return;
      context.patchOwnedMessage({ turnRuntime: runtime }, true);
      publishReactChatRuntime({ type: 'tool-run-updated', messageId: context.clientId });
    },
    recordTurnActivity: function (payload: unknown) {
      if (!context.stillOwnsSlot()) return;
      const activity = normalizePublicTurnActivity(payload);
      if (!activity) return;
      context.patchOwnedMessage({ _activity: activity }, true);
      publishReactChatRuntime({ type: 'tool-run-updated', messageId: context.clientId });
    },
    recordTurnSummary: function (text: unknown, phase?: string) {
      if (!context.stillOwnsSlot()) return;
      const value = String(text || '').trim();
      if (!value) return;
      context.patchOwnedMessage(
        phase === 'initial' ? { _taskSummary: value } : { summary: value },
        true,
      );
      publishReactChatRuntime({ type: 'tool-run-updated', messageId: context.clientId });
    },
  };
}

function createThinkingStreamApi(context: StreamingContext) {
  const state = context.state;
  return {
    appendThinking(delta: string) {
      if (!context.stillOwnsSlot() || typeof delta !== 'string' || !delta.length) return;
      if (!state.fullReasoning) state.thinkStarted = Date.now();
      state.fullReasoning += delta;
      const seconds = Math.max(0, Math.floor((Date.now() - state.thinkStarted) / 1000));
      state.reasoningDurationSec = seconds;
      if (state.toolRuntime.hasActiveTools()) return;
      const starting = !context.statusChrome.isThinkingPhase();
      context.statusChrome.stampThinking(seconds);
      context.rendering.scheduleThinking(starting && context.statusChrome.isThinkingPhase());
    },
  };
}

function createStreamingTurnApi(
  context: StreamingContext,
): import('./state.ts').StreamingTurnController {
  const state = context.state;
  const recordingApi = createTurnRecordingApi(context);
  const thinkingApi = createThinkingStreamApi(context);

  function appendStreamDelta(delta: string) {
    if (!context.stillOwnsSlot() || typeof delta !== 'string' || !delta.length) return;
    if (state.firstDelta) {
      state.firstDelta = false;
      if (state._elapsedTick) clearInterval(state._elapsedTick);
      state._elapsedTick = null;
    }
    state.full += delta;
    const status = context.statusChrome.liveMessage()?._liveStatus;
    // Tool activity no longer consumes the first *text* delta. This also
    // clears a thinking phase resumed between answer segments.
    if (
      status &&
      (status.phase === 'waiting' ||
        status.phase === 'thinking' ||
        status.phase === 'retrying' ||
        (status.phase === 'tool-running' && !context.toolRuntime.hasActiveTools()))
    ) {
      context.setLiveStatus(null);
    }
    context.rendering.push(delta);
  }

  return {
    getClientId: function () {
      return context.clientId;
    },
    isFinished: function () {
      return state.finished;
    },
    recordToolUse: context.toolRuntime.recordToolUse,
    recordToolProgress: context.toolRuntime.recordToolProgress,
    recordToolCallDelta: context.toolRuntime.recordToolCallDelta,
    recordExecutionStart: context.toolRuntime.recordExecutionStart,
    recordToolResult: context.toolRuntime.recordToolResult,
    ...recordingApi,
    append: appendStreamDelta,
    ...thinkingApi,
    setRetryStatus: function (rawNotice: unknown) {
      const notice = rawNotice as { retryNumber?: number | string; maxRetries?: number | string };
      if (!context.stillOwnsSlot()) return;
      const label = 'Retrying · ' + notice.retryNumber + '/' + notice.maxRetries + ' · 5s';
      context.setLiveStatus({ phase: 'retrying', label: label });
    },
    finish: context.finishLifecycle.finish,
    abort: context.abortPath.abort,
    replaceWithError: context.errorPath.replaceWithError,
  };
}

function startStreamingTurn(
  state: StreamingState,
  statusChrome: StatusChrome,
  list: HTMLElement,
  msgIdx: number,
  retryViewport: RetryViewportOffset | null,
) {
  statusChrome.stampWaiting(0);
  scheduleActiveTurnToTop(list, null, msgIdx, retryViewport);
  turnState.chatStreaming = true;
  try {
    setChatStopState(true);
  } catch (error) {
    reportSwallow(error, 'streamingTurn.start.setChatStopState');
  }
  try {
    markTurnInProgress();
  } catch (error) {
    reportSwallow(error, 'streamingTurn.start.markTurnInProgress');
  }
  state.thinkStarted = Date.now();
  state._elapsedTick = setInterval(function () {
    if (state.finished) return;
    const seconds = Math.max(0, Math.floor((Date.now() - state.thinkStarted) / 1000));
    if (state.firstDelta && !statusChrome.isThinkingPhase()) {
      statusChrome.stampWaiting(seconds);
      return;
    }
    if (statusChrome.isThinkingPhase()) {
      state.reasoningDurationSec = seconds;
      statusChrome.stampThinking(seconds);
    }
  }, 1000);
}

function createSearchRetryHandler() {
  return function (query: string, detail?: unknown) {
    const prompt = String(
      (detail && typeof detail === 'object' && 'prompt' in detail ? detail.prompt : '') || '',
    ).trim();
    const search = String(query || '').trim();
    const retryText = prompt || (search ? 'Please retry the search: ' + search : '');
    if (!retryText) return;
    addMessage('user', retryText);
    void quietTurn(askChatTurn(retryText));
  };
}

function createStreamingToolRuntime(
  context: Pick<StreamingContext, 'state' | 'stillOwnsSlot' | 'statusChrome' | 'setLiveStatus'>,
) {
  const state = context.state;
  const onSearchRetry = createSearchRetryHandler();
  const runtime = createToolRuntime({
    stillOwnsSlot: context.stillOwnsSlot,
    getMessage: function () {
      return state.ownsMessageSlot()
        ? sessionBridge.getSnapshot().messages[state.msgIdx] || null
        : null;
    },
    updateMessage: function (patch) {
      state.patchOwnedMessage(patch, true);
    },
    publishRuntimeEvent: publishReactChatRuntime,
    getTextOffset: () => state.full.length,
    onToolActivity: function (toolName) {
      const current = context.statusChrome.liveMessage()?._liveStatus;
      if (!current || (current.phase !== 'error' && current.phase !== 'retrying')) {
        const activeTool = toolName || current?.toolName || undefined;
        const label = toolRunLabel({ name: activeTool }, 'running').text;
        context.setLiveStatus({ phase: 'tool-running', label: label, toolName: activeTool });
      }
    },
  });
  state.toolRuntime = runtime;
  claimLiveSearchRetry(onSearchRetry);
  return runtime;
}

function createInitialStreamingState(
  shell: ReturnType<typeof prepareStreamingShell>,
): StreamingState {
  return {
    list: shell.list,
    clientId: shell.clientId,
    msgIdx: shell.msgIdx,
    onRetry: shell.onRetry,
    full: '',
    fullReasoning: '',
    firstDelta: true,
    thinkStarted: 0,
    finished: false,
    _disposed: false,
    _elapsedTick: null,
    toolRuntime: null!,
    cancelScheduledRender: function () {
      return undefined;
    },
    ownsMessageSlot: function () {
      return false;
    },
    patchOwnedMessage: function () {
      return null;
    },
    ret: null,
    t: _t,
    appMode: _appMode,
  };
}

function createSessionStoreAdapter() {
  return {
    read(key: string) {
      if (key === 'currentSessionId') return sessionBridge.getSnapshot().currentSessionId;
      if (key === 'messages') return sessionBridge.getSnapshot().messages;
      return undefined;
    },
    dispatch(action: unknown) {
      const update = action as {
        type?: string;
        index?: number;
        clientId?: string;
        patch?: Record<string, unknown>;
        deferNotify?: boolean;
      };
      if (update && update.type === 'session/update-message') {
        return updateSessionMessage(
          Number(update.index),
          update.clientId,
          update.patch || {},
          update.deferNotify === true,
        );
      }
      return undefined;
    },
  };
}

export function addStreamingMessage(opts: StreamingOptions = {}) {
  opts = opts || {};
  const retryViewport = streamRetryViewport.consumeViewport();
  const shell = prepareStreamingShell(opts);
  const list = shell.list;
  const clientId = shell.clientId;
  const msgIdx = shell.msgIdx;

  /* Shared turn state — passed to every helper factory below so the
     extracted modules can read/mutate the same closure-bound values
     the original in-function locals held. Anything the streaming hot
     path mutates (full, finished, _disposed,
     _elapsedTick) lives on this object; functions close over it. */
  const state: StreamingState = createInitialStreamingState(shell);
  // Arrived text is authoritative for persistence and tool offsets.
  // The playback controller independently reveals a visible prefix.
  const statusChrome = createStatusChrome(state);

  /* when resetApp() or loadSession() aborts
     an in-flight stream, already-queued delta chunks from the response
     body can still reach append()/finish() callbacks via stream.js's
     ReadableStream reader (AbortController only aborts the fetch, not
     chunks already buffered in the reader's queue). Without this flag,
     those stale callbacks would write `sessionBridge.getSnapshot().messages[msgIdx].rawText =
     full` into whatever object now sits at the same numeric index in
     the cleared/replaced array — polluting the new session's slot
     ("会话串台": AI answers based on the previous session's content).

     abort() and finish() flip this to true; every public entry point
     and every `sessionBridge.getSnapshot().messages[msgIdx]` write site checks it before
     touching state. _disposed is sticky (no resurrection) so even if
     abort races with a late finish callback, the writes stay inert. */
  /* capture the session identity at the moment
     this streaming bubble is created (synchronously, before any await).
     All async callbacks (onDelta / onThinking / doRender / finish /
     recordToolUse ...) hold this closure; if the user switches sessions
     mid-stream, sessionBridge.getSnapshot().currentSessionId flips to the new session
     while the old stream's reader is still draining its SSE buffer.
     _disposed blocks most late writes, but abort() and the natural
     [DONE] frame can race: a finish() that already passed its _disposed
     check, or an abort()'s splice, can still land on sessionBridge.getSnapshot().messages[msgIdx]
     — and msgIdx is a numeric index that the new session may now reuse
     for a different message. stillOwnsSlot() verifies BOTH that we're
     still on the same session AND that the slot at msgIdx still holds
     OUR placeholder (by clientId), so no cross-session pollution is
     possible even in the race window. */
  const ownerSessionId = sessionBridge.getSnapshot().currentSessionId || null;
  const messageOwnership = createMessageOwnership(
    state,
    ownerSessionId,
    createSessionStoreAdapter(),
  );
  const ownsMessageSlot = messageOwnership.ownsMessageSlot;
  const stillOwnsSlot = messageOwnership.stillOwnsSlot;
  const patchOwnedMessage = messageOwnership.patchOwnedMessage;
  state.ownsMessageSlot = ownsMessageSlot;
  state.patchOwnedMessage = patchOwnedMessage;
  const rendering = createStreamingRenderController(
    {
      state,
      clientId,
      stillOwnsSlot,
      patchOwnedMessage,
    },
    _smoothStreamEnabled(),
  );
  const setLiveStatus = statusChrome.setLiveStatus;
  const toolRuntime = createStreamingToolRuntime({
    state,
    stillOwnsSlot,
    statusChrome,
    setLiveStatus,
  });
  startStreamingTurn(state, statusChrome, list, msgIdx, retryViewport);

  /* Build the extracted paths now that state.toolRuntime and friends are
     populated. Each factory returns { methodName } bound to the same
     closure-shared state object the streamingTurn.js core still uses. */
  const errorPath = createErrorPath(state);
  const abortPath = createAbortPath(state);
  const finishRender = createFinishRender(state);
  const finishViewport = createFinishViewport(state);
  const finishLifecycle = createFinishLifecycle(
    state,
    ownerSessionId,
    finishRender,
    finishViewport,
  );

  const ret = createStreamingTurnApi({
    state: state,
    clientId: clientId,
    msgIdx: msgIdx,
    stillOwnsSlot: stillOwnsSlot,
    patchOwnedMessage: patchOwnedMessage,
    statusChrome: statusChrome,
    rendering,
    setLiveStatus: setLiveStatus,
    toolRuntime: toolRuntime,
    finishLifecycle: finishLifecycle,
    abortPath: abortPath,
    errorPath: errorPath,
  });
  state.ret = ret;
  /* Publish this controller on window so a subsequent turn in the same
     chat can call turnState.activeChatCtl.abort() to evict the "正在思考…"
     bubble immediately instead of leaving it pinned while the model is
     still thinking. The next addStreamingMessage() call will overwrite
     turnState.activeChatCtl with its own controller. */
  turnState.activeChatCtl = ret;
  return ret;
}
