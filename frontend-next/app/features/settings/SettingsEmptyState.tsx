import { Typography } from '@heroui/react/typography';
import type { ReactNode } from 'react';
import { KeyIcon, MemoryIcon } from '../../ui/icons';
import styles from './settings.module.css';

export function SettingsEmptyState({
  illustration,
  title,
  description,
  action,
}: Readonly<{
  illustration: 'keys' | 'memory';
  title: string;
  description?: string;
  action?: ReactNode;
}>) {
  const Glyph = illustration === 'keys' ? KeyIcon : MemoryIcon;
  return (
    <div className={styles.emptyState}>
      <span aria-hidden className={styles.emptyStateIcon}>
        <Glyph size={20} />
      </span>
      <div className={styles.emptyStateCopy}>
        <Typography.Paragraph size="sm" className={styles.emptyStateTitle}>
          {title}
        </Typography.Paragraph>
        {description ? (
          <Typography.Paragraph size="sm" color="muted">
            {description}
          </Typography.Paragraph>
        ) : null}
        {action ? <div className={styles.emptyStateAction}>{action}</div> : null}
      </div>
    </div>
  );
}
