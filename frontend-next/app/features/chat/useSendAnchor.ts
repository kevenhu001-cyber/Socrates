import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useAuiEvent } from '@assistant-ui/react';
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
const GLIDE_MIN_MS = 160;
const GLIDE_MAX_MS = 500;
const GLIDE_MS_PER_ROOT_PX = 8;
const RETARGET_MIN_MS = 120;
const RETARGET_MAX_MS = 320;
const RETARGET_MS_PER_ROOT_PX = 6;
/* Below this the prompt still lands instantly; above it an offset change
   reads as a snap, so it earns a short glide of its own. */
const GLIDE_SNAP_PX = 16;
/* Touch browsers keep delivering momentum from a pre-send fling — or a
   scroll event queued before the first write — for a frame or two. Neither
   is the reader interrupting the glide. */
const GLIDE_GRACE_MS = 140;

/* cubic-bezier easing so the glide can share the app's motion tokens: the
   takeoff/dock uses --ease-out-fluid (the composer morph's spatial ease —
   quick launch, long settle into the docked offset), mid-flight retargets
   use the quieter --ease-out-cubic. */
function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;
  const sampleDX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    if (x <= 0 || x >= 1) return x;
    let t = x;
    for (let i = 0; i < 8; i += 1) {
      const err = sampleX(t) - x;
      if (Math.abs(err) < 1e-6) return sampleY(t);
      const slope = sampleDX(t);
      if (Math.abs(slope) < 1e-6) break;
      t = Math.min(1, Math.max(0, t - err / slope));
    }
    if (Math.abs(sampleX(t) - x) > 1e-4) {
      let lo = 0;
      let hi = 1;
      t = x;
      while (hi - lo > 1e-6) {
        if (sampleX(t) < x) lo = t;
        else hi = t;
        t = (lo + hi) / 2;
      }
    }
    return sampleY(t);
  };
}

const easeOutFluid = cubicBezier(0.32, 0.72, 0, 1);
const easeOutCubic = cubicBezier(0.215, 0.61, 0.355, 1);

/* Long chats used to slam the cap: 4000px inside 360ms is a teleport, not a
   glide. Square-root scaling keeps short sends quick while giving long
   distances proportionally less speed per pixel. */
function glideDuration(distance: number, adjusting: boolean) {
  const span = Math.sqrt(Math.abs(distance));
  return adjusting
    ? Math.min(RETARGET_MAX_MS, RETARGET_MIN_MS + span * RETARGET_MS_PER_ROOT_PX)
    : Math.min(GLIDE_MAX_MS, GLIDE_MIN_MS + span * GLIDE_MS_PER_ROOT_PX);
}

interface ActiveTurn {
  userId: string;
  transcript: HTMLElement;
  basePadding: number;
  targetOffset: number;
  target: number;
  reserve: number;
  align: boolean;
  gliding: boolean;
  ready: boolean;
  settled: boolean;
  lastWrittenTop: number;
  glideGraceUntil: number;
  cancelGlide: (() => void) | null;
  retargetGlide: ((target: number) => void) | null;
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
  /* syncTurn and startGlide call each other (a drift during the hold can
     deserve its own glide, a glide's finish re-measures); the ref breaks the
     declaration cycle. */
  const glideRef = useRef<((turn: ActiveTurn, adjusting?: boolean) => void) | null>(null);
  const armTimer = useRef<number | null>(null);

  const setHolding = useCallback((next: boolean) => {
    if (holdingRef.current === next) return;
    holdingRef.current = next;
    setHoldingState(next);
  }, []);

  /* The viewport's own auto-scroll throws the appended prompt to the bottom
     in the same send commit, then the glide yanks it back — a snap-forward,
     snap-back stutter before the animation even starts. Arming holding at
     the composer.send event puts autoScroll=false into that commit so the
     glide owns the takeoff. If the send fizzles without a new user message
     the timer releases the arm again. */
  useAuiEvent('composer.send', () => {
    setHolding(true);
    if (armTimer.current !== null) window.clearTimeout(armTimer.current);
    armTimer.current = window.setTimeout(() => {
      armTimer.current = null;
      if (!active.current) setHolding(false);
    }, 1000);
  });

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
      // Growth can retarget a smooth scroll on every token. Align once
      // synchronously so a later reader gesture always wins.
      scrollToBottom.current?.('instant');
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
      if (Math.abs(nextReserve - turn.reserve) >= 1) {
        turn.reserve = nextReserve;
        turn.transcript.style.paddingBottom =
          nextReserve > 0 ? `${turn.basePadding + nextReserve}px` : '';
      }

