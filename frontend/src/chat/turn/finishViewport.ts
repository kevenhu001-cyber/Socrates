/**
 * chat/turn/finishViewport.ts — finish-time viewport re-assertion.
 *
 * Capture the visible answer before completion updates its status and tools.
 * Preserve the visible paragraph or the exact bottom edge while the settled
 * answer and its controls render.
 */
import { sessionBridge, uiBridge } from '../../store/index.ts';
import { updateMessageSnapshot } from './messageSnapshot';
import { cancelScrollAnimation } from './scroll.ts';
import {
  beginScrollOwner,
  endScrollOwner,
  scrollOwnerOf,
  ownsScrollOwner,
  scrollIntentRevision,
  writeScrollTop,
} from './scrollCoordinator.ts';
import { readTurnMessage } from './runtimeState.ts';
import type { TurnRuntimeState } from './runtimeState.ts';
import { reportSwallow as reportEmptyCatch } from '../../util/reportSwallow.ts';

/** What `capture()` froze so `settle()` can reapply it. */
interface FinishViewportCapture {
  scroller: HTMLElement;
  sessionId: string | null;
  latestMessageId: string | null;
  scrolledAway: boolean;
  intentRevision: number;
  pinnedToBottom: boolean;
  scrollTop: number;
  streamRowId: string | null;
  streamRowOffset: number | null;
  anchorNode: Element | null;
  anchorId: string | null;
  anchorOffset: number;
  /** The anchor row's own top, measured even when `anchorNode` is an inner
   *  block. The fallback path must not compare the row against an inner
   *  node's offset: the collapse of chrome above the answer changes one and
   *  not the other. */
  anchorRowOffset: number;
}

interface FinishAnchorCandidate {
  node: Element | null;
  streamRowOffset: number | null;
  streamRowNearTop: boolean;
}

interface FinishIntentGuard {
  hasUserIntent(): boolean;
  detach(): void;
}

export interface FinishViewport {
  capture(): void;
  settle(): void;
}

/* The first frames after the settled React commit do the real work. Later
   frames only need to run when the answer's own box changes (fonts, KaTeX,
   an image or a tool output mounting), so a ResizeObserver takes over from
   the old unconditional 30-frame loop. The window is deliberately long: a
   finished turn retires the thinking strip after its settled commit, and on
   a phone the collapse happens late enough to miss a 500ms watch. */
const SETTLE_FRAME_BUDGET = 6;
const SETTLE_OBSERVE_MS = 4000;

function findStreamingAnchor(
  state: TurnRuntimeState,
  list: HTMLElement,
  viewport: DOMRect,
): FinishAnchorCandidate {
  const liveRow = list.querySelector('.msg[data-client-id="' + state.clientId + '"]');
  if (!liveRow) return { node: null, streamRowOffset: null, streamRowNearTop: false };
  const target = (liveRow.querySelector('.tool-run-prose') as HTMLElement | null) || liveRow;
  const targetRect = target.getBoundingClientRect();
  if (targetRect.bottom <= viewport.top + 1 || targetRect.top >= viewport.bottom - 1) {
    return { node: null, streamRowOffset: null, streamRowNearTop: false };
  }
  const streamRowOffset = targetRect.top - viewport.top;
  return {
    node: liveRow,
    streamRowOffset,
    streamRowNearTop: Math.abs(streamRowOffset) <= 96,
  };
}

function findVisibleMessageAnchor(rows: NodeListOf<Element>, viewportTop: number): Element | null {
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    if (!row.classList.contains('user') && row.getBoundingClientRect().bottom > viewportTop + 1) {
      return row;
    }
  }
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    if (row.getBoundingClientRect().bottom > viewportTop + 1) return row;
  }
  return null;
}

function findVisibleInnerAnchor(anchor: Element | null, viewportTop: number): Element | null {
  if (!anchor) return null;
  const visible = (element: Element): boolean => {
    const rect = element.getBoundingClientRect();
    return rect.height > 0 && rect.bottom > viewportTop + 1;
  };
  /* Resolve the answer prose explicitly. `querySelectorAll` returns document
     order, not selector-list order, so a sibling evidence/tool block before
     `.tool-run-prose` used to win the first-visible race and the capture
     anchored to chrome that is not the answer. The prose is the stable
     surface; chrome above it (thinking activity, transient status rows)
     retires during handoff. `.rn-turn-activity` is deliberately not a
     candidate at all. Zero-height layout stubs are skipped. */
  const prose = anchor.querySelector('.tool-run-prose');
  if (prose) {
    for (const block of prose.children) {
      if (visible(block)) return block;
    }
    if (visible(prose)) return prose;
  }
  for (const block of anchor.querySelectorAll('.msg-body > *')) {
    if (visible(block)) return block;
  }
  return null;
}

