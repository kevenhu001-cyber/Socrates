// Adapted from Arc UI Tabs (https://uiarc.dev/r/tabs.json), MIT, see LICENSE.
// Use the app's Radix package, icons, motion preferences and controlled state.
import { Tabs as TabsPrimitive } from 'radix-ui';
import {
  Activity,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  ChevronLeftIcon as NavArrowLeft,
  ChevronRightIcon as NavArrowRight,
} from '../../../../ui/icons';
import { useLanguage } from '../../../../lib/language';
import { useMotionSuppressed } from '../../../../lib/motionPreference';
import styles from '../../chat.module.css';

type Props = {
  active: string;
  label: string;
  tabs: readonly { id: string; label: ReactNode }[];
  onChange: (id: string) => void;
  children: ReactNode;
};

// Mount on first visit. Activity preserves the DOM and local state but suspends
// effects (timers, observers, simulation workers) while a view is hidden.
export function TabView({ visible, children }: { visible: boolean; children: ReactNode }) {
  const [visited, setVisited] = useState(visible);
  if (!visited && visible) setVisited(true);
  if (!visited) return null;
  return <Activity mode={visible ? 'visible' : 'hidden'}>{children}</Activity>;
}

export function ArcTabs({ active, label, tabs, onChange, children }: Props) {
  const t = useLanguage();
  const reduced = useMotionSuppressed();
  const shell = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const leftScrollButton = useRef<HTMLButtonElement>(null);
  const rightScrollButton = useRef<HTMLButtonElement>(null);
  const retainedScrollFocus = useRef<number | null>(null);
  const [edges, setEdges] = useState({ overflow: false, left: false, right: false });
  const [selection, setSelection] = useState({ left: 0, width: 0, ready: false });
  const measureSelection = useCallback(() => {
    const content = list.current;
    const tab = content?.querySelector<HTMLElement>('[role="tab"][data-state="active"]') ?? null;
    if (!content || !tab) {
      setSelection((previous) => (previous.ready ? { ...previous, ready: false } : previous));
      return;
    }
    const next = { left: tab.offsetLeft, width: tab.offsetWidth, ready: true };
    setSelection((previous) =>
      previous.left === next.left && previous.width === next.width && previous.ready
        ? previous
        : next,
    );
  }, []);
  const update = useCallback(() => {
    const frame = shell.current;
    const scroll = viewport.current;
    if (!frame || !scroll) return;
    const max = Math.max(0, scroll.scrollWidth - scroll.clientWidth);
    const next = {
      overflow: scroll.scrollWidth > frame.clientWidth + 1,
      left: scroll.scrollLeft > 1,
      right: scroll.scrollLeft < max - 1,
    };
    /* A scroll edge disables its own button; move that activation focus
       somewhere useful instead of dropping it back to the page. */
    const source =
      retainedScrollFocus.current === null
        ? null
        : retainedScrollFocus.current > 0
          ? rightScrollButton.current
          : leftScrollButton.current;
    if (source && document.activeElement !== source) retainedScrollFocus.current = null;
    if (
      source &&
      retainedScrollFocus.current !== null &&
      !(retainedScrollFocus.current > 0 ? next.right : next.left)
    ) {
      const fallback =
        retainedScrollFocus.current > 0 ? leftScrollButton.current : rightScrollButton.current;
      retainedScrollFocus.current = null;
      if (fallback && !fallback.disabled) fallback.focus();
      else list.current?.querySelector<HTMLElement>('[role="tab"][data-state="active"]')?.focus();
    }
    setEdges((previous) =>
      previous.overflow === next.overflow &&
      previous.left === next.left &&
      previous.right === next.right
        ? previous
        : next,
    );
  }, []);
  const reveal = useCallback(
    (tab: HTMLElement | null) => {
      const scroll = viewport.current;
      if (!scroll || !tab) return;
      const frame = scroll.getBoundingClientRect();
      const item = tab.getBoundingClientRect();
      const max = Math.max(0, scroll.scrollWidth - scroll.clientWidth);
      const left = frame.left + (scroll.scrollLeft > 1 ? 34 : 0);
      const right = frame.right - (scroll.scrollLeft < max - 1 ? 34 : 0);
      const delta =
        item.left < left ? item.left - left : item.right > right ? item.right - right : 0;
      if (delta) scroll.scrollBy({ left: delta, behavior: reduced ? 'instant' : 'smooth' });
    },
    [reduced],
  );
  useLayoutEffect(() => {
    const frame = shell.current;
    const scroll = viewport.current;
    const content = list.current;
    if (!frame || !scroll || !content) return;
    const sync = () => {
      update();
      measureSelection();
    };
    const observer = new ResizeObserver(sync);
    observer.observe(frame);
    observer.observe(scroll);
    observer.observe(content);
    scroll.addEventListener('scroll', sync, { passive: true });
    sync();
    return () => {
      observer.disconnect();
      scroll.removeEventListener('scroll', sync);
    };
  }, [update, measureSelection]);
  useLayoutEffect(measureSelection, [active, measureSelection]);
  useLayoutEffect(() => {
    reveal(list.current?.querySelector<HTMLElement>('[role="tab"][data-state="active"]') ?? null);
  }, [active, reveal]);
  const scrollTabs = (direction: number, source: HTMLButtonElement) => {
    retainedScrollFocus.current = document.activeElement === source ? direction : null;
    viewport.current?.scrollBy({
      left: direction * (viewport.current?.clientWidth ?? 0) * 0.75,
      behavior: reduced ? 'instant' : 'smooth',
    });
  };
  return (
    <TabsPrimitive.Root value={active} onValueChange={onChange} className={styles.surfaceTabs}>
      <div ref={shell} className={styles.surfaceTabList}>
        {edges.overflow && (
          <button
            type="button"
            className={`${styles.tabScrollButton} ${styles.tabScrollLeft}`}
            aria-label={t({ en: 'Scroll tabs left', zh: '向左滚动标签' })}
            ref={leftScrollButton}
            disabled={!edges.left}
            onClick={(event) => scrollTabs(-1, event.currentTarget)}
          >
            <NavArrowLeft size={17} aria-hidden="true" />
          </button>
        )}
        <div
          ref={viewport}
          className={styles.tabViewport}
          onFocusCapture={(event) => {
            if (
              event.target instanceof HTMLElement &&
              event.target.getAttribute('role') === 'tab'
            )
              reveal(event.target);
          }}
        >
          <TabsPrimitive.List aria-label={label} ref={list} className={styles.tabStrip}>
            <span
              className={styles.tabSelection}
              style={{
                width: selection.width,
                opacity: selection.ready ? 1 : 0,
                transform: `translateX(${selection.left}px)`,
              }}
              aria-hidden="true"
            />
            {tabs.map(({ id, label }) => (
              <TabsPrimitive.Trigger key={id} value={id} className={styles.surfaceTab}>
                <span className={styles.tabLabel}>{label}</span>
              </TabsPrimitive.Trigger>
            ))}
          </TabsPrimitive.List>
        </div>
        {edges.overflow && (
          <button
            type="button"
            className={`${styles.tabScrollButton} ${styles.tabScrollRight}`}
            aria-label={t({ en: 'Scroll tabs right', zh: '向右滚动标签' })}
            ref={rightScrollButton}
            disabled={!edges.right}
            onClick={(event) => scrollTabs(1, event.currentTarget)}
          >
            <NavArrowRight size={17} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Keep one stable panel for ordered shared and tab-specific nodes.
       A keyed presence transition would destroy drafts on every switch. */}
      <TabsPrimitive.Content forceMount value={active} className={styles.surfaceTabPanel}>
        {children}
      </TabsPrimitive.Content>
    </TabsPrimitive.Root>
  );
}