      if (turn.gliding) {
        turn.retargetGlide?.(target);
      } else if (turn.align && Math.abs(viewportEl.scrollTop - target) > 0.5) {
        /* A shift larger than a couple of lines — content finishing above the
           prompt, the keyboard folding away — reads as a snap when written
           instantly, so it gets a short glide. Tiny drift still lands
           instantly. */
        const drift = Math.abs(viewportEl.scrollTop - target);
        if (drift > GLIDE_SNAP_PX && !reducedMotion()) glideRef.current?.(turn, true);
        else {
          turn.lastWrittenTop = target;
          viewportEl.scrollTop = target;
        }
      }

      // The first prompt may already be at the top with no spacer at all.
      // Hand off as soon as there is nothing left for the anchor to hold.
      if (!turn.gliding && nextReserve <= 0) {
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
    (turn: ActiveTurn, adjusting = false) => {
      const viewportEl = viewport.current;
      if (!viewportEl) return;
      const startTop = viewportEl.scrollTop;
      if (reducedMotion() || Math.abs(turn.target - startTop) <= 1) {
        turn.lastWrittenTop = turn.target;
        viewportEl.scrollTop = turn.target;
        turn.ready = true;
        syncTurn(turn);
        if (active.current === turn) {
          if (!runningRef.current) settle(turn);
        }
        return;
      }
      turn.gliding = true;
      let frame = 0;
      let timer = 0;
      let finished = false;
      let from = startTop;
      let anchoredFrom = false;
      let to = turn.target;
      let ease = adjusting ? easeOutCubic : easeOutFluid;
      let duration = glideDuration(to - from, adjusting);
      let started = performance.now();
      turn.glideGraceUntil = started + GLIDE_GRACE_MS;
      const cleanup = () => {
        cancelAnimationFrame(frame);
        window.clearTimeout(timer);
        finished = true;
        turn.cancelGlide = null;
        turn.retargetGlide = null;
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
        if (!anchoredFrom) {
          anchoredFrom = true;
          /* Another scroller may have moved the viewport between measuring
             and this frame — typically the viewport's own jump to the
             appended bottom. Re-anchor to wherever it landed instead of
             yanking the reader back to a stale origin. */
          const live = viewportEl.scrollTop;
          if (Math.abs(live - from) > 0.5) {
            from = live;
            started = now;
            duration = glideDuration(to - from, true);
          }
        }
        const progress = Math.min(1, Math.max(0, (now - started) / duration));
        const nextTop = from + (to - from) * ease(progress);
        turn.lastWrittenTop = nextTop;
        viewportEl.scrollTop = nextTop;
        if (progress >= 1) finish();
        else frame = requestAnimationFrame(tick);
      };
      /* The keyboard, a loading figure or the composer can move the dock while
         the prompt is still flying. Re-aim at the fresh offset from wherever
         the glide currently is instead of landing on a stale target and
         snapping afterwards. */
      turn.retargetGlide = (target: number) => {
        if (finished || Math.abs(target - to) <= 0.5) return;
        to = target;
        from = viewportEl.scrollTop;
        started = performance.now();
        duration = glideDuration(to - from, true);
        ease = easeOutFluid;
        window.clearTimeout(timer);
        timer = window.setTimeout(finish, duration + 180);
      };
      turn.cancelGlide = cleanup;
      frame = requestAnimationFrame(tick);
      timer = window.setTimeout(finish, duration + 180);
    },
    [settle, syncTurn, viewport],
  );
  glideRef.current = startGlide;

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
          align: true,
          gliding: false,
          ready: false,
          settled: false,
          lastWrittenTop: viewportEl.scrollTop,
          glideGraceUntil: 0,
          cancelGlide: null,
          retargetGlide: null,
          observer: null,
          cleanupListeners: null,
        };
        active.current = turn;
        turn.reserve = reserve;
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
            /* A fling that was still coasting when the send landed — or a
               scroll event queued before the first write — reports a foreign
               position without being a reader gesture. Give the glide a beat
               to win before reading it as an interruption. */
            if (performance.now() >= turn.glideGraceUntil && Math.abs(top - turn.lastWrittenTop) > 4)
              releaseAlign(turn);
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
      if (armTimer.current !== null) window.clearTimeout(armTimer.current);
      armTimer.current = null;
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