function latestMessageId(): string | null {
  const messages = sessionBridge.getSnapshot().messages as Array<{ clientId?: string }> | undefined;
  return messages?.length ? messages[messages.length - 1].clientId || null : null;
}

function captureFinishViewport(state: TurnRuntimeState): FinishViewportCapture {
  const list = state.list;
  const viewport = list.getBoundingClientRect();
  const rows = list.querySelectorAll('.msg[data-client-id]');
  const stream = findStreamingAnchor(state, list, viewport);
  const anchor = stream.node || findVisibleMessageAnchor(rows, viewport.top);
  const innerAnchor = findVisibleInnerAnchor(anchor, viewport.top);
  const rowOffset = anchor ? anchor.getBoundingClientRect().top - viewport.top : 0;
  /* Near the top, preserve the answer row because streaming chrome above the
     first paragraph disappears during handoff. Mid-answer, preserve the
     paragraph the reader is following instead. */
  const measuredAnchor = anchor && Math.abs(rowOffset) <= 96 ? anchor : innerAnchor || anchor;
  const scrolledAway = !!uiBridge.getSnapshot()._userScrolledAway;
  return {
    scroller: list,
    sessionId: sessionBridge.getSnapshot().currentSessionId as string | null,
    latestMessageId: latestMessageId(),
    /* Freeze reader intent before handoff scroll events can change the live flag. */
    scrolledAway,
    intentRevision: scrollIntentRevision(),
    pinnedToBottom:
      !scrolledAway &&
      list.scrollTop > 2 &&
      list.scrollHeight - list.clientHeight - list.scrollTop <= 2,
    scrollTop: list.scrollTop,
    streamRowId: stream.streamRowNearTop ? state.clientId : null,
    streamRowOffset: stream.streamRowNearTop ? stream.streamRowOffset : null,
    anchorNode: measuredAnchor,
    anchorId: anchor ? anchor.getAttribute('data-client-id') : null,
    anchorOffset: measuredAnchor ? measuredAnchor.getBoundingClientRect().top - viewport.top : 0,
    anchorRowOffset: rowOffset,
  };
}

function installFinishIntentGuard(onIntent?: () => void): FinishIntentGuard {
  let userIntent = false;
  const markIntent = (): void => {
    userIntent = true;
    onIntent?.();
  };
  const events = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
  for (const event of events) {
    window.addEventListener(event, markIntent, { passive: true, capture: true });
  }
  return {
    hasUserIntent: () => userIntent,
    detach: () => {
      for (const event of events) window.removeEventListener(event, markIntent, { capture: true });
    },
  };
}

function isCurrentFinish(viewport: FinishViewportCapture): boolean {
  return (
    sessionBridge.getSnapshot().currentSessionId === viewport.sessionId &&
    latestMessageId() === viewport.latestMessageId
  );
}

function reserveStreamRowForCorrection(
  state: TurnRuntimeState,
  viewport: FinishViewportCapture,
  row: HTMLElement,
  rowRect: DOMRect,
  delta: number,
): void {
  if (delta <= 1) return;
  const maxTop = Math.max(0, viewport.scroller.scrollHeight - viewport.scroller.clientHeight);
  const neededTop = viewport.scroller.scrollTop + delta;
  const shortfall = Math.ceil(neededTop - maxTop);
  if (shortfall <= 0) return;
  /* At the physical scroll limit, create only the missing answer reserve. */
  const requiredMin = Math.ceil(rowRect.height + shortfall);
  row.style.minHeight = requiredMin + 'px';
  const message = readTurnMessage(state.msgIdx);
  if (!message) return;
  updateMessageSnapshot(
    message,
    {
      _turnAnchorMinHeight: Math.max(Number(message._turnAnchorMinHeight) || 0, requiredMin),
    },
    true,
  );
}

/* The mirror of the bottom reserve above. When the anchor moved up (chrome
   above the answer collapsed) the correction is a negative scrollTop, but a
   transcript already at its physical top cannot scroll up. Shift the answer
   row down by the missing amount instead — the same persisted margin the
   retry anchor uses — so the collapse never drags the answer off its
   captured position. */
