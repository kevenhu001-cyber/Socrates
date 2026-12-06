import { transcriptShell } from '../../ui/transcriptHost.ts';
import { shellHost } from '../../ui/shellHosts.ts';
import type { ScrollOwner } from './scrollCoordinator.ts';
interface ScrollPlan {
  duration: number;
  snap?: boolean;
  ease?: (progress: number) => number;
  distance?: number;
}
interface ScrollOptions {
  smooth?: boolean;
  owner?: ScrollOwner;
  retarget?: boolean;
  target?: () => number;
  plan?: ScrollPlan;
  motion?: Parameters<typeof planMotionForUser>[1];
}
interface ScrollMetrics {
  scrollHeight: number;
  scrollTop: number;
  clientHeight: number;
}
interface ContentMetrics extends ScrollMetrics {
  msg?: HTMLElement | null;
  msgHeight?: number | null;
}
interface PinState {
  lastMetrics: ContentMetrics | null;
  lastPinned: boolean;
  observedViewportHeight: number | null;
}
interface MessageObserverHooks {
  getLastMessage(): HTMLElement | null;
  setLastMessage(message: HTMLElement | null): void;
  readMetrics(): ContentMetrics | null;
  setContentMetrics(metrics: ContentMetrics | null): void;
  scheduleContentFollow(): void;
  rememberMetrics(): void;
}
interface ComposerResizeHooks {
  readMetrics(): ContentMetrics | null;
  keyboardTransitionActive(): boolean;
  userScrolledAway(): boolean;
  rememberMetrics(): void;
}
interface ScrollSetup {
  owner: ScrollOwner;
  ownerToken: number;
  startTop: number;
  targetTop: number;
  distance: number;
  liveTarget: (() => number) | null;
  resolveTarget: () => number;
  options: ScrollOptions;
  plan: ScrollPlan | null;
}
interface ScrollAnimation extends Omit<ScrollSetup, 'options' | 'plan'> {
  list: HTMLElement;
  duration: number;
  ease: (progress: number) => number;
  settle: () => void;
  promise: Promise<void>;
  resolvePromise: () => void;
  direction: number;
  startedAt: number;
  followsBottom: boolean;
  lastFrameAt: number;
  velocity: number;
  idleSince: number;
  handle: number;
  cancelled: boolean;
  intentRevision: number;
  lastWrittenTop: number;
  stop: () => void;
  onScroll: () => void;
}
import { planMotionForUser, easeOutHouse, smoothDampStep } from '../../ui/motion/index.ts';
import { hasMobileComposerFocus } from '../../composer/keyboardGeometry.ts';
import { isPinnedToBottom, KEYBOARD_PIN_SLACK, shouldAutoScroll } from './scrollDecision.ts';
import {
  beginScrollOwner,
  endScrollOwner,
  ownsScrollOwner,
  scrollIntentRevision,
  writeScrollTop,
} from './scrollCoordinator.ts';
import { sessionBridge, uiBridge } from '../../store/index.ts';
import { TurnAnchorList } from '@/chat/turn/anchor/ownership.ts';
import { reportSwallow as reportEmptyCatch } from '../../util/reportSwallow.ts';

// src/legacy/scroll.ts — Phase 1.4 extraction (app entrypoint A.4)
// scrollContainer() returns whichever element is currently the
// scrollable surface (#msgList when chat/tutor active, else
// #mainContent for start screen / settings). Centralises the
// "where do I scroll" question for ~12 callers across app entrypoint.
//
// velocityScrollTo() is the lower-level primitive: it scrolls an
// arbitrary target in `distance` px using the velocity-based duration
// planner in legacy/motion/index.ts. smoothScrollToBottom() is layered on top of
// velocityScrollTo() so the data-auto-scrolling flag and cancellation
// semantics are written once. Keyboard geometry itself is handled by
// legacy/keyboard/index.ts; this module only re-anchors a pinned transcript
// after the browser applies that geometry.
//
// smoothScrollToBottom() centralises the "glide to the new bottom"
// motion for send, keyboard open, and in-message content growth.
// prefers-reduced-motion degrades to an instant snap.
//
// scrollToBottomIfPinned() snaps back to bottom (or preserves the
// relative scroll position) after a font-size / width change so
// the user's visible window doesn't end up mid-list.
//
// initChatComposerReserve() keeps its legacy public name, but no longer
// measures the composer into a CSS padding variable. The composer now
// participates in the chat flex layout; this controller only preserves
// bottom-follow intent for in-message content growth (streaming text,
// image decode, tool card expansion). Keyboard-driven layout shifts
// are measured by legacy/keyboard/index.ts and re-anchor the transcript after
// the flex layout settles.

