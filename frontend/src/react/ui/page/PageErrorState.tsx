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
  const action = onRetry && retryLabel ? (
    <Button type="button" variant="outline" disabled={busy} onClick={onRetry}>
      {retryLabel}
    </Button>
  ) : null;

  if (compact) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3" data-page-error="refresh">
        <div role="alert" className="min-w-0 flex-1 text-sm text-muted-foreground">
          {title}
          {description ? <p>{description}</p> : null}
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
