import { Button as HeroButton } from '@heroui/react/button';

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useLanguage } from '../../../lib/language';
import { UnpinIcon } from '../../../ui/icons';
import styles from '../chat.module.css';

type PinFrame = {
  top: number;
  left: number;
  width: number;
  height: number;
  maxHeight: number;
};

/* PiP is a single shared display layer. If two sessions are live at once the
   first pinned session keeps the layer; when it returns inline, waiting live
   sessions re-evaluate instead of stacking fixed cards on top of each other. */
let pinOwner = '';
const pinOwnerListeners = new Map<string, () => void>();

function claimPinOwner(id: string) {
  if (pinOwner && pinOwner !== id) return false;
  pinOwner = id;
  return true;
}

function releasePinOwner(id: string) {
  if (pinOwner !== id) return;
  pinOwner = '';
  for (const [listenerId, listener] of pinOwnerListeners) {
    if (listenerId !== id) listener();
  }
}

function topInset(host: HTMLElement) {
  const viewport = host.closest('[data-chat-viewport]');
  if (viewport) {
    const style = window.getComputedStyle(viewport);
    const paddingTop = parseFloat(style.paddingTop);
    return (
      viewport.getBoundingClientRect().top + (Number.isFinite(paddingTop) ? paddingTop : 48) + 8
    );
  }
  const topbar = parseFloat(window.getComputedStyle(host).getPropertyValue('--sc-topbar-height'));
  return (Number.isFinite(topbar) ? topbar : 56) + 8;
}

function heightBudget(host: HTMLElement, top: number) {
  const viewport = host.closest('[data-chat-viewport]');
  const footer = viewport?.querySelector<HTMLElement>('[data-chat-footer]');
  const bottom =
    footer?.getBoundingClientRect().top ??
    viewport?.getBoundingClientRect().bottom ??
    window.innerHeight;
  const rem = parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 16;
  return {
    maxHeight: Math.min(27 * rem, Math.max(0, bottom - top - 8)),
    minHeight: 7 * rem,
  };
}

/* A live session keeps one React subtree mounted while it changes display
   mode: when the inline card scrolls away during playback, the same card
   becomes the floating PiP; when the reader scrolls back or playback ends it
   returns inline without losing worker, canvas or control state. */
