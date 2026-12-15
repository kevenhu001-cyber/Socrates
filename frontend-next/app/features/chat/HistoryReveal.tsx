import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useLanguage } from '../../lib/language';
import { Skeleton, SKELETON_GROUP } from '../../ui/Skeleton';
import styles from './chat.module.css';

export function HistorySkeleton() {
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
export function HistoryReveal({ initial, children }: { initial: boolean; children: ReactNode }) {
  const [pending, setPending] = useState(initial);
  const [wasHistory] = useState(initial);
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = host.current;
    if (!pending || !root) return;
    let frame = 0;
    let disposed = false;
    const check = () => {
      frame = 0;
      if (root.querySelector('[data-typesetting]')) return;
      // Layout discovers the actual KaTeX font faces. Recheck after paint
      // because a virtual list can mount another batch during measurement.
      root.getBoundingClientRect();
      void document.fonts.ready.then(() => {
        if (disposed) return;
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (root.querySelector('[data-typesetting]')) return;
          if (document.fonts.status === 'loading') check();
          else setPending(false);
        });
      });
    };
    const observer = new MutationObserver(() => {
      if (!frame) frame = requestAnimationFrame(check);
    });
    observer.observe(root, { childList: true, subtree: true });
    frame = requestAnimationFrame(check);
    return () => {
      disposed = true;
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [pending]);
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
