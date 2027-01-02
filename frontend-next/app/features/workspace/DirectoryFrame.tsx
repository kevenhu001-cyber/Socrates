import { Typography } from '@heroui/react/typography';

import { SearchField } from '@heroui/react/search-field';
import { SegmentedControl } from '../../ui/ChoiceControls';
import type { ComponentProps, ReactNode } from 'react';
import { EmptyState } from '../../ui/EmptyState';
import { Skeleton, SkeletonGroup } from '../../ui/Skeleton';
import styles from './directory.module.css';

export function DirectoryHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <header className={styles.header}>
      <Typography.Heading level={1} className={styles.title}>
        {title}
      </Typography.Heading>
      {action}
    </header>
  );
}

export function DirectorySearch({
  label,
  value,
  onChange,
  className,
  inputRef,
  inputProps,
  trailing,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
  inputRef?: React.Ref<HTMLInputElement>;
  inputProps?: ComponentProps<typeof SearchField.Input>;
  trailing?: ReactNode;
}) {
  return (
    <SearchField
      variant="secondary"
      className={className ? `${styles.search} ${className}` : styles.search}
      aria-label={label}
      value={value}
      onChange={onChange}
    >
      <SearchField.Group>
        <SearchField.SearchIcon />
        <SearchField.Input
          ref={inputRef}
          placeholder={label}
          autoComplete="off"
          enterKeyHint="search"
          maxLength={255}
          {...inputProps}
        />
        <SearchField.ClearButton />
        {trailing}
      </SearchField.Group>
    </SearchField>
  );
}

export function DirectorySegments<T extends string>(
  props: Omit<ComponentProps<typeof SegmentedControl<T>>, 'size' | 'block' | 'className'>,
) {
  return <SegmentedControl {...props} className={styles.segmented} size="md" />;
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