/* The page's scrollable area is .msg-list (when chat/tutor is
   active) or #mainContent (for the start screen, settings, etc.).
   Return whichever is currently scrollable. This centralises the
   "where do I scroll" question so we don't have to chase it every
   time we add a new auto-scroll point. */
export function scrollContainer() {
  const ml = transcriptShell() ?? shellHost('msgList');
  /* A visible chat always owns scrolling, even before its first overflow.
     Falling back to #mainContent at the exact non-scrollable -> scrollable
     boundary makes the first long reply target the wrong element and leaves
     the transcript one render behind the real bottom. */
  if (ml && ml.offsetParent !== null) {
    return ml;
  }
  return transcriptShell()?.closest<HTMLElement>('#mainContent') ?? null;
}

/* Detect reduced-motion preference once and cache it. Browsers do not
   fire change events here reliably inside WebView, so the cached value
   is acceptable for a UX animation preference. `globalThis` fallback
   covers the Node unit-test stub. */
function prefersReducedMotion() {
  try {
    const host =
      typeof window !== 'undefined'
        ? window
        : typeof globalThis !== 'undefined'
          ? globalThis
          : null;
    if (!host || typeof host.matchMedia !== 'function') return false;
    return host.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (_) {
    return false;
  }
}

/* Cache the last animation started by velocityScrollTo on a given
   list so a follow-up call (e.g. keyboard inset changes from 250 to
   280 px mid-animation) cancels the previous one and starts a fresh
   run from the current position. Cancelling is essential — without
   it, two parallel scroll animations race and the visible scrollTop
   jitters between their interpolated values. */
const activeScrollAnims = new WeakMap<HTMLElement, ScrollAnimation>();

/* Cancel any velocityScrollTo animation currently running on `list`.
   Shared by velocityScrollTo itself (a newer motion supersedes an older
   one) and by the composer-geometry pin watch, which needs to stop a
   stale content-follow motion before snapping the reader to a new
   bottom. */
function cancelScrollAnimationFor(list: HTMLElement | null | undefined) {
  if (list) activeScrollAnims.get(list)?.stop();
}

/* Public cancellation hook: the send path (chat/turn/anchor/) takes the
   transcript over the moment a turn is submitted, so any content-follow or
   bottom glide still in flight must stop before the send glide starts. */
export function cancelScrollAnimation(list: TurnAnchorList) {
  cancelScrollAnimationFor(list);
}

/* `easeOutQuint` lives in legacy/motion/index.ts alongside the velocity planner
   so the per-frame interpolation matches the curve used by scroll
   consumers. */

/* Glide the chat container from its current `scrollTop` to
   `targetTop` using the velocity-based duration planner from
   legacy/motion/index.ts. Honours prefers-reduced-motion (snaps) and
   `opts.smooth:false` (snaps). Returns a Promise that resolves when
   the animation settles, or immediately when snapping.

   The planner guarantees a constant perceived velocity regardless of
   the distance. Keyboard inset geometry is deliberately not animated by
   this function; legacy/keyboard applies the measured CSS inset directly
   and only asks this function to restore a pinned transcript after layout.

   Implementation: manual requestAnimationFrame interpolation of
   `list.scrollTop`. WAAPI cannot animate scrollTop directly (it is
   a JS property, not a CSS property), and the platform's
   `scrollTo({behavior:'smooth'})` ignores the duration we want —
   we use it only to seed a fast first paint, then drive the rest of
   the motion ourselves so duration, easing, and cancellation are
   all under our control. Cancellation matters: rapid keyboard show
   / hide cycles must not leave a stray rAF writing to scrollTop
   after the user has manually scrolled.

   Side effect: sets `data-auto-scrolling="true"` on the container
   while the motion runs and clears it on completion so the global
   scroll listener (scrollPill.js) does not treat the programmatic
   motion as user scroll-away intent. */
export function velocityScrollTo(
  list: HTMLElement | null,
  targetTop: number,
  opts: ScrollOptions = {},
) {
  if (!list) return Promise.resolve();
  const options = opts || {};
  const active = activeBottomFollowAnimation(list, options);
  return active || startScroll(list, targetTop, options);
}

function activeBottomFollowAnimation(list: HTMLElement, options: ScrollOptions) {
  const active = activeScrollAnims.get(list);
  return options.retarget === true &&
    options.smooth !== false &&
    active &&
    active.followsBottom &&
    active.owner === (options.owner || 'content') &&
    animationIsCurrent(active) &&
    !prefersReducedMotion()
    ? active.promise
    : null;
}

function isFollowingBottom(list: HTMLElement): boolean {
  const active = activeScrollAnims.get(list);
  return (
    !!active && active.followsBottom && active.owner === 'content' && animationIsCurrent(active)
  );
}

function resolveUsableScrollPlan(
  injectedPlan: ScrollPlan | null,
  liveTarget: (() => number) | null,
  resolveTarget: () => number,
  startTop: number,
  absDistance: number,
): { usablePlan: ScrollPlan | null; liveDistance: number } {
  const liveDistance = liveTarget ? Math.abs(resolveTarget() - startTop) : absDistance;
  const plannedDistance =
    injectedPlan && typeof injectedPlan.distance === 'number' ? injectedPlan.distance : null;
  const staleSnapPlan = Boolean(
    injectedPlan &&
    injectedPlan.snap &&
    plannedDistance !== null &&
    liveDistance > plannedDistance + 24,
  );
  const usablePlan = injectedPlan && !staleSnapPlan ? injectedPlan : null;
  return { usablePlan, liveDistance };
}

function startScroll(list: HTMLElement, targetTop: number, options: ScrollOptions) {
  const owner = options.owner || 'content';
  const startTop = list!.scrollTop;
  /* `opts.target` — a live target. Re-read every frame (and clamped to the
     reachable range) so a layout that settles mid-glide (a React commit, a
     reserve repaint, a late image) bends the motion toward the real
     destination instead of landing on a stale one and snapping. */
  const liveTarget = typeof options.target === 'function' ? options.target : null;
  const resolveTarget = targetResolver(list, targetTop, liveTarget);
  const initialTarget = resolveTarget();
  const distance = initialTarget - startTop;
  if (!isFinite(distance)) return Promise.resolve();
  const ownerToken = beginScrollOwner(list, owner);
  if (ownerToken == null) return Promise.resolve();
  if (distance === 0) {
    cancelScrollAnimationFor(list);
    endScrollOwner(list, ownerToken);
    return Promise.resolve();
  }
  const absDistance = Math.abs(distance);
  const reduced = prefersReducedMotion();
  const injectedPlan = options.plan && typeof options.plan === 'object' ? options.plan : null;
  const { usablePlan, liveDistance } = resolveUsableScrollPlan(
    injectedPlan,
    liveTarget,
    resolveTarget,
    startTop,
    absDistance,
  );
  const snap = shouldSnapScroll(options, reduced, liveDistance, usablePlan);
  if (snap) {
    snapScrollToTarget(list, liveTarget ? resolveTarget() : targetTop, owner, ownerToken);
    return Promise.resolve();
  }
  return animateScroll(list, {
    owner,
    ownerToken,
    startTop,
    targetTop,
    distance,
    liveTarget,
    resolveTarget,
    options,
    plan: usablePlan,
  });
}

function targetResolver(list: HTMLElement, targetTop: number, liveTarget: (() => number) | null) {
  if (!liveTarget)
    return function () {
      return targetTop;
    };
  return function () {
    let next = Number(liveTarget());
    if (!isFinite(next)) next = Number(targetTop);
    if (!isFinite(next)) next = list.scrollTop;
    const max = Math.max(0, (list.scrollHeight || 0) - (list.clientHeight || 0));
    return Math.max(0, Math.min(max, next));
  };
}

function shouldSnapScroll(
  options: ScrollOptions,
  reduced: boolean,
  distance: number,
  injectedPlan: ScrollPlan | null,
) {
  return (
    reduced ||
    options.smooth === false ||
    (distance <= 24 && !options.retarget) ||
    typeof requestAnimationFrame !== 'function' ||
    !!(injectedPlan && (injectedPlan.snap || !(injectedPlan.duration > 0)))
  );
}

function beginAutoScrollState(list: HTMLElement) {
  const previous = list.dataset.autoScrolling;
  list.dataset.autoScrolling = 'true';
  return function () {
    try {
      if (previous === undefined) delete list.dataset.autoScrolling;
      else list.dataset.autoScrolling = previous;
    } catch (_) {
      reportEmptyCatch(_, 'empty catch: legacy/scroll.ts');
      /* detached node */
    }
  };
}

function snapScrollToTarget(
  list: HTMLElement,
  targetTop: number,
  owner: ScrollOwner,
  ownerToken: number,
) {
  cancelScrollAnimationFor(list);
  const settle = beginAutoScrollState(list);
  writeScrollTop(list, targetTop, owner);
  settle();
  endScrollOwner(list, ownerToken);
}

function animateScroll(list: HTMLElement, config: ScrollSetup) {
  const {
    owner,
    ownerToken,
    startTop,
    targetTop,
    distance,
    liveTarget,
    resolveTarget,
    options,
    plan: injectedPlan,
  } = config;
  const plan: ScrollPlan = injectedPlan || planMotionForUser(Math.abs(distance), options.motion);
  const duration = plan.duration;
  const ease = typeof plan.ease === 'function' ? plan.ease : easeOutHouse;
  cancelScrollAnimationFor(list);
  const settle = beginAutoScrollState(list);
  let resolvePromise!: () => void;
  const promise = new Promise<void>(function (resolve) {
    resolvePromise = resolve;
  });
  const animation: ScrollAnimation = {
    list,
    owner,
    ownerToken,
    startTop,
    targetTop,
    distance,
    liveTarget,
    resolveTarget,
    duration,
    ease,
    settle,
    promise,
    resolvePromise,
    direction: distance > 0 ? 1 : -1,
    startedAt: 0,
    followsBottom: options.retarget === true,
    lastFrameAt: 0,
    velocity: 0,
    idleSince: 0,
    handle: 0,
    cancelled: false,
    intentRevision: scrollIntentRevision(),
    lastWrittenTop: startTop,
    stop: () => undefined,
    onScroll: () => undefined,
  };
  animation.stop = function () {
    stopScrollAnimation(animation);
  };
  animation.onScroll = function () {
    cancelOnForeignScroll(animation);
  };
  list.addEventListener('scroll', animation.onScroll, { passive: true });
  activeScrollAnims.set(list, animation);
  animation.handle = requestAnimationFrame((now) => advanceScrollAnimation(animation, now));
  return promise;
}

function cancelOnForeignScroll(animation: ScrollAnimation) {
  if (animation.cancelled) return;
  const { list, lastWrittenTop } = animation;
  // A shrinking layout can clamp the scroll position without reader input.
  const bottom = Math.max(0, list.scrollHeight - list.clientHeight);
  if (
    animation.followsBottom &&
    lastWrittenTop > bottom &&
    Math.abs(list.scrollTop - bottom) <= 1
  ) {
    animation.lastWrittenTop = list.scrollTop;
    animation.velocity = 0;
    return;
  }
  if (Math.abs(list.scrollTop - lastWrittenTop) > 1) animation.stop();
}

function stopScrollAnimation(animation: ScrollAnimation) {
  if (animation.cancelled) return;
  animation.cancelled = true;
  if (animation.handle) cancelAnimationFrame(animation.handle);
  animation.list.removeEventListener('scroll', animation.onScroll);
  if (activeScrollAnims.get(animation.list) === animation) {
    activeScrollAnims.delete(animation.list);
    animation.settle();
  }
  endScrollOwner(animation.list, animation.ownerToken);
  animation.resolvePromise();
}

function animationIsCurrent(animation: ScrollAnimation): boolean {
  return (
    ownsScrollOwner(animation.list, animation.ownerToken) &&
    animation.intentRevision === scrollIntentRevision()
  );
}

function advanceScrollAnimation(animation: ScrollAnimation, now: number) {
  if (animation.cancelled) return;
  const { list } = animation;
  if (
    !animationIsCurrent(animation) ||
    (animation.owner !== 'user' && list.dataset && list.dataset.turnViewportOwner === 'turn') ||
    (typeof window !== 'undefined' && uiBridge.getSnapshot()._userScrolledAway)
  ) {
    animation.stop();
    return;
  }
  if (animation.followsBottom) {
    if (!advanceBottomFollow(animation, now)) return;
  } else if (!advanceFixedGlide(animation, now)) {
    return;
  }
  animation.handle = requestAnimationFrame((frameTime) =>
    advanceScrollAnimation(animation, frameTime),
  );
}

function advanceFixedGlide(animation: ScrollAnimation, now: number): boolean {
  const { list } = animation;
  if (!animation.startedAt) animation.startedAt = now;
  const elapsed = now - animation.startedAt;
  if (elapsed >= animation.duration) {
    writeScrollTop(
      list,
      animation.liveTarget ? animation.resolveTarget() : animation.targetTop,
      animation.owner,
    );
    animation.stop();
    return false;
  }
  const next = nextScrollPosition(animation, elapsed / animation.duration);
  writeScrollTop(list, next, animation.owner);
  animation.lastWrittenTop = list.scrollTop;
  return true;
}

// A missed frame must not spend two frames of motion all at once. Keep
// implicit following at most one prose line per painted frame; explicit
// return-to-latest and reduced-motion snaps keep their own behavior.
const MAX_BOTTOM_FOLLOW_FRAME_PX = 18;
// Don't spend several painted frames creeping through the last few pixels.
const BOTTOM_FOLLOW_SETTLE_PX = 8;

function advanceBottomFollow(animation: ScrollAnimation, now: number): boolean {
  const { list } = animation;
  const current = list.scrollTop;
  const remaining = animation.resolveTarget() - current;
  const elapsed = animation.lastFrameAt
    ? Math.max(1, Math.min(32, now - animation.lastFrameAt))
    : 16;
  animation.lastFrameAt = now;
  if (remaining > BOTTOM_FOLLOW_SETTLE_PX) {
    // Carry velocity across streamed chunks rather than starting a new ease-out
    // at every line. Large layout changes catch up faster without a hard snap.
    const spring = smoothDampStep(
      current,
      current + remaining,
      animation.velocity,
      0.07,
      elapsed / 1000,
    );
    const speedLimit = 0.75 + Math.min(2.5, Math.max(0, remaining - 120) / 200);
    const step = Math.min(
      remaining,
      Math.max(1, spring.value - current),
      elapsed * speedLimit,
      MAX_BOTTOM_FOLLOW_FRAME_PX,
    );
    animation.velocity = Math.min(spring.velocity, speedLimit * 1000);
    if (!writeScrollTop(list, current + step, animation.owner)) {
      animation.stop();
      return false;
    }
    animation.lastWrittenTop = list.scrollTop;
    animation.idleSince = 0;
    return true;
  }
  if (remaining > 0) {
    writeScrollTop(list, current + remaining, animation.owner);
    animation.lastWrittenTop = list.scrollTop;
  }
  animation.velocity = 0;
  // Keep the live target for nearby chunks even after reaching the current bottom.
  animation.idleSince ||= now;
  if (now - animation.idleSince < 300) return true;
  animation.stop();
  return false;
}

function nextScrollPosition(animation: ScrollAnimation, progress: number) {
  const { startTop, distance, ease, liveTarget, resolveTarget, direction, lastWrittenTop } =
    animation;
  if (!liveTarget) return startTop + distance * ease(progress);
  const target = resolveTarget();
  let next = startTop + (target - startTop) * ease(progress);
  if (direction > 0) {
    next = Math.max(next, lastWrittenTop);
    if (next > target) next = target;
  } else {
    next = Math.min(next, lastWrittenTop);
    if (next < target) next = target;
  }
  return next;
}

function measureContentGrowth(
  previous: ContentMetrics | null,
  current: ContentMetrics | null,
  list: HTMLElement,
) {
  const sameMessage = !!(
    previous &&
    current &&
    previous.msg &&
    previous.msg === current.msg &&
    previous.msgHeight != null &&
    current.msgHeight != null
  );
  const growth = sameMessage ? current.msgHeight! - previous.msgHeight! : null;
  const grew =
    !!current &&
    (growth != null ? growth > 1 : !!previous && current.scrollHeight > previous.scrollHeight + 1);
  const beforeGrowth =
    previous && list
      ? {
          scrollHeight: growth != null ? current!.scrollHeight - growth : previous.scrollHeight,
          scrollTop: list.scrollTop,
          clientHeight: previous.clientHeight,
        }
      : null;
  return { grew: grew, beforeGrowth: beforeGrowth };
}

function contentFollowIsBlocked(list: HTMLElement, lastMessage: HTMLElement | null) {
  const retryOwnsViewport = !!(
    lastMessage && lastMessage.getAttribute('data-viewport-anchor') === 'retry'
  );
  const turnAnchorSettling = !!(list && list.dataset && list.dataset.turnAnchorSettling === 'true');
  const turnAnchorHold = !!(list && list.dataset && list.dataset.turnAnchorHold === 'true');
  return retryOwnsViewport || turnAnchorSettling || turnAnchorHold;
}

function createMessageObservers(list: HTMLElement, hooks: MessageObserverHooks) {
  const resizeObserver =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver(function () {
          hooks.scheduleContentFollow();
        })
      : null;
  const subtreeObserver =
    typeof MutationObserver === 'function'
      ? new MutationObserver(() => hooks.scheduleContentFollow())
      : null;

  function observeLastMessage() {
    const messages = list.querySelectorAll<HTMLElement>(':scope > .msg');
    const next = messages.length ? messages[messages.length - 1] : null;
    if (next === hooks.getLastMessage()) return;
    resizeObserver?.disconnect();
    hooks.setLastMessage(next);
    /* Appending or replacing a row is not in-message content growth. */
    hooks.setContentMetrics(hooks.readMetrics());
    if (next) resizeObserver?.observe(next);
    if (subtreeObserver) {
      subtreeObserver.disconnect();
      if (next) subtreeObserver.observe(next, { subtree: true, childList: true });
    }
  }

  const mutationObserver =
    typeof MutationObserver === 'function'
      ? new MutationObserver(function () {
          observeLastMessage();
          hooks.rememberMetrics();
        })
      : null;

  function observe() {
    observeLastMessage();
    if (mutationObserver) mutationObserver.observe(list, { childList: true });
  }

  function disconnect() {
    if (resizeObserver) resizeObserver.disconnect();
    if (subtreeObserver) subtreeObserver.disconnect();
    if (mutationObserver) mutationObserver.disconnect();
  }

  return { observe: observe, disconnect: disconnect };
}

/* Glide the scrollable chat container to its current bottom using the
   velocity-based planner. Thin convenience wrapper around
   velocityScrollTo() — the heavy lifting lives there so send-time,
   keyboard-time, and stream-time scroll-to-bottom share one code
   path and consistent cancellation semantics.

   `opts.smooth` defaults to true; setting it to false forces an
   instant snap. Set `retarget: true` for repeated bottom updates so
   one live animation follows the moving scroll boundary. */
export function smoothScrollToBottom(list: HTMLElement | null, opts: ScrollOptions = {}) {
  if (!list) return Promise.resolve();
  const o = opts || {};
  const retarget = o.retarget === true;
  const target = Math.max(0, list.scrollHeight - list.clientHeight);
  if (typeof target !== 'number' || !isFinite(target)) return Promise.resolve();
  return velocityScrollTo(
    list,
    target,
    retarget
      ? {
          ...o,
          target: function () {
            return Math.max(0, (list.scrollHeight || 0) - (list.clientHeight || 0));
          },
        }
      : o,
  );
}

function readLayoutViewportHeight() {
  return typeof window !== 'undefined' ? window.innerHeight : 0;
}

function createComposerResizeHandler(
  list: HTMLElement | null,
  pinState: PinState,
  hooks: ComposerResizeHooks,
  pinSlack: number,
) {
  let layoutViewportHeight = readLayoutViewportHeight();
  return function () {
    const nextLayoutHeight = readLayoutViewportHeight();
    const layoutResized = Math.abs(layoutViewportHeight - nextLayoutHeight) > 1;
    layoutViewportHeight = nextLayoutHeight;
    const current = hooks.readMetrics();
    const heightBeforeResize = pinState.observedViewportHeight;
    if (current) pinState.observedViewportHeight = current.clientHeight;
    if (hooks.keyboardTransitionActive() || !list || hooks.userScrolledAway()) return;

    let pinnedBeforeResize = pinState.lastPinned;
    if (!pinnedBeforeResize && current) {
      const previous = pinState.lastMetrics;
      const heightBefore =
        heightBeforeResize != null ? heightBeforeResize : previous ? previous.clientHeight : null;
      if (heightBefore != null) {
        pinnedBeforeResize = current.scrollHeight - current.scrollTop - heightBefore <= pinSlack;
      }
    }
    if (!pinnedBeforeResize) {
      hooks.rememberMetrics();
      return;
    }
    if (list.dataset && list.dataset.turnViewportOwner === 'turn') return;
    if (layoutResized && hasMobileComposerFocus()) {
      // Android resize-content has already moved the composer in layout.
      // Match that geometry now, instead of trailing it with a content glide.
      smoothScrollToBottom(list, { smooth: false, owner: 'keyboard' });
    } else {
      smoothScrollToBottom(list, { smooth: true, retarget: true });
    }
    hooks.rememberMetrics();
  };
}

function observeComposerLayout(
  list: Element,
  chatView: Element | null,
  followResize: () => void,
  keyboardTransitionActive: () => boolean,
) {
  let disposed = false;
  const onResize = () => {
    if (!disposed) followResize();
  };
  const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(onResize) : null;
  if (resizeObserver) {
    if (chatView) {
      try {
        resizeObserver.observe(chatView, { box: 'border-box' });
      } catch (_) {
        resizeObserver.observe(chatView);
      }
    }
    try {
      resizeObserver.observe(list, { box: 'border-box' });
    } catch (_) {
      resizeObserver.observe(list);
    }
  }

  let keyboardStyleFollowFrame = 0;
  const styleObserver =
    typeof MutationObserver === 'function' && document.documentElement
      ? new MutationObserver(function () {
          const root = document.documentElement;
          const inset = parseFloat(root.style.getPropertyValue('--keyboard-inset')) || 0;
          if (
            disposed ||
            inset <= 0 ||
            root.dataset.keyboardOpen === 'true' ||
            keyboardTransitionActive() ||
            keyboardStyleFollowFrame
          )
            return;
          keyboardStyleFollowFrame = requestAnimationFrame(function () {
            keyboardStyleFollowFrame = 0;
            onResize();
          });
        })
      : null;
  if (styleObserver)
    styleObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style'],
    });

  function disconnect() {
    disposed = true;
    if (resizeObserver) resizeObserver.disconnect();
    if (keyboardStyleFollowFrame) cancelAnimationFrame(keyboardStyleFollowFrame);
    if (styleObserver) styleObserver.disconnect();
  }
  return { disconnect: disconnect };
}

