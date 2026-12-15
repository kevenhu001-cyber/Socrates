import type { ComponentProps } from 'react';
import clsx from 'clsx';
import styles from './marker.module.css';

// shadcn/ui Marker: a note between turns, such as an in-progress status. The
// row owns the live region so assistive tech announces the update as it
// appears, and the icon slot stays decorative.
// https://ui.shadcn.com/docs/components/base/marker

/** `error` announces assertively; `status` waits for a pause in speech. */
export type MarkerTone = 'status' | 'error';

export function Marker({
  tone = 'status',
  label,
  className,
  ...props
}: ComponentProps<'div'> & { tone?: MarkerTone; label?: string }) {
  return (
    <div
      data-slot="marker"
      data-tone={tone === 'status' ? undefined : tone}
      role={tone === 'error' ? 'alert' : 'status'}
      aria-label={label}
      {...props}
      className={clsx(styles.marker, className)}
    />
  );
}

/** Decorative icon slot. The row's label or content carries the meaning. */
export function MarkerIcon({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span data-slot="marker-icon" aria-hidden {...props} className={clsx(styles.icon, className)} />
  );
}

export function MarkerContent({ className, ...props }: ComponentProps<'span'>) {
  return <span data-slot="marker-content" {...props} className={clsx(styles.content, className)} />;
}
