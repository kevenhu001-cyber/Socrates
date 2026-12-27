import { Disclosure } from '@heroui/react/disclosure';
import { Button } from '@heroui/react/button';
import type { ComponentProps, ReactNode } from 'react';
import clsx from 'clsx';
import { ChevronRightIcon } from '../icons';
import styles from './trace.module.css';

/** The work a line reports. Omit it for work that is done; the title says what happened. */
export type TraceLineStatus = 'running' | 'error' | 'pending';

export function Trace({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="trace" {...props} className={clsx(styles.trace, className)} />;
}

export function TraceOutput({ className, ...props }: ComponentProps<'output'>) {
  return <output data-slot="trace" {...props} className={clsx(styles.trace, className)} />;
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

export function TraceCollapsible({
  className,
  open,
  defaultOpen,
  onOpenChange,
  ...props
}: Omit<
  ComponentProps<typeof Disclosure>,
  'isExpanded' | 'defaultExpanded' | 'onExpandedChange'
> & {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <Disclosure
      data-slot="trace-collapsible"
      {...props}
      isExpanded={open}
      defaultExpanded={defaultOpen}
      onExpandedChange={onOpenChange}
      className={clsx(styles.disclosure, className)}
    />
  );
}

/** The button that opens and closes the row. Put a TraceLine inside it; it adds the chevron. */
export function TraceCollapsibleTrigger({
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, 'children'> & { children: ReactNode }) {
  return (
    <Button
      slot="trigger"
      variant="ghost"
      data-slot="trace-collapsible-trigger"
      {...props}
      className={clsx(styles.trigger, className)}
    >
      {children}
      <TraceChevron />
    </Button>
  );
}

export function TraceCollapsibleContent({
  className,
  children,
  ...props
}: ComponentProps<typeof Disclosure.Content>) {
  return (
    <Disclosure.Content
      data-slot="trace-collapsible-content"
      {...props}
      className={styles.panel}
    >
      <Disclosure.Body className={clsx(styles.content, className)}>{children}</Disclosure.Body>
    </Disclosure.Content>
  );
}

/** Standalone indicator for a line that is not wrapped in a collapsible trigger. */
export function TraceChevron({ className }: Readonly<{ className?: string }>) {
  return <ChevronRightIcon size={14} aria-hidden className={clsx(styles.chevron, className)} />;
}
