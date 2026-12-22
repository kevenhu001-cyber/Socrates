import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { messageId, type StoredMessage } from './messages';

/* After a send the submitted prompt should glide to its reading slot just
 * below the header and hold there while the answer fills the space below it.
 * The transcript reserves trailing blank space for that slot; as the answer
 * grows the reserve shrinks, and once the content itself fills the viewport
 * normal bottom-following takes over. The geometry mirrors the transcript's
 * own `scroll-padding-block-start`, so the mobile keyboard and composer growth
 * keep the same top offset while the viewport resizes. */

const FALLBACK_TOP_OFFSET = 68;
const PROMPT_SELECTOR = '[data-chat-transcript]';
const GLIDE_MIN_MS = 180;
const GLIDE_MAX_MS = 360;
const GLIDE_MS_PER_PX = 0.18;

interface ActiveTurn {
  userId: string;
  transcript: HTMLElement;
  basePadding: number;
  targetOffset: number;
  target: number;
  reserve: number;
  hadReserve: boolean;
  align: boolean;
  gliding: boolean;
  ready: boolean;
  settled: boolean;
  lastWrittenTop: number;
  cancelGlide: (() => void) | null;
  observer: ResizeObserver | null;
  cleanupListeners: (() => void) | null;
}

function readTopOffset(viewport: HTMLElement) {
  const styles = getComputedStyle(viewport);
  const raw = parseFloat(styles.scrollPaddingBlockStart || styles.scrollPaddingTop || '');
  return Number.isFinite(raw) && raw >= 0 ? raw : FALLBACK_TOP_OFFSET;
}

function promptElement(viewport: HTMLElement, userId: string) {
  try {
    return viewport.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(userId)}"]`);
  } catch {
    return null;
  }
}

