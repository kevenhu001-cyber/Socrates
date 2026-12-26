import { Title } from '@mantine/core';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import {
  SegmentedControl,
  type SegmentedControlProps,
} from '@openai/apps-sdk-ui/components/SegmentedControl';
import type { ComponentProps, ReactNode } from 'react';
import { EmptyState } from '../../ui/EmptyState';
import { SearchIcon } from '../../ui/icons';
import { Skeleton, SkeletonGroup } from '../../ui/Skeleton';
import styles from './directory.module.css';

export function DirectoryHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <header className={styles.header}>
      <Title order={1} className={styles.title}>
        {title}
      </Title>
      {action}
    </header>
  );
}

export function DirectorySearch({
  label,
  value,
  onChange,
  className,
  variant = 'soft',
  size = '2xl',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
  variant?: ComponentProps<typeof Input>['variant'];
  size?: ComponentProps<typeof Input>['size'];
}) {
  return (
    <Input
      className={className ? `${styles.search} ${className}` : styles.search}
      type="search"
      autoComplete="off"
      variant={variant}
      pill
      size={size}
      aria-label={label}
      placeholder={label}
      value={value}
      startAdornment={<SearchIcon size={20} />}
      onChange={(event) => onChange(event.currentTarget.value)}
    />
  );
}

export function DirectorySegments<T extends string>(
  props: Omit<SegmentedControlProps<T>, 'size' | 'pill' | 'block' | 'className'>,
) {
  return <SegmentedControl {...props} className={styles.segmented} pill size="md" />;
}

DirectorySegments.Option = SegmentedControl.Option;

export function DirectoryRowsSkeleton({ label, rows = 4 }: { label: string; rows?: number }) {
  return (
    <SkeletonGroup className={styles.loadingList} role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, index) => (
        <div className={styles.loadingRow} aria-hidden="true" key={index}>
          <Skeleton className={styles.loadingTitle} />
          <Skeleton className={styles.loadingLine} data-width="86" />
          <Skeleton className={styles.loadingLine} data-width="58" />
        </div>
      ))}
    </SkeletonGroup>
  );
}

/* The directory pages use the shared empty composition at its page density;
   their phone and task-starter overrides target the `data-slot` hook. */
export function DirectoryEmpty({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return <EmptyState icon={icon} title={title} description={description} action={action} />;
}
