import type { ReactNode } from 'react';
import { cn } from 'cn';
import { RecoveryButton } from '../RecoveryButton';

/** Deliberately independent of the optional SDK UI chunk: recovery must
 * remain usable when a feature or its component library fails to load. */
type PageStatusProps = {
  message: string;
  description?: ReactNode;
  className?: string;
} & (
  | { state: 'loading'; onRetry?: never; retryLabel?: never }
  | { state: 'error'; onRetry?: () => void; retryLabel?: string }
);

export function PageStatus({
  state,
  message,
  description,
  className,
  onRetry,
  retryLabel,
}: PageStatusProps) {
  return (
    <div className={cn('ui-page-status', className)} data-page-status={state}>
      <p className="ui-page-status-message" role={state === 'error' ? 'alert' : 'status'}>
        {message}
      </p>
      {description ? <div className="ui-page-status-description">{description}</div> : null}
      {state === 'error' && onRetry && retryLabel ? (
        <RecoveryButton className="btn btn-ghost btn-touch ui-page-status-retry" onClick={onRetry}>
          {retryLabel}
        </RecoveryButton>
      ) : null}
    </div>
  );
}
