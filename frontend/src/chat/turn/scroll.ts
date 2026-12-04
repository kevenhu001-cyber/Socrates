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
  getContentBaseline(): ContentMetrics | null;
  getContentFrame(): number;
  setContentFrame(frame: number): void;
  scheduleContentFollow(baseline?: ContentMetrics | null): void;
  rememberMetrics(): void;
}
interface ComposerResizeHooks {
  readMetrics(): ContentMetrics | null;
  keyboardTransitionActive(): boolean;
  userScrolledAway(): boolean;
  rememberMetrics(): void;
  armComposerFollow(): void;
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
  lastWrittenTop: number;
  stop: () => void;
  onScroll: () => void;
}
import { planMotionForUser, easeOutHouse, smoothDampStep } from '../../ui/motion/index.ts';
import { isPinnedToBottom, shouldAutoScroll, SCROLL_SLACK } from './scrollDecision.ts';
import {
  beginScrollOwner,
  endScrollOwner,
  scrollOwnerOf,
  writeScrollTop,
} from './scrollCoordinator.ts';
import { uiBridge } from '../../store/index.ts';
import { TurnAnchorList } from '@/chat/turn/anchor/ownership.ts';
import { reportSwallow as reportEmptyCatch } from '../../util/reportSwallow.ts';

/* Re-export the pure auto-scroll decision predicates through scroll.js so
   the DOM-wiring callers (app entrypoint) import the "where do I scroll" surface
   and the "should I scroll" decision from one place. The predicates stay
   pure in scrollDecision.ts (unit/property tested there); scroll.js and
   app entrypoint only apply them to live DOM geometry. */
export { isPinnedToBottom, shouldAutoScroll, SCROLL_SLACK };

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
const activeScrollAnims = typeof WeakMap === 'function' ? new WeakMap() : null;

/* Cancel any velocityScrollTo animation currently running on `list`.
   Shared by velocityScrollTo itself (a newer motion supersedes an older
   one) and by the composer-geometry pin watch, which needs to stop a
   stale content-follow motion before snapping the reader to a new
   bottom. */
function cancelScrollAnimationFor(list: object | null | undefined) {
  if (!list || !activeScrollAnims || !activeScrollAnims.has(list)) return;
  try {
    activeScrollAnims.get(list).cancel();
  } catch (_) {
    reportEmptyCatch(_, 'empty catch: legacy/scroll.ts');
    /* detached node */
  }
  activeScrollAnims.delete(list);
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
  const active = activeScrollAnims && activeScrollAnims.get(list);
  return options.retarget === true &&
    options.smooth !== false &&
    active &&
    active.retargetKey === 'bottom-follow' &&
    scrollOwnerOf(list) === (options.owner || 'content') &&
    !prefersReducedMotion()
    ? active.promise
    : null;
}

function isFollowingBottom(list: HTMLElement): boolean {
  const active = activeScrollAnims?.get(list);
  return !!active && active.retargetKey === 'bottom-follow' && scrollOwnerOf(list) === 'content';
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
  if (distance === 0 && options.smooth !== false && !prefersReducedMotion())
    return Promise.resolve();
  const ownerToken = beginScrollOwner(list, owner);
  if (ownerToken == null) return Promise.resolve();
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
  if (activeScrollAnims)
    activeScrollAnims.set(list, {
      cancel: animation.stop,
      retargetKey: options.retarget === true ? 'bottom-follow' : null,
      promise,
    });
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
  if (activeScrollAnims) activeScrollAnims.delete(animation.list);
  endScrollOwner(animation.list, animation.ownerToken);
  animation.settle();
  animation.resolvePromise();
}

