import { Typography } from '@heroui/react/typography';
import type { ReactNode } from 'react';
import styles from './settings.module.css';

function EmptyArt({ variant }: { variant: 'keys' | 'memory' }) {
  if (variant === 'keys') {
    return (
      <svg viewBox="0 0 148 104" className={styles.emptyArt} aria-hidden>
        <rect className={styles.emptyArtLine} x="18" y="22" width="112" height="62" rx="12" />
        <circle className={styles.emptyArtLine} cx="48" cy="53" r="14" />
        <circle className={styles.emptyArtAccent} cx="48" cy="53" r="4" />
        <path className={styles.emptyArtLine} d="M64 53 H104 M94 53 V64 M104 53 V61" />
        <path className={styles.emptyArtSoft} d="M34 72 H62" />
        <circle className={styles.emptyArtAccentDot} cx="119" cy="24" r="3.5" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 148 104" className={styles.emptyArt} aria-hidden>
      <rect className={styles.emptyArtLine} x="28" y="20" width="92" height="64" rx="11" />
      <path className={styles.emptyArtSoft} d="M44 38 H92 M44 50 H82 M44 62 H70" />
      <path className={styles.emptyArtAccent} d="M98 20 H110 V42 L104 36.5 L98 42 Z" />
      <path className={styles.emptyArtLine} d="M40 20 C50 9 82 7 106 20" />
    </svg>
  );
}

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
  return (
    <div className={styles.emptyState}>
      <EmptyArt variant={illustration} />
      <Typography.Paragraph size="sm" className={styles.emptyStateTitle}>
        {title}
      </Typography.Paragraph>
      {description ? (
        <Typography.Paragraph size="xs" color="muted">
          {description}
        </Typography.Paragraph>
      ) : null}
      {action ? <div className={styles.emptyStateAction}>{action}</div> : null}
    </div>
  );
}