function createPinMetrics(
  list: HTMLElement,
  pinState: PinState,
  getLastMessage: () => HTMLElement | null,
  pinSlack: number,
) {
  function readMetrics() {
    if (!list) return null;
    const message = getLastMessage();
    return {
      scrollHeight: list.scrollHeight,
      scrollTop: list.scrollTop,
      clientHeight: list.clientHeight,
      msg: message,
      msgHeight: message ? message.offsetHeight : null,
    };
  }
  function userScrolledAway() {
    return !!uiBridge.getSnapshot()._userScrolledAway;
  }
  function wasPinned(metrics: ScrollMetrics | null) {
    return (
      !!metrics &&
      !userScrolledAway() &&
      isPinnedToBottom(metrics.scrollHeight - metrics.scrollTop - metrics.clientHeight, pinSlack)
    );
  }
  function rememberMetrics() {
    const current = readMetrics();
    if (!current) return;
    const previous = pinState.lastMetrics;
    const geometryOnly =
      pinState.lastPinned &&
      previous &&
      current.scrollHeight === previous.scrollHeight &&
      current.clientHeight !== previous.clientHeight &&
      Math.abs(current.scrollTop - previous.scrollTop) <= 1;
    pinState.lastMetrics = current;
    if (!geometryOnly) {
      pinState.lastPinned =
        !userScrolledAway() &&
        (wasPinned(current) || (pinState.lastPinned && isFollowingBottom(list)));
    }
  }
  function rememberScrollPosition() {
    const current = readMetrics();
    if (!current) return;
    const previous = pinState.lastMetrics;
    const previousTop = previous ? previous.scrollTop : current.scrollTop;
    const previousHeight = previous && previous.clientHeight;
    if (
      previousHeight != null &&
      current.clientHeight < previousHeight - 1 &&
      current.scrollTop >= previousTop - 1
    )
      return;
    pinState.lastMetrics = current;
    // A moving bottom is not a reader gesture. Keep the pin while our
    // continuous follower catches up, even outside the geometric slack.
    pinState.lastPinned =
      !userScrolledAway() &&
      (wasPinned(current) || (pinState.lastPinned && isFollowingBottom(list)));
  }
  return { readMetrics, userScrolledAway, wasPinned, rememberMetrics, rememberScrollPosition };
}