function reserveStreamRowTop(
  state: TurnRuntimeState,
  viewport: FinishViewportCapture,
  shortfall: number,
): number {
  if (shortfall <= 0) return 0;
  const row = state.list.querySelector(
    '.msg[data-client-id="' + state.clientId + '"][data-react-owned]',
  ) as HTMLElement | null;
  if (!row) return 0;
  const current = parseFloat(row.style.marginTop) || 0;
  const next = Math.ceil(current + shortfall);
  row.style.marginTop = next + 'px';
  const message = readTurnMessage(state.msgIdx);
  if (!message) return next - current;
  updateMessageSnapshot(
    message,
    { _turnAnchorMarginTop: Math.max(Number(message._turnAnchorMarginTop) || 0, next) },
    true,
  );
  return next - current;
}

function writeFinishScroll(
  state: TurnRuntimeState,
  viewport: FinishViewportCapture,
  delta: number,
): void {
  const scroller = viewport.scroller;
  const desired = scroller.scrollTop + delta;
  if (desired < 0) delta += reserveStreamRowTop(state, viewport, -desired);
  writeScrollTop(scroller, scroller.scrollTop + delta, 'finish');
}

function applyStreamRowCorrection(
  state: TurnRuntimeState,
  viewport: FinishViewportCapture,
): boolean {
  if (!viewport.streamRowId || !Number.isFinite(viewport.streamRowOffset)) return false;
  const row = state.list.querySelector(
    '.msg[data-client-id="' + viewport.streamRowId + '"][data-react-owned]',
  ) as HTMLElement | null;
  if (!row) return true;
  const target = (row.querySelector('.tool-run-prose') as HTMLElement | null) || row;
  const targetRect = target.getBoundingClientRect();
  const scrollerTop = viewport.scroller.getBoundingClientRect().top;
  const currentOffset = targetRect.top - scrollerTop;
  const delta = currentOffset - (viewport.streamRowOffset as number);
  reserveStreamRowForCorrection(state, viewport, row, row.getBoundingClientRect(), delta);
  writeFinishScroll(state, viewport, delta);
  return true;
}

function applyExactAnchorCorrection(
  state: TurnRuntimeState,
  viewport: FinishViewportCapture,
): boolean {
  if (!viewport.anchorNode || !viewport.anchorNode.isConnected) return false;
  const currentOffset =
    viewport.anchorNode.getBoundingClientRect().top - viewport.scroller.getBoundingClientRect().top;
  writeFinishScroll(state, viewport, currentOffset - viewport.anchorOffset);
  return true;
}

function findCurrentMessageAnchor(state: TurnRuntimeState, anchorId: string): Element | null {
  const rows = state.list.querySelectorAll('.msg[data-client-id]');
  for (let index = 0; index < rows.length; index++) {
    if (rows[index].getAttribute('data-client-id') === anchorId) return rows[index];
  }
  return null;
}

function applyMessageAnchorCorrection(
  state: TurnRuntimeState,
  viewport: FinishViewportCapture,
): void {
  const anchor = viewport.anchorId ? findCurrentMessageAnchor(state, viewport.anchorId) : null;
  if (!anchor) {
    writeScrollTop(viewport.scroller, viewport.scrollTop, 'finish');
    return;
  }
  const currentOffset =
    anchor.getBoundingClientRect().top - viewport.scroller.getBoundingClientRect().top;
  writeFinishScroll(state, viewport, currentOffset - viewport.anchorRowOffset);
}

function applyFinishCorrection(state: TurnRuntimeState, viewport: FinishViewportCapture): void {
  if (viewport.pinnedToBottom) {
    const list = viewport.scroller;
    writeScrollTop(list, Math.max(0, list.scrollHeight - list.clientHeight), 'finish');
    return;
  }
  /* At transcript top, scrollTop itself expresses reader intent. */
  if (viewport.scrolledAway && viewport.scrollTop <= 2) {
    writeScrollTop(viewport.scroller, viewport.scrollTop, 'finish');
    return;
  }
  if (applyStreamRowCorrection(state, viewport)) return;
  if (applyExactAnchorCorrection(state, viewport)) return;
  if (viewport.anchorId) {
    applyMessageAnchorCorrection(state, viewport);
    return;
  }
  writeScrollTop(viewport.scroller, viewport.scrollTop, 'finish');
}

/**
 * Build the finish-viewport capture/settle pair bound to one turn's DOM.
 *
 * `state.list` is the #msgList scroll container. Resolve the assistant row
 * from React's committed transcript by its stable message id.
 */