function advanceScrollAnimation(animation: ScrollAnimation, now: number) {
  if (animation.cancelled) return;
  const { list } = animation;
  if (
    scrollOwnerOf(list) !== animation.owner ||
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

function advanceBottomFollow(animation: ScrollAnimation, now: number): boolean {
  const { list } = animation;
  const current = list.scrollTop;
  const remaining = animation.resolveTarget() - current;
  const elapsed = animation.lastFrameAt
    ? Math.max(1, Math.min(32, now - animation.lastFrameAt))
    : 16;
  animation.lastFrameAt = now;
  if (remaining > 1) {
    // Carry velocity across streamed chunks rather than starting a new ease-out
    // at every line. Large layout changes catch up faster without a hard snap.
    const spring = smoothDampStep(
      current,
      current + remaining,
      animation.velocity,
      0.12,
      elapsed / 1000,
    );
    const speedLimit = 0.7 + Math.min(2.5, Math.max(0, remaining - 160) / 320);
    const step = Math.min(remaining, Math.max(1, spring.value - current), elapsed * speedLimit);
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
      ? new MutationObserver(function () {
          const baseline = hooks.getContentBaseline();
          if (hooks.getContentFrame()) return;
          hooks.setContentFrame(
            requestAnimationFrame(function () {
              requestAnimationFrame(function () {
                hooks.setContentFrame(0);
                hooks.scheduleContentFollow(baseline);
              });
            }),
          );
        })
      : null;

  function observeLastMessage() {
    if (!list || !resizeObserver) return;
    const messages = list.querySelectorAll<HTMLElement>(':scope > .msg');
    const next = messages.length ? messages[messages.length - 1] : null;
    if (next === hooks.getLastMessage()) return;
    resizeObserver.disconnect();
    hooks.setLastMessage(next);
    /* Appending or replacing a row is not in-message content growth. */
    hooks.setContentMetrics(hooks.readMetrics());
    if (next) resizeObserver.observe(next);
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
  const target = retarget ? Math.max(0, list.scrollHeight - list.clientHeight) : list.scrollHeight;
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

function createComposerResizeHandler(
  list: HTMLElement | null,
  pinState: PinState,
  hooks: ComposerResizeHooks,
  pinSlack: number,
) {
  return function () {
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
    smoothScrollToBottom(list, { smooth: true, retarget: true });
    hooks.rememberMetrics();
    hooks.armComposerFollow();
  };
}

function observeComposerLayout(
  list: Element,
  chatView: Element | null,
  followResize: () => void,
  keyboardTransitionActive: () => boolean,
  armComposerFollow: () => void,
) {
  const resizeObserver =
    typeof ResizeObserver === 'function' && chatView ? new ResizeObserver(followResize) : null;
  if (resizeObserver) {
    try {
      resizeObserver.observe(chatView as Element, { box: 'border-box' });
    } catch (_) {
      resizeObserver.observe(chatView as Element);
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
            inset <= 0 ||
            root.dataset.keyboardOpen === 'true' ||
            keyboardTransitionActive() ||
            keyboardStyleFollowFrame
          )
            return;
          keyboardStyleFollowFrame = requestAnimationFrame(function () {
            keyboardStyleFollowFrame = 0;
            followResize();
          });
        })
      : null;
  if (styleObserver)
    styleObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style'],
    });

  function onTransition(event: Event) {
    if (keyboardTransitionActive()) return;
    const target = event && event.target;
    if (
      target &&
      (target as Element).closest &&
      (target as Element).closest('.composer-input-wrap')
    )
      armComposerFollow();
  }
  if (chatView) {
    chatView.addEventListener('transitionrun', onTransition);
    chatView.addEventListener('transitionstart', onTransition);
  }

  function disconnect() {
    if (resizeObserver) resizeObserver.disconnect();
    if (keyboardStyleFollowFrame) cancelAnimationFrame(keyboardStyleFollowFrame);
    if (styleObserver) styleObserver.disconnect();
    if (chatView) {
      chatView.removeEventListener('transitionrun', onTransition);
      chatView.removeEventListener('transitionstart', onTransition);
    }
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
      metrics.scrollHeight - metrics.scrollTop - metrics.clientHeight <= pinSlack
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

/* Keep a reader who was pinned to the bottom of the transcript
   pinned there as the latest answer renders, attachments expand, or
   rich content (images, KaTeX, tool cards) settles in. The composer
   itself no longer needs JS measurement — flex-shrink on `.msg-list`
   makes room for whatever height the composer naturally takes (see
    in styles.css). The previous function mirrored the
   bar's height into a CSS variable; with the bar in the flex flow that
   geometry bookkeeping is gone. Resize observation remains necessary
   so a reader already at the bottom stays there when in-message
   content (images, KaTeX, tool cards) grows. The previous
   450 ms ResizeObserver RAF loop that handled *keyboard/composer*
   layout shifts has been removed — that motion now belongs to a
   single browser-native smoothScrollToBottom() call dispatched from
   legacy/keyboard/index.ts, so the browser's layout update owns
   the visual motion and the JS no longer resets scrollTop every
   frame mid-animation. The bounded composer-follow sequence below only
     runs while a focus/composer transition is active. */
function createComposerFollowController(
  list: TurnAnchorList | HTMLElement | null,
  pinState: PinState,
  userScrolledAway: () => boolean,
  rememberMetrics: () => void,
) {
  let composerFollowFrame = 0;
  let composerFollowUntil = 0;

  function stopComposerFollow() {
    if (composerFollowFrame) {
      cancelAnimationFrame(composerFollowFrame);
      composerFollowFrame = 0;
    }
    composerFollowUntil = 0;
  }

  function keyboardTransitionActive() {
    const phase =
      document.documentElement && document.documentElement.dataset
        ? document.documentElement.dataset.keyboardPhase
        : '';
    return phase === 'opening' || phase === 'closing';
  }

  function runComposerFollow() {
    composerFollowFrame = 0;
    if (keyboardTransitionActive()) {
      stopComposerFollow();
      return;
    }
    if (
      !list ||
      userScrolledAway() ||
      !pinState.lastPinned ||
      (list.querySelector && list.querySelector('.turn-viewport-anchor'))
    ) {
      stopComposerFollow();
      return;
    }
    smoothScrollToBottom(list, { smooth: true, retarget: true });
    rememberMetrics();
    if (Date.now() < composerFollowUntil) {
      composerFollowFrame = requestAnimationFrame(runComposerFollow);
    } else {
      composerFollowUntil = 0;
    }
  }

  function armComposerFollow() {
    if (!list || userScrolledAway() || !pinState.lastPinned) return;
    composerFollowUntil = Date.now() + 420;
    if (!composerFollowFrame) composerFollowFrame = requestAnimationFrame(runComposerFollow);
  }

  return {
    armComposerFollow,
    stopComposerFollow,
    keyboardTransitionActive,
  };
}

export function initChatComposerReserve(options: { list?: TurnAnchorList | null } = {}) {
  options = options || {};
  const list = options.list || transcriptShell() || shellHost('msgList');
  if (!list) return () => undefined;

  let contentFrame = 0;
  const pinSlack = 96;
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

  const { armComposerFollow, stopComposerFollow, keyboardTransitionActive } =
    createComposerFollowController(list, pinState, userScrolledAway, rememberMetrics);

  /* Composer geometry is now owned by flex layout and legacy/keyboard.
     Observe the resulting chat-column resize once per layout notification;
     this keeps a reader who was already at the bottom at the new bottom on
     desktop focus expansion, while never moving a reader who scrolled away.
     There is intentionally no interval or CSS-variable height measurement;
     the short transition-bound follow sequence only writes scrollTop while
     the composer is visibly changing size. */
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
      armComposerFollow: armComposerFollow,
    },
    pinSlack,
  );
  const composerLayout = observeComposerLayout(
    list,
    chatView,
    followComposerResize,
    keyboardTransitionActive,
    armComposerFollow,
  );

  /* Rich content can keep changing size after the stream has finished:
     images decode, KaTeX/fonts settle, diagrams mount, and tool cards
     expand. Observe the newest message and keep following only when the
     reader was already pinned before that size change. A reader who
     deliberately moved upward keeps the exact same scrollTop. Steady
     stream updates and late rich-content reflows share a single glide. */
  function scheduleContentFollow(baselineOverride?: ContentMetrics | null) {
    if (contentFrame || !list) return;
    /* The mutation fallback passes the baseline captured BEFORE the DOM
       change; neither path uses a baseline advanced by scroll events. */
    const previous = baselineOverride || contentMetrics || pinState.lastMetrics;
    contentFrame = requestAnimationFrame(function () {
      contentFrame = 0;
      /* Read at execution, not notification: more growth may be coalesced into
         this frame, including the final resize of a streamed answer. */
      const current = readMetrics();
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
      if (shouldFollow && !userScrolledAway()) {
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
    getContentBaseline: function () {
      return contentMetrics || pinState.lastMetrics;
    },
    getContentFrame: function () {
      return contentFrame;
    },
    setContentFrame: function (frame: number) {
      contentFrame = frame;
    },
    scheduleContentFollow: scheduleContentFollow,
    rememberMetrics: rememberMetrics,
  });

  pinState.lastMetrics = readMetrics();
  pinState.lastPinned = wasPinned(pinState.lastMetrics);
  list.addEventListener('scroll', rememberScrollPosition, { passive: true });
  messageObservers.observe();

  return function () {
    if (contentFrame) cancelAnimationFrame(contentFrame);
    stopComposerFollow();
    cancelScrollAnimationFor(list);
    messageObservers.disconnect();
    composerLayout.disconnect();
    list.removeEventListener('scroll', rememberScrollPosition);
  };
}

/* If the chat scroller is currently pinned near the bottom, snap it
   back to the new bottom after the next layout pass. Used after the
   user changes font-size / content-width — otherwise the same
   content recomputes to a larger/smaller height and the user's
   visible window ends up somewhere in the middle of the list. */
export function scrollToBottomIfPinned() {
  const sc = scrollContainer();
  if (!sc) return;
  const slack = 80; /* pixels from bottom considered "pinned" */
  const wasPinned = isPinnedToBottom(sc.scrollHeight - sc.scrollTop - sc.clientHeight, slack);
  /* Do the scroll on the next frame so the new font-size / width has
     been applied to the layout. */
  requestAnimationFrame(function () {
    const sc2 = scrollContainer();
    if (!sc2) return;
    if (wasPinned) {
      writeScrollTop(sc2, sc2.scrollHeight, 'content');
    } else {
      /* Even if not pinned, keep the relative position stable. */
      const ratio = sc.scrollTop / Math.max(1, sc.scrollHeight - sc.clientHeight);
      writeScrollTop(sc2, Math.round(ratio * (sc2.scrollHeight - sc2.clientHeight)), 'history');
    }
  });
}

/* Scroll the main transcript to the bottom (send / keyboard-open path).
   Moved from app entry so all scroll ownership lives in this module.
   A forced scroll bypasses the pin check; otherwise the scroll only
   happens when the reader is pinned and has not scrolled away. */
export function scrollMainToBottom(opts: { force?: boolean; smooth?: boolean } = {}) {
  opts = opts || {};
  if (!opts.force && uiBridge.getSnapshot()._userScrolledAway) return;
  const sc = scrollContainer();
  if (!sc) return;
  /* A send glide (chat/turn/anchor/) owns the transcript while it runs.
     Thinking pills and tool cards call this on every
     update; starting a bottom glide here would cancel the send glide
     mid-flight and yank the viewport. */
  if (!opts.force && sc.dataset && sc.dataset.turnAnchorSettling === 'true') return;
  /* Centralise the pin decision behind the pure shouldAutoScroll predicate
     (slack = SCROLL_SLACK = 64) so the "auto-scroll only when pinned and the
     reader has not scrolled away" rule is defined once and unit-tested in
     scrollDecision.ts. */
  const distanceFromBottom = sc.scrollHeight - sc.scrollTop - sc.clientHeight;
  if (
    opts.force ||
    shouldAutoScroll(distanceFromBottom, uiBridge.getSnapshot()._userScrolledAway)
  ) {
    /* Share one bottom-follow owner across ordinary pinned-reader updates;
       the send-time turn anchor is guarded above. */
    smoothScrollToBottom(sc, {
      smooth: opts.smooth !== false,
      retarget: !opts.force && opts.smooth !== false,
    });
  }
}

/* Wait two animation frames so a freshly added message bubble has
   been measured before asking for scrollHeight. A single rAF is too
   early: the DOM write has not yet completed layout and scrollHeight
   reflects the pre-bubble height, so the smooth scroll targets a stale
   bottom. */
export function scheduleScrollMainToBottom(opts: { force?: boolean; smooth?: boolean } = {}) {
  requestAnimationFrame(function () {
    requestAnimationFrame(function () {
      scrollMainToBottom(opts);
    });
  });
}