/* Keyboard compensation owns its own measured transition. Composer changes
   outside that transition follow the actual transcript resize notifications. */
function keyboardTransitionActive(): boolean {
  const phase = document.documentElement?.dataset.keyboardPhase;
  return phase === 'opening' || phase === 'closing';
}

export function initChatComposerReserve(options: { list?: TurnAnchorList | null } = {}) {
  options = options || {};
  const list = options.list || transcriptShell() || shellHost('msgList');
  if (!list) return () => undefined;

  let contentFrame = 0;
  const pinSlack = KEYBOARD_PIN_SLACK;
  const pinState: PinState = { lastMetrics: null, lastPinned: false, observedViewportHeight: null };
  let lastMessage: HTMLElement | null = null;
  const pinMetrics = createPinMetrics(
    list,
    pinState,
    function () {
      return lastMessage;
    },
    pinSlack,
  );
  const readMetrics = pinMetrics.readMetrics;
  const userScrolledAway = pinMetrics.userScrolledAway;
  const wasPinned = pinMetrics.wasPinned;
  const rememberMetrics = pinMetrics.rememberMetrics;
  const rememberScrollPosition = pinMetrics.rememberScrollPosition;
  /* Scroll events may arrive after layout growth but before its observer.
     They must not consume the previous message-height measurement. */
  let contentMetrics: ContentMetrics | null = null;
  /* True while another controller owns the viewport (see scheduleContentFollow).
     Carries the reader's pin membership across a held window. */
  let followOwnedElsewhere = false;

  /* Follow the actual flex-layout changes, not a second animation loop.
     The bottom follower already retargets as the viewport changes. */
  const chatView =
    typeof document !== 'undefined' ? document.querySelector('#chatView, .chat-view') : null;
  const followComposerResize = createComposerResizeHandler(
    list,
    pinState,
    {
      readMetrics: readMetrics,
      keyboardTransitionActive: keyboardTransitionActive,
      userScrolledAway: userScrolledAway,
      rememberMetrics: rememberMetrics,
    },
    pinSlack,
  );
  const composerLayout = observeComposerLayout(
    list,
    chatView,
    followComposerResize,
    keyboardTransitionActive,
  );

  /* Rich content can keep changing size after the stream has finished:
     images decode, KaTeX/fonts settle, diagrams mount, and tool cards
     expand. Observe the newest message and keep following only when the
     reader was already pinned before that size change. A reader who
     deliberately moved upward keeps the exact same scrollTop. Steady
     stream updates and late rich-content reflows share a single glide. */
  let disposed = false;
  function scheduleContentFollow() {
    if (disposed || contentFrame || !list) return;
    /* Both observers share the pre-growth baseline and one pending frame. */
    const previous = contentMetrics || pinState.lastMetrics;
    const intent = scrollIntentRevision();
    contentFrame = requestAnimationFrame(function () {
      contentFrame = 0;
      if (disposed) return;
      /* Read at execution, not notification: more growth may be coalesced into
         this frame, including the final resize of a streamed answer. */
      const current = readMetrics();
      if (previous?.msg !== current?.msg) return;
      /* The list-level baseline can hold a transient mid-commit height that
         settled with no observer replay (batched React commits, the
         scrollbar-gutter reflow shortening every message, a font swap). A
         stale-high baseline masks real growth: grew and the pre-growth pin
         check both compute against a bottom that no longer exists. When the
         same message element persists between samples, undo just its own
         height delta — an append to it never moves scrollTop, so this
         reconstructs the true pre-growth bottom exactly. */
      const growth = measureContentGrowth(previous, current, list);
      /* A controller (the send-time turn anchor) can own scrollTop while the
         answer grows. Its held geometry is not reader position, so neither
         follow nor forget the reader's pin here: following would fight that
         controller, and advancing `pinState` would record the gap IT created
         (0 → several hundred px) as "the reader scrolled away". That poisoned
         baseline is what left a pinned reader stranded mid-answer once the
         anchor released. Keep the height baseline fresh, keep the pin truth,
         and follow on the first sample after the viewport comes back. */
      if (contentFollowIsBlocked(list, lastMessage)) {
        followOwnedElsewhere = true;
        contentMetrics = current;
        return;
      }
      const pinned =
        wasPinned(growth.beforeGrowth) ||
        (pinState.lastPinned && (followOwnedElsewhere || isFollowingBottom(list)));
      followOwnedElsewhere = false;
      const shouldFollow = growth.grew && pinned;
      if (shouldFollow && intent === scrollIntentRevision() && !userScrolledAway()) {
        // The final render and late images must not replace an in-flight
        // follow with a snap; they simply move its destination.
        smoothScrollToBottom(list, { smooth: true, retarget: true });
      }
      contentMetrics = current;
      rememberMetrics();
    });
  }

  const messageObservers = createMessageObservers(list, {
    getLastMessage: function () {
      return lastMessage;
    },
    setLastMessage: function (next: HTMLElement | null) {
      lastMessage = next;
    },
    readMetrics: readMetrics,
    setContentMetrics: function (metrics: ContentMetrics | null) {
      contentMetrics = metrics;
    },
    scheduleContentFollow: scheduleContentFollow,
    rememberMetrics: rememberMetrics,
  });

  pinState.lastMetrics = readMetrics();
  pinState.lastPinned = wasPinned(pinState.lastMetrics);
  list.addEventListener('scroll', rememberScrollPosition, { passive: true });
  messageObservers.observe();

  return function () {
    disposed = true;
    if (contentFrame) cancelAnimationFrame(contentFrame);
    cancelScrollAnimationFor(list);
    messageObservers.disconnect();
    composerLayout.disconnect();
    list.removeEventListener('scroll', rememberScrollPosition);
  };
}

