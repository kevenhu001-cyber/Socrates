import { Typography } from '@heroui/react/typography';

import clsx from 'clsx';
import type { ReactNode } from 'react';
import styles from './emptyState.module.css';

/** The one empty-state composition: media, title, description and an optional
 *  action. `page` is the directory-page density; `panel` fits a side panel or
 *  a dialog body where the full page height is not available.
 *  https://ui.shadcn.com/docs/components/radix/empty */

export type EmptyStateProps = {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  size?: 'page' | 'panel';
  /** Heading level for the title; page-level empties use 2 so the page has one h1. */
  headingLevel?: 1 | 2 | 3;
  className?: string;
};

export function EmptyState({
  icon,
  title,
  description,
  action,
  size = 'page',
  headingLevel = 2,
  className,
}: Readonly<EmptyStateProps>) {
  return (
    <div className={clsx(styles.root, className)} data-slot="empty" data-size={size}>
      {icon && (
        <span aria-hidden data-slot="empty-media" className={styles.icon}>
          {icon}
        </span>
      )}
      <Typography.Heading align="center" level={headingLevel} className={styles.title} data-slot="empty-title">
        {title}
      </Typography.Heading>
      <Typography.Paragraph align="center" className={styles.hint}>
        {description}
      </Typography.Paragraph>
      {action}
    </div>
  );
}
