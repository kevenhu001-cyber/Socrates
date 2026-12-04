// src/legacy/scrollPill.ts — Phase C-2.2 extraction
// "↓ new response" pill shown when the user has scrolled away from
// the bottom of the chat and a new assistant delta arrives. Clicking
// the pill snaps the scroller back to the bottom.
//
// The module registers a single global `scroll` listener (capture
// phase) that toggles `state._userScrolledAway` based on whether the
// user is currently within `SCROLL_SLACK` of the bottom. This flag is
// read by addStreamingMessage (in app entry) to decide whether to auto
// snap-to-bottom.
import { cancelScrollAnimation, scrollContainer, smoothScrollToBottom } from './scroll.ts';
import { recordScrollIntent } from './scrollCoordinator.ts';
import { planSendGlide } from '../../ui/motion/index.ts';
import { dispatchUi, uiStore } from '../../store/index.ts';

const SCROLL_SLACK = 64; /* pixels from bottom considered "pinned" */

/* Timestamp of the most recent user scroll gesture (wheel, touch drag,
   keyboard scroll key, or a pill click). legacy/keyboard/index.ts snapshots
   this when a keyboard transition begins and abandons its transcript
   compensation as soon as a newer gesture lands — a live gesture always
   owns the scroll. */
let lastUserScrollIntentAt = 0;

export function getLastScrollIntentAt() {
  return lastUserScrollIntentAt;
}

function markUserScrollIntent() {
  lastUserScrollIntentAt = Date.now();
  recordScrollIntent();
}

/* A layout compensation (chat/turn/anchor/ retiring a spent answer
   reserve) writes scrollTop upward while the visible content does not
   move at all. Ignore the position listener for a beat so that
   programmatic write is not misread as the reader scrolling away.
   Wheel/touch/key handlers above still register real gestures. */
let positionIntentSuppressedUntil = 0;

export function suppressScrollPositionIntent(ms: number) {
  const duration = Number(ms);
  positionIntentSuppressedUntil =
    Date.now() + (Number.isFinite(duration) && duration > 0 ? duration : 120);
}

function isOverlayControl(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    Boolean(target.closest('[role="dialog"], [role="menu"], [role="search"]'))
  );
}

function bindScrollGestureListeners(releasePin: () => void, clearUpIntent: () => void) {
  document.addEventListener(
    'wheel',
    function (ev) {
      const scroller = scrollContainer();
      if (
        isOverlayControl(ev.target) ||
        !scroller ||
        !(ev.target instanceof Node) ||
        !scroller.contains(ev.target)
      )
        return;
      markUserScrollIntent();
      if (ev.deltaY < 0) releasePin();
      else if (ev.deltaY > 0) clearUpIntent();
    },
    { passive: true, capture: true },
  );

  let touchY: number | null = null;
  document.addEventListener(
    'touchstart',
    function (ev) {
      const scroller = scrollContainer();
      touchY =
        isOverlayControl(ev.target) ||
        !scroller ||
        !(ev.target instanceof Node) ||
        !scroller.contains(ev.target)
          ? null
          : (ev.touches[0]?.clientY ?? null);
    },
    { passive: true, capture: true },
  );
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (event.target === scrollContainer()) recordScrollIntent();
    },
    { passive: true, capture: true },
  );

  document.addEventListener(
    'touchmove',
    function (ev) {
      if (touchY == null || !ev.touches || !ev.touches.length) return;
      const y = ev.touches[0].clientY;
      if (y !== touchY) recordScrollIntent();
      if (Math.abs(y - touchY) > 4) lastUserScrollIntentAt = Date.now();
      if (y - touchY > 4) releasePin(); /* finger down = scrolling up */
      else if (touchY - y > 4) clearUpIntent();
      touchY = y;
    },
    { passive: true, capture: true },
  );

  document.addEventListener(
    'keydown',
    function (ev) {
      const el = ev.target;
      if (ev.isComposing || isOverlayControl(el)) return;
      const tag = el && (el as Element).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (el && (el as HTMLElement).isContentEditable))
        return;
      if (ev.key === 'ArrowUp' || ev.key === 'PageUp' || ev.key === 'Home') {
        releasePin();
      } else if (ev.key === 'End') {
        markUserScrollIntent();
        clearUpIntent();
      } else if (ev.key === 'ArrowDown' || ev.key === 'PageDown' || ev.key === ' ') {
        recordScrollIntent();
      }
    },
    true,
  );
}

