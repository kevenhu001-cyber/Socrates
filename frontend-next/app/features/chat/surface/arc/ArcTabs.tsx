// Adapted from Arc UI Tabs (https://uiarc.dev/r/tabs.json), MIT, see LICENSE.
// Use the app's Radix package, icons, motion preferences and controlled state.
import { Tabs as TabsPrimitive } from 'radix-ui';
import {
  Activity,
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { LayoutGroup, motion } from 'motion/react';
import {
  ChevronLeftIcon as NavArrowLeft,
  ChevronRightIcon as NavArrowRight,
} from '../../../../ui/icons';
import { useLanguage } from '../../../../lib/language';
import { useMotionSuppressed } from '../../../../lib/motionPreference';
import { motion as durations } from '../../../../lib/theme';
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
  const layoutId = useId();
  const shell = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ overflow: false, left: false, right: false });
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
    const observer = new ResizeObserver(update);
    observer.observe(frame);
    observer.observe(scroll);
    observer.observe(content);
    scroll.addEventListener('scroll', update, { passive: true });
    update();
    return () => {
      observer.disconnect();
      scroll.removeEventListener('scroll', update);
    };
  }, [update]);
  useLayoutEffect(() => {
    reveal(list.current?.querySelector<HTMLElement>('[role="tab"][data-state="active"]') ?? null);
  }, [active, reveal]);
  const scrollTabs = (direction: number) =>
    viewport.current?.scrollBy({
      left: direction * (viewport.current?.clientWidth ?? 0) * 0.75,
      behavior: reduced ? 'instant' : 'smooth',
    });
  return (
    <LayoutGroup id={layoutId}>
      <TabsPrimitive.Root value={active} onValueChange={onChange} className={styles.surfaceTabs}>
        <div ref={shell} className={styles.surfaceTabList}>
          {edges.overflow && (
            <button
              type="button"
              className={`${styles.tabScrollButton} ${styles.tabScrollLeft}`}
              aria-label={t({ en: 'Scroll tabs left', zh: '向左滚动标签' })}
              disabled={!edges.left}
              onClick={() => scrollTabs(-1)}
            >
              <NavArrowLeft size={17} aria-hidden="true" />
            </button>
          )}
          <motion.div
            ref={viewport}
            layoutScroll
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
              {tabs.map(({ id, label }) => (
                <TabsPrimitive.Trigger key={id} value={id} className={styles.surfaceTab}>
                  {active === id && (
                    <motion.span
                      className={styles.tabSelection}
                      layoutId="selection"
                      layoutDependency={active}
                      transition={
                        reduced
                          ? { duration: 0 }
                          : { type: 'spring', visualDuration: durations.large / 1000, bounce: 0 }
                      }
                      aria-hidden="true"
                    />
                  )}
                  <span className={styles.tabLabel}>{label}</span>
                </TabsPrimitive.Trigger>
              ))}
            </TabsPrimitive.List>
          </motion.div>
          {edges.overflow && (
            <button
              type="button"
              className={`${styles.tabScrollButton} ${styles.tabScrollRight}`}
              aria-label={t({ en: 'Scroll tabs right', zh: '向右滚动标签' })}
              disabled={!edges.right}
              onClick={() => scrollTabs(1)}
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
    </LayoutGroup>
  );
}
