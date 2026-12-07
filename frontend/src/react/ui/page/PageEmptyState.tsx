import type { ReactNode } from 'react';
import { EmptyMessage } from '@openai/apps-sdk-ui/components/EmptyMessage';
import { cn } from 'cn';

/** PageEmptyState — the shared empty state for a standard page body. */
export function PageEmptyState({
  title,
  icon,
  description,
  action,
  className,
}: {
  title: string;
  icon?: ReactNode;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <EmptyMessage className={cn('ui-page-empty', className)}>
      {icon ? <EmptyMessage.Icon>{icon}</EmptyMessage.Icon> : null}
      <EmptyMessage.Title>{title}</EmptyMessage.Title>
      {description ? <EmptyMessage.Description>{description}</EmptyMessage.Description> : null}
      {action ? <EmptyMessage.ActionRow>{action}</EmptyMessage.ActionRow> : null}
    </EmptyMessage>
  );
}
