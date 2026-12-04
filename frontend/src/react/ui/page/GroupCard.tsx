import type { ComponentProps, ReactNode } from 'react';
import { cn } from 'cn';

/** A raised, borderless group card: the one container for related rows. */
export function GroupCard({ className, children, ...props }: ComponentProps<'div'>) {
  return (
    <div className={cn('ui-group-card', className)} {...props}>
      {children}
    </div>
  );
}

/** The quiet label above a group card. */
export function GroupLabel({
  as: Tag = 'h3',
  danger = false,
  className,
  children,
}: {
  as?: 'h2' | 'h3' | 'p';
  danger?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return <Tag className={cn('ui-group-label', danger && 'is-danger', className)}>{children}</Tag>;
}

/** The helper line below a group card. */
export function GroupHint({ className, children }: { className?: string; children: ReactNode }) {
  return <p className={cn('ui-group-hint', className)}>{children}</p>;
}