export function createFinishViewport(state: TurnRuntimeState): FinishViewport {
  let finishViewport: FinishViewportCapture | null = null;
  let stopSettling: (() => void) | null = null;

  function capture(): void {
    stopSettling?.();
    finishViewport = null;
    if (!state.list) return;
    try {
      finishViewport = captureFinishViewport(state);
    } catch (error) {
      reportEmptyCatch(error, 'empty catch: chat/turn/finishViewport.ts');
      /* viewport capture failed; settle will no-op */
    }
  }

  /* Completion can retire status rows or mount tool outputs. Reapply the
     captured reading position for a short frame budget, then only when the
     scroller's own box actually changes. Reader intent still wins
     immediately. */
  function settle(): void {
    const viewport = finishViewport;
    finishViewport = null;
    if (!viewport || !viewport.scroller || viewport.intentRevision !== scrollIntentRevision())
      return;
    // Finish corrections and the live bottom follower both move the same
    // viewport. Transfer ownership before the settled message can repaint.
    if (scrollOwnerOf(viewport.scroller) === 'content') {
      cancelScrollAnimation(viewport.scroller);
    }
    const ownerToken = beginScrollOwner(viewport.scroller, 'finish');
    if (ownerToken === null) return;
    let intent: FinishIntentGuard | null = null;
    let frames = 0;
    let stopped = false;
    let frame = 0;
    let observer: ResizeObserver | null = null;
    let mutations: MutationObserver | null = null;
    let observeTimer: ReturnType<typeof setTimeout> | null = null;

    const stop = (): void => {
      if (stopped) return;
      stopped = true;
      if (stopSettling === stop) stopSettling = null;
      if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
      frame = 0;
      endScrollOwner(viewport.scroller, ownerToken);
      intent?.detach();
      observer?.disconnect();
      observer = null;
      mutations?.disconnect();
      mutations = null;
      if (observeTimer !== null) {
        clearTimeout(observeTimer);
        observeTimer = null;
      }
    };
    stopSettling = stop;
    const guard = installFinishIntentGuard(stop);
    intent = guard;

    const apply = (): boolean => {
      if (stopped) return false;
      if (
        guard.hasUserIntent() ||
        viewport.intentRevision !== scrollIntentRevision() ||
        !ownsScrollOwner(viewport.scroller, ownerToken) ||
        !isCurrentFinish(viewport)
      ) {
        stop();
        return false;
      }
      try {
        applyFinishCorrection(state, viewport);
      } catch (error) {
        reportEmptyCatch(error, 'empty catch: chat/turn/finishViewport.ts');
        /* frame apply failed */
      }
      return true;
    };

    const settleFrame = (): void => {
      frame = 0;
      if (!apply()) return;
      frames += 1;
      if (frames < SETTLE_FRAME_BUDGET) frame = requestAnimationFrame(settleFrame);
      else if (!observer && !mutations) stop();
    };

    /* The scroller's box does not change when the answer grows; observe the
       answer row too, or a late toolbar/KaTeX mount — or the thinking strip
       collapsing above the prose — would land after the frame budget with
       nobody left to correct it. The prose node alone is not enough: it moves
       when chrome above it retires but its own box does not resize, so a
       ResizeObserver watching it never fires. */
    const observed = new Set<Element>([viewport.scroller]);
    const addContent = (element: Element | null) => {
      if (element && element !== viewport.scroller) observed.add(element);
    };
    addContent(viewport.anchorNode);
    if (viewport.anchorId) addContent(findCurrentMessageAnchor(state, viewport.anchorId));
    if (viewport.streamRowId) {
      addContent(
        state.list.querySelector(
          '.msg[data-client-id="' + viewport.streamRowId + '"][data-react-owned]',
        ),
      );
    }

    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(() => {
        apply();
      });
      try {
        for (const element of observed) observer.observe(element);
      } catch {
        observer.disconnect();
        observer = null;
      }
    }
    /* A row with a live-turn `minHeight` does not change its own box when the
       thinking strip above the prose unmounts, so a ResizeObserver never
       fires for the one transition this correction exists for. A
       MutationObserver runs at the microtask checkpoint after React removes
       the strip — before the frame paints — so the reserve lands in the same
       frame instead of one visible 44px jump later. */
    if (typeof MutationObserver === 'function') {
      const contentElements = [...observed].filter((element) => element !== viewport.scroller);
      if (contentElements.length) {
        mutations = new MutationObserver(() => {
          apply();
        });
        try {
          for (const element of contentElements)
            mutations.observe(element, { childList: true, subtree: true });
        } catch {
          mutations.disconnect();
          mutations = null;
        }
      }
    }
    if (observer || mutations) observeTimer = setTimeout(stop, SETTLE_OBSERVE_MS);

    /* settle() runs inside the finish task, before
       React commits the settled snapshot (that commit is a microtask after
       this task). Correcting here only forced a layout of the pre-commit DOM
       and wrote a no-op scrollTop; the first useful correction is in the
       next frame, after the commit and before that frame paints. */
    frame = requestAnimationFrame(settleFrame);
  }

  return { capture, settle };
}
