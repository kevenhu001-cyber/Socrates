import { Text } from '@mantine/core';
import type { ReactNode } from 'react';
import styles from '../chat.module.css';

/* One pending treatment for every figure stage: document, native, diagram
   and chart all breathe the same dot while their engine loads. */
export function FigureStatus({ children, pending = true, className }: {
  children: ReactNode;
  pending?: boolean;
  className?: string;
}) {
  return <div className={className ? `${styles.vizPendingInline} ${className}` : styles.vizPendingInline}
    role="status" data-pending={pending || undefined}>
    {pending && <span className={styles.vizPendingDot} aria-hidden />}
    {children}
  </div>;
}

export function FigureCard({ title, label = title, caption, actions, language, children }: {
  title?: string;
  label?: string;
  caption?: string;
  actions?: ReactNode;
  language?: string;
  children: ReactNode;
}) {
  return <section className={styles.figureCard} aria-label={label || undefined}
    data-figure-kind={language ? 'document' : 'native'} data-viz-language={language}>
    {(title || actions) && <div className={styles.figureHead}>
      {title && <Text className={styles.figureTitle} size="sm" fw={500}>{title}</Text>}
      {actions}
    </div>}
    <div className={styles.figureStage}>{children}</div>
    {caption && <Text className={styles.figureCaption} size="xs" c="dimmed">{caption}</Text>}
  </section>;
}
