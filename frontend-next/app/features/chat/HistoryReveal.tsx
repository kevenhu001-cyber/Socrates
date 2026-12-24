import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useLanguage } from '../../lib/language';
import { Skeleton, SKELETON_GROUP } from '../../ui/Skeleton';
import styles from './chat.module.css';

function HistorySkeleton() {
  const t = useLanguage();
  return (
    <div
      className={`${styles.historySkeleton} ${SKELETON_GROUP}`}
      role="status"
      aria-label={t({ en: 'Loading conversation', zh: '正在加载对话' })}
    >
      {[0, 1].map((turn) => (
        <div key={turn} aria-hidden>
          {[42, 74, 96, 88, 58].map((width) => (
            <Skeleton key={width} style={{ width: width + '%' }} />
          ))}
        </div>
      ))}
    </div>
  );
}

// The keyed conversation owns this one-shot gate. A draft adopting its server
// ID and subsequent live turns must never cover an already visible thread.
export function HistoryReveal({
  phase,
  children,
}: {
  phase: 'loading' | 'measuring' | 'ready';
  children: ReactNode;
}) {
  // Keep the same skeleton mounted across the network → layout handoff so
  // its anti-flash delay runs once, not again while measuring the transcript.
  const [wasHistory] = useState(phase !== 'ready');
  const [pending, setPending] = useState(wasHistory);
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = host.current;
    if (!pending || !root || phase === 'loading') return;
    if (phase === 'ready') {
      setPending(false);
      return;
    }
    let frame = 0;
    let disposed = false;
    let lastHeight = -1;
    let stableFrames = 0;
    let lastMutation = performance.now();
    const check = () => {
      frame = 0;
      const viewport = root.querySelector<HTMLElement>('[data-chat-viewport]');
      /* The store can still be empty on the first paint even though the route
         already has its session payload. An empty root is not settled history;
         wait for a real row before measuring typesetting or height. */
      if (!viewport || !root.querySelector('[data-message-id]')) return;
      /* A live turn never becomes DOM-quiet. It is not settled history, so
         reveal it immediately and leave following to the thread viewport. */
      if (root.querySelector('[data-message-id][data-running]')) {
        viewport.scrollTop = viewport.scrollHeight;
        setPending(false);
        return;
      }
      if (root.querySelector('[data-typesetting]')) {
        lastHeight = -1;
        stableFrames = 0;
        return;
      }
      // Layout discovers the actual KaTeX font faces. Recheck after paint
      // because a virtual list can mount another batch during measurement.
      root.getBoundingClientRect();
      void document.fonts.ready.then(() => {
        if (disposed) return;
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (!root.querySelector('[data-message-id]')) return;
          if (root.querySelector('[data-typesetting]')) return;
          if (document.fonts.status === 'loading') {
            check();
            return;
          }
          /* Font metrics, syntax highlighting, deferred markdown and virtual rows
             can all finish without another typesetting marker. Reveal only after
             the scrollable height and DOM have stayed quiet briefly, then pin once
             at the latest turn; otherwise the first visible actions can still sit
             below the fold and a click cancels the library's pending follow. */
          const height = viewport.scrollHeight;
          if (height !== lastHeight) {
            lastHeight = height;
            stableFrames = 0;
          } else {
            stableFrames += 1;
          }
          if (stableFrames < 2 || performance.now() - lastMutation < 160) {
            frame = requestAnimationFrame(check);
            return;
          }
          viewport.scrollTop = viewport.scrollHeight;
          setPending(false);
        });
      });
    };
    const observer = new MutationObserver(() => {
      lastMutation = performance.now();
      lastHeight = -1;
      stableFrames = 0;
      if (!frame) frame = requestAnimationFrame(check);
    });
    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true,
    });
    frame = requestAnimationFrame(check);
    return () => {
      disposed = true;
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [pending, phase]);
  return (
    <div className={styles.historyStage} aria-busy={pending}>
      <div ref={host} className={styles.historyContent} inert={pending}>
        {children}
      </div>
      {wasHistory && (
        <div className={styles.historyOverlay} aria-hidden={!pending}>
          <HistorySkeleton />
        </div>
      )}
    </div>
  );
}
