import { Alert } from '@openai/apps-sdk-ui/components/Alert';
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

  return (
    <div data-page-error={compact ? 'refresh' : 'initial'} role={compact ? 'alert' : undefined}>
      <Alert
        color={compact ? 'warning' : 'danger'}
        variant={compact ? 'soft' : 'outline'}
        title={title}
        description={description}
        actions={action}
      />
    </div>
  );
}
