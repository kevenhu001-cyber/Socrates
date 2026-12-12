import { Text } from '@mantine/core';
import type { ReactNode } from 'react';
import styles from '../chat.module.css';

/* One pending treatment for every figure stage: document, native, diagram
   and chart all breathe the same dot while their engine loads. */
export function FigureStatus({ children, pending = true, className }: Readonly<{
  children: ReactNode;
  pending?: boolean;
  className?: string;
}>) {
  return <output className={className ? `${styles.vizPendingInline} ${className}` : styles.vizPendingInline}
    data-pending={pending || undefined}>
    {pending && <span className={styles.vizPendingDot} aria-hidden />}
    {children}
  </output>;
}

export function FigureCard({ title, label = title, caption, actions, language, children }: Readonly<{
  title?: string;
  label?: string;
  caption?: ReactNode;
  actions?: ReactNode;
  language?: string;
  children: ReactNode;
}>) {
  return <section className={styles.figureCard} aria-label={label || undefined}
    data-figure-kind={language ? 'document' : 'native'} data-viz-language={language}>
    {(title || actions) && <div className={styles.figureHead}>
      {title && <Text className={styles.figureTitle} fw={600}>{title}</Text>}
      {actions}
    </div>}
    <div className={styles.figureStage}>{children}</div>
    {caption && <Text className={styles.figureCaption} c="dimmed">{caption}</Text>}
  </section>;
}