/* Idempotent: window flag prevents re-registering on hot-reload. */
let wired = false;
export function wireScrollPill() {
  if (wired) return;
  wired = true;

  let debounceTmo: number | null = null;
  let lastScrollTop: number | null = null;
  let lastScrollHeight = 0;
  let lastClientHeight = 0;
  let lastScroller = scrollContainer();
  if (lastScroller) {
    lastScrollTop = lastScroller.scrollTop;
    lastScrollHeight = lastScroller.scrollHeight;
    lastClientHeight = lastScroller.clientHeight;
  }

  /* the scroll-position listener below cannot
     tell an upward wheel flick from the layout growing underneath the
     reader: while an answer streams, doRender() snaps scrollTop to the
     bottom every ~50-120ms, so a wheel/touch scroll that begins inside
     the pin slack is undone before it can escape — the transcript feels
     locked during streaming. Listen for the INPUT (wheel up / touch
     drag / keyboard) instead of the resulting position: any upward
     intent releases the pin immediately, and a short guard stops the
     programmatic snap's own scroll event from re-pinning the reader
     against their will. Scrolling back down (or clicking the pill)
     clears the guard so the bottom re-pins naturally. */
  let upIntentAt = 0;
  const UP_INTENT_GUARD_MS = 600;

  function releasePin() {
    upIntentAt = Date.now();
    markUserScrollIntent();
    const list = scrollContainer();
    if (list) cancelScrollAnimation(list);
    if (!uiStore.getState()._userScrolledAway) {
      dispatchUi({ type: 'ui/set', key: '_userScrolledAway', value: true });
    }
  }

  bindScrollGestureListeners(releasePin, () => {
    upIntentAt = 0;
  });

  /* A scroll event that arrives in the same frame as a layout change
     (scrollHeight or clientHeight moved) is usually the browser clamping
     the position to the new content, not the reader scrolling: retiring a
     send-anchor stub, an inline image decoding, or a reserve releasing
     can pull scrollTop hundreds of pixels "up" without any gesture.
     Treating that as intent strands the reader above the new bottom
     and kills the streaming follow mid-answer.

     "Usually" is the whole bug: while an answer streams, scrollHeight
     moves almost every frame, so an unconditional early return swallowed
     every genuine upward gesture that happened to land on a growing
     frame — a wheel flick or PageUp inside the pin slack was discarded
     and the reader stayed locked to the bottom. Only a position change
     that a clamp can explain is skipped: the new top is at or beyond the
     new maximum (the browser pulled it back) and it did not move DOWN.
     A real upward move that still sits below the new maximum is intent,
     and falls through to the ordinary sampler. */
  function sampleThroughLayoutClamp(sc: HTMLElement): boolean {
    const previousHeight = lastScrollHeight;
    const previousTop = lastScrollTop;
    const layoutChanged =
      sc.scrollHeight !== lastScrollHeight || sc.clientHeight !== lastClientHeight;
    lastScrollHeight = sc.scrollHeight;
    lastClientHeight = sc.clientHeight;
    if (!layoutChanged) return false;
    const maxTop = Math.max(0, sc.scrollHeight - sc.clientHeight);
    const clamped = sc.scrollTop >= maxTop - 1;
    const movedDown = lastScroller === sc && previousTop != null && sc.scrollTop > previousTop + 1;
    /* A transcript that SHRANK above the reader (the send anchor retiring
       its reserve, a tool card collapsing, a remount dropping its guess)
       pulls scrollTop up by up to the removed height with no gesture. That
       is the same clamp as a grow-to-max move, just in the other direction:
       treat a drop no larger than the shrink as layout, not as reading
       intent. Without this, the first settle after send marked a pinned
       reader as "scrolled away" and every later delta stopped following. */
    const shrank = previousHeight - sc.scrollHeight;
    const topDrop = previousTop != null ? previousTop - sc.scrollTop : 0;
    const shrinkClamp = shrank > 1 && topDrop > 0 && topDrop <= shrank + 12;
    if (!clamped && !movedDown && !shrinkClamp) return false;
    lastScroller = sc;
    lastScrollTop = sc.scrollTop;
    return true;
  }

  document.addEventListener(
    'scroll',
    function (ev) {
      const sc = scrollContainer();
      if (!sc) return;
      /* Ignore scroll events from child elements (code blocks with
       overflow-y, inline iframes, etc.) — only the main chat
       scroller's position determines user intent. Without this
       guard, scrolling inside a <pre> code block or a viz iframe
       could set _userScrolledAway=true and break auto-scroll. */
      if (ev.target !== sc) return;
      /* velocityScrollTo() tags the list with
       `data-auto-scrolling="true"` while it programmatically
       scrolls. Any scroll event fired during that window is from
       our own interpolation, not the user; flipping
       _userScrolledAway here would break the keyboard/scroll
       lockstep guarantee (the keyboard lift would stop being
       followed by the scroll because wasPinned would already be
       false by the time the inset animation reached its target). */
      if (sc.dataset.autoScrolling === 'true') return;
      if (sampleThroughLayoutClamp(sc)) return;
      if (Date.now() < positionIntentSuppressedUntil) {
        /* Programmatic layout compensation — keep the sampler in sync and
         do not interpret the write as reader intent. */
        lastScroller = sc;
        lastScrollTop = sc.scrollTop;
        return;
      }
      const previousTop = sc === lastScroller ? lastScrollTop : null;
      lastScroller = sc;
      lastScrollTop = sc.scrollTop;
      const atBottom = sc.scrollHeight - sc.scrollTop - sc.clientHeight <= SCROLL_SLACK;
      if (atBottom) {
        /* Ignore "back at bottom" while an upward intent is fresh — it is
         the streaming snap fighting the user, not the user returning. */
        if (Date.now() - upIntentAt < UP_INTENT_GUARD_MS) return;
        dispatchUi({ type: 'ui/set', key: '_userScrolledAway', value: false });
      } else {
        if (!uiStore.getState()._userScrolledAway) {
          /* Only an upward position change means the reader left the latest
           answer. Composer growth, keyboard avoidance, and late rich-content
           layout all reduce the visible viewport without changing scrollTop;
           treating those geometry-only events as user intent strands the
           reader above the bottom. Downward programmatic snaps followed by
           same-task content growth must not release the pin either. */
          /* Layout settling (font metrics, image decode, appended content) can
           nudge scrollTop a few pixels upward without any user intent, and
           those tiny movements used to flip _userScrolledAway, killing the
           content-follow for a reader who was still pinned. Real scroll-aways
           (scrollbar drag, wheel/touch/keyboard) move by tens+ of pixels, and
           the input-based listeners above already catch those gestures, so a
           12px position threshold is safe. */
          const movedUp = previousTop != null && sc.scrollTop < previousTop - 12;
          if (movedUp && !debounceTmo) {
            dispatchUi({ type: 'ui/set', key: '_userScrolledAway', value: true });
            debounceTmo = setTimeout(function () {
              debounceTmo = null;
            }, 300);
          }
        }
      }
    },
    true,
  ); /* useCapture so we catch scroll on any child element */

  /* Pill activation — the static host is a div with role=button because the
     shell must not add a native control (the shadcn ratchet counts those).
     A real button activates on Enter/Space by itself; a div does not, so
     both gestures are wired here. */
  function activateNewReplyPill(): void {
    const sc = scrollContainer();
    upIntentAt = 0;
    markUserScrollIntent();
    dispatchUi({ type: 'ui/set', key: '_userScrolledAway', value: false });
    if (sc) {
      const bottom = () => Math.max(0, sc.scrollHeight - sc.clientHeight);
      smoothScrollToBottom(sc, {
        owner: 'user',
        target: bottom,
        plan: planSendGlide(bottom() - sc.scrollTop, sc.clientHeight),
      });
    }
  }

  document.addEventListener('click', function (ev) {
    let t: Element | null = ev.target instanceof Element ? ev.target : null;
    while (t && t !== document.body) {
      if (t.id === 'newReplyPill') {
        activateNewReplyPill();
        return;
      }
      t = t.parentElement;
    }
  });

  /* Keyboard parity for the div-based control: Enter and Space are the two
     native button activation keys. */
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    if (ev.target instanceof Element && ev.target.id === 'newReplyPill') {
      ev.preventDefault();
      activateNewReplyPill();
    }
  });
}
