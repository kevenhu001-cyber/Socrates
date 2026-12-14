import { Collapsible } from 'radix-ui';
import type { ComponentProps } from 'react';
import clsx from 'clsx';
import { ChevronRightIcon } from '../icons';
import styles from './trace.module.css';

// Local adaptation of shadcn/ui Trace (Radix): row, trigger, content and
// semantic slots. Keep Socrates tokens and leave the transport to the caller.
// https://ui.shadcn.com/docs/components/radix/trace
export function Trace({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="trace" {...props} className={clsx(styles.trace, className)} />;
}

export function TraceItem({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="trace-item" {...props} className={clsx(styles.item, className)} />;
}

export function TraceCollapsible({ className, ...props }: ComponentProps<typeof Collapsible.Root>) {
  return <Collapsible.Root data-slot="trace-collapsible" {...props} className={clsx(styles.disclosure, className)} />;
}

export function TraceTrigger({ className, ...props }: ComponentProps<typeof Collapsible.Trigger>) {
  return <Collapsible.Trigger data-slot="trace-trigger" {...props} className={clsx(styles.trigger, className)} />;
}

export function TraceContent({ className, ...props }: ComponentProps<typeof Collapsible.Content>) {
  return <Collapsible.Content data-slot="trace-content" {...props} className={clsx(styles.content, className)} />;
}

export function TraceTitle({ className, ...props }: ComponentProps<'span'>) {
  return <span data-slot="trace-title" {...props} className={clsx(styles.title, className)} />;
}

export function TraceDescription({ className, ...props }: ComponentProps<'span'>) {
  return <span data-slot="trace-description" {...props} className={clsx(styles.description, className)} />;
}

export function TraceStatus({ className, ...props }: ComponentProps<'span'>) {
  return <span data-slot="trace-status" {...props} className={clsx(styles.status, className)} />;
}

export function TraceChevron({ className }: Readonly<{ className?: string }>) {
  return <ChevronRightIcon size={14} aria-hidden className={clsx(styles.chevron, className)} />;
}

