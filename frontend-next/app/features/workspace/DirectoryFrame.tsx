import { Text, Title } from '@mantine/core';
import type { ReactNode } from 'react';
import styles from './directory.module.css';

export function DirectoryHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <header className={styles.header}>
      <Title order={1} className={styles.title}>{title}</Title>
      {action}
    </header>
  );
}

export function DirectoryEmpty({ icon, title, description, action }: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className={styles.empty}>
      <span aria-hidden="true" className={styles.emptyIcon}>{icon}</span>
      <Title order={2} className={styles.emptyTitle}>{title}</Title>
      <Text className={styles.emptyHint}>{description}</Text>
      {action}
    </div>
  );
}