/* Capture before changing display settings, restore after layout. Multiple
   preference changes in one frame share the original reading position. */
let pendingDisplayScroll: { host: HTMLElement; session: string | null; intent: number } | null =
  null;

export function scrollToBottomIfPinned() {
  const host = scrollContainer();
  if (!host) return;
  const session = sessionBridge.getSnapshot().currentSessionId;
  const intent = scrollIntentRevision();
  if (
    pendingDisplayScroll?.host === host &&
    pendingDisplayScroll.session === session &&
    pendingDisplayScroll.intent === intent
  )
    return;
  const capture = { host, session, intent };
  pendingDisplayScroll = capture;
  const max = Math.max(0, host.scrollHeight - host.clientHeight);
  const pinned = shouldAutoScroll(max - host.scrollTop, !!uiBridge.getSnapshot()._userScrolledAway);
  const ratio = host.scrollTop / Math.max(1, max);
  requestAnimationFrame(() => {
    if (pendingDisplayScroll !== capture) return;
    pendingDisplayScroll = null;
    if (
      scrollContainer() !== host ||
      sessionBridge.getSnapshot().currentSessionId !== session ||
      scrollIntentRevision() !== intent
    )
      return;
    const bottom = Math.max(0, host.scrollHeight - host.clientHeight);
    writeScrollTop(
      host,
      pinned ? bottom : Math.round(ratio * bottom),
      pinned ? 'content' : 'history',
    );
  });
}
