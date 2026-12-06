import type { ReactNode } from 'react';
import { EmptyMessage } from '@openai/apps-sdk-ui/components/EmptyMessage';
import { cn } from 'cn';
import { Icon, type IconProps } from '../../icons/Icon';

/** PageEmptyState — the shared empty state for a standard page body. */
export function PageEmptyState({
  title,
  description,
  action,
  icon,
  className,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  /** Only use a task glyph on intentional first-use states, never for errors. */
  icon?: IconProps['name'];
  className?: string;
}) {
  return (
    <EmptyMessage className={cn('ui-page-empty', className)}>
      {icon ? (
        <span className="ui-page-empty-glyph" aria-hidden="true">
          <Icon name={icon} size={22} />
        </span>
      ) : null}
      <EmptyMessage.Title>{title}</EmptyMessage.Title>
      {description ? <EmptyMessage.Description>{description}</EmptyMessage.Description> : null}
      {action ? <EmptyMessage.ActionRow>{action}</EmptyMessage.ActionRow> : null}
    </EmptyMessage>
  );
}
