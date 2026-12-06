import { cancelScrollAnimation } from '../../chat/turn/scroll.ts';
import {
  beginScrollOwner,
  endScrollOwner,
  ownsScrollOwner,
  scrollIntentRevision,
  writeScrollTop,
} from '../../chat/turn/scrollCoordinator.ts';
import { releaseSticky, scrollHost } from './messageScroll';

const LEADING_SPACE = '--transcript-disclosure-leading-space';
const DISCLOSURE_SETTLE_MS = 360;
const leadingLocks = new WeakMap<HTMLElement, { holders: number }>();

/** A short transcript is bottom-aligned by an auto margin. Without replacing
 * that margin with its current used size, expanding a reply above the fold
 * moves its button up even with scrollTop=0, where no scroll can compensate. */
export function retainDisclosureLeadingSpace(anchor: HTMLElement): () => void {
  const host = scrollHost();
  if (!host?.contains(anchor)) return () => undefined;
  let lock = leadingLocks.get(host);
  if (!lock) {
    const first = host.firstElementChild;
    if (!first || host.scrollHeight > host.clientHeight + 1) return () => undefined;
    const bounds = host.getBoundingClientRect();
    const style = getComputedStyle(host);
    const topInset = host.clientTop + parseFloat(style.paddingTop || '0');
    const leading = first.getBoundingClientRect().top - bounds.top + host.scrollTop - topInset;
    if (leading <= 1) return () => undefined;
    host.style.setProperty(LEADING_SPACE, `${leading}px`);
    lock = { holders: 0 };
    leadingLocks.set(host, lock);
  }
  const held = lock;
  held.holders += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--held.holders > 0) return;
    leadingLocks.delete(host);
    host.style.removeProperty(LEADING_SPACE);
  };
}

/** A deliberate disclosure takes precedence over bottom-follow for its short
 * transition, not over actual scrolling. Restore only the clicked row and
 * stop correcting as soon as a real wheel, touch or keyboard scroll begins. */
export function stabilizeDisclosure(
  region: HTMLElement,
  trigger: HTMLElement,
  onSettled?: () => void,
): () => void {
  const host = scrollHost();
  if (!host?.contains(trigger)) {
    onSettled?.();
    return () => undefined;
  }
  const token = beginScrollOwner(host, 'disclosure');
  if (token == null) {
    onSettled?.();
    return () => undefined;
  }
  cancelScrollAnimation(host);
  releaseSticky();
  const intent = scrollIntentRevision();
  const relativeTop = () => trigger.getBoundingClientRect().top - host.getBoundingClientRect().top;
  const target = relativeTop();
  let frame = 0;
  let timer = 0;
  let observer: ResizeObserver | undefined;
  let ended = false;
  const active = () =>
    trigger.isConnected && ownsScrollOwner(host, token) && scrollIntentRevision() === intent;
  const restore = () => {
    const delta = relativeTop() - target;
    if (Math.abs(delta) > 1) {
      const next = Math.min(
        Math.max(0, host.scrollTop + delta),
        Math.max(0, host.scrollHeight - host.clientHeight),
      );
      writeScrollTop(host, next, 'disclosure');
    }
  };
  const stop = (settled = false) => {
    if (ended) return;
    ended = true;
    if (frame) window.cancelAnimationFrame(frame);
    window.clearTimeout(timer);
    observer?.disconnect();
    if (settled) {
      onSettled?.();
      if (active()) restore();
    }
    endScrollOwner(host, token);
  };
  const check = () => {
    if (!active()) {
      stop(true);
      return;
    }
    restore();
  };
  frame = window.requestAnimationFrame(check);
  if (typeof ResizeObserver === 'function') {
    observer = new ResizeObserver(check);
    observer.observe(region);
  }
  const reduced = window.matchMedia(
    '(prefers-reduced-motion: reduce), (forced-colors: active)',
  ).matches;
  timer = window.setTimeout(() => stop(true), reduced ? 48 : DISCLOSURE_SETTLE_MS);
  return () => stop();
}