export function LiveSessionPin({
  active,
  pinWhen = true,
  label,
  onDismiss,
  onPinnedChange,
  session,
  children,
}: Readonly<{
  active: boolean;
  /* Activation follows the live moment (for example playback is running);
     once pinned, pausing does not collapse the session — scrolling back,
     dismissal, reset or completion does. */
  pinWhen?: boolean;
  label: string;
  onDismiss?: () => void;
  onPinnedChange?: (pinned: boolean) => void;
  session?: string | number;
  children: ReactNode | ((pinned: boolean) => ReactNode);
}>) {
  const t = useLanguage();
  const sessionId = useId();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const pinnedRef = useRef(false);
  const pinWhenRef = useRef(pinWhen);
  const updateRef = useRef<() => void>(() => {});
  const onDismissRef = useRef(onDismiss);
  const [pinned, setPinned] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const dismissedRef = useRef(false);
  const [pinFrame, setPinFrame] = useState<PinFrame | null>(null);

  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  const setPinnedTracked = useCallback(
    (next: boolean) => {
      pinnedRef.current = next;
      if (!next) releasePinOwner(sessionId);
      setPinned(next);
    },
    [sessionId],
  );

  /* Dismissal must be synchronous across the shared-owner callback path:
     React state commits too late to stop a waiting session from handing the
     slot straight back during the same release notification. */
  const setDismissedTracked = useCallback((next: boolean) => {
    dismissedRef.current = next;
    setDismissed(next);
  }, []);

  const dismiss = useCallback(() => {
    setDismissedTracked(true);
    setPinnedTracked(false);
    onDismissRef.current?.();
    window.requestAnimationFrame(() => {
      frameRef.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    });
  }, [setPinnedTracked, setDismissedTracked]);

  /* When a growing composer leaves less room than the floating controls need,
     suspend rather than clip them into unreachable pixels. Suspension pauses
     through the same path as unpinning, but does not steal composer focus. */
  const suspend = useCallback(() => {
    setDismissedTracked(true);
    setPinnedTracked(false);
    setPinFrame(null);
    onDismissRef.current?.();
  }, [setPinnedTracked, setDismissedTracked]);

  useEffect(() => {
    setDismissedTracked(false);
  }, [session, setDismissedTracked]);

  useEffect(() => {
    if (active) return;
    setDismissedTracked(false);
    setPinnedTracked(false);
    setPinFrame(null);
  }, [active, setPinnedTracked, setDismissedTracked]);

  useEffect(() => {
    onPinnedChange?.(pinned);
  }, [pinned, onPinnedChange]);

  useEffect(() => {
    pinWhenRef.current = pinWhen;
    updateRef.current();
  }, [pinWhen]);

  useEffect(() => {
    if (!active || dismissed) return;
    const host = hostRef.current;
    const frame = frameRef.current;
    const sentinel = sentinelRef.current;
    if (!host || !frame || !sentinel || typeof IntersectionObserver === 'undefined') return;
    const update = () => {
      if (dismissedRef.current) return;
      const inlineVisible = sentinel.getBoundingClientRect().bottom > topInset(host);
      if (pinnedRef.current) {
        if (inlineVisible) setPinnedTracked(false);
        return;
      }
      if (inlineVisible || !pinWhenRef.current) return;
      const rect = frame.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      if (!claimPinOwner(sessionId)) return;
      const top = topInset(host);
      const budget = heightBudget(host, top);
      if (budget.maxHeight < budget.minHeight) {
        suspend();
        return;
      }
      setPinFrame({
        top,
        left: rect.left,
        width: rect.width,
        height: rect.height,
        maxHeight: budget.maxHeight,
      });
      setPinnedTracked(true);
    };
    updateRef.current = update;
    const observer = new IntersectionObserver(update, { threshold: [0] });
    observer.observe(sentinel);
    let animationFrame = 0;
    const scheduleUpdate = () => {
      if (animationFrame) return;
      animationFrame = window.requestAnimationFrame(() => {
        animationFrame = 0;
        update();
      });
    };
    const scrollRoot = host.closest('[data-chat-viewport]');
    scrollRoot?.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate);
    pinOwnerListeners.set(sessionId, update);
    update();
    return () => {
      pinOwnerListeners.delete(sessionId);
      observer.disconnect();
      scrollRoot?.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
      updateRef.current = () => {};
      releasePinOwner(sessionId);
    };
  }, [active, dismissed, sessionId, setPinnedTracked, suspend]);

  useEffect(() => {
    if (!pinned) return;
    const updateFrame = () => {
      const hostElement = hostRef.current;
      const rect = hostElement?.getBoundingClientRect();
      if (!hostElement || !rect || rect.width <= 0) return;
      const top = topInset(hostElement);
      const budget = heightBudget(hostElement, top);
      if (budget.maxHeight < budget.minHeight) {
        suspend();
        return;
      }
      setPinFrame((current) =>
        current
          ? {
              ...current,
              top,
              left: rect.left,
              width: rect.width,
              maxHeight: budget.maxHeight,
            }
          : current,
      );
    };
    updateFrame();
    const host = hostRef.current;
    const footer = host
      ?.closest('[data-chat-viewport]')
      ?.querySelector<HTMLElement>('[data-chat-footer]');
    const resizeObserver =
      host && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateFrame) : null;
    if (host) resizeObserver?.observe(host);
    if (footer) resizeObserver?.observe(footer);
    window.addEventListener('resize', updateFrame);
    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener('resize', updateFrame);
    };
  }, [pinned, suspend]);

  return (
    <div
      ref={hostRef}
      className={styles.liveSession}
      style={pinned && pinFrame ? { minBlockSize: pinFrame.height } : undefined}
    >
      <div
        ref={frameRef}
        className={`${styles.liveSessionFrame}${pinned ? ` ${styles.liveSessionPinned}` : ''}`}
        style={
          pinned && pinFrame
            ? {
                top: pinFrame.top,
                left: pinFrame.left,
                width: pinFrame.width,
                maxHeight: pinFrame.maxHeight,
              }
            : undefined
        }
        data-live-session-pinned={pinned || undefined}
      >
        {pinned && (
          <div className={styles.liveSessionChrome}>
            <HeroButton
              variant="ghost"
              size="sm"
              isIconOnly
              type="button"
              className={styles.surfaceIconAction}
              aria-label={t(
                label
                  ? {
                      en: `Unpin and pause ${label}`,
                      zh: `取消固定并暂停「${label}」`,
                    }
                  : { en: 'Unpin and pause live session', zh: '取消固定并暂停实时会话' },
              )}
              onPress={dismiss}
            >
              <UnpinIcon size={16} />
            </HeroButton>
          </div>
        )}
        {typeof children === 'function' ? children(pinned) : children}
      </div>
      <div ref={sentinelRef} className={styles.liveSessionSentinel} aria-hidden />
    </div>
  );
}
