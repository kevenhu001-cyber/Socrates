import { Collapsible } from 'radix-ui';
import type { ComponentProps } from 'react';
import clsx from 'clsx';
import { ChevronRightIcon } from '../icons';
import styles from './trace.module.css';

// shadcn/ui Trace (Radix), aligned to the upstream part names so registry
// examples and AI Elements compositions port without renaming. Socrates keeps
// its own tokens and leaves the transport to the caller.
// https://ui.shadcn.com/docs/components/radix/trace

/** The work a line reports. Omit it for work that is done; the title says what happened. */
export type TraceLineStatus = 'running' | 'error' | 'pending';

export function Trace({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="trace" {...props} className={clsx(styles.trace, className)} />;
}

/**
 * One line: an icon and a title. It is a span, so it is not a button or a tab
 * stop. Wrap it in a trigger, a link or a dialog trigger to make it act.
 */
export function TraceLine({
  className,
  status,
  ...props
}: ComponentProps<'span'> & { status?: TraceLineStatus }) {
  return (
    <span
      data-slot="trace-line"
      data-status={status}
      {...props}
      className={clsx(styles.line, className)}
    />
  );
}

/** Decorative icon slot. Before the title it names the action; after it, it is the indicator. */
export function TraceIcon({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span data-slot="trace-icon" aria-hidden {...props} className={clsx(styles.icon, className)} />
  );
}

/** One sentence on one line. */
export function TraceTitle({ className, ...props }: ComponentProps<'span'>) {
  return <span data-slot="trace-title" {...props} className={clsx(styles.title, className)} />;
}

/** Secondary text after the title, such as a diff stat, a duration or a count. It does not truncate. */
export function TraceDescription({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span
      data-slot="trace-description"
      {...props}
      className={clsx(styles.description, className)}
    />
  );
}

export function TraceCollapsible({ className, ...props }: ComponentProps<typeof Collapsible.Root>) {
  return (
    <Collapsible.Root
      data-slot="trace-collapsible"
      {...props}
      className={clsx(styles.disclosure, className)}
    />
  );
}

/** The button that opens and closes the row. Put a TraceLine inside it; it adds the chevron. */
export function TraceCollapsibleTrigger({
  className,
  children,
  ...props
}: ComponentProps<typeof Collapsible.Trigger>) {
  return (
    <Collapsible.Trigger
      data-slot="trace-collapsible-trigger"
      {...props}
      className={clsx(styles.trigger, className)}
    >
      {children}
      <TraceChevron />
    </Collapsible.Trigger>
  );
}

export function TraceCollapsibleContent({
  className,
  ...props
}: ComponentProps<typeof Collapsible.Content>) {
  return (
    <Collapsible.Content
      data-slot="trace-collapsible-content"
      {...props}
      className={clsx(styles.content, className)}
    />
  );
}

/** Standalone indicator for a line that is not wrapped in a collapsible trigger. */
export function TraceChevron({ className }: Readonly<{ className?: string }>) {
  return <ChevronRightIcon size={14} aria-hidden className={clsx(styles.chevron, className)} />;
}