function reducedMotion() {
  return (
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function insideFooter(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest('[data-chat-footer]'));
}

function isTextEntry(target: EventTarget | null) {
  return (
    target instanceof Element &&
    Boolean(target.closest('textarea, input, select, [contenteditable="true"], [role="textbox"]'))
  );
}

function clearReserve(turn: ActiveTurn) {
  if (turn.transcript.isConnected) turn.transcript.style.paddingBottom = '';
  turn.reserve = 0;
}

export function useSendAnchor({
  viewport,
  messages,
  running,
  scrollToBottom,
}: Readonly<{
  viewport: RefObject<HTMLDivElement | null>;
  messages: StoredMessage[];
  running: boolean;
  scrollToBottom: RefObject<((behavior?: ScrollBehavior) => void) | null>;
}>): boolean {
  const [holding, setHoldingState] = useState(false);
  const holdingRef = useRef(false);
  const runningRef = useRef(running);
  runningRef.current = running;
  const knownUsers = useRef<Set<string> | null>(null);
  const active = useRef<ActiveTurn | null>(null);
  const retryFrame = useRef<number | null>(null);

  const setHolding = useCallback((next: boolean) => {
    if (holdingRef.current === next) return;
    holdingRef.current = next;
    setHoldingState(next);
  }, []);

  const detach = useCallback((turn: ActiveTurn) => {
    turn.cancelGlide?.();
    turn.cancelGlide = null;
    turn.gliding = false;
    turn.observer?.disconnect();
    turn.observer = null;
    turn.cleanupListeners?.();
    turn.cleanupListeners = null;
  }, []);

  const followBottom = useCallback(
    (turn: ActiveTurn) => {
      if (active.current !== turn) return;
      clearReserve(turn);
      detach(turn);
      active.current = null;
      setHolding(false);
      const behavior: ScrollBehavior = reducedMotion() ? 'auto' : 'smooth';
      requestAnimationFrame(() => {
        scrollToBottom.current?.(behavior);
      });
    },
    [detach, scrollToBottom, setHolding],
  );

  /* A finished turn may still append its action row, summary or loaded
   fonts. Keep the observer alive to absorb that growth into the reserve,
   and keep assistant-ui's implicit follow disabled so it cannot drag the
   pinned prompt back to the bottom after a short answer. */
  const settle = useCallback((turn: ActiveTurn) => {
    if (active.current !== turn || turn.settled) return;
    turn.settled = true;
  }, []);

  const releaseAlign = useCallback(
    (turn: ActiveTurn) => {
      if (!turn.align) return;
      turn.align = false;
      turn.cancelGlide?.();
      turn.cancelGlide = null;
      turn.gliding = false;
      setHolding(false);
    },
    [setHolding],
  );

  const syncTurn = useCallback(
    (turn: ActiveTurn) => {
      const viewportEl = viewport.current;
      if (!viewportEl || active.current !== turn) return;
      if (!turn.transcript.isConnected) return;
      const prompt = promptElement(viewportEl, turn.userId);
      if (!prompt) return;
      const viewportRect = viewportEl.getBoundingClientRect();
      const promptRect = prompt.getBoundingClientRect();
      const contentOffset = viewportEl.scrollTop + promptRect.top - viewportRect.top;
      const targetOffset = readTopOffset(viewportEl);
      const target = Math.max(0, contentOffset - targetOffset);
      turn.targetOffset = targetOffset;
      turn.target = target;

      const baseScrollHeight = viewportEl.scrollHeight - turn.reserve;
      const desiredHeight = target + viewportEl.clientHeight;
      const nextReserve = Math.max(0, Math.ceil(desiredHeight - baseScrollHeight));
      if (nextReserve > 0) turn.hadReserve = true;
      if (Math.abs(nextReserve - turn.reserve) >= 1) {
        turn.reserve = nextReserve;
        turn.transcript.style.paddingBottom =
          nextReserve > 0 ? `${turn.basePadding + nextReserve}px` : '';
      }

      if (turn.align && !turn.gliding && Math.abs(viewportEl.scrollTop - target) > 0.5) {
        turn.lastWrittenTop = target;
        viewportEl.scrollTop = target;
      }

      if (!turn.gliding && nextReserve <= 0 && turn.hadReserve) {
        if (turn.align && runningRef.current) {
          followBottom(turn);
          return;
        }
        if (!turn.align || !runningRef.current) {
          clearReserve(turn);
          if (active.current === turn) {
            detach(turn);
            active.current = null;
          }
          setHolding(false);
        }
      }
    },
    [detach, followBottom, setHolding, viewport],
  );

  const startGlide = useCallback(
    (turn: ActiveTurn) => {
      const viewportEl = viewport.current;
      if (!viewportEl) return;
      const startTop = viewportEl.scrollTop;
      const distance = turn.target - startTop;
      if (reducedMotion() || Math.abs(distance) <= 1) {
        turn.lastWrittenTop = turn.target;
        viewportEl.scrollTop = turn.target;
        turn.ready = true;
        syncTurn(turn);
        if (active.current === turn) {
          if (!runningRef.current) settle(turn);
          else if (turn.reserve <= 0 && turn.hadReserve) syncTurn(turn);
        }
        return;
      }
      turn.gliding = true;
      let frame = 0;
      let timer = 0;
      let finished = false;
      const duration = Math.min(
        GLIDE_MAX_MS,
        Math.max(GLIDE_MIN_MS, GLIDE_MIN_MS + Math.abs(distance) * GLIDE_MS_PER_PX),
      );
      const started = performance.now();
      const cleanup = () => {
        cancelAnimationFrame(frame);
        window.clearTimeout(timer);
        finished = true;
        turn.cancelGlide = null;
      };
      const finish = () => {
        if (finished) return;
        cleanup();
        turn.gliding = false;
        if (active.current !== turn) return;
        if (!turn.align) {
          if (!runningRef.current) settle(turn);
          return;
        }
        // Re-measure once the viewport has stopped moving: content above the
        // prompt or the composer may have resized during the glide.
        turn.ready = true;
        syncTurn(turn);
        if (active.current === turn && turn.settled) return;
        if (active.current === turn && !runningRef.current) settle(turn);
      };
      const tick = (now: number) => {
        if (finished) return;
        if (!turn.align || active.current !== turn) {
          cleanup();
          return;
        }
        const progress = Math.min(1, Math.max(0, (now - started) / duration));
        const eased = 1 - (1 - progress) ** 3;
        const nextTop = startTop + distance * eased;
        turn.lastWrittenTop = nextTop;
        viewportEl.scrollTop = nextTop;
        if (progress >= 1) finish();
        else frame = requestAnimationFrame(tick);
      };
      turn.cancelGlide = cleanup;
      frame = requestAnimationFrame(tick);
      timer = window.setTimeout(finish, duration + 180);
    },
    [settle, syncTurn, viewport],
  );

  const startTurn = useCallback(
    (userId: string) => {
      if (retryFrame.current !== null) {
        cancelAnimationFrame(retryFrame.current);
        retryFrame.current = null;
      }
      const previous = active.current;
      if (previous) {
        active.current = null;
        detach(previous);
        clearReserve(previous);
      }
      let attempts = 0;
      const attempt = () => {
        const viewportEl = viewport.current;
        if (!viewportEl) return false;
        const transcript = viewportEl.querySelector<HTMLElement>(PROMPT_SELECTOR);
        const prompt = promptElement(viewportEl, userId);
        if (!transcript || !prompt) return false;
        transcript.style.paddingBottom = '';
        const basePadding = parseFloat(getComputedStyle(transcript).paddingBottom) || 0;
        const viewportRect = viewportEl.getBoundingClientRect();
        const promptRect = prompt.getBoundingClientRect();
        const promptOffset = viewportEl.scrollTop + promptRect.top - viewportRect.top;
        const targetOffset = readTopOffset(viewportEl);
        const target = Math.max(0, promptOffset - targetOffset);
        const reserve = Math.max(
          0,
          Math.ceil(target + viewportEl.clientHeight - viewportEl.scrollHeight),
        );
        const turn: ActiveTurn = {
          userId,
          transcript,
          basePadding,
          targetOffset,
          target,
          reserve: 0,
          hadReserve: false,
          align: true,
          gliding: false,
          ready: false,
          settled: false,
          lastWrittenTop: viewportEl.scrollTop,
          cancelGlide: null,
          observer: null,
          cleanupListeners: null,
        };
        active.current = turn;
        turn.reserve = reserve;
        turn.hadReserve = reserve > 0;
        transcript.style.paddingBottom = `${basePadding + reserve}px`;
        setHolding(true);

        if (typeof ResizeObserver !== 'undefined') {
          const observer = new ResizeObserver(() => syncTurn(turn));
          observer.observe(viewportEl);
          observer.observe(transcript);
          const footer = viewportEl.querySelector<HTMLElement>('[data-chat-footer]');
          if (footer) observer.observe(footer);
          turn.observer = observer;
        }

        let touchStartY: number | null = null;
        const onWheel = (event: WheelEvent) => {
          if (event.deltaY < -1 && !insideFooter(event.target)) releaseAlign(turn);
        };
        const onTouchStart = (event: TouchEvent) => {
          touchStartY = insideFooter(event.target) ? null : (event.touches[0]?.clientY ?? null);
        };
        const onTouchMove = (event: TouchEvent) => {
          if (touchStartY === null) return;
          const y = event.touches[0]?.clientY;
          if (y !== undefined && y > touchStartY + 4) releaseAlign(turn);
        };
        const onKeyDown = (event: KeyboardEvent) => {
          if (
            event.altKey ||
            event.ctrlKey ||
            event.metaKey ||
            isTextEntry(event.target) ||
            insideFooter(event.target)
          )
            return;
          if (
            event.key === 'ArrowUp' ||
            event.key === 'PageUp' ||
            event.key === 'Home' ||
            (event.key === ' ' && event.shiftKey)
          )
            releaseAlign(turn);
        };
        const onPointerDown = (event: PointerEvent) => {
          if (event.target === viewportEl) releaseAlign(turn);
        };
        /* Catch scrollbar drags, programmatic scrollIntoView and browser
           find/accessibility jumps that never emit a pointer or wheel event. */
        const onScroll = () => {
          if (!turn.align) return;
          const top = viewportEl.scrollTop;
          if (turn.gliding) {
            if (Math.abs(top - turn.lastWrittenTop) > 4) releaseAlign(turn);
            return;
          }
          if (turn.ready && Math.abs(top - turn.target) > 4) releaseAlign(turn);
        };
        viewportEl.addEventListener('scroll', onScroll, { passive: true });
        viewportEl.addEventListener('wheel', onWheel, { passive: true });
        viewportEl.addEventListener('touchstart', onTouchStart, { passive: true });
        viewportEl.addEventListener('touchmove', onTouchMove, { passive: true });
        viewportEl.addEventListener('keydown', onKeyDown);
        viewportEl.addEventListener('pointerdown', onPointerDown);
        turn.cleanupListeners = () => {
          viewportEl.removeEventListener('scroll', onScroll);
          viewportEl.removeEventListener('wheel', onWheel);
          viewportEl.removeEventListener('touchstart', onTouchStart);
          viewportEl.removeEventListener('touchmove', onTouchMove);
          viewportEl.removeEventListener('keydown', onKeyDown);
          viewportEl.removeEventListener('pointerdown', onPointerDown);
        };

        startGlide(turn);
        return true;
      };
      if (attempt()) return;
      const retry = () => {
        if (attempt()) {
          retryFrame.current = null;
          return;
        }
        attempts += 1;
        if (attempts < 30) retryFrame.current = requestAnimationFrame(retry);
        else retryFrame.current = null;
      };
      retryFrame.current = requestAnimationFrame(retry);
    },
    [detach, releaseAlign, setHolding, startGlide, syncTurn, viewport],
  );

  useLayoutEffect(() => {
    if (!knownUsers.current) {
      knownUsers.current = new Set(
        messages.filter((message) => message.role === 'user').map(messageId),
      );
      return;
    }
    const turn = active.current;
    if (turn && !messages.some((message) => messageId(message) === turn.userId)) {
      active.current = null;
      detach(turn);
      clearReserve(turn);
      setHolding(false);
    }
    const lastUser = [...messages].reverse().find((message) => message.role === 'user');
    if (!lastUser) return;
    const userId = messageId(lastUser);
    if (knownUsers.current.has(userId)) return;
    for (const message of messages) {
      if (message.role === 'user') knownUsers.current.add(messageId(message));
    }
    startTurn(userId);
  }, [detach, messages, setHolding, startTurn]);

  useEffect(() => {
    const turn = active.current;
    if (running) {
      if (turn?.settled) {
        // Retry/regenerate starts a fresh answer on the same user message:
        // drop the settled slot and follow this new generation normally.
        active.current = null;
        detach(turn);
        clearReserve(turn);
        setHolding(false);
        const behavior: ScrollBehavior = reducedMotion() ? 'auto' : 'smooth';
        requestAnimationFrame(() => scrollToBottom.current?.(behavior));
      }
      return;
    }
    if (!turn || turn.settled || turn.gliding) return;
    settle(turn);
  }, [detach, running, scrollToBottom, setHolding, settle]);

  useEffect(
    () => () => {
      if (retryFrame.current !== null) cancelAnimationFrame(retryFrame.current);
      retryFrame.current = null;
      const turn = active.current;
      if (!turn) return;
      active.current = null;
      detach(turn);
      clearReserve(turn);
    },
    [detach],
  );

  return holding;
}
