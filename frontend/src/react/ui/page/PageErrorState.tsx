import { PageEmptyState } from './PageEmptyState';
import { Button } from '../v3/button';

interface PageErrorStateProps {
  title: string;
  description?: string;
  retryLabel?: string;
  onRetry?: () => void;
  /** A refresh failed, but the existing page is still usable. */
  compact?: boolean;
  busy?: boolean;
}

/** A quiet, actionable failure, not an empty collection or a destructive alert. */
export function PageErrorState({
  title,
  description,
  retryLabel,
  onRetry,
  compact = false,
  busy = false,
}: Readonly<PageErrorStateProps>) {
  const action =
    onRetry && retryLabel ? (
      <Button type="button" variant="outline" disabled={busy} onClick={onRetry}>
        {retryLabel}
      </Button>
    ) : null;

  if (compact) {
    return (
      <div className="ui-page-error-compact" data-page-error="refresh">
        <div role="alert" className="ui-page-error-copy">
          <p className="ui-page-error-title">{title}</p>
          {description ? <p className="ui-page-error-description">{description}</p> : null}
        </div>
        {action}
      </div>
    );
  }

  return (
    <div data-page-error="initial" role="alert">
      <PageEmptyState title={title} description={description} action={action} />
    </div>
  );
}
