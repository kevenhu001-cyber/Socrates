import { scheduledText } from './scheduled.copy';
import { PageEmptyState } from '../../ui/page/PageEmptyState';

export function ScheduledEmptyState({ searching }: Readonly<{ searching: boolean }>) {
  if (searching) {
    return (
      <PageEmptyState
        title={scheduledText('scheduled.noMatch', 'No matching tasks')}
        description={scheduledText('scheduled.noMatchDesc', 'Try a different search.')}
      />
    );
  }
  return (
    <PageEmptyState
      title={scheduledText('scheduled.noActive', 'No active tasks')}
      description={scheduledText(
        'scheduled.noActiveDesc',
        'Paused and completed tasks are hidden.',
      )}
    />
  );
}
