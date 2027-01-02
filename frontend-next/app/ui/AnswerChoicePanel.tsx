import { useLayoutEffect, useRef, type ReactNode } from 'react';
import styles from './AnswerChoicePanel.module.css';

/** Shared study-choice surface; grading and keyboard behavior belong to its host. */
export function AnswerChoicePanel({
  selectedKey,
  children,
}: Readonly<{ selectedKey?: string; children: ReactNode }>) {
  const panel = useRef<HTMLDivElement>(null);
  const indicator = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const group = panel.current;
    const highlight = indicator.current;
    if (!group || !highlight || selectedKey === undefined) return;
    const row = Array.from(group.querySelectorAll<HTMLElement>('[data-study-choice]')).find(
      (element) => element.dataset.studyChoice === selectedKey,
    );
    if (!row) return;
    const position = () => {
      const bounds = row.getBoundingClientRect();
      const parent = group.getBoundingClientRect();
      highlight.style.transform = `translateY(${bounds.top - parent.top}px)`;
      highlight.style.height = `${bounds.height}px`;
    };
    position();
    const resize = new ResizeObserver(position);
    resize.observe(group);
    resize.observe(row);
    return () => resize.disconnect();
  }, [selectedKey]);

  return (
    <div ref={panel} className={styles.panel} data-moving={selectedKey !== undefined}>
      <span ref={indicator} className={styles.indicator} aria-hidden="true" />
      {children}
    </div>
  );
}
